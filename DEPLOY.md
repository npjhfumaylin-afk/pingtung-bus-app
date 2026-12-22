# 屏東公車通 — 免費雲端部署指南（關掉電腦也能用）

本專案已完成 **前後端分離 / 雲端代理重構**，支援直接部署到免費的 **Cloudflare Workers（推薦）** 或 **Vercel**，並將 TDX 金鑰安全存放在雲端環境變數中。

部署完成後，**任何人打開你的網址都會自動連線 TDX 真實公車動態**，不需要填金鑰，也不用開著你的電腦。

---

## 檔案對照表

- **Cloudflare Workers 版**：
  - `worker.js` — 雲端 TDX 代理（含 Token 快取、20 秒資料快取、CORS、靜態資源託管）
  - `wrangler.toml` — Cloudflare Workers 部署設定（`run_worker_first = ["/api/*"]`）
  - `.assetsignore` — 避免後端腳本與設定檔被公開下載
- **Vercel 版**：
  - `api/_tdx.js` — 共用 TDX 代理邏輯（Zero Dependency CommonJS）
  - `api/tdx/live.js` — `GET /api/tdx/live`（使用環境變數自動回傳即時動態，含 20 秒 CDN 快取）
  - `api/tdx/proxy.js` — `POST /api/tdx/proxy`（相容舊版代理，優先使用環境變數）
  - `vercel.json` — Vercel CORS 與路由設定
- **前端自動連線**：
  - 網頁開啟時會自動呼叫 `GET /api/tdx/live`；只要雲端有設定環境變數，頂部會自動切換成 `🌐 TDX 官方即時` 並每 20 秒自動更新。

---

## 方案一：Cloudflare Workers（最推薦）

> 優點：免費額度極大、不會休眠、全球節點秒開，網頁與 `/api/tdx/*` 同網域零 CORS。

### 步驟 1：上傳專案到 GitHub
1. 在 GitHub 建立一個新的 Repository（可設 Private 或 Public，`.gitignore` 已保護金鑰檔）。
2. 將 `pingtung-bus-app` 資料夾內所有檔案上傳上去（不要上傳任何含有金鑰的檔案）。

### 步驟 2：在 Cloudflare 建立 Worker
1. 登入 [Cloudflare Dashboard](https://dash.cloudflare.com/) → 左側選單 **Workers & Pages** → **Create**。
2. 選擇 **Connect to Git**，連結剛剛建立的 GitHub Repository。
3. Cloudflare 會自動讀取 `wrangler.toml`（設定 `main = "worker.js"` 與 `[assets]`）。
4. 點擊 **Deploy** 完成第一次部署。

### 步驟 3：設定 TDX 金鑰環境變數（Secret）
1. 進入該 Worker 的 **Settings** → **Variables and Secrets** → **Add**。
2. 新增以下兩個變數（類型務必選 **Secret**）：
   - `TDX_CLIENT_ID`：填入你的 TDX Client ID
   - `TDX_CLIENT_SECRET`：填入你的 TDX Client Secret
3. 點擊 **Deploy / Save**。

### 步驟 4：驗證成功
1. 打開 `https://<你的worker網址>/api/tdx/status`，看到 `"configured": true` 即設定完成。
2. 直接打開 `https://<你的worker網址>/`，網頁會自動顯示 **「已自動連線雲端 TDX 即時動態」**！

*(若本機有安裝 Node.js，也可以直接在專案資料夾用指令部署：`npx wrangler deploy` → `npx wrangler secret put TDX_CLIENT_ID` → `npx wrangler secret put TDX_CLIENT_SECRET`。)*

---

## 方案二：Vercel（GitHub 一鍵匯入）

1. 將專案推送至 GitHub。
2. 登入 [Vercel](https://vercel.com/) → **Add New…** → **Project** → 匯入該 GitHub Repository。
3. 在部署頁面的 **Environment Variables** 新增：
   - `TDX_CLIENT_ID`
   - `TDX_CLIENT_SECRET`
4. 點擊 **Deploy**。
5. 完成後打開 Vercel 給的網址（`https://xxxx.vercel.app/`），網頁會自動讀取 `/api/tdx/live` 並每 20 秒更新屏東公車即時動態！

---

## 本機測試方式（選用）

如果你仍在自己電腦測試，可用 PowerShell 設定環境變數後啟動 [start-server.ps1](./start-server.ps1)：

```powershell
$env:TDX_CLIENT_ID = "你的ClientId"
$env:TDX_CLIENT_SECRET = "你的ClientSecret"
powershell -ExecutionPolicy Bypass -File .\start-server.ps1 -Port 8765
```

> 安全提醒：切勿把真實的 `TDX_CLIENT_ID` 或 `TDX_CLIENT_SECRET` 寫死在 `index.html`、`js/`、`worker.js` 或 `wrangler.toml` 中。
