// 前后端共用的数据契约。
// 每个类型都由 JSON Schema 定义，TypeScript 类型从 Schema 推导，两边不会各写一份然后对不上。
import { arr, bool, int, lit, num, obj, oneOf, opt, str, union, type Static } from '@earendil-works/pi-schema';

// ---------- 地点 ----------

/** 地点类别，对应地图顶部的分类入口。 */
export const PlaceKind = oneOf(['sight', 'meal', 'lodging', 'shopping', 'transport']);
export type PlaceKind = Static<typeof PlaceKind>;

export const PLACE_KIND_LABELS: Record<PlaceKind, string> = {
  sight: '景点',
  meal: '美食',
  lodging: '酒店',
  shopping: '购物',
  transport: '交通',
};

/** 经纬度，高德坐标系。 */
export const LngLat = obj({
  lng: num({ description: '经度' }),
  lat: num({ description: '纬度' }),
});
export type LngLat = Static<typeof LngLat>;

/** 行程里引用的地点。坐标必填，否则在地图上画不出来。 */
export const PlaceRef = obj({
  name: str({ minLength: 1 }),
  poiId: opt(str()),
  address: opt(str()),
  location: LngLat,
  adcode: opt(str({ description: '行政区划代码，查询天气预报时使用' })),
});
export type PlaceRef = Static<typeof PlaceRef>;

// ---------- 时间与偏好 ----------

/** 固定日期，或只定天数与大致月份的灵活时间。 */
export const Schedule = union([
  obj({
    mode: lit('fixed'),
    startDate: str({ description: '出发日期，YYYY-MM-DD' }),
    endDate: str({ description: '返程日期，YYYY-MM-DD' }),
  }),
  obj({
    mode: lit('flexible'),
    days: int({ minimum: 1, maximum: 30 }),
    months: opt(arr(int({ minimum: 1, maximum: 12 }))),
  }),
]);
export type Schedule = Static<typeof Schedule>;

export const Pace = oneOf(['tight', 'moderate', 'relaxed']);
export const Lodging = oneOf(['comfort', 'upscale', 'luxury']);
export const Timing = oneOf(['early', 'late']);
export const Transport = oneOf(['walk', 'transit', 'drive']);

export const Preferences = obj({
  companions: opt(arr(str())),
  styles: opt(arr(str())),
  pace: opt(Pace),
  lodging: opt(Lodging),
  timing: opt(Timing),
  transport: opt(arr(Transport)),
  notes: opt(str({ description: '用户自己补充的要求' })),
});
export type Preferences = Static<typeof Preferences>;

// ---------- 行程 ----------

/** 行程里的一站。 */
export const Stop = obj({
  id: str(),
  kind: PlaceKind,
  name: str({ minLength: 1 }),
  poiId: opt(str({ description: '高德 POI 编号' })),
  address: opt(str()),
  location: opt(LngLat),
  startTime: opt(str({ description: '建议到达时间，HH:mm' })),
  minutes: opt(int({ minimum: 0, description: '建议停留的分钟数' })),
  cost: opt(num({ minimum: 0, description: '门票、人均消费或每晚房价，单位：元' })),
  rating: opt(num({ minimum: 0, maximum: 5 })),
  photoUrl: opt(str()),
  note: opt(str({ description: '一句话推荐理由或游览提示' })),
  bookingNote: opt(str({ description: '需要提前预约、限流或闭馆日的提醒' })),
});
export type Stop = Static<typeof Stop>;

/** 行程中的一天。 */
export const Day = obj({
  date: opt(str({ description: 'YYYY-MM-DD' })),
  title: opt(str()),
  summary: opt(str()),
  stops: arr(Stop),
});
export type Day = Static<typeof Day>;

/** 预算由后端按各站的费用汇总，单位：元；没有的花费就是 0。 */
export const Budget = obj({
  tickets: num({ description: '门票' }),
  meals: num({ description: '餐饮' }),
  lodging: num({ description: '住宿，按每个住宿站的房价累加' }),
  transport: num({ description: '交通' }),
  shopping: num({ description: '购物' }),
  total: num(),
});
export type Budget = Static<typeof Budget>;

export const TripStatus = oneOf(['draft', 'planning', 'ready', 'failed']);
export type TripStatus = Static<typeof TripStatus>;

export const TripSource = oneOf(['manual', 'ai']);
export type TripSource = Static<typeof TripSource>;

/** 线路里由用户或规划器决定的内容。 */
const TRIP_FIELDS = {
  title: str({ minLength: 1, maxLength: 80, description: '线路名称' }),
  coverUrl: opt(str({ description: '封面图片；不填时取第一个带图片的站点' })),
  destination: PlaceRef,
  origin: opt(PlaceRef),
  schedule: Schedule,
  days: arr(Day),
  advice: opt(str({ description: '整段行程的总体建议' })),
  climateNote: opt(str({ description: '出行期间的天气或气候提示' })),
  status: TripStatus,
  source: TripSource,
} as const;

/** 一条线路，手动创建和 AI 规划的结果共用这个结构。 */
export const Trip = obj({
  ...TRIP_FIELDS,
  preferences: Preferences,
  id: str(),
  budget: Budget,
  createdAt: str(),
  updatedAt: str(),
});
export type Trip = Static<typeof Trip>;

/** 新建或保存一条线路时提交的内容；编号、预算和保存时间由后端维护。 */
export const TripContent = obj({
  ...TRIP_FIELDS,
  status: opt(TripStatus),
  source: opt(TripSource),
  preferences: opt(Preferences),
});
export type TripContent = Static<typeof TripContent>;

/** “我的线路”列表里的一条。 */
export const TripSummary = obj({
  id: str(),
  title: str(),
  coverUrl: opt(str()),
  destination: str(),
  startDate: opt(str({ description: '灵活时间没有具体日期' })),
  endDate: opt(str()),
  dayCount: int({ minimum: 0 }),
  stopCount: int({ minimum: 0 }),
  budgetTotal: num(),
  status: TripStatus,
  source: TripSource,
  updatedAt: str(),
});
export type TripSummary = Static<typeof TripSummary>;

// ---------- AI 规划 ----------

/** 发起 AI 规划的请求。 */
export const PlanRequest = obj({
  destination: str({ minLength: 1, description: '目的地，城市或地标' }),
  origin: opt(str({ description: '出发地，只用于“如何到达”和行程说明' })),
  schedule: Schedule,
  preferences: opt(Preferences),
});
export type PlanRequest = Static<typeof PlanRequest>;

export const PlanStage = oneOf([
  'queued',
  'resolving',
  'discovering',
  'weather',
  'composing',
  'saving',
  'done',
  'failed',
  'cancelled',
]);
export type PlanStage = Static<typeof PlanStage>;

// ---------- 地点与天气（后端接口的返回结构，已经把高德的字段整理过） ----------

export const PlaceCategory = oneOf(['sight', 'meal', 'lodging', 'shopping', 'transport', 'other']);
export type PlaceCategory = Static<typeof PlaceCategory>;

/** 目的地输入框的补全建议。 */
export const Suggestion = obj({
  name: str(),
  district: opt(str({ description: '上级行政区，如“浙江省杭州市西湖区”' })),
  adcode: opt(str()),
  kind: oneOf(['city', 'place']),
  poiId: opt(str()),
  location: opt(LngLat),
  category: opt(PlaceCategory),
});
export type Suggestion = Static<typeof Suggestion>;

/** 规划用的目的地：一座城市（或省、区县），或者一个具体的地点。 */
export const Destination = obj({
  kind: oneOf(['city', 'place']),
  name: str(),
  adcode: str({ description: '所属城市的行政区划代码，查天气用' }),
  center: LngLat,
  province: opt(str()),
  poiId: opt(str()),
});
export type Destination = Static<typeof Destination>;

export const Place = obj({
  poiId: str(),
  name: str(),
  location: LngLat,
  category: PlaceCategory,
  typeCode: opt(str()),
  typeName: opt(str({ description: '高德的分类名，如“风景名胜;风景名胜;国家级景点”' })),
  address: opt(str()),
  province: opt(str()),
  city: opt(str()),
  district: opt(str()),
  adcode: opt(str()),
  rating: opt(num({ minimum: 0, maximum: 5 })),
  cost: opt(num({ minimum: 0, description: '人均消费，单位：元' })),
  openTimeToday: opt(str()),
  openTimeWeek: opt(str()),
  tel: opt(str()),
  tag: opt(str({ description: '高德给这个地点的标签，如“寺庙”' })),
  photoUrls: opt(arr(str())),
  distanceMeters: opt(num({ minimum: 0, description: '周边搜索时，距离搜索中心的米数' })),
});
export type Place = Static<typeof Place>;

export const PlacePage = obj({
  places: arr(Place),
  total: int({ minimum: 0 }),
  page: int({ minimum: 1 }),
  pageSize: int({ minimum: 1 }),
  hasMore: bool(),
});
export type PlacePage = Static<typeof PlacePage>;

/** 规划过程中推给前端的事件。progress 可以带这一阶段收集到的候选地点，画在地图上。 */
export const PlanEvent = union([
  obj({
    type: lit('progress'),
    stage: PlanStage,
    percent: int({ minimum: 0, maximum: 100 }),
    message: str(),
    places: opt(arr(Place)),
  }),
  obj({ type: lit('done'), tripId: str() }),
  obj({ type: lit('failed'), message: str() }),
]);
export type PlanEvent = Static<typeof PlanEvent>;

/** 一个规划任务的当前状态；断线重连或者直接查询时用。 */
export const PlanSnapshot = obj({
  taskId: str(),
  status: oneOf(['running', 'done', 'failed', 'cancelled']),
  stage: opt(PlanStage),
  percent: opt(int({ minimum: 0, maximum: 100 })),
  message: opt(str()),
  tripId: opt(str()),
  error: opt(str()),
});
export type PlanSnapshot = Static<typeof PlanSnapshot>;

/** 用户信息：常住地（解析过的）和默认偏好。保存在本机的数据目录里。 */
export const UserProfile = obj({
  homePlace: opt(PlaceRef),
  preferences: opt(Preferences),
});
export type UserProfile = Static<typeof UserProfile>;

export const WeatherDay = obj({
  date: str(),
  week: opt(int({ minimum: 0, maximum: 7, description: '1 到 7，周一为 1' })),
  dayWeather: str(),
  nightWeather: str(),
  dayTemp: opt(num({ description: '最高气温，摄氏度' })),
  nightTemp: opt(num({ description: '最低气温，摄氏度' })),
  dayWind: opt(str()),
  nightWind: opt(str()),
  dayPower: opt(str({ description: '白天风力等级' })),
  nightPower: opt(str({ description: '夜间风力等级' })),
});
export type WeatherDay = Static<typeof WeatherDay>;

export const WeatherForecast = obj({
  city: str(),
  adcode: str(),
  province: str(),
  reportTime: str(),
  days: arr(WeatherDay),
});
export type WeatherForecast = Static<typeof WeatherForecast>;

export const TravelMode = oneOf(['walk', 'drive', 'transit']);
export type TravelMode = Static<typeof TravelMode>;

/** 两点之间的一条路线。 */
export const RouteLeg = obj({
  mode: TravelMode,
  distanceMeters: num({ minimum: 0 }),
  durationSeconds: num({ minimum: 0 }),
  polyline: arr(LngLat),
  lines: opt(arr(str({ description: '要乘坐的公交线路，如“197路”' }))),
  walkingDistanceMeters: opt(num({ minimum: 0 })),
  cost: opt(num({ minimum: 0, description: '票价，单位：元' })),
  tolls: opt(num({ minimum: 0, description: '过路费，单位：元；只有驾车路线有' })),
  tollRoadMeters: opt(num({ minimum: 0, description: '收费路段的长度；只有驾车路线有' })),
  trafficLights: opt(int({ minimum: 0, description: '要经过的红绿灯个数；只有驾车路线有' })),
});
export type RouteLeg = Static<typeof RouteLeg>;

// ---------- 运行设置（密钥只回传掩码） ----------

export const MaskedSecret = obj({
  masked: str({ description: '掩码后的值。保存时原样传回表示不修改，传空字符串表示清除并回到 .env' }),
  source: oneOf(['none', 'env', 'override']),
});
export type MaskedSecret = Static<typeof MaskedSecret>;

export const PublicSettings = obj({
  llm: obj({
    baseUrl: str(),
    model: str(),
    timeoutMs: int({ minimum: 1 }),
    apiKey: MaskedSecret,
  }),
  amap: obj({
    webKey: MaskedSecret,
    webSecret: MaskedSecret,
    jsKey: MaskedSecret,
    securityCode: MaskedSecret,
  }),
});
export type PublicSettings = Static<typeof PublicSettings>;

export const SettingsPatch = obj({
  llm: opt(obj({ baseUrl: opt(str()), model: opt(str()), apiKey: opt(str()) })),
  amap: opt(
    obj({
      webKey: opt(str()),
      webSecret: opt(str()),
      jsKey: opt(str()),
      securityCode: opt(str()),
    }),
  ),
});
export type SettingsPatch = Static<typeof SettingsPatch>;
