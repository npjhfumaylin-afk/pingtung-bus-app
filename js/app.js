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
    activeTab: 'routes',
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
        showToast(`🔔 到站提醒：${route.number} 路即將抵達「${stopName}」（約 ${eta.minutes} 分）！`, 5000);
      } else if (eta && eta.minutes > 5) {
        state.notifiedAlerts.delete(key);
      }
    });
  }

  // --- 頁面導航 ---
  function setTab(tabName) {
    state.activeTab = tabName;
    document.querySelectorAll('.nav-tab-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabName);
    });
    renderActiveView(true);
    const main = document.getElementById('appMain');
    if (main) main.scrollTop = 0;
  }

  function navigateToRoute(routeId, dir = 'outbound') {
    window.RouteView.openRoute(routeId, dir);
    setTab('routes');
  }

  function getActiveViewModule() {
    switch (state.activeTab) {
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
        return window.RouteView;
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
        <input id="modalReportNote" class="text-input plain" type="text" placeholder="例如：站位還很多 / 擠不上請等下一班" />
      </div>

      <div class="crowd-action-grid compact">
        <button class="crowd-vote-btn vote-comfortable" data-modal-vote="comfortable">
          <span class="vote-emoji">🟢</span>
          <strong>有座位</strong>
        </button>
        <button class="crowd-vote-btn vote-moderate" data-modal-vote="moderate">
          <span class="vote-emoji">🟡</span>
          <strong>微擠</strong>
        </button>
        <button class="crowd-vote-btn vote-crowded" data-modal-vote="crowded">
          <span class="vote-emoji">🔴</span>
          <strong>客滿</strong>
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
    if (titleEl) titleEl.textContent = `📅 ${route.number} 路 當日發車時刻表`;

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
          <a href="https://ebus.pthg.gov.tw/" target="_blank" rel="noopener" class="btn-outline-xs ebus-ext-link">🌐 前往屏東縣官方即時動態網查核</a>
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

  function syncModeToolbarUi() {
    const mode = window.BusSimulator.state.dataMode;
    document.getElementById('btnModeTimetable')?.classList.toggle('active', mode === 'timetable');
    document.getElementById('btnModeDemo')?.classList.toggle('active', mode === 'demo');
    document.getElementById('btnModeTdx')?.classList.toggle('active', mode === 'tdx');

    const speedGrp = document.getElementById('demoSpeedGroup');
    if (speedGrp) speedGrp.style.display = mode === 'demo' ? 'inline-flex' : 'none';

    const clockEl = document.getElementById('simClockText');
    if (clockEl) {
      const nowStr = new Date().toLocaleTimeString('zh-TW', { hour12: false, hour: '2-digit', minute: '2-digit' });
      if (mode === 'tdx') {
        clockEl.textContent = `TDX 官方即時 (${nowStr})`;
      } else if (mode === 'timetable') {
        clockEl.textContent = `真實時刻 ${nowStr}`;
      } else {
        clockEl.textContent = '模擬展示運轉中';
      }
    }
  }

  // --- 主題與無障礙大字體 ---
  function applyAccessibilitySettings() {
    document.documentElement.setAttribute('data-theme', state.theme);
    document.documentElement.classList.toggle('large-font', state.largeFont);
    const fontBtn = document.getElementById('toggleFontBtn');
    const themeBtn = document.getElementById('toggleThemeBtn');
    if (fontBtn) fontBtn.textContent = state.largeFont ? 'A-' : 'A+';
    if (themeBtn) themeBtn.textContent = state.theme === 'dark' ? '☀️' : '🌙';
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

    // 模式切換按鈕（真實時刻 / 模擬展示 / TDX 官方即時）
    document.getElementById('btnModeTimetable')?.addEventListener('click', () => {
      window.BusSimulator.setDataMode('timetable');
      syncModeToolbarUi();
      renderActiveView(true);
      showToast('已切換為「真實時刻模式」：依目前台灣時間與官方時刻表演算');
    });

    document.getElementById('btnModeDemo')?.addEventListener('click', () => {
      window.BusSimulator.setDataMode('demo');
      syncModeToolbarUi();
      renderActiveView(true);
      showToast('已切換為「模擬展示模式」：可調整 1x / 3x / 6x 觀察動態');
    });

    document.getElementById('btnModeTdx')?.addEventListener('click', () => {
      if (!window.BusSimulator.state.tdxConfig.enabled) {
        openSettingsModal();
        showToast('請先於設定中輸入免費申請的 TDX 金鑰即可啟用官方即時動態');
        return;
      }
      window.BusSimulator.setDataMode('tdx');
      syncModeToolbarUi();
      renderActiveView(true);
      showToast('已切換為「官方 TDX 即時模式」');
    });

    // 點擊彈窗遮罩關閉
    document.querySelectorAll('.modal-backdrop').forEach((m) => {
      m.addEventListener('click', (e) => {
        if (e.target === m) m.classList.remove('open');
      });
    });

    // 模擬速度控制列
    document.getElementById('simPauseBtn')?.addEventListener('click', (e) => {
      const next = !window.BusSimulator.state.paused;
      window.BusSimulator.setPaused(next);
      e.target.textContent = next ? '▶' : '⏸';
    });

    document.querySelectorAll('[data-sim-speed]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mult = Number(btn.dataset.simSpeed);
        window.BusSimulator.setSpeedMultiplier(mult);
        document.querySelectorAll('[data-sim-speed]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        showToast(`動態模擬速度已調整為 ${mult}x`);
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

    // 初次渲染
    syncModeToolbarUi();
    renderActiveView(true);

    // 優先載入靜態路線索引檔 js/data/routes-index.json，只在即時動態時呼叫 /api/tdx/live
    window.BusSimulator.loadStaticRoutesIndex().then((idxRes) => {
      if (idxRes && idxRes.ok) renderActiveView(true);
      return window.BusSimulator.tryAutoConnectCloudTdx();
    }).then((res) => {
      if (res && res.ok) {
        syncModeToolbarUi();
        renderActiveView(true);
        showToast('已自動連線雲端 TDX 即時動態（無需輸入金鑰）', 3200);
      }
    });

    // 訂閱模擬引擎更新並定時推進（每 500ms 更新一次，平滑移動公車）
    window.BusSimulator.subscribe(() => {
      syncModeToolbarUi();
      renderActiveView(false);
      checkAlerts();
    });

    setInterval(() => {
      window.BusSimulator.tick();
    }, 500);
  }

  document.addEventListener('DOMContentLoaded', bootstrap);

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
    showToast
  };
})();
