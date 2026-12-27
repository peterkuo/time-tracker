# time-tracker 專案交接

## 狀態（必讀）

- **狀態：本機已驗收提交，待 GH 發布員單線建倉與 Pages 發布**
- **目前版本**：`v001 · Beta`（`version.js` 維持 `const RELEASE = 'v001';`，頁首顯示 `v001 · Beta by TaiOne`）
- **本機路徑**：`C:\projects\webApp\time-tracker`
- **預計 GitHub 儲存庫**：`peterkuo/time-tracker`（公開、`main` 分支根目錄 Pages）
- **預計正式網址**：`https://peterkuo.github.io/time-tracker/`
- **GH 發布注意事項**：依新 App 首發 GH 單線解耦規範，本開發對話未執行 `gh repo create`、未等待 `gh-throttle.mjs` 冷卻、未推送 GitHub、未修改 `webApps` 公開清單；待常駐「GH 發布員」單線建倉、啟用 Pages、線上驗收並投遞 `directory-queue`。

## 目標與使用情境

- Top 100 #093｜生產力與商業辦公｜對標 Toggl Track / Clockify / Harvest。
- 80/20 純淨核心：免帳號、零廣告、無限專案、一鍵計時、分類工時與請款統計、UTF-8 BOM CSV／列印 PDF 對帳單匯出、一鍵 JSON 備份／還原、開箱即有本地化範例資料。
- 裝置分類：全裝置一般工具（手機直向單手優先，兼顧桌面 1280×800 寬版與平板）。

## 檔案分工、資料保存與快取機制

- `index.html`：主頁面、計時卡、KPI 列、3 分頁（紀錄／專案／報表）、編輯與「？」說明 `<dialog>`、Top Layer `popover="manual"` Toast + Undo。
- `style.css`：無印風低彩度設計系統（暖紙 `#f6f4ee`＋森林松綠 `#245c4c`）、`tabular-nums` 等寬數字、`@media print` 對帳單樣式、`prefers-reduced-motion` 支援。
- `store.js`：資料模型（`schemaVersion: 1`）、`localStorage` 安全包裝（`try/catch` + 損毀降級）、本地化範例資料、計費進位、UTF-8 BOM CSV（含公式注入防護）與 JSON 備份校驗。
- `app.js`：即時 `startMs` 時間戳記計時器（重整／鎖屏不遺失）、即時 `document.title`、專案與紀錄 CRUD、5 秒 Undo、分享（R053 置於「？」頂端）、18 語切換與鍵盤快捷鍵（`?` / `Esc` / `Ctrl+S` / `⌘S`）。
- `locales.js`：18 語系字典（`en` / `zh-TW` / `zh-CN` / `ja` 等完整翻譯，`de` 與 `ar` RTL 實測無溢位）。
- `sw.js`、`site.js`、`download.js`、`versions.js`、`version.js`：沿用 `webapp-kit` 標準雙快取隔離（瀏覽器自動查版、獨立安裝版手動更新且計時中不中斷）、GoatCounter `/time-tracker/` 僅正式站計數、`offline.html` 固定單檔。
- `tools/directory-names.json`：已填妥全 18 語系公開顯示名稱。
- `icons/app-{180,192,512}.png`：由 `tools/icons.mjs` 透過純 Node zlib（2×2 反鋸齒）自繪極簡碼錶圖示。

## 單檔離線版與驗收

- `node tools/prepare-preview.mjs` → 產出 `v001` 與 `offline.html`（無外部 CDN，僅保留白名單內的回饋連結與公開目錄連結）。
- `tools/verify.mjs`：已同步放行精確 `otherAppsLink`（`https://peterkuo.github.io/webApps/`）與 `isTimerRunning` 更新保護測試，19/19 通過。
- `tools/history.mjs`：`fixedHTML()` 已同步放行精確 `otherAppsLink`。
- `history/index.json`：首版空陣列 `[]`。

## 本機預覽、測試與建置指令

```powershell
cd C:\projects\webApp\time-tracker
node tools/prepare-preview.mjs
node --test tools/verify.mjs
node tools/preview.mjs
node ..\webapp-kit\tools\stability-lint.mjs time-tracker
node ..\webapp-kit\tools\stability-smoke.mjs time-tracker
```

## 已測項目與結果（2026-12-26）

- `node --check *.js`：全部零語法錯。
- `node --test tools/verify.mjs`：**19/19 PASS**（含 18 語系、`directory-names.json`、單檔離線與 MIT 授權、SW 快取清單、GoatCounter 隔離、孤兒控件檢查）。
- `stability-lint time-tracker`：**0 error(s), 0 warn(s)**。
- `stability-smoke time-tracker`：**5/5 gates PASS**（乾淨載入、損毀 `localStorage` 自癒、桌機/手機直橫向零溢位、離線、連點防護）。
- 無頭 Edge CDP 全流程 E2E：**PASS**（純函式 CSV UTF-8 BOM／公式注入防護／進位；桌機 `1280×800` 首屏 `v001 · Beta`＋`by TaiOne`、6 筆範例資料、Start→計時→重整續跑→Stop 新增→刪除與 5 秒 Undo 還原；專案新增與報表橫條／明細；`zh-TW`/`de`/`ar` RTL 切換零溢位與連結驗證；手機 `390×844` 零溢位、全部互動控件 Hit-Test 通過且按鈕 ≥ 44×44px；`file://` 實開 `offline.html` 正常互動；0 `console.error` / 0 `pageerror`）。
- 實機待測項目：iPhone Safari / Android Chrome 加入主畫面、鎖屏長時間計時喚醒、實機列印 PDF 邊界與 Excel 開啟 CSV 中文實測。

## 共用測試清單與公開目錄

- **Local 測試清單（`webapp-kit/catalog.local`）**：收尾時以 `catalog.mjs --add time-tracker` 與 `--refresh` 登記。
- **GitHub 公開目錄（`webApps`）**：**待 GH 發布員單線發布並投遞 `directory-queue` 同步**。

## 統計與授權

- GoatCounter：`https://taione.goatcounter.com/count`，固定路徑 `/time-tracker/`（尚待正式站上線後驗證請求送達與後台入帳）。
- Google Search Console：尚未設定。
- MIT License、`by TaiOne` 純文字署名與 `docs/RIGHTS.md` 已完成。

## 下一步

1. 由「GH 發布員」單線執行 `gh repo create peterkuo/time-tracker --public`、推送 `main`、啟用 Pages、線上驗收與投遞 `directory-queue`。
2. 正式上線試用回饋收集後，如需由 `Beta` 轉正，補齊全 18 語次要文案細修並執行 5 角色黑盒假人驗貨（Persona QA）。

## GitHub 發布紀錄（GH 發布員）
- **發布時間**：2026-12-26T18:52:30.278Z
- **GitHub 儲存庫**：https://github.com/peterkuo/time-tracker（Public，分支 `main`）
- **Pages 來源**：`main` 根目錄（`/`）
- **正式網址**：https://peterkuo.github.io/time-tracker/
- **發布版號**：v001
- **公關佇列**：已透過 `publish-app.mjs time-tracker --sync --queue` 投遞至 `webApps` 待合批收錄。

## Wave 2 修繕紀錄（v002，2026-12-27）
- 補齊全域 `[hidden] { display: none !important; }`，一舉修復全部 6 處 `LIVE_HIDDEN_BUG`（`#discardTimer`、`#panelProjects`、`#panelReport`、`#reportCustomDates`、`#entryDeleteBtn`、`#projectDeleteBtn`）。
- 驗收：`tools/prepare-preview.mjs`（v002＋`offline.html`）、`tools/verify.mjs`（19/19 PASS）、`stability-lint.mjs time-tracker`（0 error / 0 warn）、`stability-smoke.mjs time-tracker`（8/8 gates PASS）。
