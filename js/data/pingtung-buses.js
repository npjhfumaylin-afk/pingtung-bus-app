/**
 * 屏東公車完整路網與全站點資料庫
 * 完整收錄各路線所有沿途站牌（共計 200+ 站點）：
 * - 509（屏東轉運站 ⇄ 屏科大生機系：去程 28 站 / 返程 28 站）
 * - 505（和平國小 ⇄ 永大路：17 站）
 * - 506（廣勝路口 ⇄ 屏東縣民公園：13 站）
 * - 516（陸興高中 ⇄ 加工區5(京茂機電)：20 站）
 * - 8201（屏東轉運站 ⇄ 萬丹：21 站）
 * - 8227（屏東轉運站 ⇄ 三地門鄉公所：36 站）
 * - 8239（屏東轉運站 ⇄ 恆春轉運站：103 站）
 * - 9189 台灣好行墾丁快線（高鐵左營站 ⇄ 墾丁小灣：去程 8 站 / 返程 9 站）
 */

window.PINGTUNG_DATA = (() => {
  const stops = {};

  // 重要地理座標錨點（各站牌依實際公路廊道經緯度編排）
  const anchors = {
    ZUOYING_HSR: { name: '高鐵左營站', lat: 22.6875, lng: 120.3075, area: '高雄市' },
    DAPENG_BAY: { name: '大鵬灣', lat: 22.4562, lng: 120.4715, area: '東港鎮' },

    PT_STATION: { name: '屏東轉運站', lat: 22.6693, lng: 120.4862, area: '屏東市' },
    PT_PARK: { name: '屏東公園(圖書館)', lat: 22.6745, lng: 120.4912, area: '屏東市' },
    PT_STADIUM: { name: '屏東體育館', lat: 22.6736, lng: 120.4939, area: '屏東市' },
    PT_YANWU: { name: '屏東演武場', lat: 22.6723, lng: 120.4892, area: '屏東市' },
    PT_HOSPITAL: { name: '林業服務小棧(屏東醫院)', lat: 22.6712, lng: 120.4926, area: '屏東市' },
    CH_HOSPITAL: { name: '基督教醫院', lat: 22.6836, lng: 120.5018, area: '屏東市' },
    GUOREN_HOSP: { name: '國仁醫院', lat: 22.6630, lng: 120.5175, area: '屏東市' },
    PT_LIBRARY: { name: '屏東總圖', lat: 22.6815, lng: 120.4975, area: '屏東市' },
    VICTORY_STAR: { name: '勝利星村', lat: 22.6768, lng: 120.4847, area: '屏東市' },
    GUANGSHENG: { name: '廣勝路口', lat: 22.6880, lng: 120.4830, area: '屏東市' },
    COUNTY_PARK: { name: '屏東縣民公園', lat: 22.6584, lng: 120.4910, area: '屏東市' },
    HEPING_ELEM: { name: '和平國小', lat: 22.6645, lng: 120.4748, area: '屏東市' },
    YONGDA_ROAD: { name: '永大路', lat: 22.6530, lng: 120.4765, area: '屏東市' },
    LUSHING_HIGH: { name: '陸興高中', lat: 22.6788, lng: 120.4968, area: '屏東市' },
    JIAGONG_5: { name: '加工區5(京茂機電)', lat: 22.6460, lng: 120.4535, area: '屏東市' },
    FENGJIA_RD: { name: '逢甲路', lat: 22.6708, lng: 120.4888, area: '屏東市' },
    SOUTH_MARKET: { name: '南區市場', lat: 22.6656, lng: 120.4872, area: '屏東市' },
    NPTU_MINSHENG: { name: '屏東大學民生校區', lat: 22.6666, lng: 120.5062, area: '屏東市' },
    NPTU_PINGSHANG: { name: '屏東大學屏商校區', lat: 22.6612, lng: 120.5145, area: '屏東市' },

    UP_LINLUO: { name: '上麟洛', lat: 22.6562, lng: 120.5228, area: '麟洛鄉' },
    LINLUO_TOWN: { name: '麟洛鄉公所', lat: 22.6525, lng: 120.5262, area: '麟洛鄉' },
    LINLUO_PARK: { name: '麟洛運動公園', lat: 22.6508, lng: 120.5280, area: '麟洛鄉' },

    NPUST_GATE: { name: '屏科大大門', lat: 22.6462, lng: 120.6062, area: '內埔鄉' },
    NPUST_ADMIN: { name: '行政大樓', lat: 22.6435, lng: 120.6120, area: '內埔鄉' },
    NPUST_BIO: { name: '生機系', lat: 22.6402, lng: 120.6175, area: '內埔鄉' },

    GUANGAN: { name: '廣安', lat: 22.6115, lng: 120.4835, area: '萬丹鄉' },
    WANDAN: { name: '萬丹', lat: 22.5872, lng: 120.4875, area: '萬丹鄉' },

    CHANGZHI: { name: '長治', lat: 22.6775, lng: 120.5270, area: '長治鄉' },
    ZHENXING: { name: '振興', lat: 22.6952, lng: 120.6010, area: '鹽埔/長治' },
    SHUIMEN: { name: '水門轉運站', lat: 22.7072, lng: 120.6465, area: '內埔鄉' },
    SANDIMEN_TOWN: { name: '三地門鄉公所', lat: 22.7145, lng: 120.6542, area: '三地門鄉' },

    NEIPU_ROUND: { name: '內埔圓環', lat: 22.6135, lng: 120.5665, area: '內埔鄉' },
    MEIHO_UNIV: { name: '美和科技大學', lat: 22.6052, lng: 120.5562, area: '內埔鄉' },
    ZHUTIAN: { name: '竹田', lat: 22.5858, lng: 120.5292, area: '竹田鄉' },
    CHAOZHOU: { name: '潮州轉運站', lat: 22.5504, lng: 120.5363, area: '潮州鎮' },
    XINPI: { name: '新埤', lat: 22.4685, lng: 120.5490, area: '新埤鄉' },
    SHUIDILIAO: { name: '水底寮', lat: 22.3922, lng: 120.5912, area: '枋寮鄉' },
    FANGLIAO: { name: '枋寮站', lat: 22.3680, lng: 120.5950, area: '枋寮鄉' },
    JIALU_STATION: { name: '加祿火車站', lat: 22.3312, lng: 120.6245, area: '枋山鄉' },
    FANGSHAN: { name: '枋山', lat: 22.2562, lng: 120.6552, area: '枋山鄉' },
    FENGGANG: { name: '楓港', lat: 22.1895, lng: 120.6922, area: '枋山鄉' },
    HAIGOU: { name: '海口', lat: 22.0935, lng: 120.7165, area: '車城鄉' },
    CHECHENG_FARM: { name: '車城農會', lat: 22.0725, lng: 120.7130, area: '車城鄉' },
    SEA_MUSEUM: { name: '海生館轉乘站', lat: 22.0492, lng: 120.7125, area: '車城鄉' },
    HENGCHUN: { name: '恆春轉運站', lat: 22.0042, lng: 120.7440, area: '恆春鎮' },
    NANWAN: { name: '南灣', lat: 21.9588, lng: 120.7645, area: '恆春鎮' },
    KENTING_ARCH: { name: '墾丁牌樓(墾丁大街)', lat: 21.9462, lng: 120.7968, area: '恆春鎮' },
    XIAOWAN: { name: '小灣(墾丁)', lat: 21.9412, lng: 120.8035, area: '恆春鎮' }
  };

  // 先註冊所有共用錨點站牌
  Object.entries(anchors).forEach(([id, info]) => {
    stops[id] = { id, ...info };
  });

  /**
   * 工具函式：依序建立一段或多段站牌（包含共用錨點 ID 或新站名），
   * 並依據前後已登記錨點自動線性內插出合理的經緯度座標！
   */
  function registerCorridor(routePrefix, segmentDefs) {
    // segmentDefs: [{ id?, name, area }]
    const resolved = segmentDefs.map((item, idx) => {
      if (item.id && stops[item.id]) {
        return { id: item.id, isAnchor: true };
      }
      // 檢查是否已經有同名站牌可共用（僅限屏東市內重要共站或相同區域）
      const existing = Object.values(stops).find(
        (s) => s.name === item.name && (!item.area || s.area === item.area)
      );
      if (existing) {
        return { id: existing.id, isAnchor: true };
      }
      const newId = item.id || `${routePrefix}_S${idx + 1}`;
      stops[newId] = {
        id: newId,
        name: item.name,
        area: item.area || '屏東縣',
        lat: 22.6693,
        lng: 120.4862
      };
      return { id: newId, isAnchor: false };
    });

    // 為非錨點站牌進行兩錨點之間的座標插值
    let i = 0;
    while (i < resolved.length) {
      if (resolved[i].isAnchor) {
        i++;
        continue;
      }
      const startAnchorIdx = Math.max(0, i - 1);
      let endAnchorIdx = i;
      while (endAnchorIdx < resolved.length && !resolved[endAnchorIdx].isAnchor) {
        endAnchorIdx++;
      }
      if (endAnchorIdx >= resolved.length) endAnchorIdx = resolved.length - 1;

      const sA = stops[resolved[startAnchorIdx].id];
      const sB = stops[resolved[endAnchorIdx].id];
      const span = Math.max(1, endAnchorIdx - startAnchorIdx);

      for (let k = startAnchorIdx + 1; k < endAnchorIdx; k++) {
        if (!resolved[k].isAnchor) {
          const t = (k - startAnchorIdx) / span;
          stops[resolved[k].id].lat = Number((sA.lat + (sB.lat - sA.lat) * t).toFixed(5));
          stops[resolved[k].id].lng = Number((sA.lng + (sB.lng - sA.lng) * t).toFixed(5));
        }
      }
      i = endAnchorIdx + 1;
    }

    return resolved.map((r) => r.id);
  }

  // 1. 509 路（去程 28 站 / 返程 28 站，完整站序）
  const stops509Out = registerCorridor('R509', [
    { id: 'PT_STATION' },
    { name: '林森信義路口', area: '屏東市' },
    { name: '警察大樓', area: '屏東市' },
    { id: 'PT_PARK' },
    { id: 'PT_STADIUM' },
    { name: '仁愛公勤路口', area: '屏東市' },
    { name: '萬福宮', area: '屏東市' },
    { id: 'CH_HOSPITAL' },
    { name: '瑞光興豐路口', area: '屏東市' },
    { name: '瑞光豐連路口', area: '屏東市' },
    { name: '中正國中', area: '屏東市' },
    { name: '香楊', area: '屏東市' },
    { id: 'GUOREN_HOSP' },
    { id: 'UP_LINLUO' },
    { id: 'LINLUO_TOWN' },
    { id: 'LINLUO_PARK' },
    { name: '四十份', area: '內埔鄉' },
    { name: '大和社區', area: '內埔鄉' },
    { name: '科大大同路口', area: '內埔鄉' },
    { name: '西銀路口', area: '內埔鄉' },
    { name: '林家學舍', area: '內埔鄉' },
    { id: 'NPUST_GATE' },
    { name: '獸醫系館', area: '內埔鄉' },
    { id: 'NPUST_ADMIN' },
    { name: '孟祥體育館', area: '內埔鄉' },
    { name: '綜合大樓', area: '內埔鄉' },
    { name: '熱農大樓', area: '內埔鄉' },
    { id: 'NPUST_BIO' }
  ]);
  // 509 返程（往屏東轉運站共 29 站，依屏東官方動態網實際站序：多「國光客運麟洛站」與「屏東演武場」）
  const stops509In = registerCorridor('R509_IN', [
    { id: 'NPUST_BIO' },
    { name: '熱農大樓', area: '內埔鄉' },
    { name: '綜合大樓', area: '內埔鄉' },
    { name: '孟祥體育館', area: '內埔鄉' },
    { id: 'NPUST_ADMIN' },
    { name: '獸醫系館', area: '內埔鄉' },
    { id: 'NPUST_GATE' },
    { name: '林家學舍', area: '內埔鄉' },
    { name: '西銀路口', area: '內埔鄉' },
    { name: '科大大同路口', area: '內埔鄉' },
    { name: '大和社區', area: '內埔鄉' },
    { name: '四十份', area: '內埔鄉' },
    { id: 'LINLUO_PARK' },
    { name: '國光客運麟洛站', area: '麟洛鄉' },
    { id: 'LINLUO_TOWN' },
    { id: 'UP_LINLUO' },
    { id: 'GUOREN_HOSP' },
    { name: '香楊', area: '屏東市' },
    { name: '中正國中', area: '屏東市' },
    { name: '瑞光豐連路口', area: '屏東市' },
    { name: '瑞光興豐路口', area: '屏東市' },
    { id: 'CH_HOSPITAL' },
    { name: '萬福宮', area: '屏東市' },
    { name: '仁愛公勤路口', area: '屏東市' },
    { id: 'PT_STADIUM' },
    { id: 'PT_PARK' },
    { id: 'PT_YANWU' },
    { name: '林森信義路口', area: '屏東市' },
    { id: 'PT_STATION' }
  ]);

  // 2. 505 路（和平國小 ⇄ 永大路，依屏東官方動態網實際站序）
  const stops505Out = registerCorridor('R505', [
    { id: 'HEPING_ELEM' },
    { name: '華正路', area: '屏東市' },
    { name: '萬福宮', area: '屏東市' },
    { name: '廣東橋', area: '屏東市' },
    { name: '千禧公園', area: '屏東市' },
    { id: 'LUSHING_HIGH' },
    { name: '民享路口', area: '屏東市' },
    { id: 'PT_HOSPITAL' },
    { id: 'PT_PARK' },
    { id: 'PT_YANWU' },
    { id: 'PT_STATION' },
    { name: '博愛路口', area: '屏東市' },
    { name: '光復和平路口', area: '屏東市' },
    { name: '建國和平路口', area: '屏東市' },
    { name: '崇大社區', area: '屏東市' },
    { name: '復興圖書館', area: '屏東市' },
    { id: 'YONGDA_ROAD' }
  ]);
  const stops505In = registerCorridor('R505_IN', [
    { id: 'YONGDA_ROAD' },
    { name: '復興圖書館', area: '屏東市' },
    { name: '崇大社區', area: '屏東市' },
    { name: '建國和平路口', area: '屏東市' },
    { name: '光復和平路口', area: '屏東市' },
    { name: '博愛路口', area: '屏東市' },
    { id: 'PT_STATION' },
    { id: 'FENGJIA_RD' },
    { id: 'PT_PARK' },
    { id: 'PT_HOSPITAL' },
    { name: '民享路口', area: '屏東市' },
    { id: 'LUSHING_HIGH' },
    { name: '千禧公園', area: '屏東市' },
    { name: '廣東橋', area: '屏東市' },
    { id: 'CH_HOSPITAL' },
    { name: '瑞光夜市', area: '屏東市' },
    { id: 'HEPING_ELEM' }
  ]);

  // 3. 506 路（廣勝路口 ⇄ 屏東縣民公園，完整 13 站）
  const stops506Out = registerCorridor('R506', [
    { id: 'GUANGSHENG' },
    { name: '機場北路', area: '屏東市' },
    { name: '機場路口', area: '屏東市' },
    { name: '大同高中', area: '屏東市' },
    { name: '崇仁新村', area: '屏東市' },
    { name: '中山勝利路口', area: '屏東市' },
    { id: 'VICTORY_STAR' },
    { name: '移民署', area: '屏東市' },
    { name: '真耶穌教會', area: '屏東市' },
    { id: 'PT_STATION' },
    { id: 'SOUTH_MARKET' },
    { name: '屏東市公所', area: '屏東市' },
    { id: 'COUNTY_PARK' }
  ]);
  const stops506In = [...stops506Out].reverse();

  // 4. 516 路（陸興高中 ⇄ 加工區 5(京茂機電)，完整 20 站）
  const stops516Out = registerCorridor('R516', [
    { id: 'LUSHING_HIGH' },
    { name: '國民運動中心', area: '屏東市' },
    { id: 'PT_STADIUM' },
    { id: 'PT_PARK' },
    { id: 'PT_YANWU' },
    { id: 'PT_STATION' },
    { name: '大同國小', area: '屏東市' },
    { name: '屏東榮民總醫院', area: '屏東市' },
    { name: '青果社', area: '屏東市' },
    { name: '建國路', area: '屏東市' },
    { name: '西屏東', area: '屏東市' },
    { name: '大慶工業區1(元晶)', area: '屏東市' },
    { name: '大慶工業區2(Honda)', area: '屏東市' },
    { name: '加工區1(河見電機)', area: '屏東市' },
    { name: '加工區2(瑞展動能)', area: '屏東市' },
    { name: '加工區3(凡事康科技)', area: '屏東市' },
    { name: '屏加站', area: '屏東市' },
    { name: '南一站', area: '屏東市' },
    { name: '加工區4(雄雞企業)', area: '屏東市' },
    { id: 'JIAGONG_5' }
  ]);
  const stops516In = [...stops516Out].reverse();

  // 5. 8201 路（屏東轉運站 ⇄ 萬丹，完整 21 站）
  const stops8201Out = registerCorridor('R8201', [
    { id: 'PT_STATION' },
    { name: '屏東電信局', area: '屏東市' },
    { id: 'SOUTH_MARKET' },
    { name: '台糖前', area: '屏東市' },
    { name: '復興國小', area: '屏東市' },
    { name: '新寮', area: '屏東市' },
    { name: '劉厝', area: '屏東市' },
    { name: '復興新村', area: '屏東市' },
    { name: '復興新興路口', area: '屏東市' },
    { name: '上公館', area: '屏東市' },
    { name: '龍華路消防隊', area: '屏東市' },
    { name: '公館', area: '屏東市' },
    { name: '龍華', area: '屏東市' },
    { name: '上廣安', area: '萬丹鄉' },
    { name: '板橋頭', area: '萬丹鄉' },
    { id: 'GUANGAN' },
    { name: '下廣安', area: '萬丹鄉' },
    { name: '四維村', area: '萬丹鄉' },
    { name: '萬丹國中', area: '萬丹鄉' },
    { name: '上萬丹', area: '萬丹鄉' },
    { id: 'WANDAN' }
  ]);
  const stops8201In = [...stops8201Out].reverse();

  // 6. 8227 路（屏東轉運站 ⇄ 三地門鄉公所，完整 36 站）
  const stops8227Out = registerCorridor('R8227', [
    { id: 'PT_STATION' },
    { name: '慈鳳宮', area: '屏東市' },
    { id: 'PT_YANWU' },
    { id: 'PT_PARK' },
    { id: 'PT_HOSPITAL' },
    { name: '自由路', area: '屏東市' },
    { id: 'PT_LIBRARY' },
    { id: 'CH_HOSPITAL' },
    { name: '同安新村', area: '屏東市' },
    { name: '大連路', area: '屏東市' },
    { name: '長興', area: '長治鄉' },
    { name: '下長興', area: '長治鄉' },
    { name: '長興路', area: '長治鄉' },
    { name: '三座屋', area: '長治鄉' },
    { id: 'CHANGZHI' },
    { name: '單座屋', area: '長治鄉' },
    { name: '崙上', area: '長治鄉' },
    { name: '長治國中', area: '長治鄉' },
    { name: '德協', area: '長治鄉' },
    { name: '上德協', area: '長治鄉' },
    { name: '大區園', area: '長治鄉' },
    { name: '繁華國小', area: '長治鄉' },
    { name: '繁華村', area: '長治鄉' },
    { name: '繁昌村', area: '長治鄉' },
    { name: '下繁昌', area: '長治鄉' },
    { name: '錦隆村', area: '長治鄉' },
    { name: '久愛村口', area: '鹽埔鄉' },
    { name: '上振興', area: '鹽埔鄉' },
    { id: 'ZHENXING' },
    { name: '下振興', area: '鹽埔鄉' },
    { name: '三和村口', area: '三地門/內埔' },
    { id: 'SHUIMEN' },
    { name: '內農側門', area: '內埔鄉' },
    { name: '三地村', area: '三地門鄉' },
    { name: '三地門鄉圖書館', area: '三地門鄉' },
    { id: 'SANDIMEN_TOWN' }
  ]);
  const stops8227In = [...stops8227Out].reverse();

  // 7. 8239 路（屏東轉運站 ⇄ 恆春轉運站，完整 103 站）
  const stops8239Out = registerCorridor('R8239', [
    { id: 'PT_STATION' },
    { id: 'FENGJIA_RD' },
    { name: '中央市場', area: '屏東市' },
    { name: '東市場', area: '屏東市' },
    { name: '屏東工業區', area: '屏東市' },
    { id: 'NPTU_MINSHENG' },
    { name: '下屏東', area: '屏東市' },
    { id: 'NPTU_PINGSHANG' },
    { name: '民生橋', area: '屏東市' },
    { name: '麟洛果菜市場', area: '麟洛鄉' },
    { id: 'UP_LINLUO' },
    { id: 'LINLUO_TOWN' },
    { name: '麟洛國中', area: '麟洛鄉' },
    { name: '延平', area: '內埔鄉' },
    { name: '豐田', area: '內埔鄉' },
    { name: '西溝尾', area: '內埔鄉' },
    { name: '東寧村', area: '內埔鄉' },
    { name: '東寧市場', area: '內埔鄉' },
    { name: '內埔', area: '內埔鄉' },
    { id: 'NEIPU_ROUND' },
    { name: '和興', area: '內埔鄉' },
    { id: 'MEIHO_UNIV' },
    { name: '美和中學', area: '內埔鄉' },
    { name: '忠心崙', area: '內埔鄉' },
    { id: 'ZHUTIAN' },
    { name: '下竹田', area: '竹田鄉' },
    { name: '竹南', area: '竹田鄉' },
    { name: '延平北門路口', area: '潮州鎮' },
    { name: '潮昇路口', area: '潮州鎮' },
    { name: '潮州日式文化園區', area: '潮州鎮' },
    { name: '新生路', area: '潮州鎮' },
    { id: 'CHAOZHOU' },
    { name: '介壽路', area: '潮州鎮' },
    { name: '光復路', area: '潮州鎮' },
    { name: '仙林路', area: '潮州鎮' },
    { name: '武丁', area: '新埤鄉' },
    { name: '檨子里', area: '新埤鄉' },
    { name: '巷子內', area: '新埤鄉' },
    { name: '壽元', area: '新埤鄉' },
    { name: '沙崙', area: '新埤鄉' },
    { id: 'XINPI' },
    { name: '新埤大橋', area: '新埤鄉' },
    { name: '明真寺', area: '新埤鄉' },
    { name: '武丁潭', area: '新埤鄉' },
    { name: '豐隆', area: '佳冬鄉' },
    { name: '昌隆', area: '佳冬鄉' },
    { name: '青山', area: '佳冬鄉' },
    { name: '屏南工業區', area: '枋寮鄉' },
    { name: '太原', area: '枋寮鄉' },
    { id: 'SHUIDILIAO' },
    { name: '建興寺', area: '枋寮鄉' },
    { name: '枋寮國中', area: '枋寮鄉' },
    { id: 'FANGLIAO' },
    { name: '枋寮醫院', area: '枋寮鄉' },
    { name: '北勢寮', area: '枋寮鄉' },
    { name: '金榮路', area: '枋寮鄉' },
    { name: '福德宮', area: '枋寮鄉' },
    { name: '士文溪', area: '春日/枋山' },
    { name: '加祿堂營區', area: '枋山鄉' },
    { name: '加祿堂', area: '枋山鄉' },
    { name: '加祿國小', area: '枋山鄉' },
    { id: 'JIALU_STATION' },
    { name: '平埔厝', area: '枋山鄉' },
    { name: '嘉和', area: '枋山鄉' },
    { name: '南勢橋', area: '枋山鄉' },
    { name: '內獅國小', area: '獅子/枋山' },
    { name: '內獅村口', area: '枋山鄉' },
    { name: '品味軒', area: '枋山鄉' },
    { name: '達信', area: '枋山鄉' },
    { id: 'FANGSHAN' },
    { name: '莿桐村', area: '枋山鄉' },
    { name: '五和', area: '枋山鄉' },
    { name: '五空橋', area: '枋山鄉' },
    { name: '獅子頭', area: '枋山鄉' },
    { name: '變電所', area: '枋山鄉' },
    { name: '楓港郵局', area: '枋山鄉' },
    { id: 'FENGGANG' },
    { name: '楓港國小', area: '枋山鄉' },
    { name: '圓通寺', area: '獅子/車城' },
    { name: '海鷗岩', area: '車城鄉' },
    { name: '古苓溪', area: '車城鄉' },
    { name: '竹坑', area: '車城鄉' },
    { name: '滿豐漁場', area: '車城鄉' },
    { name: '楠仔', area: '車城鄉' },
    { name: '尖山', area: '車城鄉' },
    { name: '水坑', area: '車城鄉' },
    { id: 'HAIGOU' },
    { name: '田中', area: '車城鄉' },
    { name: '車城國小', area: '車城鄉' },
    { id: 'CHECHENG_FARM' },
    { name: '北保力', area: '車城鄉' },
    { name: '新街', area: '車城鄉' },
    { name: '保力', area: '車城鄉' },
    { id: 'SEA_MUSEUM' },
    { name: '五里亭機場', area: '恆春鎮' },
    { name: '五里亭', area: '恆春鎮' },
    { name: '虎頭山', area: '恆春鎮' },
    { name: '仁壽里', area: '恆春鎮' },
    { name: '網紗', area: '恆春鎮' },
    { name: '恆春洋蔥檢驗廠', area: '恆春鎮' },
    { name: '恆春電信局', area: '恆春鎮' },
    { name: '恆春監工站', area: '恆春鎮' },
    { id: 'HENGCHUN' }
  ]);
  const stops8239In = [...stops8239Out].reverse();

  // 8. 9189 台灣好行墾丁快線（去程 8 站 / 返程 9 站）
  const stops9189Out = registerCorridor('R9189', [
    { id: 'ZUOYING_HSR' },
    { id: 'DAPENG_BAY' },
    { id: 'FANGLIAO' },
    { id: 'CHECHENG_FARM' },
    { id: 'SEA_MUSEUM' },
    { id: 'HENGCHUN' },
    { id: 'NANWAN' },
    { id: 'XIAOWAN' }
  ]);
  const stops9189In = registerCorridor('R9189_IN', [
    { id: 'XIAOWAN' },
    { name: '墾丁派出所(墾丁大街)', area: '恆春鎮' },
    { id: 'KENTING_ARCH' },
    { id: 'NANWAN' },
    { id: 'HENGCHUN' },
    { id: 'SEA_MUSEUM' },
    { id: 'CHECHENG_FARM' },
    { id: 'FANGLIAO' },
    { id: 'ZUOYING_HSR' }
  ]);

  const routes = [
    {
      id: '509',
      number: '509',
      tdxType: 'City',
      name: '屏東轉運站 ⇄ 屏科大(生機系)',
      category: 'campus',
      categoryLabel: '大專通勤',
      operator: '屏東客運',
      color: '#0077B6',
      fareType: 'segment',
      baseFare: 12,
      minPerStop: 1.7,
      headwayMinutes: 120,
      serviceHours: '07:10 - 21:45',
      description: '屏科大學生通勤主力線（去程 28 站／返程 29 站，對齊屏東縣官方動態網時刻表與站序），已納入 ESP32 感測示範路線。',
      directions: {
        outbound: {
          label: '去程 往 生機系',
          destination: '生機系',
          stops: stops509Out,
          timetable: ['07:10', '09:25', '11:55', '14:20', '16:25', '19:00', '20:50'],
          stopOffsets: [0, 3, 3, 5, 6, 8, 10, 11, 15, 16, 17, 18, 20, 23, 24, 28, 33, 34, 36, 37, 39, 41, 43, 44, 45, 46, 47, 48]
        },
        inbound: {
          label: '返程 往 屏東轉運站',
          destination: '屏東轉運站',
          stops: stops509In,
          timetable: ['08:10', '10:25', '12:50', '15:25', '17:30', '19:50', '21:45'],
          stopOffsets: [0, 1, 2, 3, 4, 5, 7, 9, 11, 12, 14, 15, 20, 23, 24, 25, 28, 30, 31, 32, 33, 36, 38, 39, 41, 42, 44, 45, 46]
        }
      },
      initialBuses: [
        { plate: 'EAL-0958', dir: 'outbound', progress: 8.35, crowdingSource: 'esp32', baseOccupancy: 39, speedFactor: 1.0 },
        { plate: 'EAL-0962', dir: 'outbound', progress: 18.8, crowdingSource: 'crowd', baseOccupancy: 22, speedFactor: 0.95 },
        { plate: 'FAD-112', dir: 'inbound', progress: 5.4, crowdingSource: 'official', baseOccupancy: 11, speedFactor: 1.02 },
        { plate: 'EAL-0965', dir: 'inbound', progress: 16.2, crowdingSource: 'crowd', baseOccupancy: 28, speedFactor: 0.98 }
      ]
    },
    {
      id: '505',
      number: '505',
      tdxType: 'City',
      name: '和平國小 ⇄ 永大路',
      category: 'city',
      categoryLabel: '市區公車',
      operator: '屏東客運',
      color: '#00A896',
      fareType: 'segment',
      baseFare: 12,
      minPerStop: 1.8,
      headwayMinutes: 60,
      serviceHours: '06:30 - 18:30',
      description: '行經屏東轉運站、屏東公園、陸興高中與瑞光夜市的市區東西向主力（去／返程 17 站，含官方每日班次）。',
      directions: {
        outbound: {
          label: '去程 往 永大路',
          destination: '永大路',
          stops: stops505Out,
          timetable: ['06:30', '07:40', '09:00', '10:30', '12:00', '14:00', '15:30', '17:00', '18:30']
        },
        inbound: {
          label: '返程 往 和平國小',
          destination: '和平國小',
          stops: stops505In,
          timetable: ['07:05', '08:15', '09:35', '11:05', '12:35', '14:35', '16:05', '17:35', '19:05']
        }
      },
      initialBuses: [
        { plate: 'KKB-1501', dir: 'outbound', progress: 4.65, crowdingSource: 'crowd', baseOccupancy: 15, speedFactor: 1.0 },
        { plate: 'KKB-1507', dir: 'outbound', progress: 11.2, crowdingSource: 'official', baseOccupancy: 26, speedFactor: 0.96 },
        { plate: 'KKB-1512', dir: 'inbound', progress: 6.1, crowdingSource: 'crowd', baseOccupancy: 12, speedFactor: 1.03 }
      ]
    },
    {
      id: '506',
      number: '506',
      tdxType: 'City',
      name: '廣勝路口 ⇄ 屏東縣民公園',
      category: 'city',
      categoryLabel: '市區公車',
      operator: '屏東客運',
      color: '#028090',
      fareType: 'segment',
      baseFare: 12,
      minPerStop: 1.9,
      headwayMinutes: 60,
      serviceHours: '06:40 - 18:10',
      description: '串聯廣勝路口、勝利星村、屏東轉運站與屏東縣民公園（共 13 站）。',
      directions: {
        outbound: {
          label: '去程 往 屏東縣民公園',
          destination: '屏東縣民公園',
          stops: stops506Out,
          timetable: ['06:40', '08:00', '09:30', '11:10', '13:10', '15:00', '16:40', '18:10']
        },
        inbound: {
          label: '返程 往 廣勝路口',
          destination: '廣勝路口',
          stops: stops506In,
          timetable: ['07:15', '08:35', '10:05', '11:45', '13:45', '15:35', '17:15', '18:45']
        }
      },
      initialBuses: [
        { plate: 'KKB-1603', dir: 'outbound', progress: 4.1, crowdingSource: 'official', baseOccupancy: 9, speedFactor: 1.0 },
        { plate: 'KKB-1608', dir: 'inbound', progress: 6.4, crowdingSource: 'crowd', baseOccupancy: 21, speedFactor: 0.94 }
      ]
    },
    {
      id: '516',
      number: '516',
      tdxType: 'City',
      name: '陸興高中 ⇄ 加工區5(京茂機電)',
      category: 'city',
      categoryLabel: '通勤工業區',
      operator: '屏東客運',
      color: '#2B9348',
      fareType: 'segment',
      baseFare: 12,
      minPerStop: 1.6,
      headwayMinutes: 60,
      serviceHours: '06:25 - 19:20',
      description: '連接市區與屏東榮總、大慶工業區、屏東科技產業園區（共 20 站）。',
      directions: {
        outbound: {
          label: '去程 往 加工區5(京茂機電)',
          destination: '加工區5(京茂機電)',
          stops: stops516Out,
          timetable: ['06:25', '07:35', '09:15', '11:30', '14:15', '16:30', '17:45', '19:20']
        },
        inbound: {
          label: '返程 往 陸興高中',
          destination: '陸興高中',
          stops: stops516In,
          timetable: ['07:05', '08:15', '09:55', '12:10', '14:55', '17:10', '18:25', '20:00']
        }
      },
      initialBuses: [
        { plate: 'EAL-0881', dir: 'outbound', progress: 4.2, crowdingSource: 'esp32', baseOccupancy: 14, speedFactor: 1.05 },
        { plate: 'EAL-0885', dir: 'inbound', progress: 11.5, crowdingSource: 'crowd', baseOccupancy: 17, speedFactor: 0.97 }
      ]
    },
    {
      id: '8201',
      number: '8201',
      tdxType: 'InterCity',
      name: '屏東轉運站 ⇄ 萬丹(經廣安)',
      category: 'county',
      categoryLabel: '公路客運',
      operator: '屏東客運',
      color: '#F77F00',
      fareType: 'mileage',
      baseFare: 23,
      perStopFare: 1.2,
      minPerStop: 1.6,
      headwayMinutes: 45,
      serviceHours: '06:00 - 21:40',
      description: '屏東往返公館、廣安與萬丹市區的經典通勤線（共 21 站）。',
      directions: {
        outbound: {
          label: '去程 往 萬丹',
          destination: '萬丹',
          stops: stops8201Out,
          timetable: ['06:00', '07:15', '08:30', '10:00', '11:30', '13:30', '15:00', '16:40', '18:10', '19:40', '21:10']
        },
        inbound: {
          label: '返程 往 屏東轉運站',
          destination: '屏東轉運站',
          stops: stops8201In,
          timetable: ['06:40', '07:55', '09:10', '10:40', '12:10', '14:10', '15:40', '17:20', '18:50', '20:20', '21:40']
        }
      },
      initialBuses: [
        { plate: 'FAC-721', dir: 'outbound', progress: 6.8, crowdingSource: 'official', baseOccupancy: 31, speedFactor: 1.0 },
        { plate: 'FAC-729', dir: 'inbound', progress: 10.9, crowdingSource: 'crowd', baseOccupancy: 16, speedFactor: 0.98 }
      ]
    },
    {
      id: '8227',
      number: '8227',
      tdxType: 'InterCity',
      name: '屏東轉運站 ⇄ 三地門鄉公所',
      category: 'county',
      categoryLabel: '公路客運',
      operator: '屏東客運',
      color: '#D62828',
      fareType: 'mileage',
      baseFare: 23,
      perStopFare: 1.6,
      minPerStop: 1.5,
      headwayMinutes: 60,
      serviceHours: '06:20 - 20:00',
      description: '行經屏東總圖、長治、繁華、振興至水門轉運站與三地門鄉公所（共 36 站）。',
      directions: {
        outbound: {
          label: '去程 往 三地門鄉公所',
          destination: '三地門鄉公所',
          stops: stops8227Out,
          timetable: ['06:20', '08:00', '10:10', '12:30', '14:40', '16:50', '18:50']
        },
        inbound: {
          label: '返程 往 屏東轉運站',
          destination: '屏東轉運站',
          stops: stops8227In,
          timetable: ['07:20', '09:00', '11:10', '13:30', '15:40', '17:50', '19:50']
        }
      },
      initialBuses: [
        { plate: 'FAC-805', dir: 'outbound', progress: 12.2, crowdingSource: 'crowd', baseOccupancy: 13, speedFactor: 0.92 },
        { plate: 'FAC-810', dir: 'inbound', progress: 7.1, crowdingSource: 'official', baseOccupancy: 24, speedFactor: 1.0 }
      ]
    },
    {
      id: '8239',
      number: '8239',
      tdxType: 'InterCity',
      name: '屏東轉運站 ⇄ 潮州 ⇄ 恆春',
      category: 'county',
      categoryLabel: '公路客運',
      operator: '屏東客運',
      color: '#7209B7',
      fareType: 'mileage',
      baseFare: 24,
      perStopFare: 2.3,
      minPerStop: 1.4,
      headwayMinutes: 45,
      serviceHours: '05:50 - 21:15',
      description: '縱貫屏東縣南北的百站公路客運（共 103 站），串接屏大、麟洛、內埔、竹田、潮州、新埤、枋寮、枋山、楓港、車城與恆春。',
      directions: {
        outbound: {
          label: '去程 往 恆春轉運站',
          destination: '恆春轉運站',
          stops: stops8239Out,
          timetable: ['05:50', '07:10', '08:40', '10:20', '12:00', '14:00', '16:00', '18:00', '19:40', '21:15']
        },
        inbound: {
          label: '返程 往 屏東轉運站',
          destination: '屏東轉運站',
          stops: stops8239In,
          timetable: ['06:10', '07:45', '09:30', '11:15', '13:15', '15:15', '17:15', '19:00', '20:30']
        }
      },
      initialBuses: [
        { plate: '912-U9', dir: 'outbound', progress: 18.6, crowdingSource: 'official', baseOccupancy: 25, speedFactor: 0.95 },
        { plate: '915-U9', dir: 'outbound', progress: 64.2, crowdingSource: 'crowd', baseOccupancy: 14, speedFactor: 1.0 },
        { plate: '918-U9', dir: 'inbound', progress: 34.1, crowdingSource: 'crowd', baseOccupancy: 18, speedFactor: 1.0 }
      ]
    },
    {
      id: '9189',
      number: '9189',
      tdxType: 'InterCity',
      name: '台灣好行 墾丁快線(左營-墾丁小灣)',
      category: 'tourist',
      categoryLabel: '觀光好行',
      operator: '聯營客運',
      color: '#E07A5F',
      fareType: 'mileage',
      baseFare: 50,
      perStopFare: 48,
      minPerStop: 18,
      headwayMinutes: 30,
      serviceHours: '08:30 - 19:30',
      description: '高速快速觀光專線，直衝大鵬灣、枋寮、車城、海生館轉乘站、恆春、南灣與墾丁大街小灣。',
      directions: {
        outbound: {
          label: '南下 往 小灣(墾丁)',
          destination: '小灣(墾丁)',
          stops: stops9189Out,
          timetable: ['08:30', '09:30', '10:30', '12:00', '13:30', '15:00', '16:30', '18:00', '19:30']
        },
        inbound: {
          label: '北上 往 高鐵左營站',
          destination: '高鐵左營站',
          stops: stops9189In,
          timetable: ['08:30', '10:00', '11:30', '13:00', '14:30', '16:00', '17:30', '19:00', '20:30']
        }
      },
      initialBuses: [
        { plate: 'KKA-8891', dir: 'outbound', progress: 3.75, crowdingSource: 'crowd', baseOccupancy: 41, speedFactor: 1.02 },
        { plate: 'KKA-8895', dir: 'inbound', progress: 4.3, crowdingSource: 'official', baseOccupancy: 27, speedFactor: 0.96 }
      ]
    }
  ];

  // 擴充屏東全縣市區公車＋屏東客運公路客運目錄（點擊後會自動從雲端 TDX 載入該路線完整站牌與即時動態）
  const extraCatalog = [
    // 500 系列市區公車 & 觀光路線
    ['506A', '屏市假日觀光公車(屏東總圖-勝利星村-縣民公園)', 'tourist', '觀光好行', 'City', '屏東客運', '#028090', 12, 'segment', '屏東轉運站', '屏東縣民公園'],
    ['508', '台灣好行 神山線(屏東轉運站-霧台)', 'tourist', '觀光好行', 'City', '屏東客運', '#0f766e', 12, 'segment', '屏東轉運站', '霧台'],
    ['510', '屏科大賃居線', 'campus', '大專通勤', 'City', '屏東客運', '#0369a1', 12, 'segment', '屏科大', '屏科大'],
    ['510A', '屏科大賃居內埔線', 'campus', '大專通勤', 'City', '屏東客運', '#0369a1', 12, 'segment', '屏科大', '內埔'],
    ['511', '台鐵新左營站 ⇄ 水門轉運站', 'city', '市區公車', 'City', '高雄客運', '#0077b6', 12, 'segment', '台鐵新左營站', '水門轉運站'],
    ['512', '屏科大 ⇄ 鳳山轉運站', 'campus', '大專通勤', 'City', '高雄客運', '#0284c7', 12, 'segment', '屏科大', '鳳山轉運站'],
    ['513', '屏東火車站環繞線', 'city', '市區公車', 'City', '屏東客運', '#00a896', 12, 'segment', '屏東轉運站', '屏東轉運站'],
    ['515', '家扶中心 ⇄ 廣勝路', 'city', '市區公車', 'City', '屏東客運', '#0891b2', 12, 'segment', '家扶中心', '廣勝路'],
    ['516A', '陸興高中 ⇄ 建國路', 'city', '通勤工業區', 'City', '屏東客運', '#2b9348', 12, 'segment', '陸興高中', '建國路'],
    ['516C', '屏東轉運站 ⇄ 屏科實中', 'campus', '大專通勤', 'City', '屏東客運', '#16a34a', 12, 'segment', '屏東轉運站', '屏科實中'],
    ['517', '永豐 ⇄ 六份(竹田)', 'city', '市區公車', 'City', '屏東客運', '#059669', 12, 'segment', '永豐', '六份'],
    ['518', '枋寮火車站 ⇄ 四重溪溫泉公園', 'tourist', '觀光好行', 'City', '屏東客運', '#d97706', 12, 'segment', '枋寮火車站', '四重溪溫泉公園'],
    ['518A', '牡丹四重溪線', 'tourist', '觀光好行', 'City', '屏東客運', '#b45309', 12, 'segment', '四重溪', '牡丹'],
    ['519', '潮州轉運站 ⇄ 東港轉運站', 'city', '市區公車', 'City', '屏東客運', '#028090', 12, 'segment', '潮州轉運站', '東港轉運站'],
    ['520', '捷運小港站 ⇄ 東港轉運站', 'city', '市區公車', 'City', '高雄客運', '#0077b6', 12, 'segment', '捷運小港站', '東港轉運站'],
    ['520A', '捷運小港站 ⇄ 慈惠醫專', 'campus', '大專通勤', 'City', '高雄客運', '#0369a1', 12, 'segment', '捷運小港站', '慈惠醫專'],
    // 600 系列琉球 & 觀光郵輪
    ['601', '小琉球環島接駁公車', 'tourist', '觀光好行', 'City', '屏東客運', '#0d9488', 12, 'segment', '白沙尾碼頭', '白沙尾碼頭'],
    ['603', '台灣好行 185沿山可愛咖', 'tourist', '觀光好行', 'City', '屏東客運', '#ea580c', 12, 'segment', '水門轉運站', '水門轉運站'],
    // 8200 系列屏東客運公路客運
    ['8202', '屏東轉運站 ⇄ 東港轉運站(經廣安)', 'county', '公路客運', 'InterCity', '屏東客運', '#f77f00', 23, 'mileage', '屏東轉運站', '東港轉運站'],
    ['8203', '屏東轉運站 ⇄ 東港轉運站(經社皮)', 'county', '公路客運', 'InterCity', '屏東客運', '#ea580c', 23, 'mileage', '屏東轉運站', '東港轉運站'],
    ['8208', '屏東轉運站 ⇄ 潮州轉運站(經萬丹)', 'county', '公路客運', 'InterCity', '屏東客運', '#f59e0b', 23, 'mileage', '屏東轉運站', '潮州轉運站'],
    ['8209', '潮州轉運站 ⇄ 古樓', 'county', '公路客運', 'InterCity', '屏東客運', '#d97706', 23, 'mileage', '潮州轉運站', '古樓'],
    ['8210', '潮州轉運站 ⇄ 建功', 'county', '公路客運', 'InterCity', '屏東客運', '#d97706', 23, 'mileage', '潮州轉運站', '建功'],
    ['8212', '潮州轉運站 ⇄ 武潭', 'county', '公路客運', 'InterCity', '屏東客運', '#b45309', 23, 'mileage', '潮州轉運站', '武潭'],
    ['8216', '屏東轉運站 ⇄ 里港(經後庄)', 'county', '公路客運', 'InterCity', '屏東客運', '#dc2626', 23, 'mileage', '屏東轉運站', '里港'],
    ['8218', '屏東轉運站 ⇄ 大津', 'county', '公路客運', 'InterCity', '屏東客運', '#b91c1c', 23, 'mileage', '屏東轉運站', '大津'],
    ['8220', '屏東轉運站 ⇄ 美濃(經里港)', 'county', '公路客運', 'InterCity', '屏東客運', '#be123c', 23, 'mileage', '屏東轉運站', '美濃'],
    ['8226', '屏東轉運站 ⇄ 高樹(經鹽埔)', 'county', '公路客運', 'InterCity', '屏東客運', '#c2410c', 23, 'mileage', '屏東轉運站', '高樹'],
    ['8230', '屏東轉運站 ⇄ 水門(經忠孝路)', 'county', '公路客運', 'InterCity', '屏東客運', '#dc2626', 23, 'mileage', '屏東轉運站', '水門轉運站'],
    ['8231', '屏東轉運站 ⇄ 水門(經內埔、隘寮)', 'county', '公路客運', 'InterCity', '屏東客運', '#dc2626', 23, 'mileage', '屏東轉運站', '水門轉運站'],
    ['8232', '屏東轉運站 ⇄ 水門(經內埔、老埤)', 'county', '公路客運', 'InterCity', '屏東客運', '#dc2626', 23, 'mileage', '屏東轉運站', '水門轉運站'],
    ['8233', '屏東轉運站 ⇄ 水門(經內埔、珊仔寮)', 'county', '公路客運', 'InterCity', '屏東客運', '#dc2626', 23, 'mileage', '屏東轉運站', '水門轉運站'],
    ['8236', '屏東轉運站 ⇄ 高樹(經內埔)', 'county', '公路客運', 'InterCity', '屏東客運', '#9333ea', 23, 'mileage', '屏東轉運站', '高樹'],
    ['8237', '屏東轉運站 ⇄ 內埔(經中林)', 'county', '公路客運', 'InterCity', '屏東客運', '#7e22ce', 23, 'mileage', '屏東轉運站', '內埔'],
    ['8238', '屏東轉運站 ⇄ 內埔(經三地門)', 'county', '公路客運', 'InterCity', '屏東客運', '#7e22ce', 23, 'mileage', '屏東轉運站', '內埔'],
    ['8240', '潮州轉運站 ⇄ 水門轉運站', 'county', '公路客運', 'InterCity', '屏東客運', '#6d28d9', 23, 'mileage', '潮州轉運站', '水門轉運站'],
    // 跨縣市公路客運（高雄 ⇄ 屏東／墾丁）
    ['1773', '屏東轉運站 ⇄ 恆春(經內埔、枋寮)', 'county', '公路客運', 'InterCity', '屏東客運', '#4f46e5', 24, 'mileage', '屏東轉運站', '恆春轉運站'],
    ['1780', '屏東轉運站 ⇄ 佳冬(經潮州)', 'county', '公路客運', 'InterCity', '屏東客運', '#4338ca', 24, 'mileage', '屏東轉運站', '佳冬'],
    ['9117', '高雄 ⇄ 東港 ⇄ 墾丁(台17)', 'tourist', '觀光好行', 'InterCity', '聯營客運', '#e07a5f', 45, 'mileage', '高雄', '墾丁'],
    ['9127', '高雄 ⇄ 東港 ⇄ 大鵬灣(台88)', 'tourist', '觀光好行', 'InterCity', '聯營客運', '#ea580c', 45, 'mileage', '高雄', '大鵬灣'],
    ['9188', '高鐵左營 ⇄ 鵝鑾鼻(經台88)', 'tourist', '觀光好行', 'InterCity', '聯營客運', '#c2410c', 50, 'mileage', '高鐵左營站', '鵝鑾鼻']
  ];

  extraCatalog.forEach(([num, name, category, categoryLabel, tdxType, operator, color, baseFare, fareType, dep, dst]) => {
    if (routes.some((r) => r.number === num)) return;
    routes.push({
      id: num,
      number: num,
      tdxType,
      name,
      category,
      categoryLabel,
      operator,
      color,
      fareType,
      baseFare,
      minPerStop: fareType === 'mileage' ? 2.2 : 1.7,
      headwayMinutes: 60,
      serviceHours: '依當日官方班表',
      description: `點開後將自動透過雲端 TDX 載入「${num} 路」完整去返程站牌與即時到站時間。`,
      stopsLoaded: false,
      directions: {
        outbound: { label: `去程 往 ${dst}`, destination: dst, stops: [], timetable: [] },
        inbound: { label: `返程 往 ${dep}`, destination: dep, stops: [], timetable: [] }
      },
      initialBuses: []
    });
  });

  // GPS 模擬熱點
  const presetLocations = [
    { id: 'loc_pt_station', name: '屏東火車站 / 轉運站', lat: 22.6695, lng: 120.4865 },
    { id: 'loc_nptu', name: '屏東大學民生校區', lat: 22.6668, lng: 120.5060 },
    { id: 'loc_npust', name: '屏科大校門口', lat: 22.6460, lng: 120.6059 },
    { id: 'loc_victory', name: '勝利星村文創園區', lat: 22.6766, lng: 120.4849 },
    { id: 'loc_wandan', name: '萬丹紅豆餅商圈', lat: 22.5875, lng: 120.4872 },
    { id: 'loc_hengchun', name: '恆春轉運站老街', lat: 22.0040, lng: 120.7443 }
  ];

  return { stops, routes, presetLocations };
})();
