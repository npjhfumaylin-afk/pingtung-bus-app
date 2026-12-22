/**
 * 功能 2：附近站牌與即時動態（GPS 定位 + 屏東熱門位置模擬切換）
 * 對應對話 MVP 第二階段
 */

window.NearbyView = (() => {
  const { presetLocations } = window.PINGTUNG_DATA;

  const localState = {
    lat: presetLocations[0].lat,
    lng: presetLocations[0].lng,
    locationLabel: presetLocations[0].name,
    isRealGps: false,
    radiusMeters: 800,
    gpsStatus: '預設模擬位於「屏東火車站 / 轉運站」（可點真實 GPS 或切換熱點）'
  };

  function render(container) {
    const nearby = window.BusSimulator.findNearbyStops(
      localState.lat,
      localState.lng,
      localState.radiusMeters
    );

    container.innerHTML = `
      <div class="section-stack">
        <div class="hero-search-card">
          <div class="card-title-row">
            <h2>📍 附近站牌與即時來車</h2>
            <span class="pill-badge pill-teal">MVP 第二階段</span>
          </div>

          <div class="gps-status-box">
            <div>
              <div class="gps-current-name">📌 目前位置：<strong>${localState.locationLabel}</strong></div>
              <div class="gps-coords">${localState.gpsStatus}</div>
            </div>
            <button class="btn-primary-sm" id="btnUseRealGps">🛰️ 取得真實 GPS</button>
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

        <div id="nearbyStopsList" class="nearby-stops-list">
          ${renderNearbyListHtml(nearby)}
        </div>
      </div>
    `;

    bindEvents(container);
  }

  function renderNearbyListHtml(nearby) {
    if (nearby.length === 0) {
      return `
        <div class="empty-state">
          <div class="empty-emoji">🧭</div>
          <p>方圓 ${localState.radiusMeters} 公尺內暫無屏東公車站牌。</p>
          <p class="hint-text">若您目前不在屏東縣，可點擊上方「快速切換屏東地點測試」或擴大搜尋半徑。</p>
        </div>
      `;
    }

    return nearby
      .map((item) => {
        const walkMins = Math.max(1, Math.round(item.distance / 75));
        return `
          <div class="nearby-stop-card">
            <div class="nearby-stop-header">
              <div>
                <h3>🚏 ${item.stop.name}</h3>
                <span class="nearby-dist">距離約 ${item.distance} 公尺（步行 ${walkMins} 分）｜${item.stop.area}</span>
              </div>
              <span class="count-badge">${item.passing.length} 班線</span>
            </div>

            <div class="passing-buses-list">
              ${item.passing
                .map((p) => {
                  const eta = p.eta;
                  const crowd = eta?.bus ? window.BusSimulator.getCrowdingInfo(eta.bus.occupancy) : null;
                  return `
                    <div class="passing-bus-row" data-jump-route="${p.route.id}" data-jump-dir="${p.dir}">
                      <div class="passing-left">
                        <div class="route-num-badge small" style="background:${p.route.color}">${p.route.number}</div>
                        <div>
                          <div class="passing-dest">往 <strong>${p.destination}</strong></div>
                          <div class="passing-sub">
                            ${
                              crowd
                                ? `<span class="crowd-mini ${crowd.colorClass}">${crowd.icon} ${crowd.label}</span>`
                                : ''
                            }
                            ${eta?.bus ? `<span class="plate-tag">${eta.bus.plate}</span>` : ''}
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
  }

  function bindEvents(container) {
    const gpsBtn = container.querySelector('#btnUseRealGps');
    if (gpsBtn) {
      gpsBtn.addEventListener('click', () => {
        if (!navigator.geolocation) {
          window.AppStore.showToast('此瀏覽器不支援 GPS 定位');
          return;
        }
        gpsBtn.textContent = '定位中...';
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            localState.lat = pos.coords.latitude;
            localState.lng = pos.coords.longitude;
            localState.isRealGps = true;
            localState.locationLabel = '您的真實 GPS 位置';
            localState.gpsStatus = `座標 ${localState.lat.toFixed(4)}, ${localState.lng.toFixed(4)}`;
            render(container);
          },
          (err) => {
            localState.gpsStatus = `無法取得定位 (${err.message})，維持模擬座標`;
            render(container);
            window.AppStore.showToast('未能取得定位權限，可使用下方屏東地點測試');
          },
          { timeout: 6000 }
        );
      });
    }

    container.querySelectorAll('#radiusChips .chip-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        localState.radiusMeters = Number(btn.dataset.radius);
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
        localState.locationLabel = loc.name;
        localState.gpsStatus = `模擬座標 ${loc.lat.toFixed(4)}, ${loc.lng.toFixed(4)}`;
        render(container);
      });
    });

    bindPassingRowClicks(container);
  }

  function bindPassingRowClicks(container) {
    container.querySelectorAll('.passing-bus-row[data-jump-route]').forEach((row) => {
      row.addEventListener('click', () => {
        window.AppStore.navigateToRoute(row.dataset.jumpRoute, row.dataset.jumpDir);
      });
    });
  }

  function updateLive(container) {
    const listEl = container.querySelector('#nearbyStopsList');
    if (!listEl) return;
    const nearby = window.BusSimulator.findNearbyStops(
      localState.lat,
      localState.lng,
      localState.radiusMeters
    );
    listEl.innerHTML = renderNearbyListHtml(nearby);
    bindPassingRowClicks(container);
  }

  return { render, updateLive };
})();
