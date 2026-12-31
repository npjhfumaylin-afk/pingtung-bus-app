/**
 * 功能 1：起訖點路線規劃（直達車＋一次轉乘演算法、票價計算、總預估到達時間與擁擠度比較）
 * 對應對話 MVP 第四階段
 */

window.PlannerView = (() => {
  const { stops } = window.PINGTUNG_DATA;

  const RECENT_TRIPS_KEY = 'ptbus_recent_trips_v1';
  const MAX_RECENT_TRIPS = 5;

  function getTripDedupeKey(fromId, toId, fallbackLabel = '') {
    const norm = window.RoutePlanner?.normalizeStopName || ((s) => String(s || '').trim());
    const fStop = stops[fromId];
    const tStop = stops[toId];
    if (fStop && tStop) {
      return `${norm(fStop.name)}->${norm(tStop.name)}`;
    }
    const parts = String(fallbackLabel || '').split('→').map((p) => norm(p));
    if (parts.length === 2 && parts[0] && parts[1]) {
      return `${parts[0]}->${parts[1]}`;
    }
    return `${fromId}->${toId}`;
  }

  function loadRecentTrips() {
    try {
      const raw = localStorage.getItem(RECENT_TRIPS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed)) return [];
      const seen = new Set();
      const deduped = [];
      for (const item of parsed) {
        if (!item || !item.from || !item.to) continue;
        const key = getTripDedupeKey(item.from, item.to, item.label);
        if (seen.has(key)) continue;
        seen.add(key);
        deduped.push(item);
        if (deduped.length >= MAX_RECENT_TRIPS) break;
      }
      return deduped;
    } catch {
      return [];
    }
  }

  function recordRecentTrip(fromId, toId) {
    if (!fromId || !toId || fromId === toId) return;
    const fStop = stops[fromId];
    const tStop = stops[toId];
    if (!fStop || !tStop) return;
    const norm = window.RoutePlanner?.stripAuxSuffix || ((s) => String(s || '').trim());
    const fName = norm(fStop.name) || fStop.name;
    const tName = norm(tStop.name) || tStop.name;
    const key = getTripDedupeKey(fromId, toId, `${fName} → ${tName}`);
    const list = loadRecentTrips().filter((x) => getTripDedupeKey(x.from, x.to, x.label) !== key);
    list.unshift({
      from: fromId,
      to: toId,
      label: `${fName} → ${tName}`
    });
    try {
      localStorage.setItem(RECENT_TRIPS_KEY, JSON.stringify(list.slice(0, MAX_RECENT_TRIPS)));
    } catch {
      // ignore storage errors
    }
  }

  function clearRecentTrips() {
    try {
      localStorage.removeItem(RECENT_TRIPS_KEY);
    } catch {
      // ignore storage errors
    }
  }

  function renderRecentTripsHtml() {
    const recents = loadRecentTrips().filter((t) => t && stops[t.from] && stops[t.to]);
    if (recents.length === 0) return '';
    return `
      <div class="recent-history-bar" id="recentTripsBar">
        <div class="recent-history-head">
          <span class="recent-history-title">最近查詢</span>
          <button type="button" class="recent-clear-link" id="clearRecentTripsBtn">清除紀錄</button>
        </div>
        <div class="recent-history-chips">
          ${recents
            .map(
              (t, i) => `<button type="button" class="recent-chip" data-recent-trip-idx="${i}">${escapeAttr(t.label)}</button>`
            )
            .join('')}
        </div>
      </div>
    `;
  }

  const DEFAULT_VISIBLE_TRANSFERS = 6;

  const localState = {
    originId: '',
    destId: '',
    fareMode: 'full', // 'full' 全票 | 'half' 半票/敬老愛心
    showTransfers: false,
    visibleTransferCount: DEFAULT_VISIBLE_TRANSFERS,
    expandedEtaKeys: {},
    etaStates: {} // key -> { status: 'loading'|'ok'|'error', slow: false, fetchedAt: '', reqId: 0 }
  };

  let currentPlanMap = new Map();
  let etaReqSeq = 0;
  let searchSeq = 0;

  function resetCardEtaStates() {
    localState.expandedEtaKeys = {};
    localState.etaStates = {};
    localState.showTransfers = false;
    localState.visibleTransferCount = DEFAULT_VISIBLE_TRANSFERS;
  }

  function formatNowHHMM() {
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
  }

  function getCardSegments(item) {
    if (!item) return [];
    if (item.type === 'direct') {
      return [
        {
          label: `${item.route.number} 路`,
          route: item.route,
          dir: item.dir,
          fromIdx: item.fromIdx,
          fromStop: item.fromStop
        }
      ];
    }
    if (item.type === 'transfer') {
      return [
        {
          label: `第1段 ${item.leg1.route.number} 路`,
          route: item.leg1.route,
          dir: item.leg1.dir,
          fromIdx: item.leg1.fromIdx,
          fromStop: item.leg1.fromStop
        },
        {
          label: `第2段 ${item.leg2.route.number} 路`,
          route: item.leg2.route,
          dir: item.leg2.dir,
          fromIdx: item.leg2.fromIdx,
          fromStop: item.leg2.fromStop
        }
      ];
    }
    return [];
  }

  function renderInlineEtaPanelHtml(item) {
    const key = item.id;
    if (!localState.expandedEtaKeys[key]) return '';
    const st = localState.etaStates[key];
    if (!st || st.status === 'loading') {
      const msg = st?.slow ? '連線較慢，請再稍等一下…' : '到站查詢中，請稍等…';
      return `
        <div class="planner-inline-eta-panel" data-eta-panel-key="${escapeAttr(key)}">
          <div class="inline-loading-note" role="status">
            <span class="inline-spinner" aria-hidden="true"></span>${msg}
          </div>
          <div class="planner-eta-skel" aria-hidden="true">
            <span class="skel-block skel-line sm skel-w-60"></span>
            <span class="skel-block skel-line sm skel-w-40"></span>
          </div>
        </div>
      `;
    }
    if (st.status === 'error') {
      return `
        <div class="planner-inline-eta-panel is-error" data-eta-panel-key="${escapeAttr(key)}">
          <div class="planner-eta-error-row">
            <span class="planner-eta-error-text">暫未取得即時到站</span>
            <button type="button" class="loading-retry-btn" data-eta-action="retry" data-eta-target-key="${escapeAttr(key)}">重試</button>
          </div>
        </div>
      `;
    }

    const segments = getCardSegments(item);
    const segRowsHtml = segments
      .map((seg) => {
        const eta = window.BusSimulator.getStopEta(seg.route.id, seg.dir, seg.fromIdx);
        const badgeCls = window.AppStore.getEtaBadgeClass(eta, false);
        const statusText = eta?.statusText || '暫無資料';
        const canCrowd = window.BusSimulator.canShowCrowdingForEta
          ? window.BusSimulator.canShowCrowdingForEta(eta, false)
          : false;
        const crowd = canCrowd
          ? (window.BusSimulator.getEffectiveBusCrowd
              ? window.BusSimulator.getEffectiveBusCrowd(eta.bus, seg.route)
              : window.BusSimulator.getCrowdingInfo(eta.bus.occupancy))
          : null;
        const crowdSrcShort =
          crowd && window.BusSimulator.getCrowdSourceShort
            ? window.BusSimulator.getCrowdSourceShort(crowd.source || eta.bus.crowdingSource, crowd.reportAt ?? eta.bus.reportAt)
            : '';
        const plateText = canCrowd && eta?.bus?.plate ? eta.bus.plate : '';

        return `
          <div class="planner-eta-seg">
            <div class="planner-eta-seg-left">
              <div class="planner-eta-seg-title">
                <span class="planner-eta-seg-route">${escapeAttr(seg.label)}</span>
                <span class="planner-eta-seg-stop">｜${escapeAttr(seg.fromStop?.name || '')}</span>
              </div>
              ${
                crowd
                  ? `<div class="planner-eta-seg-meta">
                      <span class="crowd-mini ${crowd.colorClass}">${crowd.icon} ${escapeAttr(crowd.shortLabel)}</span>
                      ${crowdSrcShort ? `<span class="plate-tag">${escapeAttr(crowdSrcShort)}</span>` : ''}
                      ${plateText ? `<span class="plate-tag">${escapeAttr(plateText)}</span>` : ''}
                    </div>`
                  : ''
              }
            </div>
            <span class="${badgeCls}">${escapeAttr(statusText)}</span>
          </div>
        `;
      })
      .join('');

    return `
      <div class="planner-inline-eta-panel is-ready" data-eta-panel-key="${escapeAttr(key)}">
        <div class="planner-eta-head">
          <span class="planner-eta-time">${window.Icons.svg('clock')} 即時到站${st.fetchedAt ? `（${escapeAttr(st.fetchedAt)}）` : ''}</span>
          <button type="button" class="planner-eta-refresh" data-eta-action="refresh" data-eta-target-key="${escapeAttr(key)}" title="更新此方案到站時間" aria-label="更新到站時間">
            ${window.Icons.svg('refresh-cw')} <span>更新</span>
          </button>
        </div>
        <div class="planner-eta-segs">${segRowsHtml}</div>
      </div>
    `;
  }

  function patchInlinePanelDom(container, key) {
    const item = currentPlanMap.get(key);
    if (!item) return;
    const cardEl = Array.from(container.querySelectorAll('.itinerary-card[data-card-key]')).find(
      (el) => el.dataset.cardKey === key
    );
    if (!cardEl) return;

    const btn = cardEl.querySelector('[data-check-eta-key]');
    const isExpanded = Boolean(localState.expandedEtaKeys[key]);
    if (btn) {
      btn.classList.toggle('is-active', isExpanded);
      btn.innerHTML = `${window.Icons.svg('clock')} <span>${isExpanded ? '收合到站' : '查到站'}</span>`;
    }

    const oldPanel = cardEl.querySelector('.planner-inline-eta-panel');
    if (oldPanel) oldPanel.remove();

    if (isExpanded) {
      cardEl.insertAdjacentHTML('beforeend', renderInlineEtaPanelHtml(item));
      const newPanel = cardEl.querySelector('.planner-inline-eta-panel');
      if (newPanel) bindInlinePanelEvents(container, newPanel);
    }
  }

  function queryCardLiveEta(container, key) {
    const item = currentPlanMap.get(key);
    if (!item) return;
    const segments = getCardSegments(item);
    if (segments.length === 0) return;

    const reqId = ++etaReqSeq;
    localState.expandedEtaKeys[key] = true;
    localState.etaStates[key] = { status: 'loading', slow: false, fetchedAt: '', reqId };
    patchInlinePanelDom(container, key);

    let finished = false;
    const slowTimer = setTimeout(() => {
      if (finished) return;
      const cur = localState.etaStates[key];
      if (!cur || cur.reqId !== reqId) return;
      cur.slow = true;
      patchInlinePanelDom(container, key);
    }, 4000);

    const hardTimer = setTimeout(() => {
      if (finished) return;
      finished = true;
      clearTimeout(slowTimer);
      const cur = localState.etaStates[key];
      if (!cur || cur.reqId !== reqId) return;
      localState.etaStates[key] = { status: 'error', slow: false, fetchedAt: '', reqId };
      patchInlinePanelDom(container, key);
    }, 14500);

    // 僅查詢本方案涉及的 1 條（或轉乘 2 段）路線，去重複
    const uniqueRoutes = [];
    const seenNums = new Set();
    segments.forEach((seg) => {
      if (!seg.route || !seg.route.number || seenNums.has(seg.route.number)) return;
      seenNums.add(seg.route.number);
      uniqueRoutes.push(seg.route);
    });

    Promise.allSettled(
      uniqueRoutes.map((r) => window.BusSimulator.fetchSingleRouteLive(r.number, r.tdxType || 'City'))
    ).then((results) => {
      if (finished) return;
      finished = true;
      clearTimeout(slowTimer);
      clearTimeout(hardTimer);
      const cur = localState.etaStates[key];
      if (!cur || cur.reqId !== reqId) return;
      const anyOk = results.some((res) => res.status === 'fulfilled' && res.value && res.value.ok);
      if (!anyOk) {
        localState.etaStates[key] = { status: 'error', slow: false, fetchedAt: '', reqId };
      } else {
        localState.etaStates[key] = { status: 'ok', slow: false, fetchedAt: formatNowHHMM(), reqId };
      }
      patchInlinePanelDom(container, key);
    });
  }

  let cachedStopsList = null;
  let cachedStopsCount = -1;
  const MAX_SUGGEST_ITEMS = 15;

  const popularTrips = [
    { label: '屏東車站 → 屏科大', from: 'PT_STATION', to: 'NPUST_BIO' },
    { label: '屏東公園 → 屏科大', from: 'PT_PARK', to: 'NPUST_GATE' },
    { label: '屏東車站 → 墾丁小灣', from: 'PT_STATION', to: 'XIAOWAN' },
    { label: '勝利星村 → 萬丹', from: 'VICTORY_STAR', to: 'WANDAN' },
    { label: '屏東總圖 → 三地門', from: 'PT_LIBRARY', to: 'SANDIMEN_TOWN' }
  ];

  function getDeduplicatedStopsList() {
    const rawCount = Object.keys(stops).length;
    if (cachedStopsList && cachedStopsCount === rawCount) return cachedStopsList;

    // 優先使用 RoutePlanner 依座標/鄰站聚落分離後的站點清單，防止同名異站（如兩個「和興」）被合併成同一選項
    if (window.RoutePlanner?.getStopOptions) {
      cachedStopsList = window.RoutePlanner.getStopOptions();
      cachedStopsCount = rawCount;
      return cachedStopsList;
    }

    const normFn = window.RoutePlanner.normalizeStopName || ((s) => String(s || '').trim());
    const inferArea = window.RoutePlanner.inferTownship || ((s) => s?.area || '屏東縣');
    const byNorm = new Map();
    Object.values(stops).forEach((s) => {
      if (!s || !s.name) return;
      const key = normFn(s.name);
      if (!key) return;
      const area = inferArea(s);
      const entry = {
        id: s.id,
        name: s.name,
        area,
        label: `[${area}] ${s.name}`,
        searchKey: `${s.name} ${area}`.toLowerCase()
      };
      const existing = byNorm.get(key);
      if (!existing || (String(existing.id).startsWith('IDX_') && !String(s.id).startsWith('IDX_'))) {
        byNorm.set(key, entry);
      }
    });
    cachedStopsList = Array.from(byNorm.values()).sort((a, b) => {
      const areaCmp = String(a.area).localeCompare(String(b.area), 'zh-TW');
      if (areaCmp !== 0) return areaCmp;
      return String(a.name).localeCompare(String(b.name), 'zh-TW');
    });
    cachedStopsCount = rawCount;
    return cachedStopsList;
  }

  function getStopDisplayLabel(stopId) {
    const list = getDeduplicatedStopsList();
    const hit = list.find((item) => item.id === stopId);
    if (hit) return hit.label;
    const s = stops[stopId];
    if (!s) return '';
    const inferArea = window.RoutePlanner.inferTownship || ((x) => x?.area || '屏東縣');
    return `[${inferArea(s)}] ${s.name}`;
  }

  function escapeAttr(str) {
    return String(str || '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  const POPULAR_STOP_NAMES = [
    '屏東轉運站',
    '屏東車站',
    '潮州轉運站',
    '潮州車站',
    '東港轉運站',
    '恆春轉運站',
    '水門轉運站',
    '東寧市場',
    '內埔',
    '屏東科技大學',
    '美和科大',
    '萬丹',
    '里港',
    '枋寮',
    '墾丁小灣',
    '屏東大學民生校區',
    '勝利星村',
    '屏東公園'
  ];

  function renderSuggestItemsHtml(list, query) {
    const q = String(query || '').trim().toLowerCase();
    let shown;
    let footerHtml = '';

    if (!q) {
      // 沒打字時：只顯示少量熱門大站＋搜尋提示，不一次塞進全縣站牌
      const popular = [];
      const seen = new Set();
      POPULAR_STOP_NAMES.forEach((pName) => {
        if (popular.length >= 8) return;
        const hit = list.find((s) => s.name === pName || s.name.includes(pName));
        if (hit && !seen.has(hit.id)) {
          seen.add(hit.id);
          popular.push(hit);
        }
      });
      shown = popular;
      footerHtml = `<div class="planner-suggest-footer">請輸入站名或鄉鎮市關鍵字搜尋（共 ${list.length} 站）</div>`;
    } else {
      // 有輸入關鍵字時：使用預先轉小寫的 searchKey 篩選，單次最多渲染 MAX_SUGGEST_ITEMS 筆防止 DOM 卡頓
      const matched = list.filter((s) => s.searchKey.includes(q));
      if (matched.length === 0) {
        return `<div class="planner-suggest-empty">找不到符合「${escapeAttr(query)}」的站牌</div>`;
      }
      shown = matched.slice(0, MAX_SUGGEST_ITEMS);
      const moreHint = matched.length > MAX_SUGGEST_ITEMS ? `（顯示前 ${MAX_SUGGEST_ITEMS} 筆，請輸入更精確關鍵字）` : '';
      footerHtml = `<div class="planner-suggest-footer">共符合 ${matched.length} 站${moreHint}</div>`;
    }

    const itemsHtml = shown
      .map(
        (s) =>
          `<button type="button" class="planner-suggest-item" data-stop-id="${escapeAttr(s.id)}" data-stop-label="${escapeAttr(s.label)}"><span class="planner-suggest-area">[${escapeAttr(s.area)}]</span><span>${escapeAttr(s.name)}</span></button>`
      )
      .join('');
    return itemsHtml + footerHtml;
  }

  function renderPlannerSkeletonHtml() {
    return `<div class="skel-stack" aria-hidden="true">${[0, 1]
      .map(
        () => `
      <div class="skel-card row">
        <span class="skel-block skel-badge"></span>
        <div class="skel-col">
          <span class="skel-block skel-line lg skel-w-70"></span>
          <span class="skel-block skel-line sm skel-w-50"></span>
        </div>
        <span class="skel-block skel-price"></span>
      </div>`
      )
      .join('')}</div>`;
  }

  function fetchOfficialFaresForPlan(container, plan) {
    const slot = container.querySelector('#plannerLoadingNote');
    if (!window.RoutePlanner.fetchOfficialFare) {
      if (slot) slot.innerHTML = '';
      return;
    }
    const tasks = [];
    (plan.direct || []).forEach((item) => {
      if (item.fare?.isEstimate) {
        tasks.push(window.RoutePlanner.fetchOfficialFare(item.route, item.dir, item.fromStop, item.toStop));
      }
    });
    (plan.transfers || []).forEach((tr) => {
      if (tr.leg1?.fare?.isEstimate) {
        tasks.push(window.RoutePlanner.fetchOfficialFare(tr.leg1.route, tr.leg1.dir, tr.leg1.fromStop, tr.leg1.toStop));
      }
      if (tr.leg2?.fare?.isEstimate) {
        tasks.push(window.RoutePlanner.fetchOfficialFare(tr.leg2.route, tr.leg2.dir, tr.leg2.fromStop, tr.leg2.toStop));
      }
    });
    if (tasks.length === 0) {
      if (slot) slot.innerHTML = '';
      return;
    }

    let finished = false;
    if (slot) {
      slot.innerHTML = `<span class="inline-loading-note" role="status"><span class="inline-spinner" aria-hidden="true"></span>路線與票價計算中，請稍等…</span>${renderPlannerSkeletonHtml()}`;
    }
    const slowTimer = setTimeout(() => {
      if (!finished) {
        const curSlot = container.querySelector('#plannerLoadingNote');
        if (curSlot) {
          curSlot.innerHTML = `<span class="inline-loading-note" role="status"><span class="inline-spinner" aria-hidden="true"></span>連線較慢，請再稍等一下…</span>${renderPlannerSkeletonHtml()}`;
        }
      }
    }, 4000);

    Promise.allSettled(tasks).then(() => {
      finished = true;
      clearTimeout(slowTimer);
      const curSlot = container.querySelector('#plannerLoadingNote');
      if (curSlot) curSlot.innerHTML = '';
      const area = container.querySelector('#plannerResultsArea');
      if (!area || !localState.originId || !localState.destId) return;
      if (window.RoutePlanner.invalidateTripCache) window.RoutePlanner.invalidateTripCache();
      const freshPlan = window.RoutePlanner.planTrip(localState.originId, localState.destId, {
        includeTransfers: localState.showTransfers ? true : 'auto'
      });
      area.innerHTML = renderResultsHtml(freshPlan);
      bindItineraryClicks(container);
    });
  }

  function render(container, options = {}) {
    const ready = Boolean(localState.originId && localState.destId);
    const deferSearch = Boolean(ready && options.deferSearch);
    const plan =
      ready && !deferSearch
        ? window.RoutePlanner.planTrip(localState.originId, localState.destId, {
            includeTransfers: localState.showTransfers ? true : 'auto'
          })
        : null;
    const originLabel = localState.originId ? getStopDisplayLabel(localState.originId) : '';
    const destLabel = localState.destId ? getStopDisplayLabel(localState.destId) : '';

    container.innerHTML = `
      <div class="section-stack">
        <div class="landmark-banner banner-hengchun">
          <img src="assets/banners/hengchun.jpg" alt="屏東・恆春古城" loading="lazy" onerror="this.style.display='none'" />
          <span class="landmark-pill">屏東・恆春古城</span>
        </div>
        <div class="hero-search-card">
          <div class="card-title-row">
            <h2>${window.Icons.svg('compass')} 起訖點路線與票價規劃</h2>
            <span class="pill-badge pill-purple">MVP 第四階段</span>
          </div>

          <div class="planner-form-box">
            <div class="planner-inputs">
              <div class="form-row" style="position:relative;">
                <label for="originSearchInput">出發地點（可輸入站名或鄉鎮市）</label>
                <div class="input-clear-wrap">
                  <input id="originSearchInput" class="text-input plain" type="text" autocomplete="off" placeholder="輸入出發站名或鄉鎮市" value="${escapeAttr(originLabel)}" />
                  <button type="button" id="originClearBtn" class="clear-x-btn" aria-label="清除出發地點" title="清除" style="display:${originLabel ? 'inline-flex' : 'none'};">${window.Icons.svg('x')}</button>
                </div>
                <div id="originSuggestList" class="planner-suggest-list" style="display:none;"></div>
              </div>
              <div class="form-row" style="position:relative;">
                <label for="destSearchInput">到達地點（可輸入站名或鄉鎮市）</label>
                <div class="input-clear-wrap">
                  <input id="destSearchInput" class="text-input plain" type="text" autocomplete="off" placeholder="輸入到達站名或鄉鎮市" value="${escapeAttr(destLabel)}" />
                  <button type="button" id="destClearBtn" class="clear-x-btn" aria-label="清除到達地點" title="清除" style="display:${destLabel ? 'inline-flex' : 'none'};">${window.Icons.svg('x')}</button>
                </div>
                <div id="destSuggestList" class="planner-suggest-list" style="display:none;"></div>
              </div>
            </div>
            <button id="swapOriginDestBtn" class="swap-btn" title="起訖點互換">⇅</button>
          </div>

          <div class="planner-subbar">
            <div class="segmented-control compact" id="fareModeGroup">
              <button class="seg-btn ${localState.fareMode === 'full' ? 'active' : ''}" data-fare="full">全票試算</button>
              <button class="seg-btn ${localState.fareMode === 'half' ? 'active' : ''}" data-fare="half">半票/優待票</button>
            </div>
          </div>

          ${renderRecentTripsHtml()}

          <div class="preset-loc-bar">
            <span class="preset-label">熱門通勤/觀光起訖組合：</span>
            <div class="chip-row" id="popularTripsChips">
              ${popularTrips
                .map(
                  (t, i) => `
                <button class="chip-btn compact ${localState.originId === t.from && localState.destId === t.to ? 'active' : ''}" data-trip-idx="${i}">
                  ${t.label}
                </button>
              `
                )
                .join('')}
            </div>
          </div>
        </div>

        <div id="plannerLoadingNote" class="inline-loading-row" style="flex-direction:column;align-items:stretch;"></div>
        <div id="plannerResultsArea" class="section-stack">
          ${deferSearch ? '' : renderResultsHtml(plan)}
        </div>
      </div>
    `;

    bindEvents(container);
    if (deferSearch) {
      runPlanSearch(container);
    } else if (ready && plan) {
      fetchOfficialFaresForPlan(container, plan);
    }
  }

  function renderResultsHtml(plan) {
    currentPlanMap = new Map();
    if (!localState.originId || !localState.destId || !plan) {
      return `
        <div class="empty-state">
          <div class="empty-emoji">${window.Icons.svg('compass')}</div>
          <p>請先輸入並選擇出發與到達地點，或點選上方熱門組合開始規劃。</p>
        </div>
      `;
    }

    if (localState.originId === localState.destId) {
      return `
        <div class="empty-state">
          <div class="empty-emoji">${window.Icons.svg('map-pin')}</div>
          <p>出發地與目的地相同，請選擇不同的地點進行規劃。</p>
        </div>
      `;
    }

    if (plan.direct.length === 0 && plan.transfers.length === 0) {
      return `
        <div class="empty-state">
          <div class="empty-emoji">${window.Icons.svg('bus')}</div>
          <p>目前路網暫無此兩站之直達或一次轉乘路線，建議先以「屏東轉運站」為樞紐查詢。</p>
        </div>
      `;
    }

    const isHalf = localState.fareMode === 'half';
    let html = '';

    if (plan.direct.length > 0) {
      html += `
        <div class="panel-card">
          <div class="panel-header">
            <h3>${window.Icons.svg('zap')} 直達公車方案（免轉乘）</h3>
            <span class="count-badge">${plan.direct.length} 條</span>
          </div>
          <div class="itinerary-list">
            ${plan.direct
              .map((item) => {
                currentPlanMap.set(item.id, item);
                const price = isHalf ? item.fare.half : item.fare.full;
                const isExpanded = Boolean(localState.expandedEtaKeys[item.id]);
                return `
                  <div class="itinerary-card" data-card-key="${escapeAttr(item.id)}" data-jump-route="${escapeAttr(item.route.id)}" data-jump-dir="${escapeAttr(item.dir)}">
                    <div class="it-top">
                      <div class="it-route-wrap">
                        <div class="route-num-badge small" style="background:${item.route.color}">${escapeAttr(item.route.number)}</div>
                        <div>
                          <strong>搭乘 ${escapeAttr(item.route.number)} 路（${escapeAttr(item.route.directions[item.dir].label)}）</strong>
                          <div class="it-stops-summary">${escapeAttr(item.fromStop.name)} → ${escapeAttr(item.toStop.name)}（共 ${item.stopCount} 站）</div>
                        </div>
                      </div>
                      <div class="it-price-tag">${item.fare?.isEstimate ? `估計 NT$ ${price}` : `NT$ ${price}`}</div>
                    </div>

                    <div class="it-footer-row">
                      <div class="it-metrics">
                        <span class="metric-chip">${window.Icons.svg('bus')} 車程約 ${item.rideMins} 分</span>
                      </div>
                      <button type="button" class="planner-check-eta-btn ${isExpanded ? 'is-active' : ''}" data-check-eta-key="${escapeAttr(item.id)}">
                        ${window.Icons.svg('clock')} <span>${isExpanded ? '收合到站' : '查到站'}</span>
                      </button>
                    </div>
                    <div class="it-fare-note">${escapeAttr(item.fare.note)}</div>
                    ${renderInlineEtaPanelHtml(item)}
                  </div>
                `;
              })
              .join('')}
          </div>
        </div>
      `;
    }

    if (plan.transfers.length > 0) {
      const shownTransfers = plan.transfers.slice(0, localState.visibleTransferCount);
      const remaining = Math.max(0, plan.transfers.length - shownTransfers.length);
      html += `
        <div class="panel-card">
          <div class="panel-header">
            <h3>${window.Icons.svg('refresh-cw')} 智慧轉乘方案（一次轉乘）</h3>
            <span class="count-badge">${plan.transfers.length} 條</span>
          </div>
          <div class="itinerary-list">
            ${shownTransfers
              .map((tr) => {
                currentPlanMap.set(tr.id, tr);
                const price = isHalf ? tr.totalFareHalf : tr.totalFareFull;
                const isExpanded = Boolean(localState.expandedEtaKeys[tr.id]);
                return `
                  <div class="itinerary-card transfer-card" data-card-key="${escapeAttr(tr.id)}" data-jump-route="${escapeAttr(tr.leg1.route.id)}" data-jump-dir="${escapeAttr(tr.leg1.dir)}">
                    <div class="it-top transfer-it-top">
                      <div class="transfer-chain">
                        <span class="route-num-badge xs" style="background:${tr.leg1.route.color}">${escapeAttr(tr.leg1.route.number)}</span>
                        <span class="chain-arrow">→</span>
                        <span class="transfer-hub-pill" title="於 ${escapeAttr(tr.transferStop.name)}${tr.isMultiLocationStop && tr.transferTownship ? `（${escapeAttr(tr.transferTownship)}）` : ''}轉乘">於 ${escapeAttr(tr.transferStop.name)}${tr.isMultiLocationStop && tr.transferTownship ? `（${escapeAttr(tr.transferTownship)}）` : ''} 轉乘</span>
                        <span class="chain-arrow">→</span>
                        <span class="route-num-badge xs" style="background:${tr.leg2.route.color}">${escapeAttr(tr.leg2.route.number)}</span>
                      </div>
                      <div class="it-price-tag">${(tr.leg1?.fare?.isEstimate || tr.leg2?.fare?.isEstimate) ? `估計 NT$ ${price}` : `NT$ ${price}`}</div>
                    </div>

                    <div class="transfer-legs">
                      <div><span class="transfer-leg-num">1</span> 搭 <b>${escapeAttr(tr.leg1.route.number)} 路</b>：${escapeAttr(tr.leg1.fromStop.name)} → ${escapeAttr(tr.transferStop.name)}（共 ${tr.leg1.stopCount} 站・約 ${tr.leg1.rideMins} 分）</div>
                      <div><span class="transfer-leg-num">2</span> 轉 <b>${escapeAttr(tr.leg2.route.number)} 路</b>：${escapeAttr(tr.transferStop.name)} → ${escapeAttr(tr.leg2.toStop.name)}（共 ${tr.leg2.stopCount} 站・約 ${tr.leg2.rideMins} 分）</div>
                      ${
                        Array.isArray(tr.altTransferStops) && tr.altTransferStops.length > 0
                          ? `<div style="opacity:0.78;font-size:12px;">亦可於 ${tr.altTransferStops.map((s) => escapeAttr(s)).join('、')} 轉乘</div>`
                          : ''
                      }
                    </div>

                    <div class="it-footer-row">
                      <div class="it-metrics">
                        ${
                          tr.transferWalkMeters >= 80
                            ? `<span class="metric-chip">${window.Icons.svg('map-pin')} 步行約 ${tr.transferWalkMeters} m（${tr.transferWalkMins} 分）</span>`
                            : ''
                        }
                        <span class="metric-chip">${window.Icons.svg('refresh-cw')} 轉乘預留 ${tr.transferWait} 分</span>
                        <span class="metric-chip strong">${window.Icons.svg('clock')} 總行程約 ${tr.totalMins} 分</span>
                      </div>
                      <button type="button" class="planner-check-eta-btn ${isExpanded ? 'is-active' : ''}" data-check-eta-key="${escapeAttr(tr.id)}">
                        ${window.Icons.svg('clock')} <span>${isExpanded ? '收合到站' : '查到站'}</span>
                      </button>
                    </div>
                    ${renderInlineEtaPanelHtml(tr)}
                  </div>
                `;
              })
              .join('')}
          </div>
          ${
            remaining > 0
              ? `<button type="button" id="plannerShowMoreTransfersBtn" class="planner-show-more-btn">顯示更多轉乘方案（剩餘 ${remaining} 筆）</button>`
              : ''
          }
        </div>
      `;
    } else if (plan.hasDeferredTransfers && !localState.showTransfers) {
      html += `
        <div class="planner-transfer-toggle-wrap">
          <button type="button" id="plannerLoadTransfersBtn" class="planner-transfer-toggle-btn">
            ${window.Icons.svg('refresh-cw')} <span>查看一次轉乘方案</span>
          </button>
        </div>
      `;
    }

    return html;
  }

  function bindEvents(container) {
    const originInput = container.querySelector('#originSearchInput');
    const originClearBtn = container.querySelector('#originClearBtn');
    const originList = container.querySelector('#originSuggestList');
    const destInput = container.querySelector('#destSearchInput');
    const destClearBtn = container.querySelector('#destClearBtn');
    const destList = container.querySelector('#destSuggestList');

    const syncClearBtns = () => {
      if (originClearBtn) originClearBtn.style.display = originInput.value ? 'inline-flex' : 'none';
      if (destClearBtn) destClearBtn.style.display = destInput.value ? 'inline-flex' : 'none';
    };

    const setupCombo = (inputEl, clearBtnEl, listEl, otherListEl, onSelectId, onClearId) => {
      let debounceTimer = null;
      const showSuggestions = (query) => {
        const allStops = getDeduplicatedStopsList();
        listEl.innerHTML = renderSuggestItemsHtml(allStops, query);
        listEl.style.display = 'block';
        otherListEl.style.display = 'none';
      };

      inputEl.addEventListener('focus', () => {
        if (inputEl.value) inputEl.select();
        showSuggestions('');
      });

      inputEl.addEventListener('input', () => {
        if (onClearId) onClearId();
        syncClearBtns();
        clearTimeout(debounceTimer);
        const val = inputEl.value;
        debounceTimer = setTimeout(() => {
          showSuggestions(val);
        }, 150);
      });

      if (clearBtnEl) {
        clearBtnEl.addEventListener('click', () => {
          clearTimeout(debounceTimer);
          inputEl.value = '';
          if (onClearId) onClearId();
          resetCardEtaStates();
          listEl.style.display = 'none';
          syncClearBtns();
          const area = container.querySelector('#plannerResultsArea');
          if (area) area.innerHTML = renderResultsHtml(null);
          const loadSlot = container.querySelector('#plannerLoadingNote');
          if (loadSlot) loadSlot.innerHTML = '';
          inputEl.focus();
        });
      }

      listEl.addEventListener('mousedown', (e) => {
        const item = e.target.closest('.planner-suggest-item');
        if (!item) return;
        e.preventDefault();
        clearTimeout(debounceTimer);
        const id = item.dataset.stopId;
        const label = item.dataset.stopLabel;
        inputEl.value = label;
        listEl.style.display = 'none';
        inputEl.blur();
        onSelectId(id);
        syncClearBtns();
        if (localState.originId && localState.destId) {
          resetCardEtaStates();
          recordRecentTrip(localState.originId, localState.destId);
          runPlanSearch(container);
        }
      });

      inputEl.addEventListener('blur', () => {
        setTimeout(() => {
          listEl.style.display = 'none';
        }, 160);
      });
    };

    setupCombo(
      originInput,
      originClearBtn,
      originList,
      destList,
      (id) => { localState.originId = id; },
      () => { localState.originId = ''; }
    );
    setupCombo(
      destInput,
      destClearBtn,
      destList,
      originList,
      (id) => { localState.destId = id; },
      () => { localState.destId = ''; }
    );

    container.querySelector('#swapOriginDestBtn').addEventListener('click', () => {
      const tmpId = localState.originId;
      localState.originId = localState.destId;
      localState.destId = tmpId;

      const tmpVal = originInput.value;
      originInput.value = destInput.value;
      destInput.value = tmpVal;

      originList.style.display = 'none';
      destList.style.display = 'none';
      syncClearBtns();
      resetCardEtaStates();
      if (localState.originId && localState.destId) {
        runPlanSearch(container);
      }
    });

    container.querySelector('#clearRecentTripsBtn')?.addEventListener('click', () => {
      clearRecentTrips();
      container.querySelector('#recentTripsBar')?.remove();
    });

    container.querySelectorAll('[data-recent-trip-idx]').forEach((chip) => {
      chip.addEventListener('click', () => {
        const recents = loadRecentTrips();
        const t = recents[Number(chip.dataset.recentTripIdx)];
        if (!t) return;
        localState.originId = t.from;
        localState.destId = t.to;
        resetCardEtaStates();
        recordRecentTrip(t.from, t.to);
        render(container, { deferSearch: true });
      });
    });

    container.querySelectorAll('#fareModeGroup .seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        localState.fareMode = btn.dataset.fare;
        render(container);
      });
    });

    container.querySelectorAll('#popularTripsChips .chip-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const t = popularTrips[Number(btn.dataset.tripIdx)];
        if (!t) return;
        localState.originId = t.from;
        localState.destId = t.to;
        resetCardEtaStates();
        recordRecentTrip(t.from, t.to);
        render(container, { deferSearch: true });
      });
    });

    bindItineraryClicks(container);
  }

  function bindInlinePanelEvents(container, panelEl) {
    panelEl.addEventListener('click', (e) => {
      e.stopPropagation();
      const actionBtn = e.target.closest('[data-eta-action]');
      if (!actionBtn) return;
      const targetKey = actionBtn.dataset.etaTargetKey;
      if (targetKey) queryCardLiveEta(container, targetKey);
    });
  }

  function bindItineraryClicks(container) {
    container.querySelector('#plannerLoadTransfersBtn')?.addEventListener('click', () => {
      localState.showTransfers = true;
      localState.visibleTransferCount = DEFAULT_VISIBLE_TRANSFERS;
      runPlanSearch(container, true);
    });

    container.querySelector('#plannerShowMoreTransfersBtn')?.addEventListener('click', () => {
      localState.visibleTransferCount += DEFAULT_VISIBLE_TRANSFERS;
      const area = container.querySelector('#plannerResultsArea');
      if (!area || !localState.originId || !localState.destId) return;
      const plan = window.RoutePlanner.planTrip(localState.originId, localState.destId, {
        includeTransfers: true
      });
      area.innerHTML = renderResultsHtml(plan);
      bindItineraryClicks(container);
    });

    container.querySelectorAll('[data-check-eta-key]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const key = btn.dataset.checkEtaKey;
        if (!key) return;
        if (localState.expandedEtaKeys[key]) {
          localState.expandedEtaKeys[key] = false;
          patchInlinePanelDom(container, key);
        } else {
          queryCardLiveEta(container, key);
        }
      });
    });

    container.querySelectorAll('.planner-inline-eta-panel').forEach((panelEl) => {
      bindInlinePanelEvents(container, panelEl);
    });

    container.querySelectorAll('.itinerary-card[data-jump-route]').forEach((card) => {
      card.addEventListener('click', () => {
        window.AppStore.navigateToRoute(card.dataset.jumpRoute, card.dataset.jumpDir, 'planner');
      });
    });
  }

  function runPlanSearch(container, forceTransfers = false) {
    const area = container.querySelector('#plannerResultsArea');
    if (!area) return;
    if (!localState.originId || !localState.destId) {
      area.innerHTML = renderResultsHtml(null);
      return;
    }

    const reqId = ++searchSeq;
    const includeTransfers = forceTransfers || localState.showTransfers ? true : 'auto';
    const loadSlot = container.querySelector('#plannerLoadingNote');
    if (loadSlot) {
      loadSlot.innerHTML = `<span class="inline-loading-note" role="status"><span class="inline-spinner" aria-hidden="true"></span>${
        forceTransfers ? '轉乘方案計算中，請稍等…' : '路線規劃中，請稍等…'
      }</span>${renderPlannerSkeletonHtml()}`;
    }

    const execute = () => {
      if (reqId !== searchSeq) return;
      const plan = window.RoutePlanner.planTrip(localState.originId, localState.destId, {
        includeTransfers
      });
      const tRender0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
      area.innerHTML = renderResultsHtml(plan);
      bindItineraryClicks(container);
      const renderMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - tRender0;
      if (loadSlot) loadSlot.innerHTML = '';
      if (typeof console !== 'undefined' && console.debug) {
        console.debug(
          `[Planner] calc=${(plan.timings?.calcMs || 0).toFixed(2)}ms (idx=${(plan.timings?.indexBuildMs || 0).toFixed(2)}ms, direct=${(plan.timings?.directMs || 0).toFixed(2)}ms, tx=${(plan.timings?.transferMs || 0).toFixed(2)}ms, cache=${Boolean(plan.timings?.cacheHit)}) render=${renderMs.toFixed(2)}ms`
        );
      }
      fetchOfficialFaresForPlan(container, plan);
    };

    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => setTimeout(execute, 0));
    } else {
      setTimeout(execute, 0);
    }
  }

  function updateLive(container) {
    // 靜態優先：背景同步事件不自動重抓 ETA 或覆寫靜態方案，僅更新已展開面板的顯示
    Object.keys(localState.expandedEtaKeys).forEach((key) => {
      if (localState.expandedEtaKeys[key] && localState.etaStates[key]?.status === 'ok') {
        patchInlinePanelDom(container, key);
      }
    });
  }

  return { render, updateLive };
})();
