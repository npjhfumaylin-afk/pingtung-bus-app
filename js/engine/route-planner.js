/**
 * 起訖點路線規劃、一次轉乘演算法（BFS）與票價計算引擎
 * 對應對話中「功能 1：選取出發地與到達地點（路線、票價、時間）」
 */

window.RoutePlanner = (() => {
  const { stops, routes } = window.PINGTUNG_DATA;

  // 計算特定路線上兩站之間的票價
  function calculateFare(route, fromIdx, toIdx) {
    const hopCount = Math.max(1, toIdx - fromIdx);
    if (route.fareType === 'segment') {
      return {
        full: route.baseFare,
        half: Math.round(route.baseFare / 2),
        note: '屏東市區公車一段票（支援 TPass 月票）'
      };
    }
    const full = Math.round(route.baseFare + Math.max(0, hopCount - 1) * (route.perStopFare || 2.2));
    return {
      full,
      half: Math.round(full / 2),
      note: `里程計費（經過 ${hopCount} 站，支援電子票證/TPass）`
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

      const eta = window.BusSimulator.getStopEta(route.id, dir, iFrom);
      const serviceEnded = !eta || eta.minutes >= 900;
      const waitMins = serviceEnded ? 0 : eta.minutes;
      const rideMins = estimateRideMinutes(route, dir, iFrom, iTo);
      const fare = calculateFare(route, iFrom, iTo);
      const crowding = eta?.bus
        ? window.BusSimulator.getCrowdingInfo(eta.bus.occupancy)
        : window.BusSimulator.estimateCrowdByContext
        ? window.BusSimulator.estimateCrowdByContext(route.number, route.name)
        : window.BusSimulator.getCrowdingInfo(15);

      direct.push({
        type: 'direct',
        route,
        dir,
        fromStop: stops[stopList[iFrom]] || originStop || { id: originStopId, name: originNorm },
        toStop: stops[stopList[iTo]] || destStop || { id: destStopId, name: destNorm },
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
          const fare1 = calculateFare(l1.route, l1.iFrom, l1.t1);
          const fare2 = calculateFare(r2, t2, iTo);
          const transferStop = stops[list2[t2]] || stops[l1.stopList[l1.t1]] || { id: tNorm, name: tNorm };

          transfers.push({
            type: 'transfer',
            leg1: {
              route: l1.route,
              dir: l1.dir,
              fromStop: stops[l1.stopList[l1.iFrom]] || originStop || { id: originStopId, name: originNorm },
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
              toStop: stops[list2[iTo]] || destStop || { id: destStopId, name: destNorm },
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
    normalizeStopName
  };
})();
