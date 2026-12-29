/**
 * 起訖點路線規劃、一次轉乘演算法（BFS）與票價計算引擎
 * 對應對話中「功能 1：選取出發地與到達地點（路線、票價、時間）」
 */

window.RoutePlanner = (() => {
  const { stops, routes } = window.PINGTUNG_DATA;

  // 屏東縣 33 鄉鎮市行政區中心座標（供站牌缺少鄉鎮欄位時自動推斷）
  const PT_TOWNSHIPS = [
    { name: '屏東市', lat: 22.6693, lng: 120.4862, kw: ['屏東轉運', '屏東車站', '屏東公園', '屏大', '屏東總圖', '勝利星村', '榮民', '民生路', '自由路', '復興路', '建國路', '廣東路', '崇蘭', '海豐', '歸來', '公館', '瑞光', '千禧'] },
    { name: '潮州鎮', lat: 22.5504, lng: 120.5426, kw: ['潮州', '光春', '泗林', '八大森林', '潮中'] },
    { name: '東港鎮', lat: 22.4648, lng: 120.4534, kw: ['東港', '大鵬灣', '東琉', '華僑市場', '輔英'] },
    { name: '恆春鎮', lat: 22.0040, lng: 120.7438, kw: ['恆春', '墾丁', '小灣', '南灣', '鵝鑾鼻', '船帆石', '貓鼻頭', '後壁湖', '龍磐', '大灣', '社頂'] },
    { name: '內埔鄉', lat: 22.6119, lng: 120.5670, kw: ['內埔', '東寧', '屏科大', '科大', '老埤', '龍泉', '美和', '豐田', '黎明', '水門國小', '建興', '竹圍', '中林', '繁昌', '榮民之家'] },
    { name: '萬丹鄉', lat: 22.5892, lng: 120.4910, kw: ['萬丹', '社皮', '興化', '新庄', '香社', '廣安', '萬惠', '竹林'] },
    { name: '長治鄉', lat: 22.6778, lng: 120.5269, kw: ['長治', '繁華', '德協', '香揚', '崙上', '潭頭', '進興'] },
    { name: '麟洛鄉', lat: 22.6512, lng: 120.5270, kw: ['麟洛', '麟趾', '運動公園', '成功路'] },
    { name: '九如鄉', lat: 22.7318, lng: 120.4903, kw: ['九如', '後庄', '耆老', '三塊'] },
    { name: '里港鄉', lat: 22.7793, lng: 120.4945, kw: ['里港', '土庫', '過江', '三廍', '載興', '中和'] },
    { name: '鹽埔鄉', lat: 22.7544, lng: 120.5712, kw: ['鹽埔', '新圍', '大仁', '彭厝', '仕絨', '振興', '高朗'] },
    { name: '高樹鄉', lat: 22.8266, lng: 120.6001, kw: ['高樹', '大津', '泰山', '新豐', '廣福', '建興', '菜寮'] },
    { name: '萬巒鄉', lat: 22.5719, lng: 120.5681, kw: ['萬巒', '佳佐', '萬金', '五溝', '赤山', '成德', '硫黃'] },
    { name: '竹田鄉', lat: 22.5858, lng: 120.5290, kw: ['竹田', '西勢', '二崙', '美崙', '頭崙', '六巷', '履豐'] },
    { name: '新埤鄉', lat: 22.4694, lng: 120.5488, kw: ['新埤', '箕湖', '建功', '打鐵', '南豐'] },
    { name: '枋寮鄉', lat: 22.3652, lng: 120.5944, kw: ['枋寮', '水底寮', '新開', '大庄', '東海', '玉泉'] },
    { name: '新園鄉', lat: 22.5210, lng: 120.4590, kw: ['新園', '烏龍', '鹽埔漁港', '仙公廟', '五房', '興龍'] },
    { name: '崁頂鄉', lat: 22.5142, lng: 120.5145, kw: ['崁頂', '南望安', '越溪', '港東', '崁頂北勢'] },
    { name: '林邊鄉', lat: 22.4337, lng: 120.5150, kw: ['林邊', '崎峰', '水利', '竹林'] },
    { name: '南州鄉', lat: 22.4902, lng: 120.5094, kw: ['南州', '溪北', '溪南', '七塊'] },
    { name: '佳冬鄉', lat: 22.4167, lng: 120.5522, kw: ['佳冬', '羌園', '昌隆', '豐隆', '石光', '燄溫'] },
    { name: '琉球鄉', lat: 22.3396, lng: 120.3694, kw: ['小琉球', '白沙', '大福', '杉福'] },
    { name: '車城鄉', lat: 22.0715, lng: 120.7136, kw: ['車城', '四重溪', '海生館', '保力', '射寮', '海口'] },
    { name: '滿州鄉', lat: 22.0205, lng: 120.8384, kw: ['滿州', '佳樂水', '港口', '長樂', '九棚', '旭海'] },
    { name: '枋山鄉', lat: 22.2602, lng: 120.6540, kw: ['枋山', '楓港', '加祿', '成功'] },
    { name: '三地門鄉', lat: 22.7138, lng: 120.6546, kw: ['三地門', '水門', '山川琉璃', '賽嘉', '口社', '青葉', '大社'] },
    { name: '霧台鄉', lat: 22.7486, lng: 120.7316, kw: ['霧台', '霧臺', '神山', '好茶', '谷川', '阿禮'] },
    { name: '瑪家鄉', lat: 22.7076, lng: 120.6579, kw: ['瑪家', '北葉', '涼山', '排灣', '禮納里', '原住民族'] },
    { name: '泰武鄉', lat: 22.5896, lng: 120.6319, kw: ['泰武', '吾拉魯滋', '萬安', '佳平', '平和', '武潭'] },
    { name: '來義鄉', lat: 22.5256, lng: 120.6345, kw: ['來義', '古樓', '南和', '丹林', '義林', '望嘉', '文樂'] },
    { name: '春日鄉', lat: 22.3712, lng: 120.6295, kw: ['春日', '歸崇', '士文', '古華', '七佳', '力里'] },
    { name: '獅子鄉', lat: 22.2016, lng: 120.7042, kw: ['獅子', '草埔', '丹路', '內文', '竹坑', '伊屯'] },
    { name: '牡丹鄉', lat: 22.1257, lng: 120.7798, kw: ['牡丹', '石門', '旭海', '東源', '高士', '四林'] }
  ];

  // 官方真實票價快取：key = `${routeNumber}|${fromNorm}|${toNorm}`
  const officialFareCache = new Map();
  const fareInFlight = new Set();

  function inferTownship(stop) {
    if (!stop) return '屏東縣';
    const rawArea = String(stop.area || '').trim();
    if (rawArea && rawArea !== '屏東縣') return rawArea;

    const name = String(stop.name || '');
    // 1) 明確標註行政區括號或「XX鄉／XX鎮／屏東市」之站名優先判定（如 (恆) → 恆春鎮、屏東縣佳冬鄉公所 → 佳冬鄉）
    if (/[（(]恆[）)]/.test(name)) return '恆春鎮';
    for (const tw of PT_TOWNSHIPS) {
      if (tw.name === '屏東市') {
        if (name.includes('屏東市')) return '屏東市';
        continue;
      }
      if (name.includes(tw.name)) return tw.name;
    }

    // 注意：「東寧市場」在內埔，「九如東寧社區」已由上方「九如」命中
    if (name.includes('東寧市場')) return '內埔鄉';

    // 2) 非上述特例、且名稱不含他鄉鎮關鍵字之「龍泉國小(恆)/水泉國小龍泉分校」勿誤歸內埔
    if (name.includes('水泉國小') || name.includes('龍泉分校')) return '恆春鎮';

    for (const tw of PT_TOWNSHIPS) {
      if (tw.kw.some((k) => name.includes(k))) return tw.name;
    }

    // 3) 明確以「屏東」開頭之市區機關學校醫院（排除位於內埔/萬巒之屏科大/可可園區/榮家）
    if (
      name.startsWith('屏東') &&
      !name.startsWith('屏東科技大學') &&
      !name.startsWith('屏東可可園區') &&
      !name.startsWith('屏東榮民之家')
    ) {
      return '屏東市';
    }

    const lat = Number(stop.lat);
    const lng = Number(stop.lng);
    const isDefaultCoord = Math.abs(lat - 22.6693) < 0.0002 && Math.abs(lng - 120.4862) < 0.0002;
    if (Number.isFinite(lat) && Number.isFinite(lng) && !isDefaultCoord && window.BusSimulator?.haversineMeters) {
      let best = null;
      let bestDist = Infinity;
      for (const tw of PT_TOWNSHIPS) {
        const d = window.BusSimulator.haversineMeters(lat, lng, tw.lat, tw.lng);
        if (d < bestDist) {
          bestDist = d;
          best = tw.name;
        }
      }
      if (best) return best;
    }

    return '屏東縣';
  }

  function getFareCacheKey(routeNumber, fromName, toName) {
    return `${String(routeNumber || '').trim()}|${normalizeStopName(fromName)}|${normalizeStopName(toName)}`;
  }

  function getApiUrl(path) {
    if (window.location.protocol === 'file:') return path;
    return `${window.location.origin}${path}`;
  }

  // 非同步抓取官方真實票價（TDX RouteFare 優先，ebus.pthg.gov.tw 備援），成功後回呼更新 UI
  async function fetchOfficialFare(route, dir, fromStop, toStop) {
    if (!route || !fromStop || !toStop || window.location.protocol === 'file:') return null;
    const key = getFareCacheKey(route.number, fromStop.name, toStop.name);
    if (officialFareCache.has(key)) return officialFareCache.get(key);
    if (fareInFlight.has(key)) return null;
    fareInFlight.add(key);

    try {
      const tdxType = route.tdxType === 'InterCity' ? 'InterCity' : 'City';
      const url = getApiUrl(
        `/api/tdx/fare?route=${encodeURIComponent(route.number)}&type=${encodeURIComponent(tdxType)}&dir=${encodeURIComponent(dir || '')}&from=${encodeURIComponent(fromStop.name)}&to=${encodeURIComponent(toStop.name)}`
      );
      const res = await fetch(url, { method: 'GET' });
      if (!res.ok) return null;
      const json = await res.json();
      if (json.ok && json.found && Number.isFinite(Number(json.full)) && Number(json.full) > 0) {
        const result = {
          full: Number(json.full),
          half: Number.isFinite(Number(json.half)) ? Number(json.half) : Math.round(Number(json.full) / 2),
          source: json.source || 'tdx',
          note: json.note || '官方票價'
        };
        officialFareCache.set(key, result);
        return result;
      }
      // 沒找到官方票價也記錄 null，避免重複請求
      officialFareCache.set(key, null);
      return null;
    } catch {
      return null;
    } finally {
      fareInFlight.delete(key);
    }
  }

  // 座標快取：正規化站名 -> 真實座標（僅在 stops 數量變動時重建，避免重複掃描）
  let normCoordCache = null;
  let normCoordCacheCount = -1;

  function isPlaceholderStop(s) {
    if (!s) return true;
    if (s.isPlaceholderCoord === true) return true;
    const lat = Number(s.lat);
    const lng = Number(s.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return true;
    if (
      String(s.id || '').startsWith('IDX_') &&
      Math.abs(lat - 22.6693) < 0.0002 &&
      Math.abs(lng - 120.4862) < 0.0002
    ) {
      return true;
    }
    return false;
  }

  function getNormCoordMap() {
    const rawCount = Object.keys(stops).length;
    if (normCoordCache && normCoordCacheCount === rawCount) return normCoordCache;

    const map = new Map();
    Object.values(stops).forEach((cand) => {
      if (!cand || isPlaceholderStop(cand)) return;
      const key = normalizeStopName(cand.name);
      if (key && !map.has(key)) {
        map.set(key, { lat: Number(cand.lat), lng: Number(cand.lng) });
      }
    });
    // 僅在無站牌座標時，以屏東鄉鎮市「完全同名」作為最低優先備援（例：萬巒）
    PT_TOWNSHIPS.forEach((tw) => {
      const shortName = tw.name.replace(/[鄉鎮市]$/, '');
      if (shortName && !map.has(shortName)) {
        map.set(shortName, { lat: tw.lat, lng: tw.lng });
      }
    });

    normCoordCache = map;
    normCoordCacheCount = rawCount;
    return map;
  }

  function resolveStopCoord(stopObj) {
    if (stopObj && !isPlaceholderStop(stopObj)) {
      return { lat: Number(stopObj.lat), lng: Number(stopObj.lng) };
    }
    const norm = normalizeStopName(stopObj?.name);
    if (!norm) return null;
    return getNormCoordMap().get(norm) || null;
  }

  // 同名異站嚴格守門：轉乘兩站距離上限（公尺）、單一樞紐關鍵詞與語意區別括號
  const MAX_TRANSFER_METERS = 300;
  const WALK_NOTICE_MIN_METERS = 80;
  const UNIQUE_HUB_RE = /(轉運站|高鐵|火車站|車站$|科技大學|大學$|校區$|圓環$|海生館|博物館|屏東公園|勝利星村|大鵬灣|屏東總圖|基督教醫院|國仁醫院|榮民總醫院|屏東醫院)$/;
  const SEMANTIC_DIFF_RE = /(前站|後站|一校門|二校門|三校門|側門|正門|南門|北門|東門|西門|南側|北側|東側|西側|國內|國際)/;

  // 統一移除輔助括號（近...／往...／預約站）與空白，取得純站名與群組鍵值「行政區｜純站名」
  function stripAuxSuffix(name) {
    return String(name || '')
      .replace(/（近[^）]*）|\(近[^)]*\)|（往[^）]*）|\(往[^)]*\)/g, '')
      .replace(/[（(][^）)]*[）)]/g, '')
      .replace(/預約站/g, '')
      .replace(/\s+/g, '')
      .trim();
  }

  // 移除純服務註記（預約站），保留語意差異括號（如正門/側門、國內/國際）供同站判斷
  function stripServiceNote(name) {
    return String(name || '')
      .replace(/[（(]\s*預約站\s*[）)]/g, '')
      .replace(/預約站/g, '')
      .replace(/\s+/g, '')
      .trim();
  }

  function getStopGroupKey(township, rawName) {
    const pure = stripAuxSuffix(rawName);
    const tw = String(township || '屏東縣').trim() || '屏東縣';
    return `${tw}|${pure}`;
  }

  function getCoordSource(sObj) {
    if (!sObj) return 'missing';
    if (sObj.coordSource === 'real') return 'real';
    if (sObj.coordSource === 'interpolated') return 'interpolated';
    if (isPlaceholderStop(sObj)) return 'missing';
    const idStr = String(sObj.id || '');
    if (/^R\d+(_IN)?_S\d+/.test(idStr)) return 'interpolated';
    return 'real';
  }

  // 單次建立之全縣路網索引快取（Prefix Sum 累積距離 ＋ 含座標/鄉鎮/聚落之反向索引 ＋ 查詢結果快取）
  let plannerIndexCache = null;
  let plannerIndexSig = '';
  const tripResultCache = new Map();
  const MAX_TRIP_CACHE = 40;

  function getIndexSignature() {
    return `${routes.length}|${Object.keys(stops).length}`;
  }

  function isValidLatLng(lat, lng) {
    return Number.isFinite(lat) && Number.isFinite(lng) && lat >= 21 && lat <= 26 && lng >= 118 && lng <= 123;
  }

  function buildPlannerIndex() {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const haversine = window.BusSimulator?.haversineMeters;
    const coordMap = getNormCoordMap();
    const routeDirs = [];
    const stopToRouteDirs = new Map(); // normName -> Array<stopNode>

    // Step 1: 收集所有具真實（非內插、非占位）座標的站位紀錄，供「鄰站語境一致」與「單一樞紐」驗證繼承
    const verifiedByNorm = new Map(); // norm -> Array<{ lat, lon, township, neighbors: Set<string>, stopId }>
    routes.forEach((route) => {
      ['outbound', 'inbound'].forEach((dir) => {
        const stopList = route.directions?.[dir]?.stops || [];
        const len = stopList.length;
        if (len < 2) return;
        const norms = stopList.map((sid) => normalizeStopName(stops[sid]?.name || sid));
        for (let i = 0; i < len; i++) {
          const sid = stopList[i];
          const sObj = stops[sid];
          const norm = norms[i];
          if (!norm || !sObj || getCoordSource(sObj) !== 'real') continue;
          const lat = Number(sObj.lat);
          const lon = Number(sObj.lng);
          if (!isValidLatLng(lat, lon)) continue;
          const nb = new Set();
          if (i > 0 && norms[i - 1]) nb.add(norms[i - 1]);
          if (i < len - 1 && norms[i + 1]) nb.add(norms[i + 1]);
          let arr = verifiedByNorm.get(norm);
          if (!arr) {
            arr = [];
            verifiedByNorm.set(norm, arr);
          }
          arr.push({ lat, lon, township: inferTownship(sObj), neighbors: nb, stopId: sid });
        }
      });
    });

    // 判斷哪些 verified 站名是全縣唯一實體點（所有真實座標相距 <= 300m 且符合樞紐命名規則）
    const uniqueHubByNorm = new Map();
    verifiedByNorm.forEach((list, norm) => {
      if (!UNIQUE_HUB_RE.test(norm) || list.length === 0) return;
      const base = list[0];
      let allClose = true;
      if (haversine) {
        for (let i = 1; i < list.length; i++) {
          if (haversine(base.lat, base.lon, list[i].lat, list[i].lon) > MAX_TRANSFER_METERS) {
            allClose = false;
            break;
          }
        }
      }
      if (allClose) uniqueHubByNorm.set(norm, base);
    });

    // Step 2: 依每條路線方向建立完整 stopNodes 與 Prefix Sum cumDist
    const allNodesByNorm = new Map(); // norm -> Array<stopNode>

    const resolveVerifiedForNode = (sObj, norm, prevNorm, nextNorm) => {
      const rawSrc = getCoordSource(sObj);
      // (A) 站位本身已有真實非內插、非占位座標
      if (rawSrc === 'real') {
        const lat = Number(sObj.lat);
        const lon = Number(sObj.lng);
        if (isValidLatLng(lat, lon)) {
          return { lat, lon, hasRealCoord: true, coordSource: 'real', township: inferTownship(sObj) };
        }
      }
      // (B) 同名且「相鄰站語境吻合」才繼承真實座標（防止 8216 和興誤繼承 8239 內埔和興）
      const vList = verifiedByNorm.get(norm);
      if (vList && (prevNorm || nextNorm)) {
        let best = null;
        let bestScore = 0;
        for (let i = 0; i < vList.length; i++) {
          const cand = vList[i];
          let score = 0;
          if (prevNorm && cand.neighbors.has(prevNorm)) score++;
          if (nextNorm && cand.neighbors.has(nextNorm)) score++;
          if (score > bestScore) {
            bestScore = score;
            best = cand;
          }
        }
        if (best && bestScore >= 1) {
          return { lat: best.lat, lon: best.lon, hasRealCoord: true, coordSource: 'real', township: best.township };
        }
      }
      // (C) 全縣唯一主要樞紐（轉運站／車站／大學／圓環等）
      const hub = uniqueHubByNorm.get(norm);
      if (hub) {
        return { lat: hub.lat, lon: hub.lon, hasRealCoord: true, coordSource: 'real', township: hub.township };
      }
      // (D) 內插或缺少真實座標：保留 hasRealCoord = false，絕不可在轉乘時盲配
      return {
        lat: rawSrc === 'interpolated' ? Number(sObj.lat) : null,
        lon: rawSrc === 'interpolated' ? Number(sObj.lng) : null,
        hasRealCoord: false,
        coordSource: rawSrc,
        township: inferTownship(sObj)
      };
    };

    const resolveDistCoord = (verified, norm) => {
      if (verified.hasRealCoord) return { lat: verified.lat, lng: verified.lon };
      if (!norm) return null;
      return coordMap.get(norm) || null;
    };

    routes.forEach((route) => {
      ['outbound', 'inbound'].forEach((dir) => {
        const stopList = route.directions?.[dir]?.stops || [];
        const len = stopList.length;
        if (len < 2) return;

        const normList = new Array(len);
        const stopNodes = new Array(len);
        const firstIdxByNorm = new Map();
        const lastIdxByNorm = new Map();
        const rawCumDist = new Float64Array(len);
        const cumPts = new Uint16Array(len);

        for (let i = 0; i < len; i++) {
          const sid = stopList[i];
          normList[i] = normalizeStopName(stops[sid]?.name || sid);
        }

        let prevCoord = null;
        let runningKm = 0;
        let ptCount = 0;

        for (let i = 0; i < len; i++) {
          const sid = stopList[i];
          const sObj = stops[sid];
          const stopName = sObj?.name || sid;
          const norm = normList[i];
          const prevNorm = i > 0 ? normList[i - 1] : '';
          const nextNorm = i < len - 1 ? normList[i + 1] : '';

          if (norm) {
            if (!firstIdxByNorm.has(norm)) firstIdxByNorm.set(norm, i);
            lastIdxByNorm.set(norm, i);
          }

          const verified = resolveVerifiedForNode(sObj, norm, prevNorm, nextNorm);
          const distCoord = resolveDistCoord(verified, norm);
          if (distCoord) {
            ptCount++;
            if (prevCoord && haversine) {
              runningKm += haversine(prevCoord.lat, prevCoord.lng, distCoord.lat, distCoord.lng) / 1000;
            }
            prevCoord = distCoord;
          }
          rawCumDist[i] = runningKm;
          cumPts[i] = ptCount;

          const node = {
            routeId: route.id,
            dir,
            stopIdx: i,
            stopId: sid,
            stopName,
            normName: norm,
            lat: verified.lat,
            lon: verified.lon,
            hasRealCoord: verified.hasRealCoord,
            coordSource: verified.coordSource,
            hasSemanticDiff: SEMANTIC_DIFF_RE.test(stopName),
            township: verified.township,
            prevNorm,
            nextNorm,
            clusterId: 0
          };
          stopNodes[i] = node;

          if (norm) {
            let group = allNodesByNorm.get(norm);
            if (!group) {
              group = [];
              allNodesByNorm.set(norm, group);
            }
            group.push(node);
          }
        }

        // 第二趟微調：僅讀取原始已確認鄉鎮快照 origTownships（禁止邊改邊讀造成如 1839 九如衛生所骨牌污染監理站／屏東中學／縣政府）
        const origTownships = stopNodes.map((nd) => nd.township);
        for (let i = 0; i < len; i++) {
          if (origTownships[i] && origTownships[i] !== '屏東縣') continue;
          for (let step = 1; step <= 4; step++) {
            const left = i - step >= 0 ? origTownships[i - step] : '';
            const right = i + step < len ? origTownships[i + step] : '';
            const hasL = Boolean(left && left !== '屏東縣');
            const hasR = Boolean(right && right !== '屏東縣');
            if (hasL && hasR) {
              stopNodes[i].township = right; // 左右等距時優先依行進方向或右側，避免回頭污染
              break;
            }
            if (hasL) {
              stopNodes[i].township = left;
              break;
            }
            if (hasR) {
              stopNodes[i].township = right;
              break;
            }
          }
        }

        // 依該方向座標密度決定單次烘焙的道路繞行係數（避免轉乘迴圈重複計算）
        const detourFactor = ptCount >= 5 ? 1.05 : ptCount >= 3 ? 1.12 : 1.2;
        const cumDist = new Float64Array(len);
        for (let i = 0; i < len; i++) {
          cumDist[i] = rawCumDist[i] * detourFactor;
        }

        const rd = {
          route,
          dir,
          stopList,
          normList,
          stopNodes,
          cumDist,
          cumPts,
          firstIdxByNorm,
          lastIdxByNorm,
          detourFactor
        };
        routeDirs.push(rd);

        // 反向索引：每個正規化站名記錄經過的路線方向與實際站位資訊
        firstIdxByNorm.forEach((idx, norm) => {
          const nObj = stopNodes[idx];
          let bucket = stopToRouteDirs.get(norm);
          if (!bucket) {
            bucket = [];
            stopToRouteDirs.set(norm, bucket);
          }
          bucket.push({
            rd,
            idx,
            routeId: route.id,
            dir,
            stopIdx: idx,
            stopId: nObj.stopId,
            stopName: nObj.stopName,
            normName: norm,
            lat: nObj.lat,
            lon: nObj.lon,
            hasRealCoord: nObj.hasRealCoord,
            township: nObj.township
          });
        });
      });
    });

    // Step 3: 同名站嚴格群組化
    // 1) 同行政區＋同純站名＋皆為真實座標且直線距離 <= 300m -> 合併為同一節點
    // 2) 真實座標且距離 > 300m -> 絕不合併
    // 3) 跨行政區同名站 -> 絕不自動合併（真實距離 <= 300m 另標 borderWarning）
    // 4) 內插/估算/缺漏座標 -> 保守維持待確認，轉乘端不盲配；搜尋選單同區同純站名（無語意差異括號）整合為 1 筆避免誤拆（如屏東中學）
    const multiLocationNames = new Set();
    const stopOptions = [];
    const nodeClusterByStopId = new Map(); // stopId -> `${norm}#${cid}`

    allNodesByNorm.forEach((nodes, norm) => {
      const n = nodes.length;
      const parent = new Int32Array(n);
      for (let i = 0; i < n; i++) parent[i] = i;
      const find = (x) => {
        while (parent[x] !== x) {
          parent[x] = parent[parent[x]];
          x = parent[x];
        }
        return x;
      };
      const union = (a, b) => {
        const ra = find(a);
        const rb = find(b);
        if (ra !== rb) parent[rb] = ra;
      };

      const canMergePair = (na, nb) => {
        // 跨行政區同名站絕不自動合併
        const twA = na.township || '屏東縣';
        const twB = nb.township || '屏東縣';
        if (twA !== twB) return false;
        // 語意明顯不同（正門/側門、國內/國際、前站/後站等），先排除純服務註記（預約站）再比對；若仍不同則必須雙方皆為真實座標且 <= 300m
        if ((na.hasSemanticDiff || nb.hasSemanticDiff) && stripServiceNote(na.stopName) !== stripServiceNote(nb.stopName)) {
          if (!na.hasRealCoord || !nb.hasRealCoord || !haversine) return false;
          return haversine(na.lat, na.lon, nb.lat, nb.lon) <= MAX_TRANSFER_METERS;
        }
        // 雙方皆有真實座標：嚴格檢查直線距離 <= 300m
        if (na.hasRealCoord && nb.hasRealCoord) {
          if (!haversine) return false;
          return haversine(na.lat, na.lon, nb.lat, nb.lon) <= MAX_TRANSFER_METERS;
        }
        // 一方有真實座標一方沒有：保守不自動合併為同一轉乘節點
        if (na.hasRealCoord !== nb.hasRealCoord) return false;
        // 兩方皆缺真實座標（且同行政區、無語意衝突）：搜尋層統一為同一群組，但 transfer 端仍因 hasRealCoord=false 禁止盲配
        return true;
      };

      // 先以「行政區｜純站名」分桶，避免跨區或跨群 O(N^2)
      const byGroupKey = new Map();
      for (let i = 0; i < n; i++) {
        const gk = getStopGroupKey(nodes[i].township, nodes[i].stopName);
        let bucket = byGroupKey.get(gk);
        if (!bucket) {
          bucket = [];
          byGroupKey.set(gk, bucket);
        }
        bucket.push(i);
      }

      byGroupKey.forEach((idxs) => {
        for (let a = 0; a < idxs.length; a++) {
          for (let b = a + 1; b < idxs.length; b++) {
            const ia = idxs[a];
            const ib = idxs[b];
            if (canMergePair(nodes[ia], nodes[ib])) {
              union(ia, ib);
            }
          }
        }
      });

      const rootToCluster = new Map();
      let clusterSeq = 0;
      const clusterMeta = [];
      for (let i = 0; i < n; i++) {
        const r = find(i);
        let cid = rootToCluster.get(r);
        if (cid === undefined) {
          cid = clusterSeq++;
          rootToCluster.set(r, cid);
          clusterMeta.push({
            cid,
            rep: nodes[i],
            rawNames: new Set([nodes[i].stopName]),
            routeIds: new Set([nodes[i].routeId]),
            hasPendingCoord: !nodes[i].hasRealCoord
          });
        } else {
          const cm = clusterMeta[cid];
          cm.rawNames.add(nodes[i].stopName);
          cm.routeIds.add(nodes[i].routeId);
          if (!nodes[i].hasRealCoord) cm.hasPendingCoord = true;
          const curRep = cm.rep;
          const cand = nodes[i];
          const curIsIdx = String(curRep.stopId).startsWith('IDX_');
          const candIsIdx = String(cand.stopId).startsWith('IDX_');
          if ((!curRep.hasRealCoord && cand.hasRealCoord) || (curIsIdx && !candIsIdx)) {
            cm.rep = cand;
          }
        }
        nodes[i].clusterId = cid;
        nodeClusterByStopId.set(nodes[i].stopId, `${norm}#${cid}`);
      }

      if (clusterSeq > 1) multiLocationNames.add(norm);

      const twCounts = new Map();
      clusterMeta.forEach((cm) => {
        const area = cm.rep.township || '屏東縣';
        twCounts.set(area, (twCounts.get(area) || 0) + 1);
      });

      clusterMeta.forEach((cm) => {
        const rep = cm.rep;
        const area = rep.township || '屏東縣';
        const hasDiffSemantic =
          clusterSeq > 1 &&
          (twCounts.get(area) || 0) > 1 &&
          cm.rep.hasSemanticDiff;
        const label = hasDiffSemantic ? `[${area}] ${rep.stopName}` : `[${area}] ${stripAuxSuffix(rep.stopName) || rep.stopName}`;
        stopOptions.push({
          id: rep.stopId,
          clusterKey: `${norm}#${cm.cid}`,
          groupKey: getStopGroupKey(area, rep.stopName),
          name: stripAuxSuffix(rep.stopName) || rep.stopName,
          rawName: rep.stopName,
          normName: norm,
          area,
          lat: rep.lat,
          lon: rep.lon,
          hasRealCoord: rep.hasRealCoord,
          coordStatus: rep.hasRealCoord ? 'real' : rep.coordSource,
          routeCount: cm.routeIds.size,
          label,
          searchKey: `${Array.from(cm.rawNames).join(' ')} ${area}`.toLowerCase()
        });
      });
    });

    stopOptions.sort((a, b) => {
      const areaCmp = String(a.area).localeCompare(String(b.area), 'zh-TW');
      if (areaCmp !== 0) return areaCmp;
      return String(a.name).localeCompare(String(b.name), 'zh-TW');
    });

    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return {
      routeDirs,
      stopToRouteDirs,
      coordMap,
      multiLocationNames,
      stopOptions,
      nodeClusterByStopId,
      buildMs: t1 - t0
    };
  }

  function getStopOptions() {
    return getPlannerIndex().index.stopOptions;
  }

  function isMultiLocationStop(stopName) {
    const norm = normalizeStopName(stopName);
    if (!norm) return false;
    return getPlannerIndex().index.multiLocationNames.has(norm);
  }

  function getPlannerIndex() {
    const sig = getIndexSignature();
    if (plannerIndexCache && plannerIndexSig === sig) {
      return { index: plannerIndexCache, buildMs: 0 };
    }
    plannerIndexCache = buildPlannerIndex();
    plannerIndexSig = sig;
    tripResultCache.clear();
    return { index: plannerIndexCache, buildMs: plannerIndexCache.buildMs };
  }

  /**
   * O(1) 前綴和站距查詢：直接以 cumDist[toIdx] - cumDist[fromIdx] 取得，不再重複跑 Haversine
   */
  function getSegmentDistanceFast(rd, fromIdx, toIdx, fromStop = null, toStop = null) {
    const hops = Math.max(1, Math.abs((toIdx || 0) - (fromIdx || 0)));
    if (rd && Number.isInteger(fromIdx) && Number.isInteger(toIdx) && toIdx > fromIdx) {
      const end = Math.min(toIdx, rd.cumDist.length - 1);
      const start = Math.max(0, fromIdx);
      const segPts = rd.cumPts[end] - (start > 0 ? rd.cumPts[start - 1] : 0);
      const deltaKm = rd.cumDist[end] - rd.cumDist[start];
      if (segPts >= 2 && deltaKm > 0.05) {
        return { roadKm: Math.max(1, deltaKm), matchedPoints: segPts, isFallback: false };
      }
    }

    // 僅在該區段座標點不足時才退回單次起訖直線估算
    const haversine = window.BusSimulator?.haversineMeters;
    if (haversine) {
      const cf = resolveStopCoord(fromStop);
      const ct = resolveStopCoord(toStop);
      if (cf && ct) {
        const straightKm = haversine(cf.lat, cf.lng, ct.lat, ct.lng) / 1000;
        if (straightKm > 0.05) {
          return { roadKm: Math.max(1, straightKm * 1.2), matchedPoints: 2, isFallback: true };
        }
      }
    }
    return { roadKm: Math.max(1, hops * 0.6), matchedPoints: 0, isFallback: true };
  }

  /**
   * 兼容外部呼叫的單段距離函式（優先使用前綴和快取 O(1) 查詢）
   */
  function calculateSegmentDistance(route, dir, fromIdx, toIdx, fromStop = null, toStop = null) {
    const { index } = getPlannerIndex();
    const rd = index.routeDirs.find((x) => x.route.id === route?.id && x.dir === dir) || null;
    return getSegmentDistanceFast(rd, fromIdx, toIdx, fromStop, toStop);
  }

  // 計算特定路線上兩站之間的票價：優先官方真實票價；查無時改以 O(1) 前綴和里程估算
  function calculateFare(route, fromIdx, toIdx, fromStop = null, toStop = null, dir = 'outbound', precomputedRoadKm = null) {
    const fStop = fromStop || null;
    const tStop = toStop || null;
    const cacheKey = fStop && tStop ? getFareCacheKey(route.number, fStop.name, tStop.name) : null;
    const hasResolved = cacheKey ? officialFareCache.has(cacheKey) : false;
    const cached = cacheKey ? officialFareCache.get(cacheKey) : null;
    const isPending = cacheKey ? fareInFlight.has(cacheKey) : false;

    if (cached && cached.full > 0) {
      return {
        full: cached.full,
        half: cached.half,
        isEstimate: false,
        source: cached.source,
        note: cached.note
      };
    }

    if (route.fareType === 'segment') {
      const full = route.baseFare || 12;
      return {
        full,
        half: Math.round(full / 2),
        isEstimate: false,
        note: '屏東市區公車一段票（支援 TPass 月票）'
      };
    }

    const statusSuffix = isPending && !hasResolved ? '，讀取官方票價中' : '，未取得官方起訖票價';
    const base = 23;
    const roadKm =
      typeof precomputedRoadKm === 'number'
        ? precomputedRoadKm
        : calculateSegmentDistance(route, dir, fromIdx, toIdx, fStop, tStop).roadKm;
    const extraKm = Math.max(0, roadKm - 8);
    const full = Math.max(base, Math.round(base + extraKm * 3.1));

    return {
      full,
      half: Math.round(full / 2),
      isEstimate: true,
      pending: isPending && !hasResolved,
      roadKm,
      note: `依里程估計（約 ${roadKm.toFixed(1)} km${statusSuffix}）`
    };
  }

  // 統一車程估算公式：實際里程 ÷ 合理平均車速 ＋ 每站停靠緩衝（不再受個別硬編碼 minPerStop 影響）
  function estimateRideMinutes(route, dir, fromIdx, toIdx, fromStop = null, toStop = null, precomputedRoadKm = null) {
    const hops = Math.max(1, Math.abs((toIdx || 0) - (fromIdx || 0)));
    const roadKm =
      typeof precomputedRoadKm === 'number'
        ? precomputedRoadKm
        : calculateSegmentDistance(route, dir, fromIdx, toIdx, fromStop, toStop).roadKm;

    const num = String(route?.number || '').trim();
    const rName = String(route?.name || '');
    const isExpress =
      ['9189', '9188', '9127', '9127A', '9127D', '508', '518'].includes(num) ||
      /(快線|台灣好行)/.test(rName);
    const isCity = route?.fareType === 'segment' || route?.tdxType === 'City';

    const avgSpeedKmh = isExpress ? 36 : isCity ? 21 : 32;
    const stopBufferMin = isExpress ? 0.25 : isCity ? 0.35 : 0.25;

    return Math.max(2, Math.round((roadKm / avgSpeedKmh) * 60 + hops * stopBufferMin));
  }

  // 正規化站名：去除前後空白、括號備註與「預約站」等細微差異，以便跨 routes-index.json 與示範資料配對
  function normalizeStopName(name) {
    const raw = String(name || '').trim();
    if (!raw) return '';
    const cleaned = raw
      .replace(/[（(][^）)]*[）)]/g, '')
      .replace(/預約站/g, '')
      .replace(/\s+/g, '')
      .trim();
    return cleaned || raw;
  }

  function invalidateTripCache() {
    tripResultCache.clear();
  }

  // 規劃起訖點：反向索引 O(1) 直達搜尋 ＋ Prefix Sum O(1) 距離 ＋ 轉乘剪枝 ＋ 結果快取
  function planTrip(originStopId, destStopId, options = {}) {
    const nowFn = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const tStart = nowFn();
    const includeTransfersMode = options.includeTransfers ?? 'auto'; // 'auto' | true | false
    const bypassCache = Boolean(options.bypassCache);

    if (!originStopId || !destStopId || originStopId === destStopId) {
      return { direct: [], transfers: [], hasDeferredTransfers: false, timings: { calcMs: 0, indexBuildMs: 0, directMs: 0, transferMs: 0, cacheHit: true } };
    }

    const originStop = stops[originStopId];
    const destStop = stops[destStopId];
    const originNorm = normalizeStopName(originStop?.name || originStopId);
    const destNorm = normalizeStopName(destStop?.name || destStopId);
    if (!originNorm || !destNorm || originNorm === destNorm) {
      return { direct: [], transfers: [], hasDeferredTransfers: false, timings: { calcMs: 0, indexBuildMs: 0, directMs: 0, transferMs: 0, cacheHit: true } };
    }

    const { index, buildMs: indexBuildMs } = getPlannerIndex();
    const originClusterKey = index.nodeClusterByStopId.get(originStopId) || originNorm;
    const destClusterKey = index.nodeClusterByStopId.get(destStopId) || destNorm;
    const cacheKey = `${originClusterKey}|${destClusterKey}|${includeTransfersMode}`;
    if (!bypassCache && tripResultCache.has(cacheKey)) {
      const cached = tripResultCache.get(cacheKey);
      return {
        ...cached,
        timings: { calcMs: nowFn() - tStart, indexBuildMs: 0, directMs: 0, transferMs: 0, cacheHit: true }
      };
    }

    const tDirectStart = nowFn();
    const direct = [];
    const seenDirectKeys = new Set();
    // 僅篩選與使用者選定站位同一實體聚落（或同站名無衝突時全取）之起點路線
    const originEntries = (index.stopToRouteDirs.get(originNorm) || []).filter((entry) => {
      if (!index.multiLocationNames.has(originNorm)) return true;
      const eNode = entry.rd.stopNodes[entry.idx];
      return `${originNorm}#${eNode.clusterId}` === originClusterKey;
    });

    // 1. 以反向索引搜尋直達路線（僅走訪有經過起點的路線，終點也檢查同名異站聚落）
    for (let e = 0; e < originEntries.length; e++) {
      const { rd, idx: iFrom } = originEntries[e];
      const iTo = rd.lastIdxByNorm.get(destNorm);
      if (iTo === undefined || iTo <= iFrom) continue;
      if (index.multiLocationNames.has(destNorm)) {
        const dNode = rd.stopNodes[iTo];
        if (`${destNorm}#${dNode.clusterId}` !== destClusterKey) continue;
      }

      const directKey = `${rd.route.id}_${rd.dir}`;
      if (seenDirectKeys.has(directKey)) continue;
      seenDirectKeys.add(directKey);

      const fromStopObj = stops[rd.stopList[iFrom]] || originStop || { id: originStopId, name: originNorm };
      const toStopObj = stops[rd.stopList[iTo]] || destStop || { id: destStopId, name: destNorm };
      const segDist = getSegmentDistanceFast(rd, iFrom, iTo, fromStopObj, toStopObj);
      const rideMins = estimateRideMinutes(rd.route, rd.dir, iFrom, iTo, fromStopObj, toStopObj, segDist.roadKm);
      const fare = calculateFare(rd.route, iFrom, iTo, fromStopObj, toStopObj, rd.dir, segDist.roadKm);

      direct.push({
        id: `D_${rd.route.id}_${rd.dir}_${iFrom}_${iTo}`,
        type: 'direct',
        route: rd.route,
        dir: rd.dir,
        fromStop: fromStopObj,
        toStop: toStopObj,
        fromIdx: iFrom,
        toIdx: iTo,
        stopCount: iTo - iFrom,
        rideMins,
        totalMins: rideMins,
        fare
      });
    }

    direct.sort((a, b) => {
      if (a.rideMins !== b.rideMins) return a.rideMins - b.rideMins;
      if (a.stopCount !== b.stopCount) return a.stopCount - b.stopCount;
      return String(a.route.number).localeCompare(String(b.route.number), 'zh-Hant', { numeric: true });
    });
    const directMs = nowFn() - tDirectStart;

    // 若已有直達且呼叫端為 'auto' 模式，延後計算一次轉乘，讓直達結果立刻呈現
    const shouldComputeTransfers =
      includeTransfersMode === true || (includeTransfersMode === 'auto' && direct.length === 0);

    if (!shouldComputeTransfers) {
      const result = {
        direct,
        transfers: [],
        hasDeferredTransfers: direct.length > 0 && includeTransfersMode !== false
      };
      if (tripResultCache.size >= MAX_TRIP_CACHE) {
        const oldestKey = tripResultCache.keys().next().value;
        tripResultCache.delete(oldestKey);
      }
      tripResultCache.set(cacheKey, result);
      return {
        ...result,
        timings: { calcMs: nowFn() - tStart, indexBuildMs, directMs, transferMs: 0, cacheHit: false }
      };
    }

    // 2. 反向索引＋嚴格座標距離驗證（<= 300m）＋距離剪枝＋Prefix Sum 搜尋一次轉乘方案
    const tTransferStart = nowFn();
    const transfers = [];
    const directRouteIds = new Set(direct.map((d) => d.route.id));
    const reachableFromOrigin = new Map(); // transferNorm -> Array<leg1WithCoord>
    const haversine = window.BusSimulator?.haversineMeters;
    const oCoord = resolveStopCoord(originStop);
    const dCoord = resolveStopCoord(destStop);
    const straightOD =
      haversine && oCoord && dCoord
        ? haversine(oCoord.lat, oCoord.lng, dCoord.lat, dCoord.lng) / 1000
        : null;
    const maxDetourKm = straightOD !== null ? Math.max(straightOD * 2.1, straightOD + 8) : null;

    // 依 StopName bucket 收集第一段可達且「具可驗證座標」的中繼站候選（保留各聚落，不混併同名異站）
    for (let e = 0; e < originEntries.length; e++) {
      const { rd, idx: iFrom } = originEntries[e];
      const stopNodes = rd.stopNodes;
      for (let t1 = iFrom + 1; t1 < stopNodes.length; t1++) {
        const nodeA = stopNodes[t1];
        const tNorm = nodeA.normName;
        if (!tNorm || tNorm === originNorm || tNorm === destNorm) continue;
        // 嚴格守門：沒有合法座標 (lat, lon) 一律不得進入轉乘配對（防止同名異站盲配）
        if (!nodeA.hasRealCoord) continue;

        let bucket = reachableFromOrigin.get(tNorm);
        if (!bucket) {
          bucket = [];
          reachableFromOrigin.set(tNorm, bucket);
        }
        // 同一「站名＋聚落」最多保留 6 條第一段路線，兼顧效能與替代路線覆蓋率
        const sameClusterCount = bucket.filter((x) => x.nodeA.clusterId === nodeA.clusterId).length;
        if (sameClusterCount < 6 && !bucket.some((x) => x.rd.route.id === rd.route.id && x.nodeA.clusterId === nodeA.clusterId)) {
          bucket.push({ rd, iFrom, t1, tNorm, leg1Stops: t1 - iFrom, nodeA });
        }
      }
    }

    const destEntries = (index.stopToRouteDirs.get(destNorm) || []).filter((entry) => {
      if (!index.multiLocationNames.has(destNorm)) return true;
      const dNode = entry.rd.stopNodes[entry.idx];
      return `${destNorm}#${dNode.clusterId}` === destClusterKey;
    });
    const seenTransferKeys = new Set();

    for (let e2 = 0; e2 < destEntries.length; e2++) {
      const { rd: rd2 } = destEntries[e2];
      const iTo = rd2.lastIdxByNorm.get(destNorm);
      if (iTo === undefined || iTo <= 0) continue;
      const r2 = rd2.route;
      const d2 = rd2.dir;
      const stopNodes2 = rd2.stopNodes;

      for (let t2 = 0; t2 < iTo; t2++) {
        const nodeB = stopNodes2[t2];
        const tNorm = nodeB.normName;
        // 嚴格守門：第二段上車站同樣必須具備合法數值座標
        if (!nodeB.hasRealCoord) continue;

        const leg1List = reachableFromOrigin.get(tNorm);
        if (!leg1List) continue;

        // 幾何剪枝：忽略明顯繞遠路（> 直線距離 2.1 倍且多出 > 8km）的轉乘站
        if (maxDetourKm !== null && haversine) {
          const detourKm =
            haversine(oCoord.lat, oCoord.lng, nodeB.lat, nodeB.lon) / 1000 +
            haversine(nodeB.lat, nodeB.lon, dCoord.lat, dCoord.lng) / 1000;
          if (detourKm > maxDetourKm) continue;
        }

        const transferStop = stops[nodeB.stopId] || { id: nodeB.stopId, name: nodeB.stopName, area: nodeB.township };
        const toStop2 = stops[rd2.stopList[iTo]] || destStop || { id: destStopId, name: destNorm };
        const seg2Dist = getSegmentDistanceFast(rd2, t2, iTo, transferStop, toStop2);
        const ride2 = estimateRideMinutes(r2, d2, t2, iTo, transferStop, toStop2, seg2Dist.roadKm);
        const fare2 = calculateFare(r2, t2, iTo, transferStop, toStop2, d2, seg2Dist.roadKm);
        const isMultiLoc = index.multiLocationNames.has(tNorm);

        for (let k = 0; k < leg1List.length; k++) {
          const l1 = leg1List[k];
          if (l1.rd.route.id === r2.id) continue;
          if (directRouteIds.has(l1.rd.route.id) && directRouteIds.has(r2.id)) continue;

          // ★ 強制 Haversine 直線距離驗證：必須 <= 300 公尺，超過一律淘汰！
          const nodeA = l1.nodeA;
          if (!haversine) continue;
          const transferDistM = haversine(nodeA.lat, nodeA.lon, nodeB.lat, nodeB.lon);
          if (!Number.isFinite(transferDistM) || transferDistM > MAX_TRANSFER_METERS) continue;

          const key = `${l1.rd.route.id}_${tNorm}_${nodeB.clusterId}_${r2.id}`;
          if (seenTransferKeys.has(key)) continue;
          seenTransferKeys.add(key);

          const fromStop1 = stops[l1.rd.stopList[l1.iFrom]] || originStop || { id: originStopId, name: originNorm };
          const seg1Dist = getSegmentDistanceFast(l1.rd, l1.iFrom, l1.t1, fromStop1, transferStop);
          const ride1 = estimateRideMinutes(l1.rd.route, l1.rd.dir, l1.iFrom, l1.t1, fromStop1, transferStop, seg1Dist.roadKm);
          const fare1 = calculateFare(l1.rd.route, l1.iFrom, l1.t1, fromStop1, transferStop, l1.rd.dir, seg1Dist.roadKm);
          const roundedDistM = Math.round(transferDistM);
          const needsWalkNotice = roundedDistM >= WALK_NOTICE_MIN_METERS;
          const transferWalkMins = needsWalkNotice ? Math.max(1, Math.round(roundedDistM / 75)) : 0;
          const transferWait = 6 + transferWalkMins;

          transfers.push({
            id: `T_${l1.rd.route.id}_${l1.rd.dir}_${l1.iFrom}_${tNorm}_${nodeB.clusterId}_${r2.id}_${d2}_${t2}`,
            type: 'transfer',
            leg1: {
              route: l1.rd.route,
              dir: l1.rd.dir,
              fromStop: fromStop1,
              toStop: transferStop,
              fromIdx: l1.iFrom,
              toIdx: l1.t1,
              stopCount: l1.leg1Stops,
              rideMins: ride1,
              fare: fare1
            },
            leg2: {
              route: r2,
              dir: d2,
              fromStop: transferStop,
              toStop: toStop2,
              fromIdx: t2,
              toIdx: iTo,
              stopCount: iTo - t2,
              rideMins: ride2,
              fare: fare2
            },
            transferStop,
            transferTownship: nodeB.township || nodeA.township || '',
            isMultiLocationStop: isMultiLoc,
            transferWalkMeters: needsWalkNotice ? roundedDistM : 0,
            transferWalkMins,
            transferWait,
            totalStops: l1.leg1Stops + (iTo - t2),
            totalMins: ride1 + transferWait + ride2,
            totalFareFull: fare1.full + fare2.full,
            totalFareHalf: fare1.half + fare2.half
          });
        }
      }
    }

    transfers.sort((a, b) => {
      if (a.totalMins !== b.totalMins) return a.totalMins - b.totalMins;
      if (a.totalStops !== b.totalStops) return a.totalStops - b.totalStops;
      if (a.transferWalkMeters !== b.transferWalkMeters) return a.transferWalkMeters - b.transferWalkMeters;
      const aHub = UNIQUE_HUB_RE.test(normalizeStopName(a.transferStop?.name || '')) ? 0 : 1;
      const bHub = UNIQUE_HUB_RE.test(normalizeStopName(b.transferStop?.name || '')) ? 0 : 1;
      if (aHub !== bHub) return aHub - bHub;
      if (a.leg1.stopCount !== b.leg1.stopCount) return a.leg1.stopCount - b.leg1.stopCount;
      const r1Cmp = String(a.leg1.route.number).localeCompare(String(b.leg1.route.number), 'zh-Hant', { numeric: true });
      if (r1Cmp !== 0) return r1Cmp;
      return String(a.leg2.route.number).localeCompare(String(b.leg2.route.number), 'zh-Hant', { numeric: true });
    });

    // 同組「(第 1 段路線, 第 2 段路線)」於多個重疊站皆可轉乘時，僅保留 1 筆最佳轉乘站卡片，
    // 並將其餘可換站收進 altTransferStops，避免同一路線對洗版排擠其他替代路線。
    const dedupedTransfers = [];
    const bestByRoutePair = new Map();
    for (let i = 0; i < transfers.length; i++) {
      const tr = transfers[i];
      const pairKey = `${tr.leg1.route.id}::${tr.leg2.route.id}`;
      const existing = bestByRoutePair.get(pairKey);
      if (!existing) {
        tr.altTransferStops = [];
        bestByRoutePair.set(pairKey, tr);
        dedupedTransfers.push(tr);
      } else {
        const altName = String(tr.transferStop?.name || '').trim();
        const mainName = String(existing.transferStop?.name || '').trim();
        if (altName && altName !== mainName && !existing.altTransferStops.includes(altName) && existing.altTransferStops.length < 3) {
          existing.altTransferStops.push(altName);
        }
      }
    }

    const transferMs = nowFn() - tTransferStart;
    const result = {
      direct,
      transfers: dedupedTransfers.slice(0, 24),
      hasDeferredTransfers: false
    };

    if (tripResultCache.size >= MAX_TRIP_CACHE) {
      const oldestKey = tripResultCache.keys().next().value;
      tripResultCache.delete(oldestKey);
    }
    tripResultCache.set(cacheKey, result);

    return {
      ...result,
      timings: { calcMs: nowFn() - tStart, indexBuildMs, directMs, transferMs, cacheHit: false }
    };
  }

  return {
    planTrip,
    invalidateTripCache,
    getStopOptions,
    isMultiLocationStop,
    getStopGroupKey,
    stripAuxSuffix,
    calculateFare,
    calculateSegmentDistance,
    estimateRideMinutes,
    normalizeStopName,
    inferTownship,
    fetchOfficialFare
  };
})();
