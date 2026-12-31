/**
 * 功能 5：混合式公車擁擠度中心（群眾回報即時牆 + ESP32 被動式無線訊號偵測實驗室）
 * 對應對話第二段與 MVP 第三階段核心亮點
 */

window.CrowdingLabView = (() => {
  const { routes } = window.PINGTUNG_DATA;

  const ENABLE_ESP32_UI = false; // 暫時隱藏 ESP32 / AIoT 硬體感測介面，保留底層程式碼以便日後恢復
  const DEFAULT_VISIBLE_BUSES = 30;

  const LEVEL_TO_TEXT = {
    comfortable: '有空位',
    moderate: '快滿座',
    crowded: '無座擁擠'
  };
  const TEXT_TO_LEVEL = {
    有空位: 'comfortable',
    快滿座: 'moderate',
    無座擁擠: 'crowded'
  };

  // 清掉 localStorage 中舊版擁擠度用語（微擠(有站位)、有座位）
  function sanitizeLegacyLocalReports() {
    try {
      const raw = localStorage.getItem('ptbus_crowd_reports_v1');
      if (!raw) return;
      const list = JSON.parse(raw);
      if (!Array.isArray(list)) return;
      let changed = false;
      const cleaned = list.map((item) => {
        if (!item || typeof item.note !== 'string') return item;
        const nextNote = item.note
          .replace(/微擠\s*[（(]有站位[）)]/g, '快滿座')
          .replace(/有座位/g, '有空位');
        if (nextNote !== item.note) {
          changed = true;
          return { ...item, note: nextNote };
        }
        return item;
      });
      if (changed) localStorage.setItem('ptbus_crowd_reports_v1', JSON.stringify(cleaned));
    } catch {
      // ignore storage errors
    }
  }
  sanitizeLegacyLocalReports();

  const localState = {
    subTab: 'crowd', // 'crowd' | 'esp32'
    selectedRouteId: '',
    selectedBusId: '',
    routeFilterQuery: '',
    noteInput: '',
    showAllBuses: false,
    sharedReports: [],
    sharedStatus: 'idle', // 'idle' | 'loading' | 'ok' | 'unbound' | 'error'
    sharedError: '',
    submitting: false,
    loadedKey: ''
  };
  const arriveSentKeys = new Set();

  function formatRelativeTime(createdAt) {
    const ts = Number(createdAt);
    if (!Number.isFinite(ts) || ts <= 0) return '';
    const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diffSec < 60) return '剛剛';
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin} 分鐘前`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr} 小時前`;
    try {
      return new Date(ts).toLocaleTimeString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false, hour: '2-digit', minute: '2-digit' });
    } catch {
      return '較早';
    }
  }

  async function fetchSharedReports(container, routeId = '') {
    if (window.location.protocol === 'file:') {
      localState.sharedStatus = 'unbound';
      localState.sharedError = '本機檔案模式無法連線共用擁擠回報 API';
      updateReportsFeedDom(container);
      return;
    }
    const reqKey = routeId || '__ALL__';
    localState.sharedStatus = 'loading';
    localState.loadedKey = reqKey;
    updateReportsFeedDom(container);

    try {
      const qs = routeId ? `?routeId=${encodeURIComponent(routeId)}` : '';
      const res = await fetch(`/api/crowd-reports${qs}`, { method: 'GET' });
      if (res.status === 503) {
        const j = await res.json().catch(() => ({}));
        if (localState.loadedKey !== reqKey) return;
        localState.sharedStatus = 'unbound';
        localState.sharedError = j.error || '尚未綁定共用資料庫（CROWD_KV），目前無法同步給其他乘客';
        localState.sharedReports = [];
        updateReportsFeedDom(container);
        return;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (localState.loadedKey !== reqKey) return;
      localState.sharedReports = Array.isArray(json.reports) ? json.reports : [];
      localState.sharedStatus = 'ok';
      localState.sharedError = '';
      if (window.BusSimulator.setSharedCrowdReports) {
        window.BusSimulator.setSharedCrowdReports(localState.sharedReports);
      }
      updateReportsFeedDom(container);
      checkAndNotifyArrivedReports(container);
    } catch (err) {
      if (localState.loadedKey !== reqKey) return;
      localState.sharedStatus = 'error';
      localState.sharedError = err?.message || '共用回報暫時無法取得';
      updateReportsFeedDom(container);
    }
  }

  function checkAndNotifyArrivedReports(container) {
    if (localState.sharedStatus !== 'ok' || !localState.selectedRouteId) return;
    const route = window.BusSimulator.getRouteById(localState.selectedRouteId);
    if (!route) return;
    const rStatus = window.BusSimulator.state.routeLiveStatus[route.number] || 'idle';
    if (rStatus !== 'ok') return;

    const routeBuses = getSelectedRouteBuses();
    const now = Date.now();
    const targets = localState.sharedReports.filter((rep) => {
      if (!rep || rep.terminalArrivedAt || !rep.plateNumb) return false;
      if (String(rep.routeId || '') !== String(route.id)) return false;
      if (now >= Number(rep.expiresAt || 0)) return false;
      const sendKey = `${rep.subRouteId}|${rep.direction}|${rep.plateNumb}`;
      if (arriveSentKeys.has(sendKey)) return false;

      const repDirStr = String(rep.direction ?? '');
      const matched = routeBuses.find((b) => String(b.plate) === String(rep.plateNumb));
      if (!matched) return true; // 車已消失

      const busDirCode = matched.dir === 'inbound' ? '1' : '0';
      if (repDirStr !== '' && busDirCode !== repDirStr) return true; // 已反方向

      const stopIds = route.directions?.[matched.dir]?.stops || [];
      const curSeq = Math.floor(matched.progress) + 1;
      const termSeq = Number(rep.terminalStopSeq) || stopIds.length;
      if (stopIds.length > 0 && curSeq >= termSeq) return true; // 已達終點站
      return false;
    });

    targets.forEach((rep) => {
      const subRouteId = String(rep.subRouteId || rep.routeId || '');
      const direction = String(rep.direction ?? '0');
      const plateNumb = String(rep.plateNumb || '');
      const sendKey = `${subRouteId}|${direction}|${plateNumb}`;
      arriveSentKeys.add(sendKey);

      fetch('/api/crowd-reports/arrive', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subRouteId, direction, plateNumb })
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          if (!j || !j.ok) return;
          localState.sharedReports = localState.sharedReports.map((item) =>
            String(item.subRouteId || item.routeId || '') === subRouteId &&
            String(item.direction ?? '0') === direction &&
            String(item.plateNumb || '') === plateNumb &&
            !item.terminalArrivedAt
              ? { ...item, terminalArrivedAt: j.terminalArrivedAt || Date.now(), expiresAt: j.expiresAt || Date.now() + 600000 }
              : item
          );
          if (window.BusSimulator.setSharedCrowdReports) {
            window.BusSimulator.setSharedCrowdReports(localState.sharedReports);
          }
          updateReportsFeedDom(container);
        })
        .catch(() => {
          arriveSentKeys.delete(sendKey);
        });
    });
  }

  function updateReportsFeedDom(container) {
    const feedEl = container.querySelector('#reportsFeedList');
    if (feedEl) {
      feedEl.innerHTML = renderReportsFeedHtml(localState.sharedReports);
    }
  }

  function getFilteredSortedRoutes() {
    const q = (localState.routeFilterQuery || '').trim().toLowerCase();
    const sorted = [...routes].sort((a, b) =>
      String(a.number).localeCompare(String(b.number), 'zh-Hant', { numeric: true })
    );
    if (!q) return sorted;
    return sorted.filter(
      (r) =>
        String(r.number || '').toLowerCase().includes(q) ||
        String(r.name || '').toLowerCase().includes(q)
    );
  }

  function renderRouteOptionsHtml(filteredRoutes) {
    if (filteredRoutes.length === 0) {
      return '<option value="">找不到符合篩選條件的路線</option>';
    }
    const placeholder = `<option value="">請選擇路線（選取後才會抓取該路線即時車輛）</option>`;
    return (
      placeholder +
      filteredRoutes
        .map(
          (r) =>
            `<option value="${escapeHtml(r.id)}" ${r.id === localState.selectedRouteId ? 'selected' : ''}>${escapeHtml(r.number)} 路 — ${escapeHtml(String(r.name || '').replace(/\s*⇄\s*/g, ' → '))}</option>`
        )
        .join('')
    );
  }

  function getSortedRouteBuses(buses) {
    const sourceRank = (b) => (b.crowdingSource === 'crowd' || b.crowdingSource === 'esp32' ? 0 : 1);
    const levelRank = (b) => {
      const lv = window.BusSimulator.getCrowdingInfo(b.occupancy).level;
      return lv === 'crowded' ? 0 : lv === 'moderate' ? 1 : 2;
    };

    return [...(buses || [])].sort((a, b) => {
      const sr = sourceRank(a) - sourceRank(b);
      if (sr !== 0) return sr;
      const lr = levelRank(a) - levelRank(b);
      if (lr !== 0) return lr;
      return String(a.plate || '').localeCompare(String(b.plate || ''));
    });
  }

  function getVisibleReports(allReports) {
    const list = Array.isArray(allReports) ? allReports : [];
    const now = Date.now();
    const active = list.filter((rep) => rep && (!rep.expiresAt || now < Number(rep.expiresAt)));
    if (!localState.selectedRouteId) return active;
    const activeRoute = window.BusSimulator.getRouteById(localState.selectedRouteId);
    if (!activeRoute) return active;
    return active.filter((rep) => String(rep.routeId || '') === String(activeRoute.id));
  }

  function renderReportsFeedHtml(allReports) {
    if (localState.sharedStatus === 'loading') {
      return `<div class="empty-hint" style="padding:18px 12px;text-align:center;color:var(--text-muted,#64748b);font-size:0.88rem;">共用回報載入中，請稍等…</div>`;
    }
    if (localState.sharedStatus === 'unbound') {
      return `<div class="empty-hint" style="padding:16px 12px;text-align:center;color:var(--brand-orange,#C06344);font-size:0.86rem;">尚未綁定共用資料庫（CROWD_KV），目前無法讀取或發佈給其他乘客。</div>`;
    }
    if (localState.sharedStatus === 'error') {
      return `<div class="empty-hint" style="padding:16px 12px;text-align:center;color:var(--text-muted,#64748b);font-size:0.86rem;">暫無法取得共用回報紀錄（${escapeHtml(localState.sharedError)}）。</div>`;
    }

    const reports = getVisibleReports(allReports);
    const activeRoute = localState.selectedRouteId ? window.BusSimulator.getRouteById(localState.selectedRouteId) : null;
    if (reports.length === 0) {
      return `<div class="empty-hint" style="padding:18px 12px;text-align:center;color:var(--text-muted,#64748b);font-size:0.9rem;">${
        activeRoute
          ? `目前 ${escapeHtml(activeRoute.number)} 路尚無乘客即時回報，歡迎搭車時點擊上方回報分享車內人潮！`
          : '目前尚無乘客即時回報，歡迎搭車時點擊上方回報分享車內人潮！'
      }</div>`;
    }
    const now = Date.now();
    return reports
      .map((rep) => {
        const levelKey = TEXT_TO_LEVEL[rep.level] || rep.level || 'comfortable';
        const cls =
          levelKey === 'comfortable'
            ? 'crowd-comfortable'
            : levelKey === 'moderate'
            ? 'crowd-moderate'
            : 'crowd-crowded';
        const icon = window.Icons.dot(levelKey);
        const dirText = rep.headsign
          ? `往 ${rep.headsign}`
          : String(rep.direction) === '1'
          ? '返程'
          : '去程';
        const relTime = formatRelativeTime(rep.createdAt);
        const arrivedHint = rep.terminalArrivedAt
          ? `｜已達終點，約 ${Math.max(1, Math.ceil((Number(rep.expiresAt || now) - now) / 60000))} 分後清除`
          : '';
        return `
          <div class="report-feed-item">
            <div class="rf-left">
              <span class="crowd-pill ${cls}">${icon} ${escapeHtml(rep.routeName || rep.routeId)}路 (${escapeHtml(rep.plateNumb || '')})</span>
              <span class="rf-dir">${escapeHtml(dirText)}・${escapeHtml(LEVEL_TO_TEXT[levelKey] || rep.level)}</span>
              ${rep.note ? `<p class="rf-note">${escapeHtml(rep.note)}</p>` : ''}
              ${arrivedHint ? `<p class="rf-note" style="opacity:0.78;font-size:0.76rem;">${escapeHtml(arrivedHint.slice(1))}</p>` : ''}
            </div>
            <span class="rf-time">${escapeHtml(relTime)}</span>
          </div>
        `;
      })
      .join('');
  }

  function renderBusCardsHtml(visibleBuses) {
    if (!localState.selectedRouteId) {
      return `<div class="empty-hint" style="grid-column:1/-1;padding:16px 12px;text-align:center;color:var(--text-muted,#64748b);font-size:0.9rem;">請先於上方選擇一條公車路線，系統會即時抓取該路線的線上車輛。</div>`;
    }
    if (visibleBuses.length === 0) {
      const route = window.BusSimulator.getRouteById(localState.selectedRouteId);
      const rStatus = route ? window.BusSimulator.state.routeLiveStatus[route.number] || 'idle' : 'idle';
      if (rStatus === 'loading' || rStatus === 'idle') {
        return `
          <div style="grid-column:1/-1;">
            <div class="inline-loading-note" role="status" style="margin-bottom:8px;"><span class="inline-spinner" aria-hidden="true"></span>正在取得 ${route ? escapeHtml(route.number) : ''} 路即時動態，請稍等…</div>
            <div class="skel-grid-2" aria-hidden="true">
              <div class="skel-card compact">
                <div class="skel-row-between"><span class="skel-block skel-line skel-w-40"></span><span class="skel-block skel-line sm skel-w-30"></span></div>
                <span class="skel-block skel-line sm skel-w-60"></span>
                <span class="skel-block skel-line sm skel-w-50"></span>
              </div>
              <div class="skel-card compact">
                <div class="skel-row-between"><span class="skel-block skel-line skel-w-40"></span><span class="skel-block skel-line sm skel-w-30"></span></div>
                <span class="skel-block skel-line sm skel-w-60"></span>
                <span class="skel-block skel-line sm skel-w-50"></span>
              </div>
            </div>
          </div>`;
      }
      if (rStatus === 'error') {
        return `<div class="empty-hint" style="grid-column:1/-1;padding:16px 12px;text-align:center;">暫未取得即時動態 <button type="button" class="loading-retry-btn" id="crowdRetryBtn" style="margin-left:6px;">重試</button></div>`;
      }
      return `<div class="empty-hint" style="grid-column:1/-1;padding:16px 12px;text-align:center;color:var(--text-muted,#64748b);font-size:0.9rem;">此路線目前無行駛中車輛</div>`;
    }
    return visibleBuses
      .map((b) => {
        const c = window.BusSimulator.getEffectiveBusCrowd
          ? window.BusSimulator.getEffectiveBusCrowd(b)
          : window.BusSimulator.getCrowdingInfo(b.occupancy);
        const src = window.BusSimulator.getSourceBadge(c.source || b.crowdingSource, c.reportCount ?? b.reportCount, c.reportAt ?? b.reportAt);
        return `
          <div class="bus-mini-status ${c.colorClass}" data-jump-route="${b.routeId}" data-jump-dir="${b.dir}">
            <div class="bms-top">
              <span class="bms-route">${b.routeNumber} 路</span>
              <span class="bms-plate">${b.plate}</span>
            </div>
            <div class="bms-mid">${c.icon} <strong>${c.shortLabel}</strong>${c.source === 'esp32' ? ` (~${b.occupancy}人)` : ''}</div>
            <div class="bms-src">${src}</div>
          </div>
        `;
      })
      .join('');
  }

  function renderShowMoreHtml(totalFiltered) {
    if (totalFiltered <= DEFAULT_VISIBLE_BUSES) return '';
    if (!localState.showAllBuses) {
      const remaining = totalFiltered - DEFAULT_VISIBLE_BUSES;
      return `<button type="button" id="crowdShowMoreBtn" class="chip-btn" style="width:100%;margin-top:10px;padding:10px 12px;font-weight:600;justify-content:center;">顯示更多（剩餘 ${remaining} 台）</button>`;
    }
    return `<button type="button" id="crowdShowMoreBtn" class="chip-btn" style="width:100%;margin-top:10px;padding:8px 12px;justify-content:center;">收合列表（僅顯示前 ${DEFAULT_VISIBLE_BUSES} 台）</button>`;
  }

  function render(container) {
    container.innerHTML = `
      <div class="section-stack">
        <div class="landmark-banner banner-dawu">
          <img src="assets/banners/dawu.jpg" alt="屏東・北大武山" loading="lazy" onerror="this.style.display='none'" />
          <span class="landmark-pill">屏東・北大武山</span>
        </div>
        <div class="hero-search-card">
          <div class="card-title-row">
            <h2>${window.Icons.svg('users')} 擁擠回報與人潮推估</h2>
          </div>
          <p class="card-subtitle">
            整合時段與路線特性推估，以及乘客即時回報，協助掌握搭車舒適度。
          </p>
          ${
            ENABLE_ESP32_UI
              ? `
          <div class="segmented-control" id="crowdingSubTab">
            <button class="seg-btn ${localState.subTab === 'crowd' ? 'active' : ''}" data-subtab="crowd">
              ${window.Icons.svg('hand')} 乘客即時回報
            </button>
            <button class="seg-btn ${localState.subTab === 'esp32' ? 'active' : ''}" data-subtab="esp32">
              📡 ESP32 訊號偵測實驗室
            </button>
          </div>`
              : ''
          }
        </div>

        <div id="crowdingSubContent">
          ${!ENABLE_ESP32_UI || localState.subTab === 'crowd' ? renderCrowdReportTabHtml() : renderEsp32LabTabHtml()}
        </div>
      </div>
    `;

    bindEvents(container);
    if (!ENABLE_ESP32_UI || localState.subTab === 'crowd') {
      const targetKey = localState.selectedRouteId || '__ALL__';
      if (localState.loadedKey !== targetKey || localState.sharedStatus === 'idle') {
        fetchSharedReports(container, localState.selectedRouteId);
      }
    }
  }

  function getSelectedRouteBuses() {
    if (!localState.selectedRouteId) return [];
    return window.BusSimulator.state.buses.filter((b) => b.routeId === localState.selectedRouteId);
  }

  function renderCrowdReportTabHtml() {
    const buses = getSortedRouteBuses(getSelectedRouteBuses());
    const visibleBuses = localState.showAllBuses ? buses : buses.slice(0, DEFAULT_VISIBLE_BUSES);
    const selectedBus = buses.find((b) => b.id === localState.selectedBusId) || buses[0];
    const reports = localState.sharedReports;
    const filteredRoutes = getFilteredSortedRoutes();
    const activeRoute = localState.selectedRouteId ? window.BusSimulator.getRouteById(localState.selectedRouteId) : null;
    const rStatus = activeRoute ? window.BusSimulator.state.routeLiveStatus[activeRoute.number] || 'idle' : 'idle';

    return `
      <div class="section-stack">
        <!-- 快速回報卡 -->
        <div class="panel-card">
          <div class="panel-header">
            <h3>${window.Icons.svg('edit')} 我正在搭車 — 立即回報擁擠度</h3>
          </div>
          <div class="form-row">
            <label for="reportRouteFilterInput">先選擇您要查詢／搭乘的路線：</label>
            <div class="input-clear-wrap" style="margin-bottom:6px;">
              <input id="reportRouteFilterInput" class="text-input plain" type="search" autocomplete="off" placeholder="輸入路線編號或關鍵字篩選（如 8238、509）" value="${escapeHtml(localState.routeFilterQuery)}" />
              <button type="button" id="reportRouteFilterClearBtn" class="clear-x-btn" aria-label="清除路線篩選" title="清除" style="display:${localState.routeFilterQuery ? 'inline-flex' : 'none'};">${window.Icons.svg('x')}</button>
            </div>
            <select id="reportRouteSelect" class="select-input">
              ${renderRouteOptionsHtml(filteredRoutes)}
            </select>
          </div>
          <div class="form-row">
            <label for="reportBusSelect">選擇您搭乘的班次：</label>
            <select id="reportBusSelect" class="select-input" ${buses.length === 0 ? 'disabled' : ''}>
              ${
                !localState.selectedRouteId
                  ? '<option value="">請先選擇上方路線</option>'
                  : buses.length === 0
                  ? `<option value="">${
                      rStatus === 'loading' || rStatus === 'idle'
                        ? '即時車輛載入中…'
                        : rStatus === 'error'
                        ? '暫未取得即時動態'
                        : '此路線目前無行駛中車輛'
                    }</option>`
                  : buses
                      .map((b) => {
                        const r = window.BusSimulator.getRouteById(b.routeId);
                        const dirLabel = r?.directions[b.dir]?.label || b.dir;
                        const c = window.BusSimulator.getEffectiveBusCrowd
                          ? window.BusSimulator.getEffectiveBusCrowd(b, r)
                          : window.BusSimulator.getCrowdingInfo(b.occupancy);
                        const srcShort = window.BusSimulator.getCrowdSourceShort
                          ? window.BusSimulator.getCrowdSourceShort(c.source, c.reportAt)
                          : '';
                        return `<option value="${b.id}" ${selectedBus && b.id === selectedBus.id ? 'selected' : ''}>
                          ${b.routeNumber} 路 (${b.plate}) ${dirLabel} — 目前 ${c.shortLabel}${srcShort ? `（${srcShort}）` : ''}
                        </option>`;
                      })
                      .join('')
              }
            </select>
          </div>

          <div class="form-row">
            <label for="reportNoteInput">補充車況（選填，例如：冷氣強、有大件行李）：</label>
            <input id="reportNoteInput" class="text-input plain" type="text" placeholder="例如：剛過屏東大學，還有靠窗座位" value="${escapeHtml(localState.noteInput)}" />
          </div>

          <div class="crowd-action-grid">
            <button class="crowd-vote-btn vote-comfortable" data-vote="comfortable">
              <span class="vote-emoji">${window.Icons.dot('comfortable')}</span>
              <strong>有空位</strong>
              <small>座位充足，可輕鬆入座</small>
            </button>
            <button class="crowd-vote-btn vote-moderate" data-vote="moderate">
              <span class="vote-emoji">${window.Icons.dot('moderate')}</span>
              <strong>快滿座</strong>
              <small>零星座位，即將客滿</small>
            </button>
            <button class="crowd-vote-btn vote-crowded" data-vote="crowded">
              <span class="vote-emoji">${window.Icons.dot('crowded')}</span>
              <strong>無座擁擠</strong>
              <small>已無座位，需站立於走道</small>
            </button>
          </div>
        </div>

        <!-- 此路線目前行駛車輛擁擠度（直接連動上方選取路線） -->
        <div class="panel-card">
          <div class="panel-header">
            <h3>${window.Icons.svg('bus')} 此路線目前行駛車輛擁擠度</h3>
            <span class="count-badge" id="crowdBusCountBadge">${buses.length} 台</span>
          </div>
          <div class="bus-status-grid" id="allBusCrowdGrid">
            ${renderBusCardsHtml(visibleBuses)}
          </div>
          <div id="crowdShowMoreWrap">
            ${renderShowMoreHtml(buses.length)}
          </div>
        </div>

        <!-- 最新群眾回報動態流（有選路線時同步篩選該路線） -->
        <div class="panel-card">
          <div class="panel-header">
            <h3>${window.Icons.svg('message')} ${activeRoute ? `${escapeHtml(activeRoute.number)} 路乘客回報紀錄` : '最新乘客回報紀錄'}</h3>
          </div>
          <div class="reports-feed" id="reportsFeedList">
            ${renderReportsFeedHtml(reports)}
          </div>
        </div>
      </div>
    `;
  }

  function renderEsp32LabTabHtml() {
    const lab = window.Esp32Lab;
    const res = lab.analyze();
    const st = lab.labState;

    return `
      <div class="section-stack">
        <div class="panel-card esp-hero-card">
          <div class="panel-header">
            <h3>📡 ESP32 被動式 Wi-Fi / BLE 偵測模擬器</h3>
            <span class="pill-badge pill-info">同步至 509 路 EAL-0958</span>
          </div>
          <p class="card-subtitle">
            實測對話中「用手機訊號數量推算車上人數」的三大濾波與校正演算法：調整下方門檻，觀察如何過濾車外機車騎士並即時改變 509 路擁擠狀態！
          </p>

          <!-- 情境切換 -->
          <div class="form-row">
            <label>模擬路況情境：</label>
            <div class="chip-row" id="espScenarioChips">
              <button class="chip-btn compact ${st.scenario === 'rush_hour' ? 'active' : ''}" data-sc="rush_hour">🔥 屏科大早八尖峰</button>
              <button class="chip-btn compact ${st.scenario === 'traffic_light' ? 'active' : ''}" data-sc="traffic_light">🚦 停等紅燈(大量機車干擾)</button>
              <button class="chip-btn compact ${st.scenario === 'off_peak' ? 'active' : ''}" data-sc="off_peak">🍃 離峰時段</button>
            </div>
          </div>

          <!-- 濾波與校正參數滑桿 -->
          <div class="slider-grid">
            <div class="slider-item">
              <div class="slider-label-row">
                <span>1️⃣ RSSI 隱形圍牆門檻</span>
                <strong id="valRssi">${st.rssiThreshold} dBm</strong>
              </div>
              <input id="sliderRssi" type="range" min="-85" max="-45" step="1" value="${st.rssiThreshold}" />
              <small>越接近 0 代表訊號越強、越靠近車內感測器（建議 -65 dBm）</small>
            </div>

            <div class="slider-item">
              <div class="slider-label-row">
                <span>2️⃣ 時間持續性過濾（剔除閃現路人）</span>
                <strong id="valDur">${st.minDurationSec} 秒</strong>
              </div>
              <input id="sliderDur" type="range" min="5" max="120" step="5" value="${st.minDurationSec}" />
              <small>路邊行人僅出現 3–15 秒，真乘客通常持續 > 60 秒</small>
            </div>

            <div class="slider-item">
              <div class="slider-label-row">
                <span>3️⃣ 一人多機與隨機 MAC 折減係數</span>
                <strong id="valMac">${st.randomMacPenalty}</strong>
              </div>
              <input id="sliderMac" type="range" min="0.5" max="1.0" step="0.05" value="${st.randomMacPenalty}" />
              <small>抵銷「手機＋手錶」一人多機與隨機 MAC 換碼重算</small>
            </div>

            <div class="slider-item">
              <div class="slider-label-row">
                <span>4️⃣ 線性校正斜率 a（人數 ≈ a×訊號 + b）</span>
                <strong id="valSlope">a = ${st.slopeA} (b = ${st.interceptB})</strong>
              </div>
              <input id="sliderSlope" type="range" min="0.5" max="1.2" step="0.02" value="${st.slopeA}" />
              <small>依人工盤點迴歸校正後的真實人數換算比例</small>
            </div>
          </div>

          <!-- 即時推算管線儀表板 -->
          <div class="esp-pipeline-box" id="espPipelineBox">
            ${renderEspPipelineHtml(res)}
          </div>
        </div>

        <!-- 封包過濾明細表 -->
        <div class="panel-card">
          <div class="panel-header">
            <h3>🔍 封包即時過濾樣本（RSSI ＋ 持續秒數）</h3>
          </div>
          <div class="packet-table-wrap" id="espPacketTableWrap">
            ${renderPacketTableHtml(res)}
          </div>
        </div>

        <!-- ESP32 Arduino C++ 程式碼卡片 -->
        <div class="panel-card">
          <div class="panel-header">
            <h3>💻 ESP32 / Arduino C++ 混雜模式範例邏輯</h3>
            <button class="btn-outline-xs" id="copyEspCodeBtn">📋 複製程式碼</button>
          </div>
          <pre class="code-block"><code>${escapeHtml(lab.esp32ArduinoSnippet)}</code></pre>
        </div>
      </div>
    `;
  }

  function renderEspPipelineHtml(res) {
    return `
      <div class="pipeline-steps">
        <div class="pipe-node">
          <span class="pipe-label">原始偵測封包</span>
          <strong class="pipe-val">${res.totalRaw}</strong>
        </div>
        <div class="pipe-arrow">➜</div>
        <div class="pipe-node">
          <span class="pipe-label">RSSI 圍牆保留</span>
          <strong class="pipe-val">${res.afterRssiCount}</strong>
        </div>
        <div class="pipe-arrow">➜</div>
        <div class="pipe-node">
          <span class="pipe-label">持續性保留</span>
          <strong class="pipe-val">${res.afterDurationCount}</strong>
        </div>
        <div class="pipe-arrow">➜</div>
        <div class="pipe-node result ${res.crowding.colorClass}">
          <span class="pipe-label">校正推算乘客數</span>
          <strong class="pipe-val">${res.estimatedPassengers} 人</strong>
          <small>${res.crowding.icon} ${res.crowding.shortLabel}</small>
        </div>
      </div>
      <div class="esp-filter-summary">
        已成功濾除 <strong>${res.filteredOutCount}</strong> 個車外行人/機車與短暫閃現雜訊；有效訊號數 S = ${res.effectiveSignals}
      </div>
    `;
  }

  function renderPacketTableHtml(res) {
    return `
      <table class="packet-table">
        <thead>
          <tr>
            <th>MAC 位址</th>
            <th>來源類型</th>
            <th>RSSI</th>
            <th>停留時間</th>
            <th>判定結果</th>
          </tr>
        </thead>
        <tbody>
          ${res.samplePackets
            .map(
              (p) => `
            <tr class="${p.kept ? 'row-kept' : 'row-dropped'}">
              <td><code>${p.mac}</code></td>
              <td>${p.category}</td>
              <td>${p.rssi} dBm</td>
              <td>${p.durationSec} 秒</td>
              <td>${p.kept ? '<span class="tag-kept">✓ 車內乘客</span>' : '<span class="tag-drop">✕ 濾除雜訊</span>'}</td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
    `;
  }

  function bindEvents(container) {
    container.querySelectorAll('#crowdingSubTab .seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        localState.subTab = btn.dataset.subtab;
        render(container);
      });
    });

    if (localState.subTab === 'crowd') {
      const routeFilterInput = container.querySelector('#reportRouteFilterInput');
      const routeFilterClearBtn = container.querySelector('#reportRouteFilterClearBtn');
      const routeSel = container.querySelector('#reportRouteSelect');

      const syncRouteDropdown = () => {
        if (!routeSel) return;
        routeSel.innerHTML = renderRouteOptionsHtml(getFilteredSortedRoutes());
      };

      if (routeFilterInput) {
        routeFilterInput.addEventListener('input', (e) => {
          localState.routeFilterQuery = e.target.value;
          if (routeFilterClearBtn) {
            routeFilterClearBtn.style.display = localState.routeFilterQuery ? 'inline-flex' : 'none';
          }
          syncRouteDropdown();
        });
      }

      if (routeFilterClearBtn) {
        routeFilterClearBtn.addEventListener('click', () => {
          localState.routeFilterQuery = '';
          if (routeFilterInput) {
            routeFilterInput.value = '';
            routeFilterInput.focus();
          }
          routeFilterClearBtn.style.display = 'none';
          syncRouteDropdown();
        });
      }

      if (routeSel) {
        routeSel.addEventListener('change', (e) => {
          localState.selectedRouteId = e.target.value;
          localState.selectedBusId = '';
          localState.showAllBuses = false;
          render(container);
          const route = localState.selectedRouteId ? window.BusSimulator.getRouteById(localState.selectedRouteId) : null;
          if (route) {
            window.BusSimulator.fetchSingleRouteLive(route.number, route.tdxType || 'City');
          }
        });
      }

      const sel = container.querySelector('#reportBusSelect');
      if (sel) {
        sel.addEventListener('change', (e) => {
          localState.selectedBusId = e.target.value;
        });
      }
      const noteEl = container.querySelector('#reportNoteInput');
      if (noteEl) {
        noteEl.addEventListener('input', (e) => {
          localState.noteInput = e.target.value;
        });
      }

      container.querySelectorAll('.crowd-vote-btn[data-vote]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          if (localState.submitting) return;
          const busId = container.querySelector('#reportBusSelect')?.value || localState.selectedBusId;
          const bus = getSelectedRouteBuses().find((b) => b.id === busId);
          const route = bus ? window.BusSimulator.getRouteById(bus.routeId) : null;
          if (!bus || !route) {
            window.AppStore.showToast('請先選擇路線與行駛中班次');
            return;
          }
          const levelKey = btn.dataset.vote;
          const levelText = LEVEL_TO_TEXT[levelKey];
          if (!levelText) return;

          const dirObj = route.directions?.[bus.dir] || {};
          const stopIds = dirObj.stops || [];
          const payload = {
            routeId: String(route.id),
            subRouteId: String(route.subRouteId || route.number || route.id),
            routeName: String(route.number),
            direction: bus.dir === 'inbound' ? '1' : '0',
            headsign: String(dirObj.destination || ''),
            plateNumb: String(bus.plate || ''),
            level: levelText,
            note: String(localState.noteInput || '').trim(),
            terminalStopSeq: stopIds.length > 0 ? stopIds.length : null
          };

          localState.submitting = true;
          try {
            const res = await fetch('/api/crowd-reports', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload)
            });
            if (res.status === 503) {
              localState.sharedStatus = 'unbound';
              updateReportsFeedDom(container);
              window.AppStore.showToast('尚未綁定 CROWD_KV，此回報無法分享給其他乘客');
              return;
            }
            const json = await res.json().catch(() => ({}));
            if (!res.ok || !json.ok) {
              window.AppStore.showToast(json.error || '回報送出失敗，請稍後再試');
              return;
            }
            localState.noteInput = '';
            const noteInputEl = container.querySelector('#reportNoteInput');
            if (noteInputEl) noteInputEl.value = '';
            if (json.report) {
              localState.sharedReports = [json.report, ...localState.sharedReports];
              if (window.BusSimulator.setSharedCrowdReports) {
                window.BusSimulator.setSharedCrowdReports(localState.sharedReports);
              }
            }
            localState.sharedStatus = 'ok';
            window.AppStore.showToast('感謝回報！已即時分享給其他乘客');
            updateReportsFeedDom(container);
          } catch {
            window.AppStore.showToast('連線失敗，回報未送出');
          } finally {
            localState.submitting = false;
          }
        });
      });

      const showMoreWrap = container.querySelector('#crowdShowMoreWrap');
      if (showMoreWrap) {
        showMoreWrap.addEventListener('click', (e) => {
          if (e.target.closest('#crowdShowMoreBtn')) {
            localState.showAllBuses = !localState.showAllBuses;
            updateLive(container);
          }
        });
      }

      container.querySelector('#crowdRetryBtn')?.addEventListener('click', () => {
        const route = localState.selectedRouteId ? window.BusSimulator.getRouteById(localState.selectedRouteId) : null;
        if (route) window.BusSimulator.fetchSingleRouteLive(route.number, route.tdxType || 'City');
      });

      container.querySelectorAll('.bus-mini-status[data-jump-route]').forEach((card) => {
        card.addEventListener('click', () => {
          window.AppStore.navigateToRoute(card.dataset.jumpRoute, card.dataset.jumpDir);
        });
      });
    } else {
      // ESP32 Lab events
      container.querySelectorAll('#espScenarioChips .chip-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          window.Esp32Lab.setScenario(btn.dataset.sc);
          render(container);
        });
      });

      const refreshLabNumbers = () => {
        const res = window.Esp32Lab.syncToBus();
        const pipe = container.querySelector('#espPipelineBox');
        const tbl = container.querySelector('#espPacketTableWrap');
        if (pipe) pipe.innerHTML = renderEspPipelineHtml(res);
        if (tbl) tbl.innerHTML = renderPacketTableHtml(res);
      };

      const sRssi = container.querySelector('#sliderRssi');
      if (sRssi) {
        sRssi.addEventListener('input', (e) => {
          const v = Number(e.target.value);
          container.querySelector('#valRssi').textContent = `${v} dBm`;
          window.Esp32Lab.updateParams({ rssiThreshold: v });
          refreshLabNumbers();
        });
      }

      const sDur = container.querySelector('#sliderDur');
      if (sDur) {
        sDur.addEventListener('input', (e) => {
          const v = Number(e.target.value);
          container.querySelector('#valDur').textContent = `${v} 秒`;
          window.Esp32Lab.updateParams({ minDurationSec: v });
          refreshLabNumbers();
        });
      }

      const sMac = container.querySelector('#sliderMac');
      if (sMac) {
        sMac.addEventListener('input', (e) => {
          const v = Number(e.target.value);
          container.querySelector('#valMac').textContent = `${v}`;
          window.Esp32Lab.updateParams({ randomMacPenalty: v });
          refreshLabNumbers();
        });
      }

      const sSlope = container.querySelector('#sliderSlope');
      if (sSlope) {
        sSlope.addEventListener('input', (e) => {
          const v = Number(e.target.value);
          container.querySelector('#valSlope').textContent = `a = ${v} (b = ${window.Esp32Lab.labState.interceptB})`;
          window.Esp32Lab.updateParams({ slopeA: v });
          refreshLabNumbers();
        });
      }

      const copyBtn = container.querySelector('#copyEspCodeBtn');
      if (copyBtn) {
        copyBtn.addEventListener('click', async () => {
          try {
            await navigator.clipboard.writeText(window.Esp32Lab.esp32ArduinoSnippet);
            window.AppStore.showToast('已複製 ESP32 C++ 偵測範例碼！');
          } catch {
            window.AppStore.showToast('請手動選取下方程式碼複製');
          }
        });
      }
    }
  }

  function updateLive(container) {
    if (localState.subTab !== 'crowd') return;
    const grid = container.querySelector('#allBusCrowdGrid');
    const badge = container.querySelector('#crowdBusCountBadge');
    const showMoreWrap = container.querySelector('#crowdShowMoreWrap');
    const busSel = container.querySelector('#reportBusSelect');
    const feedEl = container.querySelector('#reportsFeedList');
    const buses = getSortedRouteBuses(getSelectedRouteBuses());
    const visibleBuses = localState.showAllBuses ? buses : buses.slice(0, DEFAULT_VISIBLE_BUSES);

    if (busSel && localState.selectedRouteId) {
      const route = window.BusSimulator.getRouteById(localState.selectedRouteId);
      const rStatus = route ? window.BusSimulator.state.routeLiveStatus[route.number] || 'idle' : 'idle';
      busSel.disabled = buses.length === 0;
      const selectedBus = buses.find((b) => b.id === localState.selectedBusId) || buses[0];
      busSel.innerHTML =
        buses.length === 0
          ? `<option value="">${rStatus === 'loading' || rStatus === 'idle' ? '即時車輛載入中…' : rStatus === 'error' ? '暫未取得即時動態' : '此路線目前無行駛中車輛'}</option>`
          : buses
              .map((b) => {
                const r = window.BusSimulator.getRouteById(b.routeId);
                const dirLabel = r?.directions[b.dir]?.label || b.dir;
                const c = window.BusSimulator.getCrowdingInfo(b.occupancy);
                return `<option value="${b.id}" ${selectedBus && b.id === selectedBus.id ? 'selected' : ''}>${b.routeNumber} 路 (${b.plate}) ${dirLabel} — 目前 ${c.shortLabel}</option>`;
              })
              .join('');
    }

    if (badge) badge.textContent = `${buses.length} 台`;
    if (grid) {
      grid.innerHTML = renderBusCardsHtml(visibleBuses);
      grid.querySelector('#crowdRetryBtn')?.addEventListener('click', () => {
        const route = localState.selectedRouteId ? window.BusSimulator.getRouteById(localState.selectedRouteId) : null;
        if (route) window.BusSimulator.fetchSingleRouteLive(route.number, route.tdxType || 'City');
      });
      grid.querySelectorAll('.bus-mini-status[data-jump-route]').forEach((card) => {
        card.addEventListener('click', () => {
          window.AppStore.navigateToRoute(card.dataset.jumpRoute, card.dataset.jumpDir);
        });
      });
    }
    if (showMoreWrap) {
      showMoreWrap.innerHTML = renderShowMoreHtml(buses.length);
    }
    if (feedEl) {
      feedEl.innerHTML = renderReportsFeedHtml(localState.sharedReports);
    }
    checkAndNotifyArrivedReports(container);
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  return { render, updateLive };
})();
