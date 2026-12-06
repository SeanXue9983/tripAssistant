import type {
  Destination,
  LngLat,
  Place,
  PlacePage,
  RouteLeg,
  Suggestion,
  TravelMode,
  WeatherDay,
  WeatherForecast,
} from '@trip/contract';
import { AmapError, type AmapParams } from './client.js';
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

/** 地图上的分类入口，各自对应高德的一组分类码。 */
export const PLACE_CATEGORY_IDS = ['sight', 'meal', 'lodging', 'shopping', 'airport', 'trainStation'] as const;
export type PlaceCategoryId = (typeof PLACE_CATEGORY_IDS)[number];

const PLACE_TYPES: Record<PlaceCategoryId, string> = {
  sight: '110000',
  meal: '050000',
  lodging: '100000',
  shopping: '060000',
  airport: '150104',
  trainStation: '150200',
};

export interface PlaceQuery {
  keyword?: string;
  category?: PlaceCategoryId;
  /** 城市名或区县名，把关键词搜索限制在这一个范围里。 */
  region?: string;
  /** 给了中心点就改用周边搜索，结果按距离从近到远排。 */
  center?: LngLat;
  radiusMeters?: number;
  page?: number;
  pageSize?: number;
}

/** 服务只用到客户端的 get；单独声明类型是为了测试时可以换成一个假的。 */
export type Transport = (path: string, params: AmapParams) => Promise<Record<string, unknown>>;

interface District {
  name: string;
  adcode: string;
  center: LngLat;
  level: string;
}

/** 地理编码的结果。 */
interface Geocoded {
  formattedAddress?: string;
  province?: string;
  city?: string;
  district?: string;
  adcode?: string;
  center: LngLat;
  level?: string;
}

/** 行政区接口里算得上“一座城”的级别；乡镇级的名字太常见，不靠名字认。 */
const DISTRICT_LEVELS = new Set(['province', 'city', 'district']);

/** 地理编码里对应省、市、区县的级别。 */
const AREA_LEVELS = new Set(['省', '市', '区县']);

const WEATHER_TTL_MS = 30 * 60 * 1000;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

const squash = (value: string) => value.replace(/\s+/g, '').toLowerCase();

/** 用户输入的地名和一个候选名字是不是指同一个地方：一个包含另一个就算，忽略空格和大小写。 */
function sameName(keyword: string, candidate: string): boolean {
  const wanted = squash(keyword);
  const found = squash(candidate);
  return found.length >= 2 && (found.includes(wanted) || wanted.includes(found));
}

/** 把高德的一个 POI 整理成前端要的样子；没有编号、名称或坐标的条目丢掉。 */
function toPlace(item: unknown): Place | undefined {
  const poi = record(item);
  const poiId = text(poi?.id);
  const name = text(poi?.name);
  const location = lngLat(poi?.location);
  if (!poi || !poiId || !name || !location) return undefined;

  const typeCode = text(poi.typecode);
  const business = record(poi.business);
  const photoUrls = list(poi.photos)
    .map((photo) => text(record(photo)?.url))
    .filter((url): url is string => url !== undefined)
    .slice(0, 5);

  return compact({
    poiId,
    name,
    location,
    category: categorize(typeCode),
    typeCode,
    typeName: text(poi.type),
    address: text(poi.address),
    province: text(poi.pname),
    city: text(poi.cityname),
    district: text(poi.adname),
    adcode: text(poi.adcode),
    rating: number(business?.rating),
    cost: number(business?.cost),
    openTimeToday: text(business?.opentime_today),
    openTimeWeek: text(business?.opentime_week),
    tel: text(business?.tel),
    tag: text(business?.keytag),
    photoUrls: photoUrls.length > 0 ? photoUrls : undefined,
    distanceMeters: number(poi.distance),
  });
}

/** 高德在 Web 服务接口里给出的地点、天气、路线等数据。 */
export class AmapService {
  private readonly weatherCache = new Map<string, { at: number; forecast: WeatherForecast }>();

  constructor(private readonly transport: Transport) {}

  /**
   * 目的地输入框的补全。
   * 行政区这一级的提示没有地点编号和坐标（高德给的是空数组），选中后由 resolveDestination 补全。
   */
  async suggest(keyword: string, city?: string): Promise<Suggestion[]> {
    const body = await this.transport('/v3/assistant/inputtips', {
      keywords: keyword,
      city: city?.trim() || undefined,
      city_limit: city?.trim() ? 'true' : undefined,
    });

    const suggestions: Suggestion[] = [];
    for (const item of list(body.tips)) {
      const tip = record(item);
      const name = text(tip?.name);
      if (!name) continue;
      const poiId = text(tip?.id);
      const typeCode = text(tip?.typecode);
      // 行政区提示的 adcode 不可靠（“杭州市”给的是 330102），不往下传
      const suggestion: Suggestion = {
        name,
        district: text(tip?.district),
        adcode: poiId ? text(tip?.adcode) : undefined,
        kind: poiId ? 'place' : 'city',
        poiId,
        location: lngLat(tip?.location),
        category: poiId && typeCode ? categorize(typeCode) : undefined,
      };
      suggestions.push(compact(suggestion));
    }
    return suggestions;
  }

  /**
   * 查名字恰好对得上的省、市或区县的中心点和代码。
   * 对不上名字的不算，乡镇级的也不算（“断桥镇”“乌镇镇”这种名字全国各地都有），有歧义时同样当作没查到。
   */
  async lookupDistrict(keyword: string): Promise<District | undefined> {
    const body = await this.transport('/v3/config/district', { keywords: keyword, subdistrict: 0 });

    const wanted = baseName(keyword);
    const found: District[] = [];
    for (const item of list(body.districts)) {
      const district = record(item);
      const adcode = text(district?.adcode);
      const center = lngLat(district?.center);
      const name = text(district?.name);
      const level = text(district?.level) ?? '';
      if (!district || !adcode || !center || !name) continue;
      if (baseName(name) !== wanted) continue;
      if (level && !DISTRICT_LEVELS.has(level)) continue;
      found.push({ name, adcode, center, level });
    }
    return found.length === 1 ? found[0] : undefined;
  }

  /**
   * 地理编码：把“浙江省杭州市西湖区”这样的完整行政区路径换成中心和代码。
   * 只适合完整路径。单独一个地名它会搜出一堆同名的村庄和小区，所以不拿它解析普通地名。
   */
  private async geocode(address: string): Promise<Geocoded | undefined> {
    let body: Record<string, unknown>;
    try {
      body = await this.transport('/v3/geocode/geo', { address });
    } catch (error) {
      // 高德认不出的地址会直接报错（30001），按查不到处理
      if (error instanceof AmapError && error.kind === 'remote') return undefined;
      throw error;
    }

    const first = list(body.geocodes).map(record)[0];
    const center = lngLat(first?.location);
    if (!first || !center) return undefined;
    return compact({
      formattedAddress: text(first.formatted_address),
      province: text(first.province),
      city: text(first.city),
      district: text(first.district),
      adcode: text(first.adcode),
      center,
      level: text(first.level),
    });
  }

  /**
   * 一个行政区条目的中心和代码。行政区接口只认单个名字，带完整上级行政区的路径要用地理编码才认得出是哪个“西湖区”。
   */
  private async resolveArea(name: string, parent: string): Promise<Destination | undefined> {
    // “杭州市”的上级是“浙江省杭州市”，路径里已经带着它自己；“乌镇镇”的上级只到“浙江省嘉兴市桐乡市”，要补上
    const appended = !baseName(parent).endsWith(baseName(name));
    const geocoded = await this.geocode(appended ? `${parent}${name}` : parent);
    if (!geocoded?.adcode) return undefined;
    const isArea = !geocoded.level || AREA_LEVELS.has(geocoded.level);
    // 补上去的名字没被认出来，只认到了上级行政区：行政区中心不能代表要找的地方
    if (appended && isArea) return undefined;
    return {
      kind: isArea ? 'city' : 'place',
      name,
      adcode: cityAdcode(geocoded.adcode) ?? geocoded.adcode,
      center: geocoded.center,
      province: geocoded.province,
    };
  }

  /**
   * 把用户输入的目的地变成带坐标和行政区划代码的对象。
   * 是省、市、区县就取行政区的中心，否则取高德排第一的地点；从输入提示里选过的，带着线索来就不会认错。
   */
  async resolveDestination(keyword: string, hints: { poiId?: string; district?: string } = {}): Promise<Destination> {
    const name = keyword.trim();
    if (!name) throw new AmapError('invalid', '请输入目的地');

    const asPlace = (place: Place): Destination => ({
      kind: 'place',
      name: place.name,
      adcode: cityAdcode(place.adcode) ?? '',
      center: place.location,
      province: place.province,
      poiId: place.poiId,
    });

    if (hints.poiId) return asPlace(await this.placeDetail(hints.poiId));

    const parent = hints.district?.trim();
    if (parent) {
      const area = await this.resolveArea(name, parent);
      if (area) return area;
    }

    const district = await this.lookupDistrict(name);
    if (district) {
      return {
        kind: 'city',
        name: district.name,
        adcode: cityAdcode(district.adcode) ?? district.adcode,
        center: district.center,
      };
    }

    // 高德找不到相符的地点时会模糊匹配出一个不相干的地方，所以要看名字对不对得上
    const top = (await this.search({ keyword: name, pageSize: 1 })).places[0];
    if (top && sameName(name, top.name)) return asPlace(top);

    // 对不上时多半是别名（“小蛮腰”）或者错别字（“西糊”“抗州”）。输入提示这时比搜索靠谱，以它排第一的候选为准，
    // 和在候选列表里选第一项是一回事；输入提示里的行政区条目还能把打错的城市名认回来。
    const tips = await this.suggest(name);
    const first = tips.find((tip) => (tip.poiId && tip.location) || tip.district);
    if (!first) throw new AmapError('not_found', `没有找到“${name}”这个地方，换个写法，或者从候选列表里选一个`);

    // 例外：输入的字面正好是某家店铺的名字，而高德搜索排第一的是景区——“小蛮腰”对应的是广州塔，不是同名的小店
    const isAlias =
      top && first.poiId && first.location && first.poiId !== top.poiId && top.category === 'sight' && first.category !== 'sight' &&
      squash(first.name).includes(squash(name));
    if (isAlias && top) return asPlace(top);

    if (first.poiId && first.location) {
      return {
        kind: 'place',
        name: first.name,
        adcode: cityAdcode(first.adcode) ?? '',
        center: first.location,
        poiId: first.poiId,
      };
    }
    if (first.district) {
      const area = await this.resolveArea(first.name, first.district);
      if (area) return area;
    }

    // 行政区条目没认出来时，退回到搜索第一名
    if (top) return asPlace(top);
    throw new AmapError('not_found', `没有找到“${name}”这个地方，换个写法，或者从候选列表里选一个`);
  }

  /** 搜索地点：给了中心点用周边搜索，否则用关键词搜索（可以用分类代替关键词）。 */
  async search(query: PlaceQuery): Promise<PlacePage> {
    const page = query.page ?? 1;
    const pageSize = clamp(query.pageSize ?? 10, 1, 25);
    const types = query.category ? PLACE_TYPES[query.category] : undefined;
    const keyword = query.keyword?.trim() || undefined;
    const common: AmapParams = { page_size: pageSize, page_num: page, show_fields: 'business,photos' };

    let body: Record<string, unknown>;
    if (query.center) {
      body = await this.transport('/v5/place/around', {
        ...common,
        location: formatLngLat(query.center),
        radius: clamp(query.radiusMeters ?? 2000, 1, 50_000),
        keywords: keyword,
        types,
        sort_rule: 'distance',
      });
    } else {
      if (!keyword && !types) throw new AmapError('invalid', '搜索地点需要关键词或分类');
      // 只按分类搜而不限城市，高德会把全国范围内最冷门的地方翻出来
      if (!keyword && !query.region) throw new AmapError('invalid', '按分类搜索需要指定城市');
      body = await this.transport('/v5/place/text', {
        ...common,
        keywords: keyword,
        types,
        region: query.region?.trim() || undefined,
        city_limit: query.region?.trim() ? 'true' : undefined,
      });
    }

    const places = list(body.pois).map(toPlace).filter((place): place is Place => place !== undefined);
    const total = number(body.count) ?? places.length;
    return { places, total, page, pageSize, hasMore: page * pageSize < total };
  }

  async placeDetail(poiId: string): Promise<Place> {
    const body = await this.transport('/v5/place/detail', { id: poiId, show_fields: 'business,photos' });
    const place = list(body.pois).map(toPlace).find((item) => item !== undefined);
    if (!place) throw new AmapError('not_found', '没有查到这个地点的详情');
    return place;
  }

  /** 未来几天的天气预报，按城市代码缓存半小时：高德一天只更新几次，没必要每次都去取。 */
  async weather(adcode: string): Promise<WeatherForecast> {
    const cached = this.weatherCache.get(adcode);
    if (cached && Date.now() - cached.at < WEATHER_TTL_MS) return cached.forecast;

    const body = await this.transport('/v3/weather/weatherInfo', { city: adcode, extensions: 'all' });
    const forecast = list(body.forecasts).map(record)[0];
    if (!forecast) throw new AmapError('not_found', '没有查到这个地区的天气');

    const days: WeatherDay[] = [];
    for (const item of list(forecast.casts)) {
      const cast = record(item);
      const dayWeather = text(cast?.dayweather);
      if (!cast || !dayWeather) continue;
      days.push({
        date: text(cast.date) ?? '',
        week: number(cast.week),
        dayWeather,
        nightWeather: text(cast.nightweather) ?? dayWeather,
        dayTemp: number(cast.daytemp) ?? number(cast.daytemp_float),
        nightTemp: number(cast.nighttemp) ?? number(cast.nighttemp_float),
        dayWind: text(cast.daywind),
        nightWind: text(cast.nightwind),
        dayPower: text(cast.daypower),
        nightPower: text(cast.nightpower),
      });
    }

    const value: WeatherForecast = {
      city: text(forecast.city) ?? '',
      adcode: text(forecast.adcode) ?? adcode,
      province: text(forecast.province) ?? '',
      reportTime: text(forecast.reporttime) ?? '',
      days,
    };
    this.weatherCache.set(adcode, { at: Date.now(), forecast: value });
    return value;
  }

  /**
   * 两点之间的路线。公交路线需要所在城市的代码。
   * 跨城的路线上万个轨迹点，只要摘要（“如何到达”卡片）时把 withPolyline 关掉。
   */
  async route(
    mode: TravelMode,
    origin: LngLat,
    destination: LngLat,
    cityAdcode?: string,
    { withPolyline = true }: { withPolyline?: boolean } = {},
  ): Promise<RouteLeg> {
    const ends = { origin: formatLngLat(origin), destination: formatLngLat(destination) };
    if (mode === 'transit') return this.transitRoute(ends, cityAdcode, withPolyline);

    const body = await this.transport(mode === 'walk' ? '/v3/direction/walking' : '/v3/direction/driving', {
      ...ends,
      strategy: mode === 'drive' ? '32' : undefined,
    });
    const path = list(record(body.route)?.paths).map(record)[0];
    if (!path) throw new AmapError('not_found', '没有找到可行的路线');

    return compact({
      mode,
      distanceMeters: number(path.distance) ?? 0,
      durationSeconds: number(path.duration) ?? 0,
      polyline: withPolyline ? joinPolylines(list(path.steps).map((step) => polyline(record(step)?.polyline))) : [],
      tolls: mode === 'drive' ? number(path.tolls) : undefined,
      tollRoadMeters: mode === 'drive' ? number(path.toll_distance) : undefined,
      trafficLights: mode === 'drive' ? number(path.traffic_lights) : undefined,
    });
  }

  /** 一次最多问 20 个起点，多了分批。 */
  private static readonly ORDER_BATCH = 20;

  /**
   * 把一组点按驾车时间排成顺路的一条：第一个点固定为起点，其余用高德的批量距离接口
   * 逐个挑最近的一站（贪心）。返回原始下标的新顺序。
   */
  async optimizeOrder(points: LngLat[]): Promise<number[]> {
    if (points.length <= 1) return points.map((_, index) => index);

    const remaining = new Set<number>();
    for (let index = 1; index < points.length; index += 1) remaining.add(index);
    const first = points.at(0);
    if (!first) return points.map((_, index) => index);
    const order: number[] = [0];
    let current = first;

    while (remaining.size > 0) {
      const candidates = [...remaining];
      let best: { index: number; seconds: number } | undefined;
      for (let from = 0; from < candidates.length; from += AmapService.ORDER_BATCH) {
        const batch = candidates.slice(from, from + AmapService.ORDER_BATCH);
        const origins = batch
          .map((index) => points[index])
          .filter((point) => point !== undefined)
          .map((point) => formatLngLat(point))
          .join('|');
        const body = await this.transport('/v3/distance', {
          origins,
          destination: formatLngLat(current),
          type: '1',
        });
        for (const item of list(body.results)) {
          const result = record(item);
          // 高德的 origin_id 按 origins 参数的顺序从 1 开始编号
          const index = batch[Number(result?.origin_id) - 1];
          if (index === undefined) continue;
          const seconds = number(result?.duration) ?? Number.POSITIVE_INFINITY;
          if (!best || seconds < best.seconds) best = { index, seconds };
        }
      }
      if (!best) throw new AmapError('remote', '没有算出路线顺序，请稍后再试');
      remaining.delete(best.index);
      order.push(best.index);
      const next = points[best.index];
      if (!next) throw new AmapError('remote', '没有算出路线顺序，请稍后再试');
      current = next;
    }
    return order;
  }

  private async transitRoute(ends: { origin: string; destination: string }, adcode?: string, withPolyline = true): Promise<RouteLeg> {
    if (!adcode) throw new AmapError('invalid', '查公交路线需要指定所在城市');
    const body = await this.transport('/v3/direction/transit/integrated', { ...ends, city: adcode, strategy: 0 });

    const transit = list(record(body.route)?.transits).map(record)[0];
    if (!transit) throw new AmapError('not_found', '没有找到可行的公交路线');

    const parts: LngLat[][] = [];
    const lines: string[] = [];
    let rideMeters = 0;
    for (const item of list(transit.segments)) {
      const segment = record(item);
      const walking = record(segment?.walking);
      if (walking) parts.push(...list(walking.steps).map((step) => polyline(record(step)?.polyline)));

      // 一段里高德会给出几趟可坐的车，走向大致一样，画第一趟就够
      const line = list(record(segment?.bus)?.buslines).map(record)[0];
      if (!line) continue;
      parts.push(polyline(line.polyline));
      rideMeters += number(line.distance) ?? 0;
      const name = shortenLineName(text(line.name) ?? '');
      if (name && !lines.includes(name)) lines.push(name);
    }

    const walkingDistance = number(transit.walking_distance);
    return compact({
      mode: 'transit' as const,
      distanceMeters: walkingDistance === undefined ? rideMeters : walkingDistance + rideMeters,
      durationSeconds: number(transit.duration) ?? 0,
      polyline: withPolyline ? joinPolylines(parts) : [],
      lines,
      walkingDistanceMeters: walkingDistance,
      cost: number(transit.cost),
    });
  }
}
