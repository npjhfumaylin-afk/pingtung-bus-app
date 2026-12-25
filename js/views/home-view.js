/**
 * 主介面（首頁 home-view）：山海紅磚 × 暖陽紙感風格
 * 1 寬幅 + 2×2 功能入口卡片、快速搜尋路線／站牌、底部最多 3 個已收藏捷徑
 */

window.HomeView = (() => {
  const { routes, stops } = window.PINGTUNG_DATA;
  let searchBound = false;

  function escapeHtml(str) {
    return String(str || '').replace(/[&<>"']/g, (m) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[m]));
  }

  function normStopName(name) {
    return String(name || '')
      .replace(/[（(][^）)]*[）)]/g, '')
      .replace(/預約站/g, '')
      .replace(/\s+/g, '')
      .trim();
  }

  function getClockText() {
    const nowStr = new Date().toLocaleTimeString('zh-TW', { hour12: false, hour: '2-digit', minute: '2-digit' });
    const syncTime = window.BusSimulator?.state?.tdxConfig?.lastSyncTime;
    return window.BusSimulator?.state?.tdxConfig?.enabled
      ? `TDX 官方即時 (${syncTime ? syncTime.slice(0, 5) : nowStr})`
      : `TDX 官方即時 連線中 (${nowStr})`;
  }

  function buildShortcutsHtml() {
    const favRoutes = window.AppStore.getFavoriteRoutes ? window.AppStore.getFavoriteRoutes() : [];
    const favStops = window.AppStore.getFavoriteStopRoutes ? window.AppStore.getFavoriteStopRoutes() : [];
    const items = [];
    const seen = new Set();

    favRoutes.forEach((rid) => {
      if (items.length >= 3) return;
      const r = window.BusSimulator.getRouteById(rid);
      if (!r) return;
      const key = `r:${r.id}`;
      if (seen.has(key)) return;
      seen.add(key);
      items.push({
        label: `${r.number} 路`,
        routeId: r.id,
        dir: 'outbound',
        kind: r.tdxType === 'InterCity' ? 'intercity' : 'city'
      });
    });

    favStops.forEach((fs) => {
      if (items.length >= 3) return;
      const r = window.BusSimulator.getRouteById(fs.routeId);
      const s = stops[fs.stopId];
      if (!r || !s) return;
      const key = `s:${fs.routeId}:${fs.stopId}`;
      if (seen.has(key)) return;
      seen.add(key);
      items.push({
        label: `${r.number}｜${s.name}`,
        routeId: r.id,
        dir: fs.dir || 'outbound',
        kind: 'stop'
      });
    });

    if (items.length === 0) return '';

    return `
      <div class="home-shortcuts" aria-label="常用捷徑">
        <div class="home-shortcuts-row">
          ${items
            .map(
              (it) => `
              <button
                type="button"
                class="home-shortcut-pill"
                data-shortcut-route="${escapeHtml(it.routeId)}"
                data-shortcut-dir="${escapeHtml(it.dir)}"
              >
                <span class="hsp-dot ${it.kind}"></span>
                <span>${escapeHtml(it.label)}</span>
              </button>
            `
            )
            .join('')}
        </div>
      </div>
    `;
  }

  function render(container) {
    container.innerHTML = `
      <div class="section-stack home-stack">
        <div class="landmark-banner banner-dapeng home-banner">
          <img src="assets/banners/dapeng.jpg" alt="屏東・國境之南" loading="eager" onerror="this.style.display='none'" />
          <span class="landmark-pill">屏東・國境之南</span>
        </div>

        <div class="sim-control-bar home-status-bar">
          <div class="sim-status-left">
            <span class="live-beacon"></span>
            <span id="homeClockText">${escapeHtml(getClockText())}</span>
          </div>
          <div class="sim-controls-right">
            <button id="homeRefreshBtn" class="sim-btn home-refresh-btn" title="立即重新抓取即時動態" aria-label="重新整理">↻</button>
          </div>
        </div>

        <div class="home-cards-grid">
          <button type="button" class="home-card home-card-wide" data-home-go="routes">
            <div class="home-card-icon tone-primary" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                <rect x="4" y="3" width="16" height="14" rx="3" />
                <path d="M4 10h16" />
                <path d="M8 20l1-3M16 20l-1-3" />
                <circle cx="8" cy="14" r="1" fill="currentColor" stroke="none" />
                <circle cx="16" cy="14" r="1" fill="currentColor" stroke="none" />
              </svg>
            </div>
            <div class="home-card-body">
              <div class="home-card-title">即時路線</div>
              <div class="home-card-sub">查詢全縣路線、即時公車地圖與到站時間</div>
            </div>
            <span class="home-card-arrow" aria-hidden="true">›</span>
          </button>

          <button type="button" class="home-card" data-home-go="nearby">
            <div class="home-card-icon tone-accent" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                <path d="M12 21s-6-5.33-6-10a6 6 0 1 1 12 0c0 4.67-6 10-6 10z" />
                <circle cx="12" cy="11" r="2.2" />
              </svg>
            </div>
            <div class="home-card-title">附近站牌</div>
            <div class="home-card-sub">GPS 定位周邊站牌</div>
          </button>

          <button type="button" class="home-card" data-home-go="planner">
            <div class="home-card-icon tone-amber" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="12" r="9" />
                <polygon points="15.5,8.5 13.5,13.5 8.5,15.5 10.5,10.5" />
              </svg>
            </div>
            <div class="home-card-title">起訖規劃</div>
            <div class="home-card-sub">直達、轉乘與票價試算</div>
          </button>

          <button type="button" class="home-card" data-home-go="crowding">
            <div class="home-card-icon tone-green" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="9" cy="8" r="3" />
                <path d="M3.5 19c0-3 2.5-5 5.5-5s5.5 2 5.5 5" />
                <circle cx="17" cy="9" r="2.2" />
                <path d="M16 14.2c2.2.3 4 1.9 4 4.3" />
              </svg>
            </div>
            <div class="home-card-title">擁擠/感測</div>
            <div class="home-card-sub">人潮推估與即時回報</div>
          </button>

          <button type="button" class="home-card" data-home-go="favorites">
            <div class="home-card-icon tone-accent" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                <path d="M20.8 5.6a5.2 5.2 0 0 0-7.4 0L12 7l-1.4-1.4a5.2 5.2 0 0 0-7.4 7.4L12 21l8.8-8a5.2 5.2 0 0 0 0-7.4z" />
              </svg>
            </div>
            <div class="home-card-title">我的最愛</div>
            <div class="home-card-sub">常用路線與站牌收藏</div>
          </button>
        </div>

        <div id="homeShortcutsArea">${buildShortcutsHtml()}</div>
      </div>
    `;

    bindEvents(container);
    bindHeaderSearch();
  }

  function bindEvents(container) {
    container.querySelectorAll('[data-home-go]').forEach((card) => {
      card.addEventListener('click', () => {
        const target = card.dataset.homeGo;
        if (target === 'routes') {
          window.RouteView.showAllRoutes();
        }
        window.AppStore.setTab(target);
      });
    });

    container.querySelectorAll('[data-shortcut-route]').forEach((btn) => {
      btn.addEventListener('click', () => {
        window.AppStore.navigateToRoute(btn.dataset.shortcutRoute, btn.dataset.shortcutDir || 'outbound', 'home');
      });
    });

    const refreshBtn = container.querySelector('#homeRefreshBtn');
    if (refreshBtn) {
      refreshBtn.addEventListener('click', async () => {
        refreshBtn.disabled = true;
        refreshBtn.textContent = '…';
        try {
          if (window.AppStore.refreshTdx) {
            await window.AppStore.refreshTdx();
          }
        } finally {
          refreshBtn.disabled = false;
          refreshBtn.textContent = '↻';
        }
      });
    }
  }

  function buildSearchResultsHtml(query) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return '';

    const matchedRoutes = routes
      .filter((r) => String(r.number || '').toLowerCase().includes(q) || String(r.name || '').toLowerCase().includes(q))
      .slice(0, 8);

    const seenStops = new Set();
    const matchedStops = [];
    const allStops = Object.values(stops);
    for (let i = 0; i < allStops.length; i++) {
      const s = allStops[i];
      if (!s || !s.name) continue;
      if (!s.name.toLowerCase().includes(q)) continue;
      const n = normStopName(s.name);
      if (!n || seenStops.has(n)) continue;
      seenStops.add(n);
      matchedStops.push(s);
      if (matchedStops.length >= 6) break;
    }

    if (matchedRoutes.length === 0 && matchedStops.length === 0) {
      return `<div class="home-search-empty">找不到符合「${escapeHtml(query)}」的路線或站牌</div>`;
    }

    const routesHtml = matchedRoutes
      .map(
        (r) => `
        <button type="button" class="home-search-item" data-sr-type="route" data-sr-id="${escapeHtml(r.id)}">
          <span class="hs-badge ${r.tdxType === 'InterCity' ? 'intercity' : 'city'}">${escapeHtml(r.number)}</span>
          <span class="hs-text">${escapeHtml(r.name)}</span>
        </button>
      `
      )
      .join('');

    const stopsHtml = matchedStops
      .map(
        (s) => `
        <button type="button" class="home-search-item" data-sr-type="stop" data-sr-name="${escapeHtml(s.name)}">
          <span class="hs-badge stop">站牌</span>
          <span class="hs-text">${escapeHtml(s.name)}</span>
        </button>
      `
      )
      .join('');

    return routesHtml + stopsHtml;
  }

  function bindHeaderSearch() {
    if (searchBound) return;
    const input = document.getElementById('homeQuickSearchInput');
    const dropdown = document.getElementById('homeQuickSearchList');
    if (!input || !dropdown) return;
    searchBound = true;

    const closeDropdown = () => {
      dropdown.style.display = 'none';
    };

    const renderList = () => {
      const html = buildSearchResultsHtml(input.value);
      if (!html) {
        dropdown.innerHTML = '';
        closeDropdown();
        return;
      }
      dropdown.innerHTML = html;
      dropdown.style.display = 'block';
    };

    input.addEventListener('focus', renderList);
    input.addEventListener('input', renderList);

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const q = input.value.trim();
        if (!q) return;
        e.preventDefault();
        closeDropdown();
        input.blur();
        if (window.RouteView.setQuery) window.RouteView.setQuery(q);
        window.RouteView.showAllRoutes();
        window.AppStore.setTab('routes');
      } else if (e.key === 'Escape') {
        closeDropdown();
        input.blur();
      }
    });

    dropdown.addEventListener('mousedown', (e) => {
      const btn = e.target.closest('.home-search-item');
      if (!btn) return;
      e.preventDefault();
      closeDropdown();
      input.blur();

      if (btn.dataset.srType === 'route') {
        input.value = '';
        window.AppStore.navigateToRoute(btn.dataset.srId, 'outbound', 'home');
      } else if (btn.dataset.srType === 'stop') {
        const stopName = btn.dataset.srName || '';
        input.value = '';
        if (window.RouteView.setQuery) window.RouteView.setQuery(stopName);
        window.RouteView.showAllRoutes();
        window.AppStore.setTab('routes');
      }
    });

    input.addEventListener('blur', () => {
      setTimeout(closeDropdown, 160);
    });
  }

  function updateLive(container) {
    const clockEl = container.querySelector('#homeClockText');
    if (clockEl) clockEl.textContent = getClockText();
    const shortcutsEl = container.querySelector('#homeShortcutsArea');
    if (shortcutsEl) {
      shortcutsEl.innerHTML = buildShortcutsHtml();
      shortcutsEl.querySelectorAll('[data-shortcut-route]').forEach((btn) => {
        btn.addEventListener('click', () => {
          window.AppStore.navigateToRoute(btn.dataset.shortcutRoute, btn.dataset.shortcutDir || 'outbound', 'home');
        });
      });
    }
  }

  return { render, updateLive };
})();
