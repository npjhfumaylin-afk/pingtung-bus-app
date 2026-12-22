#!/usr/bin/env node
/**
 * 單次執行腳本：抓取屏東縣所有市區公車＋經過屏東的公路客運路線與站牌
 * 精簡輸出為靜態索引檔 js/data/routes-index.json（含自動分類之 routeType）
 *
 * 使用方式（擇一）：
 * 1. 直連 TDX API：
 *    TDX_CLIENT_ID=xxx TDX_CLIENT_SECRET=yyy node scripts/fetch-pt-routes.mjs
 * 2. 透過 Cloudflare Worker 代理：
 *    WORKER_URL=https://你的worker.workers.dev node scripts/fetch-pt-routes.mjs
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_FILE = path.resolve(__dirname, '../js/data/routes-index.json');

const TDX_TOKEN_URL = 'https://tdx.transportdata.tw/auth/realms/TDXConnect/protocol/openid-connect/token';
const WORKER_URL = (process.env.WORKER_URL || 'https://pingtung-bus-app.npjhfumaylin.workers.dev').replace(/\/+$/, '');
const CLIENT_ID = (process.env.TDX_CLIENT_ID || '').trim();
const CLIENT_SECRET = (process.env.TDX_CLIENT_SECRET || '').trim();

const INTERCITY_FILTER = encodeURIComponent(
  "startswith(RouteName/Zh_tw,'82') or RouteName/Zh_tw eq '1773' or RouteName/Zh_tw eq '1780' or RouteName/Zh_tw eq '9117' or RouteName/Zh_tw eq '9127' or RouteName/Zh_tw eq '9188' or RouteName/Zh_tw eq '9189'"
);

const EXPLICIT_TYPES = {
  '509': 'campus',
  '510': 'campus',
  '510A': 'campus',
  '512': 'campus',
  '516C': 'campus',
  '519': 'campus',
  '520': 'campus',
  '520A': 'campus',
  '8221': 'commuter_market',
  '101': 'tourist',
  '102': 'tourist',
  '103': 'tourist',
  '506A': 'tourist',
  '508': 'tourist',
  '518': 'tourist',
  '518A': 'tourist',
  '601': 'tourist',
  '603': 'tourist',
  '8248': 'tourist',
  '9117': 'tourist',
  '9127': 'tourist',
  '9188': 'tourist',
  '9189': 'tourist'
};

function classifyRouteType(routeName, dep = '', dst = '', stopNames = []) {
  if (EXPLICIT_TYPES[routeName]) return EXPLICIT_TYPES[routeName];
  const endpoints = `${routeName}|${dep}|${dst}`;
  if (/屏科|賃居|實中|慈惠醫專|美和科技|大仁科技/.test(endpoints)) return 'campus';
  if (/好行|觀光|墾丁|小灣|鵝鑾鼻|海生館|四重溪|小琉球|霧台|神山|大鵬灣|溫泉/.test(endpoints)) return 'tourist';
  const joined = stopNames.join('|');
  if (/墾丁|小灣|南灣|鵝鑾鼻|海生館|四重溪|小琉球|霧台|神山|好行|觀光|大鵬灣/.test(joined)) return 'tourist';
  return 'general';
}

function normalizeDisplayRouteName(rawName) {
  const name = String(rawName || '').trim();
  return name === '727' ? '小黃公車727' : name;
}

function toArray(v) {
  if (Array.isArray(v)) return v;
  if (v && typeof v === 'object') return [v];
  return [];
}

async function getTdxToken() {
  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: CLIENT_ID,
    client_secret: CLIENT_SECRET
  });
  const res = await fetch(TDX_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString()
  });
  if (!res.ok) throw new Error(`TDX Token 取得失敗: HTTP ${res.status}`);
  const json = await res.json();
  return json.access_token;
}

async function fetchBatch(endpoints) {
  if (WORKER_URL) {
    const res = await fetch(`${WORKER_URL}/api/tdx/proxy`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoints })
    });
    if (!res.ok) throw new Error(`Worker 代理失敗: HTTP ${res.status}`);
    const json = await res.json();
    if (!json.ok) throw new Error(json.error || 'Worker 回傳錯誤');
    return json.data || {};
  }

  if (!CLIENT_ID || !CLIENT_SECRET) {
    throw new Error('請設定 WORKER_URL，或同時設定 TDX_CLIENT_ID 與 TDX_CLIENT_SECRET');
  }

  const token = await getTdxToken();
  const data = {};
  for (const ep of endpoints) {
    const res = await fetch(ep.url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) {
      console.warn(`[WARN] ${ep.key} HTTP ${res.status}`);
      data[ep.key] = [];
      continue;
    }
    data[ep.key] = toArray(await res.json());
  }
  return data;
}

function indexStopsByRoute(stopOfRouteList, tdxType) {
  const map = new Map();
  for (const sor of toArray(stopOfRouteList)) {
    const subName = String(sor?.SubRouteName?.Zh_tw || sor?.RouteName?.Zh_tw || '').trim();
    const baseName = String(sor?.RouteName?.Zh_tw || '').trim();
    if (!subName) continue;
    const dirKey = sor.Direction === 1 ? 'inbound' : 'outbound';
    const names = toArray(sor.Stops)
      .sort((a, b) => (a.StopSequence || 0) - (b.StopSequence || 0))
      .map((s) => String(s?.StopName?.Zh_tw || '').trim())
      .filter(Boolean);

    const record = (nameKey) => {
      const key = `${tdxType}:${nameKey}`;
      if (!map.has(key)) map.set(key, { outbound: [], inbound: [] });
      const bucket = map.get(key);
      if (names.length > bucket[dirKey].length) {
        bucket[dirKey] = names;
      }
    };

    record(subName);
    if (baseName && baseName !== subName && !map.has(`${tdxType}:${baseName}`)) {
      // 僅在主線尚未有資料時作為後備
      record(baseName);
    }
  }
  return map;
}

async function main() {
  const endpoints = [
    {
      key: 'cityRoutes',
      url: 'https://tdx.transportdata.tw/api/basic/v2/Bus/Route/City/PingtungCounty?$select=RouteUID,RouteID,RouteName,SubRoutes,DepartureStopNameZh,DestinationStopNameZh,Operators&$format=JSON'
    },
    {
      key: 'interRoutes',
      url: `https://tdx.transportdata.tw/api/basic/v2/Bus/Route/InterCity?$filter=${INTERCITY_FILTER}&$select=RouteUID,RouteID,RouteName,SubRoutes,DepartureStopNameZh,DestinationStopNameZh,Operators&$format=JSON`
    },
    {
      key: 'cityStops',
      url: 'https://tdx.transportdata.tw/api/basic/v2/Bus/StopOfRoute/City/PingtungCounty?$format=JSON'
    },
    {
      key: 'interStops',
      url: `https://tdx.transportdata.tw/api/basic/v2/Bus/StopOfRoute/InterCity?$filter=${INTERCITY_FILTER}&$format=JSON`
    }
  ];

  console.log(WORKER_URL ? `透過 Worker (${WORKER_URL}) 抓取屏東全路線、支線與站牌...` : '透過 TDX API 抓取屏東全路線、支線與站牌...');
  const raw = await fetchBatch(endpoints);

  const cityStopMap = indexStopsByRoute(raw.cityStops, 'City');
  const interStopMap = indexStopsByRoute(raw.interStops, 'InterCity');

  const seen = new Set();
  const routes = [];

  const pushAll = (list, tdxType, stopMap) => {
    for (const r of toArray(list)) {
      const baseName = String(r?.RouteName?.Zh_tw || '').trim();
      if (!baseName) continue;
      const baseDep = String(r?.DepartureStopNameZh || '').trim();
      const baseDst = String(r?.DestinationStopNameZh || '').trim();
      const operator = String(r?.Operators?.[0]?.OperatorName?.Zh_tw || (tdxType === 'City' ? '屏東客運' : '公路客運'));

      const subRoutes = toArray(r?.SubRoutes);
      const candidates = subRoutes.length > 0 ? subRoutes : [{ SubRouteName: { Zh_tw: baseName } }];

      for (const sub of candidates) {
        const subName = String(sub?.SubRouteName?.Zh_tw || baseName).trim();
        if (!subName) continue;
        const key = `${tdxType}:${subName}`;
        if (seen.has(key)) continue;
        seen.add(key);

        const dirStops = stopMap.get(key) || stopMap.get(`${tdxType}:${baseName}`) || { outbound: [], inbound: [] };
        const allStopNames = [...dirStops.outbound, ...dirStops.inbound];
        const dep = baseDep || dirStops.outbound[0] || '';
        const dst = baseDst || dirStops.outbound[dirStops.outbound.length - 1] || '';

        routes.push({
          RouteID: String(sub?.SubRouteID || r?.RouteID || r?.RouteUID || subName),
          RouteName: normalizeDisplayRouteName(subName),
          parentRoute: baseName,
          tdxType,
          dep,
          dst,
          operator,
          routeType: classifyRouteType(subName, dep, dst, allStopNames),
          outbound: dirStops.outbound,
          inbound: dirStops.inbound
        });
      }
    }
  };

  pushAll(raw.cityRoutes, 'City', cityStopMap);
  pushAll(raw.interRoutes, 'InterCity', interStopMap);
  routes.sort((a, b) => a.RouteName.localeCompare(b.RouteName, 'zh-Hant', { numeric: true }));

  const output = {
    generatedAt: new Date().toISOString(),
    source: WORKER_URL ? 'worker-proxy' : 'tdx-direct',
    count: routes.length,
    routes
  };

  await fs.mkdir(path.dirname(OUT_FILE), { recursive: true });
  await fs.writeFile(OUT_FILE, JSON.stringify(output, null, 2), 'utf8');
  console.log(`完成！共輸出 ${routes.length} 條路線至 ${OUT_FILE}`);
}

main().catch((err) => {
  console.error('執行失敗:', err.message);
  process.exit(1);
});
