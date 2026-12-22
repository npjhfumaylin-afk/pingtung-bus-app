/**
 * ESP32 被動式無線訊號偵測（Passive Wi-Fi / BLE Sensing）模擬與校正實驗室
 * 完整實作對話中所討論的三大濾波與校正演算法：
 * 1. RSSI 訊號強度圍牆（過濾車外行人與等紅燈機車騎士）
 * 2. 時間持續性過濾（過濾閃現 3~5 秒的雜訊，保留隨車移動超過門檻秒數的裝置）
 * 3. 隨機 MAC 去重 & 線性校正係數 N ≈ a * S + b
 */

window.Esp32Lab = (() => {
  const labState = {
    targetBusId: '509_EAL-0958',
    rssiThreshold: -65, // dBm，越高代表距離感測器越近
    minDurationSec: 60, // 秒，剔除短暫閃現封包
    randomMacPenalty: 0.85, // 隨機 MAC 與一人多機去重係數
    slopeA: 0.82, // 線性迴歸斜率 a
    interceptB: 1.5, // 線性迴歸截距 b
    scenario: 'rush_hour', // 'rush_hour' | 'traffic_light' | 'off_peak'
    packets: []
  };

  // 生成高擬真原始封包池（包含車內真乘客、隨機換碼分身、窗外機車騎士、路邊行人）
  function generateScenarioPackets(scenario) {
    const packets = [];
    const presets = {
      rush_hour: { inside: 44, passerby: 16, macDuplicates: 7 },
      traffic_light: { inside: 22, passerby: 28, macDuplicates: 4 },
      off_peak: { inside: 11, passerby: 9, macDuplicates: 2 }
    };
    const cfg = presets[scenario] || presets.rush_hour;

    // 1. 車內真實手機訊號（距離近 RSSI -38 ~ -63，持續時間長 90 ~ 900 秒）
    for (let i = 0; i < cfg.inside; i++) {
      const mac = randomMac(i + 10);
      packets.push({
        mac,
        type: i % 4 === 0 ? 'BLE' : 'Wi-Fi Probe',
        category: '車內乘客',
        rssi: -38 - Math.floor(Math.random() * 26),
        durationSec: 85 + Math.floor(Math.random() * 600),
        isRandomMacDup: false
      });
    }

    // 2. 隨機 MAC 換碼或一人多機（手錶/平板）干擾
    for (let i = 0; i < cfg.macDuplicates; i++) {
      packets.push({
        mac: randomMac(i + 200),
        type: 'Wi-Fi Probe',
        category: '一人多機/換碼',
        rssi: -42 - Math.floor(Math.random() * 20),
        durationSec: 70 + Math.floor(Math.random() * 240),
        isRandomMacDup: true
      });
    }

    // 3. 停紅燈機車騎士與路邊行人（距離遠或隔著車體金屬 RSSI -67 ~ -89，或閃現 3~28 秒）
    for (let i = 0; i < cfg.passerby; i++) {
      packets.push({
        mac: randomMac(i + 500),
        type: i % 2 === 0 ? 'Wi-Fi Probe' : 'BLE',
        category: i % 2 === 0 ? '鄰道機車騎士' : '路邊行人',
        rssi: -66 - Math.floor(Math.random() * 24),
        durationSec: 3 + Math.floor(Math.random() * 28),
        isRandomMacDup: false
      });
    }

    return packets;
  }

  function randomMac(seed) {
    const hex = (n) => ((n * 73 + 19) % 256).toString(16).padStart(2, '0').toUpperCase();
    return `DA:${hex(seed)}:${hex(seed + 3)}:8A:${hex(seed + 7)}:${hex(seed + 11)}`;
  }

  // 執行濾波與線性換算
  function analyze() {
    if (labState.packets.length === 0) {
      labState.packets = generateScenarioPackets(labState.scenario);
    }

    const totalRaw = labState.packets.length;
    const afterRssi = labState.packets.filter((p) => p.rssi >= labState.rssiThreshold);
    const afterDuration = afterRssi.filter((p) => p.durationSec >= labState.minDurationSec);

    // 模擬隨機 MAC 與一人多機折減
    const effectiveSignals = Math.max(0, afterDuration.length * labState.randomMacPenalty);
    const estimatedPassengers = Math.max(
      0,
      Math.round(labState.slopeA * effectiveSignals + labState.interceptB)
    );

    const crowding = window.BusSimulator.getCrowdingInfo(estimatedPassengers);

    return {
      totalRaw,
      afterRssiCount: afterRssi.length,
      afterDurationCount: afterDuration.length,
      filteredOutCount: totalRaw - afterDuration.length,
      effectiveSignals: Number(effectiveSignals.toFixed(1)),
      estimatedPassengers,
      crowding,
      samplePackets: labState.packets.slice(0, 14).map((p) => {
        const passRssi = p.rssi >= labState.rssiThreshold;
        const passDur = p.durationSec >= labState.minDurationSec;
        return {
          ...p,
          passRssi,
          passDur,
          kept: passRssi && passDur
        };
      })
    };
  }

  function setScenario(scenario) {
    labState.scenario = scenario;
    labState.packets = generateScenarioPackets(scenario);
    syncToBus();
  }

  function updateParams(partial) {
    Object.assign(labState, partial);
    syncToBus();
  }

  function syncToBus() {
    const res = analyze();
    window.BusSimulator.updateBusFromEsp32(labState.targetBusId, res.estimatedPassengers);
    return res;
  }

  // 對應對話內容：ESP32 C++ (Arduino) 混雜模式偵測與距離過濾範例碼
  const esp32ArduinoSnippet = `// ESP32 被動式 Wi-Fi Probe Request 乘客數偵測核心邏輯
#include <WiFi.h>
#include "esp_wifi.h"

const int RSSI_THRESHOLD = -65;     // 隱形圍牆：只收 >-65dBm 車內強訊號
const unsigned long MIN_STAY_MS = 60000; // 時間過濾：持續 >60秒才視為乘客

struct DeviceTrack {
  String mac;
  int rssi;
  unsigned long firstSeen;
  unsigned long lastSeen;
};

void snifferCallback(void* buf, wifi_promiscuous_pkt_type_t type) {
  if (type != WIFI_PKT_MGMT) return;
  auto* pkt = (wifi_promiscuous_pkt_t*)buf;
  int rssi = pkt->rx_ctrl.rssi;
  if (rssi < RSSI_THRESHOLD) return; // 濾除路邊行人與機車騎士

  // 解析 Probe Request (Subtype 0x04) 並記錄 MAC 停留時間
  // 統計停留超過 MIN_STAY_MS 的有效訊號數 S
  // 套用校正公式：N = round(0.82 * S + 1.5) 上傳至公車 API
}`;

  labState.packets = generateScenarioPackets(labState.scenario);

  return {
    labState,
    analyze,
    setScenario,
    updateParams,
    syncToBus,
    esp32ArduinoSnippet
  };
})();
