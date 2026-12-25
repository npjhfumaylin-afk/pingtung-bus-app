/**
 * 功能 1：起訖點路線規劃（直達車＋一次轉乘演算法、票價計算、總預估到達時間與擁擠度比較）
 * 對應對話 MVP 第四階段
 */

window.PlannerView = (() => {
  const { stops } = window.PINGTUNG_DATA;

  const localState = {
    originId: 'PT_STATION',
    destId: 'NPUST_BIO',
    fareMode: 'full' // 'full' 全票 | 'half' 半票/敬老愛心
  };

  const popularTrips = [
    { label: '屏東車站 ➔ 屏科大', from: 'PT_STATION', to: 'NPUST_BIO' },
    { label: '屏東公園 ➔ 屏科大', from: 'PT_PARK', to: 'NPUST_GATE' },
    { label: '屏東車站 ➔ 墾丁小灣', from: 'PT_STATION', to: 'XIAOWAN' },
    { label: '勝利星村 ➔ 萬丹', from: 'VICTORY_STAR', to: 'WANDAN' },
    { label: '屏東總圖 ➔ 三地門', from: 'PT_LIBRARY', to: 'SANDIMEN_TOWN' }
  ];

  function getDeduplicatedStopOptionsHtml() {
    const normFn = window.RoutePlanner.normalizeStopName || ((s) => String(s || '').trim());
    const byNorm = new Map();
    Object.values(stops).forEach((s) => {
      if (!s || !s.name) return;
      const key = normFn(s.name);
      if (!key) return;
      const existing = byNorm.get(key);
      // 優先保留非 IDX_ 的原生站點（含真實鄉鎮區域名稱）
      if (!existing || (String(existing.id).startsWith('IDX_') && !String(s.id).startsWith('IDX_'))) {
        byNorm.set(key, s);
      }
    });
    return Array.from(byNorm.values())
      .sort((a, b) => {
        const areaCmp = String(a.area || '').localeCompare(String(b.area || ''), 'zh-TW');
        if (areaCmp !== 0) return areaCmp;
        return String(a.name || '').localeCompare(String(b.name || ''), 'zh-TW');
      })
      .map((s) => `<option value="${s.id}">[${s.area || '屏東縣'}] ${s.name}</option>`)
      .join('');
  }

  function render(container) {
    const stopOptions = getDeduplicatedStopOptionsHtml();

    const plan = window.RoutePlanner.planTrip(localState.originId, localState.destId);

    container.innerHTML = `
      <div class="section-stack">
        <div class="hero-search-card">
          <div class="card-title-row">
            <h2>🧭 起訖點路線與票價規劃</h2>
            <span class="pill-badge pill-purple">MVP 第四階段</span>
          </div>

          <div class="planner-form-box">
            <div class="planner-inputs">
              <div class="form-row">
                <label for="originStopSelect">出發地點</label>
                <select id="originStopSelect" class="select-input">
                  ${stopOptions}
                </select>
              </div>
              <div class="form-row">
                <label for="destStopSelect">到達地點</label>
                <select id="destStopSelect" class="select-input">
                  ${stopOptions}
                </select>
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

        <div id="plannerResultsArea" class="section-stack">
          ${renderResultsHtml(plan)}
        </div>
      </div>
    `;

    container.querySelector('#originStopSelect').value = localState.originId;
    container.querySelector('#destStopSelect').value = localState.destId;

    bindEvents(container);
  }

  function renderResultsHtml(plan) {
    if (localState.originId === localState.destId) {
      return `
        <div class="empty-state">
          <div class="empty-emoji">📍</div>
          <p>出發地與目的地相同，請選擇不同的地點進行規劃。</p>
        </div>
      `;
    }

    if (plan.direct.length === 0 && plan.transfers.length === 0) {
      return `
        <div class="empty-state">
          <div class="empty-emoji">🚌</div>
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
            <h3>⚡ 直達公車方案（免轉乘）</h3>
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
                          <div class="it-stops-summary">${item.fromStop.name} ➔ ${item.toStop.name}（共 ${item.stopCount} 站）</div>
                        </div>
                      </div>
                      <div class="it-price-tag">NT$ ${price}</div>
                    </div>

                    <div class="it-metrics">
                      <span class="metric-chip">${item.serviceEnded ? `🕒 ${item.etaText || '末班駛離'}` : `⏳ 等車約 ${item.waitMins} 分`}</span>
                      <span class="metric-chip">🚌 車程約 ${item.rideMins} 分</span>
                      <span class="metric-chip strong">${item.serviceEnded ? `車程 ${item.rideMins} 分鐘` : `🕒 總計 ${item.totalMins} 分鐘抵達`}</span>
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
            <h3>🔄 智慧轉乘方案（圖論一次轉乘）</h3>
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
                        <span class="chain-arrow">➜</span>
                        <span class="transfer-hub-pill">於 ${tr.transferStop.name} 轉乘</span>
                        <span class="chain-arrow">➜</span>
                        <span class="route-num-badge xs" style="background:${tr.leg2.route.color}">${tr.leg2.route.number}</span>
                      </div>
                      <div class="it-price-tag">NT$ ${price}</div>
                    </div>

                    <div class="transfer-legs">
                      <div>1️⃣ 搭 <b>${tr.leg1.route.number} 路</b>：${tr.leg1.fromStop.name} → ${tr.transferStop.name}（約 ${tr.leg1.rideMins} 分｜${tr.leg1.crowding.icon} ${tr.leg1.crowding.shortLabel}）</div>
                      <div>2️⃣ 轉 <b>${tr.leg2.route.number} 路</b>：${tr.transferStop.name} → ${tr.leg2.toStop.name}（約 ${tr.leg2.rideMins} 分）</div>
                    </div>

                    <div class="it-metrics">
                      <span class="metric-chip">${tr.serviceEnded ? `🕒 首班 ${tr.etaText || '末班駛離'}` : `⏳ 首班候車 ${tr.waitMins} 分`}</span>
                      <span class="metric-chip">🔄 轉乘預留 ${tr.transferWait} 分</span>
                      <span class="metric-chip strong">${tr.serviceEnded ? `預估車程 ${tr.totalMins} 分鐘` : `🕒 總計約 ${tr.totalMins} 分鐘抵達`}</span>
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
    const originSel = container.querySelector('#originStopSelect');
    const destSel = container.querySelector('#destStopSelect');

    originSel.addEventListener('change', (e) => {
      localState.originId = e.target.value;
      updateLive(container);
    });
    destSel.addEventListener('change', (e) => {
      localState.destId = e.target.value;
      updateLive(container);
    });

    container.querySelector('#swapOriginDestBtn').addEventListener('click', () => {
      const tmp = localState.originId;
      localState.originId = localState.destId;
      localState.destId = tmp;
      originSel.value = localState.originId;
      destSel.value = localState.destId;
      updateLive(container);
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
    const plan = window.RoutePlanner.planTrip(localState.originId, localState.destId);
    area.innerHTML = renderResultsHtml(plan);
    bindItineraryClicks(container);
  }

  return { render, updateLive };
})();
