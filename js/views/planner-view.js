/**
 * 功能 1：起訖點路線規劃（直達車＋一次轉乘演算法、票價計算、總預估到達時間與擁擠度比較）
 * 對應對話 MVP 第四階段
 */

window.PlannerView = (() => {
  const { stops } = window.PINGTUNG_DATA;

  const RECENT_TRIPS_KEY = 'ptbus_recent_trips_v1';
  const MAX_RECENT_TRIPS = 5;

  function loadRecentTrips() {
    try {
      const raw = localStorage.getItem(RECENT_TRIPS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.slice(0, MAX_RECENT_TRIPS) : [];
    } catch {
      return [];
    }
  }

  function recordRecentTrip(fromId, toId) {
    if (!fromId || !toId || fromId === toId) return;
    const fStop = stops[fromId];
    const tStop = stops[toId];
    if (!fStop || !tStop) return;
    const key = `${fromId}->${toId}`;
    const list = loadRecentTrips().filter((x) => `${x.from}->${x.to}` !== key);
    list.unshift({
      from: fromId,
      to: toId,
      label: `${fStop.name} → ${tStop.name}`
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

  const localState = {
    originId: '',
    destId: '',
    fareMode: 'full' // 'full' 全票 | 'half' 半票/敬老愛心
  };

  let cachedStopsList = null;
  let cachedStopsCount = -1;
  const MAX_SUGGEST_ITEMS = 25;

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

    const normFn = window.RoutePlanner.normalizeStopName || ((s) => String(s || '').trim());
    const inferArea = window.RoutePlanner.inferTownship || ((s) => s?.area || '屏東縣');
    const byNorm = new Map();
    Object.values(stops).forEach((s) => {
      if (!s || !s.name) return;
      const key = normFn(s.name);
      if (!key) return;
      const area = inferArea(s);
      const entry = { id: s.id, name: s.name, area, label: `[${area}] ${s.name}` };
      const existing = byNorm.get(key);
      // 優先保留非 IDX_ 的原生站點（含真實鄉鎮區域名稱）
      if (!existing || (String(existing.id).startsWith('IDX_') && !String(s.id).startsWith('IDX_'))) {
        byNorm.set(key, entry);
      } else if (existing.area === '屏東縣' && area !== '屏東縣') {
        existing.area = area;
        existing.label = `[${area}] ${existing.name}`;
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
      footerHtml = `<div style="padding:9px 12px;background:#f8fafc;color:#475569;font-size:0.82rem;text-align:center;">請輸入站名或鄉鎮市關鍵字搜尋（共 ${list.length} 站）</div>`;
    } else {
      // 有輸入關鍵字時：搜尋完整陣列，單次最多渲染 MAX_SUGGEST_ITEMS 筆防止 DOM 卡頓
      const matched = list.filter(
        (s) => s.name.toLowerCase().includes(q) || s.area.toLowerCase().includes(q) || s.label.toLowerCase().includes(q)
      );
      if (matched.length === 0) {
        return `<div style="padding:10px 12px;color:#64748b;font-size:0.88rem;">找不到符合「${escapeAttr(query)}」的站牌</div>`;
      }
      shown = matched.slice(0, MAX_SUGGEST_ITEMS);
      const moreHint = matched.length > MAX_SUGGEST_ITEMS ? `（顯示前 ${MAX_SUGGEST_ITEMS} 筆，請輸入更精確關鍵字）` : '';
      footerHtml = `<div style="padding:7px 12px;background:#f8fafc;color:#64748b;font-size:0.8rem;text-align:center;">共符合 ${matched.length} 站${moreHint}</div>`;
    }

    const itemsHtml = shown
      .map(
        (s) =>
          `<button type="button" class="planner-suggest-item" data-stop-id="${escapeAttr(s.id)}" data-stop-label="${escapeAttr(s.label)}" style="display:flex;width:100%;text-align:left;padding:9px 12px;border:0;border-bottom:1px solid #f1f5f9;background:#fff;cursor:pointer;font-size:0.9rem;color:#0f172a;align-items:center;gap:6px;"><span style="color:#0284c7;font-weight:600;white-space:nowrap;">[${escapeAttr(s.area)}]</span><span>${escapeAttr(s.name)}</span></button>`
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
      const freshPlan = window.RoutePlanner.planTrip(localState.originId, localState.destId);
      area.innerHTML = renderResultsHtml(freshPlan);
      bindItineraryClicks(container);
    });
  }

  function render(container) {
    const ready = Boolean(localState.originId && localState.destId);
    const plan = ready ? window.RoutePlanner.planTrip(localState.originId, localState.destId) : null;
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
                <div id="originSuggestList" class="planner-suggest-list" style="display:none;position:absolute;top:100%;left:0;right:0;max-height:240px;overflow-y:auto;background:#fff;border:1px solid #cbd5e1;border-radius:10px;box-shadow:0 8px 20px rgba(15,23,42,0.14);z-index:40;margin-top:4px;"></div>
              </div>
              <div class="form-row" style="position:relative;">
                <label for="destSearchInput">到達地點（可輸入站名或鄉鎮市）</label>
                <div class="input-clear-wrap">
                  <input id="destSearchInput" class="text-input plain" type="text" autocomplete="off" placeholder="輸入到達站名或鄉鎮市" value="${escapeAttr(destLabel)}" />
                  <button type="button" id="destClearBtn" class="clear-x-btn" aria-label="清除到達地點" title="清除" style="display:${destLabel ? 'inline-flex' : 'none'};">${window.Icons.svg('x')}</button>
                </div>
                <div id="destSuggestList" class="planner-suggest-list" style="display:none;position:absolute;top:100%;left:0;right:0;max-height:240px;overflow-y:auto;background:#fff;border:1px solid #cbd5e1;border-radius:10px;box-shadow:0 8px 20px rgba(15,23,42,0.14);z-index:40;margin-top:4px;"></div>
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
          ${renderResultsHtml(plan)}
        </div>
      </div>
    `;

    bindEvents(container);
    if (ready && plan) {
      fetchOfficialFaresForPlan(container, plan);
    }
  }

  function renderResultsHtml(plan) {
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
          <p>目前示範路網暫無此兩站之直達或一次轉乘路線，建議先以「屏東轉運站」為樞紐查詢。</p>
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
                const price = isHalf ? item.fare.half : item.fare.full;
                return `
                  <div class="itinerary-card" data-jump-route="${item.route.id}" data-jump-dir="${item.dir}">
                    <div class="it-top">
                      <div class="it-route-wrap">
                        <div class="route-num-badge small" style="background:${item.route.color}">${item.route.number}</div>
                        <div>
                          <strong>搭乘 ${item.route.number} 路（${item.route.directions[item.dir].label}）</strong>
                          <div class="it-stops-summary">${item.fromStop.name} → ${item.toStop.name}（共 ${item.stopCount} 站）</div>
                        </div>
                      </div>
                      <div class="it-price-tag">${item.fare?.isEstimate ? `估計 NT$ ${price}` : `NT$ ${price}`}</div>
                    </div>

                    <div class="it-metrics">
                      <span class="metric-chip">${item.serviceEnded ? `${window.Icons.svg('clock')} ${item.etaText || '末班駛離'}` : `${window.Icons.svg('hourglass')} 等車約 ${item.waitMins} 分`}</span>
                      <span class="metric-chip">${window.Icons.svg('bus')} 車程約 ${item.rideMins} 分</span>
                      <span class="metric-chip strong">${item.serviceEnded ? `車程 ${item.rideMins} 分鐘` : `${window.Icons.svg('clock')} 總計 ${item.totalMins} 分鐘抵達`}</span>
                      <span class="crowd-pill ${item.crowding.colorClass}">${item.crowding.icon} ${item.crowding.label}</span>
                    </div>
                    <div class="it-fare-note">${item.fare.note}</div>
                  </div>
                `;
              })
              .join('')}
          </div>
        </div>
      `;
    }

    if (plan.transfers.length > 0) {
      html += `
        <div class="panel-card">
          <div class="panel-header">
            <h3>${window.Icons.svg('refresh-cw')} 智慧轉乘方案（圖論一次轉乘）</h3>
            <span class="count-badge">${plan.transfers.length} 條</span>
          </div>
          <div class="itinerary-list">
            ${plan.transfers
              .map((tr) => {
                const price = isHalf ? tr.totalFareHalf : tr.totalFareFull;
                return `
                  <div class="itinerary-card transfer-card" data-jump-route="${tr.leg1.route.id}" data-jump-dir="${tr.leg1.dir}">
                    <div class="it-top">
                      <div class="transfer-chain">
                        <span class="route-num-badge xs" style="background:${tr.leg1.route.color}">${tr.leg1.route.number}</span>
                        <span class="chain-arrow">→</span>
                        <span class="transfer-hub-pill">於 ${tr.transferStop.name} 轉乘</span>
                        <span class="chain-arrow">→</span>
                        <span class="route-num-badge xs" style="background:${tr.leg2.route.color}">${tr.leg2.route.number}</span>
                      </div>
                      <div class="it-price-tag">${(tr.leg1?.fare?.isEstimate || tr.leg2?.fare?.isEstimate) ? `估計 NT$ ${price}` : `NT$ ${price}`}</div>
                    </div>

                    <div class="transfer-legs">
                      <div>1️⃣ 搭 <b>${tr.leg1.route.number} 路</b>：${tr.leg1.fromStop.name} → ${tr.transferStop.name}（約 ${tr.leg1.rideMins} 分｜${tr.leg1.crowding.icon} ${tr.leg1.crowding.shortLabel}）</div>
                      <div>2️⃣ 轉 <b>${tr.leg2.route.number} 路</b>：${tr.transferStop.name} → ${tr.leg2.toStop.name}（約 ${tr.leg2.rideMins} 分）</div>
                    </div>

                    <div class="it-metrics">
                      <span class="metric-chip">${tr.serviceEnded ? `${window.Icons.svg('clock')} 首班 ${tr.etaText || '末班駛離'}` : `${window.Icons.svg('hourglass')} 首班候車 ${tr.waitMins} 分`}</span>
                      <span class="metric-chip">${window.Icons.svg('refresh-cw')} 轉乘預留 ${tr.transferWait} 分</span>
                      <span class="metric-chip strong">${tr.serviceEnded ? `預估車程 ${tr.totalMins} 分鐘` : `${window.Icons.svg('clock')} 總計約 ${tr.totalMins} 分鐘抵達`}</span>
                    </div>
                  </div>
                `;
              })
              .join('')}
          </div>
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
        }, 140);
      });

      if (clearBtnEl) {
        clearBtnEl.addEventListener('click', () => {
          clearTimeout(debounceTimer);
          inputEl.value = '';
          if (onClearId) onClearId();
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
          recordRecentTrip(localState.originId, localState.destId);
          updateLive(container);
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
      if (localState.originId && localState.destId) {
        updateLive(container);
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
        recordRecentTrip(t.from, t.to);
        render(container);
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
        recordRecentTrip(t.from, t.to);
        render(container);
      });
    });

    bindItineraryClicks(container);
  }

  function bindItineraryClicks(container) {
    container.querySelectorAll('.itinerary-card[data-jump-route]').forEach((card) => {
      card.addEventListener('click', () => {
        window.AppStore.navigateToRoute(card.dataset.jumpRoute, card.dataset.jumpDir, 'planner');
      });
    });
  }

  function updateLive(container) {
    const area = container.querySelector('#plannerResultsArea');
    if (!area) return;
    if (!localState.originId || !localState.destId) {
      area.innerHTML = renderResultsHtml(null);
      return;
    }
    const plan = window.RoutePlanner.planTrip(localState.originId, localState.destId);
    area.innerHTML = renderResultsHtml(plan);
    bindItineraryClicks(container);
    fetchOfficialFaresForPlan(container, plan);
  }

  return { render, updateLive };
})();
