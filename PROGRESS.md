# 專案進度交接筆記（給下一個 session）

> 這是一個 Figma → HTML/CSS 切版工具（Node + Express + 瀏覽器端 ES modules）。
> 下面記錄目前狀態、已完成的修正、未完成事項、以及如何接續。

---

## ⭐ 最新交接（2026-06-08，請新 session 先讀這段）

### A. 這次 session 已修好並驗證的問題（都已 commit 到 main）
| # | 問題 | commit | 驗證方式 |
|---|------|--------|---------|
| 1 | 「按住即拖曳」單一手勢（按鈕也能拖） | `3f72031` | 合成事件實測 |
| 2 | **整個移除本地(ingame)模式**，工具只走 Figma | `5991276` | 實機 Figma 全流程 |
| 3 | 彈窗文字**重影/ghosting**（同一切圖被 `<img src>`＋同圖 `background-image` 畫兩次） | `902dd46` | DOM：205 張 img 皆 0 背景 |
| 4 | `_hideImagePlaceholders` 把真實 `<img>` 切片誤判隱藏（左側面板/計數器消失） | `a5f7bb2` | DOM：面板/計數器可見且載入 |
| 5 | 移除注入的**假示範彈窗**（擲骰子/競技麻將範本），改顯示真 figma 彈窗 | `435fa86` | DOM：0 假彈窗、點說明導向真 frame |
| 6 | 彈窗**交付按鈕浮在對話框上**（按鈕 z50 > 對話框 z1） | `5385a60` | DOM：遮罩 z200 在按鈕之上 |
| 7 | 彈窗**捲軸 + 黑色溢出**（5191px 對話框被 overflow-y:auto 捲動） | `5449795` | DOM：screen overflow hidden、無捲軸 |
| 8 | 彈窗**整片黑色背景**（0.8 黑遮罩蓋住遊戲） | `2843b20` | DOM：遮罩透明、ingamebg 露出 |

使用者已用截圖確認：主畫面、交付彈窗、紀錄彈窗、計數器都**正確了**（黑色消失、露出遊戲、無重影、按鈕不蓋）。

### B. ⚠️ 唯一剩下的問題：「活動說明(description)」彈窗內部**文字疊字**
- 症狀：`popup__main__description` 彈窗裡，「活動說明」區段標籤(h3, y284) 跟乾淨的清單大圖「1.透過商城...」(y277) **疊在一起**。
- 根因（已查清）：figma 的「活動說明」是個**病態的 5191px 高 instance**。乾淨清單被壓平成一張圖（緊湊、正確），但結構化的區段標題/內容被切片**散佈在 0~5191px**（h3 在 y3509、y4816…），其中「活動說明」標籤剛好落在清單圖正上方 → 疊字。
- 為何難修：**標籤和清單都需要**，是「位置疊到」不是「重複可刪」；要重新定位，但**盲改無法驗證**、且風險波及已修好的 7 個畫面。
- 兩條務實路線：
  - **(手動)** 進編輯模式把「活動說明」標籤往上拖一點即可（拖曳功能就是 #1 修好的）。
  - **(Claude in Chrome)** 連使用者瀏覽器、看著精準定位再驗證（使用者已選這條，見 D 節）。

### C. ⚠️ 重要環境限制
- 本 session 的 **`preview_*` 截圖工具完全壞掉**（連純 `<h1>` 頁面 `preview_screenshot` 都逾時）。所以所有驗證都改用 **`preview_eval` 讀 DOM 數值** + **下載切片 PNG 用 Read 工具看圖**。
- 但 `preview_eval` 可正常用、`preview_start` 可起伺服器。**驅動轉換流程的可靠寫法**（UI click 有時不觸發，改用直接呼叫）：
  ```js
  // 連接（直接呼叫 handler，避免 button click 不觸發）
  document.getElementById('input-token').value='<FIGMA_TOKEN_REDACTED>';
  document.getElementById('input-figma-url').value='https://www.figma.com/design/u2LdiIVRUWermsjT6D0qe4/Test?node-id=14154-1795';
  await window.app.connectView.handleConnect();      // 等 ~6-9s，state.fileData 會有
  window.app.selectView.handleConvert();             // 等 ~13-15s（圖已快取），state.parsedTree 會有
  window.app.showView('view-editor');
  // 切到某畫面： window.app.visualEditor.setScreen('popup__main__description')
  ```
- 注意：每次改了原始碼要 **reload 頁面**（`window.location.href='http://localhost:<port>/'`）讓瀏覽器重抓 ES module，再重跑連接+轉換。

### D. 下一步：使用者選擇用 **Claude in Chrome** 接續修「活動說明」疊字
- 目前 `mcp__Claude_in_Chrome__list_connected_browsers` 回傳空陣列（**尚未連線**）。
- 新 session 要做：請使用者在 Chrome 裝「Claude in Chrome」擴充、用同一帳號登入、開啟切版工具分頁並授權該分頁 → 再 `list_connected_browsers` → `select_browser` → 用 `computer`(screenshot) 實際看畫面、精準修「活動說明」標籤位置、看著驗證。
- 若連不上，退而求其次走 B 節的「手動拖曳」。

### E. 測試資料（同下方第 1 節）
Token `<FIGMA_TOKEN_REDACTED>`、fileKey `u2LdiIVRUWermsjT6D0qe4`、node-id `14154:1795`（CANVAS「小遊戲」，含 8 畫面：首頁/index/6 個 popup__main__*）。**選節點只選葉節點或直接用 node-id 自動選**即可轉換。

---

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
