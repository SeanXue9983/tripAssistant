import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Day, TripContent } from '@trip/contract';
import { TripConflictError, TripNotFoundError, TripStore, computeBudget, coverOf } from './trip-store.js';

const dirs: string[] = [];
const newDir = () => {
  const dir = mkdtempSync(join(tmpdir(), 'trip-store-'));
  dirs.push(dir);
  return dir;
};

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const westLake = { lng: 120.121358, lat: 30.222692 };
const brokenBridge = { lng: 120.151347, lat: 30.258151 };

const days: Day[] = [
  {
    date: '2026-12-08',
    title: '西湖环线',
    stops: [
      { id: 's1', kind: 'sight', name: '断桥残雪', location: brokenBridge, startTime: '09:00', minutes: 45, photoUrl: 'http://example.test/bridge.jpg' },
      { id: 's2', kind: 'meal', name: '平湖秋月茶楼', startTime: '11:30', minutes: 60, cost: 80 },
      { id: 's3', kind: 'shopping', name: '湖滨银泰in77', cost: 200 },
      { id: 's4', kind: 'transport', name: '地铁龙翔桥站', cost: 4 },
    ],
  },
  {
    date: '2026-12-09',
    stops: [
      { id: 's5', kind: 'sight', name: '灵隐寺', startTime: '09:30', minutes: 120, cost: 45 },
      { id: 's6', kind: 'lodging', name: '西子湖四季酒店', cost: 400 },
    ],
  },
];

const content: TripContent = {
  title: '杭州 2 日：西湖环线与灵隐祈福',
  destination: { name: '杭州西湖风景名胜区', location: westLake, adcode: '330100' },
  schedule: { mode: 'fixed', startDate: '2026-12-08', endDate: '2026-12-09' },
  days,
};

describe('computeBudget', () => {
  it('按站点的类别把费用分到各项里再求和', () => {
    expect(computeBudget(days)).toEqual({ tickets: 45, meals: 80, lodging: 400, transport: 4, shopping: 200, total: 729 });
  });

  it('没有站点时全是 0', () => {
    expect(computeBudget([])).toEqual({ tickets: 0, meals: 0, lodging: 0, transport: 0, shopping: 0, total: 0 });
    expect(computeBudget([{ stops: [{ id: 's1', kind: 'meal', name: '没写价格的店' }] }]).total).toBe(0);
  });
});

describe('coverOf', () => {
  it('优先用线路自己设的封面，其次取第一个带图片的站点', () => {
    expect(coverOf({ ...content, coverUrl: 'http://example.test/cover.jpg' })).toBe('http://example.test/cover.jpg');
    expect(coverOf(content)).toBe('http://example.test/bridge.jpg');
    expect(coverOf({ ...content, days: [{ stops: [{ id: 's1', kind: 'sight', name: '没有图片的站点' }] }] })).toBeUndefined();
  });
});

describe('TripStore', () => {
  it('新建：补上编号、预算、封面和保存时间，并写成文件', () => {
    const dir = newDir();
    const store = new TripStore(dir);

    const trip = store.create(content);

    expect(trip).toMatchObject({
      title: content.title,
      status: 'draft',
      source: 'manual',
      preferences: {},
      coverUrl: 'http://example.test/bridge.jpg',
      budget: { tickets: 45, meals: 80, lodging: 400, transport: 4, shopping: 200, total: 729 },
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
    });
    expect(trip.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(Number.isNaN(Date.parse(trip.updatedAt))).toBe(false);
    expect(existsSync(join(dir, `${trip.id}.json`))).toBe(true);
    expect(store.get(trip.id)).toEqual(trip);
  });

  it('新建时保留了提交上来的状态、来源和偏好', () => {
    const store = new TripStore(newDir());

    const trip = store.create({ ...content, status: 'ready', source: 'ai', preferences: { pace: 'relaxed', transport: ['transit'] } });

    expect(trip).toMatchObject({ status: 'ready', source: 'ai', preferences: { pace: 'relaxed', transport: ['transit'] } });
  });

  it('列表：最近改过的排在前面，只给摘要', () => {
    const store = new TripStore(newDir());
    const older = store.create({ ...content, title: '先建的' });
    const newer = store.create({ ...content, title: '后建的', days: [days[0]!] });

    expect(store.list()).toEqual([
      {
        id: newer.id,
        title: '后建的',
        coverUrl: 'http://example.test/bridge.jpg',
        destination: '杭州西湖风景名胜区',
        startDate: '2026-12-08',
        endDate: '2026-12-09',
        dayCount: 1,
        stopCount: 4,
        budgetTotal: 284,
        status: 'draft',
        source: 'manual',
        updatedAt: newer.updatedAt,
      },
      expect.objectContaining({ id: older.id, title: '先建的', dayCount: 2, stopCount: 6, budgetTotal: 729 }),
    ]);
  });

  it('列表：灵活时间的线路没有起止日期', () => {
    const store = new TripStore(newDir());

    store.create({ ...content, schedule: { mode: 'flexible', days: 2, months: [12] } });

    expect(store.list()[0]).not.toHaveProperty('startDate');
    expect(store.list()[0]).not.toHaveProperty('endDate');
  });

  it('列表：没有目录时是空的；坏文件和别的文件都跳过', () => {
    const store = new TripStore(join(newDir(), 'trips'));
    expect(store.list()).toEqual([]);

    store.create(content);
    writeFileSync(join(store['dir'], 'broken.json'), '{ 不是 JSON', 'utf8');
    writeFileSync(join(store['dir'], 'not-a-trip.json'), JSON.stringify({ hello: 'world' }), 'utf8');
    writeFileSync(join(store['dir'], 'notes.txt'), '别的东西', 'utf8');

    expect(store.list()).toHaveLength(1);
    expect(store.get('broken')).toBeUndefined();
    expect(store.get('not-a-trip')).toBeUndefined();
  });

  it('编号里带路径字符时当作不存在，不会去读别的文件', () => {
    const store = new TripStore(newDir());

    expect(store.get('../runtime-settings')).toBeUndefined();
    expect(store.get('a/b')).toBeUndefined();
    expect(() => store.remove('..\\..\\x')).toThrow(TripNotFoundError);
  });

  it('保存：整条覆盖，编号和创建时间不变，保存时间变晚，预算跟着变', () => {
    const store = new TripStore(newDir());
    const created = store.create(content);

    const saved = store.save(created.id, { ...content, title: '改过名字', days: [days[0]!], coverUrl: 'http://example.test/cover.jpg' });

    expect(saved).toMatchObject({
      id: created.id,
      title: '改过名字',
      createdAt: created.createdAt,
      coverUrl: 'http://example.test/cover.jpg',
      budget: { tickets: 0, meals: 80, lodging: 0, transport: 4, shopping: 200, total: 284 },
    });
    expect(Date.parse(saved.updatedAt)).toBeGreaterThan(Date.parse(created.updatedAt));
    expect(store.get(created.id)).toEqual(saved);
    expect(readdirSync(store['dir'])).toEqual([`${created.id}.json`]);
  });

  it('同一毫秒里连着保存两次，保存时间也分得出先后', () => {
    const store = new TripStore(newDir());

    const first = store.create(content);
    const second = store.save(first.id, content);
    const third = store.save(second.id, { ...content, title: '第二次' });

    expect(Date.parse(third.updatedAt)).toBeGreaterThan(Date.parse(second.updatedAt));
    expect(Date.parse(second.updatedAt)).toBeGreaterThan(Date.parse(first.updatedAt));
  });

  it('保存时带上上次拿到的保存时间：一致才保存，不一致报冲突并且不动原来的文件', () => {
    const store = new TripStore(newDir());
    const created = store.create(content);
    const stale = created.updatedAt;

    const saved = store.save(created.id, { ...content, title: '第一次修改' }, stale);

    expect(saved.title).toBe('第一次修改');
    expect(() => store.save(created.id, { ...content, title: '拿着旧版本的修改' }, stale)).toThrow(TripConflictError);
    expect(store.get(created.id)?.title).toBe('第一次修改');
  });

  it('保存或删除不存在的线路时报不存在', () => {
    const store = new TripStore(newDir());

    expect(() => store.save('missing', content)).toThrow(TripNotFoundError);
    expect(() => store.remove('missing')).toThrow(TripNotFoundError);
  });

  it('删除后文件没了', () => {
    const store = new TripStore(newDir());
    const created = store.create(content);

    store.remove(created.id);

    expect(store.get(created.id)).toBeUndefined();
    expect(store.list()).toEqual([]);
    expect(existsSync(join(store['dir'], `${created.id}.json`))).toBe(false);
  });
});
