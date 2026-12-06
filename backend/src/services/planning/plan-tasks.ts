// 规划任务：状态机 + 事件广播 + 取消。一个任务一条异步流水线，前端通过 SSE 订阅事件。
import { randomUUID } from 'node:crypto';
import type { PlanEvent, PlanRequest, PlanSnapshot, PlanStage, Place } from '@trip/contract';
import type { LlmSettings, Settings } from '../../config/settings.js';
import type { AmapService } from '../amap/service.js';
import type { TripStore } from '../trips/trip-store.js';
import { climateNoteOf, collectPlanningData, TaskCancelled, throwIfCancelled } from './collect.js';
import { runPlanner, type PlannerContext } from './planner.js';

export interface PlanTaskDeps {
  settings: Settings;
  amap: AmapService;
  trips: TripStore;
}

const KIND_OF_CATEGORY: Record<string, 'sight' | 'meal' | 'lodging' | 'shopping' | 'transport'> = {
  sight: 'sight',
  meal: 'meal',
  lodging: 'lodging',
  shopping: 'shopping',
  transport: 'transport',
};

class PlanTask {
  readonly id = randomUUID();
  status: PlanSnapshot['status'] = 'running';
  stage: PlanStage = 'queued';
  percent = 0;
  message = '正在准备…';
  tripId?: string;
  error?: string;
  private readonly listeners = new Set<(event: PlanEvent) => void>();
  private readonly history: PlanEvent[] = [];
  private readonly controller = new AbortController();
  private terminalSent = false;

  constructor(
    readonly request: PlanRequest,
    private readonly deps: PlanTaskDeps,
  ) {
    void this.run();
  }

  snapshot(): PlanSnapshot {
    return {
      taskId: this.id,
      status: this.status,
      stage: this.status === 'running' ? this.stage : undefined,
      percent: this.percent,
      message: this.status === 'failed' ? undefined : this.message,
      tripId: this.tripId,
      error: this.error,
    };
  }

  /** 订阅事件；把已经发生过的事件先补一遍（断线重连用）。返回退订函数。 */
  subscribe(listener: (event: PlanEvent) => void): () => void {
    for (const event of this.history) listener(event);
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  cancel(): void {
    if (this.status !== 'running') return;
    this.controller.abort();
    this.applyTerminal({ status: 'cancelled', stage: 'cancelled', message: '已取消规划' });
    this.emit({ type: 'progress', stage: 'cancelled', percent: this.percent, message: '已取消规划，已收集的候选地点会保留' });
  }

  /** 任务进入终态后回调一次（给 SSE 用来关连接）。 */
  onFinished(listener: () => void): void {
    if (this.terminalSent) listener();
    else this.finishedListeners.push(listener);
  }
  private readonly finishedListeners: Array<() => void> = [];

  private emit(event: PlanEvent): void {
    this.history.push(event);
    for (const listener of [...this.listeners]) listener(event);
    const terminal = event.type === 'done' || event.type === 'failed' || (event.type === 'progress' && event.stage === 'cancelled');
    if (terminal && !this.terminalSent) {
      this.terminalSent = true;
      for (const listener of this.finishedListeners.splice(0)) listener();
    }
  }

  private progress(stage: PlanStage, percent: number, message: string, places?: Place[]): void {
    this.stage = stage;
    this.percent = percent;
    this.message = message;
    this.emit(places ? { type: 'progress', stage, percent, message, places } : { type: 'progress', stage, percent, message });
  }

  private applyTerminal(options: { status: PlanSnapshot['status']; stage?: PlanStage; message: string; error?: string }): void {
    this.status = options.status;
    if (options.stage) this.stage = options.stage;
    this.message = options.message;
    this.error = options.error;
  }

  private async run(): Promise<void> {
    const { settings, amap, trips } = this.deps;
    const signal = this.controller.signal;
    try {
      this.progress('queued', 4, '正在准备…');
      const llm: LlmSettings = settings.llm;
      if (!llm.baseUrl || !llm.apiKey || !llm.model) {
        throw new Error('还没有配置模型，请到设置里填写接口地址、API Key 和模型名');
      }

      const data = await collectPlanningData(amap, this.request, {
        signal,
        progress: (stage, percent, message, places) => this.progress(stage, percent, message, places),
      });
      throwIfCancelled(signal);

      const daysPlanned = this.request.schedule.mode === 'fixed'
        ? Math.max(1, Math.round((new Date(this.request.schedule.endDate).getTime() - new Date(this.request.schedule.startDate).getTime()) / 86_400_000) + 1)
        : this.request.schedule.days;
      this.progress('composing', 72, '正在生成行程…');

      let planned;
      for (let attempt = 1; attempt <= 2; attempt += 1) {
        try {
          planned = await runPlanner(
            { baseUrl: llm.baseUrl, apiKey: llm.apiKey, modelId: llm.model, timeoutMs: llm.timeoutMs },
            {
              request: this.request,
              destinationName: data.destination.name,
              daysPlanned,
              weatherNote: climateNoteOf(data.weather),
              candidates: data.places,
              searchPlace: async (keyword, category) => {
                throwIfCancelled(signal);
                const page = await amap.search({
                  keyword,
                  category,
                  center: data.destination.center,
                  radiusMeters: data.destination.kind === 'city' ? 15000 : 8000,
                  pageSize: 6,
                });
                return page.places;
              },
            } satisfies PlannerContext,
            {
              signal,
              onMessage: (message) => {
                if (this.status === 'running') this.progress('composing', Math.min(this.percent + 3, 92), message);
              },
            },
          );
          break;
        } catch (error) {
          // 模型偶发空回复很常见，自动再试一次；取消不重试
          if (signal.aborted || error instanceof TaskCancelled) throw error;
          if (attempt >= 2) throw error;
          this.progress('composing', 73, '第一次没有成功，正在重试…');
        }
      }
      if (!planned) throw new Error('模型没有提交行程');
      throwIfCancelled(signal);

      this.progress('saving', 95, '正在保存线路…');
      const trip = await trips.create({
        title: planned.title,
        destination: {
          name: data.destination.name,
          poiId: data.destination.poiId,
          location: data.destination.center,
          adcode: data.destination.adcode,
        },
        origin: data.origin
          ? { name: data.origin.name, poiId: data.origin.poiId, location: data.origin.center, adcode: data.origin.adcode }
          : undefined,
        schedule: this.request.schedule,
        days: planned.days.map((day) => ({
          title: day.title,
          stops: day.stops.map((stop) => ({
            id: randomUUID().slice(0, 8),
            kind: KIND_OF_CATEGORY[stop.place.category] ?? 'sight',
            name: stop.place.name,
            poiId: stop.place.poiId,
            address: stop.place.address,
            location: stop.place.location,
            startTime: stop.startTime,
            minutes: stop.minutes,
            cost: stop.place.cost,
            note: stop.note,
          })),
        })),
        advice: planned.advice,
        climateNote: climateNoteOf(data.weather),
        status: 'ready',
        source: 'ai',
        preferences: this.request.preferences ?? {},
      });

      this.tripId = trip.id;
      this.applyTerminal({ status: 'done', stage: 'done', message: '行程已生成' });
      this.percent = 100;
      this.emit({ type: 'done', tripId: trip.id });
    } catch (error) {
      if (error instanceof TaskCancelled || signal.aborted) {
        this.applyTerminal({ status: 'cancelled', stage: 'cancelled', message: '已取消规划' });
        if (!this.terminalSent) {
          // cancel() 已经发过 cancelled 事件时不再补发
          this.emit({ type: 'progress', stage: 'cancelled', percent: this.percent, message: '已取消规划' });
        }
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      this.applyTerminal({ status: 'failed', stage: 'failed', message: '规划没有完成', error: message });
      this.emit({ type: 'failed', message });
    }
  }
}

/** 任务表：保留最近的任务供重连查询；太老的终态任务清掉。 */
export class PlanTaskManager {
  private readonly tasks = new Map<string, PlanTask>();

  constructor(private readonly makeDeps: () => PlanTaskDeps) {}

  start(request: PlanRequest): PlanSnapshot {
    // 只留最近 20 个终态任务，running 的不动
    const finished = [...this.tasks.values()].filter((task) => task.status !== 'running');
    while (finished.length > 19) {
      const oldest = finished.shift();
      if (oldest) this.tasks.delete(oldest.id);
    }
    const task = new PlanTask(request, this.makeDeps());
    this.tasks.set(task.id, task);
    return task.snapshot();
  }

  get(id: string): PlanTask | undefined {
    return this.tasks.get(id);
  }

  snapshot(id: string): PlanSnapshot | undefined {
    return this.tasks.get(id)?.snapshot();
  }

  cancel(id: string): PlanSnapshot | undefined {
    const task = this.tasks.get(id);
    task?.cancel();
    return task?.snapshot();
  }
}
