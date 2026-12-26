/**
 * 屏東公車通 - 應用程式主控制器、LocalStorage 狀態管理、彈窗與即時排程
 */

window.AppStore = (() => {
  const { stops } = window.PINGTUNG_DATA;

  const STORAGE_KEYS = {
    favRoutes: 'ptbus_fav_routes_v1',
    favStops: 'ptbus_fav_stops_v1',
    alerts: 'ptbus_alerts_v1',
    theme: 'ptbus_theme_v1',
    largeFont: 'ptbus_large_font_v1'
  };

  const state = {
    activeTab: 'home',
    favRoutes: loadJson(STORAGE_KEYS.favRoutes, ['509', '505']),
    favStopRoutes: loadJson(STORAGE_KEYS.favStops, [
      { routeId: '509', stopId: 'PT_STATION', dir: 'outbound' },
      { routeId: '505', stopId: 'NPTU_MINSHENG', dir: 'outbound' }
    ]),
    alerts: loadJson(STORAGE_KEYS.alerts, []),
    notifiedAlerts: new Set(),
    theme: localStorage.getItem(STORAGE_KEYS.theme) || 'light',
    largeFont: localStorage.getItem(STORAGE_KEYS.largeFont) === 'true',
    modalBusId: null
  };

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJson(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch {
      // ignore storage quota errors
    }
  }

  // --- 我的最愛 ---
  function isRouteFavorite(routeId) {
    return state.favRoutes.includes(routeId);
  }

  function toggleFavoriteRoute(routeId) {
    const idx = state.favRoutes.indexOf(routeId);
    let added = false;
    if (idx === -1) {
      state.favRoutes.push(routeId);
      added = true;
    } else {
      state.favRoutes.splice(idx, 1);
    }
    saveJson(STORAGE_KEYS.favRoutes, state.favRoutes);
    return added;
  }

  function getFavoriteRoutes() {
    return [...state.favRoutes];
  }

  function isStopRouteFavorite(routeId, stopId, dir) {
    return state.favStopRoutes.some(
      (x) => x.routeId === routeId && x.stopId === stopId && x.dir === dir
    );
  }

  function toggleFavoriteStopRoute(routeId, stopId, dir) {
    const idx = state.favStopRoutes.findIndex(
      (x) => x.routeId === routeId && x.stopId === stopId && x.dir === dir
    );
    let added = false;
    if (idx === -1) {
      state.favStopRoutes.push({ routeId, stopId, dir });
      added = true;
    } else {
      state.favStopRoutes.splice(idx, 1);
    }
    saveJson(STORAGE_KEYS.favStops, state.favStopRoutes);
    return added;
  }

  function getFavoriteStopRoutes() {
    return [...state.favStopRoutes];
  }

  // --- 到站提醒 ---
  function hasAlert(routeId, stopId, dir) {
    return state.alerts.some((a) => a.routeId === routeId && a.stopId === stopId && a.dir === dir);
  }

  function toggleAlert(routeId, stopId, dir) {
    const idx = state.alerts.findIndex(
      (a) => a.routeId === routeId && a.stopId === stopId && a.dir === dir
    );
    let active = false;
    if (idx === -1) {
      state.alerts.push({ routeId, stopId, dir });
      active = true;
    } else {
      state.alerts.splice(idx, 1);
      state.notifiedAlerts.delete(`${routeId}|${stopId}|${dir}`);
    }
    saveJson(STORAGE_KEYS.alerts, state.alerts);
    return active;
  }

  function getAlerts() {
    return [...state.alerts];
  }

  function checkAlerts() {
    state.alerts.forEach((a) => {
      const route = window.BusSimulator.getRouteById(a.routeId);
      if (!route) return;
      const idx = route.directions[a.dir].stops.indexOf(a.stopId);
      const eta = window.BusSimulator.getStopEta(a.routeId, a.dir, idx);
      const key = `${a.routeId}|${a.stopId}|${a.dir}`;
      if (eta && eta.minutes <= 3 && !state.notifiedAlerts.has(key)) {
        state.notifiedAlerts.add(key);
        const stopName = stops[a.stopId]?.name || a.stopId;
        showToast(`到站提醒：${route.number} 路即將抵達「${stopName}」（約 ${eta.minutes} 分）！`, 5000);
      } else if (eta && eta.minutes > 5) {
        state.notifiedAlerts.delete(key);
      }
    });
  }

  // --- 頁面導航 ---
  state.tabScrollTop = {};

  function tabToHash(tabName) {
    return tabName === 'crowding' ? 'crowd' : tabName;
  }

  function hashToTab(hashStr) {
    const clean = String(hashStr || '').replace(/^#/, '').trim().toLowerCase();
    if (clean === 'crowd' || clean === 'crowding') return 'crowding';
    if (['home', 'routes', 'nearby', 'planner', 'favorites'].includes(clean)) return clean;
    return 'home';
  }

  function setTab(tabName, options = {}) {
    const main = document.getElementById('appMain');
    if (main && state.activeTab) {
      state.tabScrollTop[state.activeTab] = main.scrollTop;
    }
    state.activeTab = tabName;
    const shell = document.querySelector('.app-shell');
    if (shell) shell.setAttribute('data-active-tab', tabName);

    document.querySelectorAll('.nav-tab-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabName);
    });

    if (!options.fromHash) {
      const nextHash = `#${tabToHash(tabName)}`;
      if (window.location.hash !== nextHash) {
        try {
          window.history.pushState({ tab: tabName }, '', nextHash);
        } catch {
          window.location.hash = nextHash;
        }
      }
    }

    renderActiveView(true);
    if (main) {
      if (options.restoreScroll && typeof state.tabScrollTop[tabName] === 'number') {
        const targetScroll = state.tabScrollTop[tabName];
        requestAnimationFrame(() => {
          main.scrollTop = targetScroll;
        });
      } else {
        main.scrollTop = 0;
      }
    }

    // 進入需要即時車輛清單的分頁時，若尚未同步全路線或資料過期，立即自動背景同步（不等人點進路線）
    if (tabName === 'routes' || tabName === 'crowding' || tabName === 'favorites') {
      ensureTdxSynced(false);
    }
  }

  function navigateToRoute(routeId, dir = 'outbound', fromTab = null) {
    const returnToTab = fromTab || (state.activeTab !== 'routes' ? state.activeTab : null);
    window.RouteView.openRoute(routeId, dir, returnToTab);
    setTab('routes');
  }

  function getActiveViewModule() {
    switch (state.activeTab) {
      case 'home':
        return window.HomeView;
      case 'routes':
        return window.RouteView;
      case 'nearby':
        return window.NearbyView;
      case 'planner':
        return window.PlannerView;
      case 'crowding':
        return window.CrowdingLabView;
      case 'favorites':
        return window.FavoritesView;
      default:
        return window.HomeView;
    }
  }

  function renderActiveView(fullRender = false) {
    const container = document.getElementById('appViewRoot');
    if (!container) return;
    const mod = getActiveViewModule();
    if (fullRender) {
      mod.render(container);
    } else if (mod.updateLive) {
      mod.updateLive(container);
    }
  }

  // --- 擁擠度快速回報彈窗 ---
  function openReportModal(busId) {
    const bus = window.BusSimulator.state.buses.find((b) => b.id === busId);
    if (!bus) return;
    state.modalBusId = busId;
    const route = window.BusSimulator.getRouteById(bus.routeId);
    const crowd = window.BusSimulator.getCrowdingInfo(bus.occupancy);
    const src = window.BusSimulator.getSourceBadge(bus.crowdingSource, bus.reportCount);

    const modal = document.getElementById('reportModal');
    const body = document.getElementById('reportModalBody');
    body.innerHTML = `
      <div class="modal-bus-summary">
        <div class="route-num-badge small" style="background:${route.color}">${route.number}</div>
        <div>
          <div class="mbs-title">${bus.plate} ｜ ${route.directions[bus.dir].label}</div>
          <div class="mbs-sub">目前狀態：<span class="crowd-pill ${crowd.colorClass}">${crowd.icon} ${crowd.label}</span></div>
          <div class="mbs-src">資料來源：${src}（更新於 ${bus.lastUpdated}）</div>
        </div>
      </div>

      <div class="form-row">
        <label for="modalReportNote">乘車補充說明（選填）：</label>
        <input id="modalReportNote" class="text-input plain" type="text" placeholder="例如：後面還有雙人座 / 走道已站滿" />
      </div>

      <div class="crowd-action-grid compact">
        <button class="crowd-vote-btn vote-comfortable" data-modal-vote="comfortable">
          <span class="vote-emoji">${window.Icons.dot('comfortable')}</span>
          <strong>有空位</strong>
          <small>尚有不少座位</small>
        </button>
        <button class="crowd-vote-btn vote-moderate" data-modal-vote="moderate">
          <span class="vote-emoji">${window.Icons.dot('moderate')}</span>
          <strong>快滿座</strong>
          <small>僅剩零星座位</small>
        </button>
        <button class="crowd-vote-btn vote-crowded" data-modal-vote="crowded">
          <span class="vote-emoji">${window.Icons.dot('crowded')}</span>
          <strong>無座擁擠</strong>
          <small>已無座需站立</small>
        </button>
      </div>
    `;

    body.querySelectorAll('[data-modal-vote]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const note = body.querySelector('#modalReportNote')?.value || '';
        window.BusSimulator.submitCrowdReport(bus.id, btn.dataset.modalVote, note);
        closeReportModal();
        showToast(`已送出 ${bus.plate} 擁擠度回報，感謝協助通勤族！`);
        renderActiveView(false);
      });
    });

    modal.classList.add('open');
  }

  function closeReportModal() {
    document.getElementById('reportModal')?.classList.remove('open');
  }

  // --- TDX API 與系統設定彈窗 ---
  function openSettingsModal() {
    const modal = document.getElementById('settingsModal');
    const tdx = window.BusSimulator.state.tdxConfig;
    const statusEl = document.getElementById('tdxSyncStatusText');
    const idEl = document.getElementById('tdxClientIdInput');
    const secEl = document.getElementById('tdxClientSecretInput');
    if (statusEl) statusEl.textContent = tdx.lastSyncStatus;
    if (idEl) idEl.value = tdx.clientId;
    if (secEl) secEl.value = tdx.clientSecret;
    modal.classList.add('open');
  }

  function closeSettingsModal() {
    document.getElementById('settingsModal')?.classList.remove('open');
  }

  // --- 當日時刻表彈窗 ---
  function openTimetableModal(routeId) {
    const route = window.BusSimulator.getRouteById(routeId);
    if (!route) return;
    const modal = document.getElementById('timetableModal');
    const titleEl = document.getElementById('timetableModalTitle');
    const bodyEl = document.getElementById('timetableModalBody');
    if (titleEl) titleEl.innerHTML = `${window.Icons.svg('calendar')} ${route.number} 路 當日發車時刻表`;

    const now = new Date();
    const nowMins = now.getHours() * 60 + now.getMinutes();

    const renderDirGrid = (dirKey) => {
      const dirObj = route.directions[dirKey];
      const list = dirObj.timetable || [];
      let foundNext = false;
      return `
        <div class="settings-section">
          <h4>${dirObj.label}（共 ${list.length} 班）</h4>
          <div class="timetable-grid">
            ${list
              .map((hhmm) => {
                const [h, m] = hhmm.split(':').map(Number);
                const mins = h * 60 + m;
                let cls = 'tt-chip';
                if (mins < nowMins) {
                  cls += ' passed';
                } else if (!foundNext) {
                  foundNext = true;
                  cls += ' next-up';
                }
                return `<div class="${cls}">${hhmm}</div>`;
              })
              .join('')}
          </div>
        </div>
      `;
    };

    if (bodyEl) {
      bodyEl.innerHTML = `
        <p class="hint-text" style="margin-top:0;">目前台灣時間：<b>${now.toLocaleTimeString('zh-TW', { hour12: false, hour: '2-digit', minute: '2-digit' })}</b>（綠框為下一班即將發車，刪除線為今日已發班次）</p>
        ${renderDirGrid('outbound')}
        ${renderDirGrid('inbound')}
        <div style="margin-top:10px;text-align:right;">
          <a href="https://ebus.pthg.gov.tw/" target="_blank" rel="noopener" class="btn-outline-xs ebus-ext-link">${window.Icons.svg('globe')} 前往屏東縣官方即時動態網查核</a>
        </div>
      `;
    }
    modal?.classList.add('open');
  }

  function closeTimetableModal() {
    document.getElementById('timetableModal')?.classList.remove('open');
  }

  // --- 統一 ETA Badge 樣式產生器（對齊屏東官方動態網視覺語意） ---
  function getEtaBadgeClass(eta, isLast = false) {
    if (isLast) return 'eta-badge eta-end';
    if (!eta) return 'eta-badge eta-normal';
    switch (eta.badgeKind) {
      case 'arriving':
        return 'eta-badge eta-arriving pulse';
      case 'soon':
        return 'eta-badge eta-soon pulse';
      case 'countdown':
        return 'eta-badge eta-countdown';
      case 'clock':
        return 'eta-badge eta-clock';
      case 'due':
        return 'eta-badge eta-due';
      case 'no_service':
        return 'eta-badge eta-no-service';
      default:
        return 'eta-badge eta-normal';
    }
  }

  const TDX_POLL_INTERVAL_MS = 20000;
  let tdxSyncing = false;
  let tdxSlowTimer = null;
  let tdxSlowNotice = false;
  let tdxLastSyncAtMs = 0;
  let tdxLastSyncOk = false;

  function updateProgressBars() {
    const tracks = [
      document.getElementById('tdxProgressTrack'),
      document.getElementById('homeProgressTrack')
    ].filter(Boolean);
    const fills = [
      document.getElementById('tdxProgressFill'),
      document.getElementById('homeProgressFill')
    ].filter(Boolean);
    if (tracks.length === 0) return;

    if (tdxSyncing) {
      tracks.forEach((t) => {
        t.classList.add('is-loading');
        t.classList.remove('is-paused');
      });
      return;
    }

    tracks.forEach((t) => t.classList.remove('is-loading'));
    if (!tdxLastSyncOk || !tdxLastSyncAtMs) {
      tracks.forEach((t) => t.classList.add('is-paused'));
      fills.forEach((f) => { f.style.width = '0%'; });
      return;
    }

    tracks.forEach((t) => t.classList.remove('is-paused'));
    const elapsed = Math.max(0, Date.now() - tdxLastSyncAtMs);
    const pct = Math.min(100, Math.max(0, (elapsed / TDX_POLL_INTERVAL_MS) * 100));
    fills.forEach((f) => { f.style.width = `${pct.toFixed(1)}%`; });
  }

  function syncModeToolbarUi() {
    const clockEl = document.getElementById('simClockText');
    const homeClockEl = document.getElementById('homeClockText');
    const refreshBtn = document.getElementById('btnRefreshTdx');
    const homeRefreshBtn = document.getElementById('homeRefreshBtn');

    let text;
    if (tdxSyncing) {
      text = tdxSlowNotice ? '連線較慢，請再稍等一下…' : '資料更新中，請稍等…';
    } else {
      const nowStr = new Date().toLocaleTimeString('zh-TW', { hour12: false, hour: '2-digit', minute: '2-digit' });
      const syncTime = window.BusSimulator.state.tdxConfig.lastSyncTime;
      text = window.BusSimulator.state.tdxConfig.enabled
        ? `TDX 官方即時 (${syncTime ? syncTime.slice(0, 5) : nowStr})`
        : 'TDX 官方即時（暫未連線）';
    }

    if (clockEl) {
      clockEl.innerHTML = tdxSyncing
        ? `<span class="inline-loading-note"><span class="inline-spinner" aria-hidden="true"></span>${text}</span>`
        : text;
    }
    if (homeClockEl) {
      homeClockEl.innerHTML = tdxSyncing
        ? `<span class="inline-loading-note"><span class="inline-spinner" aria-hidden="true"></span>${text}</span>`
        : text;
    }
    [refreshBtn, homeRefreshBtn].forEach((b) => {
      if (!b) return;
      b.disabled = tdxSyncing;
      b.classList.toggle('is-spinning', tdxSyncing);
    });
    updateProgressBars();
  }

  // --- 主題與無障礙大字體 ---
  function applyAccessibilitySettings() {
    document.documentElement.setAttribute('data-theme', state.theme);
    document.documentElement.classList.toggle('large-font', state.largeFont);
    const fontBtn = document.getElementById('toggleFontBtn');
    const themeBtn = document.getElementById('toggleThemeBtn');
    if (fontBtn) fontBtn.textContent = state.largeFont ? 'A-' : 'A+';
    if (themeBtn) themeBtn.innerHTML = state.theme === 'dark' ? window.Icons.svg('sun') : window.Icons.svg('moon');
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', state.theme === 'dark' ? '#0F2A28' : '#1F4E4A');
  }

  // --- Toast 提示 ---
  let toastTimer = null;
  function showToast(msg, duration = 2800) {
    const el = document.getElementById('appToast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), duration);
  }

  // --- 啟動應用 ---
  function bootstrap() {
    applyAccessibilitySettings();

    // 底部導覽列
    document.querySelectorAll('.nav-tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.tab === 'routes' && state.activeTab === 'routes') {
          window.RouteView.showAllRoutes();
          renderActiveView(true);
          return;
        }
        setTab(btn.dataset.tab);
      });
    });

    // 頂部工具列
    document.getElementById('toggleThemeBtn')?.addEventListener('click', () => {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      localStorage.setItem(STORAGE_KEYS.theme, state.theme);
      applyAccessibilitySettings();
      if (window.HomeView?.setBannerByTheme) {
        window.HomeView.setBannerByTheme(state.theme);
      }
    });

    document.getElementById('toggleFontBtn')?.addEventListener('click', () => {
      state.largeFont = !state.largeFont;
      localStorage.setItem(STORAGE_KEYS.largeFont, String(state.largeFont));
      applyAccessibilitySettings();
      showToast(state.largeFont ? '已開啟長輩/戶外大字體模式' : '已切換回標準字體');
    });

    document.getElementById('openSettingsBtn')?.addEventListener('click', openSettingsModal);
    document.getElementById('closeSettingsModalBtn')?.addEventListener('click', closeSettingsModal);
    document.getElementById('closeReportModalBtn')?.addEventListener('click', closeReportModal);
    document.getElementById('closeTimetableModalBtn')?.addEventListener('click', closeTimetableModal);

    // 返回首頁入口（房子圖示按鈕 + 點擊標題）
    document.getElementById('homeBackBtn')?.addEventListener('click', () => setTab('home'));
    const brandHome = document.getElementById('brandHomeTrigger');
    if (brandHome) {
      brandHome.addEventListener('click', () => setTab('home'));
      brandHome.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          setTab('home');
        }
      });
    }

    // 支援瀏覽器上一頁 / URL hash 切換
    window.addEventListener('hashchange', () => {
      const next = hashToTab(window.location.hash);
      if (next !== state.activeTab) {
        if (next === 'routes') window.RouteView.showAllRoutes();
        setTab(next, { fromHash: true, restoreScroll: true });
      }
    });

    // 純 TDX 即時模式：手動或自動全路線同步（防連點＋4 秒慢速提醒）
    const runTdxSync = async ({ manual = false } = {}) => {
      if (tdxSyncing) return { ok: false, pending: true };
      tdxSyncing = true;
      tdxSlowNotice = false;
      clearTimeout(tdxSlowTimer);
      tdxSlowTimer = setTimeout(() => {
        if (tdxSyncing) {
          tdxSlowNotice = true;
          syncModeToolbarUi();
        }
      }, 4000);
      syncModeToolbarUi();
      renderActiveView(false);
      let res = { ok: false };
      try {
        res = await window.BusSimulator.tryAutoConnectCloudTdx();
        tdxLastSyncOk = Boolean(res && res.ok);
        if (tdxLastSyncOk) tdxLastSyncAtMs = Date.now();
        const active = window.BusSimulator.state.activeDetailRoute;
        if (active) {
          await window.BusSimulator.fetchSingleRouteLive(active.parentRoute || active.number, active.tdxType || 'City');
        }
        if (manual) {
          showToast(res && res.ok ? '已更新 TDX 最新即時動態' : '目前無法連線 TDX，請稍後再試', 2400);
        }
      } finally {
        clearTimeout(tdxSlowTimer);
        tdxSyncing = false;
        tdxSlowNotice = false;
        syncModeToolbarUi();
        renderActiveView(true);
      }
      return res;
    };

    const ensureTdxSyncedImpl = (force = false) => {
      const cfg = window.BusSimulator.state.tdxConfig;
      const stale = !tdxLastSyncAtMs || Date.now() - tdxLastSyncAtMs > TDX_POLL_INTERVAL_MS;
      if (force || !cfg.enabled || !cfg.allRoutesSynced || stale) {
        return runTdxSync({ manual: false });
      }
      return Promise.resolve({ ok: true, cached: true });
    };

    const refreshTdx = () => runTdxSync({ manual: true });
    window.AppStore.refreshTdx = refreshTdx;
    window.AppStore.ensureTdxSynced = ensureTdxSyncedImpl;
    document.getElementById('btnRefreshTdx')?.addEventListener('click', refreshTdx);

    // 點擊彈窗遮罩關閉
    document.querySelectorAll('.modal-backdrop').forEach((m) => {
      m.addEventListener('click', (e) => {
        if (e.target === m) m.classList.remove('open');
      });
    });

    // TDX 設定測試按鈕
    document.getElementById('btnTestTdx')?.addEventListener('click', async () => {
      const cid = document.getElementById('tdxClientIdInput')?.value || '';
      const csec = document.getElementById('tdxClientSecretInput')?.value || '';
      const statusEl = document.getElementById('tdxSyncStatusText');
      if (statusEl) statusEl.textContent = '正在驗證並透過本機代理同步 TDX 屏東公車即時動態...';
      const res = await window.BusSimulator.testAndSyncTdx(cid, csec);
      if (statusEl) statusEl.textContent = res.message;
      syncModeToolbarUi();
      renderActiveView(true);
      showToast(res.message, 3500);
    });

    // 初次渲染（依 URL hash 決定，預設為 home 主介面）
    const initialTab = hashToTab(window.location.hash);
    state.activeTab = initialTab;
    const shell = document.querySelector('.app-shell');
    if (shell) shell.setAttribute('data-active-tab', initialTab);
    if (initialTab === 'routes') window.RouteView.showAllRoutes();
    document.querySelectorAll('.nav-tab-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === initialTab);
    });
    if (!window.location.hash) {
      try {
        window.history.replaceState({ tab: initialTab }, '', `#${tabToHash(initialTab)}`);
      } catch {
        // ignore history error
      }
    }
    syncModeToolbarUi();
    renderActiveView(true);

    // 優先載入靜態路線索引檔 js/data/routes-index.json，只在即時動態時呼叫 /api/tdx/live
    tdxSyncing = true;
    tdxSlowNotice = false;
    clearTimeout(tdxSlowTimer);
    tdxSlowTimer = setTimeout(() => {
      if (tdxSyncing) {
        tdxSlowNotice = true;
        syncModeToolbarUi();
      }
    }, 4000);
    syncModeToolbarUi();

    window.BusSimulator.loadStaticRoutesIndex().then((idxRes) => {
      if (idxRes && idxRes.ok) renderActiveView(true);
      return window.BusSimulator.tryAutoConnectCloudTdx();
    }).then((res) => {
      tdxLastSyncOk = Boolean(res && res.ok);
      if (tdxLastSyncOk) tdxLastSyncAtMs = Date.now();
      if (res && res.ok) {
        showToast('已自動連線雲端 TDX 即時動態（無需輸入金鑰）', 3200);
      }
    }).finally(() => {
      clearTimeout(tdxSlowTimer);
      tdxSyncing = false;
      tdxSlowNotice = false;
      syncModeToolbarUi();
      renderActiveView(true);
    });

    // 訂閱引擎更新並定時推進（同步更新 2px 進度條）
    let lastKnownSyncTime = window.BusSimulator.state.tdxConfig.lastSyncTime || '';
    window.BusSimulator.subscribe(() => {
      const curSyncTime = window.BusSimulator.state.tdxConfig.lastSyncTime || '';
      if (window.BusSimulator.state.tdxConfig.enabled && curSyncTime && curSyncTime !== lastKnownSyncTime) {
        lastKnownSyncTime = curSyncTime;
        tdxLastSyncOk = true;
        tdxLastSyncAtMs = Date.now();
      }
      syncModeToolbarUi();
      renderActiveView(false);
      checkAlerts();
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        updateProgressBars();
      }
    });

    setInterval(() => {
      window.BusSimulator.tick();
      updateProgressBars();
    }, 500);

    // 註冊輕量 Service Worker（僅限 https 或 localhost，避免 file:// 報錯）
    if (
      'serviceWorker' in navigator &&
      (window.location.protocol === 'https:' ||
        window.location.hostname === 'localhost' ||
        window.location.hostname === '127.0.0.1')
    ) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  document.addEventListener('DOMContentLoaded', bootstrap);

  function ensureTdxSynced() {
    if (window.AppStore && typeof window.AppStore.ensureTdxSynced === 'function' && window.AppStore.ensureTdxSynced !== ensureTdxSynced) {
      return window.AppStore.ensureTdxSynced(false);
    }
    return Promise.resolve({ ok: false });
  }

  return {
    isRouteFavorite,
    toggleFavoriteRoute,
    getFavoriteRoutes,
    isStopRouteFavorite,
    toggleFavoriteStopRoute,
    getFavoriteStopRoutes,
    hasAlert,
    toggleAlert,
    getAlerts,
    setTab,
    navigateToRoute,
    openReportModal,
    closeReportModal,
    openTimetableModal,
    getEtaBadgeClass,
    showToast,
    isTdxSyncing: () => tdxSyncing,
    hasTdxFailed: () => !tdxSyncing && !window.BusSimulator.state.tdxConfig.enabled,
    ensureTdxSynced,
    refreshTdx: () => document.getElementById('btnRefreshTdx')?.click()
  };
})();
