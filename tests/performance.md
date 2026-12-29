# 閱讀網站拆檔效能量測

以下保留第一次改版審查的本機量測。三版分別取自公開閱讀網站的以下提交。

| 版本 | Git 提交 |
| --- | --- |
| 正式單檔版 | `11cea4d368434e1e0655f5ceb5b011116c0ddba5` |
| 原拆檔草稿 | `0dabe80523b0bc2b9c66592bfa423935b468f89b` |
| 第一輪優化稿 | `8e78fde6c033c011a5ce831e01dea1f0ef28ed76` |

## 重跑

從目前草稿根目錄執行，三個工作目錄放在儲存庫外。

```sh
npm ci
npm exec -- playwright-core install chromium --only-shell
git worktree add --detach ../reader-perf-main 11cea4d368434e1e0655f5ceb5b011116c0ddba5
git worktree add --detach ../reader-perf-draft 0dabe80523b0bc2b9c66592bfa423935b468f89b
git worktree add --detach ../reader-perf-revised 8e78fde6c033c011a5ce831e01dea1f0ef28ed76
node tests/performance.mjs ../reader-perf-main ../reader-perf-draft ../reader-perf-revised
```

原量測使用 Node 24.24.0 與 Chromium Headless Shell 161.0.8219.4。可用 `CHROME_PATH` 指向相同的本機瀏覽器。預設量測七輪，每輪交替三版順序。每次用新的瀏覽器情境，以 390 × 844 像素從本機伺服器開首頁，並另外透過 `?b=mesmin` 直達單本。

伺服器只綁定 `127.0.0.1`。可壓縮回應先以 Node gzip 處理，再按每項回應 75 ms 加每 160 gzip 位元組 1 ms 延遲傳回。Google Fonts 樣式回應模擬 280 ms 後回傳空 CSS，其他外部請求會中止。這組數字是統一條件下的本機比較，實際裝置、網路和 CDN 的時間會不同。

`ready` 是從導覽起點到文件已解析且第一張書卡或目標書本已出現的毫秒數中位數。`total`、`gzip` 是本機伺服器在該次載入觀察到的回應本文位元組數中位數。`firstPaint` 和 `catalogStart` 分別是瀏覽器量到的首次內容繪製和書目請求起始時間。`samples` 保留七次 `ready` 觀測值，依量測順序排列。

## 原始輸出

[三版 JSONL 結果](performance-baseline.jsonl) 保留六組原始輸出列及七次可用時間。首頁可用時間中位數是 3,909、1,224、619 ms，直達單本是 2,437、2,498、1,345 ms。首頁 gzip 回應本文是 201,119、43,586、44,567 位元組。
