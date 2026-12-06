import type { FastifyPluginAsync } from 'fastify';
import { compile, obj, str } from '@earendil-works/pi-schema';
import { TripContent } from '@trip/contract';
import type { SettingsStore } from '../config/settings-store.js';
import type { ChatSessionManager } from '../services/planning/chat-session.js';
import { TripConflictError, TripNotFoundError, type TripStore } from '../services/trips/trip-store.js';
import { HttpError } from './http-error.js';
import { pick, validate } from './validate.js';

const TripBody = compile(TripContent);
const TripIdParams = compile(obj({ id: str({ pattern: '^[A-Za-z0-9_-]{1,64}$' }) }));
const ChatBody = compile(obj({ message: str({ minLength: 1, maxLength: 500 }) }));

export interface TripRoutesOptions {
  trips: TripStore;
  store: SettingsStore;
  chats: ChatSessionManager;
}

/** 线路的增删改查 + 对话改行程。整条线路一起提交，前端每次改动后自动保存。 */
export const tripRoutes: FastifyPluginAsync<TripRoutesOptions> = async (app, { trips, store, chats }) => {
  app.get('/api/trips', async () => ({ trips: trips.list() }));

  app.post('/api/trips', async (request, reply) => {
    const content = validate(TripBody, request.body, reply);
    if (!content) return;
    return reply.code(201).send(trips.create(content));
  });

  app.get('/api/trips/:id', async (request, reply) => {
    const params = validate(TripIdParams, pick(request.params, 'id'), reply);
    if (!params) return;
    const trip = trips.get(params.id);
    if (!trip) throw new TripNotFoundError();
    return trip;
  });

  app.put('/api/trips/:id', async (request, reply) => {
    const params = validate(TripIdParams, pick(request.params, 'id'), reply);
    if (!params) return;
    const content = validate(TripBody, request.body, reply);
    if (!content) return;
    // 自动保存时在 If-Match 里带上上次拿到的保存时间；别处改过就回 409，免得互相覆盖
    const expected = request.headers['if-match']?.replace(/^"|"$/g, '') || undefined;
    return trips.save(params.id, content, expected);
  });

  app.delete('/api/trips/:id', async (request, reply) => {
    const params = validate(TripIdParams, pick(request.params, 'id'), reply);
    if (!params) return;
    trips.remove(params.id);
    return reply.code(204).send();
  });

  // 对话改行程：一轮跑完直接返回回复和改动后的线路
  app.post('/api/trips/:id/chat', async (request, reply) => {
    const params = validate(TripIdParams, pick(request.params, 'id'), reply);
    if (!params) return;
    const body = validate(ChatBody, request.body, reply);
    if (!body) return;
    try {
      return await chats.send(params.id, store.get().llm, body.message.trim());
    } catch (error) {
      if (error instanceof TripNotFoundError || error instanceof TripConflictError) throw error;
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('还没有配置模型')) throw new HttpError(503, message);
      throw new HttpError(502, message || '模型没有返回结果，稍后再试');
    }
  });
};
