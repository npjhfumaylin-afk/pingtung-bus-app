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

  // 計算特定路線上兩站之間的票價：優先官方真實票價；查無時改以 Haversine 里程估算（不永遠卡在「查詢中」）
  function calculateFare(route, fromIdx, toIdx, fromStop = null, toStop = null) {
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

    const isDefaultCoord = (s) =>
      !s ||
      (Math.abs(Number(s.lat) - 22.6693) < 0.0002 && Math.abs(Number(s.lng) - 120.4862) < 0.0002);

    // 若該路線的站牌尚無真實座標，改向全站庫依正規化站名尋找相同站點的真實座標（讓 1780 與 8239 共用相同距離估算）
    const resolveCoordStop = (s) => {
      if (s && !isDefaultCoord(s) && Number.isFinite(Number(s.lat)) && Number.isFinite(Number(s.lng))) {
        return s;
      }
      const targetNorm = normalizeStopName(s?.name);
      if (!targetNorm) return s;
      const all = Object.values(stops);
      for (let i = 0; i < all.length; i++) {
        const cand = all[i];
        if (!cand || isDefaultCoord(cand)) continue;
        if (normalizeStopName(cand.name) === targetNorm) return cand;
      }
      return s;
    };

    const cf = resolveCoordStop(fStop);
    const ct = resolveCoordStop(tStop);

    // 公路客運無官方票價回傳時，改用 Haversine 里程估算（絕不用站數 × 單價亂算，也不直接退回 NT$ 23 基本起跳價）
    const hasCoords =
      cf &&
      ct &&
      !isDefaultCoord(cf) &&
      !isDefaultCoord(ct) &&
      Number.isFinite(Number(cf.lat)) &&
      Number.isFinite(Number(cf.lng)) &&
      Number.isFinite(Number(ct.lat)) &&
      Number.isFinite(Number(ct.lng)) &&
      (Math.abs(Number(cf.lat) - Number(ct.lat)) > 0.0005 ||
        Math.abs(Number(cf.lng) - Number(ct.lng)) > 0.0005);

    const statusSuffix = isPending && !hasResolved ? '，讀取官方票價中' : '，未取得官方起訖票價';
    const base = 23;

    if (hasCoords && window.BusSimulator?.haversineMeters) {
      const straightKm = window.BusSimulator.haversineMeters(cf.lat, cf.lng, ct.lat, ct.lng) / 1000;
      const roadKm = Math.max(1, straightKm * 1.25);
      const extraKm = Math.max(0, roadKm - 8);
      const full = Math.max(base, Math.round(base + extraKm * 3.1));
      return {
        full,
        half: Math.round(full / 2),
        isEstimate: true,
        pending: isPending && !hasResolved,
        note: `依里程估計（約 ${roadKm.toFixed(1)} km${statusSuffix}）`
      };
    }

    // 連同站名座標都查不到時，依站間距離統一套用相同里程公式（而非直接顯示 NT$ 23 起跳價）
    const hopCount = Math.max(1, Math.abs((toIdx || 0) - (fromIdx || 0)));
    const approxKm = Math.max(1, hopCount * 0.6);
    const extraKm = Math.max(0, approxKm - 8);
    const estFull = Math.max(base, Math.round(base + extraKm * 3.1));
    return {
      full: estFull,
      half: Math.round(estFull / 2),
      isEstimate: true,
      pending: isPending && !hasResolved,
      note: `依里程估計（約 ${approxKm.toFixed(1)} km${statusSuffix}）`
    };
  }

  // 計算路線中某一段的乘車分鐘數
  function estimateRideMinutes(route, dir, fromIdx, toIdx) {
    if (window.BusSimulator.getStopOffsetMinutes) {
      const t0 = window.BusSimulator.getStopOffsetMinutes(route, dir, fromIdx);
      const t1 = window.BusSimulator.getStopOffsetMinutes(route, dir, toIdx);
      if (t1 > t0) return Math.max(2, Math.round(t1 - t0));
    }
    const minPerStop = route.minPerStop || (route.fareType === 'mileage' ? 2.5 : 1.7);
    return Math.max(2, Math.round((toIdx - fromIdx) * minPerStop));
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
      const eta = window.BusSimulator.getStopEta(route.id, dir, iFrom);
      const serviceEnded = !eta || eta.minutes >= 900;
      const waitMins = serviceEnded ? 0 : eta.minutes;
      const rideMins = estimateRideMinutes(route, dir, iFrom, iTo);
      const fare = calculateFare(route, iFrom, iTo, fromStopObj, toStopObj);
      const crowding = eta?.bus
        ? window.BusSimulator.getCrowdingInfo(eta.bus.occupancy)
        : window.BusSimulator.estimateCrowdByContext
        ? window.BusSimulator.estimateCrowdByContext(route.number, route.name)
        : window.BusSimulator.getCrowdingInfo(15);

      direct.push({
        type: 'direct',
        route,
        dir,
        fromStop: fromStopObj,
        toStop: toStopObj,
        fromIdx: iFrom,
        toIdx: iTo,
        stopCount: iTo - iFrom,
        waitMins,
        rideMins,
        serviceEnded,
        etaText: eta?.statusText || '',
        totalMins: waitMins + rideMins,
        fare,
        eta,
        crowding
      });
    });

    direct.sort((a, b) => {
      if (a.serviceEnded !== b.serviceEnded) return a.serviceEnded ? 1 : -1;
      if (a.totalMins !== b.totalMins) return a.totalMins - b.totalMins;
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

      const eta1 = window.BusSimulator.getStopEta(route.id, dir, iFrom);
      const serviceEnded = !eta1 || eta1.minutes >= 900;
      const wait1 = serviceEnded ? 0 : eta1.minutes;

      for (let t1 = iFrom + 1; t1 < stopList.length; t1++) {
        const tNorm = normList[t1];
        if (!tNorm || tNorm === originNorm || tNorm === destNorm) continue;
        let bucket = reachableFromOrigin.get(tNorm);
        if (!bucket) {
          bucket = [];
          reachableFromOrigin.set(tNorm, bucket);
        }
        // 每條轉乘站最多保留 3 條最快第一段路線，避免組合爆炸
        if (bucket.length < 3 && !bucket.some((x) => x.route.id === route.id)) {
          bucket.push({ route, dir, stopList, iFrom, t1, tNorm, eta1, serviceEnded, wait1 });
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

          const ride1 = estimateRideMinutes(l1.route, l1.dir, l1.iFrom, l1.t1);
          const transferWait = 6;
          const ride2 = estimateRideMinutes(r2, d2, t2, iTo);
          const fromStop1 = stops[l1.stopList[l1.iFrom]] || originStop || { id: originStopId, name: originNorm };
          const transferStop = stops[list2[t2]] || stops[l1.stopList[l1.t1]] || { id: tNorm, name: tNorm };
          const toStop2 = stops[list2[iTo]] || destStop || { id: destStopId, name: destNorm };
          const fare1 = calculateFare(l1.route, l1.iFrom, l1.t1, fromStop1, transferStop);
          const fare2 = calculateFare(r2, t2, iTo, transferStop, toStop2);

          transfers.push({
            type: 'transfer',
            leg1: {
              route: l1.route,
              dir: l1.dir,
              fromStop: fromStop1,
              toStop: transferStop,
              stopCount: l1.t1 - l1.iFrom,
              rideMins: ride1,
              fare: fare1,
              eta: l1.eta1,
              crowding: l1.eta1?.bus
                ? window.BusSimulator.getCrowdingInfo(l1.eta1.bus.occupancy)
                : window.BusSimulator.estimateCrowdByContext
                ? window.BusSimulator.estimateCrowdByContext(l1.route.number, l1.route.name)
                : window.BusSimulator.getCrowdingInfo(14)
            },
            leg2: {
              route: r2,
              dir: d2,
              fromStop: transferStop,
              toStop: toStop2,
              stopCount: iTo - t2,
              rideMins: ride2,
              fare: fare2
            },
            transferStop,
            waitMins: l1.wait1,
            serviceEnded: l1.serviceEnded,
            etaText: l1.eta1?.statusText || '',
            transferWait,
            totalMins: l1.wait1 + ride1 + transferWait + ride2,
            totalFareFull: fare1.full + fare2.full,
            totalFareHalf: fare1.half + fare2.half
          });
        }
      }
    });

    transfers.sort((a, b) => (a.serviceEnded === b.serviceEnded ? a.totalMins - b.totalMins : a.serviceEnded ? 1 : -1));

    return {
      direct,
      transfers: transfers.slice(0, 6)
    };
  }

  return {
    planTrip,
    calculateFare,
    estimateRideMinutes,
    normalizeStopName,
    inferTownship,
    fetchOfficialFare
  };
})();
