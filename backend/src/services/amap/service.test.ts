import { afterEach, describe, expect, it, vi } from 'vitest';
import { AmapError, type AmapParams } from './client.js';
import { AmapService, type Transport } from './service.js';

type Reply = Record<string, unknown> | ((params: AmapParams) => Record<string, unknown>);

/** 造一个按接口路径给返回的假客户端，并记下每一次调用。下面的返回样例都取自高德的真实响应。 */
function fakeTransport(replies: Record<string, Reply>) {
  const calls: { path: string; params: AmapParams }[] = [];
  const transport: Transport = async (path, params) => {
    calls.push({ path, params });
    const reply = replies[path];
    if (!reply) throw new Error(`测试没有准备 ${path} 的返回`);
    return typeof reply === 'function' ? reply(params) : reply;
  };
  return { transport, calls };
}

const LINGYIN_POI = {
  name: '灵隐寺',
  id: 'B023B02842',
  location: '120.101406,30.240826',
  type: '风景名胜;风景名胜;国家级景点',
  typecode: '110202',
  pname: '浙江省',
  cityname: '杭州市',
  adname: '西湖区',
  adcode: '330106',
  address: '法云弄1号',
  business: {
    opentime_today: '07:30-18:00',
    keytag: '寺庙',
    rating: '4.8',
    business_area: '灵隐',
    rectag: '禅茶一味',
    opentime_week: '周一至周日 07:30-18:00',
  },
  photos: [
    { title: '夏季', url: 'http://store.is.autonavi.com/showpic/4aa0a6a1b6ee72c9833441f363cbb43a' },
    { title: '', url: 'http://store.is.autonavi.com/showpic/c7cccce2249dbb7aa013ee0b06888e9d' },
    { title: '', url: 'http://store.is.autonavi.com/showpic/69e2dbe5322886d53ed57057e9ab5514' },
  ],
  distance: '',
};

const WEST_LAKE_POI = {
  name: '杭州西湖风景名胜区',
  id: 'B023B13L9M',
  location: '120.121358,30.222692',
  typecode: '110202',
  pname: '浙江省',
  cityname: '杭州市',
  adname: '西湖区',
  adcode: '330106',
  distance: '',
};

const HANGZHOU = { citycode: '0571', adcode: '330100', name: '杭州市', center: '120.209903,30.246566', level: 'city', districts: [] };
const HANGZHOU_GEOCODE = {
  geocodes: [
    { formatted_address: '浙江省杭州市', province: '浙江省', city: '杭州市', district: [], adcode: '330100', location: '120.209903,30.246566', level: '市' },
  ],
};
const CANTON_TOWER = { name: '广州塔', id: 'B00140WBI1', location: '113.324553,23.106414', typecode: '110202', pname: '广东省', cityname: '广州市', adcode: '440105', distance: '' };
const HANGZHOU_XIHU = { citycode: '0571', adcode: '330106', name: '西湖区', center: '120.13,30.26', level: 'district', districts: [] };
const NANCHANG_XIHU = { citycode: '0791', adcode: '360103', name: '西湖区', center: '115.88,28.66', level: 'district', districts: [] };

const FORECAST = {
  city: '杭州市',
  adcode: '330100',
  province: '浙江',
  reporttime: '2026-12-06 17:35:35',
  casts: [
    { date: '2026-12-06', week: '7', dayweather: '小雨', nightweather: '中雨', daytemp: '27', nighttemp: '18', daywind: '西南', nightwind: '西南', daypower: '1-3', nightpower: '1-3', daytemp_float: '27.0', nighttemp_float: '18.0' },
    { date: '2026-12-07', week: '1', dayweather: '小雨', nightweather: '中雨', daytemp: '25', nighttemp: '9', daywind: '西南', nightwind: '西南', daypower: '1-3', nightpower: '1-3', daytemp_float: '25.0', nighttemp_float: '9.0' },
  ],
};

const BUS_197 = {
  departure_stop: { name: '植物园(玉泉)', id: '900000118941010', location: '120.127667,30.252070' },
  arrival_stop: { name: '于谦祠', id: '900000118941054', location: '120.133221,30.228103' },
  name: '197路(文三支路--南环路公交总站)',
  type: '普通公交线路',
  distance: '3451',
  duration: '1044',
  polyline: '120.127667,30.252070;120.127563,30.251996;120.127231,30.251793',
  via_num: '4',
  via_stops: [],
};
const BUS_7 = {
  departure_stop: { name: '新新饭店', id: '900000216705039', location: '120.141061,30.254766' },
  name: '7路(节假日线)(城站火车站(地铁A1口)--灵隐)',
  type: '普通公交线路',
  distance: '2099',
  duration: '941',
  polyline: '120.133221,30.228103;120.141061,30.254766',
};

afterEach(() => vi.restoreAllMocks());

describe('suggest', () => {
  it('地点带坐标；行政区这条提示没有坐标，也不往下传不可靠的 adcode', async () => {
    const { transport, calls } = fakeTransport({
      '/v3/assistant/inputtips': {
        tips: [
          { ...WEST_LAKE_POI, district: '浙江省杭州市西湖区', address: '西湖街道龙井路1号', city: [] },
          { id: [], name: '杭州市', district: '浙江省杭州市', adcode: '330102', location: [], address: '上城区', typecode: '190104', city: [] },
          { id: [], name: '', district: [], location: [] },
        ],
      },
    });
    const service = new AmapService(transport);

    const suggestions = await service.suggest('杭州', '杭州');

    expect(calls[0]?.params).toEqual({ keywords: '杭州', city: '杭州', city_limit: 'true' });
    expect(suggestions).toEqual([
      {
        name: '杭州西湖风景名胜区',
        district: '浙江省杭州市西湖区',
        adcode: '330106',
        kind: 'place',
        poiId: 'B023B13L9M',
        location: { lng: 120.121358, lat: 30.222692 },
        category: 'sight',
      },
      { name: '杭州市', district: '浙江省杭州市', kind: 'city' },
    ]);
  });

  it('不传城市时不限制城市', async () => {
    const { transport, calls } = fakeTransport({ '/v3/assistant/inputtips': { tips: [] } });

    await new AmapService(transport).suggest('西湖');

    expect(calls[0]?.params).toEqual({ keywords: '西湖' });
  });
});

describe('resolveDestination', () => {
  it('输入的是行政区：取行政区的中心和代码', async () => {
    const { transport, calls } = fakeTransport({ '/v3/config/district': { districts: [HANGZHOU] } });

    const destination = await new AmapService(transport).resolveDestination(' 杭州 ');

    expect(destination).toEqual({
      kind: 'city',
      name: '杭州市',
      adcode: '330100',
      center: { lng: 120.209903, lat: 30.246566 },
    });
    expect(calls.map((call) => call.path)).toEqual(['/v3/config/district']);
  });

  it('行政区对不上名字时不采用，改用地点搜索', async () => {
    const { transport, calls } = fakeTransport({
      // “西湖”同时匹配杭州和南昌的西湖区，不能随便挑一个
      '/v3/config/district': { districts: [HANGZHOU_XIHU, NANCHANG_XIHU] },
      '/v5/place/text': { count: '1', pois: [WEST_LAKE_POI] },
    });

    const destination = await new AmapService(transport).resolveDestination('西湖');

    expect(destination).toEqual({
      kind: 'place',
      name: '杭州西湖风景名胜区',
      adcode: '330100',
      center: { lng: 120.121358, lat: 30.222692 },
      province: '浙江省',
      poiId: 'B023B13L9M',
    });
    expect(calls[1]?.params).toMatchObject({ keywords: '西湖', page_size: 1, page_num: 1 });
    // 全国范围搜索：不限定城市
    expect(calls[1]?.params.region).toBeUndefined();
    expect(calls[1]?.params.city_limit).toBeUndefined();
  });

  it('乡镇级的行政区不靠名字认：交给地点搜索', async () => {
    const { transport, calls } = fakeTransport({
      // 全国叫“断桥镇”的地方不止一处，排在第一的在贵州
      '/v3/config/district': { districts: [{ name: '断桥镇', adcode: '520400', center: '105.651438,25.938588', level: 'street', districts: [] }] },
      '/v5/place/text': { count: '1', pois: [{ ...WEST_LAKE_POI, name: '杭州西湖风景名胜区-断桥残雪', location: '120.151347,30.258151' }] },
    });

    const destination = await new AmapService(transport).resolveDestination('断桥');

    expect(destination).toMatchObject({ kind: 'place', name: '杭州西湖风景名胜区-断桥残雪', adcode: '330100' });
    expect(calls.map((call) => call.path)).toEqual(['/v3/config/district', '/v5/place/text']);
  });

  it('高德模糊匹配出来的不相干地点不采用：没有候选就当没找到', async () => {
    const { transport, calls } = fakeTransport({
      '/v3/config/district': { districts: [] },
      // 关键词完全对不上时，高德照样会返回一个勉强沾边的地点
      '/v5/place/text': { count: '1', pois: [{ ...WEST_LAKE_POI, name: '不存驿站', adcode: '110101', location: '116.488398,39.897831' }] },
      '/v3/assistant/inputtips': { tips: [] },
    });

    await expect(new AmapService(transport).resolveDestination('不存在的地名xyz')).rejects.toMatchObject({
      kind: 'not_found',
      message: '没有找到“不存在的地名xyz”这个地方，换个写法，或者从候选列表里选一个',
    });
    expect(calls.map((call) => call.path)).toEqual(['/v3/config/district', '/v5/place/text', '/v3/assistant/inputtips']);
  });

  it('别名：搜索第一名是景区，输入提示里只是同名的店铺，取搜索结果', async () => {
    const { transport } = fakeTransport({
      '/v3/config/district': { districts: [] },
      '/v5/place/text': { count: '1', pois: [CANTON_TOWER] },
      '/v3/assistant/inputtips': {
        tips: [{ id: [], name: '小蛮腰', district: [], location: [] }, { id: 'B0FFGSEN4T', name: '小蛮腰(越秀·中港皮具城店)', adcode: '440111', location: '113.26,23.2', typecode: '060101' }],
      },
    });

    const destination = await new AmapService(transport).resolveDestination('小蛮腰');

    expect(destination).toEqual({
      kind: 'place',
      name: '广州塔',
      adcode: '440100',
      center: { lng: 113.324553, lat: 23.106414 },
      province: '广东省',
      poiId: 'B00140WBI1',
    });
  });

  it('错别字：搜索第一名是别处的一条路，输入提示里是景区，取输入提示的', async () => {
    const { transport } = fakeTransport({
      '/v3/config/district': { districts: [] },
      '/v5/place/text': { count: '1', pois: [{ name: '灵隐道', id: 'BZD2Q203NG', location: '117.160177,39.125367', typecode: '190201', adcode: '120116' }] },
      '/v3/assistant/inputtips': {
        tips: [
          { id: [], name: '灵隐待', district: [], location: [] },
          { id: 'B023B14JEN', name: '灵隐', district: '浙江省杭州市西湖区', adcode: '330106', location: '120.1009,30.2412', typecode: '110202' },
        ],
      },
    });

    const destination = await new AmapService(transport).resolveDestination('灵隐待');

    expect(destination).toEqual({ kind: 'place', name: '灵隐', adcode: '330100', center: { lng: 120.1009, lat: 30.2412 }, poiId: 'B023B14JEN' });
  });

  it('候选和搜索第一名都是店铺时，以输入提示的为准', async () => {
    const { transport } = fakeTransport({
      '/v3/config/district': { districts: [] },
      '/v5/place/text': { count: '1', pois: [{ name: '小蛮腰音乐吧', id: 'B0L0DSNH2O', location: '113.3,23.1', typecode: '080600', adcode: '440104' }] },
      '/v3/assistant/inputtips': { tips: [{ id: 'B0FFGSEN4T', name: '小蛮腰(越秀·中港皮具城店)', adcode: '440111', location: '113.26,23.2', typecode: '060101' }] },
    });

    const destination = await new AmapService(transport).resolveDestination('小蛮腰吧');

    expect(destination).toEqual({ kind: 'place', name: '小蛮腰(越秀·中港皮具城店)', adcode: '440100', center: { lng: 113.26, lat: 23.2 }, poiId: 'B0FFGSEN4T' });
  });

  it('搜索没有结果、输入提示有候选时，用输入提示的', async () => {
    const { transport } = fakeTransport({
      '/v3/config/district': { districts: [] },
      '/v5/place/text': { count: '0', pois: [] },
      '/v3/assistant/inputtips': { tips: [{ id: 'B1', name: '西湖天地', adcode: '330106', location: '120.16,30.25', typecode: '060101' }] },
    });

    const destination = await new AmapService(transport).resolveDestination('西湖新天地');

    expect(destination).toEqual({ kind: 'place', name: '西湖天地', adcode: '330100', center: { lng: 120.16, lat: 30.25 }, poiId: 'B1' });
  });

  it('打错的城市名靠输入提示里的行政区条目认回来', async () => {
    const { transport, calls } = fakeTransport({
      '/v3/config/district': { districts: [] },
      '/v5/place/text': { count: '1', pois: [{ name: '杭州站', id: 'B023B07ERI', location: '120.18286,30.243482', typecode: '150200', adcode: '330102' }] },
      '/v3/assistant/inputtips': { tips: [{ id: [], name: '杭州市', district: '浙江省杭州市', adcode: '330100', location: [] }] },
      '/v3/geocode/geo': HANGZHOU_GEOCODE,
    });

    const destination = await new AmapService(transport).resolveDestination('抗州');

    expect(destination).toEqual({ kind: 'city', name: '杭州市', adcode: '330100', center: { lng: 120.209903, lat: 30.246566 }, province: '浙江省' });
    expect(calls.map((call) => call.path)).toEqual(['/v3/config/district', '/v5/place/text', '/v3/assistant/inputtips', '/v3/geocode/geo']);
  });

  it('从输入提示里选了城市条目：用地理编码认出是哪座城市', async () => {
    const { transport, calls } = fakeTransport({ '/v3/geocode/geo': HANGZHOU_GEOCODE });

    const destination = await new AmapService(transport).resolveDestination('杭州', { district: '浙江省杭州市' });

    expect(destination).toEqual({ kind: 'city', name: '杭州', adcode: '330100', center: { lng: 120.209903, lat: 30.246566 }, province: '浙江省' });
    expect(calls).toEqual([{ path: '/v3/geocode/geo', params: { address: '浙江省杭州市' } }]);
  });

  it('线索指向的就是行政区本身：当作行政区，不再搜索地点', async () => {
    const { transport, calls } = fakeTransport({
      '/v3/geocode/geo': {
        geocodes: [
          { formatted_address: '浙江省杭州市西湖区', province: '浙江省', city: '杭州市', district: '西湖区', adcode: '330106', location: '120.130396,30.259242', level: '区县' },
        ],
      },
    });

    const destination = await new AmapService(transport).resolveDestination('西湖区', { district: '浙江省杭州市西湖区' });

    expect(destination).toEqual({ kind: 'city', name: '西湖区', adcode: '330100', center: { lng: 120.130396, lat: 30.259242 }, province: '浙江省' });
    expect(calls).toEqual([{ path: '/v3/geocode/geo', params: { address: '浙江省杭州市西湖区' } }]);
  });

  it('带线索的名字地理编码没认出来、只认到了上级行政区时，不拿行政区的中心充数', async () => {
    const { transport, calls } = fakeTransport({
      '/v3/geocode/geo': {
        geocodes: [{ formatted_address: '浙江省杭州市西湖区', province: '浙江省', city: '杭州市', district: '西湖区', adcode: '330106', location: '120.130396,30.259242', level: '区县' }],
      },
      '/v3/config/district': { districts: [] },
      '/v5/place/text': { count: '1', pois: [{ ...WEST_LAKE_POI, name: '杭州西湖风景名胜区-断桥残雪', location: '120.151347,30.258151' }] },
    });

    const destination = await new AmapService(transport).resolveDestination('断桥', { district: '浙江省杭州市西湖区' });

    expect(destination).toMatchObject({ kind: 'place', name: '杭州西湖风景名胜区-断桥残雪', center: { lng: 120.151347, lat: 30.258151 } });
    expect(calls.map((call) => call.path)).toEqual(['/v3/geocode/geo', '/v3/config/district', '/v5/place/text']);
  });

  it('线索是乡镇：按地点处理，代码换成所属城市', async () => {
    const { transport, calls } = fakeTransport({
      '/v3/geocode/geo': {
        geocodes: [
          { formatted_address: '浙江省嘉兴市桐乡市乌镇镇', province: '浙江省', city: '嘉兴市', district: '桐乡市', adcode: '330483', location: '120.493792,30.741511', level: '乡镇' },
        ],
      },
    });

    const destination = await new AmapService(transport).resolveDestination('乌镇镇', { district: '浙江省嘉兴市桐乡市' });

    expect(destination).toEqual({ kind: 'place', name: '乌镇镇', adcode: '330400', center: { lng: 120.493792, lat: 30.741511 }, province: '浙江省' });
    expect(calls[0]?.params).toEqual({ address: '浙江省嘉兴市桐乡市乌镇镇' });
  });

  it('地理编码认不出这个地址时，接着走后面的步骤', async () => {
    const { transport, calls } = fakeTransport({
      '/v3/geocode/geo': () => {
        throw new AmapError('remote', '高德接口返回错误（30001）：ENGINE_RESPONSE_DATA_ERROR', '30001');
      },
      '/v3/config/district': { districts: [] },
      '/v5/place/text': { count: '1', pois: [WEST_LAKE_POI] },
    });

    const destination = await new AmapService(transport).resolveDestination('西湖', { district: '不知道哪里' });

    expect(destination).toMatchObject({ kind: 'place', name: '杭州西湖风景名胜区' });
    expect(calls.map((call) => call.path)).toEqual(['/v3/geocode/geo', '/v3/config/district', '/v5/place/text']);
  });

  it('地理编码因为网络问题失败时照常报错，不当作没找到', async () => {
    const { transport } = fakeTransport({
      '/v3/geocode/geo': () => {
        throw new AmapError('network', '连不上高德地图服务，请检查网络后重试');
      },
    });

    await expect(new AmapService(transport).resolveDestination('西湖', { district: '浙江省杭州市西湖区' })).rejects.toMatchObject({
      kind: 'network',
    });
  });

  it('带了地点编号：直接查详情', async () => {
    const { transport, calls } = fakeTransport({ '/v5/place/detail': { pois: [LINGYIN_POI] } });

    const destination = await new AmapService(transport).resolveDestination('灵隐寺', { poiId: 'B023B02842' });

    expect(destination).toEqual({
      kind: 'place',
      name: '灵隐寺',
      adcode: '330100',
      center: { lng: 120.101406, lat: 30.240826 },
      province: '浙江省',
      poiId: 'B023B02842',
    });
    expect(calls).toEqual([{ path: '/v5/place/detail', params: { id: 'B023B02842', show_fields: 'business,photos' } }]);
  });

  it('直辖市的区县代码换成全市代码', async () => {
    const { transport } = fakeTransport({
      '/v3/config/district': { districts: [] },
      '/v5/place/text': { count: '1', pois: [{ ...WEST_LAKE_POI, name: '天安门', adcode: '110101', location: '116.397499,39.908722' }] },
    });

    const destination = await new AmapService(transport).resolveDestination('天安门');

    expect(destination).toMatchObject({ kind: 'place', name: '天安门', adcode: '110000' });
  });

  it('名字对不上的行政区不采用', async () => {
    const { transport } = fakeTransport({
      '/v3/config/district': { districts: [{ citycode: '027', adcode: '420112', name: '东西湖区', center: '114.136295,30.620079', level: 'district', districts: [] }] },
    });

    expect(await new AmapService(transport).lookupDistrict('西湖区')).toBeUndefined();
  });

  it('找不到时报 not_found', async () => {
    const { transport } = fakeTransport({
      '/v3/config/district': { districts: [] },
      '/v5/place/text': { count: '0', pois: [] },
      '/v3/assistant/inputtips': { tips: [] },
    });

    await expect(new AmapService(transport).resolveDestination('不存在的地名')).rejects.toMatchObject({
      kind: 'not_found',
      message: '没有找到“不存在的地名”这个地方，换个写法，或者从候选列表里选一个',
    });
  });

  it('没有输入时报 invalid', async () => {
    const { transport } = fakeTransport({});

    await expect(new AmapService(transport).resolveDestination('  ')).rejects.toMatchObject({ kind: 'invalid' });
  });
});

describe('search', () => {
  it('给了中心点用周边搜索，结果按距离从近到远排', async () => {
    const { transport, calls } = fakeTransport({
      '/v5/place/around': {
        count: '3',
        pois: [
          { name: '西湖集(平湖秋月店)', id: 'B2', location: '120.146125,30.252175', typecode: '050100', distance: '444', business: { rating: '3.7', cost: '23.00' } },
          { name: '道泊咖啡', id: 'B3', location: '120.145375,30.251825', typecode: '050500', distance: '488', business: [], photos: [] },
        ],
      },
    });

    const page = await new AmapService(transport).search({ keyword: '茶', category: 'meal', center: { lng: 120.15, lat: 30.25 } });

    expect(calls[0]?.params).toEqual({
      page_size: 10,
      page_num: 1,
      show_fields: 'business,photos',
      location: '120.150000,30.250000',
      radius: 2000,
      keywords: '茶',
      types: '050000',
      sort_rule: 'distance',
    });
    expect(page).toMatchObject({
      total: 3,
      page: 1,
      pageSize: 10,
      hasMore: false,
      places: [
        { poiId: 'B2', category: 'meal', distanceMeters: 444, rating: 3.7, cost: 23 },
        { poiId: 'B3', category: 'meal', distanceMeters: 488 },
      ],
    });
    expect(page.places[1]).not.toHaveProperty('rating');
    expect(page.places[1]).not.toHaveProperty('photoUrls');
  });

  it('没给中心点用关键词搜索，并限制在指定的城市里', async () => {
    const { transport, calls } = fakeTransport({ '/v5/place/text': { count: '1', pois: [LINGYIN_POI] } });

    const page = await new AmapService(transport).search({ keyword: '灵隐寺', region: '杭州', page: 2, pageSize: 5 });

    expect(calls[0]?.params).toEqual({
      page_size: 5,
      page_num: 2,
      show_fields: 'business,photos',
      keywords: '灵隐寺',
      region: '杭州',
      city_limit: 'true',
    });
    expect(page).toMatchObject({ total: 1, page: 2, pageSize: 5, hasMore: false });
  });

  it('总数超过本页时告诉前端还有下一页', async () => {
    const { transport } = fakeTransport({ '/v5/place/text': { count: '37', pois: [LINGYIN_POI] } });

    const page = await new AmapService(transport).search({ keyword: '灵隐寺', pageSize: 10 });

    expect(page).toMatchObject({ total: 37, hasMore: true });
  });

  it('只按分类搜索必须指定城市', async () => {
    const { transport, calls } = fakeTransport({});

    await expect(new AmapService(transport).search({ category: 'sight' })).rejects.toMatchObject({
      kind: 'invalid',
      message: '按分类搜索需要指定城市',
    });
    expect(calls).toEqual([]);
  });

  it('既没有关键词也没有分类时报 invalid', async () => {
    const { transport } = fakeTransport({});

    await expect(new AmapService(transport).search({ region: '杭州' })).rejects.toMatchObject({ kind: 'invalid' });
  });

  it('每页条数限制在 1 到 25 之间', async () => {
    const { transport, calls } = fakeTransport({ '/v5/place/text': { count: '0', pois: [] } });

    await new AmapService(transport).search({ keyword: '灵隐寺', pageSize: 50 });

    expect(calls[0]?.params).toMatchObject({ page_size: 25 });
  });

  it('把高德的 POI 整理成前端要的字段', async () => {
    const { transport } = fakeTransport({
      '/v5/place/text': { count: '3', pois: [LINGYIN_POI, { name: '没有坐标的地点', id: 'B9' }, { name: '新望园·老杭州风味', id: 'B8', location: '120.135265,30.217031', typecode: '050100|100100', distance: [] }] },
    });

    const page = await new AmapService(transport).search({ keyword: '灵隐寺' });

    expect(page.places).toEqual([
      {
        poiId: 'B023B02842',
        name: '灵隐寺',
        location: { lng: 120.101406, lat: 30.240826 },
        category: 'sight',
        typeCode: '110202',
        typeName: '风景名胜;风景名胜;国家级景点',
        address: '法云弄1号',
        province: '浙江省',
        city: '杭州市',
        district: '西湖区',
        adcode: '330106',
        rating: 4.8,
        openTimeToday: '07:30-18:00',
        openTimeWeek: '周一至周日 07:30-18:00',
        tag: '寺庙',
        photoUrls: [
          'http://store.is.autonavi.com/showpic/4aa0a6a1b6ee72c9833441f363cbb43a',
          'http://store.is.autonavi.com/showpic/c7cccce2249dbb7aa013ee0b06888e9d',
          'http://store.is.autonavi.com/showpic/69e2dbe5322886d53ed57057e9ab5514',
        ],
      },
      { poiId: 'B8', name: '新望园·老杭州风味', location: { lng: 120.135265, lat: 30.217031 }, category: 'meal', typeCode: '050100|100100' },
    ]);
  });

  it('placeDetail 查不到时报 not_found', async () => {
    const { transport } = fakeTransport({ '/v5/place/detail': { pois: [] } });

    await expect(new AmapService(transport).placeDetail('B0')).rejects.toMatchObject({ kind: 'not_found' });
  });
});

describe('weather', () => {
  it('整理成按天的预报，并在半小时内复用缓存', async () => {
    const { transport, calls } = fakeTransport({ '/v3/weather/weatherInfo': { forecasts: [FORECAST] } });
    const service = new AmapService(transport);

    const forecast = await service.weather('330100');

    expect(calls[0]?.params).toEqual({ city: '330100', extensions: 'all' });
    expect(forecast).toEqual({
      city: '杭州市',
      adcode: '330100',
      province: '浙江',
      reportTime: '2026-12-06 17:35:35',
      days: [
        { date: '2026-12-06', week: 7, dayWeather: '小雨', nightWeather: '中雨', dayTemp: 27, nightTemp: 18, dayWind: '西南', nightWind: '西南', dayPower: '1-3', nightPower: '1-3' },
        { date: '2026-12-07', week: 1, dayWeather: '小雨', nightWeather: '中雨', dayTemp: 25, nightTemp: 9, dayWind: '西南', nightWind: '西南', dayPower: '1-3', nightPower: '1-3' },
      ],
    });

    await service.weather('330100');
    expect(calls).toHaveLength(1);

    // 换一个城市代码才再去取
    await service.weather('110000');
    expect(calls).toHaveLength(2);
  });

  it('过了半小时再取一次', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    const { transport, calls } = fakeTransport({ '/v3/weather/weatherInfo': { forecasts: [FORECAST] } });
    const service = new AmapService(transport);

    await service.weather('330100');
    now.mockReturnValue(1_000_000 + 31 * 60 * 1000);
    await service.weather('330100');

    expect(calls).toHaveLength(2);
  });

  it('高德对不认识的代码返回空结果，这时报 not_found', async () => {
    const { transport } = fakeTransport({ '/v3/weather/weatherInfo': { forecasts: [] } });

    await expect(new AmapService(transport).weather('999999')).rejects.toMatchObject({ kind: 'not_found' });
  });
});

describe('route', () => {
  it('步行路线：把每一步的轨迹接成一条', async () => {
    const { transport, calls } = fakeTransport({
      '/v3/direction/walking': {
        route: {
          paths: [
            {
              distance: '4951',
              duration: '3961',
              steps: [
                { instruction: '向西步行21米', polyline: '120.146293,30.252027;120.146254,30.251992' },
                { road: [] },
                { polyline: '120.146254,30.251992;120.1461,30.2519' },
              ],
            },
          ],
        },
      },
    });

    const leg = await new AmapService(transport).route('walk', { lng: 120.146293, lat: 30.252027 }, { lng: 120.13, lat: 30.23 });

    expect(calls[0]?.params).toEqual({ origin: '120.146293,30.252027', destination: '120.130000,30.230000' });
    expect(leg).toEqual({
      mode: 'walk',
      distanceMeters: 4951,
      durationSeconds: 3961,
      polyline: [
        { lng: 120.146293, lat: 30.252027 },
        { lng: 120.146254, lat: 30.251992 },
        { lng: 120.1461, lat: 30.2519 },
      ],
    });
  });

  it('驾车路线：按高德推荐的策略，带上过路费、收费路段长度和红绿灯个数', async () => {
    const { transport, calls } = fakeTransport({
      '/v3/direction/driving': {
        route: { paths: [{ distance: '150806', duration: '7079', tolls: '69', toll_distance: '134296', traffic_lights: '14', steps: [{ polyline: '120.619585,31.299379;120.21,30.29' }] }] },
      },
    });
    const service = new AmapService(transport);
    const from = { lng: 120.619585, lat: 31.299379 };
    const to = { lng: 120.212605, lat: 30.290846 };

    const leg = await service.route('drive', from, to);

    expect(calls[0]?.params).toEqual({ origin: '120.619585,31.299379', destination: '120.212605,30.290846', strategy: '32' });
    expect(leg).toEqual({
      mode: 'drive',
      distanceMeters: 150806,
      durationSeconds: 7079,
      tolls: 69,
      tollRoadMeters: 134296,
      trafficLights: 14,
      polyline: [{ lng: 120.619585, lat: 31.299379 }, { lng: 120.21, lat: 30.29 }],
    });
  });

  it('只要摘要时不带轨迹，其余数据照常（“如何到达”卡片用）', async () => {
    const { transport } = fakeTransport({
      '/v3/direction/driving': {
        route: { paths: [{ distance: '150806', duration: '7079', tolls: '69', toll_distance: '134296', traffic_lights: '14', steps: [{ polyline: '120.619585,31.299379;120.21,30.29' }] }] },
      },
    });

    const leg = await new AmapService(transport).route('drive', { lng: 120.619585, lat: 31.299379 }, { lng: 120.212605, lat: 30.290846 }, undefined, {
      withPolyline: false,
    });

    expect(leg).toEqual({ mode: 'drive', distanceMeters: 150806, durationSeconds: 7079, tolls: 69, tollRoadMeters: 134296, trafficLights: 14, polyline: [] });
  });

  it('市内驾车没有收费字段时也不报错', async () => {
    const { transport } = fakeTransport({
      '/v3/direction/driving': { route: { paths: [{ distance: '5669', duration: '1069', tolls: '0', toll_distance: '0', traffic_lights: '6', steps: [] }] } },
    });

    const leg = await new AmapService(transport).route('drive', { lng: 121.473701, lat: 31.230416 }, { lng: 121.499718, lat: 31.239703 });

    expect(leg).toMatchObject({ distanceMeters: 5669, tolls: 0, tollRoadMeters: 0, trafficLights: 6 });
  });

  it('公交路线：列出要坐的线路、票价和步行距离', async () => {
    const { transport, calls } = fakeTransport({
      '/v3/direction/transit/integrated': {
        route: {
          transits: [
            {
              duration: '3674',
              cost: '3.0',
              walking_distance: '2571',
              segments: [
                {
                  walking: { distance: '2115', steps: [{ polyline: '120.146294,30.252028;120.127670,30.252069' }] },
                  bus: { buslines: [BUS_197] },
                },
                {
                  walking: [],
                  bus: { buslines: [BUS_7, BUS_197] },
                },
              ],
            },
          ],
        },
      },
    });

    const leg = await new AmapService(transport).route('transit', { lng: 120.146294, lat: 30.252028 }, { lng: 120.141061, lat: 30.254766 }, '330100');

    expect(calls[0]?.params).toEqual({
      origin: '120.146294,30.252028',
      destination: '120.141061,30.254766',
      city: '330100',
      strategy: 0,
    });
    expect(leg).toEqual({
      mode: 'transit',
      distanceMeters: 2571 + 3451 + 2099,
      durationSeconds: 3674,
      polyline: [
        { lng: 120.146294, lat: 30.252028 },
        { lng: 120.12767, lat: 30.252069 },
        { lng: 120.127667, lat: 30.25207 },
        { lng: 120.127563, lat: 30.251996 },
        { lng: 120.127231, lat: 30.251793 },
        { lng: 120.133221, lat: 30.228103 },
        { lng: 120.141061, lat: 30.254766 },
      ],
      lines: ['197路', '7路(节假日线)'],
      walkingDistanceMeters: 2571,
      cost: 3,
    });
  });

  it('查公交必须指定城市', async () => {
    const { transport, calls } = fakeTransport({});

    await expect(
      new AmapService(transport).route('transit', { lng: 120.15, lat: 30.25 }, { lng: 120.13, lat: 30.23 }),
    ).rejects.toMatchObject({ kind: 'invalid', message: '查公交路线需要指定所在城市' });
    expect(calls).toEqual([]);
  });

  it('没有可行路线时报 not_found', async () => {
    const { transport } = fakeTransport({ '/v3/direction/walking': { route: { paths: [] } } });

    await expect(
      new AmapService(transport).route('walk', { lng: 120.15, lat: 30.25 }, { lng: 120.13, lat: 30.23 }),
    ).rejects.toMatchObject({ kind: 'not_found', message: '没有找到可行的路线' });
  });
});
