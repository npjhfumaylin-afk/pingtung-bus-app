/**
 * 主介面（首頁 home-view）：山海紅磚 × 暖陽紙感風格
 * 1 寬幅 + 2×2 功能入口卡片、快速搜尋路線／站牌、底部最多 3 個已收藏捷徑
 */

window.HomeView = (() => {
  const { routes, stops } = window.PINGTUNG_DATA;
  let searchBound = false;

  const BANNER_DAY_KEY = 'bannerIndexDay';
  const BANNER_NIGHT_KEY = 'bannerIndexNight';
  const BANNERS = [
    // 白天組（0–4）
    { src: 'assets/banners/dapeng.jpg', label: '屏東・大鵬灣', cls: 'banner-dapeng', mode: 'day', pos: '50% 55%' },
    { src: 'assets/banners/victory.jpg', label: '屏東・勝利星村', cls: 'banner-victory', mode: 'day', pos: '50% 55%' },
    { src: 'assets/banners/hengchun.jpg', label: '屏東・恆春古城', cls: 'banner-hengchun', mode: 'day', pos: '50% 42%' },
    { src: 'assets/banners/dawu.jpg', label: '屏東・北大武山', cls: 'banner-dawu', mode: 'day', pos: '50% 50%' },
    { src: 'assets/banners/eluanbi.jpg', label: '屏東・鵝鑾鼻', cls: 'banner-eluanbi', mode: 'day', pos: '50% 35%' },
    // 夜間組（5–9）
    { src: 'assets/banners/donggang-boat.jpg', label: '屏東・東港燒王船', cls: 'banner-donggang', mode: 'night', pos: '50% 35%' },
    { src: 'assets/banners/nmmba-tunnel.jpg', label: '屏東・海生館海底隧道', cls: 'banner-nmmba', mode: 'night', pos: '50% 50%' },
    { src: 'assets/banners/gaoshi-shrine.jpg', label: '屏東・高士神社', cls: 'banner-gaoshi', mode: 'night', pos: '50% 85%' },
    { src: 'assets/banners/victory-night.jpg', label: '屏東・勝利星村（夜景）', cls: 'banner-victory-night', mode: 'night', pos: '50% 62%' },
    { src: 'assets/banners/kenting-forest-cave.jpg', label: '屏東・墾丁國家公園森林遊樂區', cls: 'banner-kenting-cave', mode: 'night', pos: '50% 52%' }
  ];

  function getCurrentThemeMode() {
    return document.documentElement.getAttribute('data-theme') === 'dark' ? 'night' : 'day';
  }

  function loadBannerIndexForMode(mode) {
    const key = mode === 'night' ? BANNER_NIGHT_KEY : BANNER_DAY_KEY;
    const fallback = mode === 'night' ? 5 : 0;
    try {
      const raw = localStorage.getItem(key);
      if (raw !== null && raw !== '') {
        const n = Number(raw);
        if (Number.isInteger(n)) {
          return ((n % BANNERS.length) + BANNERS.length) % BANNERS.length;
        }
      }
    } catch {
      // ignore storage errors
    }
    return fallback;
  }

  function saveBannerIndexForMode(idx) {
    const entry = BANNERS[idx];
    if (!entry) return;
    const key = entry.mode === 'night' ? BANNER_NIGHT_KEY : BANNER_DAY_KEY;
    try {
      localStorage.setItem(key, String(idx));
    } catch {
      // ignore storage errors
    }
  }

  let bannerIdx = loadBannerIndexForMode(getCurrentThemeMode());
  let lastRenderedThemeMode = getCurrentThemeMode();

  const WEATHER_CACHE_KEY = 'ptbus_weather_cache_v1';
  const WEATHER_TTL_MS = 30 * 60 * 1000;
  const OPEN_METEO_URL =
    'https://api.open-meteo.com/v1/forecast?latitude=22.67&longitude=120.49&current=weather_code&daily=temperature_2m_max,temperature_2m_min&timezone=Asia%2FTaipei&forecast_days=1';

  function mapWmoWeather(code) {
    const c = Number(code);
    if (c === 0) return { label: '晴朗', icon: 'sun' };
    if (c === 1) return { label: '晴時多雲', icon: 'partly' };
    if (c === 2) return { label: '多雲時晴', icon: 'partly' };
    if (c === 3) return { label: '陰天', icon: 'cloud' };
    if (c === 45 || c === 48) return { label: '有霧', icon: 'cloud' };
    if ((c >= 51 && c <= 67) || (c >= 80 && c <= 82)) return { label: '短暫陣雨', icon: 'rain' };
    if (c >= 71 && c <= 77) return { label: '降雪', icon: 'cloud' };
    if (c >= 95 && c <= 99) return { label: '雷陣雨', icon: 'storm' };
    return { label: '多雲', icon: 'cloud' };
  }

  function weatherSvg(kind) {
    if (kind === 'sun') {
      return '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4L6 18M18 6l1.4-1.4"/></svg>';
    }
    if (kind === 'partly') {
      return '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8.5" r="3"/><path d="M9 3v1.2M3.5 8.5h1.2M5.2 4.7l.9.9M12.8 4.7l-.9.9"/><path d="M8.5 19h8.2a3.3 3.3 0 0 0 .4-6.58A4.6 4.6 0 0 0 8.2 13a3 3 0 0 0 .3 6z"/></svg>';
    }
    if (kind === 'rain') {
      return '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 15h10a3.5 3.5 0 0 0 .4-6.98A4.8 4.8 0 0 0 8.1 7.2 3.6 3.6 0 0 0 7 15z"/><path d="M9.5 18l-1 2.5M14.5 18l-1 2.5"/></svg>';
    }
    if (kind === 'storm') {
      return '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 14.5h10a3.5 3.5 0 0 0 .4-6.98A4.8 4.8 0 0 0 8.1 6.7 3.6 3.6 0 0 0 7 14.5z"/><path d="M12.5 14.5L10.5 18h2.5l-1 3"/></svg>';
    }
    return '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 18h10a4 4 0 0 0 .4-7.98A5.2 5.2 0 0 0 7.4 9.2 4 4 0 0 0 7 18z"/></svg>';
  }

  const REAL_GPS_KEY = 'ptbus_real_gps_v1';
  const GPS_TTL_MS = 24 * 60 * 60 * 1000;
  const DEFAULT_WEATHER_LOC = { lat: 22.67, lon: 120.49, township: '屏東市', isGps: false };
  const WEATHER_CACHE_PREFIX = 'ptbus_weather_cache_v1';
  const WEATHER_TTL_MS = 30 * 60 * 1000;

  function getActiveWeatherLocation() {
    try {
      const raw = localStorage.getItem(REAL_GPS_KEY);
      if (!raw) return DEFAULT_WEATHER_LOC;
      const parsed = JSON.parse(raw);
      const lat = Number(parsed?.lat);
      const lon = Number(parsed?.lon);
      const updatedAt = Number(parsed?.updatedAt);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(updatedAt)) {
        return DEFAULT_WEATHER_LOC;
      }
      if (Date.now() - updatedAt > GPS_TTL_MS) return DEFAULT_WEATHER_LOC;
      const township = String(parsed?.township || '').trim() || '屏東市';
      return { lat, lon, township, isGps: true };
    } catch {
      return DEFAULT_WEATHER_LOC;
    }
  }

  function getWeatherCacheKey(loc) {
    return `${WEATHER_CACHE_PREFIX}_${Number(loc.lat).toFixed(2)}_${Number(loc.lon).toFixed(2)}`;
  }

  function buildOpenMeteoUrl(loc) {
    return `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(Number(loc.lat).toFixed(4))}&longitude=${encodeURIComponent(Number(loc.lon).toFixed(4))}&current=weather_code&daily=temperature_2m_max,temperature_2m_min&timezone=Asia%2FTaipei&forecast_days=1`;
  }

  function loadWeatherCache(loc = getActiveWeatherLocation()) {
    try {
      const raw = localStorage.getItem(getWeatherCacheKey(loc));
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed.ts !== 'number') return null;
      if (Date.now() - parsed.ts > WEATHER_TTL_MS) return null;
      return parsed.data || null;
    } catch {
      return null;
    }
  }

  function saveWeatherCache(loc, data) {
    try {
      localStorage.setItem(getWeatherCacheKey(loc), JSON.stringify({ ts: Date.now(), data }));
    } catch {
      // ignore storage errors
    }
  }

  let weatherFetching = false;

  function renderWeatherInner(data, failed = false, slow = false, loc = getActiveWeatherLocation()) {
    const gpsPin = loc.isGps && window.Icons ? `${window.Icons.svg('map-pin')} ` : '';
    const resetBtn = loc.isGps
      ? `<button type="button" class="recent-clear-link" id="homeWeatherResetBtn" title="切回預設屏東市天氣" style="margin-left:6px;">重設</button>`
      : '';

    if (failed) {
      return `
        <div class="hw-left">
          <span class="hw-icon" aria-hidden="true">${weatherSvg('cloud')}</span>
          <span class="hw-text">${gpsPin}${escapeHtml(loc.township)}・暫無法取得天氣</span>
          ${resetBtn}
        </div>
        <button type="button" class="loading-retry-btn" id="homeWeatherRetryBtn">重試</button>
      `;
    }
    if (!data) {
      return `
        <div class="skel-weather-row">
          <div class="skel-weather-left">
            <span class="skel-block skel-circle" aria-hidden="true"></span>
            <span class="skel-block skel-line skel-w-60" aria-hidden="true"></span>
          </div>
          <span class="skel-block skel-pill" aria-hidden="true"></span>
        </div>
        <span class="inline-loading-note" role="status" style="margin-top:4px;font-size:11px;">${slow ? '連線較慢，請再稍等一下…' : '天氣載入中，請稍等…'}</span>
      `;
    }
    const meta = mapWmoWeather(data.code);
    const hasTemps = Number.isFinite(data.max) && Number.isFinite(data.min);
    return `
      <div class="hw-left">
        <span class="hw-icon" aria-hidden="true">${weatherSvg(meta.icon)}</span>
        <span class="hw-text">${gpsPin}${escapeHtml(loc.township)}・${meta.label}</span>
        ${resetBtn}
      </div>
      ${
        hasTemps
          ? `<div class="hw-temps">最高 ${Math.round(data.max)}° ／ 最低 ${Math.round(data.min)}°C</div>`
          : ''
      }
    `;
  }

  function bindWeatherActions(container) {
    const retryBtn = container?.querySelector('#homeWeatherRetryBtn') || document.getElementById('homeWeatherRetryBtn');
    if (retryBtn) {
      retryBtn.addEventListener('click', () => ensureWeatherLoaded(container, true));
    }
    const resetBtn = container?.querySelector('#homeWeatherResetBtn') || document.getElementById('homeWeatherResetBtn');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        try {
          localStorage.removeItem(REAL_GPS_KEY);
        } catch {
          // ignore storage errors
        }
        ensureWeatherLoaded(container, false);
      });
    }
  }

  async function ensureWeatherLoaded(container, force = false) {
    const el = container?.querySelector('#homeWeatherCard') || document.getElementById('homeWeatherCard');
    if (!el) return;
    const loc = getActiveWeatherLocation();
    if (!force) {
      const cached = loadWeatherCache(loc);
      if (cached) {
        el.innerHTML = renderWeatherInner(cached, false, false, loc);
        bindWeatherActions(container);
        return;
      }
    }
    if (weatherFetching) return;
    weatherFetching = true;
    el.innerHTML = renderWeatherInner(null, false, false, loc);

    const slowTimer = setTimeout(() => {
      if (weatherFetching) {
        const liveEl = document.getElementById('homeWeatherCard');
        if (liveEl) liveEl.innerHTML = renderWeatherInner(null, false, true, loc);
      }
    }, 4000);

    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutTimer = setTimeout(() => {
      if (ctrl) ctrl.abort();
    }, 13000);

    try {
      const res = await fetch(buildOpenMeteoUrl(loc), { method: 'GET', signal: ctrl ? ctrl.signal : undefined });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const code = json?.current?.weather_code;
      const max = json?.daily?.temperature_2m_max?.[0];
      const min = json?.daily?.temperature_2m_min?.[0];
      if (!Number.isFinite(Number(max)) || !Number.isFinite(Number(min))) {
        throw new Error('缺少溫度欄位');
      }
      const data = { code: Number(code), max: Number(max), min: Number(min) };
      saveWeatherCache(loc, data);
      const liveEl = document.getElementById('homeWeatherCard');
      if (liveEl) {
        liveEl.innerHTML = renderWeatherInner(data, false, false, loc);
        bindWeatherActions(container);
      }
    } catch {
      const liveEl = document.getElementById('homeWeatherCard');
      if (liveEl) {
        liveEl.innerHTML = renderWeatherInner(null, true, false, loc);
        bindWeatherActions(container);
      }
    } finally {
      clearTimeout(slowTimer);
      clearTimeout(timeoutTimer);
      weatherFetching = false;
    }
  }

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

  function render(container) {
    const curMode = getCurrentThemeMode();
    if (curMode !== lastRenderedThemeMode) {
      bannerIdx = loadBannerIndexForMode(curMode);
      lastRenderedThemeMode = curMode;
    }
    const activeBanner = BANNERS[bannerIdx] || BANNERS[0];
    container.innerHTML = `
      <div class="section-stack home-stack">
        <div class="landmark-banner ${activeBanner.cls} home-banner" id="homeBannerCarousel" data-banner-mode="${activeBanner.mode}">
          <img
            id="homeBannerImg"
            class="home-banner-img"
            src="${activeBanner.src}"
            alt="${activeBanner.label}"
            style="object-position: ${activeBanner.pos || '50% 50%'};"
            loading="eager"
            onerror="this.style.display='none'"
          />
          <button type="button" class="banner-nav-btn banner-prev" id="homeBannerPrev" aria-label="上一張風景">‹</button>
          <button type="button" class="banner-nav-btn banner-next" id="homeBannerNext" aria-label="下一張風景">›</button>
          <span class="landmark-pill" id="homeBannerPill">${activeBanner.label}</span>
        </div>

        <div class="sim-control-bar home-status-bar">
          <div class="sim-status-left">
            <span class="live-beacon"></span>
            <span id="homeClockText">${escapeHtml(getClockText())}</span>
          </div>
          <div class="sim-controls-right">
            <button id="homeRefreshBtn" class="sim-btn home-refresh-btn" title="立即重新抓取即時動態" aria-label="重新整理">↻</button>
          </div>
          <div class="tdx-progress-track" id="homeProgressTrack" aria-hidden="true"><div class="tdx-progress-fill" id="homeProgressFill"></div></div>
        </div>

        <div class="home-weather-card" id="homeWeatherCard" aria-live="polite">
          ${renderWeatherInner(loadWeatherCache(), false)}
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
            <div class="home-card-title">擁擠回報</div>
            <div class="home-card-sub">時段推估與乘客回報</div>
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
      </div>
    `;

    bindEvents(container);
    bindHeaderSearch();
    ensureWeatherLoaded(container);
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

    const bannerEl = container.querySelector('#homeBannerCarousel');
    const bannerImg = container.querySelector('#homeBannerImg');
    const bannerPill = container.querySelector('#homeBannerPill');
    const switchBanner = (delta) => {
      if (!bannerEl || !bannerImg || !bannerPill) return;
      const nextIdx = (bannerIdx + delta + BANNERS.length) % BANNERS.length;
      if (nextIdx === bannerIdx) return;
      bannerIdx = nextIdx;
      saveBannerIndexForMode(bannerIdx);
      const next = BANNERS[bannerIdx];

      bannerImg.classList.add('is-fading');
      setTimeout(() => {
        bannerEl.className = `landmark-banner ${next.cls} home-banner`;
        bannerEl.setAttribute('data-banner-mode', next.mode);
        bannerImg.style.display = 'block';
        bannerImg.src = next.src;
        bannerImg.alt = next.label;
        bannerImg.style.objectPosition = next.pos || '50% 50%';
        bannerPill.textContent = next.label;
        requestAnimationFrame(() => {
          bannerImg.classList.remove('is-fading');
        });
      }, 150);
    };

    container.querySelector('#homeBannerPrev')?.addEventListener('click', (e) => {
      e.stopPropagation();
      switchBanner(-1);
    });
    container.querySelector('#homeBannerNext')?.addEventListener('click', (e) => {
      e.stopPropagation();
      switchBanner(1);
    });

    if (bannerEl) {
      let touchStartX = null;
      let touchStartY = null;
      bannerEl.addEventListener('touchstart', (e) => {
        const t = e.touches && e.touches[0];
        if (!t) return;
        touchStartX = t.clientX;
        touchStartY = t.clientY;
      }, { passive: true });

      bannerEl.addEventListener('touchend', (e) => {
        if (touchStartX === null) return;
        const t = e.changedTouches && e.changedTouches[0];
        if (!t) return;
        const dx = t.clientX - touchStartX;
        const dy = t.clientY - touchStartY;
        touchStartX = null;
        touchStartY = null;
        if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy)) {
          switchBanner(dx < 0 ? 1 : -1);
        }
      }, { passive: true });
    }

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
    const clearBtn = document.getElementById('homeQuickSearchClearBtn');
    const dropdown = document.getElementById('homeQuickSearchList');
    if (!input || !dropdown) return;
    searchBound = true;

    const syncClearBtn = () => {
      if (clearBtn) clearBtn.style.display = input.value ? 'inline-flex' : 'none';
    };

    const closeDropdown = () => {
      dropdown.style.display = 'none';
    };

    const renderList = () => {
      syncClearBtn();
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

    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        input.value = '';
        dropdown.innerHTML = '';
        closeDropdown();
        syncClearBtn();
        input.focus();
      });
    }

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
  }

  function setBannerByTheme(theme) {
    const targetMode = theme === 'dark' ? 'night' : 'day';
    lastRenderedThemeMode = targetMode;
    bannerIdx = loadBannerIndexForMode(targetMode);
    const bannerEl = document.getElementById('homeBannerCarousel');
    const bannerImg = document.getElementById('homeBannerImg');
    const bannerPill = document.getElementById('homeBannerPill');
    if (!bannerEl || !bannerImg || !bannerPill) return;
    const next = BANNERS[bannerIdx];
    bannerImg.classList.add('is-fading');
    setTimeout(() => {
      bannerEl.className = `landmark-banner ${next.cls} home-banner`;
      bannerEl.setAttribute('data-banner-mode', next.mode);
      bannerImg.style.display = 'block';
      bannerImg.src = next.src;
      bannerImg.alt = next.label;
      bannerPill.textContent = next.label;
      requestAnimationFrame(() => {
        bannerImg.classList.remove('is-fading');
      });
    }, 150);
  }

  return { render, updateLive, setBannerByTheme };
})();
