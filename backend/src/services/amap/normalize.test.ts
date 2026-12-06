import { describe, expect, it } from 'vitest';
import type { LngLat } from '@trip/contract';
import {
  baseName,
  categorize,
  cityAdcode,
  compact,
  formatLngLat,
  joinPolylines,
  list,
  lngLat,
  number,
  polyline,
  record,
  shortenLineName,
  text,
} from './normalize.js';

const a: LngLat = { lng: 120.1, lat: 30.2 };
const b: LngLat = { lng: 120.2, lat: 30.3 };
const c: LngLat = { lng: 120.3, lat: 30.4 };

describe('读取高德的字段', () => {
  it('空串、空白、空数组都算没有值', () => {
    expect(text(' 西湖区 ')).toBe('西湖区');
    expect(text('  ')).toBeUndefined();
    expect(text([])).toBeUndefined();
    expect(text(undefined)).toBeUndefined();
    expect(text(12)).toBeUndefined();
  });

  it('数字字段：字符串和数字都认', () => {
    expect(number('4.8')).toBe(4.8);
    expect(number(3)).toBe(3);
    expect(number('')).toBeUndefined();
    expect(number([])).toBeUndefined();
    expect(number('abc')).toBeUndefined();
  });

  it('坐标', () => {
    expect(lngLat('120.101406,30.240826')).toEqual({ lng: 120.101406, lat: 30.240826 });
    expect(lngLat([])).toBeUndefined();
    expect(lngLat('120.1')).toBeUndefined();
    expect(lngLat('a,b')).toBeUndefined();
    expect(formatLngLat({ lng: 120.123456789, lat: 30.2 })).toBe('120.123457,30.200000');
  });

  it('对象字段：高德用空数组表示没有这个对象', () => {
    expect(record({ a: 1 })).toEqual({ a: 1 });
    expect(record([])).toBeUndefined();
    expect(record(null)).toBeUndefined();
    expect(list(null)).toEqual([]);
    expect(list([1])).toEqual([1]);
  });

  it('轨迹：丢掉解析不了的点，拼接时去掉接缝处重复的点', () => {
    expect(polyline('120.1,30.2;120.2,30.3;bad;120.3,30.4')).toEqual([a, b, c]);
    expect(joinPolylines([[a, b], [b, c]])).toEqual([a, b, c]);
    expect(joinPolylines([[], [a], [], [a]])).toEqual([a]);
    expect(joinPolylines([[], []])).toEqual([]);
  });

  it('compact 去掉值为 undefined 的字段', () => {
    expect(compact({ name: '灵隐寺', tel: undefined, photos: undefined })).toEqual({ name: '灵隐寺' });
  });
});

describe('分类与行政区划', () => {
  it('按分类码归到地图上的几个分类，带多个分类码时以第一个为准', () => {
    expect(categorize('110202')).toBe('sight');
    expect(categorize('050117')).toBe('meal');
    expect(categorize('100103|050000')).toBe('lodging');
    expect(categorize('050100|100100')).toBe('meal');
    expect(categorize('060101')).toBe('shopping');
    expect(categorize('150200')).toBe('transport');
    expect(categorize('140101')).toBe('sight');
    expect(categorize('190104')).toBe('other');
    expect(categorize(undefined)).toBe('other');
  });

  it('区县代码换成城市代码，直辖市的区县换成全市代码', () => {
    expect(cityAdcode('330106')).toBe('330100');
    expect(cityAdcode('330100')).toBe('330100');
    expect(cityAdcode('110101')).toBe('110000');
    expect(cityAdcode('310115')).toBe('310000');
    expect(cityAdcode('419001')).toBe('419000');
    expect(cityAdcode('')).toBeUndefined();
    expect(cityAdcode(undefined)).toBeUndefined();
    expect(cityAdcode('abc')).toBeUndefined();
  });

  it('比较地名时忽略省市区县的后缀', () => {
    expect(baseName('杭州市')).toBe('杭州');
    expect(baseName('西湖区')).toBe('西湖');
    expect(baseName(' 浙江省 ')).toBe('浙江');
    expect(baseName('杭州')).toBe('杭州');
  });
});

describe('公交线路名', () => {
  it('去掉括号里的起终点站名', () => {
    expect(shortenLineName('197路(文三支路--南环路公交总站)')).toBe('197路');
    expect(shortenLineName('7路(节假日线)(城站火车站(地铁A1口)--灵隐)')).toBe('7路(节假日线)');
    expect(shortenLineName('4路(环线)')).toBe('4路(环线)');
    expect(shortenLineName('地铁1号线')).toBe('地铁1号线');
    expect(shortenLineName('197路(文三支路--南环路')).toBe('197路(文三支路--南环路');
  });
});
