# 聖人傳記閱讀網站

共用閱讀介面與已確認發布內容的產物。網站不保存研究筆記、初稿或私人 Markdown；定稿唯一來源維持使用者指定的私人定稿庫。

## 檔案路線圖

| 任務 | 只需要查看 |
| --- | --- |
| 確認已發布與首頁書目 | `catalog.json`（slug、名稱、listed、閱讀分鐘、卡片） |
| 修改一位聖人的發布內容 | 私人定稿 Markdown、`books/<slug>.meta.json`，由工具產生 `books/<slug>.html` |
| 修改共用或單本朗讀發音 | `tts-pronunciation.js`（共用詞與按 slug 的專屬詞；正文不變） |
| 修改入口、導覽、書目載入與閱讀設定 | `assets/reader.js`，需要改標記或樣式時再讀 `index.html`、`assets/reader.css` |
| 修改書目篩選、跨書或單本搜尋 | `assets/reader-search.js` |
| 修改播放、中斷復原、朗讀跟隨、提要或筆記 | `assets/reader-book.js` 的相關區段 |
| 修改朗讀文字轉換、斷句與間隔 | `assets/reader-speech.js`、`tests/tts-pronunciation.test.cjs` |
| 查詢舊版網址 | `<slug>/index.html`（相容轉址） |

首頁只載入入口與搜尋程式。開書時並行下載該本及閱讀控制模組，畫面顯示書本時便可用第一次手勢直接播放。只有讀者主動使用跨書搜尋時才按需載入首頁書目中的傳記。原本 `/?b=mesmin#mesmin`、`/#adelaide` 和 `/mesmin/` 等網址保留。書目外的已發布傳記仍可用單本網址閱讀。章節直達可使用 `/?b=dominic-silos#dominic-silos-c6` 或 `/dominic-silos/#dominic-silos-c6`。載入中斷時可用頁面上的「重試」。

## 發布單本

必須先取得 使用者 對 Markdown 定稿及發布範圍的確認。不要把私人初稿、整個研究目錄或密鑰複製到公開 repo。既有 HTML 是衍生產物，不應與 Markdown 分頭改寫。

1. `npm ci`（僅建置與測試使用，不是網頁執行時依賴）。
2. 更新指定聖人 metadata（新書可從 `scripts/book-meta.template.json` 複製）。
3. 先預覽：`npm run render -- --source "<經確認的本機定稿 Markdown>" --meta "books/<slug>.meta.json"`。輸出到被忽略的 `build-preview/`；若摘要或朗讀替代文字未對應，工具回報並阻擋正式候選檔寫入。
4. 通過檢查後才加入 `--write`，只在本機生成目標書本、metadata、catalog 與必要舊網址檔案；不會自動推送。
5. `npm run validate`、`npm test`、`npm run test:browser`（需要本機 Chrome 或指定 CHROME_PATH）；使用分支/PR 驗證後再部署。
6. 新書預設只開放直接網址。**只有 使用者 確認加入正式書目後**，準備 metadata 的 card 欄位，再執行 `node scripts/set-listed.mjs <slug> --confirmed`，工具更新書目與相鄰導覽。不要自動加入首頁。

瀏覽器測試使用無聲語音模擬。實際聲音及可選語音取決於讀者裝置。測試預設使用 Chromium，也可在安裝 Playwright WebKit 後執行 `TEST_ENGINE=webkit npm run test:browser`。所有既有書本 HTML 遷移時保持逐字相同，未強制重新生成任何內容。路濟亞既有前情提要為空，驗證工具會提示；不擅自編寫。
