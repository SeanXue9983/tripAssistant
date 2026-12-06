import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compile, type Validator } from '@earendil-works/pi-schema';
import { type Budget, type Day, Trip, type TripContent, type TripSummary } from '@trip/contract';
import { compact } from '../compact.js';

export class TripNotFoundError extends Error {
  override readonly name = 'TripNotFoundError';

  constructor() {
    super('这条线路不存在，可能已经被删除');
  }
}

export class TripConflictError extends Error {
  override readonly name = 'TripConflictError';

  constructor() {
    super('这条线路在别处被改过，请重新打开后再修改');
  }
}

/** 线路编号是一个 UUID，也是文件名。只认这种写法，免得拿路径字符去拼文件名。 */
const TRIP_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** 读文件时用它确认内容确实是一条线路，残缺的文件当作不存在。 */
const validTrip: Validator<Trip> = compile(Trip);

/** 按站点汇总预算，单位：元。 */
export function computeBudget(days: readonly Day[]): Budget {
  const budget = { tickets: 0, meals: 0, lodging: 0, transport: 0, shopping: 0, total: 0 };
  for (const day of days) {
    for (const stop of day.stops) {
      const cost = stop.cost ?? 0;
      switch (stop.kind) {
        case 'meal':
          budget.meals += cost;
          break;
        case 'lodging':
          budget.lodging += cost;
          break;
        case 'transport':
          budget.transport += cost;
          break;
        case 'shopping':
          budget.shopping += cost;
          break;
        default:
          budget.tickets += cost;
      }
    }
  }
  budget.total = budget.tickets + budget.meals + budget.lodging + budget.transport + budget.shopping;
  return budget;
}

/** 封面：优先用线路自己设的，其次取第一个带图片的站点。 */
export function coverOf(content: TripContent): string | undefined {
  if (content.coverUrl) return content.coverUrl;
  for (const day of content.days) {
    const photo = day.stops.find((stop) => stop.photoUrl)?.photoUrl;
    if (photo) return photo;
  }
  return undefined;
}

/** “我的线路”列表里的一条。 */
export function summarize(trip: Trip): TripSummary {
  const schedule = trip.schedule;
  return compact({
    id: trip.id,
    title: trip.title,
    coverUrl: trip.coverUrl,
    destination: trip.destination.name,
    startDate: schedule.mode === 'fixed' ? schedule.startDate : undefined,
    endDate: schedule.mode === 'fixed' ? schedule.endDate : undefined,
    dayCount: trip.days.length,
    stopCount: trip.days.reduce((total, day) => total + day.stops.length, 0),
    budgetTotal: trip.budget.total,
    status: trip.status,
    source: trip.source,
    updatedAt: trip.updatedAt,
  });
}

/** 保存时间要比上一版晚，同一毫秒里连着保存两次也要能分出先后。 */
function nextTimestamp(previous?: string): string {
  const last = previous ? Date.parse(previous) : Number.NaN;
  const now = Date.now();
  return new Date(Number.isFinite(last) ? Math.max(now, last + 1) : now).toISOString();
}

/**
 * 线路存储：每条线路一个 JSON 文件，放在数据目录的 trips/ 下。
 * 编号、预算和保存时间由这里维护；内容的校验在接口层做。
 */
export class TripStore {
  constructor(private readonly dir: string) {}

  private fileOf(id: string): string | undefined {
    return TRIP_ID.test(id) ? join(this.dir, `${id}.json`) : undefined;
  }

  /** 最近改过的排在前面。读不出来的文件跳过，不让一个坏文件拖垮整个列表。 */
  list(): TripSummary[] {
    if (!existsSync(this.dir)) return [];
    const trips: Trip[] = [];
    for (const name of readdirSync(this.dir)) {
      if (!name.endsWith('.json')) continue;
      const trip = readTrip(join(this.dir, name));
      if (trip) trips.push(trip);
    }
    return trips.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(summarize);
  }

  get(id: string): Trip | undefined {
    const file = this.fileOf(id);
    return file && existsSync(file) ? readTrip(file) : undefined;
  }

  create(content: TripContent): Trip {
    const now = nextTimestamp();
    const trip = assemble(randomUUID(), content, now, now);
    this.write(trip);
    return trip;
  }

  /**
   * 整条线路覆盖保存。带上 expectedUpdatedAt（上次拿到的保存时间）时，别处改过就报冲突，不互相覆盖。
   */
  save(id: string, content: TripContent, expectedUpdatedAt?: string): Trip {
    const file = this.fileOf(id);
    const existing = file && existsSync(file) ? readTrip(file) : undefined;
    if (!file || !existing) throw new TripNotFoundError();
    if (expectedUpdatedAt && expectedUpdatedAt !== existing.updatedAt) throw new TripConflictError();
    const trip = assemble(id, content, existing.createdAt, existing.updatedAt);
    this.write(trip);
    return trip;
  }

  remove(id: string): void {
    const file = this.fileOf(id);
    if (!file || !existsSync(file)) throw new TripNotFoundError();
    rmSync(file);
  }

  private write(trip: Trip): void {
    mkdirSync(this.dir, { recursive: true });
    // 先写临时文件再改名，免得写到一半被打断留下残缺的文件
    const temp = `${join(this.dir, trip.id)}.json.tmp`;
    writeFileSync(temp, JSON.stringify(trip, null, 2), 'utf8');
    renameSync(temp, join(this.dir, `${trip.id}.json`));
  }
}

function readTrip(file: string): Trip | undefined {
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
    return validTrip.check(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function assemble(id: string, content: TripContent, createdAt: string, previousUpdatedAt?: string): Trip {
  return {
    ...content,
    id,
    status: content.status ?? 'draft',
    source: content.source ?? 'manual',
    preferences: content.preferences ?? {},
    coverUrl: coverOf(content),
    budget: computeBudget(content.days),
    createdAt,
    updatedAt: nextTimestamp(previousUpdatedAt),
  };
}
