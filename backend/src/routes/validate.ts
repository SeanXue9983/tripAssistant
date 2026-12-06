import type { FastifyReply } from 'fastify';
import { str, type Validator } from '@earendil-works/pi-schema';
import type { LngLat } from '@trip/contract';
import { AmapError } from '../services/amap/client.js';
import { lngLat } from '../services/amap/normalize.js';

/** 查询参数里 “经度,纬度” 的校验规则。 */
export const COORDINATE = str({ pattern: '^\\d{1,3}\\.\\d{1,7},\\d{1,2}\\.\\d{1,7}$', description: '经度,纬度' });

/** 从查询参数或路径参数里只挑出接口认识的字段，其余的不参与校验。 */
export function pick(source: unknown, ...names: string[]): Record<string, string | undefined> {
  const values = (source ?? {}) as Record<string, unknown>;
  return Object.fromEntries(names.map((name) => [name, typeof values[name] === 'string' ? (values[name] as string) : undefined]));
}

/** 用契约里的 Schema 校验请求数据；不通过时回 400 并返回 null，调用方直接 return 就行。 */
export function validate<T>(validator: Validator<T>, data: unknown, reply: FastifyReply): T | null {
  const result = validator.validate(data);
  if (result.ok) return result.value;
  const details = result.errors.slice(0, 5).map((error) => `${error.path.replace(/^\//, '') || '参数'}：${error.message}`);
  reply.code(400).send({ error: { message: '请求参数不正确', details } });
  return null;
}

/** 把查询参数里的 “经度,纬度” 读成坐标；范围检查在中国境内，明显不对的直接回 400。 */
export function toLngLat(value: string): LngLat {
  const point = lngLat(value);
  if (!point || point.lng < 73 || point.lng > 136 || point.lat < 3 || point.lat > 54) {
    throw new AmapError('invalid', '坐标不正确，应该写成“经度,纬度”');
  }
  return point;
}
