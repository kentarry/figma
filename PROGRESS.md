# 專案進度交接筆記（給下一個 session）

> 這是一個 Figma → HTML/CSS 切版工具（Node + Express + 瀏覽器端 ES modules）。
> 下面記錄目前狀態、已完成的修正、未完成事項、以及如何接續。

---

## ⭐⭐⭐ 最新交接（2026-06-09 下午場，請新 session 先讀「這段」，再往下讀）

> 這次 session 做了：(A) 查證「首頁/交付左上角計數器」與 figma 的差異 → **結論是切版正確、無需改**；(B) 修好**真 bug：編輯器一放大縮小就變黑視窗**；(C) 修好**真 bug：下載的 HTML 主畫面圖片全失效（#333 空框）**。B、C 兩個 commit 在分支 `fix/editor-zoom-black-screen`（未 push）。

### A. 計數器「些許差異」查證 → 切版其實一致（沒改任何程式）
- 使用者反映首頁、交付左上角「000000」計數器與 figma 有差異（模糊/大小不對）。
- 用三種**不依賴不穩定截圖**的方法查證：
  1. **切圖檔身分**：首頁計數器切圖的 S3 hash（`61f19e9d-2d09-4d74-b1fc-fe9eda3effa1`）= figma 該節點官方匯出，**逐位元組相同**。
  2. **像素疊合對齊**：把切版實際渲染座標下的計數器圖疊到 figma 完整匯出圖 → 首頁 mean **0.14**、交付 mean **0.24**（0–255），**無任何掃描列 >15**（連 1px 位移都沒有）。大小實測 295×100 = figma 295×100。
  3. 首頁全畫面逐格 diff：avg 12，差異最大格全在中央（熊/女孩/輪播），**左上角沒進榜**。
- **「疊影/模糊」的真相**：使用者開「設計稿對比」在 **43% 縮放**下看到疊影。把縮放切到 **100%（1:1）** 後**疊影完全消失、計數器清晰單一** → 證明是「半透明疊圖層 + 縮圖降採樣」的次像素假象，**不是切版偏移**（真偏移不會因縮放消失）。計數器切圖是 2x retina（590×200 放進 295×100），匯出 1:1 是清晰的。
- ⭐ **驗證鐵則**：用「設計稿對比」判斷疊影，**務必放大到 100%**（至少 55%+）；43% 的閃影是假象。

### B. 🔴 真 bug 修好：編輯器「放大縮小就變黑視窗」
- **症狀**：在視覺編輯器按放大/縮小（或拖縮放），預覽整片變黑。
- **根因**：編輯器顯示單一畫面靠對 root `.小遊戲` 加 `transform: translate(0,-{offsetY}px)`（首頁 -888、交付 -1776）+ 高度裁成 788 來聚焦。但生成 HTML 內含 **RWD scale-to-fit 腳本 `doScale`**（`public/js/code-generator.js` 約第 62 行，`responsive==='scale-fit'` 時注入），它監聽 `resize`，會把 `.小遊戲` 重設成 `transform: scale(1)` + **高度 7004（整疊 8 畫面）**。手動縮放 → iframe 重繪 → doScale 觸發 → 聚焦位移被清掉 → 聚焦畫面掉到視窗外 → 黑。編輯器原本只在「切換畫面」後用計時器重貼位移（`setScreenFigma` 的 reassert），**手動縮放沒有重貼**。
- **修法**（3 處、純新增、不碰匯出路徑）：
  1. `public/js/editor/screen-manager.js`：聚焦時把幾何存進 `this._activeFocus`（建構子初始化 null、`setScreenFigma` 開頭重置）；新增 **`reapplyFocus()`**——只重貼 translate + root/container 尺寸，**不重設縮放、不碰 `<iframe>` 元素尺寸**（碰了會再觸發 doScale）。未聚焦狀態（`__all__`）`_activeFocus=null` → no-op。
  2. `public/js/visual-editor.js` `setZoom()`：套用縮放後，用 `requestAnimationFrame + setTimeout(60/220ms)` 呼叫 `this._screenManager.reapplyFocus()`，趕在 doScale（async 於 resize）之後把焦點貼回去。
- **為何不直接移除 doScale**：匯出（`CodeSync.getModifiedCode`）是 clone iframe DOM，移除腳本會讓**匯出檔失去 RWD**。所以選「縮放後重貼焦點」，匯出路徑零改動。
- **驗證**（重載→重連→重轉新程式碼後）：
  - 首頁：縮放 60/80/100/120/90/43% → 每次 `homeY=0`、`translate(0,-888)`、高度 788、**全 ok**；80% 截圖實機確認不黑。
  - 交付：快速連續縮放 + 50/80/110/43% → 焦點 `translate(0,-1776)` 全程維持、無清空。
  - `__all__` 不受影響。
- ⚠️ **要重載+重連+重轉才會載到新程式碼**（改 ES module 後的慣例）。

### C. 🔴 真 bug 修好：下載的 HTML 主畫面圖片全失效（#333 空框）
- **症狀**：下載 HTML 獨立開啟，figma 圖（背景/角色/卡片）全變成深灰空框，只剩 CSS 按鈕（交付/MIN/MAX/確認/取消）正常。深灰空框 = `<img onerror>` 的 `#333` fallback（`code-generator.js` 約第 124 行）→ 圖片載入失敗。
- **根因**：ZIP 下載的 `collectImages`（`public/js/views/editor-view.js`，**兩處**：約第 273、1139 行）用 **貪婪 regex** `/<img[^>]+src=["']([^"']+)["']/gi` 掃圖。但每個 `<img>` 的 `onerror` 屬性裡含 `this.src='data:image/gif;base64,…'`，貪婪的 `[^>]+` 會回溯抓到那個 **onerror 裡的 `src='data:…'`**，而不是真正的 `src` 屬性 → figma `<img>` 圖**從沒被抓下來打包**，`rewriteImagePaths` 也沒改它的路徑 → 匯出 HTML 保留 `/api/figma/image-proxy` 相對網址 → 獨立開啟 404 → onerror → #333。（CSS `background-image` 那 47 張另用別的 regex，所以有打包，這也解釋了為何只有部分元素正常。）
- **修法**：兩處 regex 改成 `/<img[^>]*?\ssrc=["']([^"']+)["']/gi` —— **要求 `src` 前有空白**（`\ssrc=`），就只會match真正的 `src` 屬性，不會match `this.src`（前面是 `.`）。
- **驗證**：修後重轉，模擬匯出 → 收集到 **149 張** `<img>` figma 圖（修前 0）、抽樣 fetch 全 200 OK、rewrite 後 `<img src>` 殘留 proxy = **0**；用 runtime 渲染獨立匯出 → **150 張圖全載入、active 畫面=首頁、版面正常**。
- ⚠️ 附帶確認：編輯器聚焦樣式（`.小遊戲` 的 `transform:translate(-888)` / `height:788`）會被 CodeSync merge 進匯出 CSS，但**匯出 runtime（`interactiveRuntimeMarkup`）會覆蓋**（強制各畫面 `position:absolute;left:0;top:0`、只顯示 active、`fit()` 設 `transform:none`、root 尺寸設成主畫面 W×H）→ **不影響匯出版面**，無需處理。`stripEditorChrome` 也會移除編輯器注入的 `doScale` 腳本。

### D. 測試資料（同前）
- Token 會輪替，向使用者要；fileKey `u2LdiIVRUWermsjT6D0qe4`；CANVAS `14154:1795`（8 畫面）。首頁 frame `14154:3899`（canvas y888）、交付 `popup__main__change` `14154:3901`（y1776，內含 `兌換視窗`/`popup__main__swap` `14154:3914` 攤平對話框）。首頁計數器 node `I14154:3899;6007:2449`（x57,y52,295×100）。

---

## ⭐⭐ 最新交接（2026-06-09，請新 session 先讀「這段」，再讀下面 2026-06-08 段）

> 這次 session 做了「首頁/8 畫面與 figma 1:1 比對微調」＋「2 個互動 bug」。**全部 6 個 commit 已在 main**（`1503312`→`782b49a`），working tree 乾淨（只剩 scratch/ 未追蹤的舊比對圖）。

### A. 本次 session 已修好並驗證的問題（都在 main）
| # | 問題 | commit | 改的檔案 / 重點 |
|---|------|--------|------|
| 1 | 首頁「最大獎」輪播**下一張獎品沒露出**（figma 露出綠色超商禮券卡 $1000/7-11，切版被裁掉） | `1503312` | `editor/screen-manager.js` `fixFigmaOverlays` 末段：水平 filmstrip 若在「更寬且會裁切的祖先」內，解除其自身與同寬中間 wrapper 的 overflow，交由外層（game__award，x=421）裁切→自然露出 peek |
| 2 | 6 個 popup **背景沒暗化**（遮罩被前人改成全透明，露出整片亮遊戲；prize_big/prize_choose 最明顯） | `12dd11f` | `screen-manager.js` popup--bg 區塊：還原 figma 的 `rgba(0,0,0,0.8)` 黑遮罩（量測背景被暗到 ~20% 亮度），並把遮罩之後的彈窗內容兄弟抬到 z:201（遮罩 z:200） |
| 3 | **description 底部獎勵/機率表頭看不到**（5191px 對話框被拆解後重排得太高，把表推到 788 折線下） | `cf85f50` | `select-view.js`（convert 時補抓「比畫面高 1.5×」的 instance 攤平圖，scale 1）＋ `app.js` `_applyImageUrls`（把這種高對話框當**原子攤平圖**，不拆解） |
| 4 | **互動式預覽全黑** | `ca742e8` | `interactive-runtime.js` `fit()`：`root.style.transform='none'`（不是 `''`）。因為 getModifiedCode 把編輯器聚焦位移 `.小遊戲{transform:translate(0,-3552px)}` 烤進 CSS，清空 inline 反而讓 CSS 規則生效→整頁移出畫面 |
| 5 | 瀏覽導覽硬化（防 undo/redo 累積 click 監聽器→雙重導航） | `5c95914` | `visual-editor.js`：`_setupInteractions` 每個 document 只綁一次（守衛旗標）；nav 用 `stopImmediatePropagation` |
| 6 | **點說明彈窗本體（X 以外）→ 誤切到「交付」** | `782b49a` | 3 條路徑一起堵（見下 C 段，這是本次最棘手的） |

### B. 與 figma 的最終一致度（用「重建 DOM 合成 vs figma 匯出圖」逐 50px tile 比對，avgD 0–255）
- 首頁 / index：座標逐一吻合（0 缺 0 偏移）。
- 6 popup avgD：change 1、record 5、**description 48→2**、prize 1、**prize_big 239→3**、**prize_choose 218→2**。
- 殘留 avgD 1–5 = 文字抗鋸齒/重建邊緣的次像素雜訊，視覺像素一致。

### C. ⚠️ 最棘手的 bug #6（點彈窗本體誤切換）根因與三段修法
- 真因：瀏覽模式 click handler（`visual-editor.js` 約 1083 起）在現代 nav（`_resolvePopupNav` + per-button `onGenericBtn`）之後，**還會跑一段 world-cup 風格的「名稱樣式深度偵測」**（約 1160–1480）。其中「說明」偵測器（約 1452）**沒有 `isWorldCup` 守衛**，會收集祖先名稱鏈，只要含「說明」就 `_showQuestionPopup`。對話框 `活動說明` 名稱含「說明」→ 命中 → 跳到 `resolvedScreenNames.question`，而那個被**錯誤對應成 `popup__main__change`（交付）**。
- 還有兩條輔助路徑：遮罩原本 `pointer-events:none`（被 elementsFromPoint 排除）→ 點擊穿透到後面遊戲按鈕；`_resolvePopupNav` 會掃到遮罩後的按鈕。
- 三段修法（都在 `782b49a`）：
  1. `screen-manager.js` popup--bg：`el.style.pointerEvents='auto'`（遮罩變 modal backdrop，攔截點擊）。
  2. `visual-editor.js` `_resolvePopupNav`：掃描 elementsFromPoint 時，遇到名稱含 `popup--bg|遮罩|backdrop|dim|overlay` 就 `break`（不看遮罩後面）。
  3. `visual-editor.js` click handler：現代 nav 與 stage-dropdown 關閉之後，`if (!this.isWorldCup) return;`（公版不跑舊偵測器）。
- ⚠️ 已知但**未修**的小問題：`resolvedScreenNames.question` 被對應成 `popup__main__change`（應是 description）。本次用「公版直接 return」繞過，沒用到它，所以沒影響；但若日後 worldcup 路徑要用，這個對應要修（在 `ScreenManager` 的動態畫面名稱解析）。

### D. 🔧 給新 session 的可靠驗證寫法（重要！本次大量用到）
- **環境不穩**：`node server.js` 偶爾自己停（要 `preview_start` 重啟，port 會變）；`preview_screenshot` 對 srcdoc iframe 常抓到**舊幀/黑幀**（重試或改用 DOM 量測）。所以**最可靠是 `preview_eval` 讀 DOM 數值**。
- **驅動轉換流程**（reload 後重抓 ES module 必跑）：
  ```js
  document.getElementById('input-token').value='<FIGMA_TOKEN>';
  document.getElementById('input-figma-url').value='https://www.figma.com/design/u2LdiIVRUWermsjT6D0qe4/x?node-id=14154-1795';
  await window.app.connectView.handleConnect();              // ~6-9s
  window.app.state.selectedNodes=new Set(['14154:1795']);    // CANVAS=8 畫面（不要用單一 instance 14154:3899）
  await window.app.selectView.handleConvert();               // ~15-25s（reload 後較久）
  window.app.showView('view-editor');
  await window.app.visualEditor.setScreen('首頁');
  ```
  整段在一個 eval 內 `await` 會逾時（30s）——改成 promise 鏈 + `window.__step` 標記，外面用 `sleep` 再輪詢。
- **figma vs 切版「目視比對」用的技巧**（不靠不穩的截圖）：
  1. 抓 figma 匯出圖：`window.app.editorView.figmaApi.getImages(fileKey, nodeId, 'png', 1)` → `getImageProxyUrl` → `curl` 存檔。
  2. 重建切版合成：在 iframe 內遞迴走訪 `[data-screen]`，把每個 `<img>`／背景圖／背景色按 rect 與 CSS overflow 裁切畫到 canvas（注意 z-order≈DOM order）。
  3. 兩張畫到同尺寸 canvas，逐 50px tile 算 RGB 差，avgD>55 算差異格。
  4. 大圖傳出會超 token，會自動存到 tool-results 檔；用 `python -c "import base64..."` 解碼後 `Read`。
- **互動 bug 驗證**：用 `new MouseEvent('mousedown'/'mouseup'/'click', {clientX,clientY,...})` 在 `idoc.elementFromPoint()` 上派發**完整序列**；用 setScreen spy（包一次就好，別重複包→會累積假計數）查導航次數/堆疊。
- **測試資料**：fileKey `u2LdiIVRUWermsjT6D0qe4`；Token 會輪替，向使用者要；CANVAS node `14154:1795`（8 畫面：首頁/index/6 popup）。8 個 popup figma node id：change `14154:3901`、record `3915`、description `3928`、prize `3940`、prize_big `3953`、prize_choose `3966`；description 對話框 instance `14154:3939`（5191px 攤平）。

### E. 目前可繼續/待辦（可選）
- bug #6 的 `resolvedScreenNames.question` 誤對應 change（D/C 段）——目前繞過，未根治。
- 互動式預覽：可考慮在 getModifiedCode/匯出時就把編輯器聚焦 transform 清掉（目前靠 runtime `transform:none` 蓋過，已夠用）。
- popup 背景隔離：本次把遮罩設 `pointer-events:auto` 當 backdrop，**edit 模式**下要選遮罩後的遊戲元素得改用左側圖層樹（合理取捨）。
- description 以外的高對話框若日後出現，會自動套「攤平」邏輯（>1.5× 畫面高 + 有自己匯出圖）。

---

## ⭐ 最新交接（2026-06-08，請新 session 先讀這段）

> **2026-06-08 補記（最新）**：description 疊字**已修好並驗證**（見 A 表 #9、B 段）。
> 8 畫面全部驗證通過（0 破圖、0 殘留溢出），切版輸出與 figma 官方匯出圖比對一致。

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
| 9 | **description 彈窗文字疊字**（區段標題疊在規則清單上） | _本次_ | DOM 量測 topGap/bottomGap +1、figma 匯出圖 1:1 疊圖比對一致 |

使用者已用截圖確認：主畫面、交付彈窗、紀錄彈窗、計數器都**正確了**（黑色消失、露出遊戲、無重影、按鈕不蓋）。

### B. ✅ 已解決：「活動說明(description)」彈窗**文字疊字**
- 症狀：`popup__main__description` 裡「活動說明」「獎品內容:」兩個區段標題(h3) 疊在乾淨規則清單大圖上。
- **真正根因（與舊推測不同！）**：不是「標題位置錯」。是**清單大圖溢出容器**——
  figma 把整段規則壓平成一張 **418px 高**的圖 `cls__1__透過商城…`，但切版產的 flex 容器只有 312px，
  又因 `align-items:center` 讓圖**上下各溢出 53px**，撞到上方「活動說明」與下方「獎品內容:」標題。
  （舊筆記說的 5191px 高 instance 其實是切版把獎品表整段攤平的副作用；figma 官方匯出是 1400×788 乾淨彈窗。）
- **修法**（`public/js/editor/screen-manager.js` 的 `fixFigmaOverlays` 末段）：偵測「img 比其 flex 容器高」的病態切片，
  把它溢出的各層祖先撐高到圖高、改 `align-items:flex-start`，讓 flex 欄重排、上下標題自然讓開。
  - **自我侷限**：只在 `imgH > parent + 12px` 時觸發（正常切片不動）；**冪等**：撐開後 img==容器高，重跑不再觸發。
  - **驗證**：reload→重連→重轉（全新程式碼）後 description `topGap +1 / bottomGap +1`；8 畫面 0 破圖、0 殘留溢出；
    下載 figma frame 匯出圖（node `14154:3928`，1400×788）做 50% 1:1 疊圖比對，文字清晰單一無重影 → 一致。
- **切片像素一致性**：每張 `<img>` 都是直接抓 figma image-export（`/api/figma/image-proxy`），就是 figma 那張圖本身。
- ⚠️ 結構差異（不影響可視結果）：切版把獎品表攤平成高欄再裁切 788px；figma 是 788px 可捲動彈窗。終端畫面相同、DOM 結構不同。

### C. ⚠️ 重要環境限制與可靠驗證寫法
- **`preview_screenshot` 對 srcdoc iframe 的彈窗覆蓋層光柵化不穩**：常抓到空白幀（黑畫面）或切換載入轉圈，**重試 2~3 次**通常能拿到好的一張。主畫面/index 多半一次成功，彈窗較易黑。
- 因此**最可靠的驗證仍是 `preview_eval` 讀 DOM 數值**（位置/重疊/破圖/載入），截圖只當輔助佐證。
- **設計稿對比疊圖**（`#figma-overlay`，工具列「設計稿對比」鈕＋透明度滑桿）可做 1:1 比對：
  `editorView._updateFigmaOverlay(screen)` 載入該畫面 figma 匯出圖當背景，設 50% 看有無重影。**注意要 55%+ 縮放看**，28% 小縮放的模糊會誤判成重影。
- **驅動轉換流程的可靠寫法**（UI click 有時不觸發，改直接呼叫 handler）：
  ```js
  document.getElementById('input-token').value='<TOKEN>';
  document.getElementById('input-figma-url').value='https://www.figma.com/design/u2LdiIVRUWermsjT6D0qe4/x?node-id=14154-1795';
  await window.app.connectView.handleConnect();      // 等 ~6-9s，state.fileData 會有
  // ⚠️ 選對節點再轉！要 8 畫面就選 CANVAS 14154:1795，不要用單一 instance：
  window.app.state.selectedNodes = new Set(['14154:1795']);
  await window.app.selectView.handleConvert();        // 等 ~13-15s，state.parsedTree.children 應為 8
  window.app.showView('view-editor');
  await window.app.visualEditor.setScreen('popup__main__description');
  ```
- 注意：每次改了原始碼要 **reload 頁面**（`window.location.href='http://localhost:<port>/'`）讓瀏覽器重抓 ES module，再重跑連接+轉換。

### D. ✅ 本次已完成；後續可選
- description 疊字已修好（B 段）。**最終沒有用到 Claude in Chrome**——`preview_screenshot` 重試＋`preview_eval` DOM 量測＋figma 疊圖比對就足以精準定位與驗證。
- 若日後要再驗：照 C 段寫法跑，重點看 `topGap/bottomGap ≥ 0`、`0 破圖`、`0 殘留溢出`。

### E. 測試資料
- **fileKey** `u2LdiIVRUWermsjT6D0qe4`（檔名：w197411 20260325_競技麻將2_網頁活動_快樂兒童節 (Copy)）。
- **node-id 重要區別**：
  - `14154:1795` = CANVAS「活動頁/小遊戲」→ 轉出**完整 8 畫面**（首頁/index/6 個 popup__main__*）。**要驗證全部就用這個。**
  - `14154:3899` = 單一「首頁」instance（1400×788）→ 只轉出遊戲主畫面（13 圖）。使用者給的 URL 是這個，但**不含彈窗**。
- Token 會輪替，向使用者要當前有效的。本次用的是 `<FIGMA_TOKEN_REDACTED>`。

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
