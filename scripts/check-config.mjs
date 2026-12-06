// 配置体检：只读探测 .env 里的模型与高德配置能否使用，不修改任何配置。
// 用法：npm run check:config

import { createHash } from 'node:crypto';

const TIMEOUT_MS = 25_000;

const results = [];
const record = (level, name, detail = '') => results.push({ level, name, detail });

/** 返回第一个非空取值。 */
const first = (...values) => values.find((value) => value && value.trim())?.trim();

const mask = (value) => {
  if (!value) return '未设置';
  return value.length <= 8 ? '********' : `${value.slice(0, 4)}****${value.slice(-4)}`;
};

const env = process.env;

// 新变量名在前，同时兼容原项目的变量名。
const llm = {
  apiKey: first(env.LLM_API_KEY, env.OPENAI_API_KEY),
  baseUrl: (first(env.LLM_BASE_URL, env.OPENAI_BASE_URL) ?? 'https://api.deepseek.com').replace(/\/+$/, ''),
  model: first(env.LLM_MODEL_ID, env.OPENAI_MODEL),
};

const amap = {
  webKey: first(env.AMAP_WEB_KEY, env.VITE_AMAP_WEB_KEY),
  webSecret: first(env.AMAP_WEB_SECRET),
  jsKey: first(env.AMAP_JS_KEY, env.VITE_AMAP_WEB_JS_KEY),
  securityCode: first(env.AMAP_SECURITY_CODE, env.VITE_AMAP_SECURITY_JS_CODE),
};

async function fetchJson(url, init = {}) {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  const text = await response.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {
    // 响应不是 JSON 时 body 保持为 null，由调用方结合状态码判断
  }
  return { response, body, text };
}

const errorText = (body) => String(body?.error?.message ?? body?.message ?? body?.info ?? '').trim();

async function probeToolCalling(model, strict) {
  const name = strict ? '严格 schema 工具调用（strict: true）' : '工具调用（function calling）';
  const tool = {
    type: 'function',
    function: {
      name: 'get_weather',
      description: '查询指定城市当天的天气',
      parameters: {
        type: 'object',
        properties: { city: { type: 'string', description: '城市名' } },
        required: ['city'],
        additionalProperties: false,
      },
    },
    ...(strict ? { strict: true } : {}),
  };

  try {
    const { response, body } = await fetchJson(`${llm.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { authorization: `Bearer ${llm.apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: '帮我查一下杭州今天的天气' }],
        tools: [tool],
        tool_choice: 'auto',
        max_tokens: 128,
      }),
    });

    if (!response.ok) {
      record(strict ? 'WARN' : 'FAIL', name, `HTTP ${response.status} ${errorText(body)}`.trim());
      return;
    }

    const message = body?.choices?.[0]?.message ?? {};
    const calls = message.tool_calls ?? [];
    if (calls.length > 0) {
      const call = calls[0];
      record('PASS', name, `${call?.function?.name}(${call?.function?.arguments})`);
    } else {
      record('WARN', name, `模型没有调用工具，直接回了文字：${String(message.content ?? '').slice(0, 40)}`);
    }
  } catch (error) {
    record('WARN', name, error.message);
  }
}

async function checkLlm() {
  console.log('\n[模型]');

  if (!llm.apiKey) {
    record('FAIL', 'LLM_API_KEY', '未设置');
    return;
  }
  record('PASS', 'LLM_API_KEY', mask(llm.apiKey));
  record('INFO', 'LLM_BASE_URL', llm.baseUrl);

  const headers = { authorization: `Bearer ${llm.apiKey}` };
  let models = [];
  try {
    const { response, body } = await fetchJson(`${llm.baseUrl}/models`, { headers });
    if (!response.ok) {
      record('FAIL', '鉴权与连接', `HTTP ${response.status} ${errorText(body)}`.trim());
      return;
    }
    models = (body?.data ?? []).map((item) => item.id);
    record('PASS', '鉴权与连接', `可用模型：${models.join(', ')}`);
  } catch (error) {
    record('FAIL', '鉴权与连接', error.message);
    return;
  }

  if (!llm.model) {
    record('FAIL', 'LLM_MODEL_ID', `未设置`);
    return;
  }
  if (!models.includes(llm.model)) {
    record('FAIL', 'LLM_MODEL_ID', `${llm.model} 不在可用列表里`);
    return;
  }
  record('PASS', 'LLM_MODEL_ID', llm.model);

  await probeToolCalling(llm.model, false);
  // 严格 schema 只是加分项：端点不支持时规划器会自动回退，所以失败只提醒。
  await probeToolCalling(llm.model, true);
}

/** 拼出高德 Web 服务请求地址；配置了签名私钥时追加 sig。 */
function amapUrl(path, params) {
  const query = new URLSearchParams({ ...params, key: amap.webKey, output: 'JSON' });
  if (amap.webSecret) {
    // 高德的签名规则：参数按名称升序拼成 k=v&k=v，直接接上私钥，整体做 MD5（不拼请求路径）。
    const pairs = [...query.entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, value]) => `${key}=${value}`)
      .join('&');
    query.set('sig', createHash('md5').update(`${pairs}${amap.webSecret}`).digest('hex'));
  }
  return `https://restapi.amap.com${path}?${query}`;
}

function readAmap(body) {
  if (String(body?.status) === '1') return { ok: true };
  return { ok: false, detail: `infocode ${body?.infocode ?? '?'} ${body?.info ?? ''}`.trim() };
}

async function checkAmap() {
  console.log('[高德地图]');

  if (!amap.webKey) {
    record('FAIL', 'AMAP_WEB_KEY', '未设置');
  } else {
    record('PASS', 'AMAP_WEB_KEY', `${mask(amap.webKey)}${amap.webSecret ? '（启用数字签名）' : ''}`);

    const probes = [
      {
        name: '目的地输入提示',
        url: amapUrl('/v3/assistant/inputtips', { keywords: '西湖' }),
        summarize: (body) => `${body?.tips?.length ?? 0} 条建议`,
      },
      {
        name: 'POI 搜索',
        url: amapUrl('/v5/place/text', {
          keywords: '西湖',
          region: '杭州',
          city_limit: 'true',
          page_size: '3',
          show_fields: 'business,photos',
        }),
        summarize: (body) => {
          const poi = body?.pois?.[0];
          if (!poi) return '没有返回 POI';
          const parts = [`示例：${poi.name}`];
          if (poi.business?.rating) parts.push(`评分 ${poi.business.rating}`);
          if (poi.business?.cost) parts.push(`人均 ${poi.business.cost}`);
          parts.push(`图片 ${poi.photos?.length ?? 0} 张`);
          return parts.join('，');
        },
      },
      {
        name: '天气预报',
        url: amapUrl('/v3/weather/weatherInfo', { city: '330100', extensions: 'all' }),
        summarize: (body) => `${body?.forecasts?.[0]?.casts?.length ?? 0} 天预报`,
      },
    ];

    for (const probe of probes) {
      try {
        const { response, body } = await fetchJson(probe.url);
        const outcome = readAmap(body);
        record(outcome.ok ? 'PASS' : 'FAIL', probe.name, outcome.ok ? probe.summarize(body) : `HTTP ${response.status}，${outcome.detail}`);
      } catch (error) {
        record('FAIL', probe.name, error.message);
      }
    }
  }

  // 这两项只在浏览器加载地图时才真正生效，这里只确认有没有填。
  record(amap.jsKey ? 'INFO' : 'FAIL', 'AMAP_JS_KEY', amap.jsKey ? `${mask(amap.jsKey)}（地图加载时才能验证）` : '未设置');
  record(amap.securityCode ? 'INFO' : 'WARN', 'AMAP_SECURITY_CODE', amap.securityCode ? mask(amap.securityCode) : '未设置，地图会加载失败或显示灰色格子');
}

function printReport() {
  console.log('');
  for (const { level, name, detail } of results) {
    console.log(`${level.padEnd(5)}${name}${detail ? `：${detail}` : ''}`);
  }

  const count = (level) => results.filter((item) => item.level === level).length;
  const failed = count('FAIL');
  console.log(`\n合计：${count('PASS')} 项通过，${count('WARN')} 项提醒，${failed} 项失败`);
  return failed;
}

async function main() {
  console.log('配置体检（只读探测）');
  await checkLlm();
  await checkAmap();
  process.exitCode = printReport() > 0 ? 1 : 0;
}

main().catch((error) => {
  console.error('体检脚本异常退出：', error);
  process.exitCode = 1;
});
