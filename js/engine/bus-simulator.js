/**
 * 屏東公車即時動態引擎 + 真實時刻表即時演算 + 官方 TDX API 串接 + 混合式擁擠度管理
 */

window.BusSimulator = (() => {
  const { stops, routes } = window.PINGTUNG_DATA;

  const state = {
    // 固定純 TDX 官方即時模式
    dataMode: 'tdx',
    paused: false,
    speedMultiplier: 1,
    lastTickMs: Date.now(),
    buses: [], // 目前模式行駛中的車輛
    demoBuses: [], // 展示模式模擬車輛
    timetableBuses: [], // 依真實時刻表推算目前在途車輛
    tdxBuses: [], // TDX 回傳真實車輛
    tdxEtaMap: {}, // key: `${routeNum}|${dir}|${stopNameNormalized}` -> { statusCode, minutes, nextBusTime, plate, updateTime }
    tdxScheduleMap: {}, // key: `${routeNum}|${dir}` -> ["06:21", "07:05", ...] (當日發車時刻表)
    tdxScheduleRequested: new Set(),
    routeLiveStatus: {}, // key: routeNumber -> 'idle' | 'loading' | 'ok' | 'error'
    routeLiveError: {},
    routeLiveFetchedAt: {},
    crowdReports: [],
    sharedCrowdReports: [], // 來自 /api/crowd-reports 的全體乘客共用回報（供跨分頁即時覆蓋擁擠度）
    listeners: new Set(),
    tdxTimer: null,
    tdxConfig: {
      enabled: false,
      allRoutesSynced: false,
      cloudMode: false, // true 表示使用雲端環境變數金鑰（前端零金鑰）
      apiBase: (typeof window.TDX_PROXY_BASE === 'string' ? window.TDX_PROXY_BASE : '').replace(/\/+$/, ''),
      clientId: '',
      clientSecret: '',
      lastSyncStatus: '尚未連線即時動態，請稍候或點擊重新整理',
      lastSyncTime: null,
      lastError: null
    }
  };

  function parseHHMMToMinutes(hhmm) {
    const [h, m] = String(hhmm).split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  }

  function formatMinutesToHHMM(totalMins) {
    const m = Math.round(totalMins) % (24 * 60);
    const hh = String(Math.floor(m / 60)).padStart(2, '0');
    const mm = String(m % 60).padStart(2, '0');
    return `${hh}:${mm}`;
  }

  function getNowMinutesOfDay() {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
  }

  // 取得該方向第 stopIndex 站距離發車站的累積行車分鐘數
  function getStopOffsetMinutes(route, dir, stopIndex) {
    const dirObj = route.directions[dir];
    if (Array.isArray(dirObj.stopOffsets) && typeof dirObj.stopOffsets[stopIndex] === 'number') {
      return dirObj.stopOffsets[stopIndex];
    }
    const minPerStop = route.minPerStop || (route.fareType === 'mileage' ? 2.2 : 1.7);
    return Math.round(stopIndex * minPerStop);
  }

  function normalizeStopName(name) {
    return String(name || '')
      .replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
      .replace(/\u3000/g, ' ')
      .replace(/\(.*?\)/g, '')
      .replace(/（.*?）/g, '')
      .replace(/\[.*?\]/g, '')
      .replace(/預約站/g, '')
      .replace(/\s+/g, '')
      .trim();
  }

  function parseStopStatus(raw) {
    if (raw === undefined || raw === null || raw === '') return null;
    const n = Number(raw);
    return Number.isInteger(n) ? n : null;
  }

  function parseEstimateSec(raw) {
    if (raw === undefined || raw === null || raw === '') return null;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }

  function getEtaEntryPriority(entry) {
    if (!entry) return -1;
    if (typeof entry.estimateSec === 'number') return 4;
    if (entry.stopStatus === 0) return 3;
    if (entry.stopStatus === 1) return entry.nextBusTime ? 3 : 2.5;
    if (entry.nextBusTime) return 2.2;
    if (entry.stopStatus === 3) return 2;
    if (entry.stopStatus === 2) return 1;
    if (entry.stopStatus === 4) return 0;
    return 0.5;
  }

  function shouldReplaceEta(prev, next) {
    if (!prev) return true;
    const pPrev = getEtaEntryPriority(prev);
    const pNext = getEtaEntryPriority(next);
    if (pNext !== pPrev) return pNext > pPrev;
    // 同優先度時，若有 EstimateTime 取較小（較快進站）的班次
    if (typeof next.estimateSec === 'number' && typeof prev.estimateSec === 'number') {
      return next.estimateSec < prev.estimateSec;
    }
    if (next.nextBusTime && !prev.nextBusTime) return true;
    return false;
  }

  function isFreshUpdateTime(updateTimeStr, maxAgeMs = 10 * 60 * 1000) {
    if (!updateTimeStr) return true; // 若官方未附 UpdateTime，不誤刪
    const t = new Date(updateTimeStr).getTime();
    if (Number.isNaN(t)) return true;
    return Date.now() - t <= maxAgeMs;
  }

  function hasRealStopCoords(stopIds) {
    if (!Array.isArray(stopIds) || stopIds.length < 2) return false;
    const first = stops[stopIds[0]];
    if (!first) return false;
    return stopIds.some((sid) => {
      const s = stops[sid];
      return s && (Math.abs(s.lat - first.lat) > 0.0002 || Math.abs(s.lng - first.lng) > 0.0002);
    });
  }

  function lookupTdxEta(route, dir, stopObj) {
    if (!route || !stopObj) return null;
    const normName = normalizeStopName(stopObj.name);
    // 嚴格依子路線查詢，避免 8238A 混入 8238 / 8238B 的預估時間
    const exactSubKey = `${route.number}|${dir}|${normName}`;
    if (state.tdxEtaMap[exactSubKey]) return state.tdxEtaMap[exactSubKey];
    if (stopObj.id && state.tdxEtaMap[`${route.number}|${dir}|#ID:${stopObj.id}`]) {
      return state.tdxEtaMap[`${route.number}|${dir}|#ID:${stopObj.id}`];
    }
    if (route.subRouteId) {
      const subIdKey = `SUBID:${route.subRouteId}|${dir}|${normName}`;
      if (state.tdxEtaMap[subIdKey]) return state.tdxEtaMap[subIdKey];
      if (stopObj.id && state.tdxEtaMap[`SUBID:${route.subRouteId}|${dir}|#ID:${stopObj.id}`]) {
        return state.tdxEtaMap[`SUBID:${route.subRouteId}|${dir}|#ID:${stopObj.id}`];
      }
    }
    // 僅當此路線完全沒有子路線專屬資料時，才退回母路線（且母路線需無其他支線衝突）
    if (route.parentRoute && route.parentRoute !== route.number) {
      const subMarker = `SUBMETA:${route.number}|${dir}`;
      if (state.tdxEtaMap[subMarker]) return null;
      const parentKey = `${route.parentRoute}|${dir}|${normName}`;
      if (state.tdxEtaMap[parentKey]) return state.tdxEtaMap[parentKey];
    }
    return null;
  }

  function isDirectionAllLastBusLeft(route, dir) {
    const stopIds = route?.directions?.[dir]?.stops || [];
    if (stopIds.length <= 1) return false;
    let checked = 0;
    let ended = 0;
    for (let i = 0; i < stopIds.length - 1; i++) {
      const s = stops[stopIds[i]];
      const entry = lookupTdxEta(route, dir, s);
      if (!entry) continue;
      checked++;
      if (entry.stopStatus === 3) ended++;
    }
    return checked > 0 && ended === checked;
  }

  // 取得某方向應顯示的公車清單（過濾收班幽靈車，並在「進站中」卻缺少 GPS 車輛時自動補上即時推算動態公車）
  function getDisplayBuses(routeId, dir) {
    const route = getRouteById(routeId);
    if (!route) return [];
    if (state.dataMode === 'tdx' && !state.tdxConfig.enabled) return [];
    const realBuses = state.buses.filter((b) => b.routeId === routeId && b.dir === dir);

    if (state.dataMode !== 'tdx') return realBuses.map((b) => applyEffectiveCrowd(b, route));

    const allEnded = isDirectionAllLastBusLeft(route, dir);
    const freshBuses = realBuses.filter((b) => {
      if (allEnded && !b.isFreshOperating) return false;
      return true;
    });

    // 若全部已末班駛離且無新鮮營運中車輛，隱藏該方向全部公車圖示
    if (allEnded && freshBuses.length === 0) return [];

    const result = freshBuses.filter((b) => {
      // 若該車所在站點已進入「尚未發車 / 等下一班 NextBusTime」狀態，避免把左側公車圖示卡在該站
      const s = stops[route.directions[dir]?.stops?.[Math.floor(b.progress)]];
      const entry = lookupTdxEta(route, dir, s);
      if (entry && entry.stopStatus === 1 && typeof entry.estimateSec !== 'number' && entry.nextBusTime) {
        return false;
      }
      return true;
    }).map((b) => applyEffectiveCrowd(b, route));
    const stopIds = route.directions[dir]?.stops || [];
    const usedPlates = new Set(result.map((b) => b.plate));

    // 若某站牌顯示「進站中」(<= 60秒)，但 RealTimeByFrequency 沒對應到車子，且前方沒有唯一線上車已超過該站，才補一台動態公車
    for (let idx = 0; idx < stopIds.length; idx++) {
      const s = stops[stopIds[idx]];
      const entry = lookupTdxEta(route, dir, s);
      if (!entry || typeof entry.estimateSec !== 'number' || entry.estimateSec > 60) continue;
      if (result.length > 0 && result.every((b) => Math.floor(b.progress) > idx)) continue;

      const hasNearbyBus = result.some(
        (b) => Math.abs(b.progress - idx) <= 1.2 || (entry.plate && b.plate === entry.plate)
      );
      if (hasNearbyBus) continue;

      const synthPlate = entry.plate && !usedPlates.has(entry.plate) ? entry.plate : '進站中';
      usedPlates.add(synthPlate);
      const eff = resolveEffectiveCrowd(route.number, route.name, dir, synthPlate);
      result.push({
        id: `${route.id}_EST_${dir}_${idx}`,
        routeId: route.id,
        routeNumber: route.number,
        parentRoute: route.parentRoute || route.number,
        plate: synthPlate,
        dir,
        progress: idx,
        hasRealCoords: Boolean(s && Number.isFinite(s.lat) && Number.isFinite(s.lng)),
        lat: s ? s.lat : 22.6693,
        lng: s ? s.lng : 120.4862,
        angle: 0,
        occupancy: eff.occupancy,
        crowdingLevel: eff.level,
        crowdingSource: eff.source,
        isInferred: true,
        reportCount: eff.reportCount,
        reportAt: eff.reportAt,
        viaMajority: eff.viaMajority,
        lastUpdated: state.tdxConfig.lastSyncTime || new Date().toLocaleTimeString('zh-TW', { hour12: false })
      });
    }

    return result;
  }

  // 初始化：嚴禁填入任何假車輛或假即時擁擠度，一律等真實 TDX / eBus 回傳
  function init() {
    state.demoBuses = [];
    state.timetableBuses = [];
    state.tdxBuses = [];
    state.buses = [];
    state.crowdReports = loadCrowdReports();
  }

  // 依據「目前真實時鐘 + 官方時刻表」推算出正在路網中行駛的班次與其進度
  function rebuildTimetableBuses() {
    const nowMin = getNowMinutesOfDay();
    const list = [];

    routes.forEach((route) => {
      ['outbound', 'inbound'].forEach((dir) => {
        const dirObj = route.directions[dir];
        const timetable = dirObj.timetable || [];
        const stopCount = dirObj.stops.length;
        const totalDuration = Math.max(5, getStopOffsetMinutes(route, dir, stopCount - 1));

        timetable.forEach((depStr, tripIdx) => {
          const depMin = parseHHMMToMinutes(depStr);
          const elapsed = nowMin - depMin;
          if (elapsed >= 0 && elapsed <= totalDuration) {
            // 依據累積站點分鐘數精確反推目前位於哪兩站之間
            let progress = 0;
            for (let s = 0; s < stopCount - 1; s++) {
              const t0 = getStopOffsetMinutes(route, dir, s);
              const t1 = getStopOffsetMinutes(route, dir, s + 1);
              if (elapsed >= t0 && elapsed <= t1) {
                const span = Math.max(0.2, t1 - t0);
                progress = s + (elapsed - t0) / span;
                break;
              }
              if (elapsed > t1) progress = s + 1;
            }
            progress = Math.min(stopCount - 1.01, Math.max(0, progress));

            // 沿用該路線對應模擬車輛的車牌與擁擠度屬性，以便整合 ESP32 與群眾回報
            const templateBus =
              state.demoBuses.find((b) => b.routeId === route.id && b.dir === dir) ||
              state.demoBuses.find((b) => b.routeId === route.id);

            list.push({
              id: templateBus ? templateBus.id : `${route.id}_TT_${dir}_${tripIdx}`,
              routeId: route.id,
              routeNumber: route.number,
              plate: templateBus ? templateBus.plate : `${route.number}-0${tripIdx + 1}`,
              dir,
              progress,
              departureTime: depStr,
              occupancy: templateBus ? templateBus.occupancy : 18,
              crowdingSource: templateBus ? templateBus.crowdingSource : 'official',
              reportCount: templateBus ? templateBus.reportCount : 0,
              lastUpdated: new Date().toLocaleTimeString('zh-TW', { hour12: false }),
              angle: 0,
              lat: 0,
              lng: 0
            });
          }
        });
      });
    });

    state.timetableBuses = list;
  }

  function syncActiveBusPool() {
    if (state.dataMode === 'tdx') {
      // 純即時模式：尚未連線或失敗時一律回傳空陣列，絕不退回任何假車輛
      state.buses = state.tdxConfig.enabled ? state.tdxBuses : [];
    } else if (state.dataMode === 'timetable') {
      state.buses = state.timetableBuses;
    } else {
      state.buses = [];
    }
    updateBusCoordinates();
  }

  function haversineMeters(lat1, lng1, lat2, lng2) {
    const R = 6371000;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function calcBearing(lat1, lng1, lat2, lng2) {
    const toRad = (d) => (d * Math.PI) / 180;
    const toDeg = (r) => (r * 180) / Math.PI;
    const y = Math.sin(toRad(lng2 - lng1)) * Math.cos(toRad(lat2));
    const x =
      Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
      Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lng2 - lng1));
    return (toDeg(Math.atan2(y, x)) + 360) % 360;
  }

  function updateBusCoordinates() {
    state.buses.forEach((bus) => {
      if (bus.hasRealCoords) return; // TDX 即時 GPS 座標直接沿用
      const route = getRouteById(bus.routeId);
      if (!route) return;
      const stopIds = route.directions[bus.dir].stops;
      const idx = Math.min(Math.floor(bus.progress), stopIds.length - 2);
      const frac = Math.max(0, Math.min(1, bus.progress - idx));
      const s1 = stops[stopIds[idx]];
      const s2 = stops[stopIds[idx + 1]];
      if (!s1 || !s2) return;
      bus.lat = s1.lat + (s2.lat - s1.lat) * frac;
      bus.lng = s1.lng + (s2.lng - s1.lng) * frac;
      bus.angle = calcBearing(s1.lat, s1.lng, s2.lat, s2.lng);
    });
  }

  function tick() {
    const now = Date.now();
    const dtSec = Math.min((now - state.lastTickMs) / 1000, 2.0);
    state.lastTickMs = now;

    if (state.dataMode === 'timetable') {
      rebuildTimetableBuses();
      syncActiveBusPool();
      notify();
      return;
    }

    if (state.dataMode === 'demo' && !state.paused) {
      const baseStopsPerSec = 1 / 24;
      state.demoBuses.forEach((bus) => {
        const route = getRouteById(bus.routeId);
        if (!route) return;
        const stopIds = route.directions[bus.dir].stops;
        const maxIdx = stopIds.length - 1;

        bus.progress += dtSec * baseStopsPerSec * bus.speedFactor * state.speedMultiplier;

        if (bus.progress >= maxIdx) {
          bus.progress = 0.05;
          bus.dir = bus.dir === 'outbound' ? 'inbound' : 'outbound';
          if (bus.crowdingSource !== 'esp32') {
            bus.occupancy = Math.max(6, Math.min(44, Math.round(10 + Math.random() * 28)));
          }
        }
        bus.lastUpdated = new Date().toLocaleTimeString('zh-TW', { hour12: false });
      });

      syncActiveBusPool();
      notify();
    }
  }

  function getRouteById(routeId) {
    return routes.find((r) => r.id === routeId) || null;
  }

  const CROWD_REPORTS_KEY = 'ptbus_crowd_reports_v1';
  const CROWD_REPORT_TTL_MS = 20 * 60 * 1000; // 乘客回報優先權有效期限：20 分鐘
  const CROWD_MAJORITY_WINDOW_MS = 10 * 60 * 1000; // 多筆衝突時，於最近 10 分鐘內採多數決；平手取最新一筆

  function normalizeDirCode(dir) {
    if (dir === 'inbound' || dir === '1' || dir === 1) return '1';
    if (dir === 'outbound' || dir === '0' || dir === 0) return '0';
    return '';
  }

  function normalizePlate(plate) {
    const p = String(plate || '').trim().toUpperCase();
    if (!p || p === '-1' || p === '進站中') return '';
    return p;
  }

  function normalizeCrowdLevel(level) {
    const s = String(level || '').trim();
    if (s === 'crowded' || s === '無座擁擠') return 'crowded';
    if (s === 'moderate' || s === '快滿座') return 'moderate';
    if (s === 'comfortable' || s === '有空位') return 'comfortable';
    return '';
  }

  function getBusTripKey(routeNumber, dir, plate) {
    return `${String(routeNumber || '').trim()}|${normalizeDirCode(dir)}|${normalizePlate(plate)}`;
  }

  function formatRelativeAge(timestampMs, nowMs = Date.now()) {
    const ts = Number(timestampMs);
    if (!Number.isFinite(ts) || ts <= 0) return '';
    const diffMins = Math.floor(Math.max(0, nowMs - ts) / 60000);
    if (diffMins < 1) return '剛剛';
    return `${diffMins} 分鐘前`;
  }

  function loadCrowdReports() {
    try {
      const raw = localStorage.getItem(CROWD_REPORTS_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveCrowdReports(list) {
    try {
      localStorage.setItem(CROWD_REPORTS_KEY, JSON.stringify(list || []));
    } catch {
      // ignore storage quota errors
    }
  }

  function setSharedCrowdReports(reports) {
    state.sharedCrowdReports = Array.isArray(reports) ? reports : [];
    notify();
  }

  function getMergedNormalizedReports() {
    const seenIds = new Set();
    const out = [];
    const pushOne = (r) => {
      if (!r || typeof r !== 'object') return;
      const id = r.id ? String(r.id) : '';
      if (id && seenIds.has(id)) return;
      const level = normalizeCrowdLevel(r.level);
      const createdAt = Number(r.createdAt);
      const plate = normalizePlate(r.plateNumb ?? r.plate);
      const routeNum = String(r.subRouteId || r.routeName || r.routeNumber || r.routeId || '').trim();
      if (!level || !plate || !routeNum || !Number.isFinite(createdAt) || createdAt <= 0) return;
      if (id) seenIds.add(id);
      out.push({
        id,
        routeNumber: routeNum,
        routeId: String(r.routeId || '').trim(),
        routeName: String(r.routeName || r.routeNumber || '').trim(),
        dir: normalizeDirCode(r.direction ?? r.dir),
        plate,
        level,
        note: String(r.note || ''),
        createdAt,
        expiresAt: Number.isFinite(Number(r.expiresAt)) ? Number(r.expiresAt) : createdAt + CROWD_REPORT_TTL_MS
      });
    };
    (state.sharedCrowdReports || []).forEach(pushOne);
    (state.crowdReports || []).forEach(pushOne);
    return out;
  }

  /**
   * 查詢同一班車（route + direction + plateNumb）於 20 分鐘內的有效乘客回報。
   * 多筆衝突處理：若最近 10 分鐘內有 >= 2 筆，採多數決；平手則以最新一筆為準。
   */
  function findLatestReportForBus(routeNumber, dir, plate, nowMs = Date.now()) {
    const targetRoute = String(routeNumber || '').trim();
    const targetDir = normalizeDirCode(dir);
    const targetPlate = normalizePlate(plate);
    if (!targetRoute || !targetPlate) return null;

    const matches = getMergedNormalizedReports()
      .filter((r) => {
        if (r.plate !== targetPlate) return false;
        const routeOk =
          r.routeNumber === targetRoute || r.routeName === targetRoute || r.routeId === targetRoute;
        if (!routeOk) return false;
        // 方向一致；若舊版無 direction 欄位才容許相容比對
        if (r.dir && targetDir && r.dir !== targetDir) return false;
        const ageMs = nowMs - r.createdAt;
        if (ageMs < 0 || ageMs > CROWD_REPORT_TTL_MS) return false;
        if (Number.isFinite(r.expiresAt) && nowMs >= r.expiresAt) return false;
        return true;
      })
      .sort((a, b) => b.createdAt - a.createdAt);

    if (matches.length === 0) return null;

    const newest = matches[0];
    let chosenLevel = newest.level;
    let viaMajority = false;

    const recent10m = matches.filter((r) => nowMs - r.createdAt <= CROWD_MAJORITY_WINDOW_MS);
    if (recent10m.length >= 2) {
      const counts = { comfortable: 0, moderate: 0, crowded: 0 };
      recent10m.forEach((r) => {
        counts[r.level] = (counts[r.level] || 0) + 1;
      });
      const maxVotes = Math.max(counts.comfortable, counts.moderate, counts.crowded);
      const leaders = Object.keys(counts).filter((lv) => counts[lv] === maxVotes);
      if (leaders.length === 1) {
        chosenLevel = leaders[0];
        viaMajority = true;
      } else {
        // 平手時以最新一筆為準
        chosenLevel = newest.level;
      }
    }

    const meta = levelToCrowdMeta(chosenLevel);
    return {
      level: chosenLevel,
      occupancy: meta.occupancy,
      count: matches.length,
      latestAt: newest.createdAt,
      note: newest.note,
      viaMajority
    };
  }

  function resolveEffectiveCrowd(routeNumber, routeName, dir, plate, nowMs = Date.now()) {
    const rep = findLatestReportForBus(routeNumber, dir, plate, nowMs);
    if (rep) {
      return {
        ...levelToCrowdMeta(rep.level),
        source: 'crowd',
        occupancy: rep.occupancy,
        reportCount: rep.count,
        reportAt: rep.latestAt,
        viaMajority: rep.viaMajority
      };
    }
    const est = estimateCrowdByContext(routeNumber, routeName, new Date(nowMs));
    return {
      ...est,
      source: 'estimated',
      occupancy: est.occupancy,
      reportCount: 0,
      reportAt: null,
      viaMajority: false
    };
  }

  function applyEffectiveCrowd(bus, routeOrNull = null, nowMs = Date.now()) {
    if (!bus) return bus;
    if (bus.crowdingSource === 'esp32') return bus;
    const route = routeOrNull || getRouteById(bus.routeId);
    const eff = resolveEffectiveCrowd(
      bus.routeNumber || route?.number || '',
      route?.name || '',
      bus.dir,
      bus.plate,
      nowMs
    );
    return {
      ...bus,
      occupancy: eff.occupancy,
      crowdingLevel: eff.level,
      crowdingSource: eff.source,
      reportCount: eff.reportCount,
      reportAt: eff.reportAt,
      viaMajority: eff.viaMajority
    };
  }

  function getEffectiveBusCrowd(bus, routeOrNull = null, nowMs = Date.now()) {
    if (!bus) return null;
    if (bus.crowdingSource === 'esp32') {
      return {
        ...getCrowdingInfo(bus.occupancy),
        source: 'esp32',
        occupancy: bus.occupancy,
        reportCount: 0,
        reportAt: null,
        viaMajority: false
      };
    }
    const route = routeOrNull || getRouteById(bus.routeId);
    return resolveEffectiveCrowd(
      bus.routeNumber || route?.number || '',
      route?.name || '',
      bus.dir,
      bus.plate,
      nowMs
    );
  }

  const sharedReportsFetchAt = new Map();
  async function loadSharedCrowdReportsForRoute(routeId = '') {
    if (window.location.protocol === 'file:') return;
    const key = routeId || '__ALL__';
    const now = Date.now();
    if (now - (sharedReportsFetchAt.get(key) || 0) < 30_000) return;
    sharedReportsFetchAt.set(key, now);
    try {
      const qs = routeId ? `?routeId=${encodeURIComponent(routeId)}` : '';
      const res = await fetch(`/api/crowd-reports${qs}`, { method: 'GET' });
      if (!res.ok) return;
      const json = await res.json().catch(() => null);
      if (json && json.ok && Array.isArray(json.reports)) {
        state.sharedCrowdReports = json.reports;
        notify();
      }
    } catch {
      // 靜默失敗，不影響即時到站與歷史推估顯示
    }
  }

  function getTaipeiTimeParts(now = new Date()) {
    try {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Taipei',
        weekday: 'short',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      }).formatToParts(now);
      const map = {};
      parts.forEach((p) => { map[p.type] = p.value; });
      const wkMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
      const day = wkMap[map.weekday] ?? now.getDay();
      const hour = Number(map.hour) % 24;
      const minute = Number(map.minute);
      return { day, isWeekend: day === 0 || day === 6, mins: hour * 60 + minute };
    } catch {
      const d = now instanceof Date ? now : new Date();
      const day = d.getDay();
      return { day, isWeekend: day === 0 || day === 6, mins: d.getHours() * 60 + d.getMinutes() };
    }
  }

  function levelToCrowdMeta(level) {
    const dot = (k) => (window.Icons ? window.Icons.dot(k) : '');
    if (level === 'crowded') {
      return { level: 'crowded', label: '無座擁擠（已無座位，需站立於走道）', shortLabel: '無座擁擠', icon: dot('crowded'), colorClass: 'crowd-crowded', occupancy: 42 };
    }
    if (level === 'moderate') {
      return { level: 'moderate', label: '快滿座（僅剩零星座位，即將客滿）', shortLabel: '快滿座', icon: dot('moderate'), colorClass: 'crowd-moderate', occupancy: 26 };
    }
    return { level: 'comfortable', label: '有空位（座位充足，可輕鬆入座）', shortLabel: '有空位', icon: dot('comfortable'), colorClass: 'crowd-comfortable', occupancy: 12 };
  }

  /**
   * 依台灣時間（星期幾、時段）與路線特性推估擁擠度（無真人回報與 ESP32 時使用）
   */
  function estimateCrowdByContext(routeId, routeName = '', now = new Date()) {
    const rid = String(routeId || '').trim();
    const rname = String(routeName || '').trim();
    const { isWeekend, mins } = getTaipeiTimeParts(now);
    const inRange = (startHHMM, endHHMM) => {
      const [sh, sm] = startHHMM.split(':').map(Number);
      const [eh, em] = endHHMM.split(':').map(Number);
      return mins >= sh * 60 + sm && mins <= eh * 60 + em;
    };

    // 1. 學生專車／校園專車（最高優先）
    const isBranchLetter = /[A-Za-z]$/.test(rid);
    const isSchoolKeyword = /(專車|校園|學校|高中|高職|科大|大學)/.test(rname);
    if (isBranchLetter || isSchoolKeyword) {
      const level = !isWeekend && (inRange('06:30', '08:10') || inRange('16:00', '17:45')) ? 'crowded' : 'comfortable';
      return { ...levelToCrowdMeta(level), source: 'estimated' };
    }

    // 2. 大專通學線
    const collegeRoutes = ['509', '510', '512', '519', '520'];
    if (collegeRoutes.includes(rid)) {
      if (!isWeekend && (inRange('07:00', '08:30') || inRange('16:30', '18:30'))) {
        const peakLevel = inRange('07:20', '08:05') || inRange('17:00', '17:50') ? 'crowded' : 'moderate';
        return { ...levelToCrowdMeta(peakLevel), source: 'estimated' };
      }
      return { ...levelToCrowdMeta('comfortable'), source: 'estimated' };
    }

    // 3. 通勤公路線（8201、8202、8227、8230–8239）
    const numId = Number(rid);
    const isCommuterHighway =
      ['8201', '8202', '8227'].includes(rid) || (Number.isInteger(numId) && numId >= 8230 && numId <= 8239);
    if (isCommuterHighway) {
      const level = !isWeekend && (inRange('06:45', '08:15') || inRange('17:00', '18:30')) ? 'moderate' : 'comfortable';
      return { ...levelToCrowdMeta(level), source: 'estimated' };
    }

    // 4. 觀光線
    const touristRoutes = ['9189', '9188', '9127', '9117'];
    if (touristRoutes.includes(rid)) {
      const level = isWeekend && (inRange('09:00', '12:00') || inRange('15:00', '18:30')) ? 'moderate' : 'comfortable';
      return { ...levelToCrowdMeta(level), source: 'estimated' };
    }

    return { ...levelToCrowdMeta('comfortable'), source: 'estimated' };
  }

  function getCrowdingInfo(occupancy) {
    const dot = (k) => (window.Icons ? window.Icons.dot(k) : '');
    if (occupancy <= 18) {
      return {
        level: 'comfortable',
        label: '有空位',
        shortLabel: '有空位',
        icon: dot('comfortable'),
        colorClass: 'crowd-comfortable',
        approxRange: '座位充足，可輕鬆入座'
      };
    }
    if (occupancy <= 35) {
      return {
        level: 'moderate',
        label: '快滿座',
        shortLabel: '快滿座',
        icon: dot('moderate'),
        colorClass: 'crowd-moderate',
        approxRange: '僅剩零星座位，即將客滿'
      };
    }
    return {
      level: 'crowded',
      label: '無座擁擠',
      shortLabel: '無座擁擠',
      icon: dot('crowded'),
      colorClass: 'crowd-crowded',
      approxRange: '已無座位，需站立於走道'
    };
  }

  function getSourceBadge(source, reportCount, reportAt, nowMs = Date.now()) {
    const ic = (name) => (window.Icons ? `${window.Icons.svg(name)} ` : '');
    if (source === 'esp32') return `${ic('radio')}ESP32 無線感測`;
    if (source === 'crowd') {
      const age = formatRelativeAge(reportAt, nowMs);
      const countSuffix = reportCount > 1 ? ` (${reportCount}筆)` : '';
      return `${ic('hand')}乘客回報${age ? ` · ${age}` : ''}${countSuffix}`;
    }
    return `${ic('bar-chart')}歷史推估`;
  }

  function getCrowdSourceShort(source, reportAt, nowMs = Date.now()) {
    if (source === 'esp32') return 'ESP32 感測';
    if (source === 'crowd') {
      const age = formatRelativeAge(reportAt, nowMs);
      return age ? `乘客回報 · ${age}` : '乘客回報';
    }
    return '歷史推估';
  }

  /**
   * 嚴格守門：唯有同時確認「有實際行駛中／已發車的來車」且狀態為正常行駛進站推估時，才允許顯示擁擠度
   */
  function canShowCrowdingForEta(eta, isLast = false) {
    if (isLast || !eta) return false;
    if (eta.stopStatus === 1 || eta.stopStatus === 2 || eta.stopStatus === 3 || eta.stopStatus === 4) return false;
    if (eta.stopStatus !== undefined && eta.stopStatus !== null && eta.stopStatus !== 0) return false;
    const isActiveKind =
      eta.badgeKind === 'arriving' || eta.badgeKind === 'soon' || eta.badgeKind === 'countdown';
    if (!isActiveKind) return false;
    if (typeof eta.minutes !== 'number' || eta.minutes < 0 || eta.minutes >= 900) return false;
    if (!eta.bus || !eta.bus.plate) return false;
    if (typeof eta.bus.occupancy !== 'number') return false;
    return true;
  }

  /**
   * 取得站牌預估到站資訊（統一支援 TDX 即時資料 / 真實時刻表 / 模擬引擎）
   * statusBadgeKind: 'arriving' | 'soon' | 'countdown' | 'clock' | 'due' | 'no_service'
   */
  function getStopEta(routeId, dir, stopIndex) {
    const route = getRouteById(routeId);
    if (!route) return null;
    const stopId = route.directions[dir].stops[stopIndex];
    const stopObj = stops[stopId];

    // 1. 純 TDX 官方即時模式（按單一路線即時查詢；尚未查詢前不誤標「暫未連線」）
    if (state.dataMode === 'tdx') {
      const rStatus = state.routeLiveStatus[route.number] || 'idle';
      if (rStatus === 'loading') {
        return { minutes: 999, statusText: '載入中…', badgeKind: 'no_service', stopStatus: null, isArriving: false, isAtStop: false, bus: null };
      }
      if (!state.tdxConfig.enabled || rStatus === 'idle') {
        return { minutes: 999, statusText: rStatus === 'error' ? '暫未連線' : '--', badgeKind: 'no_service', stopStatus: null, isArriving: false, isAtStop: false, bus: null };
      }
      const tdx = lookupTdxEta(route, dir, stopObj);
      const dirActiveBuses = state.buses.filter((b) => b.routeId === routeId && b.dir === dir);
      const hasOperatingBus = dirActiveBuses.length > 0;

      // 若本子路線+方向所有線上車輛的站序都已大於某站（後方無車），強制標示「已過站」並隱藏擁擠度
      const allBusesPassedThisStop =
        hasOperatingBus &&
        dirActiveBuses.every((b) => {
          const bStopIdx = Math.floor(b.progress);
          return bStopIdx > stopIndex || (b.a2EventType === 0 && bStopIdx >= stopIndex);
        });
      if (allBusesPassedThisStop && (!tdx || !tdx.nextBusTime || tdx.stopStatus !== 1)) {
        return {
          minutes: 999,
          statusText: '已過站',
          badgeKind: 'due',
          stopStatus: 3,
          isArriving: false,
          isAtStop: false,
          isPassed: true,
          bus: null
        };
      }

      // 僅匹配尚未過站（或車牌完全吻合）之車輛，不可硬塞已過站的前車
      const matchingBus =
        (tdx && tdx.plate && dirActiveBuses.find((b) => b.plate === tdx.plate && Math.floor(b.progress) <= stopIndex)) ||
        dirActiveBuses.find((b) => Math.floor(b.progress) <= stopIndex) ||
        null;

      if (tdx) {
        // 1. 有即時秒數 EstimateTime（StopStatus === 0 且非負秒數，非阻擋狀態）
        if (
          typeof tdx.estimateSec === 'number' &&
          tdx.estimateSec >= 0 &&
          tdx.stopStatus !== 1 &&
          tdx.stopStatus !== 2 &&
          tdx.stopStatus !== 3 &&
          tdx.stopStatus !== 4
        ) {
          const normalizedStatus = tdx.stopStatus === undefined || tdx.stopStatus === null ? 0 : tdx.stopStatus;
          if (tdx.estimateSec <= 60) {
            return { minutes: 0, statusText: '進站中', badgeKind: 'arriving', stopStatus: normalizedStatus, estimateSec: tdx.estimateSec, isArriving: true, isAtStop: true, bus: matchingBus };
          }
          const mins = Math.max(1, Math.round(tdx.estimateSec / 60));
          if (mins <= 3) {
            return { minutes: mins, statusText: `${mins} 分`, badgeKind: 'soon', stopStatus: normalizedStatus, estimateSec: tdx.estimateSec, isArriving: true, isAtStop: false, bus: matchingBus };
          }
          return { minutes: mins, statusText: `${mins} 分`, badgeKind: 'countdown', stopStatus: normalizedStatus, estimateSec: tdx.estimateSec, isArriving: false, isAtStop: false, bus: matchingBus };
        }
        // 2. StopStatus === 1（尚未發車／車已開走等下一班：優先 TDX NextBusTime，若缺則退回 TDX Schedule 下一班發車時間）
        if (tdx.stopStatus === 1) {
          const fallbackNext = tdx.nextBusTime || findNextDepartureFromSchedule(route, dir);
          if (fallbackNext) {
            return { minutes: 90, statusText: fallbackNext, badgeKind: 'clock', stopStatus: 1, isArriving: false, isAtStop: false, bus: null };
          }
          return { minutes: 999, statusText: '尚未發車', badgeKind: 'no_service', stopStatus: 1, isArriving: false, isAtStop: false, bus: null };
        }
        // 3. StopStatus === 3 / 4 / 2
        if (tdx.stopStatus === 3) {
          return { minutes: 999, statusText: '末班駛離', badgeKind: 'due', stopStatus: 3, isArriving: false, isAtStop: false, bus: null };
        }
        if (tdx.stopStatus === 4) {
          return {
            minutes: 999,
            statusText: hasOperatingBus ? '暫無資料' : '今日未營運',
            badgeKind: 'no_service',
            stopStatus: 4,
            isArriving: false,
            isAtStop: false,
            bus: null
          };
        }
        if (tdx.stopStatus === 2) {
          return { minutes: 999, statusText: '交管不停', badgeKind: 'due', stopStatus: 2, isArriving: false, isAtStop: false, bus: null };
        }
        if (tdx.nextBusTime) {
          return { minutes: 90, statusText: tdx.nextBusTime, badgeKind: 'clock', stopStatus: tdx.stopStatus ?? null, isArriving: false, isAtStop: false, bus: null };
        }
        return { minutes: 999, statusText: '暫無資料', badgeKind: 'no_service', stopStatus: tdx.stopStatus ?? null, isArriving: false, isAtStop: false, bus: null };
      }

      // 該站無對應 TDX 預估資料時，不掛載車輛也不誤顯示擁擠度
      const allEnded = isDirectionAllLastBusLeft(route, dir);
      return {
        minutes: 999,
        statusText: allEnded ? '末班駛離' : '暫無資料',
        badgeKind: allEnded ? 'due' : 'no_service',
        stopStatus: allEnded ? 3 : null,
        isArriving: false,
        isAtStop: false,
        bus: null
      };
    }

    // 2. 真實時刻表即時演算模式（對齊屏東縣官方動態網 ebus.pthg.gov.tw 規則）
    if (state.dataMode === 'timetable') {
      const nowMin = getNowMinutesOfDay();
      const offsetMin = getStopOffsetMinutes(route, dir, stopIndex);
      const timetable = route.directions[dir].timetable || [];
      const activeDirBus = state.buses.find((b) => b.routeId === routeId && b.dir === dir) || null;
      const fallbackBus =
        activeDirBus ||
        state.demoBuses.find((b) => b.routeId === routeId && b.dir === dir) ||
        state.demoBuses.find((b) => b.routeId === routeId) ||
        null;

      if (timetable.length === 0) {
        return { minutes: 999, statusText: '未發車', badgeKind: 'no_service', isArriving: false, isAtStop: false, bus: fallbackBus };
      }

      // 找出下一個即將經過此站的班次（發車時間 + 到此站偏移 >= 目前時間 - 0.5 分）
      let nextArrivalMin = null;
      let isNextBusInTransit = false;
      for (const depStr of timetable) {
        const depMin = parseHHMMToMinutes(depStr);
        const arrMin = depMin + offsetMin;
        if (arrMin >= nowMin - 0.5) {
          nextArrivalMin = arrMin;
          isNextBusInTransit = nowMin >= depMin;
          break;
        }
      }

      if (nextArrivalMin === null) {
        return {
          minutes: 999,
          statusText: '末班駛離',
          badgeKind: 'due',
          isArriving: false,
          isAtStop: false,
          bus: fallbackBus
        };
      }

      const diffMin = nextArrivalMin - nowMin;
      const rounded = Math.max(0, Math.round(diffMin));

      if (diffMin <= 0.6 && isNextBusInTransit) {
        return {
          minutes: 0,
          statusText: '進站中',
          badgeKind: 'arriving',
          isArriving: true,
          isAtStop: true,
          bus: activeDirBus || fallbackBus
        };
      }
      if (diffMin <= 3 && isNextBusInTransit) {
        return {
          minutes: rounded,
          statusText: `${rounded} 分`,
          badgeKind: 'soon',
          isArriving: true,
          isAtStop: false,
          bus: activeDirBus || fallbackBus
        };
      }
      // 該班次已從總站發車且 60 分內會到站：顯示綠底倒數「X 分」；若尚未從總站發車或較遠：顯示官方時鐘「HH:MM」
      if (isNextBusInTransit || diffMin <= 25) {
        return {
          minutes: rounded,
          statusText: `${rounded} 分`,
          badgeKind: 'countdown',
          isArriving: false,
          isAtStop: false,
          bus: activeDirBus || fallbackBus
        };
      }
      return {
        minutes: rounded,
        statusText: formatMinutesToHHMM(nextArrivalMin),
        badgeKind: 'clock',
        isArriving: false,
        isAtStop: false,
        bus: fallbackBus
      };
    }

    // 3. 動態模擬展示模式
    const dirBuses = state.buses.filter((b) => b.routeId === routeId && b.dir === dir);
    const minPerStop = route.minPerStop || (route.fareType === 'mileage' ? 2.5 : 1.7);

    let bestBus = null;
    let bestMinutes = Infinity;

    dirBuses.forEach((bus) => {
      const diffStops = stopIndex - bus.progress;
      if (diffStops >= -0.15) {
        const mins = Math.max(0, diffStops * minPerStop);
        if (mins < bestMinutes) {
          bestMinutes = mins;
          bestBus = bus;
        }
      }
    });

    if (!bestBus) {
      const fallbackMins = Math.round((route.headwayMinutes || 20) * 0.45);
      return {
        minutes: fallbackMins,
        statusText: `${fallbackMins} 分`,
        badgeKind: 'countdown',
        isArriving: false,
        isAtStop: false,
        bus: dirBuses[0] || null,
        betterNextBus: null
      };
    }

    const rounded = Math.round(bestMinutes);
    const isAtStop = bestMinutes < 0.4;
    const isArriving = bestMinutes < 2.5;

    let statusText = `${rounded} 分`;
    let badgeKind = 'countdown';
    if (isAtStop) {
      statusText = '進站中';
      badgeKind = 'arriving';
    } else if (isArriving) {
      statusText = `即將進站 (${rounded}分)`;
      badgeKind = 'soon';
    }

    let betterNextBus = null;
    if (getCrowdingInfo(bestBus.occupancy).level === 'crowded') {
      const others = dirBuses
        .filter((b) => b.id !== bestBus.id && stopIndex - b.progress > stopIndex - bestBus.progress)
        .sort((a, b) => b.progress - a.progress);
      if (others.length > 0) {
        const alt = others[0];
        const altMins = Math.round((stopIndex - alt.progress) * minPerStop);
        if (getCrowdingInfo(alt.occupancy).level !== 'crowded') {
          betterNextBus = {
            plate: alt.plate,
            minutes: altMins,
            crowding: getCrowdingInfo(alt.occupancy)
          };
        }
      }
    }

    return {
      minutes: rounded,
      statusText,
      badgeKind,
      isArriving,
      isAtStop,
      bus: bestBus,
      betterNextBus
    };
  }

  function submitCrowdReport(busId, level, note = '') {
    const bus =
      state.buses.find((b) => b.id === busId) ||
      state.tdxBuses.find((b) => b.id === busId) ||
      state.demoBuses.find((b) => b.id === busId);
    if (!bus) return false;
    const route = getRouteById(bus.routeId);
    const mapOccupancy = { comfortable: 12, moderate: 26, crowded: 42 };
    const nextOcc = mapOccupancy[level] ?? 24;
    const now = Date.now();
    const dirCode = normalizeDirCode(bus.dir);
    const dirLabel = route ? route.directions[bus.dir].label : bus.dir;

    state.crowdReports.unshift({
      id: `rep_${now}_${Math.random().toString(36).slice(2, 6)}`,
      routeId: String(bus.routeId || ''),
      subRouteId: String(route?.subRouteId || bus.routeNumber || ''),
      routeNumber: bus.routeNumber,
      dir: dirCode,
      direction: dirCode,
      plate: bus.plate,
      dirLabel,
      level,
      note: note.trim() || `乘客即時回報：${getCrowdingInfo(nextOcc).label}`,
      createdAt: now,
      expiresAt: now + CROWD_REPORT_TTL_MS,
      time: '剛剛'
    });
    if (state.crowdReports.length > 30) state.crowdReports.length = 30;
    saveCrowdReports(state.crowdReports);

    const eff = resolveEffectiveCrowd(bus.routeNumber, route?.name || '', bus.dir, bus.plate, now);
    [state.buses, state.tdxBuses, state.demoBuses, state.timetableBuses].forEach((pool) => {
      const target = pool.find((b) => b.id === busId);
      if (target) {
        target.occupancy = eff.occupancy;
        target.crowdingLevel = eff.level;
        target.crowdingSource = eff.source;
        target.reportCount = eff.reportCount;
        target.reportAt = eff.reportAt;
        target.viaMajority = eff.viaMajority;
        target.lastUpdated = new Date(now).toLocaleTimeString('zh-TW', { hour12: false });
      }
    });

    notify();
    return true;
  }

  function updateBusFromEsp32(busId, estimatedPassengers) {
    const occ = Math.max(0, Math.min(55, Math.round(estimatedPassengers)));
    [state.buses, state.demoBuses, state.timetableBuses].forEach((pool) => {
      const target = pool.find((b) => b.id === busId);
      if (target) {
        target.occupancy = occ;
        target.crowdingSource = 'esp32';
        target.lastUpdated = new Date().toLocaleTimeString('zh-TW', { hour12: false });
      }
    });
    notify();
  }

  function findNearbyStops(lat, lng, radiusMeters = 500) {
    const results = [];
    Object.values(stops).forEach((stop) => {
      if (!stop) return;
      const slat = Number(stop.lat);
      const slng = Number(stop.lng);
      if (
        !Number.isFinite(slat) ||
        !Number.isFinite(slng) ||
        (slat === 0 && slng === 0) ||
        slat < 21.8 ||
        slat > 23.0 ||
        slng < 120.3 ||
        slng > 121.0
      ) {
        return;
      }
      // 排除 routes-index.json 尚未取得真實座標的占位點（22.6693, 120.4862），避免把外鄉鎮站牌如小灣誤算成在屏東車站旁
      if (stop.isPlaceholderCoord) return;
      if (
        String(stop.id || '').startsWith('IDX_') &&
        Math.abs(slat - 22.6693) < 0.0002 &&
        Math.abs(slng - 120.4862) < 0.0002
      ) {
        return;
      }
      const dist = Math.round(haversineMeters(lat, lng, slat, slng));
      if (dist <= radiusMeters) {
        const passing = [];
        routes.forEach((route) => {
          ['outbound', 'inbound'].forEach((dir) => {
            const idx = route.directions[dir].stops.indexOf(stop.id);
            if (idx !== -1 && idx < route.directions[dir].stops.length - 1) {
              const eta = getStopEta(route.id, dir, idx);
              passing.push({
                route,
                dir,
                stopIndex: idx,
                destination: route.directions[dir].destination,
                eta
              });
            }
          });
        });
        passing.sort((a, b) => (a.eta?.minutes ?? 999) - (b.eta?.minutes ?? 999));
        results.push({ stop, distance: dist, passing });
      }
    });
    results.sort((a, b) => a.distance - b.distance);
    return results;
  }

  function toArray(v) {
    if (Array.isArray(v)) return v;
    if (v && typeof v === 'object') return [v];
    return [];
  }

  function getApiUrl(path) {
    return `${state.tdxConfig.apiBase || ''}${path}`;
  }

  function ensureTdxPolling() {
    if (state.tdxTimer) return;
    state.tdxTimer = setInterval(() => {
      // 僅在有開啟單一路線詳情時每 20 秒輪詢「該條路線」，不再抓全縣 /api/tdx/live
      if (state.dataMode === 'tdx' && state.activeDetailRoute) {
        fetchSingleRouteLive(state.activeDetailRoute.number, state.activeDetailRoute.tdxType || 'City');
      }
    }, 20000);
  }

  function applyTdxPayload(json, isCloudMode = false, mergeOnly = false) {
    const nextEtaMap = mergeOnly ? { ...state.tdxEtaMap } : {};
    const allEtas = [...toArray(json.data?.cityEta), ...toArray(json.data?.interEta)];
    allEtas.forEach((item) => {
      const baseName = item?.RouteName?.Zh_tw;
      const subName = item?.SubRouteName?.Zh_tw;
      const subRouteId = item?.SubRouteID ? String(item.SubRouteID).trim() : '';
      const dir = Number(item?.Direction) === 1 ? 'inbound' : 'outbound';
      const sName = normalizeStopName(item?.StopName?.Zh_tw);
      const stopId = item?.StopID ? String(item.StopID).trim() : '';
      if ((!baseName && !subName) || (!sName && !stopId)) return;

      let nextTime = null;
      if (item.NextBusTime) {
        const dt = new Date(item.NextBusTime);
        if (!Number.isNaN(dt.getTime())) {
          try {
            nextTime = dt.toLocaleTimeString('zh-TW', {
              timeZone: 'Asia/Taipei',
              hour12: false,
              hour: '2-digit',
              minute: '2-digit'
            });
          } catch {
            nextTime = dt.toLocaleTimeString('zh-TW', { hour12: false, hour: '2-digit', minute: '2-digit' });
          }
        }
      }
      const plate = item.PlateNumb && item.PlateNumb !== '-1' ? String(item.PlateNumb).trim() : '';
      const entry = {
        stopStatus: parseStopStatus(item.StopStatus),
        estimateSec: parseEstimateSec(item.EstimateTime),
        nextBusTime: nextTime,
        plate,
        subRouteId,
        subName: subName || '',
        updateTime: item.UpdateTime || ''
      };

      const setBest = (k) => {
        if (shouldReplaceEta(nextEtaMap[k], entry)) {
          nextEtaMap[k] = entry;
        }
      };

      // 嚴格區分 SubRouteName / SubRouteID，禁止子路線 (8238A) 覆寫母路線 (8238) 或彼此混用
      if (subName) {
        nextEtaMap[`SUBMETA:${subName}|${dir}`] = true;
        if (sName) setBest(`${subName}|${dir}|${sName}`);
        if (stopId) setBest(`${subName}|${dir}|#ID:${stopId}`);
      } else if (baseName) {
        if (sName) setBest(`${baseName}|${dir}|${sName}`);
        if (stopId) setBest(`${baseName}|${dir}|#ID:${stopId}`);
      }
      if (subRouteId) {
        if (sName) setBest(`SUBID:${subRouteId}|${dir}|${sName}`);
        if (stopId) setBest(`SUBID:${subRouteId}|${dir}|#ID:${stopId}`);
      }
    });

    // 建立 RealTimeNearStop 查找表（含 1-based StopSequence 與 A2EventType：0=離站 / 1=進站）
    const nearStopByPlate = new Map();
    const allNear = [...toArray(json.data?.cityNear), ...toArray(json.data?.interNear)];
    allNear.forEach((n) => {
      const plate = n?.PlateNumb ? String(n.PlateNumb).trim() : '';
      if (!plate || plate === '-1') return;
      const subName = String(n?.SubRouteName?.Zh_tw || n?.RouteName?.Zh_tw || '').trim();
      const dir = Number(n?.Direction) === 1 ? 'inbound' : 'outbound';
      const seq = Number(n?.StopSequence);
      const evtRaw = n?.A2EventType;
      const a2EventType =
        evtRaw !== undefined && evtRaw !== null && evtRaw !== '' ? Number(evtRaw) : null;
      const key = `${subName}|${dir}|${plate}`;
      const prev = nearStopByPlate.get(key);
      const ts = n?.GPSTime || n?.UpdateTime || '';
      if (!prev || (ts && (!prev.ts || new Date(ts).getTime() >= new Date(prev.ts).getTime()))) {
        nearStopByPlate.set(key, {
          stopSeq: Number.isFinite(seq) && seq >= 1 ? seq : null,
          a2EventType: a2EventType === 0 || a2EventType === 1 ? a2EventType : null,
          stopName: normalizeStopName(n?.StopName?.Zh_tw),
          ts
        });
      }
    });

    const nextTdxBuses = mergeOnly ? state.tdxBuses.filter((b) => {
      if (!json.route) return true;
      return b.routeNumber !== json.route && b.parentRoute !== json.route;
    }) : [];
    const seenPlates = new Set(nextTdxBuses.map((b) => b.plate));
    const allBusPos = [...toArray(json.data?.cityBus), ...toArray(json.data?.interBus)];
    allBusPos.forEach((b) => {
      // 過濾收班／非營運車輛（DutyStatus 有欄位且 !== 1）與超過 10 分鐘未更新的幽靈車
      if (b?.DutyStatus !== undefined && b?.DutyStatus !== null && b?.DutyStatus !== '' && Number(b.DutyStatus) !== 1) {
        return;
      }
      if (!isFreshUpdateTime(b?.UpdateTime || b?.GPSTime)) {
        return;
      }

      const rName = b?.SubRouteName?.Zh_tw || b?.RouteName?.Zh_tw;
      // 嚴格對應 SubRouteName（如 8238A），不可把 8238A 錯掛到 8238
      const route =
        routes.find((r) => r.number === rName) ||
        (!b?.SubRouteName?.Zh_tw ? routes.find((r) => r.number === b?.RouteName?.Zh_tw) : null);
      if (!route || !b?.BusPosition || !b?.PlateNumb || seenPlates.has(b.PlateNumb)) return;
      seenPlates.add(b.PlateNumb);
      const dir = Number(b.Direction) === 1 ? 'inbound' : 'outbound';
      const stopIds = route.directions[dir]?.stops || [];
      if (stopIds.length === 0) return;

      // 優先讀取 RealTimeNearStop / eBus 提供的 1-based StopSequence 與 A2EventType（0=離站、1=進站）
      const nearInfo =
        nearStopByPlate.get(`${route.number}|${dir}|${b.PlateNumb}`) ||
        nearStopByPlate.get(`${b?.RouteName?.Zh_tw || ''}|${dir}|${b.PlateNumb}`) ||
        null;
      const rawSeq = Number(b?.StopSequence) || (nearInfo?.stopSeq || 0);
      const rawEvt =
        b?.A2EventType !== undefined && b?.A2EventType !== null && b?.A2EventType !== ''
          ? Number(b.A2EventType)
          : nearInfo?.a2EventType ?? null;
      const a2EventType = rawEvt === 0 || rawEvt === 1 ? rawEvt : null;

      let baseIdx = -1;
      if (rawSeq >= 1 && rawSeq <= stopIds.length) {
        baseIdx = rawSeq - 1; // TDX/eBus StopSequence 為 1-based，轉陣列 0-based 索引須減 1
      } else if (nearInfo?.stopName) {
        baseIdx = stopIds.findIndex((sid) => normalizeStopName(stops[sid]?.name) === nearInfo.stopName);
      }

      if (baseIdx === -1 && hasRealStopCoords(stopIds)) {
        let nearestDist = Infinity;
        stopIds.forEach((sid, idx) => {
          const s = stops[sid];
          if (!s) return;
          const d = haversineMeters(b.BusPosition.PositionLat, b.BusPosition.PositionLon, s.lat, s.lng);
          if (d < nearestDist) {
            nearestDist = d;
            baseIdx = idx;
          }
        });
      }

      if (baseIdx === -1) {
        let minEst = Infinity;
        stopIds.forEach((sid, idx) => {
          const s = stops[sid];
          if (!s) return;
          const norm = normalizeStopName(s.name);
          const e = nextEtaMap[`${route.number}|${dir}|${norm}`];
          if (e && e.plate === b.PlateNumb && typeof e.estimateSec === 'number' && e.estimateSec < minEst) {
            minEst = e.estimateSec;
            baseIdx = idx;
          }
        });
      }

      if (baseIdx === -1) {
        return; // 無法精準定位站序時不要預設塞到 index 0
      }

      // A2EventType === 0 代表已「離站」，移到該站與下一站之間 (+0.5)，不要停在原站
      const progress =
        a2EventType === 0 && baseIdx < stopIds.length - 1
          ? Math.min(stopIds.length - 1.01, baseIdx + 0.5)
          : baseIdx;

      const eff = resolveEffectiveCrowd(route.number, route.name, dir, b.PlateNumb);

      nextTdxBuses.push({
        id: `${route.id}_${b.PlateNumb}`,
        routeId: route.id,
        routeNumber: route.number,
        parentRoute: route.parentRoute || route.number,
        plate: b.PlateNumb,
        dir,
        progress,
        stopIdx: baseIdx,
        a2EventType,
        hasRealCoords: true,
        isFreshOperating: true,
        lat: b.BusPosition.PositionLat,
        lng: b.BusPosition.PositionLon,
        angle: b.Azimuth || 0,
        occupancy: eff.occupancy,
        crowdingLevel: eff.level,
        crowdingSource: eff.source,
        reportCount: eff.reportCount,
        reportAt: eff.reportAt,
        viaMajority: eff.viaMajority,
        lastUpdated: json.fetchedAt || new Date().toLocaleTimeString('zh-TW', { hour12: false })
      });
    });

    if (allEtas.length === 0 && Array.isArray(json.errors) && json.errors.length > 0) {
      throw new Error(json.errors[0]);
    }

    state.tdxEtaMap = nextEtaMap;
    state.tdxBuses = nextTdxBuses;
    state.tdxConfig.enabled = true;
    if (!mergeOnly) {
      state.tdxConfig.allRoutesSynced = true;
    }
    state.tdxConfig.cloudMode = isCloudMode;
    state.tdxConfig.lastError = null;
    state.dataMode = 'tdx';
    state.tdxConfig.lastSyncTime = json.fetchedAt || new Date().toLocaleTimeString('zh-TW', { hour12: false });
    const modeLabel = isCloudMode ? '雲端環境變數自動連線' : '手動金鑰測試連線';
    state.tdxConfig.lastSyncStatus = `已連線官方 TDX 即時模式（${modeLabel}｜更新 ${allEtas.length} 筆站點預估、${nextTdxBuses.length} 台實車 GPS）`;

    ensureTdxPolling();
    syncActiveBusPool();
    notify();
    return { ok: true, message: state.tdxConfig.lastSyncStatus };
  }

  function applyEbusStopCoords(routeNumber, stopCoords) {
    if (!routeNumber || !Array.isArray(stopCoords) || stopCoords.length === 0) return;
    const route = routes.find((r) => r.number === routeNumber) || routes.find((r) => r.parentRoute === routeNumber);
    if (!route) return;
    ['outbound', 'inbound'].forEach((dir) => {
      const stopIds = route.directions[dir]?.stops || [];
      stopIds.forEach((sid, idx) => {
        const s = stops[sid];
        if (!s) return;
        const norm = normalizeStopName(s.name);
        const match =
          stopCoords.find((c) => c.dir === dir && c.seq === idx + 1) ||
          stopCoords.find((c) => c.dir === dir && normalizeStopName(c.name) === norm) ||
          stopCoords.find((c) => normalizeStopName(c.name) === norm);
        if (match && Number.isFinite(match.lat) && Number.isFinite(match.lng)) {
          s.lat = match.lat;
          s.lng = match.lng;
        }
      });
    });
  }

  // 按需抓取單一路線即時資料：優先呼叫屏東官方 /api/ebus/live（後端失敗時自動 fallback 回 TDX），含 13 秒逾時保護
  async function fetchSingleRouteLive(routeNumber, tdxType = 'InterCity') {
    if (!routeNumber || window.location.protocol === 'file:') {
      if (routeNumber) {
        state.routeLiveStatus[routeNumber] = 'error';
        state.routeLiveError[routeNumber] = '本機檔案模式無法連線 API';
        notify();
      }
      return { ok: false };
    }

    state.routeLiveStatus[routeNumber] = 'loading';
    state.routeLiveError[routeNumber] = null;
    notify();

    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutTimer = setTimeout(() => {
      if (ctrl) ctrl.abort();
    }, 13000);

    try {
      try {
        const ebusUrl = getApiUrl(
          `/api/ebus/live?route=${encodeURIComponent(routeNumber)}&type=${encodeURIComponent(tdxType)}`
        );
        const res = await fetch(ebusUrl, { method: 'GET', signal: ctrl ? ctrl.signal : undefined });
        if (res.ok) {
          const json = await res.json();
          if (json.ok) {
            if (Array.isArray(json.stopCoords) && json.stopCoords.length > 0) {
              applyEbusStopCoords(routeNumber, json.stopCoords);
            }
            const out = applyTdxPayload(json, true, true);
            state.routeLiveStatus[routeNumber] = 'ok';
            state.routeLiveFetchedAt[routeNumber] = Date.now();
            notify();
            return out;
          }
        }
      } catch {
        // fallback to /api/tdx/live below
      }

      try {
        const url = getApiUrl(
          `/api/tdx/live?type=${encodeURIComponent(tdxType)}&route=${encodeURIComponent(routeNumber)}`
        );
        const res = await fetch(url, { method: 'GET', signal: ctrl ? ctrl.signal : undefined });
        if (res.ok) {
          const json = await res.json();
          if (json.ok && json.configured) {
            const out = applyTdxPayload(json, true, true);
            state.routeLiveStatus[routeNumber] = 'ok';
            state.routeLiveFetchedAt[routeNumber] = Date.now();
            notify();
            return out;
          }
        }
      } catch {
        // handled below
      }

      state.routeLiveStatus[routeNumber] = 'error';
      state.routeLiveError[routeNumber] = '暫未取得即時動態';
      notify();
      return { ok: false };
    } finally {
      clearTimeout(timeoutTimer);
    }
  }

  function findNextDepartureFromSchedule(route, dir) {
    if (!route) return null;
    const nowStr = (() => {
      try {
        return new Date().toLocaleTimeString('zh-TW', {
          timeZone: 'Asia/Taipei',
          hour12: false,
          hour: '2-digit',
          minute: '2-digit'
        });
      } catch {
        const d = new Date();
        return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      }
    })();
    const keys = [`${route.number}|${dir}`];
    if (route.parentRoute && route.parentRoute !== route.number) {
      keys.push(`${route.parentRoute}|${dir}`);
    }
    for (const k of keys) {
      const list = state.tdxScheduleMap[k];
      if (!Array.isArray(list) || list.length === 0) continue;
      const nextDep = list.find((t) => t >= nowStr);
      if (nextDep) return nextDep;
    }
    return null;
  }

  async function fetchRouteSchedule(routeNumber, tdxType = 'InterCity') {
    if (!routeNumber || window.location.protocol === 'file:') return;
    const reqKey = `${tdxType}:${routeNumber}`;
    if (state.tdxScheduleRequested.has(reqKey)) return;
    state.tdxScheduleRequested.add(reqKey);
    try {
      const url = getApiUrl(
        `/api/tdx/route-schedule?type=${encodeURIComponent(tdxType)}&route=${encodeURIComponent(routeNumber)}`
      );
      const res = await fetch(url, { method: 'GET' });
      if (!res.ok) return;
      const json = await res.json();
      if (!json.ok || !Array.isArray(json.schedules)) return;
      json.schedules.forEach((sc) => {
        const dirKey = Number(sc.direction) === 1 ? 'inbound' : 'outbound';
        const deps = toArray(sc.departures).map(String).filter(Boolean).sort();
        if (deps.length > 0) {
          state.tdxScheduleMap[`${sc.subRoute}|${dirKey}`] = deps;
        }
      });
      notify();
    } catch {
      // ignore schedule fetch failure
    }
  }

  function selectActiveDetailRoute(route) {
    if (!route) {
      state.activeDetailRoute = null;
      return;
    }
    const baseNum = route.parentRoute || route.number;
    const tdxType = route.tdxType || 'City';
    state.activeDetailRoute = {
      number: route.number,
      parentRoute: baseNum,
      tdxType
    };
    if (state.dataMode === 'tdx') {
      ensureTdxPolling();
      // 點開單一路線才即時抓取「這一條」路線資料（優先 /api/ebus/live，失敗 fallback /api/tdx/live）
      fetchSingleRouteLive(route.number, tdxType);
      // 預載當日班次表（後端快取 6 小時），作為 NextBusTime 備援
      fetchRouteSchedule(baseNum, tdxType);
    }
  }

  // 自動向雲端後端 GET /api/tdx/live 取得即時資料（使用伺服器環境變數，前端完全不碰金鑰）
  async function syncFromCloudLive(silent = false) {
    if (window.location.protocol === 'file:') {
      return { ok: false, configured: false, message: '目前為本機 file:// 開啟模式' };
    }

    try {
      const res = await fetch(getApiUrl('/api/tdx/live'), { method: 'GET' });
      if (!res.ok) {
        if (!silent && res.status !== 404) {
          state.tdxConfig.lastSyncStatus = `雲端代理暫時異常 (HTTP ${res.status})，維持本地即時時刻表模式`;
          notify();
        }
        return { ok: false, configured: false, message: state.tdxConfig.lastSyncStatus };
      }

      const json = await res.json();
      if (!json.configured) {
        // 尚未設定雲端環境變數，靜默保持「真實時刻」模式
        state.tdxConfig.cloudMode = false;
        return { ok: false, configured: false, message: json.error || '雲端尚未設定環境變數' };
      }
      if (!json.ok) {
        throw new Error(json.error || 'TDX 資料取得失敗');
      }

      return applyTdxPayload(json, true);
    } catch (err) {
      state.tdxConfig.lastError = err.message || '連線失敗';
      if (!silent) {
        state.tdxConfig.lastSyncStatus = `雲端即時動態連線失敗（${err.message}），請重試`;
        notify();
      }
      syncActiveBusPool();
      return { ok: false, configured: true, message: err.message };
    }
  }

  // 透過 /api/tdx/proxy 無 CORS 限制抓取官方 TDX 屏東市區＋公路客運即時資料（優先使用雲端環境變數）
  async function syncTdxLive(clientId, clientSecret) {
    const cid = (clientId ?? state.tdxConfig.clientId).trim();
    const csec = (clientSecret ?? state.tdxConfig.clientSecret).trim();
    state.tdxConfig.clientId = cid;
    state.tdxConfig.clientSecret = csec;

    // 若使用者未填寫金鑰，自動嘗試雲端環境變數端點
    if (!cid || !csec) {
      const cloudRes = await syncFromCloudLive(false);
      if (cloudRes.ok) return cloudRes;

      state.tdxConfig.enabled = false;
      state.tdxConfig.cloudMode = false;
      state.tdxConfig.lastSyncStatus = cloudRes.configured
        ? `雲端 TDX 連線失敗（${cloudRes.message}）`
        : '未填寫金鑰且雲端尚未設定環境變數，目前使用本地即時時刻表模式';
      notify();
      return { ok: false, message: state.tdxConfig.lastSyncStatus };
    }

    try {
      const targetRoutes = ['505', '506', '509', '516', '8201', '8227', '8239', '9189'];
      const odataOrFilter = encodeURIComponent(
        targetRoutes.map((r) => `RouteName/Zh_tw eq '${r}'`).join(' or ')
      );

      const res = await fetch(getApiUrl('/api/tdx/proxy'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: cid,
          clientSecret: csec,
          endpoints: [
            {
              key: 'cityEta',
              url: `https://tdx.transportdata.tw/api/basic/v2/Bus/EstimatedTimeOfArrival/City/PingtungCounty?$filter=${odataOrFilter}&$format=JSON`
            },
            {
              key: 'interEta',
              url: `https://tdx.transportdata.tw/api/basic/v2/Bus/EstimatedTimeOfArrival/InterCity?$filter=${odataOrFilter}&$format=JSON`
            },
            {
              key: 'cityBus',
              url: `https://tdx.transportdata.tw/api/basic/v2/Bus/RealTimeByFrequency/City/PingtungCounty?$filter=${odataOrFilter}&$format=JSON`
            },
            {
              key: 'interBus',
              url: `https://tdx.transportdata.tw/api/basic/v2/Bus/RealTimeByFrequency/InterCity?$filter=${odataOrFilter}&$format=JSON`
            }
          ]
        })
      });

      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }

      return applyTdxPayload(json, false);
    } catch (err) {
      state.tdxConfig.enabled = false;
      state.tdxConfig.allRoutesSynced = false;
      state.tdxConfig.cloudMode = false;
      state.tdxConfig.lastError = err.message || '連線失敗';
      state.tdxConfig.lastSyncStatus = `即時動態連線失敗（${err.message}），請稍後重試`;
      syncActiveBusPool();
      notify();
      return { ok: false, message: state.tdxConfig.lastSyncStatus };
    }
  }

  function setDataMode() {
    state.dataMode = 'tdx';
    syncActiveBusPool();
    notify();
    return true;
  }

  function setPaused(paused) {
    state.paused = paused;
    notify();
  }

  function setSpeedMultiplier(mult) {
    state.speedMultiplier = mult;
    notify();
  }

  function subscribe(fn) {
    state.listeners.add(fn);
    return () => state.listeners.delete(fn);
  }

  function notify() {
    state.listeners.forEach((fn) => fn());
  }

  init();

  // 優先讀取靜態索引檔 js/data/routes-index.json，不在前端開啟時打 TDX 抓路線與站牌
  async function loadStaticRoutesIndex() {
    if (window.location.protocol === 'file:') return { ok: false, count: routes.length };
    try {
      const res = await fetch('./js/data/routes-index.json', { cache: 'default' });
      if (!res.ok) return { ok: false, count: routes.length };
      const json = await res.json();
      const indexRoutes = toArray(json.routes);
      if (indexRoutes.length === 0) return { ok: false, count: routes.length };

      indexRoutes.forEach((item) => {
        const num = String(item.RouteName || '').trim();
        if (!num) return;
        const dep = item.dep || '起點';
        const dst = item.dst || '終點';
        const tdxType = item.tdxType === 'InterCity' ? 'InterCity' : 'City';
        let route = routes.find((r) => r.number === num);

        if (!route) {
          const typeMeta =
            item.routeType === 'campus'
              ? { category: 'campus', label: '大專通勤', color: '#0369a1' }
              : item.routeType === 'tourist'
              ? { category: 'tourist', label: '觀光好行', color: '#d97706' }
              : item.routeType === 'commuter_market'
              ? { category: 'county', label: '市集通勤', color: '#0f766e' }
              : tdxType === 'InterCity'
              ? { category: 'county', label: '公路客運', color: '#f77f00' }
              : { category: 'city', label: '市區公車', color: '#0077b6' };

          route = {
            id: num,
            number: num,
            parentRoute: item.parentRoute || num,
            routeId: item.RouteID || num,
            tdxType,
            routeType: item.routeType || 'general',
            name: `${dep} ⇄ ${dst}`,
            category: typeMeta.category,
            categoryLabel: typeMeta.label,
            operator: item.operator || (tdxType === 'InterCity' ? '公路客運' : '屏東客運'),
            color: typeMeta.color,
            fareType: tdxType === 'InterCity' ? 'mileage' : 'segment',
            baseFare: tdxType === 'InterCity' ? 23 : 12,
            minPerStop: tdxType === 'InterCity' ? 2.2 : 1.7,
            headwayMinutes: 60,
            serviceHours: '依當日官方班表',
            description: `資料來源：靜態路線索引（${item.routeType || 'general'}）。即時車位與到站秒數透過 /api/tdx/live 更新。`,
            directions: {
              outbound: { label: `去程 往 ${dst}`, destination: dst, stops: [], timetable: [] },
              inbound: { label: `返程 往 ${dep}`, destination: dep, stops: [], timetable: [] }
            },
            initialBuses: []
          };
          routes.push(route);
        } else {
          route.routeId = item.RouteID || route.routeId || num;
          route.routeType = item.routeType || route.routeType || 'general';
          if (dep && dst && dep !== '起點' && dst !== '終點') {
            route.name = `${dep} ⇄ ${dst}`;
            route.directions.outbound.destination = dst;
            route.directions.outbound.label = `去程 往 ${dst}`;
            route.directions.inbound.destination = dep;
            route.directions.inbound.label = `返程 往 ${dep}`;
          }
          if (item.operator) route.operator = item.operator;
        }

        // 若該路線尚未內建站點且靜態索引檔有站名，直接掛載站牌清單（不打 TDX）
        ['outbound', 'inbound'].forEach((dirKey) => {
          const names = toArray(item[dirKey]);
          if (route.directions[dirKey].stops.length === 0 && names.length > 0) {
            route.directions[dirKey].stops = names.map((sName, idx) => {
              const sid = `IDX_${num}_${dirKey}_${idx}`;
              if (!stops[sid]) {
                stops[sid] = { id: sid, name: sName, area: '屏東縣', lat: 22.6693, lng: 120.4862, isPlaceholderCoord: true };
              }
              return sid;
            });
          }
        });
      });

      notify();
      return { ok: true, count: routes.length };
    } catch {
      return { ok: false, count: routes.length };
    }
  }

  return {
    state,
    tick,
    getRouteById,
    getStopOffsetMinutes,
    getCrowdingInfo,
    getEffectiveBusCrowd,
    resolveEffectiveCrowd,
    findLatestReportForBus,
    getBusTripKey,
    getCrowdSourceShort,
    setSharedCrowdReports,
    loadSharedCrowdReportsForRoute,
    formatRelativeAge,
    estimateCrowdByContext,
    canShowCrowdingForEta,
    getSourceBadge,
    CROWD_REPORT_TTL_MS,
    CROWD_MAJORITY_WINDOW_MS,
    getStopEta,
    getDisplayBuses,
    submitCrowdReport,
    updateBusFromEsp32,
    findNearbyStops,
    haversineMeters,
    loadStaticRoutesIndex,
    fetchSingleRouteLive,
    selectActiveDetailRoute,
    testAndSyncTdx: syncTdxLive,
    tryAutoConnectCloudTdx: () => syncFromCloudLive(true),
    setDataMode,
    setPaused,
    setSpeedMultiplier,
    subscribe
  };
})();
