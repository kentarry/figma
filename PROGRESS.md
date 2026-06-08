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

## 4. 尚未提交 / 待辦
- ⚠️ `public/js/visual-editor.js` 的「按住即拖曳」改寫**尚未 git commit**。請先 commit（見第 5 節），否則切換分支會遺失。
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
- 已修正的權威來源 = 本資料夾 `main` 分支 + 上述未提交的 visual-editor.js 變更。
