// 规划 Agent：用 pi 在进程内跑一次工具调用循环。
// 模型从候选地点里挑和排，用 submit_itinerary 提交结果；候选不够时可以用 search_place 补搜。
import { Agent, type AgentTool } from '@earendil-works/pi-agent-core';
import { createModels, createProvider, type Model } from '@earendil-works/pi-ai';
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy';
import { arr, int, obj, oneOf, opt, str } from '@earendil-works/pi-schema';
import type { Place, PlanRequest } from '@trip/contract';
import { throwIfCancelled } from './collect.js';

export interface PlannerLlmConfig {
  baseUrl: string;
  apiKey: string;
  modelId: string;
  timeoutMs: number;
}

export interface PlannedStop {
  place: Place;
  startTime?: string;
  minutes?: number;
  note?: string;
}

export interface PlannedDay {
  title?: string;
  stops: PlannedStop[];
}

export interface PlannerResult {
  title: string;
  days: PlannedDay[];
  advice?: string;
}

export interface PlannerHooks {
  /** 生成过程中给任务汇报进度（一段话）。 */
  onMessage(message: string): void;
  signal: AbortSignal;
}

export interface PlannerContext {
  request: PlanRequest;
  destinationName: string;
  daysPlanned: number;
  weatherNote?: string;
  candidates: Place[];
  /** 补搜候选地点（search_place 工具背后）。 */
  searchPlace(keyword: string, category?: 'sight' | 'meal' | 'lodging' | 'shopping'): Promise<Place[]>;
}

const CATEGORY_LABELS: Record<string, string> = {
  sight: '景点',
  meal: '美食',
  lodging: '酒店',
  shopping: '购物',
  transport: '交通',
  other: '地点',
};

const SubmitArgs = obj({
  title: str({ minLength: 1, maxLength: 60, description: '线路名称' }),
  days: arr(
    obj({
      title: opt(str({ maxLength: 30, description: '这一天的主题' })),
      stops: arr(
        obj({
          candidate: int({ minimum: 1, description: '候选地点的编号' }),
          startTime: opt(str({ pattern: '^\\d{2}:\\d{2}$', description: '建议到达时间，HH:mm' })),
          minutes: opt(int({ minimum: 0, description: '建议停留的分钟数' })),
          note: opt(str({ description: '一句话提示' })),
        }),
        { description: '按游玩顺序排列' },
      ),
    }),
  ),
  advice: opt(str({ description: '给这段行程的总体建议' })),
});

const SearchArgs = obj({
  keyword: str({ minLength: 1, description: '搜索关键词' }),
  category: opt(oneOf(['sight', 'meal', 'lodging', 'shopping'])),
});

/** 把候选地点渲染成带编号的列表（给模型看，也作为编号到地点的索引）。 */
function describeCandidate(number: number, place: Place): string {
  const bits = [
    `${number}. ${place.name}`,
    `（${CATEGORY_LABELS[place.category] ?? '地点'}）`,
    place.address ? ` ${place.address.slice(0, 24)}` : '',
    place.rating ? ` 评分${place.rating.toFixed(1)}` : '',
    place.cost ? ` 人均¥${place.cost}` : '',
    place.openTimeToday ? ` ${place.openTimeToday}` : '',
  ];
  return bits.join('');
}

function scheduleText(request: PlanRequest): string {
  if (request.schedule.mode === 'fixed') {
    return request.schedule.startDate === request.schedule.endDate
      ? `${request.schedule.startDate}（1 天）`
      : `${request.schedule.startDate} 至 ${request.schedule.endDate}（共 ${daysBetween(request.schedule.startDate, request.schedule.endDate)} 天）`;
  }
  const months = request.schedule.months?.length ? `，大致 ${request.schedule.months.join('、')} 月` : '';
  return `灵活时间：${request.schedule.days} 天${months}`;
}

function daysBetween(start: string, end: string): number {
  const a = new Date(start).getTime();
  const b = new Date(end).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 1;
  return Math.max(1, Math.round((b - a) / 86_400_000) + 1);
}

function preferencesText(request: PlanRequest): string {
  const prefs = request.preferences;
  if (!prefs) return '没有特别的偏好';
  const parts: string[] = [];
  if (prefs.companions?.length) parts.push(`同行：${prefs.companions.join('、')}`);
  if (prefs.styles?.length) parts.push(`风格：${prefs.styles.join('、')}`);
  if (prefs.pace) parts.push(`节奏：${{ tight: '紧凑', moderate: '适中', relaxed: '宽松' }[prefs.pace]}`);
  if (prefs.lodging) parts.push(`住宿：${{ comfort: '舒适型', upscale: '高档型', luxury: '豪华型' }[prefs.lodging]}`);
  if (prefs.timing) parts.push(prefs.timing === 'early' ? '偏早出' : '偏晚归');
  if (prefs.notes?.trim()) parts.push(`补充：${prefs.notes.trim()}`);
  return parts.length > 0 ? parts.join('；') : '没有特别的偏好';
}

const SYSTEM_PROMPT = [
  '你是一位细致的行程规划师，根据给出的候选地点为用户安排行程。',
  '',
  '规则：',
  '- 只能使用候选列表里的地点，用编号引用；候选不够用时先调用 search_place 补搜，不要编造地点。',
  '- 按要求的天数安排，每天 2～6 个站点；同一天的站点按地理位置顺路排列，别来回折返。',
  '- 类别搭配要合理：白天以景点为主，正餐安排美食，购物类放在行程末尾；酒店放在每天最后一站。',
  '- 到达时间用 24 小时制 HH:mm，从 09:00 左右开始，站点之间留出交通和用餐的时间。',
  '- note 写一句实用的提示（怎么玩、要不要预约、适合什么人），不写营销话术。',
  '- 规划完成后调用 submit_itinerary 提交，这是唯一的交付方式；提交后就不要再调用其他工具。',
  '- 全部用中文。',
].join('\n');

export class PlannerError extends Error {}

export async function runPlanner(llm: PlannerLlmConfig, context: PlannerContext, hooks: PlannerHooks): Promise<PlannerResult> {
  if (!llm.baseUrl || !llm.apiKey || !llm.modelId) {
    throw new PlannerError('还没有配置模型，请到设置里填写接口地址、API Key 和模型名');
  }

  const models = createModels();
  const gatewayModel: Model<'openai-completions'> = {
    id: llm.modelId,
    name: llm.modelId,
    api: 'openai-completions',
    provider: 'trip-gateway',
    baseUrl: llm.baseUrl,
    reasoning: false,
    input: ['text'],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 128_000,
    // 有些网关把推理也计进输出长度，给足余量免得“整个输出都花在推理上”
    maxTokens: 32_768,
  };
  models.setProvider(
    createProvider({
      id: 'trip-gateway',
      name: '模型网关',
      baseUrl: llm.baseUrl,
      auth: {
        apiKey: {
          name: '模型网关 API Key',
          resolve: async () => ({ auth: { apiKey: llm.apiKey } }),
        },
      },
      models: [gatewayModel],
      api: openAICompletionsApi(),
    }),
  );
  const model = models.getModel('trip-gateway', llm.modelId);
  if (!model) throw new PlannerError(`模型“${llm.modelId}”不在网关的模型列表里`);

  // 候选编号表：初始收集的地点 + search_place 补搜的地点
  const byNumber = new Map<number, Place>();
  let nextNumber = 1;
  const addCandidate = (place: Place): number => {
    const number = nextNumber;
    nextNumber += 1;
    byNumber.set(number, place);
    return number;
  };
  const initialList = context.candidates.map((place) => describeCandidate(addCandidate(place), place));

  let submitted: PlannerResult | undefined;

  const submitTool: AgentTool<typeof SubmitArgs> = {
    name: 'submit_itinerary',
    label: '提交行程',
    description: '把最终行程提交出来。这是唯一的交付方式，行程里的每个站点都用候选地点的编号引用。',
    parameters: SubmitArgs,
    execute: async (_toolCallId, params) => {
      const days: PlannedDay[] = [];
      for (const day of params.days) {
        const stops: PlannedStop[] = [];
        for (const item of day.stops) {
          const place = byNumber.get(item.candidate);
          if (!place) {
            return {
              content: [{ type: 'text', text: `编号 ${item.candidate} 不在候选列表里。请只用给出的编号，需要新地点先用 search_place 搜索。` }],
              details: undefined,
              isError: true,
            };
          }
          stops.push({ place, startTime: item.startTime, minutes: item.minutes, note: item.note });
        }
        if (stops.length === 0) {
          return { content: [{ type: 'text', text: '有一天没有任何站点，每一天都要至少安排一站。' }], details: undefined, isError: true };
        }
        days.push({ title: day.title, stops });
      }
      if (days.length === 0) {
        return { content: [{ type: 'text', text: '至少要安排一天行程。' }], details: undefined, isError: true };
      }
      submitted = { title: params.title.trim(), days, advice: params.advice };
      return {
        content: [{ type: 'text', text: `已收到行程「${submitted.title}」：${days.length} 天，共 ${days.reduce((sum, day) => sum + day.stops.length, 0)} 站。` }],
        details: undefined,
      };
    },
  };

  const searchTool: AgentTool<typeof SearchArgs> = {
    name: 'search_place',
    label: '搜索地点',
    description: '候选地点不够用时，按关键词在高德上补搜，返回带新编号的候选。',
    parameters: SearchArgs,
    execute: async (_toolCallId, params) => {
      const found = await context.searchPlace(params.keyword, params.category);
      if (found.length === 0) {
        return { content: [{ type: 'text', text: '没有找到相关地点，换个关键词试试。' }], details: undefined };
      }
      const lines = found.map((place) => describeCandidate(addCandidate(place), place));
      return { content: [{ type: 'text', text: ['新候选（接着现有编号往下数）：', ...lines].join('\n') }], details: undefined };
    },
  };

  const agent = new Agent({
    streamFn: (model2, streamContext, options) => models.streamSimple(model2, streamContext, options),
    initialState: {
      model,
      systemPrompt: SYSTEM_PROMPT,
      tools: [submitTool, searchTool],
    },
    afterToolCall: async (hookContext) => {
      // 提交成功就收尾，不再多跑一轮
      if (hookContext.toolCall.name === 'submit_itinerary' && !hookContext.isError) return { terminate: true };
      return undefined;
    },
    toolExecution: 'sequential',
  });

  hooks.signal.addEventListener('abort', () => agent.abort(), { once: true });
  const timeout = setTimeout(() => agent.abort(), Math.max(30_000, llm.timeoutMs));
  try {
    agent.subscribe((event) => {
      if (event.type === 'turn_start') hooks.onMessage('正在编排行程…');
    });
    const lines = [
      `请为下面的行程做规划。`,
      ``,
      `目的地：${context.destinationName}`,
      `出行时间：${scheduleText(context.request)}（请安排 ${context.daysPlanned} 天）`,
      context.request.origin?.trim() ? `出发地：${context.request.origin.trim()}` : '',
      `偏好：${preferencesText(context.request)}`,
      context.weatherNote ? `天气：${context.weatherNote}` : '',
      ``,
      `候选地点（共 ${initialList.length} 个）：`,
      ...initialList,
      ``,
      `安排 ${context.daysPlanned} 天的行程，完成后调用 submit_itinerary 提交。`,
    ].filter((line) => line !== '');

    await agent.prompt(lines.join('\n'));
    await agent.waitForIdle();
  } finally {
    clearTimeout(timeout);
  }

  throwIfCancelled(hooks.signal);
  if (!submitted) {
    const message = agent.state.errorMessage?.trim();
    throw new PlannerError(
      message
        ? `模型返回的行程没有通过：${message.slice(0, 120)}`
        : '模型没有提交行程，重试一次通常就能通过',
    );
  }
  return submitted;
}
