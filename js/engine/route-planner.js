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

  // 規劃起訖點：先找所有直達車，再找一次轉乘方案
  function planTrip(originStopId, destStopId) {
    if (!originStopId || !destStopId || originStopId === destStopId) {
      return { direct: [], transfers: [] };
    }

    const direct = [];
    const transfers = [];

    // 1. 搜尋所有直達路線
    routes.forEach((route) => {
      ['outbound', 'inbound'].forEach((dir) => {
        const stopList = route.directions[dir].stops;
        const iFrom = stopList.indexOf(originStopId);
        const iTo = stopList.indexOf(destStopId);
        if (iFrom !== -1 && iTo !== -1 && iFrom < iTo) {
          const eta = window.BusSimulator.getStopEta(route.id, dir, iFrom);
          const serviceEnded = !eta || eta.minutes >= 900;
          const waitMins = serviceEnded ? 0 : eta.minutes;
          const rideMins = estimateRideMinutes(route, dir, iFrom, iTo);
          const fare = calculateFare(route, iFrom, iTo);
          const crowding = eta?.bus
            ? window.BusSimulator.getCrowdingInfo(eta.bus.occupancy)
            : window.BusSimulator.getCrowdingInfo(15);

          direct.push({
            type: 'direct',
            route,
            dir,
            fromStop: stops[originStopId],
            toStop: stops[destStopId],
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
        }
      });
    });

    direct.sort((a, b) => (a.serviceEnded === b.serviceEnded ? a.totalMins - b.totalMins : a.serviceEnded ? 1 : -1));

    // 2. 搜尋一次轉乘方案（當無直達或提供更多彈性選擇）
    const seenTransferKeys = new Set();
    routes.forEach((r1) => {
      ['outbound', 'inbound'].forEach((d1) => {
        const list1 = r1.directions[d1].stops;
        const iFrom = list1.indexOf(originStopId);
        if (iFrom === -1) return;

        for (let t1 = iFrom + 1; t1 < list1.length; t1++) {
          const transferStopId = list1[t1];
          if (transferStopId === destStopId) continue;

          routes.forEach((r2) => {
            if (r2.id === r1.id) return;
            ['outbound', 'inbound'].forEach((d2) => {
              const list2 = r2.directions[d2].stops;
              const t2 = list2.indexOf(transferStopId);
              const iTo = list2.indexOf(destStopId);
              if (t2 !== -1 && iTo !== -1 && t2 < iTo) {
                const key = `${r1.id}_${transferStopId}_${r2.id}`;
                if (seenTransferKeys.has(key)) return;
                seenTransferKeys.add(key);

                const eta1 = window.BusSimulator.getStopEta(r1.id, d1, iFrom);
                const serviceEnded = !eta1 || eta1.minutes >= 900;
                const wait1 = serviceEnded ? 0 : eta1.minutes;
                const ride1 = estimateRideMinutes(r1, d1, iFrom, t1);
                const transferWait = 6;
                const ride2 = estimateRideMinutes(r2, d2, t2, iTo);
                const fare1 = calculateFare(r1, iFrom, t1);
                const fare2 = calculateFare(r2, t2, iTo);

                transfers.push({
                  type: 'transfer',
                  leg1: {
                    route: r1,
                    dir: d1,
                    fromStop: stops[originStopId],
                    toStop: stops[transferStopId],
                    stopCount: t1 - iFrom,
                    rideMins: ride1,
                    fare: fare1,
                    eta: eta1,
                    crowding: eta1?.bus
                      ? window.BusSimulator.getCrowdingInfo(eta1.bus.occupancy)
                      : window.BusSimulator.getCrowdingInfo(14)
                  },
                  leg2: {
                    route: r2,
                    dir: d2,
                    fromStop: stops[transferStopId],
                    toStop: stops[destStopId],
                    stopCount: iTo - t2,
                    rideMins: ride2,
                    fare: fare2
                  },
                  transferStop: stops[transferStopId],
                  waitMins: wait1,
                  serviceEnded,
                  etaText: eta1?.statusText || '',
                  transferWait,
                  totalMins: wait1 + ride1 + transferWait + ride2,
                  totalFareFull: fare1.full + fare2.full,
                  totalFareHalf: fare1.half + fare2.half
                });
              }
            });
          });
        }
      });
    });

    transfers.sort((a, b) => (a.serviceEnded === b.serviceEnded ? a.totalMins - b.totalMins : a.serviceEnded ? 1 : -1));

    return {
      direct,
      transfers: transfers.slice(0, 4)
    };
  }

  return {
    planTrip,
    calculateFare,
    estimateRideMinutes
  };
})();
