import type { FastifyPluginAsync } from 'fastify';
import { compile, obj, str } from '@earendil-works/pi-schema';
import { PlanEvent, PlanRequest } from '@trip/contract';
import type { PlanTaskManager } from '../services/planning/plan-tasks.js';
import { validate } from './validate.js';

const PlanBody = compile(PlanRequest);
const TaskIdParams = compile(obj({ id: str({ pattern: '^[A-Za-z0-9_-]{1,64}$' }) }));

export interface PlanRoutesOptions {
  plans: PlanTaskManager;
}

/** AI 规划：发起任务、查状态、取消、用 SSE 订阅进度。 */
export const planRoutes: FastifyPluginAsync<PlanRoutesOptions> = async (app, { plans }) => {
  app.post('/api/plan', async (request, reply) => {
    const body = validate(PlanBody, request.body, reply);
    if (!body) return;
    return reply.code(201).send(plans.start(body));
  });

  app.get('/api/plan/:id', async (request, reply) => {
    const params = validate(TaskIdParams, pickParams(request.params), reply);
    if (!params) return;
    const snapshot = plans.snapshot(params.id);
    if (!snapshot) return reply.code(404).send({ error: { message: '规划任务不存在，可能已经过去很久了' } });
    return snapshot;
  });

  app.post('/api/plan/:id/cancel', async (request, reply) => {
    const params = validate(TaskIdParams, pickParams(request.params), reply);
    if (!params) return;
    const snapshot = plans.cancel(params.id);
    if (!snapshot) return reply.code(404).send({ error: { message: '规划任务不存在，可能已经过去很久了' } });
    return snapshot;
  });

  // 进度流：先把发生过的事件补一遍，再推新事件；任务进入终态后由服务端关闭连接
  app.get('/api/plan/:id/events', async (request, reply) => {
    const params = validate(TaskIdParams, pickParams(request.params), reply);
    if (!params) return;
    const task = plans.get(params.id);
    if (!task) {
      return reply.code(404).send({ error: { message: '规划任务不存在，可能已经过去很久了' } });
    }

    reply.hijack();
    const raw = reply.raw;
    raw.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    let closed = false;
    const write = (event: PlanEvent) => {
      if (!closed) raw.write(`data: ${JSON.stringify(event)}\n\n`);
    };
    const finish = () => {
      if (closed) return;
      closed = true;
      clearInterval(heartbeat);
      unsubscribe();
      raw.end();
    };
    const heartbeat = setInterval(() => {
      if (!closed) raw.write(': ping\n\n');
    }, 15_000);

    const unsubscribe = task.subscribe((event) => {
      write(event);
      const terminal = event.type === 'done' || event.type === 'failed' || (event.type === 'progress' && event.stage === 'cancelled');
      if (terminal) setTimeout(finish, 0);
    });
    task.onFinished(finish);
    request.raw.on('close', finish);
  });
};

function pickParams(source: unknown): Record<string, unknown> {
  return (source ?? {}) as Record<string, unknown>;
}
