// 规划的收集阶段：确认目的地和出发地，按类别收一圈候选地点，再看一眼天气。
// 数据都来自高德服务，模型只负责在候选里挑和排。
import type { Destination, Place, PlanRequest, WeatherForecast } from '@trip/contract';
import type { AmapService } from '../amap/service.js';
import { cityAdcode } from '../amap/normalize.js';
import type { PlanStage } from '@trip/contract';

export interface CollectedData {
  destination: Destination;
  origin?: Destination;
  places: Place[];
  weather?: WeatherForecast;
}

export interface CollectHooks {
  progress(stage: PlanStage, percent: number, message: string, places?: Place[]): void;
  signal: AbortSignal;
}

/** 类别搜索用的分类和数量：景点多一点，美食其次，酒店够挑就行。 */
const CATEGORY_PLAN = [
  { category: 'sight', label: '景点', pageSize: 12 },
  { category: 'meal', label: '美食', pageSize: 8 },
  { category: 'lodging', label: '酒店', pageSize: 6 },
] as const;

export class TaskCancelled extends Error {
  constructor() {
    super('规划已取消');
  }
}

export function throwIfCancelled(signal: AbortSignal): void {
  if (signal.aborted) throw new TaskCancelled();
}

export async function collectPlanningData(amap: AmapService, request: PlanRequest, hooks: CollectHooks): Promise<CollectedData> {
  throwIfCancelled(hooks.signal);

  hooks.progress('resolving', 8, `正在确认目的地「${request.destination}」…`);
  const destination = await amap.resolveDestination(request.destination.trim());
  let origin: Destination | undefined;
  const originText = request.origin?.trim();
  if (originText) {
    try {
      origin = await amap.resolveDestination(originText);
    } catch {
      // 出发地解析不出来不挡路：行程照做，只是没有“如何到达”
    }
  }
  hooks.progress('resolving', 14, origin ? `目的地：${destination.name} · 出发地：${origin.name}` : `目的地：${destination.name}`);
  throwIfCancelled(hooks.signal);

  // 候选地点：围绕目的地中心搜三类
  const places: Place[] = [];
  const seen = new Set<string>();
  let percent = 14;
  const radius = destination.kind === 'city' ? 15000 : 8000;
  for (const { category, label, pageSize } of CATEGORY_PLAN) {
    const page = await amap.search({ category, center: destination.center, radiusMeters: radius, pageSize });
    const fresh = page.places.filter((place) => !seen.has(place.poiId));
    for (const place of fresh) {
      seen.add(place.poiId);
      places.push(place);
    }
    percent += 14;
    hooks.progress('discovering', percent, `找到 ${places.length} 个候选地点（${label} +${fresh.length}）`, fresh.length > 0 ? fresh : undefined);
    throwIfCancelled(hooks.signal);
  }
  if (places.length === 0) {
    throw new Error('目的地附近没有找到候选地点，换一个目的地试试');
  }

  hooks.progress('weather', 62, '正在查询天气…');
  let weather: WeatherForecast | undefined;
  try {
    weather = await amap.weather(cityAdcode(destination.adcode) || destination.adcode);
  } catch {
    // 天气取不到不挡路
  }
  hooks.progress(
    'weather',
    68,
    weather && weather.days.length > 0
      ? `${weather.city}：${weather.days[0]?.dayWeather ?? ''}，未来 ${weather.days.length} 天预报已拿到`
      : '天气暂时取不到，继续规划',
  );

  return { destination, origin, places, weather };
}

/** 天气预报压成一句 climateNote。 */
export function climateNoteOf(weather: WeatherForecast | undefined): string | undefined {
  if (!weather || weather.days.length === 0) return undefined;
  const first = weather.days[0];
  const lows = weather.days.map((day) => day.nightTemp).filter((value) => value !== undefined) as number[];
  const highs = weather.days.map((day) => day.dayTemp).filter((value) => value !== undefined) as number[];
  const range =
    lows.length > 0 && highs.length > 0 ? `，气温 ${Math.min(...lows)}~${Math.max(...highs)}℃` : '';
  return `${weather.city}出行期间${first?.dayWeather ?? ''}${range}（${weather.days.length} 天内预报）。`;
}
