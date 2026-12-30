# 聖人傳記閱讀網站

共用閱讀介面與已確認發布內容的產物。網站不保存研究筆記、初稿或私人 Markdown；定稿唯一來源維持使用者指定的私人定稿庫。

## 檔案路線圖

| 任務 | 只需要查看 |
| --- | --- |
| 確認已發布與首頁書目 | `catalog.json`（slug、名稱、listed、閱讀分鐘、卡片） |
| 修改一位聖人的發布內容 | 私人定稿 Markdown、`books/<slug>.meta.json`，由工具產生 `books/<slug>.html` |
| 修改共用或單本朗讀發音 | `tts-pronunciation.js`（共用詞與按 slug 的專屬詞；正文不變） |
| 修改入口、導覽、書目載入與閱讀設定 | `assets/reader.js`，需要改標記或樣式時再讀 `index.html`、`assets/reader.css` |
| 修改離線閱讀 | `sw.js`、`assets/reader-offline.js`、`scripts/offline-manifest.mjs`、`tests/offline.mjs` |
| 修改書目篩選、跨書或單本搜尋 | `assets/reader-search.js`、`scripts/search-index.mjs` |
| 修改播放、中斷復原、朗讀跟隨、提要或筆記 | `assets/reader-book.js` 的相關區段 |
| 修改朗讀文字轉換、斷句與間隔 | `assets/reader-speech.js`、`tests/tts-pronunciation.test.cjs` |
| 查詢舊版網址 | `<slug>/index.html`（相容轉址） |

首頁只載入入口與搜尋程式。開書時並行下載該本及閱讀控制模組，畫面顯示書本時便可用第一次手勢直接播放。只有讀者主動使用跨書搜尋時才按需載入公開搜尋索引，選擇結果才載入該書正文。原本 `/?b=mesmin#mesmin`、`/#adelaide` 和 `/mesmin/` 等網址保留。書目外的已發布傳記仍可用單本網址閱讀。章節直達可使用 `/?b=dominic-silos#dominic-silos-c6` 或 `/dominic-silos/#dominic-silos-c6`。載入中斷時可用頁面上的「重試」。

## 離線閱讀

讀者成功開啟一本傳記後，網站才儲存該本的離線副本。首頁和跨書搜尋不會替讀者儲存其他正文。瀏覽器若清除或回收網站資料，需要再次連線開書。離線語音須有裝置上的可用聲音。

Service worker 將介面、書目與經版本核對的正文配對。新版下載完成後，關閉本站所有分頁再重新開啟即可切換。新版會回收舊介面與已換版正文的副本，保留內容相同的已讀書和本機設定、進度及筆記。修改介面、書目、正文或相容轉址後，執行 `node scripts/offline-manifest.mjs` 並一起提交清單。

## 更新既有單本

傳記正文以私人庫已核准的 Markdown 為準。記下核准時的 SHA-256，並在草稿工作目錄執行。

```sh
npm ci
node scripts/publish-one.mjs --slug dominic-silos --source /path/to/approved.md --approved-sha256 <核准稿SHA256>
```

預設預演會列出每個預計變更的檔案和前後雜湊。加 `--diff` 可查看文字差異。確認後可在相同命令加 `--write`，只寫本機候選檔。再執行 `npm run validate`、`npm test`，檢查 Git diff 後提交草稿供審核。正式發布需另行核准。

未列入正式書目的既有傳記會同時產出其獨立新版介面。舊章節錨點會保留。已複核的改寫段落若需要移轉筆記，可用 `--note-map /path/to/aliases.json` 提供「舊筆記鍵 → 新段落文字鍵」的 JSON 物件。舊鍵無對應、同文歧義或鍵衝突會中止。只應使用逐段核對的對應。

## 發布單本

必須先取得 使用者 對 Markdown 定稿及發布範圍的確認。不要把私人初稿、整個研究目錄或密鑰複製到公開 repo。既有 HTML 是衍生產物，不應與 Markdown 分頭改寫。

1. `npm ci`（僅建置與測試使用，不是網頁執行時依賴）。
2. 更新指定聖人 metadata（新書可從 `scripts/book-meta.template.json` 複製）。
3. 先預覽：`npm run render -- --source "<經確認的本機定稿 Markdown>" --meta "books/<slug>.meta.json"`。輸出到被忽略的 `build-preview/`；若摘要或朗讀替代文字未對應，工具回報並阻擋正式候選檔寫入。
4. 通過檢查後才加入 `--write`，只在本機生成目標書本、metadata、catalog 與必要舊網址檔案；不會自動推送。
5. `node scripts/offline-manifest.mjs`、`npm run validate`、`npm test`、`npm run test:browser`（需要本機 Chrome 或指定 CHROME_PATH）；使用分支/PR 驗證後再部署。
6. 新書預設只開放直接網址。**只有 使用者 確認加入正式書目後**，準備 metadata 的 card 欄位，再執行 `node scripts/set-listed.mjs <slug> --confirmed`，工具更新書目與相鄰導覽。不要自動加入首頁。

瀏覽器測試使用無聲語音模擬。實際聲音及可選語音取決於讀者裝置。測試預設使用 Chromium，也可在安裝 Playwright WebKit 後執行 `TEST_ENGINE=webkit npm run test:browser`。所有既有書本 HTML 遷移時保持逐字相同，未強制重新生成任何內容。路濟亞既有前情提要為空，驗證工具會提示；不擅自編寫。

### 首次建立未列預覽

```sh
node scripts/publish-one.mjs --new-preview --slug example --source /path/to/approved.md --approved-sha256 <核准稿SHA256> --meta /path/to/preview-meta.json
```

metadata 只填 `slug`、`listed: false`、`name`、`english`、`coverLines`（字串陣列）和 `recap`（以 `example-c1` 等章節 ID 為鍵）。先審核 dry-run，核對後同一命令加 `--write`，生成本機 `/example/` 預覽和對應索引。重名或路徑已存在時會中止。日後改稿使用既有傳記更新命令。

### 隔離單篇候選包

在草稿 checkout 內加 `--standalone-only` 預演未列傳記的獨立網址。沿用單篇更新參數；首次建立時再加 `--new-preview --meta …`。核對預演後加 `--write --package-dir /本機/新資料夾`，輸出資料夾須位於 checkout 之外且尚不存在。

從工具 checkout 核對及預演套用：

```sh
node scripts/install-standalone.mjs --package "$NEW_OUTPUT" --slug "$SLUG" --target "$SITE_CHECKOUT"
```

確認檔案差異後加 `--write`。工具核對全部 SHA-256、單篇白名單及目標書目，只寫入 `<slug>/`，並拒絕缺檔或無法確認身分的既有目錄。請在本機專用 checkout 使用，並只接受經審核工具生成的候選包；校驗清單用來查傳輸或儲存是否變動。核對 Git diff 後再依核准範圍處理公開更新。

Windows 請使用 Node.js 24。在 PowerShell 中將含空格或中文的路徑加上雙引號，例如 `--target "C:\工作區\聖人網站"`。候選包、輸出目錄的上層及目標 checkout 應使用實際路徑，工具會拒絕含符號連結或 junction 的路徑。
現行網站的 Windows checkout 建議使用 `git -c core.autocrlf=false clone https://github.com/leon3lai/saint-reader.git` 新建，以保留既有已發布離線檔案的校驗位元組。若舊 checkout 已將檔案轉成 CRLF，套用器會拒絕校驗不符的既有單篇。

## 六類發布關卡

Node 24 執行 `npm ci`，再執行 `npm exec -- playwright-core install chromium webkit`。本機用 `npm run test:release` 驗證預設引擎。PR 或手動執行 Validate reader 會分開跑 validate、單元測試、Windows 工具及 Chromium／WebKit。發布前核對相同提交全綠和實際畫面。

1. 手機與桌面。窄螢幕、大字、轉向、鍵盤焦點與觸控。
2. 書目、搜尋、章節與網址。正式卡片、獨立預覽、舊連結、精確跳轉。
3. 朗讀跟隨。長段、手動接管、返回、暫停和續播。
4. 設定、筆記與位置。重開後確認原設定、標記與進度。
5. 離線、重連與換版。已讀和未讀、更新失敗重試、多分頁互不打斷。
6. 實際操作與失敗提示。開書、開設定核對版本、播放、模擬無中文語音和播放失敗，檢視提示與反白。記錄實際走讀的畫面及未測項目，模擬語音無法驗證實機音質。
