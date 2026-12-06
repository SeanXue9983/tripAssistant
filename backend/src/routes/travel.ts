import type { FastifyPluginAsync } from 'fastify';
import { compile, arr, obj, oneOf, opt, str } from '@earendil-works/pi-schema';
import { LngLat, TravelMode } from '@trip/contract';
import type { AmapService } from '../services/amap/service.js';
import { AmapError } from '../services/amap/client.js';
import { COORDINATE, pick, toLngLat, validate } from './validate.js';

const WeatherQuery = compile(obj({ adcode: str({ pattern: '^\\d{6}$', description: '城市的行政区划代码' }) }));

const DirectionsQuery = compile(
  obj({
    mode: TravelMode,
    origin: COORDINATE,
    destination: COORDINATE,
    city: opt(str({ pattern: '^\\d{6}$', description: '所在城市的行政区划代码，查公交路线时必填' })),
    // 只要摘要不要轨迹时传 false：跨城路线有上万个轨迹点，而“如何到达”只用得到距离、用时和费用
    polyline: opt(oneOf(['false'])),
  }),
);

const OrderBody = compile(obj({ points: arr(LngLat) }));

export interface AmapRoutesOptions {
  amap: AmapService;
}

/** 天气预报：返回未来几天（含今天）的预报。 */
export const weatherRoutes: FastifyPluginAsync<AmapRoutesOptions> = async (app, { amap }) => {
  app.get('/api/weather', async (request, reply) => {
    const query = validate(WeatherQuery, pick(request.query, 'adcode'), reply);
    if (!query) return;
    return amap.weather(query.adcode);
  });
};

/** 两点之间的路线：步行、驾车、公交。驾车路线带过路费、收费路段长度和红绿灯个数。 */
export const directionsRoutes: FastifyPluginAsync<AmapRoutesOptions> = async (app, { amap }) => {
  app.get('/api/directions', async (request, reply) => {
    const query = validate(DirectionsQuery, pick(request.query, 'mode', 'origin', 'destination', 'city', 'polyline'), reply);
    if (!query) return;
    return {
      route: await amap.route(query.mode, toLngLat(query.origin), toLngLat(query.destination), query.city, {
        withPolyline: query.polyline !== 'false',
      }),
    };
  });

  // 一天的站点按驾车时间排成顺路的一条：第一个点固定为起点
  app.post('/api/directions/order', async (request, reply) => {
    const body = validate(OrderBody, request.body, reply);
    if (!body) return;
    if (body.points.length > 25) {
      throw new AmapError('invalid', '一次最多排 25 个点');
    }
    if (body.points.length < 2) {
      return { order: body.points.map((_, index) => index) };
    }
    return { order: await amap.optimizeOrder(body.points) };
  });
};
