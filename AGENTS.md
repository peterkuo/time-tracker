# time-tracker 專案規則

此為獨立的 GitHub Pages 靜態 Web App。先讀相鄰的 `../webapp-kit/AGENTS.md` 及其共用章節（`design.md`、`languages.md`、`legal.md`、`publishing.md`、`docs/TASTE.md`）。無法存取時，讀 [完整規則快照](docs/WEBAPP-RULES.md)。用繁體中文溝通。

- 每次施工先從共用庫執行 `node tools/audit.mjs changes time-tracker`（已登記時），再依序讀本專案 `README.md`、`docs/HANDOFF.md`、`docs/KNOWLEDGE.md`、`docs/RIGHTS.md` 與 Git 工作區狀態；預設嚴格隔離不讀其他專案。
- 版號使用小寫 `v` 加至少三位數（`version.js` 保持 `const RELEASE = 'v001';`）；試作期頁首顯示 `v001 · Beta`（署名 `by TaiOne` 為純文字、不可點擊，獨立於版號欄位）。
- 交付前必跑：`node tools/prepare-preview.mjs`、`node --test tools/verify.mjs`、以及共用庫 `stability-lint.mjs time-tracker` 與 `stability-smoke.mjs time-tracker`。

## 本專案特有需求與架構（Top 100 #093）

- **定位**：對標 Toggl Track / Clockify / Harvest 之 80/20 純淨工時紀錄器（免登入、無限專案、零廣告、零後端、3 秒即開）。
- **分類與地區**：屬 [languages.md](../webapp-kit/languages.md) 之 **(C) 可泛化全球工具**（不加硬地區標記 `data-region`）；依瀏覽器首選語系預設幣別（`zh-TW`→`TWD`、`ja`→`JPY`、歐語→`EUR`、其餘→`USD`），可於「？」偏好設定隨時切換。
- **核心模組**：
  - `store.js`：狀態結構（`schemaVersion: 1`）、`localStorage` 安全包裝（`try/catch` + 損毀降級）、本地化範例資料、計費進位（精確／5 分／15 分）、UTF-8 BOM CSV（含公式注入防護）、JSON 備份／還原校驗。
  - `app.js`：以 `startMs` 時間戳記計算經過時間（鎖屏、重整不失準）、即時 `document.title`、專案與紀錄 CRUD、Top Layer `popover="manual"` Toast 與 5 秒 Undo、列印／PDF 帳單對帳單、分享應用（依 R053 置於「？」頂端）。
- **更新與隔離**：瀏覽器自動查版；主畫面獨立安裝版手動按「檢查更新並安裝」，且 `canApplyUpdate()` 在計時進行中禁止自動重載。`offline.html` 固定版本、不連網（僅保留白名單內的回饋與公開清單外連）。
- **統計**：GoatCounter 端點 `https://taione.goatcounter.com/count`，固定路徑 `/time-tracker/`（僅正式站線上可見時送一次，排除本機與離線）。
- **新 App 首發解耦**：本機首次提交後交由常駐窗口「GH 發布員」單線建倉、啟用 Pages 與投遞 `directory-queue`。
