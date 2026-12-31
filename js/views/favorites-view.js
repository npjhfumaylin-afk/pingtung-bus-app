/**
 * 功能 4：我的最愛（常用路線 + 常用站牌組合 + 到站提醒清單）
 * 對應對話 MVP 第一階段，使用 localStorage 本地持久化
 */

window.FavoritesView = (() => {
  const { stops } = window.PINGTUNG_DATA;

  function renderFavStatusBannerHtml() {
    // 按需即時架構：我的最愛清單頁不自動抓全縣動態，點進單一路線後即時載入
    return '';
  }

  function render(container) {
    const favRoutes = window.AppStore.getFavoriteRoutes();
    const favStopRoutes = window.AppStore.getFavoriteStopRoutes();
    const alerts = window.AppStore.getAlerts();

    container.innerHTML = `
      <div class="section-stack">
        <div class="landmark-banner banner-eluanbi">
          <img src="assets/banners/eluanbi.jpg" alt="屏東・鵝鑾鼻" loading="lazy" onerror="this.style.display='none'" />
          <span class="landmark-pill">屏東・鵝鑾鼻</span>
        </div>
        <div class="hero-search-card">
          <div class="card-title-row">
            <h2>${window.Icons.svg('star-filled')} 我的最愛與通勤捷徑</h2>
            <span class="pill-badge pill-info">本地儲存免登入</span>
          </div>
          <p class="card-subtitle">儲存常搭的屏東公車路線與候車站牌，開啟 App 立即掌握到站分鐘數與車內擁擠度。</p>
        </div>
        <div id="favStatusBanner">${renderFavStatusBannerHtml()}</div>

        <!-- 常用站牌＋路線捷徑 -->
        <div class="panel-card">
          <div class="panel-header">
            <h3>${window.Icons.svg('map-pin')} 常用候車站牌</h3>
            <span class="count-badge">${favStopRoutes.length}</span>
          </div>
          <div id="favStopsContainer">
            ${renderFavStopsHtml(favStopRoutes)}
          </div>
        </div>

        <!-- 常用路線 -->
        <div class="panel-card">
          <div class="panel-header">
            <h3>${window.Icons.svg('bus')} 常用公車路線</h3>
            <span class="count-badge">${favRoutes.length}</span>
          </div>
          <div id="favRoutesContainer">
            ${renderFavRoutesHtml(favRoutes)}
          </div>
        </div>

        <!-- 到站前 3 分鐘提醒 -->
        <div class="panel-card">
          <div class="panel-header">
            <h3>${window.Icons.svg('bell')} 已設定的到站提醒</h3>
            <span class="count-badge">${alerts.length}</span>
          </div>
          <div id="favAlertsContainer">
            ${renderAlertsHtml(alerts)}
          </div>
        </div>
      </div>
    `;

    bindEvents(container);
  }

  function renderFavStopsHtml(favStopRoutes) {
    if (favStopRoutes.length === 0) {
      return `
        <div class="empty-mini">
          尚未收藏常用站牌。可在「即時路線」點擊站牌旁的 ☆ 加入通勤捷徑！
        </div>
      `;
    }

    return favStopRoutes
      .map((item) => {
        const route = window.BusSimulator.getRouteById(item.routeId);
        const stop = stops[item.stopId];
        if (!route || !stop) return '';
        const idx = route.directions[item.dir].stops.indexOf(item.stopId);
        const eta = window.BusSimulator.getStopEta(route.id, item.dir, idx);
        const canShow = window.BusSimulator.canShowCrowdingForEta
          ? window.BusSimulator.canShowCrowdingForEta(eta, false)
          : false;
        const crowd = canShow
          ? (window.BusSimulator.getEffectiveBusCrowd
              ? window.BusSimulator.getEffectiveBusCrowd(eta.bus, route)
              : window.BusSimulator.getCrowdingInfo(eta.bus.occupancy))
          : null;
        const crowdSrcShort =
          crowd && window.BusSimulator.getCrowdSourceShort
            ? window.BusSimulator.getCrowdSourceShort(crowd.source || eta.bus.crowdingSource, crowd.reportAt ?? eta.bus.reportAt)
            : '';

        return `
          <div class="fav-item-row" data-jump-route="${route.id}" data-jump-dir="${item.dir}">
            <div class="fav-item-left">
              <div class="route-num-badge small" style="background:${route.color}">${route.number}</div>
              <div>
                <div class="fav-title">${stop.name}</div>
                <div class="fav-sub">往 ${route.directions[item.dir].destination} ${
          crowd ? `• <span class="crowd-mini ${crowd.colorClass}">${crowd.icon} ${crowd.shortLabel}${crowdSrcShort ? ` · ${crowdSrcShort}` : ''}</span>` : ''
        }</div>
              </div>
            </div>
            <div class="fav-item-right">
              <span class="${window.AppStore.getEtaBadgeClass(eta, false)}">${eta?.statusText || '--'}</span>
              <button class="fav-heart-btn" data-remove-fav-stop="${item.routeId}|${item.stopId}|${item.dir}" title="取消收藏" aria-label="取消收藏">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>
              </button>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function renderFavRoutesHtml(favRoutes) {
    if (favRoutes.length === 0) {
      return `<div class="empty-mini">尚未收藏路線，前往「即時路線」點擊 ☆ 即可加入！</div>`;
    }

    return favRoutes
      .map((rid) => {
        const route = window.BusSimulator.getRouteById(rid);
        if (!route) return '';
        const activeBuses = window.BusSimulator.state.buses.filter((b) => b.routeId === rid);
        const sampleBus = activeBuses[0];
        const crowd = sampleBus && sampleBus.plate && sampleBus.isFreshOperating !== false
          ? (window.BusSimulator.getEffectiveBusCrowd
              ? window.BusSimulator.getEffectiveBusCrowd(sampleBus, route)
              : window.BusSimulator.getCrowdingInfo(sampleBus.occupancy))
          : null;
        const sampleSrcShort =
          crowd && window.BusSimulator.getCrowdSourceShort
            ? window.BusSimulator.getCrowdSourceShort(crowd.source || sampleBus.crowdingSource, crowd.reportAt ?? sampleBus.reportAt)
            : '';

        return `
          <div class="fav-item-row" data-jump-route="${route.id}" data-jump-dir="outbound">
            <div class="fav-item-left">
              <div class="route-num-badge small" style="background:${route.color}">${route.number}</div>
              <div>
                <div class="fav-title">${route.name}</div>
                <div class="fav-sub">${
                  activeBuses.length > 0
                    ? `${activeBuses.length} 台車行駛中 ${crowd ? `• ${crowd.icon} ${crowd.shortLabel}${sampleSrcShort ? ` · ${sampleSrcShort}` : ''}` : ''}`
                    : '點擊查看即時動態'
                }</div>
              </div>
            </div>
            <div class="fav-item-right">
              <button class="btn-outline-xs">查看動態</button>
              <button class="fav-heart-btn" data-remove-fav-route="${rid}" title="取消收藏" aria-label="取消收藏">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>
              </button>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function renderAlertsHtml(alerts) {
    if (alerts.length === 0) {
      return `<div class="empty-mini">目前沒有設定任何到站提醒鈴聲。</div>`;
    }
    return alerts
      .map((a) => {
        const route = window.BusSimulator.getRouteById(a.routeId);
        const stop = stops[a.stopId];
        if (!route || !stop) return '';
        const idx = route.directions[a.dir].stops.indexOf(a.stopId);
        const eta = window.BusSimulator.getStopEta(route.id, a.dir, idx);
        return `
          <div class="fav-item-row" data-jump-route="${route.id}" data-jump-dir="${a.dir}">
            <div class="fav-item-left">
              <span class="bell-pill">${window.Icons.svg('bell')}</span>
              <div>
                <div class="fav-title">${route.number} 路 － ${stop.name}</div>
                <div class="fav-sub">目前預估：${eta?.statusText || '--'}（≤3分時通知）</div>
              </div>
            </div>
            <button class="mini-icon-btn" data-remove-alert="${a.routeId}|${a.stopId}|${a.dir}" title="取消提醒">✕</button>
          </div>
        `;
      })
      .join('');
  }

  function bindEvents(container) {
    container.querySelector('#favRetryBtn')?.addEventListener('click', () => {
      if (window.AppStore.refreshTdx) window.AppStore.refreshTdx();
    });

    container.querySelectorAll('[data-jump-route]').forEach((el) => {
      el.addEventListener('click', (e) => {
        if (e.target.closest('[data-remove-fav-stop],[data-remove-fav-route],[data-remove-alert]')) return;
        window.AppStore.navigateToRoute(el.dataset.jumpRoute, el.dataset.jumpDir || 'outbound');
      });
    });

    container.querySelectorAll('[data-remove-fav-stop]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const [rid, sid, dir] = btn.dataset.removeFavStop.split('|');
        window.AppStore.toggleFavoriteStopRoute(rid, sid, dir);
        render(container);
      });
    });

    container.querySelectorAll('[data-remove-fav-route]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        window.AppStore.toggleFavoriteRoute(btn.dataset.removeFavRoute);
        render(container);
      });
    });

    container.querySelectorAll('[data-remove-alert]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const [rid, sid, dir] = btn.dataset.removeAlert.split('|');
        window.AppStore.toggleAlert(rid, sid, dir);
        render(container);
      });
    });
  }

  function updateLive(container) {
    const bannerEl = container.querySelector('#favStatusBanner');
    const stopsEl = container.querySelector('#favStopsContainer');
    const routesEl = container.querySelector('#favRoutesContainer');
    const alertsEl = container.querySelector('#favAlertsContainer');
    if (bannerEl) bannerEl.innerHTML = renderFavStatusBannerHtml();
    if (stopsEl) stopsEl.innerHTML = renderFavStopsHtml(window.AppStore.getFavoriteStopRoutes());
    if (routesEl) routesEl.innerHTML = renderFavRoutesHtml(window.AppStore.getFavoriteRoutes());
    if (alertsEl) alertsEl.innerHTML = renderAlertsHtml(window.AppStore.getAlerts());
    bindEvents(container);
  }

  return { render, updateLive };
})();
