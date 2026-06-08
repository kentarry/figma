# 專案進度交接筆記（給下一個 session）

> 這是一個 Figma → HTML/CSS 切版工具（Node + Express + 瀏覽器端 ES modules）。
> 下面記錄目前狀態、已完成的修正、未完成事項、以及如何接續。

## 0. 開新 session 第一件事
1. 在**工作資料夾**開啟：`C:\Users\raylee\Desktop\245572【AI開發】設計稿切版研究`
2. 確認在 `main` 分支：`git branch --show-current`（應為 `main`，**不要 detached HEAD**）。
   - 若變成 detached（程式碼看起來變舊），執行 `git checkout main` 即可還原全部修正。
3. 請新 session 先讀這個檔（PROGRESS.md）。

## 1. 啟動方式
- 啟動伺服器：`node server.js`（預設埠 3000，被佔用會自動換埠）。
- 工具流程：連接 Figma Token → 貼檔案連結 → 選節點 → 轉換 → 視覺編輯器。
- ⚠️ 本地模式（「使用本地設計稿 / ingame」）已**整個移除**（2026-06-08）。工具現在**只走 Figma 流程**。`ingame/` 資料夾、`ingame-routes.js`、所有 `/api/local/*` 路由與 `isLocalMode`/`localFiles` 相關前端程式碼都已刪除。詳見第 4 節。

### 測試用 Figma 資料（本專案範例）
- Token：`<FIGMA_TOKEN_REDACTED>`
- fileKey：`u2LdiIVRUWermsjT6D0qe4`
- 首頁所在 CANVAS node-id：`14154:1795`（含 8 個畫面：首頁/index/6 個 popup__main__*）

## 2. 目前採用的策略：切片模式（物件可編輯）
- 每個 Figma 物件 = 獨立切圖元素，可在編輯模式選取/拖曳/縮放，且同步寫回 CSS、下載反映。
- 與「整螢幕攤平（像素級等同 Figma）」是互斥取捨；使用者已選「切片模式」。

## 3. 已完成的修正（都在 main 分支）
- **切片重組**：`app.js _applyImageUrls` 改為 layout-container vs atomic-asset 切片；新增 `_subtreeHasSlice`。
- **畫面標記**：top-level 畫面標 `node._isScreen` → `code-generator.js` 輸出 `data-screen`（互動 runtime 用）。
- **畫面裁切/捲動**：畫面 `overflow-x:hidden; overflow-y:auto`（超高彈窗可捲動、不外溢黑條）。
- **輪播修正**：`_applyAbsolutePositions` 偵測 filmstrip（swiper）裁切；但**畫面本身不套用**（`!node._isScreen`）。
- **互動 runtime**（新檔 `public/js/interactive-runtime.js`）：匯出檔自帶按鈕→彈窗連動（命名+同義字）、close 關閉、CSS `zoom` 縮放（手機/電腦清晰）、`stripEditorChrome`（移除編輯器注入的 .popup/.ingame__popup--bg/script，避免 NT$/活動內容 黑條外洩）、`stripRwdScript`。
- **匯出**（`editor-view.js`）：下載 ZIP 內嵌 CSS + runtime；「儲存」在 Figma 模式 = 匯出 ZIP；工具列「▶ 互動預覽」開新分頁；下拉選單列出全部畫面（treeIsPage）。
- **編輯器**（`visual-editor.js`）：瀏覽模式 generic 按鈕→彈窗導覽（`_resolvePopupNav`/`_navByButtonName` + `_attachDirectHandlers` 非 worldcup 分支）；`setZoom` 改用 CSS `zoom`（清晰）；編輯模式畫面不裁切（`body.editor-edit-mode [data-screen]{overflow:visible}`）；**按住即拖曳**（任何物件含按鈕，5px 門檻；尚未提交，見下）。
- **server.js**：`PORT = process.env.PORT || 3000`。

## 4. 已提交 / 待辦
- ✅ `public/js/visual-editor.js` 的「按住即拖曳」改寫**已 commit**（`3f72031`，2026-06-08）。
  - 已實機驗證（本地 demo 編輯器，合成滑鼠事件）：
    - 按鈕 `btn_tip` 按住移動 >5px → 即選取並拖曳 25px（修正前按鈕完全不可拖）。
    - <5px 抖動的純點擊 → 只選取、不誤移（5px 門檻有效）。
    - input 欄位按下 → 不武裝拖曳、保留打字；仍可選取。
- ✅ 已**移除整個本地模式**（2026-06-08）。原「全選轉換」bug 連同 `handleLocalConvert` 一併刪除，不再相關。
  - 刪除清單：`ingame/` 資料夾（52MB）、`ingame-routes.js`（含 `/api/local/*`、`/ingame-assets` static、`/Action` fallback）、server.js 的 mount 與 `csrfProtection`、`isLocalMode`/`localImagesMap`/`localFiles`/`activeFilePath` 相關前端碼、`loadLocalImagesList`/`handleLocalDemo`/`handleLocalConvert`/`_saveToServer`/`_ensureBackup`/`_restoreFromBackup`、連接頁「使用本地設計稿」按鈕、工具列「還原檔案」鈕、編輯器多檔切換器。
  - 行為改變：編輯器「立即儲存」與 Ctrl+S 現在 = 匯出 ZIP（Figma 模式無地端檔可寫）。
  - 已實機驗證 Figma 全流程：填入測試 Token+檔案連結 → 連接成功 → 選節點 `14154:1795` → 轉換（呼叫 `/api/figma/convert-nodes`、大量 image-proxy）→ 進編輯器，產出 104KB HTML、無 console error。
- ✅ 已修 bug：彈窗「重複文字/重影」（2026-06-08）。**真正主因是 commit `902dd46`**。
  - ★ 真正原因（`902dd46`）：每個切圖 `<img>` 同時被畫兩次——`app.js _applyImageUrls` 對同一節點**同時設了 `node.imageUrl`（→`<img src>`）和 `node.styles['background-image']`（同一張切片）**。code-generator 產出 `<img src=切片>` 時，class CSS 仍帶 `background-image:url(同一切片)` + `background-size:cover` 置中 → 同一張圖被畫兩次（`<img>` 內容一份、CSS 背景一份），兩者縮放/位置略不同 → 偏移重影。因為**每張切圖都這樣**，所以「每張圖片都有此情況」。
    - 修法：[code-generator.js](public/js/code-generator.js) 產 `<img>`（且有 `node.imageUrl`）時，從 class CSS 移除 `background-image`/`background`/`background-size`/`background-position`/`background-repeat`；`src` 為唯一來源。非 img（按鈕/div）保留背景。
    - 已驗證（重轉後）：205 個 `<img>` 中 **0 個**還帶背景（原本 100% 都有）、**0 個**變成 placeholder（沒畫面被清空）、沒有任何圖片 id 被 2 個以上元素重複渲染。
    - ⚠️ 環境限制：preview_screenshot 在這些大量 figma 圖的頁面會逾時，無法截圖，故以 DOM/CSS 結構驗證（本案足以確認，因重影就是 `<img src=X>`＋`background:url(X)` 同元素，現已測得 0）。
  - ✅ 後續修正（`a5f7bb2`）：上面移除 `<img>` 背景後，`visual-editor.js _hideImagePlaceholders()` 第 3 段把切圖 `<img>` 當成空 placeholder 隱藏了（它只檢查「有沒有背景圖／有沒有 img 子元素」，沒考慮元素**本身就是有效 `<img src>`**），導致左側「最大獎」面板＋「000000」計數器消失。修法：該元素若本身是帶真實 src 的 `<img>` 就保留。已驗證重轉後：0/205 img 帶背景、img_left_bg 17/17＋img_prize_display 8/8＋計數器都可見且圖片載入成功。
  - 附帶修正（`bd2c39d`）：`interactive-runtime.js` 開彈窗時主畫面沒隱藏，導致兩張整螢幕同時 active（`openPopup→closeAll` 只關其他彈窗）。已改成開彈窗 `hideMains()`、關閉 `showMain()`。這是另一個合理修正，但**不是**重影主因。
- ⚠️ 待辦（移除本地模式的殘留）：`public/js/visual-editor.js` 仍在編輯器預覽 iframe 注入 3 個 `/ingame-assets/style/css/*.css`（master_v2/style/game_view），以及 betpage 國旗圖 `/ingame-assets/images/...`。這些屬於 **world-cup demo 外掛**（`public/js/plugins/demos/world-cup/`）的專案專屬主題，不是本地模式；`/ingame-assets` 路由已刪故會 404（不影響核心轉換，但每次預覽多 3 個 404）。要徹底清除需動到 world-cup 外掛，屬另一個決定。
- 待辦/可選：
  1. 「容器縮放時子切圖不等比縮放」——切片模式本質限制，若要可考慮 transform 縮放容器。
  2. 「逐畫面可選 攤平/切片」切換鈕（讓需要像素級等同 Figma 的畫面用攤平）。
  3. 互動連動同義字字典擴充（其他公版命名差異大時）。
  4. 彈窗捲軸美化、文字內容無法當文字編輯（切圖本質）。

## 5. 重要：避免再次遺失
- 本 session 曾因 **detached HEAD** 導致工作目錄看似回到舊版（其實修正都已在 `main`，`git checkout main` 即還原）。
- 養成習慣：有進度就 `git add -A && git commit`。
- 另一份同步副本（純檔案，無需 git）：`C:\Users\raylee\Downloads\claude\claude`（已同步 12 個修正檔）。

## 6. 對照來源
- 已修正的權威來源 = 本資料夾 `main` 分支（含 commit `3f72031`）。
