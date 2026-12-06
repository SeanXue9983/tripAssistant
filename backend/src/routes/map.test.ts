import { describe, expect, it } from 'vitest';
import { proxyTarget } from './map.js';

describe('proxyTarget', () => {
  it('按高德的规则分流到不同的服务器，并在查询串末尾带上安全密钥', () => {
    expect(proxyTarget('/_AMapService/v4/map/styles?z=12&x=1', 'code')).toBe('https://webapi.amap.com/v4/map/styles?z=12&x=1&jscode=code');
    expect(proxyTarget('/_AMapService/v3/vectormap?z=12', 'code')).toBe('https://fmap01.amap.com/v3/vectormap?z=12&jscode=code');
    expect(proxyTarget('/_AMapService/cloudrecon/reyc?x=1', 'code')).toBe('https://webapi.amap.com/cloudrecon/reyc?x=1&jscode=code');
    expect(proxyTarget('/_AMapService/v3/geocode/regeo?location=120,30', 'code')).toBe('https://restapi.amap.com/v3/geocode/regeo?location=120,30&jscode=code');
  });

  it('JS API 重复带了代理前缀时只算一次', () => {
    expect(proxyTarget('/_AMapService/_AMapService/v3/vectormap?z=1', 'code')).toBe('https://fmap01.amap.com/v3/vectormap?z=1&jscode=code');
  });

  it('没有查询串、密钥里有特殊字符时也能拼对', () => {
    expect(proxyTarget('/_AMapService/v4/map/styles', 'a&b')).toBe('https://webapi.amap.com/v4/map/styles?jscode=a%26b');
  });

  it('路径里的百分号编码保持原样', () => {
    expect(proxyTarget('/_AMapService/v3/place/text?keywords=%E6%9D%AD%E5%B7%9E', 'code')).toBe(
      'https://restapi.amap.com/v3/place/text?keywords=%E6%9D%AD%E5%B7%9E&jscode=code',
    );
  });
});
