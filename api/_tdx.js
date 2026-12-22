/**
 * Vercel Serverless Functions 共用 TDX 代理邏輯（支援全屏東公車路線與即時動態）
 */

const TDX_TOKEN_URL = 'https://tdx.transportdata.tw/auth/realms/TDXConnect/protocol/openid-connect/token';
const ALLOWED_TDX_PREFIX = 'https://tdx.transportdata.tw/api/basic/v2/Bus/';
const INTERCITY_POPULAR = ['8201', '8202', '8203', '8208', '8227', '8239', '9117', '9127', '9188', '9189', '1773', '1780'];
const LIVE_CACHE_TTL_MS = 20_000;
const ROUTES_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const STOPS_CACHE_TTL_MS = 60 * 60 * 1000;

let cachedToken = null;
let cachedTokenClientId = '';
let cachedTokenExpMs = 0;

let cachedLivePayload = null;
let cachedLiveExpMs = 0;
let cachedRoutes = null;
let cachedRoutesExpMs = 0;
const cachedRouteStops = new Map();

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

function buildRouteFilter(routes) {
  return encodeURIComponent(
    routes.map((r) => `RouteName/Zh_tw eq '${r}'`).join(' or ')
  );
}

function buildDefaultEndpoints() {
  const interFilter = buildRouteFilter(INTERCITY_POPULAR);
  return [
    {
      key: 'cityEta',
      url: 'https://tdx.transportdata.tw/api/basic/v2/Bus/EstimatedTimeOfArrival/City/PingtungCounty?$format=JSON'
    },
    {
      key: 'interEta',
      url: `https://tdx.transportdata.tw/api/basic/v2/Bus/EstimatedTimeOfArrival/InterCity?$filter=${interFilter}&$format=JSON`
    },
    {
      key: 'cityBus',
      url: 'https://tdx.transportdata.tw/api/basic/v2/Bus/RealTimeByFrequency/City/PingtungCounty?$format=JSON'
    },
    {
      key: 'interBus',
      url: `https://tdx.transportdata.tw/api/basic/v2/Bus/RealTimeByFrequency/InterCity?$filter=${interFilter}&$format=JSON`
    }
  ];
}

function buildSingleRouteLiveEndpoints(type, routeName) {
  const encoded = encodeURIComponent(`RouteName/Zh_tw eq '${routeName}'`);
  if (type === 'InterCity') {
    return [
      { key: 'interEta', url: `https://tdx.transportdata.tw/api/basic/v2/Bus/EstimatedTimeOfArrival/InterCity?$filter=${encoded}&$format=JSON` },
      { key: 'interBus', url: `https://tdx.transportdata.tw/api/basic/v2/Bus/RealTimeByFrequency/InterCity?$filter=${encoded}&$format=JSON` }
    ];
  }
  return [
    { key: 'cityEta', url: `https://tdx.transportdata.tw/api/basic/v2/Bus/EstimatedTimeOfArrival/City/PingtungCounty?$filter=${encoded}&$format=JSON` },
    { key: 'cityBus', url: `https://tdx.transportdata.tw/api/basic/v2/Bus/RealTimeByFrequency/City/PingtungCounty?$filter=${encoded}&$format=JSON` }
  ];
}

function normalizeRouteList(cityRaw, interRaw) {
  const out = [];
  const seen = new Set();
  const pushRoute = (item, tdxType) => {
    const number = String(item?.RouteName?.Zh_tw || '').trim();
    if (!number) return;
    const key = `${tdxType}:${number}`;
    if (seen.has(key)) return;
    seen.add(key);
    const dep = String(item?.DepartureStopNameZh || '').trim();
    const dst = String(item?.DestinationStopNameZh || '').trim();
    const op = String(item?.Operators?.[0]?.OperatorName?.Zh_tw || '').trim() || (tdxType === 'City' ? '屏東客運' : '公路客運');
    out.push({
      number,
      tdxType,
      name: dep && dst ? `${dep} ⇄ ${dst}` : number,
      departure: dep || '起點',
      destination: dst || '終點',
      operator: op
    });
  };
  toArray(cityRaw).forEach((r) => pushRoute(r, 'City'));
  toArray(interRaw).forEach((r) => pushRoute(r, 'InterCity'));
  out.sort((a, b) => a.number.localeCompare(b.number, 'zh-Hant', { numeric: true }));
  return out;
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

module.exports = {
  setCorsHeaders,
  formatTaipeiTime,
  buildDefaultEndpoints,
  buildSingleRouteLiveEndpoints,
  normalizeRouteList,
  fetchEndpoints,
  getCachedLive: () => (cachedLivePayload && Date.now() < cachedLiveExpMs ? cachedLivePayload : null),
  setCachedLive: (p) => { cachedLivePayload = p; cachedLiveExpMs = Date.now() + LIVE_CACHE_TTL_MS; },
  getCachedRoutes: () => (cachedRoutes && Date.now() < cachedRoutesExpMs ? cachedRoutes : null),
  setCachedRoutes: (p) => { cachedRoutes = p; cachedRoutesExpMs = Date.now() + ROUTES_CACHE_TTL_MS; },
  getCachedRouteStops: (k) => {
    const h = cachedRouteStops.get(k);
    return h && Date.now() < h.expMs ? h.payload : null;
  },
  setCachedRouteStops: (k, p) => cachedRouteStops.set(k, { payload: p, expMs: Date.now() + STOPS_CACHE_TTL_MS })
};
