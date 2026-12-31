/**
 * 功能 3：輸入公車號查動態 + 雙模式即時動態圖（站牌時間軸動畫 ＋ 真實地圖移動小公車）
 * 並整合功能 4（加入最愛）與功能 5（公車擁擠度顯示與一鍵回報）
 */

window.RouteView = (() => {
  const { stops, routes } = window.PINGTUNG_DATA;

  const RECENT_ROUTES_KEY = 'ptbus_recent_routes_v1';
  const MAX_RECENT_ROUTES = 5;

  function loadRecentRoutes() {
    try {
      const raw = localStorage.getItem(RECENT_ROUTES_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.slice(0, MAX_RECENT_ROUTES) : [];
    } catch {
      return [];
    }
  }

  function recordRecentRoute(routeId) {
    const rid = String(routeId || '').trim();
    if (!rid) return;
    const list = loadRecentRoutes().filter((x) => x !== rid);
    list.unshift(rid);
    try {
      localStorage.setItem(RECENT_ROUTES_KEY, JSON.stringify(list.slice(0, MAX_RECENT_ROUTES)));
    } catch {
      // ignore storage errors
    }
  }

  function clearRecentRoutes() {
    try {
      localStorage.removeItem(RECENT_ROUTES_KEY);
    } catch {
      // ignore storage errors
    }
  }

  function renderRecentRoutesHtml() {
    const recents = loadRecentRoutes()
      .map((rid) => window.BusSimulator.getRouteById(rid))
      .filter(Boolean);
    if (recents.length === 0) return '';
    return `
      <div class="recent-history-bar" id="recentRoutesBar">
        <div class="recent-history-head">
          <span class="recent-history-title">最近查看</span>
          <button type="button" class="recent-clear-link" id="clearRecentRoutesBtn">清除紀錄</button>
        </div>
        <div class="recent-history-chips">
          ${recents
            .map(
              (r) => `<button type="button" class="recent-chip" data-recent-route="${escapeHtml(r.id)}">${escapeHtml(r.number)} 路</button>`
            )
            .join('')}
        </div>
      </div>
    `;
  }

  const localState = {
    query: '',
    category: 'all',
    selectedRouteId: null,
    showListMode: true,
    selectedDir: 'outbound',
    visualMode: 'timeline', // 'timeline' | 'map'
    mapEngine: 'auto', // 'auto' (Leaflet優先，離線降級SVG) | 'svg'
    leafletMap: null,
    leafletBusMarkers: {},
    leafletStopMarkers: [],
    svgZoom: 1
  };

  function getFilteredRoutes() {
    const q = localState.query.trim().toLowerCase();
    return routes.filter((r) => {
      if (localState.category !== 'all' && r.category !== localState.category) return false;
      if (!q) return true;
      if (r.number.toLowerCase().includes(q) || r.name.toLowerCase().includes(q)) return true;
      // 也支援輸入站名反查有經過的公車
      const allStopIds = [...r.directions.outbound.stops, ...r.directions.inbound.stops];
      return allStopIds.some((sid) => stops[sid]?.name.toLowerCase().includes(q));
    });
  }

  function render(container) {
    destroyLeafletIfNeeded();

    if (localState.showListMode || !localState.selectedRouteId) {
      renderRouteList(container);
    } else {
      renderRouteDetail(container);
    }
  }

  function renderRouteList(container) {
    const shell = document.querySelector('.app-shell');
    if (shell) shell.setAttribute('data-route-detail', 'false');
    window.BusSimulator.selectActiveDetailRoute(null);
    const filtered = getFilteredRoutes();
    const categories = [
      { id: 'all', label: '全部路線' },
      { id: 'campus', label: '大專通勤' },
      { id: 'city', label: '市區公車' },
      { id: 'county', label: '縣內客運' },
      { id: 'tourist', label: '觀光好行' }
    ];

    container.innerHTML = `
      <div class="section-stack">
        <div class="landmark-banner banner-dapeng">
          <img src="assets/banners/dapeng.jpg" alt="屏東・大鵬灣" loading="lazy" onerror="this.style.display='none'" />
          <span class="landmark-pill">屏東・大鵬灣</span>
        </div>
        <div class="hero-search-card">
          <div class="card-title-row">
            <h2>${window.Icons.svg('bus')} 屏東公車路線查詢</h2>
          </div>
          <div class="search-input-wrap input-clear-wrap">
            <span class="search-icon">${window.Icons.svg('search')}</span>
            <input
              id="routeSearchInput"
              type="search"
              class="text-input"
              placeholder="輸入公車號（如 509、505）或站名（屏科大、墾丁）"
              value="${escapeHtml(localState.query)}"
            />
            <button type="button" id="clearRouteSearchBtn" class="clear-x-btn" aria-label="清除搜尋文字" title="清除" style="display:${localState.query ? 'inline-flex' : 'none'};">${window.Icons.svg('x')}</button>
          </div>
          ${renderRecentRoutesHtml()}
          <div class="chip-row" id="routeCategoryChips">
            ${categories
              .map(
                (c) => `
              <button class="chip-btn ${localState.category === c.id ? 'active' : ''}" data-cat="${c.id}">
                ${c.label}
              </button>
            `
              )
              .join('')}
          </div>
        </div>

        <div class="route-cards-list minimal-route-list" id="routeCardsList">
          ${
            filtered.length === 0
              ? `<div class="empty-state">
                  <div class="empty-emoji">${window.Icons.svg('signpost')}</div>
                  <p>找不到符合「${escapeHtml(localState.query)}」的屏東公車路線</p>
                  <button class="btn-secondary" id="resetRouteFilterBtn">顯示全部路線</button>
                </div>`
              : filtered.map((r) => renderRouteCardHtml(r)).join('')
          }
        </div>
      </div>
    `;

    bindListEvents(container);
  }

  function formatMinimalRouteTitle(name) {
    return String(name || '').replace(/\s*⇄\s*/g, ' → ');
  }

  function renderRouteCardHtml(route) {
    const isFav = window.AppStore.isRouteFavorite(route.id);
    const titleText = formatMinimalRouteTitle(route.name);

    return `
      <div class="route-card route-card-minimal" data-route-id="${escapeHtml(route.id)}" role="button" tabindex="0">
        <div class="route-num-badge minimal" style="background:${route.color}">${escapeHtml(route.number)}</div>
        <button class="fav-star-btn minimal ${isFav ? 'is-fav' : ''}" data-fav-route="${escapeHtml(route.id)}" title="加入/移除我的最愛" aria-label="收藏 ${escapeHtml(route.number)} 路">
          ${window.Icons.svg(isFav ? 'star-filled' : 'star')}
        </button>
        <span class="route-minimal-title">${escapeHtml(titleText)}</span>
        <span class="route-minimal-arrow" aria-hidden="true">${window.Icons.svg('chevron-right')}</span>
      </div>
    `;
  }

  function bindListEvents(container) {
    const input = container.querySelector('#routeSearchInput');
    const clearBtn = container.querySelector('#clearRouteSearchBtn');
    const updateRouteList = () => {
      const listEl = container.querySelector('#routeCardsList');
      if (listEl) {
        const filtered = getFilteredRoutes();
        listEl.innerHTML =
          filtered.length === 0
            ? `<div class="empty-state"><div class="empty-emoji">${window.Icons.svg('signpost')}</div><p>找不到符合條件的路線</p></div>`
            : filtered.map((r) => renderRouteCardHtml(r)).join('');
        bindCardClicks(container);
      }
    };
    if (input) {
      input.addEventListener('input', (e) => {
        localState.query = e.target.value;
        if (clearBtn) clearBtn.style.display = localState.query ? 'inline-flex' : 'none';
        updateRouteList();
      });
    }

    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        localState.query = '';
        if (input) {
          input.value = '';
          input.focus();
        }
        clearBtn.style.display = 'none';
        updateRouteList();
      });
    }

    container.querySelector('#clearRecentRoutesBtn')?.addEventListener('click', () => {
      clearRecentRoutes();
      container.querySelector('#recentRoutesBar')?.remove();
    });

    container.querySelectorAll('[data-recent-route]').forEach((chip) => {
      chip.addEventListener('click', () => {
        const rid = chip.dataset.recentRoute;
        recordRecentRoute(rid);
        localState.selectedRouteId = rid;
        localState.selectedDir = 'outbound';
        localState.returnToTab = null;
        localState.showListMode = false;
        render(container);
      });
    });

    const resetBtn = container.querySelector('#resetRouteFilterBtn');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        localState.query = '';
        localState.category = 'all';
        render(container);
      });
    }

    container.querySelectorAll('#routeCategoryChips .chip-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        localState.category = btn.dataset.cat;
        render(container);
      });
    });

    container.querySelector('#routesRetryBtn')?.addEventListener('click', () => {
      if (window.AppStore.refreshTdx) window.AppStore.refreshTdx();
    });

    bindCardClicks(container);
  }

  function bindCardClicks(container) {
    container.querySelectorAll('.route-card').forEach((card) => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('.fav-star-btn')) return;
        recordRecentRoute(card.dataset.routeId);
        localState.selectedRouteId = card.dataset.routeId;
        localState.selectedDir = 'outbound';
        localState.returnToTab = null;
        localState.showListMode = false;
        render(container);
      });
    });

    container.querySelectorAll('.fav-star-btn[data-fav-route]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const rid = btn.dataset.favRoute;
        const added = window.AppStore.toggleFavoriteRoute(rid);
        btn.classList.toggle('is-fav', added);
        btn.innerHTML = window.Icons.svg(added ? 'star-filled' : 'star');
        window.AppStore.showToast(added ? `已將 ${rid} 路加入我的最愛` : `已從我的最愛移除 ${rid} 路`);
      });
    });
  }

  function renderRouteDetail(container) {
    const shell = document.querySelector('.app-shell');
    if (shell) shell.setAttribute('data-route-detail', 'true');
    const route = window.BusSimulator.getRouteById(localState.selectedRouteId) || routes[0];
    const hasOutbound = route.directions.outbound && route.directions.outbound.stops.length > 0;
    const hasInbound = route.directions.inbound && route.directions.inbound.stops.length > 0;
    if (!hasInbound && localState.selectedDir === 'inbound') {
      localState.selectedDir = 'outbound';
    } else if (!hasOutbound && hasInbound && localState.selectedDir === 'outbound') {
      localState.selectedDir = 'inbound';
    }
    const bothDirs = hasOutbound && hasInbound;
    const dirObj = route.directions[localState.selectedDir];
    const isFav = window.AppStore.isRouteFavorite(route.id);
    const dirBuses = window.BusSimulator.getDisplayBuses(route.id, localState.selectedDir);
    if (window.BusSimulator.loadSharedCrowdReportsForRoute) {
      window.BusSimulator.loadSharedCrowdReportsForRoute(route.id);
    }

    const returnLabels = {
      home: '◀ 返回首頁',
      nearby: '◀ 返回附近站牌',
      favorites: '◀ 返回我的最愛',
      planner: '◀ 返回起訖規劃',
      crowding: '◀ 返回擁擠回報'
    };
    const backBtnText = (localState.returnToTab && returnLabels[localState.returnToTab]) || '◀ 全部路線';

    container.innerHTML = `
      <div class="section-stack">
        <!-- 路線頂部導覽與控制列 -->
        <div class="detail-header-card">
          <div class="detail-top-bar">
            <button class="btn-back" id="backToRouteListBtn">${backBtnText}</button>
            <div class="detail-actions">
              <button class="btn-back" id="openTimetableBtn">${window.Icons.svg('calendar')} 當日時刻表</button>
              <a class="btn-back ebus-ext-link" href="https://ebus.pthg.gov.tw/" target="_blank" rel="noopener">${window.Icons.svg('globe')} 官方動態</a>
              <button class="fav-pill-btn ${isFav ? 'is-fav' : ''}" id="toggleDetailRouteFavBtn">
                ${isFav ? `${window.Icons.svg('star-filled')} 已收藏` : `${window.Icons.svg('star')} 收藏`}
              </button>
            </div>
          </div>

          <div class="detail-route-hero">
            <div class="route-num-badge large" style="background:${route.color}">${route.number}</div>
            <div class="detail-route-meta">
              <h2>${route.name}</h2>
              <p>${route.operator} ｜ 本方向共 <b>${dirObj.stops.length} 站</b> ｜ 首末班 ${route.serviceHours} ｜ 基本票價 NT$${route.baseFare}${route.fareType === 'mileage' ? ' 起（里程計費）' : ' 起（一段票）'}</p>
            </div>
          </div>
          <p class="route-desc-note">${route.description}</p>

          <!-- 去程 / 返程切換（單向路線自動隱藏空方向按鈕） -->
          <div class="segmented-control" id="dirToggleGroup" ${bothDirs ? '' : 'style="grid-template-columns:1fr;"'}>
            ${
              hasOutbound || !hasInbound
                ? `<button class="seg-btn ${localState.selectedDir === 'outbound' ? 'active' : ''}" data-dir="outbound">
                    ${bothDirs ? '去程' : '單向/循環'} 往 ${route.directions.outbound.destination} (${route.directions.outbound.stops.length}站)
                  </button>`
                : ''
            }
            ${
              hasInbound
                ? `<button class="seg-btn ${localState.selectedDir === 'inbound' ? 'active' : ''}" data-dir="inbound">
                    ${bothDirs ? '返程' : '單向/返程'} 往 ${route.directions.inbound.destination} (${route.directions.inbound.stops.length}站)
                  </button>`
                : ''
            }
          </div>

          <!-- 雙模式動態圖切換器（對話最後一段核心亮點） -->
          <div class="visual-mode-bar">
            <span class="visual-label">即時動態視角：</span>
            <div class="segmented-control compact" id="visualModeGroup">
              <button class="seg-btn ${localState.visualMode === 'timeline' ? 'active' : ''}" data-mode="timeline">
                ${window.Icons.svg('clock')} 站牌時間軸動畫
              </button>
              <button class="seg-btn ${localState.visualMode === 'map' ? 'active' : ''}" data-mode="map">
                ${window.Icons.svg('map')} 真實地圖小公車
              </button>
            </div>
          </div>
        </div>

        <!-- 該方向目前線上行駛車輛快覽與擁擠回報入口 -->
        <div class="active-buses-strip" id="activeBusesStrip">
          ${renderActiveBusesStripHtml(dirBuses, route)}
        </div>

        <!-- 核心動態視覺區 -->
        <div id="routeVisualContainer">
          ${
            localState.visualMode === 'timeline'
              ? renderTimelineHtml(route, localState.selectedDir, dirObj.stops, dirBuses)
              : renderMapShellHtml(route, localState.selectedDir)
          }
        </div>
      </div>
    `;

    bindDetailEvents(container, route);
    if (localState.visualMode === 'map') {
      initOrUpdateMap(container, route, localState.selectedDir);
    }
  }

  function renderActiveBusesStripHtml(dirBuses, routeObj = null) {
    if (dirBuses.length === 0) {
      const active = routeObj || window.BusSimulator.getRouteById(localState.selectedRouteId);
      const rStatus = active ? window.BusSimulator.state.routeLiveStatus[active.number] || 'idle' : 'idle';
      if (rStatus === 'loading' || rStatus === 'idle') {
        return `
          <div class="strip-empty">
            <div class="inline-loading-note" role="status" style="margin-bottom:8px;"><span class="inline-spinner" aria-hidden="true"></span>正在取得此路線即時動態，請稍等…</div>
            <div class="skel-stack" aria-hidden="true">
              <div class="skel-card compact">
                <div class="skel-row-between"><span class="skel-block skel-line skel-w-40"></span><span class="skel-block skel-pill"></span></div>
                <span class="skel-block skel-line sm skel-w-60"></span>
              </div>
            </div>
          </div>`;
      }
      if (rStatus === 'error') {
        return `<div class="strip-empty">暫未取得即時動態 <button type="button" class="loading-retry-btn" id="detailRetryLiveBtn" style="margin-left:6px;">重試</button></div>`;
      }
      return `<div class="strip-empty">目前無班次行駛中 / 非發車時段。</div>`;
    }
    return `
      <div class="strip-title">${window.Icons.svg('bus')} 本方向線上公車（點擊車輛可回報車內擁擠度）：</div>
      <div class="bus-chips-scroll">
        ${dirBuses
          .map((bus) => {
            const crowd = window.BusSimulator.getEffectiveBusCrowd
              ? window.BusSimulator.getEffectiveBusCrowd(bus)
              : window.BusSimulator.getCrowdingInfo(bus.occupancy);
            const src = window.BusSimulator.getSourceBadge(crowd.source || bus.crowdingSource, crowd.reportCount ?? bus.reportCount, crowd.reportAt ?? bus.reportAt);
            const stopIdx = Math.floor(bus.progress);
            const route = window.BusSimulator.getRouteById(bus.routeId);
            const curStopName = stops[route.directions[bus.dir].stops[stopIdx]]?.name || '';
            const inferredTag = bus.isInferred ? '（即時推算）' : '';
            return `
              <button class="live-bus-chip" data-report-bus="${bus.id}">
                <div class="bus-chip-top">
                  <strong>${bus.plate}${inferredTag}</strong>
                  <span class="crowd-pill ${crowd.colorClass}">${crowd.icon} ${crowd.shortLabel}</span>
                </div>
                <div class="bus-chip-sub">正經過：${curStopName}</div>
                <div class="bus-chip-src">${src}</div>
              </button>
            `;
          })
          .join('')}
      </div>
    `;
  }

  // 模式 A：垂直站牌時間軸動態圖（公車會依據 progress 百分比平滑滑動於兩站之間！）
  function renderTimelineHtml(route, dir, stopIds, dirBuses) {
    const ROW_HEIGHT = 76; // 每一站的固定高度 px，方便精確計算平滑移動座標
    const totalHeight = stopIds.length * ROW_HEIGHT;

    const busMarkersHtml = dirBuses
      .map((bus) => {
        const crowd = window.BusSimulator.getEffectiveBusCrowd
          ? window.BusSimulator.getEffectiveBusCrowd(bus, route)
          : window.BusSimulator.getCrowdingInfo(bus.occupancy);
        const srcShort = window.BusSimulator.getCrowdSourceShort
          ? window.BusSimulator.getCrowdSourceShort(crowd.source || bus.crowdingSource, crowd.reportAt ?? bus.reportAt)
          : '';
        const topPx = 24 + bus.progress * ROW_HEIGHT;
        const pctFromTop = Math.min(Math.max(topPx, 10), totalHeight - 36);
        return `
          <div
            class="timeline-moving-bus"
            data-crowd="${crowd.level}"
            data-bus-id="${bus.id}"
            style="top: ${pctFromTop}px;"
            title="點擊回報 ${escapeHtml(bus.plate)} 擁擠度${srcShort ? `（${escapeHtml(srcShort)}）` : ''}"
          >
            <div class="moving-bus-icon">${window.Icons.svg('bus')}</div>
            <div class="moving-bus-bubble">
              <span class="mb-plate">${escapeHtml(bus.plate)}</span>
              <span class="mb-crowd">${crowd.icon} ${escapeHtml(crowd.shortLabel)}${crowd.source === 'esp32' ? ` (~${bus.occupancy}人)` : ''}</span>
            </div>
          </div>
        `;
      })
      .join('');

    const stopsRowsHtml = stopIds
      .map((sid, idx) => {
        const stop = stops[sid];
        const eta = window.BusSimulator.getStopEta(route.id, dir, idx);
        const isLast = idx === stopIds.length - 1;
        const isFavStop = window.AppStore.isStopRouteFavorite(route.id, sid, dir);
        const hasAlert = window.AppStore.hasAlert(route.id, sid, dir);

        const badgeCls = window.AppStore.getEtaBadgeClass(eta, isLast);
        const badgeText = isLast ? '終點站' : eta?.statusText || '--';
        const etaBadge = `<span class="${badgeCls}">${badgeText}</span>`;

        const isValidEtaForCrowd =
          !eta?.isPassed &&
          (window.BusSimulator.canShowCrowdingForEta
            ? window.BusSimulator.canShowCrowdingForEta(eta, isLast)
            : false);
        const busCrowd = isValidEtaForCrowd
          ? (window.BusSimulator.getEffectiveBusCrowd
              ? window.BusSimulator.getEffectiveBusCrowd(eta.bus, route)
              : window.BusSimulator.getCrowdingInfo(eta.bus.occupancy))
          : null;
        const busCrowdSrc =
          busCrowd && window.BusSimulator.getCrowdSourceShort
            ? window.BusSimulator.getCrowdSourceShort(busCrowd.source || eta.bus.crowdingSource, busCrowd.reportAt ?? eta.bus.reportAt)
            : '';

        return `
          <div class="timeline-stop-row" style="height: ${ROW_HEIGHT}px;" data-stop-idx="${idx}">
            <div class="tl-node-col">
              <div class="tl-dot ${eta?.isArriving ? 'dot-arriving' : ''}">
                <span>${idx + 1}</span>
              </div>
            </div>
            <div class="tl-content-col">
              <div class="tl-stop-main">
                <div>
                  <div class="tl-stop-name">${stop.name}</div>
                  <div class="tl-stop-sub">
                    ${
                      busCrowd
                        ? `<span class="crowd-mini ${busCrowd.colorClass}">${busCrowd.icon} 來車${busCrowd.shortLabel}${busCrowdSrc ? ` · ${busCrowdSrc}` : ''}</span>`
                        : `<span>${stop.area}</span>`
                    }
                    ${
                      eta?.betterNextBus
                        ? `<span class="smart-tip-inline">${window.Icons.svg('lightbulb')} 下一班 ${eta.betterNextBus.minutes} 分後 ${eta.betterNextBus.crowding.icon} ${eta.betterNextBus.crowding.shortLabel}</span>`
                        : ''
                    }
                  </div>
                </div>
                <div class="tl-right-actions">
                  ${etaBadge}
                  ${
                    !isLast
                      ? `<div class="tl-mini-btns">
                          <button class="mini-icon-btn ${isFavStop ? 'active' : ''}" data-fav-stop="${sid}" title="收藏此站牌">
                            ${window.Icons.svg(isFavStop ? 'star-filled' : 'star')}
                          </button>
                          <button class="mini-icon-btn ${hasAlert ? 'active-bell' : ''}" data-alert-stop="${sid}" title="到站前3分鐘提醒我">
                            ${window.Icons.svg('bell')}
                          </button>
                        </div>`
                      : ''
                  }
                </div>
              </div>
            </div>
          </div>
        `;
      })
      .join('');

    return `
      <div class="timeline-card">
        <div class="timeline-legend">
          <span>${window.Icons.dot('comfortable')} 有空位</span>
          <span>${window.Icons.dot('moderate')} 快滿座</span>
          <span>${window.Icons.dot('crowded')} 無座擁擠</span>
          <button class="btn-outline-xs" id="btnScrollToBus" title="捲動至最近行駛中車輛">${window.Icons.svg('target')} 定位公車位置</button>
        </div>
        <div class="timeline-canvas" id="timelineCanvas" style="height: ${totalHeight}px;">
          <div class="tl-rail-line" style="background: ${route.color}33;"></div>
          <div class="tl-buses-layer" id="tlBusesLayer">
            ${busMarkersHtml}
          </div>
          <div class="tl-stops-layer" id="tlStopsLayer">
            ${stopsRowsHtml}
          </div>
        </div>
      </div>
    `;
  }

  // 模式 B：真實地圖外殼（Leaflet + OpenStreetMap 與零依賴 SVG 屏東互動地圖雙備援）
  function renderMapShellHtml(route, dir) {
    return `
      <div class="map-card">
        <div class="map-toolbar">
          <div class="map-toolbar-left">
            <span class="live-dot-text">● 小公車依真實座標與方位角移動中</span>
          </div>
          <div class="map-toolbar-right">
            <button class="chip-btn compact ${localState.mapEngine === 'auto' ? 'active' : ''}" id="btnMapAuto">OSM 真實地圖</button>
            <button class="chip-btn compact ${localState.mapEngine === 'svg' ? 'active' : ''}" id="btnMapSvg">向量軌跡圖</button>
          </div>
        </div>
        <div id="busMapViewport" class="bus-map-viewport"></div>
        <div class="map-footer-note">
          ${window.Icons.svg('lightbulb')} 點擊地圖上的小公車可檢視車牌、擁擠度來源並進行回報。若處於無網環境將自動切換為內建屏東座標向量地圖。
        </div>
      </div>
    `;
  }

  function destroyLeafletIfNeeded() {
    if (localState.leafletMap) {
      localState.leafletMap.remove();
      localState.leafletMap = null;
      localState.leafletStopLayer = null;
      localState.leafletBusMarkers = {};
      localState.leafletStopMarkers = [];
    }
  }

  function initOrUpdateMap(container, route, dir) {
    const viewport = container.querySelector('#busMapViewport');
    if (!viewport) return;

    const useLeaflet = localState.mapEngine === 'auto' && typeof window.L !== 'undefined';

    if (useLeaflet) {
      initLeafletMap(viewport, route, dir);
    } else {
      destroyLeafletIfNeeded();
      renderSvgInteractiveMap(viewport, route, dir);
    }
  }

  function initLeafletMap(viewport, route, dir) {
    const stopIds = route.directions[dir].stops;
    const latLngs = stopIds.map((id) => [stops[id].lat, stops[id].lng]);

    if (!localState.leafletMap) {
      viewport.innerHTML = '';
      const map = window.L.map(viewport, { zoomControl: true }).fitBounds(latLngs, { padding: [32, 32] });

      const tileLayer = window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap',
        maxZoom: 18
      });

      let tileErrorCount = 0;
      tileLayer.on('tileerror', () => {
        tileErrorCount++;
        // 若無法連線外部圖磚（例如純離線環境），自動無縫切換為互動 SVG 地圖
        if (tileErrorCount >= 3 && localState.mapEngine === 'auto') {
          localState.mapEngine = 'svg';
          destroyLeafletIfNeeded();
          syncMapEngineToggleUi();
          renderSvgInteractiveMap(viewport, route, dir);
        }
      });
      tileLayer.addTo(map);

      // 先畫站牌連線作為初始骨架，再非同步抓取真實站序座標與道路 Shape（不先畫舊內插假站牌避免浮在路外）
      const fallbackLine = window.L.polyline(latLngs, {
        color: route.color,
        weight: 5,
        opacity: 0.45,
        dashArray: '6, 6'
      }).addTo(map);
      localState.leafletRouteLayer = fallbackLine;

      // 建立獨立站牌圖層，載入真實座標時先 clearLayers() 再重繪
      localState.leafletStopLayer = window.L.layerGroup().addTo(map);
      localState.leafletMap = map;

      // 並行載入真實站牌座標（優先於 pingtung-buses.js 舊估算座標）與真實道路軌跡
      loadAndRenderRealStops(map, route, dir, fallbackLine);
      loadAndRenderRouteShape(map, route, dir, fallbackLine);
    }

    updateLeafletBuses(route, dir);
  }

  const realStopsCache = new Map();

  function clearStopMarkers() {
    if (localState.leafletStopLayer) {
      localState.leafletStopLayer.clearLayers();
    }
    localState.leafletStopMarkers = [];
  }

  function createStopSquareIcon(seqNum, isHighlighted = false) {
    const label = String(seqNum);
    const w = label.length >= 3 ? 28 : label.length === 2 ? 24 : 20;
    const h = 20;
    return window.L.divIcon({
      className: 'custom-ebus-stop-icon',
      html: `<div class="ebus-stop-square${isHighlighted ? ' is-active' : ''}">${label}</div>`,
      iconSize: [w, h],
      iconAnchor: [w / 2, h / 2],
      popupAnchor: [0, -h / 2]
    });
  }

  function highlightTimelineStop(idx) {
    localState.highlightedStopIdx = idx;
    document.querySelectorAll('.timeline-stop-row.stop-highlighted').forEach((el) => {
      el.classList.remove('stop-highlighted');
    });
    const row = document.querySelector(`.timeline-stop-row[data-stop-idx="${idx}"]`);
    if (row) {
      row.classList.add('stop-highlighted');
      row.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }

  async function loadAndRenderRealStops(map, route, dir, fallbackLine) {
    if (window.location.protocol === 'file:') return;
    const tdxType = route.tdxType === 'InterCity' ? 'InterCity' : 'City';
    const queryRoute = route.parentRoute || route.number;
    const dirNum = dir === 'inbound' ? 1 : 0;
    const cacheKey = `${tdxType}:${queryRoute}`;

    let stopOfRoutes = realStopsCache.get(cacheKey);
    if (!stopOfRoutes) {
      try {
        const res = await fetch(
          `/api/tdx/route-stops?type=${encodeURIComponent(tdxType)}&route=${encodeURIComponent(queryRoute)}`
        );
        if (!res.ok) return;
        const json = await res.json();
        stopOfRoutes = Array.isArray(json.stopOfRoutes) ? json.stopOfRoutes : [];
        if (stopOfRoutes.length === 0) return;
        realStopsCache.set(cacheKey, stopOfRoutes);
      } catch {
        return;
      }
    }

    if (localState.leafletMap !== map) return;

    const target =
      stopOfRoutes.find((sr) => sr.SubRouteName?.Zh_tw === route.number && Number(sr.Direction) === dirNum) ||
      stopOfRoutes.find((sr) => Number(sr.Direction) === dirNum) ||
      stopOfRoutes[0];
    if (!target || !Array.isArray(target.Stops) || target.Stops.length === 0) return;

    // 強制依 StopSequence 由小到大排序，並只保留具備真實經緯度的站牌
    const sortedStops = target.Stops.slice()
      .sort((a, b) => Number(a?.StopSequence ?? 0) - Number(b?.StopSequence ?? 0))
      .filter((s) => Number.isFinite(Number(s?.StopPosition?.PositionLat)) && Number.isFinite(Number(s?.StopPosition?.PositionLon)));
    if (sortedStops.length === 0) return;

    // 同步回填真實座標至全域 stops，供公車定位與距離計算使用
    const localStopIds = route.directions[dir]?.stops || [];
    sortedStops.forEach((rs, idx) => {
      const lat = Number(rs.StopPosition.PositionLat);
      const lng = Number(rs.StopPosition.PositionLon);
      if (localStopIds[idx] && stops[localStopIds[idx]]) {
        stops[localStopIds[idx]].lat = lat;
        stops[localStopIds[idx]].lng = lng;
      }
    });

    // 先清空舊的站牌 Marker 圖層，再只用真實座標繪製屏東公車網風格藍色編號方塊
    clearStopMarkers();
    if (!localState.leafletStopLayer) {
      localState.leafletStopLayer = window.L.layerGroup().addTo(map);
    }

    const realLatLngs = [];
    sortedStops.forEach((rs, idx) => {
      const lat = Number(rs.StopPosition.PositionLat);
      const lng = Number(rs.StopPosition.PositionLon);
      const seqNum = Number(rs.StopSequence) || idx + 1;
      const sName = rs.StopName?.Zh_tw || '';
      const eta = window.BusSimulator.getStopEta(route.id, dir, idx);
      realLatLngs.push([lat, lng]);

      const marker = window.L.marker([lat, lng], {
        icon: createStopSquareIcon(seqNum, localState.highlightedStopIdx === idx),
        zIndexOffset: 100
      });
      marker.bindPopup(`<b>第 ${seqNum} 站｜${escapeHtml(sName)}</b><br/>預估到站：${escapeHtml(eta?.statusText || '--')}`);
      marker.on('click', () => {
        highlightTimelineStop(idx);
      });
      marker.addTo(localState.leafletStopLayer);
      localState.leafletStopMarkers[idx] = marker;
    });

    // 若尚未載入真實 Shape 道路軌跡，先更新備用虛線為真實排序後的站牌折線
    if (fallbackLine && localState.leafletRouteLayer === fallbackLine && map.hasLayer(fallbackLine) && realLatLngs.length >= 2) {
      fallbackLine.setLatLngs(realLatLngs);
      try {
        map.fitBounds(fallbackLine.getBounds(), { padding: [28, 28] });
      } catch {
        // ignore bounds error
      }
    }
  }

  // 解析 WKT LINESTRING / MULTILINESTRING（TDX 為「經度 緯度」，反轉成 Leaflet 所需 [緯度, 經度]）
  function parseWktToPolylines(wkt) {
    if (!wkt || typeof wkt !== 'string') return [];
    const lines = [];
    const trimmed = wkt.trim();
    const matchGroups = (str) =>
      str
        .split(',')
        .map((pair) => pair.trim().split(/\s+/).map(Number))
        .filter((p) => p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]))
        .map(([lng, lat]) => [lat, lng]);

    if (/^MULTILINESTRING/i.test(trimmed)) {
      const inner = trimmed.replace(/^MULTILINESTRING\s*\(\s*\(/i, '').replace(/\)\s*\)$/, '');
      inner.split(/\)\s*,\s*\(/).forEach((seg) => {
        const pts = matchGroups(seg);
        if (pts.length >= 2) lines.push(pts);
      });
    } else if (/^LINESTRING/i.test(trimmed)) {
      const inner = trimmed.replace(/^LINESTRING\s*\(/i, '').replace(/\)$/, '');
      const pts = matchGroups(inner);
      if (pts.length >= 2) lines.push(pts);
    }
    return lines;
  }

  const shapeCache = new Map();

  async function loadAndRenderRouteShape(map, route, dir, fallbackLine) {
    if (window.location.protocol === 'file:') return;
    const tdxType = route.tdxType === 'InterCity' ? 'InterCity' : 'City';
    const queryRoute = route.parentRoute || route.number;
    const dirNum = dir === 'inbound' ? '1' : '0';
    const cacheKey = `${tdxType}:${queryRoute}:${dirNum}`;

    let polylines = shapeCache.get(cacheKey);
    if (!polylines) {
      try {
        const res = await fetch(
          `/api/tdx/route-shape?type=${encodeURIComponent(tdxType)}&route=${encodeURIComponent(queryRoute)}&dir=${dirNum}`
        );
        if (!res.ok) return;
        const json = await res.json();
        const shapes = Array.isArray(json.shapes) ? json.shapes : [];
        const parsedCandidates = shapes
          .map((s) => ({
            subRoute: s.subRoute || '',
            direction: s.direction,
            polylines: parseWktToPolylines(s.geometry || '')
          }))
          .filter((c) => c.polylines.length > 0);
        if (parsedCandidates.length === 0) return;

        // 依子路線＋方向優先挑選；若有多段或未分方向，取點數最多或最吻合起終點者
        const sameSubAndDir = parsedCandidates.filter(
          (c) => c.subRoute === route.number && c.direction === Number(dirNum)
        );
        const sameDir = parsedCandidates.filter((c) => c.direction === Number(dirNum));
        const pool = sameSubAndDir.length > 0 ? sameSubAndDir : sameDir.length > 0 ? sameDir : parsedCandidates;

        const pointCount = (c) => c.polylines.reduce((sum, seg) => sum + seg.length, 0);
        pool.sort((a, b) => pointCount(b) - pointCount(a));
        polylines = pool[0].polylines;
        shapeCache.set(cacheKey, polylines);
      } catch {
        return;
      }
    }

    if (localState.leafletMap !== map) return;
    if (fallbackLine && map.hasLayer(fallbackLine)) {
      map.removeLayer(fallbackLine);
    }
    const group = window.L.featureGroup(
      polylines.map((pts) =>
        window.L.polyline(pts, {
          color: route.color,
          weight: 5,
          opacity: 0.9,
          lineJoin: 'round'
        })
      )
    ).addTo(map);
    localState.leafletRouteLayer = group;
    try {
      map.fitBounds(group.getBounds(), { padding: [28, 28] });
    } catch {
      // ignore bounds error
    }
  }

  function updateLeafletBuses(route, dir) {
    if (!localState.leafletMap || typeof window.L === 'undefined') return;
    const dirBuses = window.BusSimulator.getDisplayBuses(route.id, dir);
    const activeIds = new Set(dirBuses.map((b) => b.id));
    Object.keys(localState.leafletBusMarkers).forEach((bid) => {
      if (!activeIds.has(bid)) {
        localState.leafletMap.removeLayer(localState.leafletBusMarkers[bid]);
        delete localState.leafletBusMarkers[bid];
      }
    });

    dirBuses.forEach((bus) => {
      const crowd = window.BusSimulator.getCrowdingInfo(bus.occupancy);
      const accent =
        crowd.level === 'comfortable' ? '#10b981' : crowd.level === 'moderate' ? '#f59e0b' : '#ef4444';
      const angle = Math.round(Number(bus.angle) || 0);
      const html = `
        <div class="leaflet-bus-pin ${crowd.colorClass}" style="--bus-accent:${accent};">
          <div class="lbus-marker-wrap">
            <div class="lbus-pulse"></div>
            <div class="lbus-heading" style="transform: rotate(${angle}deg);">
              <span class="lbus-heading-arrow"></span>
            </div>
            <div class="lbus-circle">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
                <rect x="4" y="3" width="16" height="14" rx="3.5" fill="${accent}"/>
                <rect x="6" y="5.5" width="12" height="5.5" rx="1.2" fill="#ffffff" fill-opacity="0.92"/>
                <circle cx="8" cy="14" r="1.2" fill="#ffffff"/>
                <circle cx="16" cy="14" r="1.2" fill="#ffffff"/>
                <rect x="6.2" y="17" width="2.8" height="2.6" rx="1" fill="${accent}"/>
                <rect x="15" y="17" width="2.8" height="2.6" rx="1" fill="${accent}"/>
                <rect x="9.5" y="3.8" width="5" height="1" rx="0.5" fill="#ffffff" fill-opacity="0.7"/>
              </svg>
            </div>
          </div>
        </div>
      `;
      const icon = window.L.divIcon({
        className: 'custom-leaflet-bus-icon',
        html,
        iconSize: [36, 36],
        iconAnchor: [18, 18]
      });

      if (localState.leafletBusMarkers[bus.id]) {
        localState.leafletBusMarkers[bus.id].setLatLng([bus.lat, bus.lng]);
        localState.leafletBusMarkers[bus.id].setIcon(icon);
        localState.leafletBusMarkers[bus.id].setTooltipContent(bus.plate);
      } else {
        const m = window.L.marker([bus.lat, bus.lng], { icon, zIndexOffset: 500 }).addTo(localState.leafletMap);
        m.bindTooltip(bus.plate, { direction: 'top', offset: [0, -18] });
        m.on('click', () => window.AppStore.openReportModal(bus.id));
        localState.leafletBusMarkers[bus.id] = m;
      }
    });
  }

  // 零依賴內建屏東座標投影 SVG 互動地圖（保障任何網路/離線環境都能看到移動中的小公車！）
  function renderSvgInteractiveMap(viewport, route, dir) {
    const stopIds = route.directions[dir].stops;
    const pts = stopIds.map((id) => stops[id]);

    const lats = pts.map((p) => p.lat);
    const lngs = pts.map((p) => p.lng);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);
    const padLat = Math.max(0.008, (maxLat - minLat) * 0.2);
    const padLng = Math.max(0.008, (maxLng - minLng) * 0.2);

    const W = 680;
    const H = 400;

    const project = (lat, lng) => {
      const x = ((lng - (minLng - padLng)) / (maxLng - minLng + 2 * padLng)) * (W - 80) + 40;
      const y = H - (((lat - (minLat - padLat)) / (maxLat - minLat + 2 * padLat)) * (H - 70) + 35);
      return { x, y };
    };

    const polyPoints = pts
      .map((p) => {
        const xy = project(p.lat, p.lng);
        return `${xy.x.toFixed(1)},${xy.y.toFixed(1)}`;
      })
      .join(' ');

    const dirBuses = window.BusSimulator.state.buses.filter((b) => b.routeId === route.id && b.dir === dir);

    viewport.innerHTML = `
      <div class="svg-map-wrap">
        <svg viewBox="0 0 ${W} ${H}" class="svg-route-map" id="svgRouteMap">
          <defs>
            <pattern id="gridPattern" width="34" height="34" patternUnits="userSpaceOnUse">
              <path d="M 34 0 L 0 0 0 34" fill="none" stroke="rgba(0,119,182,0.09)" stroke-width="1"/>
            </pattern>
          </defs>
          <rect width="${W}" height="${H}" fill="url(#gridPattern)" rx="14"/>
          <text x="16" y="24" class="svg-map-watermark">屏東公車地理座標即時圖（${route.number} 路 ${route.directions[dir].label}）</text>

          <!-- 路線外框與主線 -->
          <polyline points="${polyPoints}" fill="none" stroke="${route.color}33" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/>
          <polyline points="${polyPoints}" fill="none" stroke="${route.color}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>

          <!-- 站牌點位（繪製全路線所有站牌；多站路線僅標示起訖與關鍵樞紐站名，避免重疊，點擊站點可查看站名） -->
          ${(() => {
            const placedBoxes = [];
            const candidates = [
              { dx: 0, dy: -16 },
              { dx: 0, dy: 22 },
              { dx: -44, dy: -14 },
              { dx: 44, dy: -14 },
              { dx: -44, dy: 22 },
              { dx: 44, dy: 22 },
              { dx: 0, dy: -34 },
              { dx: 0, dy: 40 },
              { dx: -68, dy: 4 },
              { dx: 68, dy: 4 }
            ];
            const labelStep = pts.length > 40 ? Math.ceil(pts.length / 8) : pts.length > 14 ? Math.ceil(pts.length / 9) : 1;

            return pts
              .map((s, idx) => {
                const xy = project(s.lat, s.lng);
                const shortName = `${idx + 1}. ${s.name.replace(/\(.*\)/, '')}`;
                const isFirstOrLast = idx === 0 || idx === pts.length - 1;
                const shouldLabel = isFirstOrLast || idx % labelStep === 0;
                const eta = window.BusSimulator.getStopEta(route.id, dir, idx);

                let labelHtml = '';
                if (shouldLabel) {
                  const boxW = shortName.length * 9.5 + 10;
                  const boxH = 16;
                  let chosen = null;
                  for (const cand of candidates) {
                    const cx = Math.min(Math.max(xy.x + cand.dx, boxW / 2 + 6), W - boxW / 2 - 6);
                    const cy = Math.min(Math.max(xy.y + cand.dy, 18), H - 10);
                    const rect = { x1: cx - boxW / 2 - 2, y1: cy - 12, x2: cx + boxW / 2 + 2, y2: cy + 4 };
                    const collides = placedBoxes.some(
                      (b) => !(rect.x2 < b.x1 || rect.x1 > b.x2 || rect.y2 < b.y1 || rect.y1 > b.y2)
                    );
                    if (!collides) {
                      chosen = { dx: cx - xy.x, dy: cy - xy.y };
                      placedBoxes.push(rect);
                      break;
                    }
                  }
                  if (chosen) {
                    const lx = xy.x + chosen.dx;
                    const ly = xy.y + chosen.dy;
                    const needsLeader = Math.hypot(chosen.dx, chosen.dy) > 26;
                    labelHtml = `
                      ${needsLeader ? `<line x1="${xy.x}" y1="${xy.y}" x2="${lx}" y2="${ly - 4}" stroke="${route.color}66" stroke-width="1" stroke-dasharray="2,2"/>` : ''}
                      <rect x="${lx - boxW / 2}" y="${ly - 11}" width="${boxW}" height="${boxH}" rx="4" fill="rgba(255,255,255,0.92)" stroke="rgba(15,23,42,0.14)" stroke-width="0.7"/>
                      <text x="${lx}" y="${ly}" text-anchor="middle" class="svg-stop-label">${shortName}</text>
                    `;
                  }
                }

                const dotR = isFirstOrLast ? 6 : pts.length > 30 ? 3.5 : 4.8;
                return `
                  <g class="svg-stop-node" data-svg-stop-info="${idx + 1}. ${escapeHtml(s.name)}（預估：${eta?.statusText || '--'}）" style="cursor:pointer;">
                    <circle cx="${xy.x}" cy="${xy.y}" r="${dotR}" fill="#ffffff" stroke="${route.color}" stroke-width="${pts.length > 30 ? 2 : 2.6}">
                      <title>${idx + 1}. ${escapeHtml(s.name)} (${eta?.statusText || '--'})</title>
                    </circle>
                    ${labelHtml}
                  </g>
                `;
              })
              .join('');
          })()}

          <!-- 移動中的小公車群組 -->
          <g id="svgBusesLayer">
            ${dirBuses
              .map((bus) => {
                const xy = project(bus.lat, bus.lng);
                const crowd = window.BusSimulator.getCrowdingInfo(bus.occupancy);
                const fill =
                  crowd.level === 'comfortable' ? '#16a34a' : crowd.level === 'moderate' ? '#d97706' : '#dc2626';
                return `
                  <g class="svg-bus-marker" data-svg-bus="${bus.id}" transform="translate(${xy.x.toFixed(1)}, ${xy.y.toFixed(1)})" style="cursor:pointer;">
                    <circle r="18" fill="${fill}22" stroke="${fill}" stroke-width="2">
                      <animate attributeName="r" values="16;22;16" dur="2s" repeatCount="indefinite"/>
                    </circle>
                    <g transform="rotate(${Math.round(bus.angle)})">
                      <polygon points="0,-16 6,-6 -6,-6" fill="${fill}"/>
                    </g>
                    <rect x="-14" y="-11" width="28" height="22" rx="6" fill="${fill}" stroke="#ffffff" stroke-width="2"/>
                    <text x="0" y="4" text-anchor="middle" font-size="12" fill="#fff">🚌</text>
                    <rect x="-34" y="15" width="68" height="17" rx="8" fill="#0f172a" opacity="0.86"/>
                    <text x="0" y="27" text-anchor="middle" font-size="9.5" fill="#fff" font-weight="600">${bus.plate} ${crowd.icon}</text>
                  </g>
                `;
              })
              .join('')}
          </g>
        </svg>
      </div>
    `;

    viewport.querySelectorAll('[data-svg-bus]').forEach((el) => {
      el.addEventListener('click', () => window.AppStore.openReportModal(el.dataset.svgBus));
    });

    viewport.querySelectorAll('[data-svg-stop-info]').forEach((el) => {
      el.addEventListener('click', () => window.AppStore.showToast(`${el.dataset.svgStopInfo}`, 2600));
    });
  }

  function syncMapEngineToggleUi() {
    const btnAuto = document.querySelector('#btnMapAuto');
    const btnSvg = document.querySelector('#btnMapSvg');
    if (btnAuto) btnAuto.classList.toggle('active', localState.mapEngine === 'auto');
    if (btnSvg) btnSvg.classList.toggle('active', localState.mapEngine === 'svg');
  }

  function bindDetailEvents(container, route) {
    window.BusSimulator.selectActiveDetailRoute(route);
    const backBtn = container.querySelector('#backToRouteListBtn');
    if (backBtn) {
      backBtn.addEventListener('click', () => {
        if (localState.returnToTab) {
          const targetTab = localState.returnToTab;
          localState.returnToTab = null;
          window.AppStore.setTab(targetTab, { restoreScroll: true });
          return;
        }
        localState.showListMode = true;
        render(container);
      });
    }

    const favBtn = container.querySelector('#toggleDetailRouteFavBtn');
    if (favBtn) {
      favBtn.addEventListener('click', () => {
        const added = window.AppStore.toggleFavoriteRoute(route.id);
        favBtn.classList.toggle('is-fav', added);
        favBtn.innerHTML = added ? `${window.Icons.svg('star-filled')} 已收藏` : `${window.Icons.svg('star')} 收藏`;
        window.AppStore.showToast(added ? `已收藏 ${route.number} 路` : `已取消收藏 ${route.number} 路`);
      });
    }

    const ttBtn = container.querySelector('#openTimetableBtn');
    if (ttBtn) {
      ttBtn.addEventListener('click', () => {
        window.AppStore.openTimetableModal(route.id);
      });
    }

    container.querySelectorAll('#dirToggleGroup .seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        localState.selectedDir = btn.dataset.dir;
        destroyLeafletIfNeeded();
        render(container);
      });
    });

    container.querySelectorAll('#visualModeGroup .seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        localState.visualMode = btn.dataset.mode;
        destroyLeafletIfNeeded();
        render(container);
      });
    });

    const btnAuto = container.querySelector('#btnMapAuto');
    const btnSvg = container.querySelector('#btnMapSvg');
    if (btnAuto) {
      btnAuto.addEventListener('click', () => {
        localState.mapEngine = 'auto';
        syncMapEngineToggleUi();
        destroyLeafletIfNeeded();
        initOrUpdateMap(container, route, localState.selectedDir);
      });
    }
    if (btnSvg) {
      btnSvg.addEventListener('click', () => {
        localState.mapEngine = 'svg';
        syncMapEngineToggleUi();
        destroyLeafletIfNeeded();
        initOrUpdateMap(container, route, localState.selectedDir);
      });
    }

    const scrollBtn = container.querySelector('#btnScrollToBus');
    if (scrollBtn) {
      scrollBtn.addEventListener('click', () => {
        const firstBus = container.querySelector('.timeline-moving-bus');
        if (firstBus) {
          firstBus.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } else {
          window.AppStore.showToast('目前此方向暫無行駛中車輛');
        }
      });
    }

    bindDynamicBusClicks(container, route);
  }

  function bindDynamicBusClicks(container, route) {
    container.querySelectorAll('[data-report-bus], .timeline-moving-bus[data-bus-id]').forEach((el) => {
      el.addEventListener('click', () => {
        const busId = el.dataset.reportBus || el.dataset.busId;
        window.AppStore.openReportModal(busId);
      });
    });

    container.querySelectorAll('[data-fav-stop]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sid = btn.dataset.favStop;
        const added = window.AppStore.toggleFavoriteStopRoute(route.id, sid, localState.selectedDir);
        btn.classList.toggle('active', added);
        btn.innerHTML = window.Icons.svg(added ? 'star-filled' : 'star');
        window.AppStore.showToast(
          added ? `已收藏「${stops[sid].name} - ${route.number}路」` : `已取消收藏此站牌`
        );
      });
    });

    container.querySelectorAll('[data-alert-stop]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sid = btn.dataset.alertStop;
        const active = window.AppStore.toggleAlert(route.id, sid, localState.selectedDir);
        btn.classList.toggle('active-bell', active);
        btn.innerHTML = window.Icons.svg('bell');
        window.AppStore.showToast(
          active ? `已開啟「${stops[sid].name}」進站前 3 分鐘提醒` : `已取消到站提醒`
        );
      });
    });
  }

  // 即時局部刷新（500ms tick 呼叫）：只更新車輛位置與到站時間，不重建輸入框與頁面捲動位置
  function updateLive(container) {
    if (localState.showListMode) {
      // 極簡靜態清單模式：不做即時 DOM 更新，避免浪費資源或閃出動態標籤
      return;
    }

    const route = window.BusSimulator.getRouteById(localState.selectedRouteId);
    if (!route) return;
    const dir = localState.selectedDir;
    const dirBuses = window.BusSimulator.getDisplayBuses(route.id, dir);

    const strip = container.querySelector('#activeBusesStrip');
    if (strip) {
      strip.innerHTML = renderActiveBusesStripHtml(dirBuses, route);
      strip.querySelector('#detailRetryLiveBtn')?.addEventListener('click', () => {
        window.BusSimulator.fetchSingleRouteLive(route.number, route.tdxType || 'City');
      });
      strip.querySelectorAll('[data-report-bus]').forEach((el) => {
        el.addEventListener('click', () => window.AppStore.openReportModal(el.dataset.reportBus));
      });
    }

    if (localState.visualMode === 'timeline') {
      const ROW_HEIGHT = 76;
      const stopIds = route.directions[dir].stops;
      const totalHeight = stopIds.length * ROW_HEIGHT;
      const busesLayer = container.querySelector('#tlBusesLayer');
      if (busesLayer) {
        const existingEls = Array.from(busesLayer.querySelectorAll('.timeline-moving-bus'));
        const existingIds = existingEls.map((el) => el.dataset.busId).join('|');
        const nextIds = dirBuses.map((b) => b.id).join('|');

        if (existingIds === nextIds && existingEls.length > 0) {
          dirBuses.forEach((bus, i) => {
            const el = existingEls[i];
            const crowd = window.BusSimulator.getEffectiveBusCrowd
              ? window.BusSimulator.getEffectiveBusCrowd(bus, route)
              : window.BusSimulator.getCrowdingInfo(bus.occupancy);
            const topPx = 24 + bus.progress * ROW_HEIGHT;
            const pctFromTop = Math.min(Math.max(topPx, 10), totalHeight - 36);
            el.className = 'timeline-moving-bus';
            el.setAttribute('data-crowd', crowd.level);
            el.style.top = `${pctFromTop}px`;
            const crowdSpan = el.querySelector('.mb-crowd');
            if (crowdSpan) crowdSpan.innerHTML = `${crowd.icon} ${escapeHtml(crowd.shortLabel)}${crowd.source === 'esp32' ? ` (~${bus.occupancy}人)` : ''}`;
          });
        } else {
          busesLayer.innerHTML = dirBuses
            .map((bus) => {
              const crowd = window.BusSimulator.getCrowdingInfo(bus.occupancy);
              const topPx = 24 + bus.progress * ROW_HEIGHT;
              const pctFromTop = Math.min(Math.max(topPx, 10), totalHeight - 36);
              return `
                <div class="timeline-moving-bus" data-crowd="${crowd.level}" data-bus-id="${bus.id}" style="top: ${pctFromTop}px;">
                  <div class="moving-bus-icon">${window.Icons.svg('bus')}</div>
                  <div class="moving-bus-bubble">
                    <span class="mb-plate">${escapeHtml(bus.plate)}</span>
                    <span class="mb-crowd">${crowd.icon} ${escapeHtml(crowd.shortLabel)}${bus.crowdingSource === 'esp32' ? ` (~${bus.occupancy}人)` : ''}</span>
                  </div>
                </div>
              `;
            })
            .join('');
          busesLayer.querySelectorAll('[data-bus-id]').forEach((el) => {
            el.addEventListener('click', () => window.AppStore.openReportModal(el.dataset.busId));
          });
        }
      }

      // 更新每站預估時間與擁擠標籤（無效狀態自動隱藏「來車有座位」）
      stopIds.forEach((sid, idx) => {
        const row = container.querySelector(`.timeline-stop-row[data-stop-idx="${idx}"]`);
        if (!row || idx === stopIds.length - 1) return;
        const eta = window.BusSimulator.getStopEta(route.id, dir, idx);
        const badgeEl = row.querySelector('.eta-badge');
        if (badgeEl && eta) {
          badgeEl.className = window.AppStore.getEtaBadgeClass(eta, false);
          badgeEl.textContent = eta.statusText || '--';
        }
        const subEl = row.querySelector('.tl-stop-sub');
        if (subEl && eta) {
          const isValidCrowd =
            !eta.isPassed &&
            (window.BusSimulator.canShowCrowdingForEta
              ? window.BusSimulator.canShowCrowdingForEta(eta, false)
              : false);
          const busCrowd = isValidCrowd
            ? (window.BusSimulator.getEffectiveBusCrowd
                ? window.BusSimulator.getEffectiveBusCrowd(eta.bus, route)
                : window.BusSimulator.getCrowdingInfo(eta.bus.occupancy))
            : null;
          const busCrowdSrc =
            busCrowd && window.BusSimulator.getCrowdSourceShort
              ? window.BusSimulator.getCrowdSourceShort(busCrowd.source || eta.bus.crowdingSource, busCrowd.reportAt ?? eta.bus.reportAt)
              : '';
          const stopObj = stops[sid];
          subEl.innerHTML = `
            ${
              busCrowd
                ? `<span class="crowd-mini ${busCrowd.colorClass}">${busCrowd.icon} 來車${busCrowd.shortLabel}${busCrowdSrc ? ` · ${busCrowdSrc}` : ''}</span>`
                : `<span>${stopObj ? stopObj.area : ''}</span>`
            }
            ${
              eta.betterNextBus
                ? `<span class="smart-tip-inline">${window.Icons.svg('lightbulb')} 下一班 ${eta.betterNextBus.minutes} 分後 ${eta.betterNextBus.crowding.icon} ${eta.betterNextBus.crowding.shortLabel}</span>`
                : ''
            }
          `;
        }
      });
    } else if (localState.visualMode === 'map') {
      const viewport = container.querySelector('#busMapViewport');
      if (!viewport) return;
      if (localState.mapEngine === 'auto' && localState.leafletMap) {
        updateLeafletBuses(route, dir);
      } else {
        renderSvgInteractiveMap(viewport, route, dir);
      }
    }
  }

  function openRoute(routeId, dir = 'outbound', returnToTab = null) {
    recordRecentRoute(routeId);
    localState.selectedRouteId = routeId;
    localState.selectedDir = dir;
    localState.returnToTab = returnToTab || null;
    localState.showListMode = false;
  }

  function showAllRoutes() {
    localState.returnToTab = null;
    localState.showListMode = true;
  }

  function setQuery(q) {
    localState.query = String(q || '');
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  return { render, updateLive, openRoute, showAllRoutes, setQuery };
})();
