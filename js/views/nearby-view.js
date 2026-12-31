/**
 * 功能 2：附近站牌與即時動態（GPS 定位 + 全屏東 249 條路線索引補齊 + TDX /api/tdx/nearby 合併）
 * 對應對話 MVP 第二階段
 */

window.NearbyView = (() => {
  const { presetLocations, routes } = window.PINGTUNG_DATA;

  const DEFAULT_VISIBLE_STOPS = 20;

  const localState = {
    lat: presetLocations[0].lat,
    lng: presetLocations[0].lng,
    locationLabel: '尚未定位',
    isRealGps: false,
    gpsAccuracy: null,
    hasTriggeredSearch: false,
    showAllStops: false,
    radiusMeters: 800,
    gpsStatus: '請點擊「取得真實 GPS」或下方「快速切換屏東地點測試」開始查詢',
    remoteStations: [],
    remoteKey: '',
    remoteLoading: false,
    remoteSlow: false,
    gpsLoading: false,
    remoteCache: new Map()
  };

  function normName(name) {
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

  // 以站名比對全部已載入路線（含 routes-index.json 全部屏東市區＋公路客運與支線），補齊只顯示 8239 的問題
  function getAllPassingRoutesByStopName(stopName) {
    const targetNorm = normName(stopName);
    if (!targetNorm) return [];
    const seen = new Set();
    const list = [];

    routes.forEach((route) => {
      ['outbound', 'inbound'].forEach((dir) => {
        const stopIds = route.directions?.[dir]?.stops || [];
        if (stopIds.length < 2) return;
        const idx = stopIds.findIndex((sid) => {
          const s = window.PINGTUNG_DATA.stops[sid];
          return s && normName(s.name) === targetNorm;
        });
        if (idx === -1 || idx >= stopIds.length - 1) return;

        const key = `${route.id}|${dir}`;
        if (seen.has(key)) return;
        seen.add(key);

        const eta = window.BusSimulator.getStopEta(route.id, dir, idx);
        list.push({
          route,
          dir,
          stopIndex: idx,
          destination: route.directions[dir].destination || '終點站',
          eta
        });
      });
    });

    list.sort((a, b) => {
      const am = typeof a.eta?.minutes === 'number' ? a.eta.minutes : 999;
      const bm = typeof b.eta?.minutes === 'number' ? b.eta.minutes : 999;
      if (am !== bm) return am - bm;
      return a.route.number.localeCompare(b.route.number, 'zh-Hant', { numeric: true });
    });
    return list;
  }

  function isValidPingtungCoord(lat, lng) {
    const la = Number(lat);
    const ln = Number(lng);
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

  function mergeNearbyStations() {
    const baseLocal = window.BusSimulator.findNearbyStops(
      localState.lat,
      localState.lng,
      localState.radiusMeters
    );

    const byStationId = new Map();
    const byStopName = new Map(); // fallback: normName -> Array<stationRec>（同名且距離 <= 150m 才合併）
    const groups = [];

    const addStation = (name, area, distance, extraRoutes = [], isRemote = false, lat = null, lng = null, stationId = '') => {
      const key = normName(name);
      if (!key) return;
      const nLat = Number(lat);
      const nLng = Number(lng);
      const hasCoord = isValidPingtungCoord(nLat, nLng);
      const sidKey = String(stationId || '').trim();
      const computedDist =
        hasCoord && window.BusSimulator?.haversineMeters
          ? Math.round(window.BusSimulator.haversineMeters(localState.lat, localState.lng, nLat, nLng))
          : Math.round(Number(distance) || 0);
      if (!Number.isFinite(computedDist) || computedDist < 0) return;

      // 1. 優先以 StationID 分組
      let rec = sidKey ? byStationId.get(sidKey) : null;

      // 2. 若缺 StationID，則以「同名且距離 <= 150m」合併成同一組
      if (!rec) {
        const group = byStopName.get(key) || [];
        for (let i = 0; i < group.length; i++) {
          const cand = group[i];
          if (hasCoord && cand.hasCoord && window.BusSimulator?.haversineMeters) {
            if (window.BusSimulator.haversineMeters(nLat, nLng, cand.lat, cand.lng) <= 150) {
              rec = cand;
              break;
            }
          } else if (Math.abs(computedDist - cand.distance) <= 150) {
            rec = cand;
            break;
          }
        }
      }

      if (!rec) {
        rec = {
          stationId: sidKey,
          stop: { name, area: area || '屏東縣' },
          distance: computedDist,
          minDistance: computedDist,
          lat: hasCoord ? nLat : null,
          lng: hasCoord ? nLng : null,
          hasCoord,
          isRemoteDistance: isRemote,
          passing: []
        };
        groups.push(rec);
        if (sidKey) byStationId.set(sidKey, rec);
        const nb = byStopName.get(key) || [];
        nb.push(rec);
        byStopName.set(key, nb);
      } else {
        if (!rec.stationId && sidKey) {
          rec.stationId = sidKey;
          byStationId.set(sidKey, rec);
        }
        // 每組距離一律取真實座標中距離使用者最近的那一支（min distance）
        if (isRemote && !rec.isRemoteDistance) {
          rec.distance = computedDist;
          rec.minDistance = computedDist;
          rec.isRemoteDistance = true;
          if (hasCoord) {
            rec.lat = nLat;
            rec.lng = nLng;
            rec.hasCoord = true;
          }
        } else if (isRemote === rec.isRemoteDistance && computedDist < rec.distance) {
          rec.distance = computedDist;
          rec.minDistance = computedDist;
          if (hasCoord) {
            rec.lat = nLat;
            rec.lng = nLng;
            rec.hasCoord = true;
          }
        }
      }

      // 先以全路線索引補齊所有經過此站名的路線（去返程）
      if (rec.passing.length === 0) {
        rec.passing = getAllPassingRoutesByStopName(name);
      }

      // 若 TDX 附近站牌有額外路線，也一併補入
      const seen = new Set(rec.passing.map((p) => `${p.route.id}|${p.dir}`));
      extraRoutes.forEach((er) => {
        const route = routes.find((r) => r.number === er.number);
        if (!route) return;
        ['outbound', 'inbound'].forEach((dir) => {
          const stopIds = route.directions?.[dir]?.stops || [];
          if (stopIds.length === 0) return;
          const k = `${route.id}|${dir}`;
          if (seen.has(k)) return;
          const idx = stopIds.findIndex((sid) => {
            const s = window.PINGTUNG_DATA.stops[sid];
            return s && normName(s.name) === key;
          });
          if (idx === -1 || idx >= stopIds.length - 1) return;
          seen.add(k);
          rec.passing.push({
            route,
            dir,
            stopIndex: idx,
            destination: route.directions[dir].destination || '終點站',
            eta: window.BusSimulator.getStopEta(route.id, dir, idx)
          });
        });
      });
    };

    baseLocal.forEach((item) => {
      if (!isValidPingtungCoord(item.stop?.lat, item.stop?.lng)) return;
      addStation(item.stop.name, item.stop.area, item.distance, [], false, item.stop.lat, item.stop.lng, item.stop.stationId || '');
    });

    const curKey = `${localState.lat.toFixed(4)},${localState.lng.toFixed(4)},${localState.radiusMeters}`;
    if (localState.remoteKey === curKey && Array.isArray(localState.remoteStations)) {
      localState.remoteStations.forEach((st) => {
        if (!isValidPingtungCoord(st.lat, st.lng)) return;
        addStation(st.name, '屏東縣', st.distance, st.routes || [], true, st.lat, st.lng, st.stationId || '');
      });
    }

    return groups.sort((a, b) => a.distance - b.distance);
  }

  function renderNearbySkeletonHtml() {
    return `<div class="skel-stack" aria-hidden="true">${[0, 1, 2]
      .map(
        () => `
      <div class="skel-card">
        <div class="skel-row-between">
          <span class="skel-block skel-line lg skel-w-50"></span>
          <span class="skel-block skel-pill"></span>
        </div>
        <span class="skel-block skel-line sm skel-w-85"></span>
        <span class="skel-block skel-line sm skel-w-70"></span>
      </div>`
      )
      .join('')}</div>`;
  }

  async function fetchRemoteNearbyIfNeeded(container) {
    if (window.location.protocol === 'file:') return;
    const key = `${localState.lat.toFixed(4)},${localState.lng.toFixed(4)},${localState.radiusMeters}`;
    const hit = localState.remoteCache.get(key);
    if (hit && Date.now() < hit.expMs) {
      localState.remoteKey = key;
      localState.remoteStations = hit.stations;
      return;
    }
    if (localState.remoteLoading && localState.remoteKey === key) return;

    localState.remoteLoading = true;
    localState.remoteSlow = false;
    localState.remoteKey = key;
    const statusSlot = container.querySelector('#nearbyLoadingNote');
    if (statusSlot) {
      statusSlot.innerHTML = `<span class="inline-loading-note" role="status"><span class="inline-spinner" aria-hidden="true"></span>定位與站牌載入中，請稍等…</span>${renderNearbySkeletonHtml()}`;
    }
    const slowTimer = setTimeout(() => {
      if (localState.remoteLoading && localState.remoteKey === key) {
        localState.remoteSlow = true;
        const slot = container.querySelector('#nearbyLoadingNote');
        if (slot) {
          slot.innerHTML = `<span class="inline-loading-note" role="status"><span class="inline-spinner" aria-hidden="true"></span>連線較慢，請再稍等一下…</span>${renderNearbySkeletonHtml()}`;
        }
      }
    }, 4000);
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutTimer = setTimeout(() => {
      if (ctrl) ctrl.abort();
    }, 13000);

    try {
      const url = `/api/tdx/nearby?lat=${encodeURIComponent(localState.lat)}&lng=${encodeURIComponent(localState.lng)}&radius=${localState.radiusMeters}`;
      const res = await fetch(url, { method: 'GET', signal: ctrl ? ctrl.signal : undefined });
      if (!res.ok) return;
      const json = await res.json();
      const stations = Array.isArray(json.stations) ? json.stations : [];
      if (stations.length > 0) {
        localState.remoteCache.set(key, { stations, expMs: Date.now() + 45000 });
        if (localState.remoteKey === key) {
          localState.remoteStations = stations;
          updateLive(container);
        }
      }
    } catch {
      // ignore network error; local routes-index fallback remains displayed
    } finally {
      clearTimeout(slowTimer);
      clearTimeout(timeoutTimer);
      localState.remoteLoading = false;
      localState.remoteSlow = false;
      const slot = container.querySelector('#nearbyLoadingNote');
      if (slot) {
        const isSyncing = window.AppStore?.isTdxSyncing ? window.AppStore.isTdxSyncing() : false;
        if (!isSyncing && !window.BusSimulator.state.tdxConfig.enabled) {
          slot.innerHTML = `<span class="inline-loading-note">即時動態暫未連線 <button type="button" class="loading-retry-btn" id="nearbyRetryBtn">重試</button></span>`;
          slot.querySelector('#nearbyRetryBtn')?.addEventListener('click', () => {
            if (window.AppStore.refreshTdx) window.AppStore.refreshTdx();
          });
        } else {
          slot.innerHTML = '';
        }
      }
    }
  }

  function render(container) {
    const nearby = localState.hasTriggeredSearch ? mergeNearbyStations() : [];

    container.innerHTML = `
      <div class="section-stack">
        <div class="landmark-banner banner-victory">
          <img src="assets/banners/victory.jpg" alt="屏東・勝利星村" loading="lazy" onerror="this.style.display='none'" />
          <span class="landmark-pill">屏東・勝利星村</span>
        </div>
        <div class="hero-search-card">
          <div class="card-title-row">
            <h2>${window.Icons.svg('map-pin')} 附近站牌與即時來車</h2>
            <span class="pill-badge pill-teal">MVP 第二階段</span>
          </div>

          <div class="gps-status-box">
            <div>
              <div class="gps-current-name">${window.Icons.svg('map-pin')} 目前位置：<strong>${localState.locationLabel}</strong></div>
              <div class="gps-coords">${localState.gpsStatus}</div>
              ${
                localState.isRealGps && typeof localState.gpsAccuracy === 'number' && localState.gpsAccuracy > 150
                  ? `<div class="gps-accuracy-warn">目前裝置定位誤差較大（±${Math.round(localState.gpsAccuracy)} m），建議改用手機 GPS 或下方快捷地點</div>`
                  : ''
              }
            </div>
            <button class="btn-primary-sm" id="btnUseRealGps">${window.Icons.svg('crosshair')} 取得真實 GPS</button>
          </div>

          <div class="nearby-controls-row">
            <div class="control-group">
              <label>搜尋半徑：</label>
              <div class="chip-row inline" id="radiusChips">
                ${[400, 800, 1500]
                  .map(
                    (r) => `
                  <button class="chip-btn compact ${localState.radiusMeters === r ? 'active' : ''}" data-radius="${r}">
                    ${r >= 1000 ? `${r / 1000} km` : `${r} m`}
                  </button>
                `
                  )
                  .join('')}
              </div>
            </div>
          </div>

          <div class="preset-loc-bar">
            <span class="preset-label">快速切換屏東地點測試：</span>
            <div class="chip-row" id="presetLocChips">
              ${presetLocations
                .map(
                  (loc) => `
                <button class="chip-btn compact ${!localState.isRealGps && localState.locationLabel === loc.name ? 'active' : ''}" data-loc-id="${loc.id}">
                  ${loc.name}
                </button>
              `
                )
                .join('')}
            </div>
          </div>
        </div>

        <div id="nearbyLoadingNote" class="inline-loading-row" style="flex-direction:column;align-items:stretch;"></div>
        <div id="nearbyStopsList" class="nearby-stops-list">
          ${renderNearbyListHtml(nearby)}
        </div>
      </div>
    `;

    bindEvents(container);
    if (localState.hasTriggeredSearch) {
      if (window.AppStore?.ensureTdxSynced) window.AppStore.ensureTdxSynced(false);
      fetchRemoteNearbyIfNeeded(container);
    }
  }

  function renderNearbyListHtml(nearby) {
    if (!localState.hasTriggeredSearch) {
      return `
        <div class="empty-state">
          <div class="empty-emoji">${window.Icons.svg('map-pin')}</div>
          <p>請點擊上方 <strong>「取得真實 GPS」</strong> 或選擇任一 <strong>「屏東地點測試」</strong> 膠囊，即可查詢周邊站牌與即時公車。</p>
        </div>
      `;
    }

    if (nearby.length === 0) {
      return `
        <div class="empty-state">
          <div class="empty-emoji">${window.Icons.svg('compass')}</div>
          <p>方圓 ${localState.radiusMeters} 公尺內暫無屏東公車站牌。</p>
          <p class="hint-text">若您目前不在屏東縣，可點擊上方「快速切換屏東地點測試」或擴大搜尋半徑。</p>
        </div>
      `;
    }

    const visible = localState.showAllStops ? nearby : nearby.slice(0, DEFAULT_VISIBLE_STOPS);
    const remaining = Math.max(0, nearby.length - DEFAULT_VISIBLE_STOPS);

    const cardsHtml = visible
      .map((item) => {
        const walkMins = Math.max(1, Math.round(item.distance / 75));
        return `
          <div class="nearby-stop-card">
            <div class="nearby-stop-header">
              <div>
                <h3>${window.Icons.svg('signpost')} ${item.stop.name}</h3>
                <span class="nearby-dist">距離約 ${item.distance} 公尺（步行 ${walkMins} 分）｜${item.stop.area}</span>
              </div>
              <span class="count-badge">${item.passing.length} 班線</span>
            </div>

            <div class="passing-buses-list">
              ${item.passing
                .map((p) => {
                  const eta = p.eta;
                  const isValidCrowd = window.BusSimulator.canShowCrowdingForEta
                    ? window.BusSimulator.canShowCrowdingForEta(eta, false)
                    : false;
                  const crowd = isValidCrowd
                    ? (window.BusSimulator.getEffectiveBusCrowd
                        ? window.BusSimulator.getEffectiveBusCrowd(eta.bus, p.route)
                        : window.BusSimulator.getCrowdingInfo(eta.bus.occupancy))
                    : null;
                  const crowdSrcShort =
                    crowd && window.BusSimulator.getCrowdSourceShort
                      ? window.BusSimulator.getCrowdSourceShort(crowd.source || eta.bus.crowdingSource, crowd.reportAt ?? eta.bus.reportAt)
                      : '';
                  return `
                    <div class="passing-bus-row" data-jump-route="${p.route.id}" data-jump-dir="${p.dir}">
                      <div class="passing-left">
                        <div class="route-num-badge small" style="background:${p.route.color}">${p.route.number}</div>
                        <div>
                          <div class="passing-dest">往 <strong>${p.destination}</strong></div>
                          <div class="passing-sub">
                            ${
                              crowd
                                ? `<span class="crowd-mini ${crowd.colorClass}">${crowd.icon} ${crowd.shortLabel} · ${crowdSrcShort}</span>`
                                : `<span>${p.route.categoryLabel || ''}</span>`
                            }
                            ${crowd && eta?.bus ? `<span class="plate-tag">${eta.bus.plate}</span>` : ''}
                          </div>
                        </div>
                      </div>
                      <div class="passing-right">
                        <span class="${window.AppStore.getEtaBadgeClass(eta, false)}">${eta?.statusText || '--'}</span>
                      </div>
                    </div>
                  `;
                })
                .join('')}
            </div>
          </div>
        `;
      })
      .join('');

    const toggleBtnHtml =
      nearby.length > DEFAULT_VISIBLE_STOPS
        ? `<button type="button" id="nearbyShowMoreBtn" class="chip-btn" style="width:100%;margin-top:8px;padding:10px 12px;font-weight:600;justify-content:center;">${
            localState.showAllStops
              ? `收合站牌（僅顯示最近 ${DEFAULT_VISIBLE_STOPS} 站）`
              : `顯示更多（剩餘 ${remaining} 站）`
          }</button>`
        : '';

    return cardsHtml + toggleBtnHtml;
  }

  const REAL_GPS_KEY = 'ptbus_real_gps_v1';

  function inferNearestTownship(lat, lon) {
    const allStops = Object.values(window.PINGTUNG_DATA.stops || {});
    let bestStop = null;
    let bestDist = Infinity;
    for (let i = 0; i < allStops.length; i++) {
      const s = allStops[i];
      if (!s) continue;
      const slat = Number(s.lat);
      const slng = Number(s.lng);
      if (!Number.isFinite(slat) || !Number.isFinite(slng)) continue;
      if (Math.abs(slat - 22.6693) < 0.0002 && Math.abs(slng - 120.4862) < 0.0002) continue;
      const d = window.BusSimulator.haversineMeters(lat, lon, slat, slng);
      if (d < bestDist) {
        bestDist = d;
        bestStop = s;
      }
    }
    if (!bestStop || bestDist > 10000) return '屏東市';
    if (window.RoutePlanner?.inferTownship) {
      const tw = window.RoutePlanner.inferTownship(bestStop);
      if (tw && tw !== '屏東縣') return tw;
    }
    if (bestStop.area && bestStop.area !== '屏東縣') return bestStop.area;
    return '屏東市';
  }

  function saveRealGpsLocation(lat, lon) {
    const township = inferNearestTownship(lat, lon);
    try {
      localStorage.setItem(
        REAL_GPS_KEY,
        JSON.stringify({ lat, lon, township, updatedAt: Date.now() })
      );
    } catch {
      // ignore storage errors
    }
    return township;
  }

  function bindEvents(container) {
    const gpsBtn = container.querySelector('#btnUseRealGps');
    if (gpsBtn) {
      gpsBtn.addEventListener('click', () => {
        if (localState.gpsLoading) return;
        if (!navigator.geolocation) {
          window.AppStore.showToast('此瀏覽器不支援 GPS 定位');
          return;
        }
        localState.gpsLoading = true;
        gpsBtn.disabled = true;
        gpsBtn.textContent = '定位中...';
        const slot = container.querySelector('#nearbyLoadingNote');
        if (slot) {
          slot.innerHTML = `<span class="inline-loading-note" role="status"><span class="inline-spinner" aria-hidden="true"></span>定位與站牌載入中，請稍等…</span>${renderNearbySkeletonHtml()}`;
        }
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            localState.gpsLoading = false;
            localState.remoteStations = [];
            localState.remoteKey = '';
            localState.lat = pos.coords.latitude;
            localState.lng = pos.coords.longitude;
            localState.gpsAccuracy = Number.isFinite(pos.coords.accuracy) ? Math.round(pos.coords.accuracy) : null;
            localState.isRealGps = true;
            localState.hasTriggeredSearch = true;
            localState.showAllStops = false;
            localState.locationLabel = '您的真實 GPS 位置';
            const inferredTownship = saveRealGpsLocation(localState.lat, localState.lng);
            const accText = localState.gpsAccuracy !== null ? `｜誤差約 ±${localState.gpsAccuracy} m` : '｜誤差約 -- m';
            localState.gpsStatus = `座標 ${localState.lat.toFixed(5)}, ${localState.lng.toFixed(5)}（${inferredTownship}）${accText}`;
            render(container);
          },
          (err) => {
            localState.gpsLoading = false;
            localState.gpsAccuracy = null;
            localState.gpsStatus = `無法取得定位 (${err.message})，請改用下方快捷地點`;
            render(container);
            window.AppStore.showToast('未能取得定位權限，可使用下方屏東地點測試');
          },
          { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
        );
      });
    }

    container.querySelectorAll('#radiusChips .chip-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        localState.radiusMeters = Number(btn.dataset.radius);
        localState.showAllStops = false;
        render(container);
      });
    });

    container.querySelectorAll('#presetLocChips .chip-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const loc = presetLocations.find((l) => l.id === btn.dataset.locId);
        if (!loc) return;
        localState.lat = loc.lat;
        localState.lng = loc.lng;
        localState.isRealGps = false;
        localState.gpsAccuracy = null;
        localState.remoteStations = [];
        localState.remoteKey = '';
        localState.hasTriggeredSearch = true;
        localState.showAllStops = false;
        localState.locationLabel = loc.name;
        localState.gpsStatus = `模擬座標 ${loc.lat.toFixed(5)}, ${loc.lng.toFixed(5)}`;
        render(container);
      });
    });

    bindShowMoreClick(container);
    bindPassingRowClicks(container);
  }

  function bindShowMoreClick(container) {
    const btn = container.querySelector('#nearbyShowMoreBtn');
    if (!btn) return;
    btn.addEventListener('click', () => {
      localState.showAllStops = !localState.showAllStops;
      updateLive(container);
    });
  }

  function bindPassingRowClicks(container) {
    container.querySelectorAll('.passing-bus-row[data-jump-route]').forEach((row) => {
      row.addEventListener('click', () => {
        window.AppStore.navigateToRoute(row.dataset.jumpRoute, row.dataset.jumpDir, 'nearby');
      });
    });
  }

  function updateLive(container) {
    const listEl = container.querySelector('#nearbyStopsList');
    if (!listEl || !localState.hasTriggeredSearch) return;
    const nearby = mergeNearbyStations();
    listEl.innerHTML = renderNearbyListHtml(nearby);
    bindShowMoreClick(container);
    bindPassingRowClicks(container);
  }

  return { render, updateLive };
})();
