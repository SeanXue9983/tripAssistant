import type { LngLat, PlaceCategory } from '@trip/contract';

/**
 * 高德在“没有值”的字段上并不统一：有的给空串，有的给空数组（比如城市级输入提示的 id 和 location，
 * 或者不存在的 business 对象）。下面几个读取函数把这些情况都收拢成 undefined，业务代码只认 undefined。
 */

/** 读字符串字段；空串、空白和空数组都算没有值。 */
export function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

/** 读数字字段；高德有的接口给字符串，有的给数字。 */
export function number(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  const raw = text(value);
  if (raw === undefined) return undefined;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/** 读数组字段；不是数组就当空数组。 */
export function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** 读对象字段；高德用空数组表示没有这个对象。 */
export function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/** 读 "经度,纬度"。 */
export function lngLat(value: unknown): LngLat | undefined {
  const raw = text(value);
  if (!raw) return undefined;
  const [lng, lat] = raw.split(',').map(Number);
  if (lng === undefined || lat === undefined || !Number.isFinite(lng) || !Number.isFinite(lat)) return undefined;
  return { lng, lat };
}

/** 写成高德要的 "经度,纬度"，小数点后不超过 6 位。 */
export function formatLngLat(point: LngLat): string {
  return `${point.lng.toFixed(6)},${point.lat.toFixed(6)}`;
}

/** 读 "经度,纬度;经度,纬度;…" 形式的轨迹，丢掉解析不了的点。 */
export function polyline(value: unknown): LngLat[] {
  const points: LngLat[] = [];
  for (const part of text(value)?.split(';') ?? []) {
    const point = lngLat(part);
    if (point) points.push(point);
  }
  return points;
}

/** 把几段轨迹接成一条，去掉接缝处重复的点。 */
export function joinPolylines(parts: readonly LngLat[][]): LngLat[] {
  const points: LngLat[] = [];
  for (const part of parts) {
    for (const point of part) {
      const last = points.at(-1);
      if (last && last.lng === point.lng && last.lat === point.lat) continue;
      points.push(point);
    }
  }
  return points;
}

/** 按高德的分类码归到地图顶部的几个分类里；一个地点带多个分类码时以第一个为准。 */
export function categorize(typeCode: string | undefined): PlaceCategory {
  switch (typeCode?.slice(0, 2)) {
    case '05':
      return 'meal';
    case '06':
      return 'shopping';
    case '10':
      return 'lodging';
    case '11':
    case '14':
      return 'sight';
    case '15':
      return 'transport';
    default:
      return 'other';
  }
}

// 直辖市的区县代码是 110101 这种，所属的“城市”是 110000 而不是 110100。
const MUNICIPALITIES = new Set(['11', '12', '31', '50']);

/** 区县的行政区划代码换成所属城市一级的代码，查天气要用城市一级的。乡镇的代码是 9 位，只看前 6 位。 */
export function cityAdcode(adcode: string | undefined): string | undefined {
  const code = adcode?.trim().slice(0, 6);
  if (!code || !/^\d{6}$/.test(code)) return undefined;
  if (code.endsWith('00')) return code;
  const province = code.slice(0, 2);
  return MUNICIPALITIES.has(province) ? `${province}0000` : `${code.slice(0, 4)}00`;
}

/** 去掉“省 / 市 / 区 / 县”这类后缀，用来比较用户输入的地名和高德返回的行政区名。 */
export function baseName(name: string): string {
  return name.trim().replace(/(特别行政区|自治州|自治县|省|地区|林区|市|区|县|盟|旗)$/, '');
}

/**
 * 公交线路名后面跟着起终点站名，太长，去掉：
 * 197路(文三支路--南环路公交总站) → 197路；7路(节假日线)(城站火车站(地铁A1口)--灵隐) → 7路(节假日线)。
 */
export function shortenLineName(name: string): string {
  for (let start = 0; start < name.length; start += 1) {
    if (name[start] !== '(') continue;
    let depth = 0;
    for (let end = start; end < name.length; end += 1) {
      if (name[end] === '(') depth += 1;
      if (name[end] !== ')' || depth === 0) continue;
      depth -= 1;
      if (depth > 0) continue;
      if (end === name.length - 1 && name.slice(start, end).includes('--')) return name.slice(0, start);
      start = end;
      break;
    }
  }
  return name;
}

export { compact } from '../compact.js';
