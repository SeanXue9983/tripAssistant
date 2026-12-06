import { createHash } from 'node:crypto';
import type { AmapSettings } from '../../config/settings.js';

export type AmapErrorKind = 'invalid' | 'not_found' | 'network' | 'remote' | 'config' | 'quota';

/** 调用高德接口失败。kind 决定回给前端的状态码和提示，infocode 是高德自己的错误码。 */
export class AmapError extends Error {
  override readonly name = 'AmapError';

  constructor(
    readonly kind: AmapErrorKind,
    message: string,
    readonly infocode: string = '',
    /** 限流或网络抖动造成的失败，等一下重试就能过。 */
    readonly retryable: boolean = false,
  ) {
    super(message);
  }
}

/** 高德错误码里跟我们的配置、额度有关的几个，换成用户看得懂也知道怎么处理的提示。 */
const KNOWN_ERRORS: Record<string, { kind: AmapErrorKind; message: string }> = {
  '10001': { kind: 'config', message: '高德 Web 服务 Key 不正确或已过期，请到设置里检查' },
  '10003': { kind: 'quota', message: '高德接口今天的调用额度已用完，请明天再试' },
  '10009': { kind: 'config', message: '高德 Key 的类型不对，需要“Web 服务”类型的 Key' },
  '10021': { kind: 'remote', message: '高德接口请求过于频繁，请稍后再试' },
  '10044': { kind: 'quota', message: '高德接口今天的调用额度已用完，请明天再试' },
};

/** 请求过于频繁的高德错误码。 */
const THROTTLED_INFOCODE = '10021';

interface AmapEnvelope {
  readonly status?: unknown;
  readonly info?: unknown;
  readonly infocode?: unknown;
}

export type AmapParams = Record<string, string | number | undefined>;

export interface AmapClientOptions {
  /** 两次请求之间的最小间隔。高德对个人开发者限流，连着发会报 10021。 */
  minIntervalMs?: number;
  timeoutMs?: number;
  /** 遇到限流或网络抖动时的重试次数。 */
  retries?: number;
  baseUrl?: string;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** 把高德返回的失败结果翻译成带提示的错误。 */
function toAmapError(body: AmapEnvelope): AmapError {
  const infocode = String(body.infocode ?? '').trim();
  const info = String(body.info ?? '').trim();
  const known = KNOWN_ERRORS[infocode];
  if (known) return new AmapError(known.kind, known.message, infocode, infocode === THROTTLED_INFOCODE);
  if (/SIGNATURE|SCODE/i.test(info)) {
    return new AmapError(
      'config',
      '高德数字签名校验失败，请检查签名私钥，或者清空后改用不带签名的 Key',
      infocode,
    );
  }
  return new AmapError(
    'remote',
    `高德接口返回错误${infocode ? `（${infocode}）` : ''}${info && info !== 'OK' ? `：${info}` : ''}`,
    infocode,
  );
}

/**
 * 高德 Web 服务的 HTTP 客户端。
 * 所有请求排成一队依次发出，保证间隔不小于 minIntervalMs；限流和网络抖动会自动重试。
 * 配置了签名私钥时按高德的规则追加 sig。
 */
export class AmapClient {
  private readonly minIntervalMs: number;
  private readonly timeoutMs: number;
  private readonly retries: number;
  private readonly baseUrl: string;
  private queue: Promise<unknown> = Promise.resolve();
  private lastRequestAt = 0;
  /** 当前使用的间隔；被限流后会临时拉长，空闲半分钟后恢复。 */
  private intervalMs: number;

  constructor(
    private readonly settings: () => Pick<AmapSettings, 'webKey' | 'webSecret'>,
    private readonly fetchImpl: typeof fetch = fetch,
    { minIntervalMs = 400, timeoutMs = 10_000, retries = 2, baseUrl = 'https://restapi.amap.com' }: AmapClientOptions = {},
  ) {
    this.minIntervalMs = minIntervalMs;
    this.intervalMs = minIntervalMs;
    this.timeoutMs = timeoutMs;
    this.retries = retries;
    this.baseUrl = baseUrl;
  }

  get<T = Record<string, unknown>>(path: string, params: AmapParams = {}): Promise<T> {
    const run = this.queue.then(() => this.requestWithRetry<T>(path, params));
    // 队列只用来排队，不因为某一次失败而卡住后面的请求
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** 高德要求所有请求带 key；配置了签名私钥时再追加 sig。 */
  private buildUrl(path: string, params: AmapParams): string {
    const { webKey, webSecret } = this.settings();
    if (!webKey) throw new AmapError('config', '还没有配置高德 Web 服务 Key，请到设置里填写');

    const query = new URLSearchParams();
    for (const [name, value] of Object.entries({ ...params, key: webKey, output: 'JSON' })) {
      if (value !== undefined && value !== '') query.set(name, String(value));
    }
    if (webSecret) {
      // 数字签名：参数（含 key）按名称升序拼成 k=v&k=v，直接接上私钥做 MD5。按高德的规则不拼请求路径。
      const pairs = [...query.entries()]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([name, value]) => `${name}=${value}`)
        .join('&');
      query.set('sig', createHash('md5').update(`${pairs}${webSecret}`).digest('hex'));
    }
    return `${this.baseUrl}${path}?${query}`;
  }

  private async requestWithRetry<T>(path: string, params: AmapParams): Promise<T> {
    const url = this.buildUrl(path, params);
    for (let attempt = 0; ; attempt += 1) {
      await this.waitForSlot();
      try {
        return await this.requestOnce<T>(url);
      } catch (error) {
        if (attempt >= this.retries || !(error instanceof AmapError) || !error.retryable) throw error;
        // 被限流了，接下来把间隔拉长一倍，免得再撞上去
        if (error.infocode === THROTTLED_INFOCODE) this.intervalMs = Math.min(this.intervalMs * 2, 2000);
      }
    }
  }

  private async waitForSlot() {
    // 距离上次请求超过半分钟，限流窗口肯定过去了，恢复默认间隔
    if (Date.now() - this.lastRequestAt > 30_000) this.intervalMs = this.minIntervalMs;
    const wait = this.lastRequestAt + this.intervalMs - Date.now();
    if (wait > 0) await sleep(wait);
    this.lastRequestAt = Date.now();
  }

  private async requestOnce<T>(url: string): Promise<T> {
    let response: Response;
    try {
      response = await this.fetchImpl(url, { signal: AbortSignal.timeout(this.timeoutMs) });
    } catch {
      throw new AmapError('network', '连不上高德地图服务，请检查网络后重试', '', true);
    }

    const body = (await response.json().catch(() => null)) as (AmapEnvelope & Record<string, unknown>) | null;
    if (!response.ok || !body || typeof body !== 'object') {
      throw new AmapError('remote', `高德接口没有正常响应（HTTP ${response.status}）`, '', response.status >= 500);
    }
    if (String(body.status) !== '1') throw toAmapError(body);
    return body as T;
  }
}
