/**
 * Cloudflare Worker 後端代理（免開電腦、保護 TDX 金鑰、支援全站靜態檔案託管）
 *
 * 環境變數設定（Cloudflare Dashboard → Settings → Variables and Secrets）：
 * - TDX_CLIENT_ID      (Secret) 交通部 TDX 平台 Client ID
 * - TDX_CLIENT_SECRET  (Secret) 交通部 TDX 平台 Client Secret
 *
 * 提供 API 端點：
 * - GET  /api/tdx/status  查看雲端是否已設定環境變數金鑰（不外洩金鑰）
 * - GET  /api/tdx/live    直接用雲端環境變數抓取屏東公車即時資料（內建 20 秒快取）
 * - POST /api/tdx/proxy   相容代理端點（優先使用雲端環境變數；未設定時亦可傳入測試金鑰）
 */

const TDX_TOKEN_URL = 'https://tdx.transportdata.tw/auth/realms/TDXConnect/protocol/openid-connect/token';
const ALLOWED_TDX_PREFIX = 'https://tdx.transportdata.tw/api/basic/v2/Bus/';
const TARGET_ROUTES = ['505', '506', '509', '516', '8201', '8227', '8239', '9189'];
const LIVE_CACHE_TTL_MS = 20_000;

let cachedToken = null;
let cachedTokenClientId = '';
let cachedTokenExpMs = 0;

let cachedLivePayload = null;
let cachedLiveExpMs = 0;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type'
};

function jsonResponse(payload, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...CORS_HEADERS,
      ...extraHeaders
    }
  });
}

function toArray(val) {
  if (Array.isArray(val)) return val;
  if (val && typeof val === 'object') return [val];
  return [];
}

function formatTaipeiTime(date = new Date()) {
  try {
    return date.toLocaleTimeString('zh-TW', {
      timeZone: 'Asia/Taipei',
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  } catch {
    return date.toISOString().slice(11, 19);
  }
}

function buildDefaultEndpoints() {
  const odataFilter = encodeURIComponent(
    TARGET_ROUTES.map((r) => `RouteName/Zh_tw eq '${r}'`).join(' or ')
  );
  return [
    {
      key: 'cityEta',
      url: `https://tdx.transportdata.tw/api/basic/v2/Bus/EstimatedTimeOfArrival/City/PingtungCounty?$filter=${odataFilter}&$format=JSON`
    },
    {
      key: 'interEta',
      url: `https://tdx.transportdata.tw/api/basic/v2/Bus/EstimatedTimeOfArrival/InterCity?$filter=${odataFilter}&$format=JSON`
    },
    {
      key: 'cityBus',
      url: `https://tdx.transportdata.tw/api/basic/v2/Bus/RealTimeByFrequency/City/PingtungCounty?$filter=${odataFilter}&$format=JSON`
    },
    {
      key: 'interBus',
      url: `https://tdx.transportdata.tw/api/basic/v2/Bus/RealTimeByFrequency/InterCity?$filter=${odataFilter}&$format=JSON`
    }
  ];
}

async function getAccessToken(clientId, clientSecret) {
  const now = Date.now();
  if (cachedToken && cachedTokenClientId === clientId && now < cachedTokenExpMs) {
    return cachedToken;
  }

  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: clientId,
    client_secret: clientSecret
  });

  const res = await fetch(TDX_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString()
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`TDX Token 驗證失敗 (HTTP ${res.status})${errText ? ': ' + errText.slice(0, 120) : ''}`);
  }

  const json = await res.json();
  if (!json.access_token) {
    throw new Error('TDX 未回傳 access_token');
  }

  const expiresInSec = Number(json.expires_in) || 3600;
  cachedToken = json.access_token;
  cachedTokenClientId = clientId;
  cachedTokenExpMs = now + Math.max(60, expiresInSec - 120) * 1000;
  return cachedToken;
}

async function fetchEndpoints(clientId, clientSecret, endpoints) {
  const token = await getAccessToken(clientId, clientSecret);
  const data = {};
  const errors = [];

  await Promise.all(
    endpoints.map(async (item) => {
      const key = String(item?.key || '').trim();
      const targetUrl = String(item?.url || '').trim();
      if (!key || !targetUrl.startsWith(ALLOWED_TDX_PREFIX)) return;

      try {
        const res = await fetch(targetUrl, {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}` }
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const json = await res.json();
        data[key] = toArray(json);
      } catch (err) {
        data[key] = [];
        errors.push(`${key}: ${err.message}`);
      }
    })
  );

  return { data, errors };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS' && url.pathname.startsWith('/api/')) {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const envClientId = String(env.TDX_CLIENT_ID || '').trim();
    const envClientSecret = String(env.TDX_CLIENT_SECRET || '').trim();
    const hasEnvKeys = Boolean(envClientId && envClientSecret);

    // 1. 狀態查詢
    if (url.pathname === '/api/tdx/status' && request.method === 'GET') {
      return jsonResponse({
        ok: true,
        configured: hasEnvKeys,
        mode: hasEnvKeys ? 'cloud-env' : 'manual',
        platform: 'cloudflare-workers'
      });
    }

    // 2. 雲端自動即時動態端點（不需前端帶金鑰，含 20 秒快取避免耗盡額度）
    if (url.pathname === '/api/tdx/live' && request.method === 'GET') {
      if (!hasEnvKeys) {
        return jsonResponse(
          {
            ok: false,
            configured: false,
            error: '雲端後端尚未設定 TDX_CLIENT_ID / TDX_CLIENT_SECRET 環境變數'
          },
          200,
          { 'Cache-Control': 'no-store' }
        );
      }

      const now = Date.now();
      if (cachedLivePayload && now < cachedLiveExpMs) {
        return jsonResponse(
          { ...cachedLivePayload, cached: true },
          200,
          { 'Cache-Control': 'public, max-age=15, s-maxage=20' }
        );
      }

      try {
        const { data, errors } = await fetchEndpoints(
          envClientId,
          envClientSecret,
          buildDefaultEndpoints()
        );
        const payload = {
          ok: true,
          configured: true,
          source: 'cloud-env',
          data,
          errors,
          fetchedAt: formatTaipeiTime()
        };
        cachedLivePayload = payload;
        cachedLiveExpMs = now + LIVE_CACHE_TTL_MS;

        return jsonResponse(
          { ...payload, cached: false },
          200,
          { 'Cache-Control': 'public, max-age=15, s-maxage=20' }
        );
      } catch (err) {
        return jsonResponse(
          { ok: false, configured: true, error: err.message || 'TDX 連線失敗' },
          502,
          { 'Cache-Control': 'no-store' }
        );
      }
    }

    // 3. 相容舊版 POST /api/tdx/proxy（優先用雲端環境變數，亦支援傳入測試金鑰）
    if (url.pathname === '/api/tdx/proxy' && request.method === 'POST') {
      let body = {};
      try {
        body = await request.json();
      } catch {
        return jsonResponse({ ok: false, error: '無效的 JSON 請求內容' }, 400);
      }

      const clientId = String(body.clientId || '').trim() || envClientId;
      const clientSecret = String(body.clientSecret || '').trim() || envClientSecret;
      if (!clientId || !clientSecret) {
        return jsonResponse({ ok: false, error: '缺少 TDX Client ID 或 Client Secret' }, 400);
      }

      const endpoints =
        Array.isArray(body.endpoints) && body.endpoints.length > 0
          ? body.endpoints
          : buildDefaultEndpoints();

      try {
        const { data, errors } = await fetchEndpoints(clientId, clientSecret, endpoints);
        return jsonResponse({
          ok: true,
          data,
          errors,
          fetchedAt: formatTaipeiTime()
        });
      } catch (err) {
        return jsonResponse({ ok: false, error: err.message || 'TDX 代理錯誤' }, 502);
      }
    }

    // 4. 其他路徑交給靜態資源託管（HTML / CSS / JS / Icon）
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Not Found', { status: 404 });
  }
};
