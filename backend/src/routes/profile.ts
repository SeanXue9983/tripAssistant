import type { FastifyPluginAsync } from 'fastify';
import { compile } from '@earendil-works/pi-schema';
import { UserProfile } from '@trip/contract';
import type { ProfileStore } from '../services/profile/profile-store.js';
import { validate } from './validate.js';

const ProfileBody = compile(UserProfile);

export interface ProfileRoutesOptions {
  profile: ProfileStore;
}

/** 用户信息：常住地和默认偏好。 */
export const profileRoutes: FastifyPluginAsync<ProfileRoutesOptions> = async (app, { profile }) => {
  app.get('/api/profile', async () => profile.get());

  app.put('/api/profile', async (request, reply) => {
    const body = validate(ProfileBody, request.body, reply);
    if (!body) return;
    try {
      return profile.save(body);
    } catch (error) {
      const message = error instanceof Error ? error.message : '用户信息保存失败';
      reply.code(400).send({ error: { message } });
      return reply;
    }
  });
};
