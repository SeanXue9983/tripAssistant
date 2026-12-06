import { compile } from '@earendil-works/pi-schema';
import { describe, expect, it } from 'vitest';
import { PlanRequest, RouteLeg, Trip, TripContent, TripSummary } from './index.js';

const planRequest = compile(PlanRequest);
const tripSchema = compile(Trip);
const tripContentSchema = compile(TripContent);
const tripSummarySchema = compile(TripSummary);
const routeLegSchema = compile(RouteLeg);

const fixedPlan = {
  destination: '杭州',
  schedule: { mode: 'fixed', startDate: '2026-12-12', endDate: '2026-12-13' },
  preferences: { pace: 'moderate', transport: ['walk', 'transit'] },
};

const stop = {
  id: 's1',
  kind: 'sight',
  name: '西湖风景名胜区',
  location: { lng: 120.15, lat: 30.24 },
  minutes: 120,
  cost: 0,
  rating: 4.8,
};

const budget = { tickets: 0, meals: 0, lodging: 0, transport: 0, shopping: 0, total: 0 };

const trip = {
  id: 't1',
  title: '杭州两日',
  destination: { name: '杭州', location: { lng: 120.15, lat: 30.27 }, adcode: '330100' },
  schedule: { mode: 'fixed', startDate: '2026-12-12', endDate: '2026-12-13' },
  preferences: {},
  days: [{ date: '2026-12-12', title: '西湖', stops: [stop] }],
  budget,
  status: 'ready',
  source: 'ai',
  createdAt: '2026-12-06T00:00:00.000Z',
  updatedAt: '2026-12-06T00:00:00.000Z',
};

// 新建线路时提交的内容：没有编号、预算和保存时间
const { id, budget: _budget, createdAt, updatedAt, ...content } = trip;

describe('PlanRequest', () => {
  it('接受固定日期的请求', () => {
    expect(planRequest.check(fixedPlan)).toBe(true);
  });

  it('接受灵活时间的请求', () => {
    expect(planRequest.check({ destination: '杭州', schedule: { mode: 'flexible', days: 2, months: [12, 1] } })).toBe(true);
  });

  it('拒绝天数越界、空目的地和未知字段', () => {
    expect(planRequest.check({ destination: '杭州', schedule: { mode: 'flexible', days: 0 } })).toBe(false);
    expect(planRequest.check({ destination: '', schedule: fixedPlan.schedule })).toBe(false);
    expect(planRequest.check({ ...fixedPlan, city: '杭州' })).toBe(false);
  });

  it('校验通过后得到带类型的值', () => {
    const result = planRequest.validate(fixedPlan);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.destination).toBe('杭州');
  });

  it('出错时指出具体字段', () => {
    const result = planRequest.validate({ destination: '', schedule: { mode: 'fixed', startDate: '2026-12-12' } });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const paths = result.errors.map((error) => String(error.path));
      expect(paths.some((path) => path.includes('destination'))).toBe(true);
      expect(paths.some((path) => path.includes('endDate'))).toBe(true);
    }
  });
});

describe('Trip', () => {
  it('接受一份完整的行程', () => {
    expect(tripSchema.check(trip)).toBe(true);
  });

  it('拒绝未知类别的停靠点', () => {
    const broken = { ...trip, days: [{ stops: [{ ...stop, kind: 'park' }] }] };
    expect(tripSchema.check(broken)).toBe(false);
  });

  it('预算缺少任何一项都不算完整', () => {
    expect(tripSchema.check({ ...trip, budget: { tickets: 0, meals: 0, lodging: 0, total: 0 } })).toBe(false);
  });
});

describe('TripContent', () => {
  it('接受不带编号、预算和保存时间的内容，状态、来源和偏好都可以省略', () => {
    expect(tripContentSchema.check(content)).toBe(true);
    expect(tripContentSchema.check({ ...content, status: undefined, source: undefined })).toBe(true);
  });

  it('拒绝由后端维护的字段', () => {
    expect(tripContentSchema.check(trip)).toBe(false);
    expect(tripContentSchema.check({ ...content, budget })).toBe(false);
    expect(tripContentSchema.check({ ...content, updatedAt })).toBe(false);
  });

  it('拒绝空标题和没有目的地的内容', () => {
    expect(tripContentSchema.check({ ...content, title: '' })).toBe(false);
    const { destination, ...withoutDestination } = content;
    expect(destination).toBeDefined();
    expect(tripContentSchema.check(withoutDestination)).toBe(false);
  });
});

describe('TripSummary 与 RouteLeg', () => {
  it('列表项里只有摘要字段', () => {
    expect(
      tripSummarySchema.check({
        id,
        title: trip.title,
        destination: trip.destination.name,
        dayCount: 1,
        stopCount: 1,
        budgetTotal: 0,
        status: trip.status,
        source: trip.source,
        updatedAt,
      }),
    ).toBe(true);
    expect(tripSummarySchema.check({ id, title: trip.title, dayCount: -1 })).toBe(false);
  });

  it('驾车路线带过路费、收费路段长度和红绿灯个数，步行路线可以没有', () => {
    const drive = { mode: 'drive', distanceMeters: 150806, durationSeconds: 7079, polyline: [], tolls: 69, tollRoadMeters: 134296, trafficLights: 14 };
    expect(routeLegSchema.check(drive)).toBe(true);
    expect(routeLegSchema.check({ mode: 'walk', distanceMeters: 4951, durationSeconds: 3961, polyline: [] })).toBe(true);
    expect(routeLegSchema.check({ ...drive, tolls: -1 })).toBe(false);
    expect(routeLegSchema.check({ ...drive, trafficLights: 1.5 })).toBe(false);
  });
});
