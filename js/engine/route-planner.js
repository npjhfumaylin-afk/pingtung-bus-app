/**
 * 起訖點路線規劃、一次轉乘演算法（BFS）與票價計算引擎
 * 對應對話中「功能 1：選取出發地與到達地點（路線、票價、時間）」
 */

window.RoutePlanner = (() => {
  const { stops, routes } = window.PINGTUNG_DATA;

  // 屏東縣 33 鄉鎮市行政區中心座標（供站牌缺少鄉鎮欄位時自動推斷）
  const PT_TOWNSHIPS = [
    { name: '屏東市', lat: 22.6693, lng: 120.4862, kw: ['屏東轉運', '屏東車站', '屏東公園', '屏大', '屏東總圖', '勝利星村', '榮民', '民生路', '自由路', '復興路', '建國路', '廣東路', '崇蘭', '海豐', '歸來', '公館', '瑞光', '千禧'] },
    { name: '潮州鎮', lat: 22.5504, lng: 120.5426, kw: ['潮州', '光春', '泗林', '八大森林', '潮中'] },
    { name: '東港鎮', lat: 22.4648, lng: 120.4534, kw: ['東港', '大鵬灣', '東琉', '華僑市場', '輔英'] },
    { name: '恆春鎮', lat: 22.0040, lng: 120.7438, kw: ['恆春', '墾丁', '小灣', '南灣', '鵝鑾鼻', '船帆石', '貓鼻頭', '後壁湖', '龍磐', '大灣', '社頂'] },
    { name: '內埔鄉', lat: 22.6119, lng: 120.5670, kw: ['內埔', '東寧', '屏科大', '科大', '老埤', '龍泉', '美和', '豐田', '黎明', '水門國小', '隘寮', '建興', '和興', '竹圍', '中林', '繁昌', '榮民之家'] },
    { name: '萬丹鄉', lat: 22.5892, lng: 120.4910, kw: ['萬丹', '社皮', '興化', '新庄', '香社', '廣安', '萬惠', '竹林'] },
    { name: '長治鄉', lat: 22.6778, lng: 120.5269, kw: ['長治', '繁華', '德協', '香揚', '崙上', '潭頭', '進興'] },
    { name: '麟洛鄉', lat: 22.6512, lng: 120.5270, kw: ['麟洛', '麟趾', '運動公園', '成功路'] },
    { name: '九如鄉', lat: 22.7318, lng: 120.4903, kw: ['九如', '東寧', '後庄', '玉泉', '耆老', '三塊'] },
    { name: '里港鄉', lat: 22.7793, lng: 120.4945, kw: ['里港', '土庫', '過江', '三廍', '載興', '中和'] },
    { name: '鹽埔鄉', lat: 22.7544, lng: 120.5712, kw: ['鹽埔', '新圍', '大仁', '彭厝', '仕絨', '振興', '高朗'] },
    { name: '高樹鄉', lat: 22.8266, lng: 120.6001, kw: ['高樹', '大津', '泰山', '新豐', '廣福', '建興', '菜寮'] },
    { name: '萬巒鄉', lat: 22.5719, lng: 120.5681, kw: ['萬巒', '佳佐', '萬金', '五溝', '赤山', '成德', '硫黃'] },
    { name: '竹田鄉', lat: 22.5858, lng: 120.5290, kw: ['竹田', '西勢', '二崙', '美崙', '頭崙', '六巷', '履豐'] },
    { name: '新埤鄉', lat: 22.4694, lng: 120.5488, kw: ['新埤', '箕湖', '建功', '打鐵', '南豐'] },
    { name: '枋寮鄉', lat: 22.3652, lng: 120.5944, kw: ['枋寮', '水底寮', '新開', '大庄', '東海', '玉泉'] },
    { name: '新園鄉', lat: 22.5210, lng: 120.4590, kw: ['新園', '烏龍', '鹽埔漁港', '仙公廟', '五房', '興龍'] },
    { name: '崁頂鄉', lat: 22.5142, lng: 120.5145, kw: ['崁頂', '南望安', '越溪', '港東', '北勢'] },
    { name: '林邊鄉', lat: 22.4337, lng: 120.5150, kw: ['林邊', '崎峰', '水利', '竹林'] },
    { name: '南州鄉', lat: 22.4902, lng: 120.5094, kw: ['南州', '溪北', '溪南', '七塊'] },
    { name: '佳冬鄉', lat: 22.4167, lng: 120.5522, kw: ['佳冬', '羌園', '昌隆', '豐隆', '石光', '燄溫'] },
    { name: '琉球鄉', lat: 22.3396, lng: 120.3694, kw: ['小琉球', '白沙', '大福', '杉福'] },
    { name: '車城鄉', lat: 22.0715, lng: 120.7136, kw: ['車城', '四重溪', '海生館', '保力', '射寮', '海口'] },
    { name: '滿州鄉', lat: 22.0205, lng: 120.8384, kw: ['滿州', '佳樂水', '港口', '長樂', '九棚', '旭海'] },
    { name: '枋山鄉', lat: 22.2602, lng: 120.6540, kw: ['枋山', '楓港', '加祿', '成功'] },
    { name: '三地門鄉', lat: 22.7138, lng: 120.6546, kw: ['三地門', '水門', '山川琉璃', '賽嘉', '口社', '青葉', '大社'] },
    { name: '霧台鄉', lat: 22.7486, lng: 120.7316, kw: ['霧台', '霧臺', '神山', '好茶', '谷川', '阿禮'] },
    { name: '瑪家鄉', lat: 22.7076, lng: 120.6579, kw: ['瑪家', '北葉', '涼山', '排灣', '禮納里', '原住民族'] },
    { name: '泰武鄉', lat: 22.5896, lng: 120.6319, kw: ['泰武', '吾拉魯滋', '萬安', '佳平', '平和', '武潭'] },
    { name: '來義鄉', lat: 22.5256, lng: 120.6345, kw: ['來義', '古樓', '南和', '丹林', '義林', '望嘉', '文樂'] },
    { name: '春日鄉', lat: 22.3712, lng: 120.6295, kw: ['春日', '歸崇', '士文', '古華', '七佳', '力里'] },
    { name: '獅子鄉', lat: 22.2016, lng: 120.7042, kw: ['獅子', '草埔', '丹路', '內文', '竹坑', '伊屯'] },
    { name: '牡丹鄉', lat: 22.1257, lng: 120.7798, kw: ['牡丹', '石門', '旭海', '東源', '高士', '四林'] }
  ];

  // 官方真實票價快取：key = `${routeNumber}|${fromNorm}|${toNorm}`
  const officialFareCache = new Map();
  const fareInFlight = new Set();

  function inferTownship(stop) {
    if (!stop) return '屏東縣';
    const rawArea = String(stop.area || '').trim();
    if (rawArea && rawArea !== '屏東縣') return rawArea;

    const name = String(stop.name || '');
    // 注意：「東寧市場」在內埔，「東寧村」在九如／內埔；先比對較明確的關鍵字
    if (name.includes('東寧市場')) return '內埔鄉';

    for (const tw of PT_TOWNSHIPS) {
      if (tw.kw.some((k) => name.includes(k))) return tw.name;
    }

    const lat = Number(stop.lat);
    const lng = Number(stop.lng);
    const isDefaultCoord = Math.abs(lat - 22.6693) < 0.0002 && Math.abs(lng - 120.4862) < 0.0002;
    if (Number.isFinite(lat) && Number.isFinite(lng) && !isDefaultCoord && window.BusSimulator?.haversineMeters) {
      let best = null;
      let bestDist = Infinity;
      for (const tw of PT_TOWNSHIPS) {
        const d = window.BusSimulator.haversineMeters(lat, lng, tw.lat, tw.lng);
        if (d < bestDist) {
          bestDist = d;
          best = tw.name;
        }
      }
      if (best) return best;
    }

    return '屏東縣';
  }

  function getFareCacheKey(routeNumber, fromName, toName) {
    return `${String(routeNumber || '').trim()}|${normalizeStopName(fromName)}|${normalizeStopName(toName)}`;
  }

  function getApiUrl(path) {
    if (window.location.protocol === 'file:') return path;
    return `${window.location.origin}${path}`;
  }

  // 非同步抓取官方真實票價（TDX RouteFare 優先，ebus.pthg.gov.tw 備援），成功後回呼更新 UI
  async function fetchOfficialFare(route, dir, fromStop, toStop) {
    if (!route || !fromStop || !toStop || window.location.protocol === 'file:') return null;
    const key = getFareCacheKey(route.number, fromStop.name, toStop.name);
    if (officialFareCache.has(key)) return officialFareCache.get(key);
    if (fareInFlight.has(key)) return null;
    fareInFlight.add(key);

    try {
      const tdxType = route.tdxType === 'InterCity' ? 'InterCity' : 'City';
      const url = getApiUrl(
        `/api/tdx/fare?route=${encodeURIComponent(route.number)}&type=${encodeURIComponent(tdxType)}&dir=${encodeURIComponent(dir || '')}&from=${encodeURIComponent(fromStop.name)}&to=${encodeURIComponent(toStop.name)}`
      );
      const res = await fetch(url, { method: 'GET' });
      if (!res.ok) return null;
      const json = await res.json();
      if (json.ok && json.found && Number.isFinite(Number(json.full)) && Number(json.full) > 0) {
        const result = {
          full: Number(json.full),
          half: Number.isFinite(Number(json.half)) ? Number(json.half) : Math.round(Number(json.full) / 2),
          source: json.source || 'tdx',
          note: json.note || '官方票價'
        };
        officialFareCache.set(key, result);
        return result;
      }
      // 沒找到官方票價也記錄 null，避免重複請求
      officialFareCache.set(key, null);
      return null;
    } catch {
      return null;
    } finally {
      fareInFlight.delete(key);
    }
  }

  // 座標快取：正規化站名 -> 真實座標（僅在 stops 數量變動時重建，避免重複掃描）
  let normCoordCache = null;
  let normCoordCacheCount = -1;

  function isPlaceholderStop(s) {
    if (!s) return true;
    if (s.isPlaceholderCoord === true) return true;
    const lat = Number(s.lat);
    const lng = Number(s.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return true;
    if (
      String(s.id || '').startsWith('IDX_') &&
      Math.abs(lat - 22.6693) < 0.0002 &&
      Math.abs(lng - 120.4862) < 0.0002
    ) {
      return true;
    }
    return false;
  }

  function getNormCoordMap() {
    const rawCount = Object.keys(stops).length;
    if (normCoordCache && normCoordCacheCount === rawCount) return normCoordCache;

    const map = new Map();
    Object.values(stops).forEach((cand) => {
      if (!cand || isPlaceholderStop(cand)) return;
      const key = normalizeStopName(cand.name);
      if (key && !map.has(key)) {
        map.set(key, { lat: Number(cand.lat), lng: Number(cand.lng) });
      }
    });
    // 僅在無站牌座標時，以屏東鄉鎮市「完全同名」作為最低優先備援（例：萬巒）
    PT_TOWNSHIPS.forEach((tw) => {
      const shortName = tw.name.replace(/[鄉鎮市]$/, '');
      if (shortName && !map.has(shortName)) {
        map.set(shortName, { lat: tw.lat, lng: tw.lng });
      }
    });

    normCoordCache = map;
    normCoordCacheCount = rawCount;
    return map;
  }

  function resolveStopCoord(stopObj) {
    if (stopObj && !isPlaceholderStop(stopObj)) {
      return { lat: Number(stopObj.lat), lng: Number(stopObj.lng) };
    }
    const norm = normalizeStopName(stopObj?.name);
    if (!norm) return null;
    return getNormCoordMap().get(norm) || null;
  }

  /**
   * 逐站累加真實相鄰站距並乘上道路繞行係數（依座標點密度調整，避免對已含轉折站點的路線重複放大）
   * - 座標點 >= 5：已有足夠中間轉折站，乘上 1.05
   * - 座標點 3～4：乘上 1.12
   * - 座標點 <= 2（僅起訖直線備援）：乘上 1.20
   */
  function calculateSegmentDistance(route, dir, fromIdx, toIdx, fromStop = null, toStop = null) {
    const hops = Math.max(1, Math.abs((toIdx || 0) - (fromIdx || 0)));
    const stopIds = route?.directions?.[dir]?.stops || [];
    const haversine = window.BusSimulator?.haversineMeters;

    if (!haversine) {
      return { roadKm: Math.max(1, hops * 0.6), matchedPoints: 0, isFallback: true };
    }

    let prevCoord = null;
    let rawSumKm = 0;
    let matchedPoints = 0;

    if (stopIds.length > 0 && Number.isInteger(fromIdx) && Number.isInteger(toIdx) && toIdx > fromIdx) {
      const end = Math.min(toIdx, stopIds.length - 1);
      for (let i = Math.max(0, fromIdx); i <= end; i++) {
        const sObj = stops[stopIds[i]] || (i === fromIdx ? fromStop : i === toIdx ? toStop : null);
        const c = resolveStopCoord(sObj);
        if (!c) continue;
        matchedPoints++;
        if (prevCoord) {
          rawSumKm += haversine(prevCoord.lat, prevCoord.lng, c.lat, c.lng) / 1000;
        }
        prevCoord = c;
      }
    }

    // 若中間站座標不足以構成有效距離，退回起訖兩點直線估算
    if (matchedPoints < 2 || rawSumKm <= 0.05) {
      const cf = resolveStopCoord(fromStop);
      const ct = resolveStopCoord(toStop);
      if (cf && ct) {
        const straightKm = haversine(cf.lat, cf.lng, ct.lat, ct.lng) / 1000;
        if (straightKm > 0.05) {
          return { roadKm: Math.max(1, straightKm * 1.2), matchedPoints: 2, isFallback: true };
        }
      }
      return { roadKm: Math.max(1, hops * 0.6), matchedPoints: 0, isFallback: true };
    }

    const detourFactor = matchedPoints >= 5 ? 1.05 : matchedPoints >= 3 ? 1.12 : 1.2;
    return {
      roadKm: Math.max(1, rawSumKm * detourFactor),
      matchedPoints,
      isFallback: false
    };
  }

  // 計算特定路線上兩站之間的票價：優先官方真實票價；查無時改以逐站累加里程估算（不永遠卡在「查詢中」）
  function calculateFare(route, fromIdx, toIdx, fromStop = null, toStop = null, dir = 'outbound') {
    const fStop = fromStop || null;
    const tStop = toStop || null;
    const cacheKey = fStop && tStop ? getFareCacheKey(route.number, fStop.name, tStop.name) : null;
    const hasResolved = cacheKey ? officialFareCache.has(cacheKey) : false;
    const cached = cacheKey ? officialFareCache.get(cacheKey) : null;
    const isPending = cacheKey ? fareInFlight.has(cacheKey) : false;

    if (cached && cached.full > 0) {
      return {
        full: cached.full,
        half: cached.half,
        isEstimate: false,
        source: cached.source,
        note: cached.note
      };
    }

    if (route.fareType === 'segment') {
      const full = route.baseFare || 12;
      return {
        full,
        half: Math.round(full / 2),
        isEstimate: false,
        note: '屏東市區公車一段票（支援 TPass 月票）'
      };
    }

    const statusSuffix = isPending && !hasResolved ? '，讀取官方票價中' : '，未取得官方起訖票價';
    const base = 23;
    const distInfo = calculateSegmentDistance(route, dir, fromIdx, toIdx, fStop, tStop);
    const roadKm = distInfo.roadKm;
    const extraKm = Math.max(0, roadKm - 8);
    const full = Math.max(base, Math.round(base + extraKm * 3.1));

    return {
      full,
      half: Math.round(full / 2),
      isEstimate: true,
      pending: isPending && !hasResolved,
      roadKm,
      note: `依里程估計（約 ${roadKm.toFixed(1)} km${statusSuffix}）`
    };
  }

  // 統一車程估算公式：實際里程 ÷ 合理平均車速 ＋ 每站停靠緩衝（不再受個別硬編碼 minPerStop 影響）
  function estimateRideMinutes(route, dir, fromIdx, toIdx, fromStop = null, toStop = null) {
    const hops = Math.max(1, Math.abs((toIdx || 0) - (fromIdx || 0)));
    const distInfo = calculateSegmentDistance(route, dir, fromIdx, toIdx, fromStop, toStop);
    const roadKm = distInfo.roadKm;

    const num = String(route?.number || '').trim();
    const rName = String(route?.name || '');
    const isExpress =
      ['9189', '9188', '9127', '9127A', '9127D', '508', '518'].includes(num) ||
      /(快線|台灣好行)/.test(rName);
    const isCity = route?.fareType === 'segment' || route?.tdxType === 'City';

    const avgSpeedKmh = isExpress ? 36 : isCity ? 21 : 32;
    const stopBufferMin = isExpress ? 0.25 : isCity ? 0.35 : 0.25;

    return Math.max(2, Math.round((roadKm / avgSpeedKmh) * 60 + hops * stopBufferMin));
  }

  // 正規化站名：去除前後空白、括號備註與「預約站」等細微差異，以便跨 routes-index.json 與示範資料配對
  function normalizeStopName(name) {
    const raw = String(name || '').trim();
    if (!raw) return '';
    const cleaned = raw
      .replace(/[（(][^）)]*[）)]/g, '')
      .replace(/預約站/g, '')
      .replace(/\s+/g, '')
      .trim();
    return cleaned || raw;
  }

  // 規劃起訖點：先找所有直達車（含 routes-index.json 全縣路線），再以索引快速搜尋一次轉乘方案
  function planTrip(originStopId, destStopId) {
    if (!originStopId || !destStopId || originStopId === destStopId) {
      return { direct: [], transfers: [] };
    }

    const originStop = stops[originStopId];
    const destStop = stops[destStopId];
    const originNorm = normalizeStopName(originStop?.name || originStopId);
    const destNorm = normalizeStopName(destStop?.name || destStopId);
    if (!originNorm || !destNorm || originNorm === destNorm) {
      return { direct: [], transfers: [] };
    }

    const direct = [];
    const transfers = [];
    const seenDirectKeys = new Set();

    // 預先計算各路線方向的正規化站名表，避免重複計算
    const routeDirCache = [];
    routes.forEach((route) => {
      ['outbound', 'inbound'].forEach((dir) => {
        const stopList = route.directions?.[dir]?.stops || [];
        if (stopList.length < 2) return;
        const normList = stopList.map((sid) => normalizeStopName(stops[sid]?.name || sid));
        routeDirCache.push({ route, dir, stopList, normList });
      });
    });

    // 1. 搜尋所有直達路線（終點站序 > 起點站序，全部列出不截斷）
    routeDirCache.forEach(({ route, dir, stopList, normList }) => {
      let iFrom = stopList.indexOf(originStopId);
      if (iFrom === -1) iFrom = normList.indexOf(originNorm);
      if (iFrom === -1) return;

      let iTo = -1;
      for (let i = iFrom + 1; i < stopList.length; i++) {
        if (stopList[i] === destStopId || normList[i] === destNorm) {
          iTo = i;
          break;
        }
      }
      if (iTo === -1) return;

      const directKey = `${route.id}_${dir}`;
      if (seenDirectKeys.has(directKey)) return;
      seenDirectKeys.add(directKey);

      const fromStopObj = stops[stopList[iFrom]] || originStop || { id: originStopId, name: originNorm };
      const toStopObj = stops[stopList[iTo]] || destStop || { id: destStopId, name: destNorm };
      const rideMins = estimateRideMinutes(route, dir, iFrom, iTo, fromStopObj, toStopObj);
      const fare = calculateFare(route, iFrom, iTo, fromStopObj, toStopObj, dir);

      // 靜態優先：規劃階段不讀取即時 ETA、不呼叫 API，也不提前顯示擁擠度
      direct.push({
        id: `D_${route.id}_${dir}_${iFrom}_${iTo}`,
        type: 'direct',
        route,
        dir,
        fromStop: fromStopObj,
        toStop: toStopObj,
        fromIdx: iFrom,
        toIdx: iTo,
        stopCount: iTo - iFrom,
        rideMins,
        totalMins: rideMins,
        fare
      });
    });

    direct.sort((a, b) => {
      if (a.rideMins !== b.rideMins) return a.rideMins - b.rideMins;
      if (a.stopCount !== b.stopCount) return a.stopCount - b.stopCount;
      return String(a.route.number).localeCompare(String(b.route.number), 'zh-Hant', { numeric: true });
    });

    // 2. 以反向索引快速搜尋全縣一次轉乘方案
    const directRouteIds = new Set(direct.map((d) => d.route.id));
    const reachableFromOrigin = new Map(); // transferNorm -> Array<leg1Info>

    routeDirCache.forEach(({ route, dir, stopList, normList }) => {
      let iFrom = stopList.indexOf(originStopId);
      if (iFrom === -1) iFrom = normList.indexOf(originNorm);
      if (iFrom === -1) return;

      for (let t1 = iFrom + 1; t1 < stopList.length; t1++) {
        const tNorm = normList[t1];
        if (!tNorm || tNorm === originNorm || tNorm === destNorm) continue;
        let bucket = reachableFromOrigin.get(tNorm);
        if (!bucket) {
          bucket = [];
          reachableFromOrigin.set(tNorm, bucket);
        }
        // 每條轉乘站最多保留 3 條第一段路線，避免組合爆炸
        if (bucket.length < 3 && !bucket.some((x) => x.route.id === route.id)) {
          bucket.push({ route, dir, stopList, iFrom, t1, tNorm });
        }
      }
    });

    const seenTransferKeys = new Set();
    routeDirCache.forEach(({ route: r2, dir: d2, stopList: list2, normList: norm2 }) => {
      let iTo = -1;
      for (let i = list2.length - 1; i > 0; i--) {
        if (list2[i] === destStopId || norm2[i] === destNorm) {
          iTo = i;
          break;
        }
      }
      if (iTo === -1) return;

      for (let t2 = 0; t2 < iTo; t2++) {
        const tNorm = norm2[t2];
        const leg1List = reachableFromOrigin.get(tNorm);
        if (!leg1List) continue;

        for (let k = 0; k < leg1List.length; k++) {
          const l1 = leg1List[k];
          if (l1.route.id === r2.id) continue;
          if (directRouteIds.has(l1.route.id) && directRouteIds.has(r2.id)) continue;

          const key = `${l1.route.id}_${tNorm}_${r2.id}`;
          if (seenTransferKeys.has(key)) continue;
          seenTransferKeys.add(key);

          const fromStop1 = stops[l1.stopList[l1.iFrom]] || originStop || { id: originStopId, name: originNorm };
          const transferStop = stops[list2[t2]] || stops[l1.stopList[l1.t1]] || { id: tNorm, name: tNorm };
          const toStop2 = stops[list2[iTo]] || destStop || { id: destStopId, name: destNorm };
          const ride1 = estimateRideMinutes(l1.route, l1.dir, l1.iFrom, l1.t1, fromStop1, transferStop);
          const transferWait = 6;
          const ride2 = estimateRideMinutes(r2, d2, t2, iTo, transferStop, toStop2);
          const fare1 = calculateFare(l1.route, l1.iFrom, l1.t1, fromStop1, transferStop, l1.dir);
          const fare2 = calculateFare(r2, t2, iTo, transferStop, toStop2, d2);

          transfers.push({
            id: `T_${l1.route.id}_${l1.dir}_${l1.iFrom}_${tNorm}_${r2.id}_${d2}_${t2}`,
            type: 'transfer',
            leg1: {
              route: l1.route,
              dir: l1.dir,
              fromStop: fromStop1,
              toStop: transferStop,
              fromIdx: l1.iFrom,
              toIdx: l1.t1,
              stopCount: l1.t1 - l1.iFrom,
              rideMins: ride1,
              fare: fare1
            },
            leg2: {
              route: r2,
              dir: d2,
              fromStop: transferStop,
              toStop: toStop2,
              fromIdx: t2,
              toIdx: iTo,
              stopCount: iTo - t2,
              rideMins: ride2,
              fare: fare2
            },
            transferStop,
            transferWait,
            totalMins: ride1 + transferWait + ride2,
            totalFareFull: fare1.full + fare2.full,
            totalFareHalf: fare1.half + fare2.half
          });
        }
      }
    });

    transfers.sort((a, b) => a.totalMins - b.totalMins);

    return {
      direct,
      transfers: transfers.slice(0, 6)
    };
  }

  return {
    planTrip,
    calculateFare,
    calculateSegmentDistance,
    estimateRideMinutes,
    normalizeStopName,
    inferTownship,
    fetchOfficialFare
  };
})();
