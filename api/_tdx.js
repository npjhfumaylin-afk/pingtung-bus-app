/**
 * Vercel Serverless Functions 共用 TDX 代理邏輯（CommonJS，零額外依賴）
 *
 * 環境變數設定（Vercel Dashboard → Project Settings → Environment Variables）：
 * - TDX_CLIENT_ID
 * - TDX_CLIENT_SECRET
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

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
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

function getCachedLive() {
  if (cachedLivePayload && Date.now() < cachedLiveExpMs) {
    return cachedLivePayload;
  }
  return null;
}

function setCachedLive(payload) {
  cachedLivePayload = payload;
  cachedLiveExpMs = Date.now() + LIVE_CACHE_TTL_MS;
}

module.exports = {
  setCorsHeaders,
  formatTaipeiTime,
  buildDefaultEndpoints,
  fetchEndpoints,
  getCachedLive,
  setCachedLive
};
