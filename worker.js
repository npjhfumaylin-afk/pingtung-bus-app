/**
 * Cloudflare Worker 後端代理（免開電腦、保護 TDX 金鑰、支援全屏東公車路線與即時動態）
 *
 * 環境變數設定（Cloudflare Dashboard → Settings → Variables and Secrets）：
 * - TDX_CLIENT_ID      (Secret) 交通部 TDX 平台 Client ID
 * - TDX_CLIENT_SECRET  (Secret) 交通部 TDX 平台 Client Secret
 *
 * 提供 API 端點：
 * - GET  /api/tdx/status                          查看雲端是否已設定環境變數金鑰
 * - GET  /api/tdx/routes                          抓取屏東縣全部市區公車＋主要公路客運路線清單（6 小時快取）
 * - GET  /api/tdx/route-stops?type=City&route=508 按需抓取任一路線之去返程完整站序與經緯度（1 小時快取）
 * - GET  /api/tdx/live[?type=InterCity&route=8202]抓取全屏東市區公車即時動態，或指定單一路線即時動態（20 秒快取）
 * - POST /api/tdx/proxy                           相容代理端點
 */

const TDX_TOKEN_URL = 'https://tdx.transportdata.tw/auth/realms/TDXConnect/protocol/openid-connect/token';
const ALLOWED_TDX_PREFIX = 'https://tdx.transportdata.tw/api/basic/v2/Bus/';
const INTERCITY_POPULAR = ['8201', '8202', '8203', '8208', '8227', '8239', '9117', '9127', '9188', '9189', '1773', '1780'];
const LIVE_CACHE_TTL_MS = 20_000;
const ROUTES_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const STOPS_CACHE_TTL_MS = 60 * 60 * 1000;
const SHAPE_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const SCHEDULE_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const EBUS_BASE = 'https://ebus.pthg.gov.tw';
const EBUS_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  Referer: 'https://ebus.pthg.gov.tw/driving-map',
  Accept: 'application/json'
};
const EBUS_LIVE_CACHE_TTL_MS = 45_000;
const EBUS_META_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const SINGLE_ROUTE_LIVE_TTL_SEC = 45;
const SINGLE_ROUTE_LIVE_TTL_MS = SINGLE_ROUTE_LIVE_TTL_SEC * 1000;
const STATIONS_KV_KEY = 'cache:pt-stations:v1';
const STATIONS_KV_TTL_SEC = 7 * 24 * 60 * 60; // 7 天
const STATIONS_KV_TTL_MS = STATIONS_KV_TTL_SEC * 1000;
const STATIONS_MEM_TTL_MS = 6 * 60 * 60 * 1000; // 記憶體層 6 小時
const NEARBY_CACHE_TTL_MS = 45_000;

let cachedToken = null;
let cachedTokenClientId = '';
let cachedTokenExpMs = 0;

let cachedLiveAll = null;
let cachedLiveAllExpMs = 0;
let cachedRoutes = null;
let cachedRoutesExpMs = 0;
let cachedEbusRouteMap = null;
let cachedEbusRouteMapExpMs = 0;
let cachedCountyStations = null;
let cachedCountyStationsExpMs = 0;
const cachedEbusStops = new Map();
const cachedEbusLive = new Map();
const cachedRouteStops = new Map();
const cachedRouteShapes = new Map();
const cachedRouteSchedules = new Map();
const cachedRouteFares = new Map();
const cachedRouteLive = new Map();
const cachedNearby = new Map();
const FARE_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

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

function buildRouteFilter(routes) {
  return encodeURIComponent(
    routes.map((r) => `RouteName/Zh_tw eq '${r}'`).join(' or ')
  );
}

function buildAllLiveEndpoints() {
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
      {
        key: 'interEta',
        url: `https://tdx.transportdata.tw/api/basic/v2/Bus/EstimatedTimeOfArrival/InterCity?$filter=${encoded}&$format=JSON`
      },
      {
        key: 'interBus',
        url: `https://tdx.transportdata.tw/api/basic/v2/Bus/RealTimeByFrequency/InterCity?$filter=${encoded}&$format=JSON`
      },
      {
        key: 'interNear',
        url: `https://tdx.transportdata.tw/api/basic/v2/Bus/RealTimeNearStop/InterCity?$filter=${encoded}&$format=JSON`
      }
    ];
  }
  return [
    {
      key: 'cityEta',
      url: `https://tdx.transportdata.tw/api/basic/v2/Bus/EstimatedTimeOfArrival/City/PingtungCounty?$filter=${encoded}&$format=JSON`
    },
    {
      key: 'cityBus',
      url: `https://tdx.transportdata.tw/api/basic/v2/Bus/RealTimeByFrequency/City/PingtungCounty?$filter=${encoded}&$format=JSON`
    },
    {
      key: 'cityNear',
      url: `https://tdx.transportdata.tw/api/basic/v2/Bus/RealTimeNearStop/City/PingtungCounty?$filter=${encoded}&$format=JSON`
    }
  ];
}

function normalizeRouteList(cityRaw, interRaw) {
  const out = [];
  const seen = new Set();

  const pushRoute = (item, tdxType) => {
    const baseNum = String(item?.RouteName?.Zh_tw || '').trim();
    if (!baseNum) return;
    const baseDep = String(item?.DepartureStopNameZh || '').trim();
    const baseDst = String(item?.DestinationStopNameZh || '').trim();
    const op = String(item?.Operators?.[0]?.OperatorName?.Zh_tw || '').trim() || (tdxType === 'City' ? '屏東客運' : '公路客運');

    const subRoutes = toArray(item?.SubRoutes);
    const candidates = subRoutes.length > 0 ? subRoutes : [{ SubRouteName: { Zh_tw: baseNum }, Headsign: '' }];

    candidates.forEach((sub) => {
      const subName = String(sub?.SubRouteName?.Zh_tw || baseNum).trim();
      if (!subName) return;
      const key = `${tdxType}:${subName}`;
      if (seen.has(key)) return;
      seen.add(key);

      const dep = baseDep || '起點';
      const dst = baseDst || '終點';
      out.push({
        number: subName,
        parentRoute: baseNum,
        tdxType,
        name: `${dep} ⇄ ${dst}`,
        departure: dep,
        destination: dst,
        headsign: String(sub?.Headsign || '').trim(),
        operator: op
      });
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

function classifyTdxError(errorsOrMsg) {
  const joined = Array.isArray(errorsOrMsg) ? errorsOrMsg.join(' | ') : String(errorsOrMsg || '');
  if (/unauthorized_client|Invalid client credentials|Token 驗證失敗|HTTP 401/i.test(joined)) {
    return {
      status: 401,
      code: 'auth_failed',
      message: 'TDX 金鑰驗證失敗，請檢查 Cloudflare Secrets 設定',
      detail: joined
    };
  }
  if (/HTTP 429|rate.?limit|quota|too many requests|超量|超過/i.test(joined)) {
    return {
      status: 429,
      code: 'rate_limited',
      message: 'TDX API 額度已滿或請求過於頻繁（HTTP 429）',
      detail: joined
    };
  }
  if (/HTTP 403|forbidden|suspend|停權/i.test(joined)) {
    return {
      status: 403,
      code: 'forbidden',
      message: 'TDX API 存取被拒或金鑰已停權（HTTP 403）',
      detail: joined
    };
  }
  return {
    status: 502,
    code: 'upstream_error',
    message: joined || 'TDX 上游服務暫時無法連線',
    detail: joined
  };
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
          const bodyPreview = await res.text().catch(() => '');
          throw new Error(`HTTP ${res.status}${bodyPreview ? ': ' + bodyPreview.slice(0, 80) : ''}`);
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

async function getEbusRouteId(routeName) {
  const now = Date.now();
  if (!cachedEbusRouteMap || now >= cachedEbusRouteMapExpMs) {
    const res = await fetch(`${EBUS_BASE}/api/route`, { headers: EBUS_HEADERS });
    if (!res.ok) throw new Error(`ebus /api/route HTTP ${res.status}`);
    const list = toArray(await res.json());
    const map = new Map();
    list.forEach((item) => {
      const name = String(item?.NameZh || '').trim();
      const id = item?.Id;
      if (name && id !== undefined && id !== null && !map.has(name)) {
        map.set(name, String(id));
      }
    });
    cachedEbusRouteMap = map;
    cachedEbusRouteMapExpMs = now + EBUS_META_CACHE_TTL_MS;
  }
  return cachedEbusRouteMap.get(String(routeName).trim()) || null;
}

function getTaipeiDateStr() {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Taipei',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function normalizeEbusDateTime(str) {
  const raw = String(str || '').trim();
  if (!raw) return '';
  if (raw.includes('T')) return raw;
  if (/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}$/.test(raw)) {
    return raw.replace(' ', 'T') + '+08:00';
  }
  return raw;
}

async function fetchEbusLiveNormalized(routeName, typeHint = 'City') {
  const ebusId = await getEbusRouteId(routeName);
  if (!ebusId) {
    throw new Error(`ebus 無此路線: ${routeName}`);
  }

  const now = Date.now();
  const estPromise = fetch(`${EBUS_BASE}/api/route/${ebusId}/estimate`, { headers: EBUS_HEADERS });
  const busPromise = fetch(`${EBUS_BASE}/api/route/${ebusId}/bus`, { headers: EBUS_HEADERS });

  const stopCacheHit = cachedEbusStops.get(ebusId);
  const stopPromise =
    stopCacheHit && now < stopCacheHit.expMs
      ? Promise.resolve(null)
      : fetch(`${EBUS_BASE}/api/route/${ebusId}/stop`, { headers: EBUS_HEADERS });

  const [estRes, busRes, stopRes] = await Promise.all([estPromise, busPromise, stopPromise]);
  if (!estRes.ok) throw new Error(`ebus estimate HTTP ${estRes.status}`);
  if (!busRes.ok) throw new Error(`ebus bus HTTP ${busRes.status}`);

  const estList = toArray(await estRes.json());
  const busList = toArray(await busRes.json());

  let stopCoords = stopCacheHit ? stopCacheHit.stopCoords : [];
  if (stopRes && stopRes.ok) {
    const rawStops = toArray(await stopRes.json());
    stopCoords = rawStops
      .map((s) => ({
        name: String(s?.NameZh || '').trim(),
        dir: Number(s?.GoBack) === 2 ? 'inbound' : 'outbound',
        seq: Number(s?.SeqNo) || 0,
        lat: Number(s?.Latitude),
        lng: Number(s?.Longitude)
      }))
      .filter((s) => s.name && Number.isFinite(s.lat) && Number.isFinite(s.lng));
    cachedEbusStops.set(ebusId, { stopCoords, expMs: now + EBUS_META_CACHE_TTL_MS });
  }

  const todayDate = getTaipeiDateStr();
  const normalizedEta = estList.map((e) => {
    const dir = Number(e?.GoBack) === 2 ? 1 : 0;
    const hasVal = typeof e?.Value === 'number' && Number.isFinite(e.Value) && e.Value >= 0;
    const comeTimeRaw = String(e?.ComeTime || '').trim();
    const isClock = /^\d{1,2}:\d{2}$/.test(comeTimeRaw);
    const paddedClock = isClock ? comeTimeRaw.padStart(5, '0') : '';
    const nextBusTimeIso = isClock ? `${todayDate}T${paddedClock}:00+08:00` : null;

    let stopStatus = 3; // 預設無資料/末班駛離
    if (hasVal) {
      stopStatus = 0;
    } else if (isClock) {
      stopStatus = 1;
    }

    const plate = String(e?.CarId || e?.ESTs?.[0]?.CarId || '').trim();
    return {
      RouteName: { Zh_tw: routeName },
      SubRouteName: { Zh_tw: routeName },
      StopID: String(e?.SID || e?.StopId || ''),
      StopName: { Zh_tw: String(e?.StopName || '').trim() },
      StopSequence: Number(e?.SeqNo) || 0,
      Direction: dir,
      StopStatus: stopStatus,
      EstimateTime: hasVal ? Math.round(e.Value * 60) : null,
      NextBusTime: nextBusTimeIso,
      PlateNumb: plate || '-1',
      UpdateTime: new Date().toISOString()
    };
  });

  const normalizedBus = busList
    .filter((b) => b && b.BusId && Number.isFinite(Number(b.Latitude)) && Number.isFinite(Number(b.Longitude)))
    .map((b) => ({
      RouteName: { Zh_tw: routeName },
      SubRouteName: { Zh_tw: routeName },
      PlateNumb: String(b.BusId).trim(),
      Direction: Number(b.GoBack) === 2 ? 1 : 0,
      DutyStatus: 1, // ebus 0 為正常營運中，正規化為 1 以相容前端幽靈車過濾
      StopSequence: Number(b.SeqNo || b.StopSeq) || null,
      A2EventType:
        b.EventType !== undefined && b.EventType !== null && b.EventType !== ''
          ? Number(b.EventType)
          : b.A2EventType !== undefined && b.A2EventType !== null && b.A2EventType !== ''
          ? Number(b.A2EventType)
          : null,
      BusPosition: {
        PositionLat: Number(b.Latitude),
        PositionLon: Number(b.Longitude)
      },
      Azimuth: Number(b.Azimuth) || 0,
      UpdateTime: normalizeEbusDateTime(b.DataTime || b.rectime)
    }));

  const isInter = typeHint === 'InterCity' || /^(82\d\d|17\d\d|91\d\d)/.test(routeName);
  return {
    ok: true,
    configured: true,
    source: 'ebus',
    ebusRouteId: ebusId,
    route: routeName,
    type: isInter ? 'InterCity' : 'City',
    data: {
      cityEta: isInter ? [] : normalizedEta,
      interEta: isInter ? normalizedEta : [],
      cityBus: isInter ? [] : normalizedBus,
      interBus: isInter ? normalizedBus : []
    },
    stopCoords,
    errors: [],
    fetchedAt: formatTaipeiTime()
  };
}

function decodeGooglePolylineToWkt(encoded) {
  if (!encoded || typeof encoded !== 'string') return '';
  let index = 0;
  let lat = 0;
  let lng = 0;
  const coords = [];
  const len = encoded.length;
  while (index < len) {
    let b;
    let shift = 0;
    let result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20 && index < len);
    const dlat = (result & 1) ? ~(result >> 1) : (result >> 1);
    lat += dlat;

    shift = 0;
    result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20 && index < len);
    const dlng = (result & 1) ? ~(result >> 1) : (result >> 1);
    lng += dlng;

    coords.push(`${(lng * 1e-5).toFixed(6)} ${(lat * 1e-5).toFixed(6)}`);
  }
  return coords.length >= 2 ? `LINESTRING(${coords.join(',')})` : '';
}

async function fetchEbusStopOfRoutesFallback(routeName) {
  const ebusId = await getEbusRouteId(routeName);
  if (!ebusId) return [];
  const res = await fetch(`${EBUS_BASE}/api/route/${ebusId}/stop`, { headers: EBUS_HEADERS });
  if (!res.ok) return [];
  const rawStops = toArray(await res.json());
  const byDir = { 0: [], 1: [] };
  rawStops.forEach((s) => {
    const dir = Number(s?.GoBack) === 2 ? 1 : 0;
    const lat = Number(s?.Latitude);
    const lng = Number(s?.Longitude);
    const name = String(s?.NameZh || '').trim();
    if (!name || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
    byDir[dir].push({
      StopSequence: Number(s?.SeqNo) || 0,
      StopName: { Zh_tw: name },
      StopPosition: { PositionLat: lat, PositionLon: lng }
    });
  });
  const out = [];
  [0, 1].forEach((dir) => {
    if (byDir[dir].length > 0) {
      byDir[dir].sort((a, b) => Number(a.StopSequence) - Number(b.StopSequence));
      out.push({
        RouteName: { Zh_tw: routeName },
        SubRouteName: { Zh_tw: routeName },
        Direction: dir,
        Stops: byDir[dir]
      });
    }
  });
  return out;
}

async function fetchEbusShapesFallback(routeName) {
  const ebusId = await getEbusRouteId(routeName);
  if (!ebusId) return [];
  const res = await fetch(`${EBUS_BASE}/api/route/${ebusId}/points`, { headers: EBUS_HEADERS });
  if (!res.ok) return [];
  const pts = toArray(await res.json());
  return pts
    .map((p) => {
      const wkt = decodeGooglePolylineToWkt(p?.Polyline || '');
      if (!wkt) return null;
      return {
        Direction: Number(p?.GoBack) === 2 ? 1 : 0,
        SubRouteName: { Zh_tw: routeName },
        Geometry: wkt
      };
    })
    .filter(Boolean);
}

const CROWD_KV_PREFIX = 'crowd:';
const CROWD_LEVELS = new Set(['有空位', '快滿座', '無座擁擠']);
const CROWD_TTL_MS = 3 * 60 * 60 * 1000;
const CROWD_ARRIVED_TTL_MS = 10 * 60 * 1000;
const CROWD_NOTE_MAX_LEN = 120;

async function listAllCrowdKeys(kv) {
  const keys = [];
  let cursor = undefined;
  for (let i = 0; i < 10; i++) {
    const res = await kv.list({ prefix: CROWD_KV_PREFIX, cursor, limit: 1000 });
    if (Array.isArray(res?.keys)) {
      res.keys.forEach((k) => keys.push(k.name));
    }
    if (!res || res.list_complete || !res.cursor) break;
    cursor = res.cursor;
  }
  return keys;
}

function isValidPingtungCoord(la, ln) {
  return (
    Number.isFinite(la) &&
    Number.isFinite(ln) &&
    !(la === 0 && ln === 0) &&
    la >= 21.8 &&
    la <= 23.0 &&
    ln >= 120.3 &&
    ln <= 121.0
  );
}

function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return Math.round(2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function buildCompactStationList(cityRaw, interRaw) {
  const byStationId = new Map();
  const byNameBuckets = new Map();
  const groups = [];

  const ingest = (list, tdxType) => {
    toArray(list).forEach((st) => {
      const name = String(st?.StationName?.Zh_tw || '').trim();
      const stationId = String(st?.StationID || st?.StationUID || '').trim();
      const sLat = Number(st?.StationPosition?.PositionLat);
      const sLng = Number(st?.StationPosition?.PositionLon);
      if (!name || !isValidPingtungCoord(sLat, sLng)) return;

      let rec = stationId ? byStationId.get(stationId) : null;
      if (!rec) {
        const nb = byNameBuckets.get(name) || [];
        for (let i = 0; i < nb.length; i++) {
          const cand = nb[i];
          if (haversineMeters(sLat, sLng, cand.a, cand.o) <= 150) {
            rec = cand;
            break;
          }
        }
      }
      if (!rec) {
        rec = { i: stationId, n: name, a: Number(sLat.toFixed(6)), o: Number(sLng.toFixed(6)), r: new Set() };
        groups.push(rec);
        if (stationId) byStationId.set(stationId, rec);
        const nb = byNameBuckets.get(name) || [];
        nb.push(rec);
        byNameBuckets.set(name, nb);
      } else if (!rec.i && stationId) {
        rec.i = stationId;
        byStationId.set(stationId, rec);
      }

      toArray(st?.Stops).forEach((sp) => {
        const rn = String(sp?.RouteName?.Zh_tw || '').trim();
        if (rn) rec.r.add(`${tdxType}:${rn}`);
      });
    });
  };

  ingest(cityRaw, 'City');
  ingest(interRaw, 'InterCity');

  return groups.map((g) => ({
    i: g.i || '',
    n: g.n,
    a: g.a,
    o: g.o,
    r: Array.from(g.r)
  }));
}

async function getEdgeCachedJson(cacheKeyUrl) {
  try {
    if (typeof caches === 'undefined' || !caches.default) return null;
    const req = new Request(cacheKeyUrl, { method: 'GET' });
    const res = await caches.default.match(req);
    if (!res || !res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

function putEdgeCachedJson(cacheKeyUrl, payload, ttlSec, ctx) {
  try {
    if (typeof caches === 'undefined' || !caches.default) return;
    const req = new Request(cacheKeyUrl, { method: 'GET' });
    const res = jsonResponse(payload, 200, {
      'Cache-Control': `public, max-age=${ttlSec}, s-maxage=${ttlSec}`
    });
    const task = caches.default.put(req, res).catch(() => {});
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(task);
    }
  } catch {
    // ignore edge cache errors
  }
}

export default {
  async fetch(request, env, ctx) {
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

    // 2. 取得屏東縣全部公車路線清單（市區全部＋屏東相關公路客運）
    if (url.pathname === '/api/tdx/routes' && request.method === 'GET') {
      if (!hasEnvKeys) {
        return jsonResponse({ ok: false, configured: false, routes: [] }, 200, { 'Cache-Control': 'no-store' });
      }
      const now = Date.now();
      if (cachedRoutes && now < cachedRoutesExpMs) {
        return jsonResponse(
          { ...cachedRoutes, cached: true },
          200,
          { 'Cache-Control': 'public, max-age=3600, s-maxage=21600' }
        );
      }
      try {
        const interCond = encodeURIComponent(
          "startswith(RouteName/Zh_tw,'82') or RouteName/Zh_tw eq '1773' or RouteName/Zh_tw eq '1780' or RouteName/Zh_tw eq '9117' or RouteName/Zh_tw eq '9127' or RouteName/Zh_tw eq '9188' or RouteName/Zh_tw eq '9189'"
        );
        const routeEndpoints = [
          {
            key: 'cityRoutes',
            url: 'https://tdx.transportdata.tw/api/basic/v2/Bus/Route/City/PingtungCounty?$select=RouteUID,RouteName,SubRoutes,DepartureStopNameZh,DestinationStopNameZh,Operators&$format=JSON'
          },
          {
            key: 'interRoutes',
            url: `https://tdx.transportdata.tw/api/basic/v2/Bus/Route/InterCity?$filter=${interCond}&$select=RouteUID,RouteName,SubRoutes,DepartureStopNameZh,DestinationStopNameZh,Operators&$format=JSON`
          }
        ];
        const { data, errors } = await fetchEndpoints(envClientId, envClientSecret, routeEndpoints);
        if (errors.length >= routeEndpoints.length) {
          const info = classifyTdxError(errors);
          return jsonResponse(
            { ok: false, configured: true, errorCode: info.code, error: info.message, errors, routes: [] },
            info.status,
            { 'Cache-Control': 'no-store' }
          );
        }
        const routes = normalizeRouteList(data.cityRoutes, data.interRoutes);
        const payload = {
          ok: true,
          configured: true,
          routes,
          count: routes.length,
          errors,
          fetchedAt: formatTaipeiTime()
        };
        if (errors.length === 0 && routes.length > 0) {
          cachedRoutes = payload;
          cachedRoutesExpMs = now + ROUTES_CACHE_TTL_MS;
        }
        return jsonResponse(
          { ...payload, cached: false },
          200,
          errors.length === 0 ? { 'Cache-Control': 'public, max-age=3600, s-maxage=21600' } : { 'Cache-Control': 'no-store' }
        );
      } catch (err) {
        const info = classifyTdxError(err.message);
        return jsonResponse(
          { ok: false, configured: true, errorCode: info.code, error: info.message },
          info.status,
          { 'Cache-Control': 'no-store' }
        );
      }
    }

    // 3. 按需取得任一路線完整去／返程站序與座標（強制依 StopSequence 排序；TDX 失敗/429 或空值自動 fallback 至 ebus）
    if (url.pathname === '/api/tdx/route-stops' && request.method === 'GET') {
      const routeName = String(url.searchParams.get('route') || '').trim();
      const type = url.searchParams.get('type') === 'InterCity' ? 'InterCity' : 'City';
      if (!routeName) {
        return jsonResponse({ ok: false, error: '缺少 route 參數' }, 400);
      }
      const cacheKey = `${type}:${routeName}`;
      const now = Date.now();
      const cached = cachedRouteStops.get(cacheKey);
      if (cached && now < cached.expMs) {
        return jsonResponse(
          { ...cached.payload, cached: true },
          200,
          { 'Cache-Control': 'public, max-age=1800, s-maxage=3600' }
        );
      }

      let stopOfRoutes = [];
      let errors = [];
      let source = 'tdx';

      if (hasEnvKeys) {
        try {
          const filter = encodeURIComponent(`RouteName/Zh_tw eq '${routeName}'`);
          const endpoint =
            type === 'InterCity'
              ? `https://tdx.transportdata.tw/api/basic/v2/Bus/StopOfRoute/InterCity?$filter=${filter}&$format=JSON`
              : `https://tdx.transportdata.tw/api/basic/v2/Bus/StopOfRoute/City/PingtungCounty?$filter=${filter}&$format=JSON`;
          const res = await fetchEndpoints(envClientId, envClientSecret, [
            { key: 'stopOfRoutes', url: endpoint }
          ]);
          stopOfRoutes = toArray(res.data.stopOfRoutes);
          errors = res.errors || [];
        } catch (err) {
          errors.push(err.message);
        }
      }

      if (stopOfRoutes.length === 0) {
        try {
          stopOfRoutes = await fetchEbusStopOfRoutesFallback(routeName);
          if (stopOfRoutes.length > 0) source = 'ebus-fallback';
        } catch (err) {
          errors.push(`ebus: ${err.message}`);
        }
      }

      // 強制每一條去返程的 Stops 依 StopSequence 由小到大排序
      stopOfRoutes = stopOfRoutes.map((sr) => ({
        ...sr,
        Stops: toArray(sr?.Stops)
          .slice()
          .sort((a, b) => Number(a?.StopSequence ?? 0) - Number(b?.StopSequence ?? 0))
      }));

      const payload = {
        ok: stopOfRoutes.length > 0,
        configured: hasEnvKeys,
        source,
        route: routeName,
        type,
        stopOfRoutes,
        errors,
        fetchedAt: formatTaipeiTime()
      };
      if (stopOfRoutes.length > 0) {
        cachedRouteStops.set(cacheKey, { payload, expMs: now + STOPS_CACHE_TTL_MS });
      }
      return jsonResponse(
        { ...payload, cached: false },
        stopOfRoutes.length > 0 ? 200 : 502,
        stopOfRoutes.length > 0 ? { 'Cache-Control': 'public, max-age=1800, s-maxage=3600' } : { 'Cache-Control': 'no-store' }
      );
    }

    // 3b. 按需取得任一路線真實道路軌跡 Geometry（WKT，長快取 24 小時；TDX 429/空值自動 fallback 至 ebus points 解碼）
    if (url.pathname === '/api/tdx/route-shape' && request.method === 'GET') {
      const routeName = String(url.searchParams.get('route') || '').trim();
      const type = url.searchParams.get('type') === 'InterCity' ? 'InterCity' : 'City';
      const dirParam = url.searchParams.get('dir');
      if (!routeName) {
        return jsonResponse({ ok: false, error: '缺少 route 參數' }, 400);
      }

      const cacheKey = `${type}:${routeName}`;
      const now = Date.now();
      let allShapes = [];
      let source = 'tdx';
      let lastError = '';
      const hit = cachedRouteShapes.get(cacheKey);
      if (hit && now < hit.expMs && hit.shapes.length > 0) {
        allShapes = hit.shapes;
        source = hit.source || 'tdx';
      } else {
        if (hasEnvKeys) {
          try {
            const filter = encodeURIComponent(`RouteName/Zh_tw eq '${routeName}'`);
            const endpoint =
              type === 'InterCity'
                ? `https://tdx.transportdata.tw/api/basic/v2/Bus/Shape/InterCity?$filter=${filter}&$format=JSON`
                : `https://tdx.transportdata.tw/api/basic/v2/Bus/Shape/City/PingtungCounty?$filter=${filter}&$format=JSON`;
            const { data, errors } = await fetchEndpoints(envClientId, envClientSecret, [
              { key: 'shapes', url: endpoint }
            ]);
            allShapes = toArray(data.shapes).filter((s) => s && s.Geometry);
            if (errors.length > 0) lastError = errors[0];
          } catch (err) {
            lastError = err.message;
          }
        }

        if (allShapes.length === 0) {
          try {
            allShapes = await fetchEbusShapesFallback(routeName);
            if (allShapes.length > 0) source = 'ebus-fallback';
          } catch (err) {
            lastError = lastError ? `${lastError} / ebus: ${err.message}` : err.message;
          }
        }

        if (allShapes.length > 0) {
          cachedRouteShapes.set(cacheKey, { shapes: allShapes, source, expMs: now + SHAPE_CACHE_TTL_MS });
        } else {
          return jsonResponse({ ok: false, configured: hasEnvKeys, error: lastError || '查無路線軌跡', shapes: [] }, 502, { 'Cache-Control': 'no-store' });
        }
      }

      let selected = allShapes;
      if (dirParam === '0' || dirParam === '1') {
        const wantDir = Number(dirParam);
        const byDir = allShapes.filter((s) => Number(s.Direction) === wantDir);
        if (byDir.length > 0) selected = byDir;
      }

      return jsonResponse(
        {
          ok: true,
          configured: hasEnvKeys,
          source,
          route: routeName,
          type,
          shapes: selected.map((s) => ({
            direction: typeof s.Direction === 'number' ? s.Direction : null,
            subRoute: s.SubRouteName?.Zh_tw || '',
            geometry: s.Geometry || ''
          }))
        },
        200,
        { 'Cache-Control': 'public, max-age=86400, s-maxage=86400' }
      );
    }

    // 3c. 按需取得任一路線 TDX 班次表（6 小時快取，供 StopStatus===1 且缺乏 NextBusTime 時補顯示下一班時刻）
    if (url.pathname === '/api/tdx/route-schedule' && request.method === 'GET') {
      if (!hasEnvKeys) {
        return jsonResponse({ ok: false, configured: false, schedules: [] }, 200);
      }
      const routeName = String(url.searchParams.get('route') || '').trim();
      const type = url.searchParams.get('type') === 'InterCity' ? 'InterCity' : 'City';
      if (!routeName) {
        return jsonResponse({ ok: false, error: '缺少 route 參數' }, 400);
      }
      const cacheKey = `${type}:${routeName}`;
      const now = Date.now();
      const hit = cachedRouteSchedules.get(cacheKey);
      if (hit && now < hit.expMs) {
        return jsonResponse(
          { ...hit.payload, cached: true },
          200,
          { 'Cache-Control': 'public, max-age=1800, s-maxage=21600' }
        );
      }
      try {
        const filter = encodeURIComponent(`RouteName/Zh_tw eq '${routeName}'`);
        const endpoint =
          type === 'InterCity'
            ? `https://tdx.transportdata.tw/api/basic/v2/Bus/Schedule/InterCity?$filter=${filter}&$format=JSON`
            : `https://tdx.transportdata.tw/api/basic/v2/Bus/Schedule/City/PingtungCounty?$filter=${filter}&$format=JSON`;
        const { data, errors } = await fetchEndpoints(envClientId, envClientSecret, [
          { key: 'schedules', url: endpoint }
        ]);
        const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
        let todayName = dayNames[new Date().getUTCDay()];
        try {
          const wd = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Taipei', weekday: 'long' }).format(new Date());
          if (dayNames.includes(wd)) todayName = wd;
        } catch {
          // ignore
        }

        const grouped = new Map();
        toArray(data.schedules).forEach((sc) => {
          const subRoute = String(sc?.SubRouteName?.Zh_tw || sc?.RouteName?.Zh_tw || routeName).trim();
          const direction = Number(sc?.Direction) === 1 ? 1 : 0;
          const key = `${subRoute}|${direction}`;
          if (!grouped.has(key)) grouped.set(key, new Set());
          const set = grouped.get(key);
          toArray(sc?.Timetables).forEach((tt) => {
            const sd = tt?.ServiceDay;
            if (sd && typeof sd[todayName] === 'number' && sd[todayName] === 0) return;
            const dep = tt?.StopTimes?.[0]?.DepartureTime;
            if (dep && /^\d{1,2}:\d{2}/.test(String(dep))) {
              set.add(String(dep).slice(0, 5));
            }
          });
        });

        const schedules = [];
        grouped.forEach((timeSet, key) => {
          const [subRoute, dirStr] = key.split('|');
          schedules.push({
            subRoute,
            direction: Number(dirStr),
            departures: Array.from(timeSet).sort()
          });
        });

        const payload = {
          ok: true,
          configured: true,
          route: routeName,
          type,
          today: todayName,
          schedules,
          errors,
          fetchedAt: formatTaipeiTime()
        };
        cachedRouteSchedules.set(cacheKey, { payload, expMs: now + SCHEDULE_CACHE_TTL_MS });
        return jsonResponse(
          { ...payload, cached: false },
          200,
          { 'Cache-Control': 'public, max-age=1800, s-maxage=21600' }
        );
      } catch (err) {
        return jsonResponse({ ok: false, configured: true, error: err.message, schedules: [] }, 502);
      }
    }

    // 3d-fare. 按需取得路線官方真實票價（TDX RouteFare 優先，24 小時快取，失敗時 fallback 嘗試 ebus）
    if (url.pathname === '/api/tdx/fare' && request.method === 'GET') {
      const routeName = String(url.searchParams.get('route') || '').trim();
      const type = url.searchParams.get('type') === 'InterCity' ? 'InterCity' : 'City';
      const dirParam = url.searchParams.get('dir'); // 'outbound' | 'inbound' | '0' | '1' | null
      const fromParam = String(url.searchParams.get('from') || '').trim();
      const toParam = String(url.searchParams.get('to') || '').trim();
      if (!routeName) {
        return jsonResponse({ ok: false, error: '缺少 route 參數' }, 400);
      }

      const extractZhText = (val) => {
        if (!val) return '';
        if (typeof val === 'string') return val;
        if (typeof val === 'object') {
          if (typeof val.Zh_tw === 'string') return val.Zh_tw;
          if (typeof val.StopName === 'string') return val.StopName;
          if (val.StopName && typeof val.StopName.Zh_tw === 'string') return val.StopName.Zh_tw;
        }
        return '';
      };

      const normName = (s) =>
        extractZhText(s)
          .replace(/[（(][^）)]*[）)]/g, '')
          .replace(/預約站/g, '')
          .replace(/\s+/g, '')
          .trim();

      const fromNorm = normName(fromParam);
      const toNorm = normName(toParam);
      const cacheKey = `${type}:${routeName}`;
      const now = Date.now();

      const extractFullHalf = (faresArr) => {
        const list = toArray(faresArr);
        if (list.length === 0) return null;
        let full = null;
        let half = null;
        for (const f of list) {
          const price = Number(f?.Price);
          if (!Number.isFinite(price) || price <= 0) continue;
          const tt = Number(f?.TicketType);
          const fc = Number(f?.FareClass);
          const fName = extractZhText(f?.FareName);
          // 單程現金/一般全票
          if (
            full === null &&
            ((tt === 1 && (fc === 1 || !fc)) || fName.includes('全票'))
          ) {
            full = price;
          }
          // 優待/半票/孩童/敬老
          if (
            half === null &&
            (fc === 3 || fc === 4 || fc === 5 || fName.includes('半票') || fName.includes('優待') || fName.includes('孩童'))
          ) {
            half = price;
          }
        }
        if (full === null) {
          const prices = list.map((f) => Number(f?.Price)).filter((p) => Number.isFinite(p) && p > 0);
          if (prices.length === 0) return null;
          full = Math.max(...prices);
        }
        if (half === null) half = Math.round(full / 2);
        return { full, half };
      };

      const matchFareFromRecords = (records) => {
        const list = toArray(records);
        for (const rec of list) {
          // 1. OD Fares（起訖點精準票價，公路客運主要使用；支援字串或 { Zh_tw } 物件）
          const odFares = toArray(rec?.ODFares);
          if (odFares.length > 0 && fromNorm && toNorm) {
            for (const od of odFares) {
              const oName = normName(od?.OriginStop?.StopName ?? od?.OriginStopName ?? od?.OriginStop);
              const dName = normName(od?.DestinationStop?.StopName ?? od?.DestinationStopName ?? od?.DestinationStop);
              if (
                oName &&
                dName &&
                ((oName === fromNorm && dName === toNorm) ||
                  (oName === toNorm && dName === fromNorm))
              ) {
                const fh = extractFullHalf(od?.Fares);
                if (fh) {
                  return { found: true, ...fh, fareType: 'od', note: '官方 TDX 起訖點票價' };
                }
              }
            }
          }

          // 2. Stage Fares（分段/區間票價，部分公路客運使用）
          const stageFares = toArray(rec?.StageFares);
          if (stageFares.length > 0 && fromNorm && toNorm) {
            for (const st of stageFares) {
              const oName = normName(st?.OriginStage?.StopName ?? st?.OriginStageName ?? st?.OriginStage);
              const dName = normName(st?.DestinationStage?.StopName ?? st?.DestinationStageName ?? st?.DestinationStage);
              if (
                oName &&
                dName &&
                ((oName === fromNorm && dName === toNorm) ||
                  (oName === toNorm && dName === fromNorm))
              ) {
                const fh = extractFullHalf(st?.Fares);
                if (fh) {
                  return { found: true, ...fh, fareType: 'stage', note: '官方 TDX 區間票價' };
                }
              }
            }
          }

          // 3. Section Fares（市區公車一段票）
          const secFares = toArray(rec?.SectionFares);
          if (secFares.length > 0) {
            const fh = extractFullHalf(secFares[0]?.Fares || secFares);
            if (fh) {
              return { found: true, ...fh, fareType: 'segment', note: '官方 TDX 一段票價（支援 TPass）' };
            }
          }
        }
        return null;
      };

      const hit = cachedRouteFares.get(cacheKey);
      let fareRecords = hit && now < hit.expMs ? hit.records : null;
      let source = hit && now < hit.expMs ? hit.source : 'tdx';
      let cached = Boolean(fareRecords);

      if (!fareRecords) {
        const clientId = env.TDX_CLIENT_ID;
        const clientSecret = env.TDX_CLIENT_SECRET;
        if (clientId && clientSecret) {
          try {
            const token = await getTdxToken(clientId, clientSecret);
            const escaped = routeName.replace(/'/g, "''");
            const filter = encodeURIComponent(`RouteName/Zh_tw eq '${escaped}'`);
            const endpoint =
              type === 'InterCity'
                ? `https://tdx.transportdata.tw/api/basic/v2/Bus/RouteFare/InterCity?$filter=${filter}&$format=JSON`
                : `https://tdx.transportdata.tw/api/basic/v2/Bus/RouteFare/City/PingtungCounty?$filter=${filter}&$format=JSON`;
            const data = await fetchTdx(endpoint, token);
            fareRecords = toArray(data);
            if (fareRecords.length > 0) {
              cachedRouteFares.set(cacheKey, { records: fareRecords, source: 'tdx', expMs: now + FARE_CACHE_TTL_MS });
            }
          } catch {
            fareRecords = [];
          }
        } else {
          fareRecords = [];
        }
      }

      let matched = matchFareFromRecords(fareRecords);

      // 若 TDX 查無此起訖站票價，嘗試向 ebus.pthg.gov.tw 查詢備援
      if (!matched && fromNorm && toNorm) {
        try {
          const ebusId = await getEbusRouteId(routeName);
          if (ebusId) {
            const eRes = await fetch(`${EBUS_BASE}/api/route/${ebusId}/fare`, { headers: EBUS_HEADERS });
            if (eRes.ok) {
              const eData = await eRes.json();
              const eList = toArray(eData);
              for (const row of eList) {
                const oName = normName(row?.StartStopName || row?.OriginStopName || row?.from || row?.Start);
                const dName = normName(row?.EndStopName || row?.DestinationStopName || row?.to || row?.End);
                if (
                  (oName === fromNorm && dName === toNorm) ||
                  (oName === toNorm && dName === fromNorm)
                ) {
                  const full = Number(row?.FullFare ?? row?.Fare ?? row?.AdultFare ?? row?.Price);
                  const half = Number(row?.HalfFare ?? row?.DiscountFare ?? row?.ChildFare);
                  if (Number.isFinite(full) && full > 0) {
                    matched = {
                      found: true,
                      full,
                      half: Number.isFinite(half) && half > 0 ? half : Math.round(full / 2),
                      fareType: 'od',
                      note: '官方屏東公車網票價'
                    };
                    source = 'ebus';
                    break;
                  }
                }
              }
            }
          }
        } catch {
          // ignore ebus fare fallback errors
        }
      }

      return jsonResponse(
        {
          ok: true,
          route: routeName,
          type,
          dir: dirParam || '',
          from: fromParam,
          to: toParam,
          found: Boolean(matched),
          full: matched ? matched.full : null,
          half: matched ? matched.half : null,
          fareType: matched ? matched.fareType : null,
          note: matched ? matched.note : '',
          source,
          cached
        },
        200,
        { 'Cache-Control': 'public, max-age=3600, s-maxage=86400' }
      );
    }

    // 3d. 屏東縣官方動態網 ebus.pthg.gov.tw 即時代理（45 秒共用快取：記憶體 + Edge Cache API；失敗時 fallback 回 TDX）
    if (url.pathname === '/api/ebus/live' && request.method === 'GET') {
      const routeName = String(url.searchParams.get('route') || '').trim();
      const typeParam = url.searchParams.get('type') === 'InterCity' ? 'InterCity' : 'City';
      if (!routeName) {
        return jsonResponse({ ok: false, error: '缺少 route 參數' }, 400);
      }

      const cacheKey = `${typeParam}:${routeName}`;
      const edgeCacheUrl = `${url.origin}/api/__cache/ebus-live/${encodeURIComponent(typeParam)}/${encodeURIComponent(routeName)}`;
      const now = Date.now();
      const hit = cachedEbusLive.get(cacheKey);
      if (hit && now < hit.expMs) {
        return jsonResponse(
          { ...hit.payload, cached: true },
          200,
          { 'Cache-Control': `public, max-age=${SINGLE_ROUTE_LIVE_TTL_SEC}, s-maxage=${SINGLE_ROUTE_LIVE_TTL_SEC}` }
        );
      }

      const edgeHit = await getEdgeCachedJson(edgeCacheUrl);
      if (edgeHit && edgeHit.ok) {
        cachedEbusLive.set(cacheKey, { payload: edgeHit, expMs: now + EBUS_LIVE_CACHE_TTL_MS });
        return jsonResponse(
          { ...edgeHit, cached: true, cacheLayer: 'edge' },
          200,
          { 'Cache-Control': `public, max-age=${SINGLE_ROUTE_LIVE_TTL_SEC}, s-maxage=${SINGLE_ROUTE_LIVE_TTL_SEC}` }
        );
      }

      try {
        const payload = await fetchEbusLiveNormalized(routeName, typeParam);
        cachedEbusLive.set(cacheKey, { payload, expMs: now + EBUS_LIVE_CACHE_TTL_MS });
        putEdgeCachedJson(edgeCacheUrl, payload, SINGLE_ROUTE_LIVE_TTL_SEC, ctx);
        return jsonResponse(
          { ...payload, cached: false },
          200,
          { 'Cache-Control': `public, max-age=${SINGLE_ROUTE_LIVE_TTL_SEC}, s-maxage=${SINGLE_ROUTE_LIVE_TTL_SEC}` }
        );
      } catch (ebusErr) {
        // ebus 連線失敗或無此路線（例如 8239），自動 fallback 回原本 TDX（共用同一份 45 秒單線快取）
        if (!hasEnvKeys) {
          return jsonResponse({ ok: false, configured: false, error: ebusErr.message }, 502);
        }
        const tdxRouteCacheKey = `${typeParam}:${routeName}`;
        const tdxEdgeUrl = `${url.origin}/api/__cache/tdx-live/${encodeURIComponent(typeParam)}/${encodeURIComponent(routeName)}`;
        const tdxMemHit = cachedRouteLive.get(tdxRouteCacheKey);
        if (tdxMemHit && now < tdxMemHit.expMs) {
          return jsonResponse(
            { ...tdxMemHit.payload, cached: true, cacheLayer: 'mem' },
            200,
            { 'Cache-Control': `public, max-age=${SINGLE_ROUTE_LIVE_TTL_SEC}, s-maxage=${SINGLE_ROUTE_LIVE_TTL_SEC}` }
          );
        }
        const tdxEdgeHit = await getEdgeCachedJson(tdxEdgeUrl);
        if (tdxEdgeHit && tdxEdgeHit.ok) {
          cachedRouteLive.set(tdxRouteCacheKey, { payload: tdxEdgeHit, expMs: now + SINGLE_ROUTE_LIVE_TTL_MS });
          return jsonResponse(
            { ...tdxEdgeHit, cached: true, cacheLayer: 'edge' },
            200,
            { 'Cache-Control': `public, max-age=${SINGLE_ROUTE_LIVE_TTL_SEC}, s-maxage=${SINGLE_ROUTE_LIVE_TTL_SEC}` }
          );
        }
        try {
          const singleEndpoints = buildSingleRouteLiveEndpoints(typeParam, routeName);
          const { data, errors } = await fetchEndpoints(
            envClientId,
            envClientSecret,
            singleEndpoints
          );
          if (errors.length >= singleEndpoints.length) {
            const info = classifyTdxError(errors);
            return jsonResponse(
              { ok: false, configured: true, source: 'tdx-error', errorCode: info.code, error: `${ebusErr.message} / fallback: ${info.message}`, errors },
              info.status,
              { 'Cache-Control': 'no-store' }
            );
          }
          const payload = {
            ok: true,
            configured: true,
            source: 'tdx-fallback',
            ebusError: ebusErr.message,
            route: routeName,
            type: typeParam,
            data,
            errors,
            fetchedAt: formatTaipeiTime()
          };
          if (errors.length === 0) {
            cachedEbusLive.set(cacheKey, { payload, expMs: now + EBUS_LIVE_CACHE_TTL_MS });
            cachedRouteLive.set(tdxRouteCacheKey, { payload, expMs: now + SINGLE_ROUTE_LIVE_TTL_MS });
            putEdgeCachedJson(edgeCacheUrl, payload, SINGLE_ROUTE_LIVE_TTL_SEC, ctx);
            putEdgeCachedJson(tdxEdgeUrl, payload, SINGLE_ROUTE_LIVE_TTL_SEC, ctx);
          }
          return jsonResponse(
            { ...payload, cached: false },
            200,
            errors.length === 0
              ? { 'Cache-Control': `public, max-age=${SINGLE_ROUTE_LIVE_TTL_SEC}, s-maxage=${SINGLE_ROUTE_LIVE_TTL_SEC}` }
              : { 'Cache-Control': 'no-store' }
          );
        } catch (tdxErr) {
          const info = classifyTdxError(tdxErr.message);
          return jsonResponse(
            { ok: false, configured: true, source: 'tdx-error', errorCode: info.code, error: `${ebusErr.message} / fallback: ${info.message}` },
            info.status,
            { 'Cache-Control': 'no-store' }
          );
        }
      }
    }

    // 3e. 附近站牌查詢 GET /api/tdx/nearby?lat=...&lng=...（相容 lon）&radius=800
    // 兩層快取：記憶體（6 小時）→ CROWD_KV 全縣站位清單（7 天），之後直接本機計算距離不再打 TDX
    if (url.pathname === '/api/tdx/nearby' && request.method === 'GET') {
      const latRaw = url.searchParams.get('lat');
      const lngRaw = url.searchParams.get('lng') ?? url.searchParams.get('lon');
      const lat = latRaw !== null && latRaw.trim() !== '' ? Number(latRaw) : NaN;
      const lng = lngRaw !== null && lngRaw.trim() !== '' ? Number(lngRaw) : NaN;
      const radius = Math.min(2000, Math.max(200, Math.round(Number(url.searchParams.get('radius')) || 800)));
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        return jsonResponse({ ok: false, error: '缺少有效 lat / lng（或 lon）參數', stations: [] }, 400);
      }

      const now = Date.now();
      const kv = env.CROWD_KV;
      let stationPool = null;
      let poolSource = 'tdx';
      let errors = [];

      // 第一層：記憶體快取（6 小時）
      if (Array.isArray(cachedCountyStations) && cachedCountyStations.length > 0 && now < cachedCountyStationsExpMs) {
        stationPool = cachedCountyStations;
        poolSource = 'mem-cache';
      }

      // 第二層：CROWD_KV 共用快取（7 天）
      if (!stationPool && kv && typeof kv.get === 'function') {
        try {
          const kvData = await kv.get(STATIONS_KV_KEY, 'json');
          if (kvData && Array.isArray(kvData.stations) && kvData.stations.length > 0 && now < Number(kvData.expMs || 0)) {
            stationPool = kvData.stations;
            cachedCountyStations = stationPool;
            cachedCountyStationsExpMs = Math.min(now + STATIONS_MEM_TTL_MS, Number(kvData.expMs));
            poolSource = 'kv-cache';
          }
        } catch {
          // ignore KV read failure and fall through to TDX
        }
      }

      // 兩層皆未命中才打一次 TDX 全縣站位清單（最多每 7 天 1 次）
      if (!stationPool && hasEnvKeys) {
        try {
          const interFilter = encodeURIComponent(
            'StationPosition/PositionLat ge 21.8 and StationPosition/PositionLat le 23.0 and StationPosition/PositionLon ge 120.3 and StationPosition/PositionLon le 121.0'
          );
          const { data, errors: epErrs } = await fetchEndpoints(envClientId, envClientSecret, [
            {
              key: 'cityStations',
              url: 'https://tdx.transportdata.tw/api/basic/v2/Bus/Station/City/PingtungCounty?$format=JSON'
            },
            {
              key: 'interStations',
              url: `https://tdx.transportdata.tw/api/basic/v2/Bus/Station/InterCity?$filter=${interFilter}&$format=JSON`
            }
          ]);
          errors = epErrs || [];
          const built = buildCompactStationList(data.cityStations, data.interStations);
          if (built.length > 0) {
            stationPool = built;
            // 僅在市區＋公路客運站位皆無錯誤時才寫入 7 天共用 KV 與 6 小時記憶體快取，避免殘缺清單被長期鎖死
            if (errors.length === 0) {
              const expMs = now + STATIONS_KV_TTL_MS;
              cachedCountyStations = built;
              cachedCountyStationsExpMs = now + STATIONS_MEM_TTL_MS;
              if (kv && typeof kv.put === 'function') {
                const saveTask = kv
                  .put(
                    STATIONS_KV_KEY,
                    JSON.stringify({ updatedAt: now, expMs, count: built.length, stations: built }),
                    { expirationTtl: STATIONS_KV_TTL_SEC }
                  )
                  .catch(() => {});
                if (ctx && typeof ctx.waitUntil === 'function') {
                  ctx.waitUntil(saveTask);
                } else {
                  await saveTask;
                }
              }
            }
            poolSource = errors.length === 0 ? 'tdx' : 'tdx-partial';
          }
        } catch (err) {
          errors.push(err.message);
        }
      }

      if (!stationPool && errors.length > 0) {
        const info = classifyTdxError(errors);
        return jsonResponse(
          {
            ok: false,
            source: 'tdx-error',
            errorCode: info.code,
            configured: hasEnvKeys,
            radius,
            stations: [],
            error: info.message,
            errors,
            fetchedAt: formatTaipeiTime(),
            cached: false
          },
          info.status,
          { 'Cache-Control': 'no-store' }
        );
      }

      if (!stationPool || stationPool.length === 0) {
        return jsonResponse(
          {
            ok: false,
            source: 'tdx-unavailable',
            configured: hasEnvKeys,
            radius,
            stations: [],
            error: hasEnvKeys ? '目前無法取得全縣站位座標清單' : '雲端後端尚未設定 TDX 金鑰且無 KV 站位快取',
            errors,
            fetchedAt: formatTaipeiTime(),
            cached: false
          },
          503,
          { 'Cache-Control': 'no-store' }
        );
      }

      const maxDist = radius + 50;
      const stations = [];
      for (let i = 0; i < stationPool.length; i++) {
        const st = stationPool[i];
        if (!st || !isValidPingtungCoord(Number(st.a), Number(st.o))) continue;
        const dist = haversineMeters(lat, lng, Number(st.a), Number(st.o));
        if (dist > maxDist) continue;
        stations.push({
          stationId: st.i || '',
          name: st.n,
          lat: Number(st.a),
          lng: Number(st.o),
          distance: dist,
          routes: toArray(st.r).map((token) => {
            const [tdxType, number] = String(token).split(':');
            return { tdxType, number };
          })
        });
      }
      stations.sort((a, b) => a.distance - b.distance);

      return jsonResponse(
        {
          ok: true,
          source: poolSource,
          partial: poolSource === 'tdx-partial',
          configured: hasEnvKeys,
          radius,
          totalIndexedStations: stationPool.length,
          stations,
          errors,
          fetchedAt: formatTaipeiTime(),
          cached: poolSource === 'mem-cache' || poolSource === 'kv-cache'
        },
        200,
        poolSource === 'tdx-partial' ? { 'Cache-Control': 'no-store' } : { 'Cache-Control': 'public, max-age=45, s-maxage=45' }
      );
    }

    // 4. 雲端自動即時動態端點（全屏東市區公車＋熱門公路客運；或指定 ?type=...&route=... 單一路線）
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

      const routeParam = String(url.searchParams.get('route') || '').trim();
      const typeParam = url.searchParams.get('type') === 'InterCity' ? 'InterCity' : 'City';
      const now = Date.now();

      if (routeParam) {
        const key = `${typeParam}:${routeParam}`;
        const edgeCacheUrl = `${url.origin}/api/__cache/tdx-live/${encodeURIComponent(typeParam)}/${encodeURIComponent(routeParam)}`;
        const hit = cachedRouteLive.get(key);
        if (hit && now < hit.expMs) {
          return jsonResponse(
            { ...hit.payload, cached: true, cacheLayer: 'mem' },
            200,
            { 'Cache-Control': `public, max-age=${SINGLE_ROUTE_LIVE_TTL_SEC}, s-maxage=${SINGLE_ROUTE_LIVE_TTL_SEC}` }
          );
        }
        const edgeHit = await getEdgeCachedJson(edgeCacheUrl);
        if (edgeHit && edgeHit.ok) {
          cachedRouteLive.set(key, { payload: edgeHit, expMs: now + SINGLE_ROUTE_LIVE_TTL_MS });
          return jsonResponse(
            { ...edgeHit, cached: true, cacheLayer: 'edge' },
            200,
            { 'Cache-Control': `public, max-age=${SINGLE_ROUTE_LIVE_TTL_SEC}, s-maxage=${SINGLE_ROUTE_LIVE_TTL_SEC}` }
          );
        }
        try {
          const singleEndpoints = buildSingleRouteLiveEndpoints(typeParam, routeParam);
          const { data, errors } = await fetchEndpoints(
            envClientId,
            envClientSecret,
            singleEndpoints
          );
          if (errors.length >= singleEndpoints.length) {
            const info = classifyTdxError(errors);
            return jsonResponse(
              { ok: false, configured: true, source: 'tdx-error', errorCode: info.code, error: info.message, errors, route: routeParam, type: typeParam },
              info.status,
              { 'Cache-Control': 'no-store' }
            );
          }
          const payload = {
            ok: true,
            configured: true,
            source: 'cloud-env',
            route: routeParam,
            type: typeParam,
            data,
            errors,
            fetchedAt: formatTaipeiTime()
          };
          if (errors.length === 0) {
            cachedRouteLive.set(key, { payload, expMs: now + SINGLE_ROUTE_LIVE_TTL_MS });
            putEdgeCachedJson(edgeCacheUrl, payload, SINGLE_ROUTE_LIVE_TTL_SEC, ctx);
          }
          return jsonResponse(
            { ...payload, cached: false },
            200,
            errors.length === 0
              ? { 'Cache-Control': `public, max-age=${SINGLE_ROUTE_LIVE_TTL_SEC}, s-maxage=${SINGLE_ROUTE_LIVE_TTL_SEC}` }
              : { 'Cache-Control': 'no-store' }
          );
        } catch (err) {
          const info = classifyTdxError(err.message);
          return jsonResponse(
            { ok: false, configured: true, source: 'tdx-error', errorCode: info.code, error: info.message },
            info.status,
            { 'Cache-Control': 'no-store' }
          );
        }
      }

      if (cachedLiveAll && now < cachedLiveAllExpMs) {
        return jsonResponse(
          { ...cachedLiveAll, cached: true },
          200,
          { 'Cache-Control': 'public, max-age=15, s-maxage=20' }
        );
      }

      try {
        const allEndpoints = buildAllLiveEndpoints();
        const { data, errors } = await fetchEndpoints(
          envClientId,
          envClientSecret,
          allEndpoints
        );
        if (errors.length >= allEndpoints.length) {
          const info = classifyTdxError(errors);
          return jsonResponse(
            { ok: false, configured: true, source: 'tdx-error', errorCode: info.code, error: info.message, errors },
            info.status,
            { 'Cache-Control': 'no-store' }
          );
        }
        const payload = {
          ok: true,
          configured: true,
          source: 'cloud-env',
          data,
          errors,
          fetchedAt: formatTaipeiTime()
        };
        if (errors.length === 0) {
          cachedLiveAll = payload;
          cachedLiveAllExpMs = now + LIVE_CACHE_TTL_MS;
        }

        return jsonResponse(
          { ...payload, cached: false },
          200,
          errors.length === 0 ? { 'Cache-Control': 'public, max-age=15, s-maxage=20' } : { 'Cache-Control': 'no-store' }
        );
      } catch (err) {
        const info = classifyTdxError(err.message);
        return jsonResponse(
          { ok: false, configured: true, source: 'tdx-error', errorCode: info.code, error: info.message },
          info.status,
          { 'Cache-Control': 'no-store' }
        );
      }
    }

    // 5. 相容舊版 POST /api/tdx/proxy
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
          : buildAllLiveEndpoints();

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

    // 5b. 擁擠回報共用 API（需要 CROWD_KV 綁定，未綁定一律回傳 503）
    if (
      url.pathname === '/api/crowd-reports' ||
      url.pathname === '/api/crowd-reports/arrive'
    ) {
      const kv = env.CROWD_KV;
      if (!kv || typeof kv.get !== 'function' || typeof kv.put !== 'function') {
        return jsonResponse(
          {
            ok: false,
            error: '尚未綁定 CROWD_KV 資料庫，請於 Cloudflare Workers 設定 KV Namespace 綁定（變數名稱：CROWD_KV）'
          },
          503,
          { 'Cache-Control': 'no-store' }
        );
      }

      if (url.pathname === '/api/crowd-reports' && request.method === 'POST') {
        let body = {};
        try {
          body = await request.json();
        } catch {
          return jsonResponse({ ok: false, error: '無效的 JSON 格式' }, 400);
        }
        const routeId = String(body.routeId || '').trim();
        const subRouteId = String(body.subRouteId || '').trim();
        const routeName = String(body.routeName || '').trim();
        const direction = body.direction === undefined || body.direction === null ? '' : String(body.direction).trim();
        const headsign = String(body.headsign || '').trim().slice(0, 60);
        const plateNumb = String(body.plateNumb || '').trim().slice(0, 20);
        const level = String(body.level || '').trim();
        const note = String(body.note || '').trim().slice(0, CROWD_NOTE_MAX_LEN);
        const terminalStopSeq =
          body.terminalStopSeq === undefined || body.terminalStopSeq === null || body.terminalStopSeq === ''
            ? null
            : Number(body.terminalStopSeq);

        if (!routeId || !plateNumb || !CROWD_LEVELS.has(level)) {
          return jsonResponse(
            { ok: false, error: '缺少必要欄位或擁擠度不合法（僅允許：有空位、快滿座、無座擁擠）' },
            400
          );
        }

        const createdAt = Date.now();
        const expiresAt = createdAt + CROWD_TTL_MS;
        const id = `${createdAt}_${Math.random().toString(36).slice(2, 8)}`;
        const record = {
          id,
          routeId,
          subRouteId,
          routeName,
          direction,
          headsign,
          plateNumb,
          level,
          note,
          terminalStopSeq: Number.isFinite(terminalStopSeq) ? terminalStopSeq : null,
          createdAt,
          expiresAt,
          terminalArrivedAt: null
        };

        await kv.put(`${CROWD_KV_PREFIX}${id}`, JSON.stringify(record), {
          expirationTtl: Math.ceil(CROWD_TTL_MS / 1000)
        });
        return jsonResponse({ ok: true, report: record }, 201, { 'Cache-Control': 'no-store' });
      }

      if (url.pathname === '/api/crowd-reports' && request.method === 'GET') {
        const routeIdFilter = String(url.searchParams.get('routeId') || '').trim();
        const now = Date.now();
        const keys = await listAllCrowdKeys(kv);
        const expiredKeys = [];
        const reports = [];

        const rawValues = await Promise.all(keys.map((k) => kv.get(k, 'json').catch(() => null)));
        rawValues.forEach((rec, i) => {
          if (!rec || typeof rec !== 'object' || !Number.isFinite(Number(rec.expiresAt)) || now >= Number(rec.expiresAt)) {
            expiredKeys.push(keys[i]);
            return;
          }
          if (routeIdFilter && String(rec.routeId) !== routeIdFilter) return;
          reports.push(rec);
        });

        if (expiredKeys.length > 0) {
          await Promise.allSettled(expiredKeys.map((k) => kv.delete(k)));
        }

        reports.sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
        return jsonResponse({ ok: true, reports }, 200, { 'Cache-Control': 'no-store' });
      }

      if (url.pathname === '/api/crowd-reports/arrive' && request.method === 'POST') {
        let body = {};
        try {
          body = await request.json();
        } catch {
          return jsonResponse({ ok: false, error: '無效的 JSON 格式' }, 400);
        }
        const subRouteId = String(body.subRouteId || '').trim();
        const direction = body.direction === undefined || body.direction === null ? '' : String(body.direction).trim();
        const plateNumb = String(body.plateNumb || '').trim();

        if (!subRouteId || direction === '' || !plateNumb) {
          return jsonResponse({ ok: false, error: '缺少必要欄位：subRouteId、direction、plateNumb' }, 400);
        }

        const now = Date.now();
        const nextExpiresAt = now + CROWD_ARRIVED_TTL_MS;
        const keys = await listAllCrowdKeys(kv);
        const rawValues = await Promise.all(keys.map((k) => kv.get(k, 'json').catch(() => null)));
        const updates = [];

        rawValues.forEach((rec, i) => {
          if (!rec || typeof rec !== 'object') return;
          if (now >= Number(rec.expiresAt)) {
            updates.push(kv.delete(keys[i]));
            return;
          }
          if (
            String(rec.subRouteId || '') === subRouteId &&
            String(rec.direction ?? '') === direction &&
            String(rec.plateNumb || '') === plateNumb
          ) {
            const nextRec = {
              ...rec,
              terminalArrivedAt: rec.terminalArrivedAt || now,
              expiresAt: nextExpiresAt
            };
            updates.push(
              kv.put(keys[i], JSON.stringify(nextRec), {
                expirationTtl: Math.ceil(CROWD_ARRIVED_TTL_MS / 1000)
              })
            );
          }
        });

        let updatedCount = 0;
        rawValues.forEach((rec) => {
          if (
            rec &&
            now < Number(rec.expiresAt) &&
            String(rec.subRouteId || '') === subRouteId &&
            String(rec.direction ?? '') === direction &&
            String(rec.plateNumb || '') === plateNumb
          ) {
            updatedCount++;
          }
        });

        if (updates.length > 0) {
          await Promise.allSettled(updates);
        }

        return jsonResponse(
          { ok: true, updatedCount, terminalArrivedAt: now, expiresAt: nextExpiresAt },
          200,
          { 'Cache-Control': 'no-store' }
        );
      }

      return jsonResponse({ ok: false, error: 'Method Not Allowed' }, 405);
    }

    // 6. 其他路徑交給靜態資源託管
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Not Found', { status: 404 });
  }
};
