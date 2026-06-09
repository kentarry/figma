import { HistoryManager } from './editor/history-manager.js';
import { DragManager } from './editor/drag-manager.js';
import { LayerPicker } from './editor/layer-picker.js';
import { CodeSync } from './editor/code-sync.js';
import { ScreenManager } from './editor/screen-manager.js';
import { WorldCupScreens } from './plugins/demos/world-cup/screens.js';

export class VisualEditor {
  constructor(container) {
    this.container = container;
    this.iframe = document.getElementById('preview-iframe');
    this.currentHtml = '';
    this.currentCss = '';
    this.selectedSelector = null;
    this.zoom = 100;
    this.onSelectElement = null;
    this.onPropertyChange = null;
    this.onContentChange = null;
    this.onLoad = null;

    // Drag & resize manager
    this._dragManager = new DragManager();
    this._dragManager.onContentChange = () => { if (this.onContentChange) this.onContentChange(); };
    this._dragManager.onSelectElement = (el) => this.selectElement(el);

    this.activeScope = 'class';
    this.editMode = false;
    // Screen manager (generic Figma screen switching)
    this._screenManager = new ScreenManager();
    this.currentScreen = 'main';

    // Undo/Redo history
    this._history = new HistoryManager(50);

    // Device preset
    this.currentDevice = { name: 'WIN 桌面', width: 1280, height: 720 };

    // Image error tracking
    this._imageErrors = [];

    // Layer picker
    this._layerPicker = new LayerPicker();
    this._layerPicker.onSelectElement = (el) => this.selectElement(el);
  }

  /** Backward-compatible proxy – existing code reads/writes this.resolvedScreenNames transparently */
  get resolvedScreenNames() {
    return this._screenManager.resolvedScreenNames;
  }
  set resolvedScreenNames(val) {
    this._screenManager.resolvedScreenNames = val;
  }

  loadCode(html, css) {
    this.currentHtml = html;
    this.currentCss = css;

    // Reset screen-switch state for the fresh document (no mask on first paint).
    this._screenInitialized = false;
    this._lastShownScreen = null;
    this._hideSwitchMask();

    const isFigmaMode = !html.includes('ingame__container');
    this.isFigmaMode = isFigmaMode;
    this.isWorldCup = false;
    const isWorldCup = this.isWorldCup;

    let rulesTitle = '活動規則說明';
    let rulesContentHTML = '';
    let recordTitle = '歷史紀錄';
    let recordContentHTML = '';
    let storeTitle = '快速儲值';
    let storeContentHTML = '';

    if (isFigmaMode && !isWorldCup) {
      const projectName = window.app?.state?.fileData?.name || '';
      let cleanName = projectName.replace(/w\d+\s*/gi, '') // Remove w200053
                                 .replace(/\[[^\]]+\]\s*/g, '') // Remove [明星3缺1]
                                 .replace(/\d{4}\s*/g, '') // Remove 0422
                                 .replace(/\(ingame\)/gi, '') // Remove (ingame)
                                 .replace(/-Copy-/gi, '')
                                 .trim();
      if (!cleanName) cleanName = '活動遊戲';

      this.cleanProjectName = cleanName;
      rulesTitle = cleanName;
      rulesContentHTML = `
        <h3>活動時間</h3>
        <div class="part">
          <p>2026/06/01(一)12:00 ～ 2026/06/30(二)12:00止</p>
        </div>
        <h3>活動內容</h3>
        <div class="part">
          <ol class="list list-asterisk">
            <li>於活動期間內參與指定遊戲或消費，即可獲得活動道具。</li>
            <li>使用活動道具進行前進或抽獎，有機會獲得豐厚獎勵與金幣！</li>
            <li>每次操作將會消耗對應數量的道具。</li>
            <li>活動關卡及獎勵會根據活動進度而有所調整，請以實際遊戲內顯示為準。</li>
            <li>明星3缺1與滿貫大亨擁有活動最終解釋權。</li>
            <li>主辦方保有修改、暫停、取消及最終解釋本活動之權利。</li>
          </ol>
        </div>
      `;

      recordTitle = '歷史紀錄';
      recordContentHTML = `
        <table class="table table-full" style="width:100%; border-collapse: collapse; margin-top:10px;">
          <thead>
            <tr style="border-bottom: 2px solid rgba(255,255,255,0.2); text-align: left; height: 35px;">
              <th>時間</th>
              <th>動作</th>
              <th>消耗</th>
              <th>獲得獎勵</th>
            </tr>
          </thead>
          <tbody>
            <tr style="border-bottom: 1px solid rgba(255,255,255,0.1); height: 40px;">
              <td>2026/06/01 12:00</td>
              <td>擲骰子 1次</td>
              <td>300 點</td>
              <td><span style="color:#FFEA00;font-weight:600">金幣 x1,000</span></td>
            </tr>
            <tr style="border-bottom: 1px solid rgba(255,255,255,0.1); height: 40px;">
              <td>2026/06/01 12:05</td>
              <td>擲骰子 1次</td>
              <td>300 點</td>
              <td><span style="color:#FFEA00;font-weight:600">鑽石 x10</span></td>
            </tr>
            <tr style="border-bottom: 1px solid rgba(255,255,255,0.1); height: 40px;">
              <td>2026/06/01 12:10</td>
              <td>擲骰子 全部</td>
              <td>3,000 點</td>
              <td><span style="color:#FFEA00;font-weight:600">金幣 x15,000</span></td>
            </tr>
          </tbody>
        </table>
      `;

      storeTitle = '快速儲值';
      storeContentHTML = `
        <div style="display:flex; flex-direction:column; gap:12px; margin-top:15px;">
          <div style="display:flex; justify-content:space-between; align-items:center; background:rgba(255,255,255,0.05); padding:12px 20px; border-radius:8px; border:1px solid rgba(255,255,255,0.1);">
            <div>
              <div style="font-weight:bold; font-size:1.1em; color:#fff;">金幣禮包 A</div>
              <div style="font-size:0.9em; color:#aaa;">獲得 10,000 金幣</div>
            </div>
            <button style="background:#FFEA00; border:none; color:#000; font-weight:bold; padding:8px 16px; border-radius:6px; cursor:pointer;">NT$ 30</button>
          </div>
          <div style="display:flex; justify-content:space-between; align-items:center; background:rgba(255,255,255,0.05); padding:12px 20px; border-radius:8px; border:1px solid rgba(255,255,255,0.1);">
            <div>
              <div style="font-weight:bold; font-size:1.1em; color:#fff;">金幣禮包 B</div>
              <div style="font-size:0.9em; color:#aaa;">獲得 50,000 金幣</div>
            </div>
            <button style="background:#FFEA00; border:none; color:#000; font-weight:bold; padding:8px 16px; border-radius:6px; cursor:pointer;">NT$ 150</button>
          </div>
          <div style="display:flex; justify-content:space-between; align-items:center; background:rgba(255,255,255,0.05); padding:12px 20px; border-radius:8px; border:1px solid rgba(255,255,255,0.1);">
            <div>
              <div style="font-weight:bold; font-size:1.1em; color:#fff;">超級大鑽石包</div>
              <div style="font-size:0.9em; color:#aaa;">獲得 1,000 鑽石</div>
            </div>
            <button style="background:#FFEA00; border:none; color:#000; font-weight:bold; padding:8px 16px; border-radius:6px; cursor:pointer;">NT$ 300</button>
          </div>
        </div>
      `;
    }

    const figmaStylesheets = isFigmaMode ? `
<link rel="stylesheet" href="/ingame-assets/style/css/master_v2.css" />
<link rel="stylesheet" href="/ingame-assets/style/css/style.css" />
<link rel="stylesheet" href="/ingame-assets/style/css/game_view.css" />
` : '';

    const doc = `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<script>
// Early broken image fallback capture to prevent default broken image icon
document.addEventListener('error', function(e) {
  if (e.target.tagName === 'IMG') {
    e.target.onerror = null;
    e.target.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
    e.target.style.background = '#333';
    e.target.style.objectFit = 'contain';
  }
}, true);
</script>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Chiron+GoRound+TC:wght@200..900&family=Noto+Sans+TC:wght@100..900&family=Noto+Sans:ital,wght@0,100..900;1,100..900&display=swap">
<link rel="stylesheet" href="https://unpkg.com/swiper@8/swiper-bundle.min.css" />
<style>
${css}

${isFigmaMode ? `
/* Popups fix for Figma mode */
html, body {
  width: 100% !important;
  height: 100% !important;
  margin: 0 !important;
  padding: 0 !important;
  overflow: hidden !important;
}
.ingame__popup--bg,
.popup {
  visibility: hidden;
  opacity: 0;
  transition: opacity 0.25s, visibility 0.25s;
}
.ingame__popup--bg.show {
  visibility: visible !important;
  opacity: 1 !important;
}
.popup.show {
  visibility: visible !important;
  opacity: 1 !important;
}
.popup__main {
  display: none;
}
.popup__main.show {
  visibility: visible !important;
  display: block !important;
  opacity: 1 !important;
}
.popup-base {
  z-index: 1000 !important;
}
.popup {
  top: 0 !important;
  left: 0 !important;
  width: 100% !important;
  height: 100% !important;
  position: absolute !important;
  z-index: 999 !important;
  overflow: hidden !important;
}
.ingame__popup--bg {
  position: absolute !important;
  top: 0 !important;
  left: 0 !important;
  width: 100% !important;
  height: 100% !important;
  z-index: 998 !important;
  background: rgba(0,0,0,0.6) !important;
}
` : ''}

/* ── Editor overlay styles ── */
/* In edit mode, screens must NOT clip — otherwise dragging/resizing an object past
   the frame edge would hide it, feeling like a restriction. This rule lives only in
   the editor overlay stylesheet (never exported), so the export still clips popups. */
body.editor-edit-mode [data-screen] { overflow: visible !important; }
[data-editor-hover] {
  outline: 2px solid rgba(88, 166, 255, 0.6) !important;
  outline-offset: 1px;
  cursor: pointer;
}
[data-editor-selected] {
  outline: 2px solid #58a6ff !important;
  outline-offset: 1px;
  box-shadow: 0 0 0 4px rgba(88, 166, 255, 0.15) !important;
  cursor: move !important;
}
[data-editor-dragging] {
  opacity: 0.85 !important;
  z-index: 99999 !important;
  pointer-events: none !important;
  transition: none !important;
}

/* ── Layer picker context menu ── */
.editor-layer-picker {
  position: fixed;
  min-width: 200px;
  max-width: 320px;
  max-height: 300px;
  overflow-y: auto;
  background: rgba(13, 17, 23, 0.96);
  backdrop-filter: blur(12px);
  border: 1px solid rgba(88, 166, 255, 0.3);
  border-radius: 8px;
  box-shadow: 0 8px 32px rgba(0,0,0,0.6);
  z-index: 999999;
  padding: 4px;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
}
.editor-layer-picker-title {
  padding: 6px 10px 4px;
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: rgba(139, 148, 158, 0.8);
  border-bottom: 1px solid rgba(48, 54, 61, 0.6);
  margin-bottom: 2px;
}
.editor-layer-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  border-radius: 5px;
  cursor: pointer;
  font-size: 12px;
  color: #e6edf3;
  transition: background 0.15s;
  border: none;
  background: none;
  width: 100%;
  text-align: left;
}
.editor-layer-item:hover {
  background: rgba(88, 166, 255, 0.15);
}
.editor-layer-item.active {
  background: rgba(88, 166, 255, 0.25);
  color: #58a6ff;
}
.editor-layer-tag {
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  padding: 1px 5px;
  border-radius: 3px;
  background: rgba(48, 54, 61, 0.8);
  color: #8b949e;
  flex-shrink: 0;
}
.editor-layer-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
}
.editor-layer-depth {
  font-size: 10px;
  color: #6e7681;
  flex-shrink: 0;
}

/* ── Drag guide lines ── */
.editor-drag-guide-x,
.editor-drag-guide-y {
  position: fixed;
  background: rgba(88, 166, 255, 0.5);
  z-index: 999998;
  pointer-events: none;
}
.editor-drag-guide-x { width: 1px; top: 0; bottom: 0; }
.editor-drag-guide-y { height: 1px; left: 0; right: 0; }

/* ── Position badge ── */
.editor-pos-badge {
  position: fixed;
  background: rgba(22, 27, 34, 0.9);
  color: #58a6ff;
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  padding: 3px 8px;
  border-radius: 4px;
  border: 1px solid rgba(88, 166, 255, 0.3);
  z-index: 999999;
  pointer-events: none;
  white-space: nowrap;
}

/* ── Resize handles ── */
.editor-drag-resize-handle {
  position: absolute !important;
  width: 8px !important;
  height: 8px !important;
  background: #fff !important;
  border: 1px solid #58a6ff !important;
  z-index: 999999 !important;
  box-sizing: border-box !important;
}
.editor-drag-resize-handle.top-left { cursor: nwse-resize !important; }
.editor-drag-resize-handle.top-right { cursor: nesw-resize !important; }
.editor-drag-resize-handle.bottom-left { cursor: nesw-resize !important; }
.editor-drag-resize-handle.bottom-right { cursor: nwse-resize !important; }

/* Hide broken image placeholders */
img[alt="Image"]:not([src]),
img[alt="Image"][src=""],
img[alt="Image"][src="undefined"] {
  display: none !important;
}
</style>
</head>
<body>
${html}
<script src="https://unpkg.com/jquery@3.7.1/dist/jquery.min.js"></script>
<script src="https://unpkg.com/swiper@8/swiper-bundle.min.js"></script>

<script>
// Swipers
let g_mainBetSwiper = null;
let g_betPredSwiper = null;
let g_betGameSwiper = null;

function initSwipers() {
  if (g_mainBetSwiper) { try { g_mainBetSwiper.destroy(true, true); } catch(e){} g_mainBetSwiper = null; }
  if (g_betPredSwiper) { try { g_betPredSwiper.destroy(true, true); } catch(e){} g_betPredSwiper = null; }
  if (g_betGameSwiper) { try { g_betGameSwiper.destroy(true, true); } catch(e){} g_betGameSwiper = null; }

  if (window.Swiper) {
    if (document.querySelector('.gamemain-bet')) {
      const mainSlideCount = document.querySelectorAll('.gamemain-bet .swiper-slide').length;
      g_mainBetSwiper = new Swiper('.gamemain-bet', {
        slidesPerView: 3,
        centeredSlides: true,
        slideToClickedSlide: true,
        loop: mainSlideCount > 3, // Disable loop when slides <= slidesPerView to prevent duplication
        navigation: {
          nextEl: '#mainBetNext',
          prevEl: '#mainBetPrev',
        }
      });
    }

    if (document.querySelector('#betPredictBox .betpage__betbox-bet')) {
      const predSlideCount = document.querySelectorAll('#betPredictBox .betpage__betbox-bet .swiper-slide').length;
      g_betPredSwiper = new Swiper('#betPredictBox .betpage__betbox-bet', {
        slidesPerView: 3,
        centeredSlides: true,
        slideToClickedSlide: true,
        loop: predSlideCount > 3,
        observer: true,
        observeParents: true,
        navigation: {
          nextEl: '#betPredictBox .swiper-button-next',
          prevEl: '#betPredictBox .swiper-button-prev',
        }
      });
    }

    if (document.querySelector('#betGameBox .betpage__betbox-bet')) {
      g_betGameSwiper = new Swiper('#betGameBox .betpage__betbox-bet', {
        slidesPerView: 2,
        spaceBetween: 0,
        loop: false,
        observer: true,
        observeParents: true,
        allowTouchMove: false
      });
    }
  }
}

$(document).ready(function() {
  initSwipers();

  // Gameswitch toggle
  $(document).on('click', '.gameswitch', function(e) {
    if ($(e.target).closest('.gameswitch__list').length) return;
    $('.gameswitch, .gameswitch__list').toggleClass('show');
  });

  // 【修復 #7】切換賽季 → 同時更新上方 banner 文字
  $(document).on('click', '.switch__item', function() {
    $('.switch__item').removeClass('active');
    $(this).addClass('active');
    const src = $(this).find('img').attr('src');
    const alt = $(this).find('img').attr('alt');
    $('.gameswitch--active img').attr('src', src).attr('alt', alt);
    // 更新 banner 文字為對應賽季名稱
    if (alt) {
      $('.game__banner p').text(alt + ' — 預測成功拿獎金');
    }
    $('.gameswitch, .gameswitch__list').removeClass('show');
  });

  // Buttons clicks: Question (Rules)
  $(document).on('click', '.btn__question', function() {
    $('.popup, .ingame__popup--bg, .question').addClass('show');
    $('#mainBetNext, #mainBetPrev').hide();
  });

  // Buttons clicks: Record
  $(document).on('click', '.btn__record', function() {
    $('.popup, .ingame__popup--bg, .record').addClass('show');
    $('#mainBetNext, #mainBetPrev').hide();
  });

  // Close popup
  $(document).on('click', '.btn-close, .ingame__popup--bg', function(e) {
    e.preventDefault();
    $('.popup, .ingame__popup--bg, .popup__main').removeClass('show');
    $('#mainBetNext, #mainBetPrev').show();
  });

  // Main Bet Card click to open BetPage
  $(document).on('click', '.betbox__BetBtn', function() {
    $('.popup, .ingame__popup--bg, .betpage').addClass('show');
    $('#mainBetNext, #mainBetPrev').hide();
    
    // Check if group stage or knockout stage
    const titleImg = $(this).closest('.betbox').find('.betbox__title img').attr('src') || '';
    const isGroup = titleImg.includes('group') || titleImg.includes('text_team1');
    
    if (isGroup) {
      $('#betPredictBox').show();
      $('#betGameBox').hide();
      $('#editorBetPageTitleImg').hide();
      $('#editorBetPageTitleWords').show();
    } else {
      $('#betPredictBox').hide();
      $('#betGameBox').show();
      $('#editorBetPageTitleImg').show();
      $('#editorBetPageTitleWords').hide();
    }

    // 【修復 #5】強制更新 swiper 確保左右卡片正確顯示
    setTimeout(function() {
      if (g_betPredSwiper) g_betPredSwiper.update();
      if (g_betGameSwiper) g_betGameSwiper.update();
    }, 100);
  });

  // Knockout stage team click selection
  $(document).on('click', '#betGameWrapper .swiper-slide', function() {
    $('#betGameWrapper .swiper-slide').removeClass('swiper-slide-active').find('.betbox__nation').removeClass('tw');
    $(this).addClass('swiper-slide-active').find('.betbox__nation').addClass('tw');
  });

  // 【修復 #3】重新選擇 → 清除所有押注
  $(document).on('click', '.btn_betClear', function() {
    $('.betpage .betNum').val('0');
    $('.betpage .btn-reduce').addClass('off');
    // 淘汰賽：取消隊伍選擇
    $('#betGameWrapper .swiper-slide').removeClass('swiper-slide-active');
    // 視覺回饋
    $(this).css('transform', 'scale(0.95)');
    setTimeout(function() { $('.btn_betClear').css('transform', ''); }, 150);
  });

  // 【修復 #2】確定押注 → 送出押注
  $(document).on('click', '.btn_betSure', function() {
    var totalBets = 0;
    // 收集分組賽投注
    if ($('#betPredictBox').is(':visible')) {
      $('#betPredictBox .swiper-slide:not(.swiper-slide-duplicate) .betNum').each(function() {
        totalBets += parseInt($(this).val()) || 0;
      });
    }
    // 收集淘汰賽投注
    if ($('#betGameBox').is(':visible')) {
      var $active = $('#betGameWrapper .swiper-slide.swiper-slide-active');
      if ($active.length) {
        totalBets += parseInt($active.find('.betNum').val()) || 0;
      }
    }

    if (totalBets === 0) {
      var $note = $('.betpage__note');
      $note.css('color', '#ff4444').text('⚠ 請先輸入要投注的數量！');
      setTimeout(function() { $note.css('color', '').text('請輸入要投注的數量'); }, 2000);
      return;
    }

    // 按鈕效果
    $(this).css({ transform: 'scale(0.95)', opacity: 0.7 });
    var $btn = $(this);
    setTimeout(function() {
      $btn.css({ transform: '', opacity: '' });
      // 更新持有數量
      var cur = parseInt($('#itemAmountDisplay').text().replace(/,/g, '')) || 0;
      var newAmt = Math.max(0, cur - totalBets);
      var fmt = newAmt.toString().replace(/\\B(?=(\\d{3})+(?!\\d))/g, ',');
      $('#itemAmountDisplay').text(fmt);
      $('#betPageItemCount').text(fmt);
      // 提示成功
      var $note = $('.betpage__note');
      $note.css('color', '#4cff4c').text('✓ 押注成功！共投注 ' + totalBets + ' 張');
      setTimeout(function() {
        $note.css('color', '').text('請輸入要投注的數量');
        $('.betpage .betNum').val('0');
        $('.betpage .btn-reduce').addClass('off');
        $('.popup, .ingame__popup--bg, .popup__main').removeClass('show');
        $('#mainBetNext, #mainBetPrev').show();
      }, 1500);
    }, 300);
  });

  // Bet Page: Add / Reduce buttons
  $(document).on('click', '.betbox__betting .btn-add', function() {
    const $input = $(this).siblings('.betNum');
    let v = parseInt($input.val()) || 0;
    $input.val(v + 1);
    $(this).siblings('.btn-reduce').removeClass('off');
  });

  $(document).on('click', '.betbox__betting .btn-reduce', function() {
    if ($(this).hasClass('off')) return;
    const $input = $(this).siblings('.betNum');
    let v = parseInt($input.val()) || 0;
    if (v > 0) {
      $input.val(v - 1);
      if (v - 1 === 0) {
        $(this).addClass('off');
      }
    }
  });

  $(document).on('blur', '.betNum', function() {
    let v = parseInt($(this).val()) || 0;
    if (isNaN(v) || v < 0) v = 0;
    $(this).val(v);
    if (v === 0) {
      $(this).siblings('.btn-reduce').addClass('off');
    } else {
      $(this).siblings('.btn-reduce').removeClass('off');
    }
  });
  // Reward claim button
  $(document).on('click', '#btnClaimReward', function() {
    $(this).find('.reward__claim-text').text('已領取！');
    $(this).css({opacity: 0.5, pointerEvents: 'none'});
    setTimeout(function() {
      $('.popup, .ingame__popup--bg, .popup__main').removeClass('show');
      $('#mainBetNext, #mainBetPrev').show();
    }, 1200);
  });

  // 【修復 #6】確保持有數字可見
  $('.gameinfo .info__userHave p.num').css({ 'position': 'relative', 'z-index': '2' });
  $('.popup-bet .info__userHave p.num').css({ 'position': 'relative', 'z-index': '2' });

  // 標記已投注的卡片
  setTimeout(function() {
    $('.gamemain-bet .swiper-slide').each(function() {
      var myBetText = $(this).find('.betbox__myBetNum p').text() || '';
      var match = myBetText.match(/[\\d,]+/);
      if (match) {
        var num = parseInt(match[0].replace(/,/g, ''));
        if (num > 0) $(this).addClass('has-my-bet');
      }
    });
  }, 500);
});
</script>
</body>
</html>`;

    this.iframe.onload = () => {
      this._tagElements();
      this._hideImagePlaceholders();
      this._resolveFigmaScreenNames();
      this._setupInteractions();
      if (!this.isWorldCup) {
        this._showCurrencyNumbers();
        this._initNonWorldCupFeatures();
      }
      // Default to __all__ on first load so all elements (buttons, background, panels) are visible
      if (!this.currentScreen || this.currentScreen === 'main') {
        this.setScreen('__all__');
        this.currentScreen = '__all__';
      } else {
        this.setScreen(this.currentScreen);
      }
      if (this.onLoad) {
        this.onLoad();
      }
      // Warm the cache for all frames' images in the background so subsequent
      // page switches don't flash black while images are still downloading.
      requestAnimationFrame(() => this._preloadAllImages());
      // From now on, treat setScreen() calls as user switches (show loading mask).
      this._screenInitialized = true;
    };
    this.iframe.srcdoc = doc;
  }

  /** Assign unique data-eid to every element for individual targeting */
  _tagElements() {
    const iframeDoc = this._getDoc();
    if (!iframeDoc) return;
    let id = 0;
    iframeDoc.body.querySelectorAll('*').forEach(el => {
      el.setAttribute('data-eid', `e${id++}`);
    });
  }

  /**
   * Collect every image URL used across all frames (img src + inline/computed
   * background-image) and preload them in the background with limited concurrency.
   * This warms the server disk cache + browser HTTP cache so that switching to a
   * frame whose images haven't rendered yet is instant instead of flashing black.
   */
  _preloadAllImages() {
    const iframeDoc = this._getDoc();
    if (!iframeDoc) return;
    const win = iframeDoc.defaultView;

    const urls = new Set();
    const isPreloadable = (u) =>
      u && (u.includes('/api/figma/image-proxy') || u.startsWith('/ingame-assets/') || u.includes('figma'));

    // <img> sources
    iframeDoc.querySelectorAll('img[src]').forEach(img => {
      const src = img.getAttribute('src');
      if (isPreloadable(src)) urls.add(src.replace(/[?&]_retry=\d+/, ''));
    });

    // background-image (inline first; fall back to computed for elements with styles)
    iframeDoc.querySelectorAll('[style*="background-image"], [data-figma-name]').forEach(el => {
      let bg = el.style && el.style.backgroundImage;
      if (!bg || bg === 'none') {
        try { bg = win.getComputedStyle(el).backgroundImage; } catch { bg = ''; }
      }
      if (bg && bg !== 'none') {
        const m = bg.match(/url\(['"]?([^'")]+)['"]?\)/i);
        if (m && isPreloadable(m[1])) urls.add(m[1].replace(/[?&]_retry=\d+/, ''));
      }
    });

    const list = [...urls];
    if (list.length === 0) return;
    console.log(`[VisualEditor] Preloading ${list.length} images in background...`);

    // Throttled queue: at most CONCURRENCY in flight, each retried up to 2x.
    const CONCURRENCY = 4;
    let idx = 0;
    const loadOne = (url, attempt = 0) => new Promise(resolve => {
      const im = new Image();
      im.onload = () => resolve();
      im.onerror = () => {
        if (attempt < 2) {
          setTimeout(() => loadOne(url, attempt + 1).then(resolve), 500 * (attempt + 1));
        } else {
          resolve(); // give up silently; the on-render retry handler is the final safety net
        }
      };
      const sep = url.includes('?') ? '&' : '?';
      im.src = attempt === 0 ? url : `${url}${sep}_retry=${attempt}`;
    });
    const worker = async () => {
      while (idx < list.length) {
        const url = list[idx++];
        await loadOne(url);
      }
    };
    for (let i = 0; i < Math.min(CONCURRENCY, list.length); i++) worker();
  }

  /** Hide image placeholder elements that show 'Image' text without real content */
  _hideImagePlaceholders() {
    const iframeDoc = this._getDoc();
    if (!iframeDoc) return;

    // 1) Hide <img> elements whose alt is 'Image' and src is empty/invalid
    iframeDoc.querySelectorAll('img[alt="Image"], img[alt="image"]').forEach(img => {
      const src = (img.getAttribute('src') || '').trim();
      if (!src || src === 'undefined' || src === 'null' || src === '#') {
        img.style.display = 'none';
      }
    });

    // 1b) Add onerror handlers to all images.
    // For proxy/asset images, RETRY (up to 3x with backoff) instead of hiding —
    // a transient proxy timeout/429 during a page-switch burst must not permanently
    // blank the image. Only genuinely-empty/placeholder images are hidden.
    iframeDoc.querySelectorAll('img').forEach(img => {
      if (img._errorHandlerAdded) return;
      img._errorHandlerAdded = true;
      img.addEventListener('error', function() {
        const src = (this.getAttribute('src') || '').trim();
        const isProxyOrAsset = src.includes('/api/figma/image-proxy') || src.startsWith('/ingame-assets/') || src.includes('figma');
        if (!src || !isProxyOrAsset) {
          this.style.display = 'none';
          return;
        }
        const retries = this._imgRetries || 0;
        if (retries >= 3) return; // give up but leave element in place (don't blank)
        this._imgRetries = retries + 1;
        // Strip any previous cache-buster, then add a fresh one to force re-fetch.
        const baseSrc = src.replace(/[?&]_retry=\d+/, '');
        const sep = baseSrc.includes('?') ? '&' : '?';
        setTimeout(() => {
          this.src = `${baseSrc}${sep}_retry=${this._imgRetries}`;
        }, 600 * this._imgRetries);
      });
    });

    // 2) Hide elements whose trimmed textContent is exactly 'Image' with no meaningful children
    iframeDoc.body.querySelectorAll('*').forEach(el => {
      // Skip script, style, and editor UI elements
      const tag = el.tagName.toLowerCase();
      if (tag === 'script' || tag === 'style' || tag === 'link' || tag === 'meta') return;
      if (el.closest('.editor-layer-picker') || el.hasAttribute('data-editor-selected')) return;

      const text = (el.textContent || '').trim();
      if (text.toLowerCase() !== 'image') return;

      // Only hide if no meaningful child elements (images, svgs, etc.)
      const meaningfulChildren = el.querySelectorAll('img[src]:not([src=""]):not([src="undefined"]):not([style*="display: none"]), svg, canvas, video');
      if (meaningfulChildren.length > 0) return;

      // Only hide leaf-level or near-leaf elements (not large containers)
      const childEls = el.querySelectorAll('*');
      if (childEls.length > 5) return; // Skip if too many children (likely a container)

      el.style.display = 'none';
    });

    // 3) Hide Figma-named image containers that show only placeholder text
    iframeDoc.querySelectorAll('[data-figma-name]').forEach(el => {
      const figmaName = (el.getAttribute('data-figma-name') || '').toLowerCase();
      if (!figmaName.includes('image') && !figmaName.includes('img') && !figmaName.includes('圖片')) return;

      // If the element IS itself a valid <img> with a real src, it is the slice —
      // not an empty placeholder — so keep it. (Slice <img>s no longer carry a
      // duplicate background-image, so the bg check below would otherwise hide
      // them and blank real assets like img_left_bg / img_prize_display.)
      if (el.tagName === 'IMG') {
        const s = (el.getAttribute('src') || '').trim();
        if (s && s !== 'undefined' && s !== 'null' && s !== '#' && !s.startsWith('data:image/gif')) return;
      }

      // Check if it has a valid background-image
      const computed = iframeDoc.defaultView.getComputedStyle(el);
      const bgImg = el.style.backgroundImage || computed.backgroundImage;
      if (bgImg && bgImg !== 'none' && bgImg !== '') return;

      // Check if it has valid img children
      const validImgs = el.querySelectorAll('img[src]:not([src=""]):not([src="undefined"]):not([style*="display: none"])');
      if (validImgs.length > 0) return;

      // If it only contains placeholder text like 'Image', hide it
      const text = (el.textContent || '').trim();
      if (text.toLowerCase() === 'image' || text === '') {
        el.style.display = 'none';
      }
    });

    console.log('[VisualEditor] Hid image placeholder elements');

    // 4) Retry failed background-image loads
    // Some background images may fail on first load due to proxy timeouts or expired URLs.
    // We detect elements with proxy URLs in their background-image and verify they actually loaded.
    const win = iframeDoc.defaultView;
    iframeDoc.querySelectorAll('[style*="background-image"]').forEach(el => {
      const bg = el.style.backgroundImage || '';
      const match = bg.match(/url\(['"]?([^'")\s]+)['"]?\)/i);
      if (!match) return;
      const url = match[1];
      if (!url.includes('/api/figma/image-proxy') && !url.includes('figma')) return;
      // Verify the image loads
      const testImg = new Image();
      testImg.onerror = () => {
        const retries = el._bgRetries || 0;
        if (retries >= 3) return;
        el._bgRetries = retries + 1;
        const baseUrl = url.replace(/[?&]_retry=\d+/, '');
        const sep = baseUrl.includes('?') ? '&' : '?';
        setTimeout(() => {
          el.style.backgroundImage = `url('${baseUrl}${sep}_retry=${el._bgRetries}')`;
        }, 800 * el._bgRetries);
      };
      testImg.src = url;
    });
  }

  /** Dynamically resolve screen names in the Figma hierarchy (delegates to ScreenManager) */
  _resolveFigmaScreenNames() {
    const doc = this._getDoc();
    if (!doc) return;
    this._screenManager.resolveFigmaScreenNames(doc);
    console.log('[VisualEditor] Delegated screen name resolution to ScreenManager:', this.resolvedScreenNames);
    
    // Fix overlapping decorative elements that block interactive buttons
    this._fixFigmaOverlays(doc);
  }

  /** Fix Figma overlay issues and inject interactive UI elements (delegates to ScreenManager) */
  _fixFigmaOverlays(doc) {
    if (!doc) return;
    if (this.isFigmaMode === false) return; // Skip in local HTML mode

    const self = this;
    this._screenManager.fixFigmaOverlays(doc, this.isFigmaMode, {
      onAfterFix: (d) => {
        // Attach DIRECT click handlers to key interactive elements
        self._attachDirectHandlers(d);
        // Inject +/- buttons onto betting card items
        self._injectBetButtons(d);
      }
    });
    
    console.log('[VisualEditor] Fixed overlay pointer-events, attached direct handlers, injected bet buttons');
  }

  /** Attach direct click handlers to interactive elements (delegates to ScreenManager) */
  _attachDirectHandlers(doc) {
    const self = this;

    // ── Generic 公版 projects: route EVERY button through the synonym mapping that
    // opens the matching popup SCREEN (交付→交付彈窗, 說明→說明彈窗, close→主畫面).
    // We pass only onGenericBtn so question/record/close buttons are NOT hijacked by
    // the WorldCup-specific popup injectors — they all resolve to real design screens.
    if (!this.isWorldCup) {
      this._screenManager.attachDirectHandlers(doc, {
        onGenericBtn: (el, fname) => {
          if (self.editMode) return; // in edit mode, let the user select/edit the button
          const target = self._navByButtonName(fname);
          if (!target) return;
          const select = window.parent.document.getElementById('select-editor-screen');
          if (select) select.value = target;
          self.setScreen(target);
        }
      });
      return;
    }

    this._screenManager.attachDirectHandlers(doc, {
      onQuestion: (d) => self._showQuestionPopup(d),
      onRecord: (d) => self._showRecordPopup(d),
      onClose: (d) => {
        const targetScreen = self.resolvedScreenNames.main;
        const select = window.parent.document.getElementById('select-editor-screen');
        if (select) select.value = targetScreen;
        self.setScreen(targetScreen);
      },
      onConfirm: () => self._handleBetConfirm(),
      onClear: (d) => self._handleBetClear(d),
      onBetClick: (el, e) => {
        // Determine group vs knockout from card title image
        const card = el.closest('.betbox') || el.closest('.swiper-slide');
        let isGroup = true;
        if (card) {
          const titleImg = card.querySelector('.betbox__title img');
          if (titleImg) {
            const src = (titleImg.getAttribute('src') || '').toLowerCase();
            if (src.includes('bet2_title') || src.includes('text_team') && !src.includes('text_team1') && !src.includes('text_group')) {
              isGroup = false;
            }
          }
          // Also check for nationVs (knockout indicator)
          if (card.querySelector('.nationVs')) {
            isGroup = false;
          }
        }
        const targetScreen = isGroup ? 'betpage-3' : 'betpage-2';
        const select = window.parent.document.getElementById('select-editor-screen');
        if (select) select.value = targetScreen;
        self.setScreen(targetScreen);
      },
      onGenericBtn: (el, fname, d) => {
        // Map a clicked nav button to its target page frame, then switch screens.
        const select = window.parent.document.getElementById('select-editor-screen');
        if (!select) return;
        const options = Array.from(select.options);

        // Normalize the button name: strip a trailing .png and lowercase
        const raw = (fname || '').trim();
        const base = raw.replace(/\.(png|jpg|jpeg|svg|webp)$/i, '');
        const lower = base.toLowerCase();

        // Find a screen <option> whose value/label contains `kw` but none of `exclude`
        const findScreen = (kw, exclude = []) => options.find(o => {
          const v = (o.value + ' ' + o.textContent).toLowerCase();
          if (!v.includes(kw)) return false;
          return !exclude.some(x => v.includes(x));
        });

        const goTo = (opt) => {
          if (opt && opt.value !== select.value) {
            select.value = opt.value;
            self.setScreen(opt.value);
          }
        };

        // ── Bottom navigation tabs (consistent layer names across pages) ──
        //   btn1 = 黃金大獎 → ingame page,  btn2 = 材料合成,  btn3 = 獎勵兌換
        // Match the exact nav-button names only, so per-row action buttons
        // (btn_exchange, btn_question, btn_close, btn_return) are not treated as tabs.
        if (lower === 'btn1') { goTo(findScreen('ingame', ['bg']) || findScreen('黃金') || findScreen('主畫面')); return; }
        if (lower === 'btn2') { goTo(findScreen('合成')); return; }
        if (lower === 'btn3') { goTo(findScreen('兌換')); return; }

        // ── Close / return → back to the main in-game page ──
        if (lower.includes('close') || lower.includes('return') || lower.includes('返回') || lower.includes('取消')) {
          goTo(findScreen('ingame', ['bg']) || findScreen('主畫面') || options.find(o => o.value === '__all__'));
          return;
        }

        // ── Fallback: match by Chinese label embedded in the layer name ──
        if (lower.includes('材料') || lower.includes('合成') || lower.includes('craft')) { goTo(findScreen('合成')); return; }
        if (raw.includes('兌換') || lower.includes('exchange')) {
          // Only navigate for an actual exchange *tab*, not the per-row redeem button
          if (!lower.includes('btn_exchange')) goTo(findScreen('兌換'));
          return;
        }
        if (raw.includes('黃金') || lower.includes('grand')) { goTo(findScreen('ingame', ['bg'])); return; }
      }
    });
  }

  /** Clean up any previously injected UI elements from betting cards (delegates to WorldCupScreens). */
  _injectBetButtons(doc) {
    if (!this.isWorldCup) return;
    WorldCupScreens.injectBetButtons(doc);
  }

  _setupInteractions() {
    const iframeDoc = this._getDoc();
    if (!iframeDoc) return;

    // Bind the document-level delegated listeners ONCE per document. undo()/redo()
    // call this again after replacing body.innerHTML, but the document (and its
    // listeners) persist — re-binding would stack a SECOND click handler, so one ?
    // click could navigate twice: handler A opens 說明 and re-renders, then handler B
    // re-resolves the SAME pointer position against the now-description screen and
    // opens whatever sits there (支付). Delegated handlers read e.target, so they keep
    // working on the new elements without re-binding.
    if (iframeDoc.__interactionsBound) return;
    iframeDoc.__interactionsBound = true;

    // ── Hover highlight ──
    iframeDoc.addEventListener('mouseover', (e) => {
      if (!this.editMode) return;
      if (this._dragManager.hasDragState) return;
      const el = e.target;
      if (LayerPicker.isEditorElement(el)) return;
      if (el === iframeDoc.body || el === iframeDoc.documentElement) return;
      iframeDoc.querySelectorAll('[data-editor-hover]').forEach(n => n.removeAttribute('data-editor-hover'));
      el.setAttribute('data-editor-hover', '');
    });

    iframeDoc.addEventListener('mouseout', (e) => {
      if (!this.editMode) return;
      if (this._dragManager.hasDragState) return;
      e.target.removeAttribute('data-editor-hover');
    });

    // ── Left click: select, drag, or resize ──
    iframeDoc.addEventListener('mousedown', (e) => {
      this._closeLayerPicker();

      if (!this.editMode) {
        if (e.target && e.target.tagName === 'INPUT') return;
        // In browse mode, still allow selecting Figma elements to show properties
        const el = e.target;
        if (el && el.closest && el.closest('[data-figma-name]') && !LayerPicker.isEditorElement(el)) {
          // Find the nearest element with data-figma-name
          const figmaEl = el.hasAttribute('data-figma-name') ? el : el.closest('[data-figma-name]');
          if (figmaEl && figmaEl !== iframeDoc.body) {
            this.selectElement(figmaEl);
          }
        }
        return; // let normal clicks through for ingame mode
      }

      const el = e.target;
      if (el.classList.contains('editor-drag-resize-handle')) {
        e.preventDefault();
        e.stopPropagation();
        this._dragManager.startResize(el, e, iframeDoc, this.selectedElement, () => this._saveUndoState());
        return;
      }

      if (LayerPicker.isEditorElement(el)) return;
      if (el === iframeDoc.body || el === iframeDoc.documentElement) return;

      // Keep real form fields usable for typing; everything else (images, containers
      // AND buttons) is selectable and draggable in edit mode — nothing is locked.
      const tag = el.tagName ? el.tagName.toLowerCase() : '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select') {
        this.selectElement(el);
        return;
      }

      e.preventDefault();

      // ── Press-and-drag in ONE gesture ──
      // Select the target AND arm a drag immediately. drag-manager only actually
      // moves once the mouse passes a 5px threshold, so a plain click just selects
      // (no accidental nudge). This makes every object draggable on first press —
      // previously you had to click to select then press again to drag, and buttons
      // couldn't be moved at all.
      let target = el;
      if (this.selectedElement && (this.selectedElement === el || this.selectedElement.contains(el))) {
        target = this.selectedElement; // drag the whole selected object, not a child
      } else if (el.closest && el.closest('[data-editor-selected]')) {
        target = el.closest('[data-editor-selected]');
      }

      this.selectElement(target);
      this._dragManager.activeScope = this.activeScope;
      this._dragManager.startDrag(target, e, iframeDoc, () => this._saveUndoState());
    });

    // ── Click navigation (works in BOTH edit and browse mode) ──
    iframeDoc.addEventListener('click', (e) => {
      // In edit mode, do not trigger browse-mode features or navigation
      if (this.editMode) {
        return;
      }

      // 1. In local browse mode, do not intercept clicks, let the page run normally!
      if (!this.isFigmaMode && !this.editMode) {
        return;
      }

      // 2. Ignore input elements to let them focus and be typed in
      if (e.target && e.target.tagName === 'INPUT') {
        return;
      }

      // Skip if we just finished dragging (edit mode drag-and-drop)
      if (this._dragManager.justDragged) {
        this._dragManager.justDragged = false;
        return;
      }

      // ── Generic 公版 button → popup navigation (browse mode) ──
      // Works for ANY ingame: a btn_<key> opens the screen whose name matches
      // <key> (with synonyms: 交付/swap→change …); close/取消 returns to the main
      // screen. Reuses setScreen so it relies on the editor's robust screen focus.
      // Skipped for WorldCup, which has its own bespoke popup handlers below.
      if (!this.isWorldCup) {
        const navTarget = this._resolvePopupNav(e, iframeDoc);
        if (navTarget) {
          e.preventDefault();
          // stopImmediate (not just stopPropagation): defends against any other click
          // handler on this same document re-resolving the pointer after setScreen has
          // re-rendered — which would open a second, wrong popup (說明 → 支付).
          e.stopImmediatePropagation();
          this.setScreen(navTarget);
          return;
        }
      }

      // Close stage dropdown if clicking elsewhere
      const stageMenu = iframeDoc.getElementById('mock-stage-dropdown');
      if (stageMenu && !e.target.closest('#mock-stage-dropdown') && !e.target.closest('[data-figma-name*="switch"]') && !e.target.closest('[data-figma-name*="top_l"]') && !e.target.closest('[data-figma-name*="賽季"]')) {
        stageMenu.style.display = 'none';
      }

      // For 公版 (non-WorldCup) projects the modern path above — per-button onGenericBtn
      // handlers plus _resolvePopupNav — fully covers button→popup navigation. The legacy
      // name-pattern deep-detect below is WorldCup-specific and, on a 公版 popup, FALSE-
      // matches the dialog's own content: the 活動說明 dialog body contains "說明", so a
      // click anywhere on it fired the 說明 handler and jumped to the (mis-mapped) question
      // popup — that is the "click 說明 body → switches to 交付" bug. Nothing below applies
      // to 公版, so stop here: a body click on a popup should do nothing.
      if (!this.isWorldCup) return;

      // ── Deep click detection using elementsFromPoint ──
      // Figma exports sometimes layer decorative elements (亮, win, etc.) on top of
      // interactive buttons, blocking normal click detection. Use elementsFromPoint
      // to find ALL elements at the click position, including those under overlays.
      const _allElementsAtPoint = iframeDoc.elementsFromPoint 
        ? iframeDoc.elementsFromPoint(e.clientX, e.clientY) 
        : [e.target];
      
      // Helper to check if element is actually visible in the DOM
      const isElementVisible = (el) => {
        let current = el;
        while (current && current !== iframeDoc.body && current !== iframeDoc.documentElement) {
          const style = iframeDoc.defaultView?.getComputedStyle(current) || current.style;
          if (style.display === 'none' || style.visibility === 'hidden' || style.pointerEvents === 'none') {
            return false;
          }
          current = current.parentElement;
        }
        return true;
      };

      // Check for interactive Figma buttons among ALL elements at click position
      const INTERACTIVE_PATTERNS = {
        question: ['注意事項', '說明', '規則', 'btn_question', 'btn__question', 'btn-question', 'question', '?', '問號'],
        result: ['btn_result', 'btn__result', 'btn_record', 'btn__record', '查看結果', '察看結果', 'record', 'btn_resultpng'],
        bet: ['投注', '押注', '展開投注', 'betbtn', 'betbox_betbtn', 'betbox__betbtn'],
        stageDropdown: ['switch', 'top_l', '切分組', '賽季', 'dropdown'],
        confirm: ['betall', 'btn_betall', 'btn__betall', '確定押注', '確定投注', '確認', 'btn_betsure', 'btn_okpng', 'btn_ok.png'],
        clear: ['reselect', 'btn_reselect', 'btn__reselect', '重新選擇', '重新', 'btn_betclear', 'btn_reselectpng'],
        close: ['btn_close', 'btn__close', 'close', '關閉'],
        buy: ['btn_buy', 'btn__buy', 'buy', '快速儲值', '儲值', '購買', 'btn_buypng'],
        rollOne: ['btn_sel1', 'btn__sel1', '骰1次', '擲骰子', '骰一次', 'btn_sel1png'],
        rollAll: ['btn_sel2', 'btn__sel2', '骰全部', '骰全部次', 'btn_sel2png'],
        navTab: ['btn1', 'btn2', 'btn3'],
      };

      // Find the deepest interactive element among all elements at the click point
      let deepInteractive = null;
      let deepInteractiveType = null;
      
      // Debug: log all elements and their figma-names at click point
      if (!this.editMode) {
        const debugNames = _allElementsAtPoint
          .filter(el => el !== iframeDoc.body && el !== iframeDoc.documentElement)
          .slice(0, 10)
          .map(el => {
            const fn = el.getAttribute('data-figma-name') || '';
            const cn = typeof el.className === 'string' ? el.className : '';
            return `[${el.tagName}] figma="${fn}" class="${cn.substring(0, 50)}"`;
          });
        console.log('[VisualEditor] Click at (' + e.clientX + ',' + e.clientY + ') ' + debugNames.length + ' elements: ' + debugNames.join(' | '));
      }
      
      for (const el of _allElementsAtPoint) {
        if (el === iframeDoc.body || el === iframeDoc.documentElement) continue;
        if (!isElementVisible(el)) continue; // Skip hidden elements
        const fname = (el.getAttribute('data-figma-name') || '').toLowerCase();
        const className = typeof el.className === 'string' ? el.className.toLowerCase() : '';
        const id = (el.id || '').toLowerCase();
        const identifier = `${fname}|${className}|${id}`;
        
        for (const [type, patterns] of Object.entries(INTERACTIVE_PATTERNS)) {
          if (patterns.some(p => identifier.includes(p.toLowerCase()))) {
            deepInteractive = el;
            deepInteractiveType = type;
            break;
          }
        }
        if (deepInteractive) break;
      }

      // Handle deep-detected interactive element clicks
      if (this.isWorldCup && deepInteractive && deepInteractiveType) {
        if (deepInteractiveType === 'question') {
          e.preventDefault();
          e.stopPropagation();
          console.log('[VisualEditor] Deep detect: 說明/注意事項 clicked');
          this._showQuestionPopup(iframeDoc);
          return;
        }
        if (deepInteractiveType === 'result') {
          e.preventDefault();
          e.stopPropagation();
          console.log('[VisualEditor] Deep detect: 查看結果 clicked');
          this._showRecordPopup(iframeDoc);
          return;
        }
        if (deepInteractiveType === 'confirm') {
          e.preventDefault();
          e.stopPropagation();
          console.log('[VisualEditor] Deep detect: 確認押注 clicked');
          this._handleBetConfirm();
          return;
        }
        if (deepInteractiveType === 'clear') {
          e.preventDefault();
          e.stopPropagation();
          console.log('[VisualEditor] Deep detect: 重新選擇 clicked');
          this._handleBetClear(iframeDoc);
          return;
        }
        if (deepInteractiveType === 'close') {
          e.preventDefault();
          e.stopPropagation();
          console.log('[VisualEditor] Deep detect: 關閉 clicked');
          this._handleBetClose();
          return;
        }
        if (deepInteractiveType === 'buy') {
          e.preventDefault();
          e.stopPropagation();
          console.log('[VisualEditor] Deep detect: 快速儲值 clicked');
          this._showStorePopup(iframeDoc);
          return;
        }
        if (deepInteractiveType === 'rollOne') {
          e.preventDefault();
          e.stopPropagation();
          console.log('[VisualEditor] Deep detect: 骰1次 clicked');
          this._handleRoll(1);
          return;
        }
        if (deepInteractiveType === 'rollAll') {
          e.preventDefault();
          e.stopPropagation();
          console.log('[VisualEditor] Deep detect: 骰全部 clicked');
          this._handleRoll(10);
          return;
        }
      }

      // ── navTab: bottom navigation buttons (btn1 / btn2 / btn3) ──
      if (this.isFigmaMode && deepInteractive && deepInteractiveType === 'navTab' && deepInteractive.tagName === 'BUTTON') {
        e.preventDefault();
        e.stopPropagation();
        const fname = deepInteractive.getAttribute('data-figma-name') || '';
        const screenNodes = window.app?.state?.screenNodes || {};
        const screenKeys = Object.keys(screenNodes);
        const tabIndex = fname === 'btn1' ? 0 : fname === 'btn2' ? 1 : 2;
        const target = screenKeys[tabIndex];
        if (target) {
          this.setScreen(target);
          const select = document.getElementById('select-editor-screen');
          if (select) select.value = target;
        } else {
          if (window.app?.toast) {
            window.app.toast(`「${fname}」連結到其他遊戲畫面，請在「選擇節點」頁面選取對應 Figma Frame 並重新切版`, 'info', 5000);
          }
        }
        return;
      }

      // 1. Check backdrop close and standard HTML close button clicks
      const isBackdrop = e.target.classList.contains('ingame__popup--bg');
      const isHtmlClose = e.target.classList.contains('btn-close') || e.target.closest('.btn-close');
      if (isBackdrop || isHtmlClose) {
        e.preventDefault();
        e.stopPropagation();
        const popup = iframeDoc.querySelector('.popup');
        const bg = iframeDoc.querySelector('.ingame__popup--bg');
        if (popup) popup.classList.remove('show');
        if (bg) bg.classList.remove('show');
        iframeDoc.querySelectorAll('.popup__main').forEach(el => el.classList.remove('show'));

        // If currently displaying a figma betting frame overlay, return to Main Screen
        if (this.currentScreen !== this.resolvedScreenNames.main && this.currentScreen !== 'main' && this.currentScreen !== '__all__') {
          const targetScreen = this.resolvedScreenNames.main;
          const select = window.parent.document.getElementById('select-editor-screen');
          if (select) {
            select.value = targetScreen;
          }
          this.setScreen(targetScreen);
        }
        return;
      }

      // ── Betting screen +/- and button interactions ──
      const _currentScreen = this.currentScreen || '';
      const _isBettingScreen = _currentScreen.includes('投注畫面') ||
                                _currentScreen === 'betpage-3' ||
                                _currentScreen === 'betpage-2';

      // Collect ALL figma-name, class, alt, and text from the entire ancestor chain
      // This is essential because Figma exports everything as images — textContent is empty
      const _collectAncestorInfo = (target, maxDepth = 10) => {
        const names = [];
        const texts = [];
        let el = target;
        for (let i = 0; i < maxDepth && el && el !== iframeDoc.body; i++) {
          const fn = el.getAttribute('data-figma-name');
          if (fn) names.push(fn);
          const alt = el.getAttribute('alt');
          if (alt) names.push(alt);
          const cls = typeof el.className === 'string' ? el.className : '';
          if (cls) names.push(cls);
          const t = (el.textContent || '').trim();
          if (t && t.length < 20 && el.children.length === 0) texts.push(t);
          el = el.parentElement;
        }
        return { names, texts, chain: names.join('|').toLowerCase(), textChain: texts.join('|') };
      };

      if (_isBettingScreen) {
        // ── Direct click-to-edit on numeric elements in betting screen ──
        const clickedText = e.target.textContent ? e.target.textContent.trim() : '';
        const isLeafNode = e.target.children.length === 0;
        const isNumericLeaf = isLeafNode && /^\d+$/.test(clickedText);
        if (isNumericLeaf) {
          // Check that this click was NOT triggered via +/- button ancestors
          const info0 = _collectAncestorInfo(e.target, 3);
          const chain0 = info0.chain;
          const isFromPlusMinus = chain0.includes('+') || chain0.includes('＋') ||
                                  chain0.includes('add') || chain0.includes('plus') ||
                                  chain0.includes('reduce') || chain0.includes('minus');
          if (!isFromPlusMinus) {
            e.preventDefault();
            e.stopPropagation();
            const newVal = prompt('請輸入投注數量：', clickedText);
            if (newVal !== null) {
              const numStr = newVal.trim();
              if (/^\d+$/.test(numStr)) {
                e.target.textContent = numStr;
                if (this.onContentChange) this.onContentChange();
              }
            }
            return;
          }
        }
        const info = _collectAncestorInfo(e.target);
        const chain = info.chain;

        // +/- button detection: check figma names for literal +/- AND keywords
        const isAddBtn = chain.includes('+') || chain.includes('＋') ||
                         chain.includes('add') || chain.includes('plus') ||
                         chain.includes('btn-add') || chain.includes('increase') ||
                         info.textChain.includes('+') || info.textChain.includes('＋');
        const isReduceBtn = chain.includes('reduce') || chain.includes('minus') ||
                           chain.includes('btn-reduce') || chain.includes('decrease') ||
                           info.textChain.includes('-') || info.textChain.includes('－') || info.textChain.includes('−');
        // Disambiguate: avoid false positive where '-' appears in class names like "page-1"
        const hasLiteralMinus = info.names.some(n => n === '-' || n === '－' || n === '−');

        if (isAddBtn && !isReduceBtn) {
          e.preventDefault();
          e.stopPropagation();
          this._adjustBetNumber(e.target, iframeDoc, +1);
          return;
        }
        if ((isReduceBtn || hasLiteralMinus) && !isAddBtn) {
          e.preventDefault();
          e.stopPropagation();
          this._adjustBetNumber(e.target, iframeDoc, -1);
          return;
        }

        // Button detection using full ancestor chain (includes Figma names like btn_betall, btn_reselect)
        const isClearBtn = chain.includes('重新') || chain.includes('clear') || chain.includes('reselect') || chain.includes('btn_reselect') || chain.includes('btn_betclear');
        const isConfirmBtn = chain.includes('betall') || chain.includes('btn_betall') || chain.includes('確定') || chain.includes('確認') || chain.includes('confirm') || chain.includes('sure') || chain.includes('btn_betsure') || chain.includes('btn_okpng');
        const isCloseBtn = chain.includes('close') || chain.includes('關閉') || chain.includes('btn_close');

        // Fallback: position-based detection for bottom buttons
        if (!isClearBtn && !isConfirmBtn && !isCloseBtn) {
          const betScreenEl = iframeDoc.querySelector('[data-figma-name*="投注畫面"]');
          if (betScreenEl && betScreenEl.style.display !== 'none') {
            const screenRect = betScreenEl.getBoundingClientRect();
            const clickY = e.clientY;
            const clickX = e.clientX;
            const relY = (clickY - screenRect.top) / screenRect.height;
            const relX = (clickX - screenRect.left) / screenRect.width;

            // Bottom 15% of screen = button area
            if (relY > 0.85 && relY <= 1.0) {
              e.preventDefault();
              e.stopPropagation();
              if (relX < 0.5) {
                // Left button = 重新選擇
                this._handleBetClear(iframeDoc);
              } else {
                // Right button = 確定押注
                this._handleBetConfirm();
              }
              return;
            }
            // Top-right corner = close button (X)
            if (relY < 0.12 && relX > 0.88) {
              e.preventDefault();
              e.stopPropagation();
              this._handleBetClose();
              return;
            }
          }
        }

        if (isClearBtn) {
          e.preventDefault();
          e.stopPropagation();
          this._handleBetClear(iframeDoc);
          return;
        }
        if (isConfirmBtn) {
          e.preventDefault();
          e.stopPropagation();
          this._handleBetConfirm();
          return;
        }
        if (isCloseBtn) {
          e.preventDefault();
          e.stopPropagation();
          this._handleBetClose();
          return;
        }
      }

      // ── Handle 說明/規則/查看結果 button (figma-name + text + position, any screen) ──
      {
        const info = _collectAncestorInfo(e.target, 8);
        const chain = info.chain;

        // 說明/規則 button (includes 注意事項 from Figma naming)
        if (chain.includes('說明') || chain.includes('規則') || chain.includes('question') ||
            chain.includes('btn_question') || chain.includes('btn__question') || chain.includes('btn-question') || chain.includes('注意事項') ||
            chain.includes('?') || chain.includes('❓') ||
            info.textChain.includes('?') || info.textChain.includes('❓') ||
            info.textChain.includes('說明') || info.textChain.includes('規則')) {
          e.preventDefault();
          e.stopPropagation();
          console.log('[VisualEditor] 說明/注意事項 button clicked, showing popup');
          this._showQuestionPopup(iframeDoc);
          return;
        }

        // 查看結果 button
        if (chain.includes('結果') || chain.includes('record') || chain.includes('btn_result') || chain.includes('btn__result') || chain.includes('btn_record') || chain.includes('btn__record') ||
            info.textChain.includes('結果') || info.textChain.includes('查看')) {
          e.preventDefault();
          e.stopPropagation();
          console.log('[VisualEditor] 查看結果 button clicked, showing popup');
          this._showRecordPopup(iframeDoc);
          return;
        }
      }

      // 2. Click to edit values for number text nodes (skip on betting screens — handled by +/- above)
      if (!_isBettingScreen) {
        const clickedText = e.target.textContent ? e.target.textContent.trim() : '';
        const isNumericNode = /^\d+$/.test(clickedText);
        const isMyBetNode = /^我已投注:\s*\d+$/.test(clickedText) || /^我已投注\s*\d+$/.test(clickedText);
        if (isNumericNode || isMyBetNode) {
          e.preventDefault();
          e.stopPropagation();
          let initialVal = clickedText;
          if (isMyBetNode) { initialVal = clickedText.match(/\d+/)[0]; }
          const newVal = prompt('請輸入數量：', initialVal);
          if (newVal !== null) {
            const numStr = newVal.trim();
            if (/^\d+$/.test(numStr)) {
              if (isNumericNode) {
                e.target.textContent = numStr;
              } else {
                e.target.textContent = clickedText.includes(':') ? `我已投注:${numStr}` : `我已投注 ${numStr}`;
              }
              if (this.onContentChange) this.onContentChange();
            }
          }
          return;
        }
      }

      // 2b. Fallback: if clicking inside a betting card container in figma betting overlay,
      // first check if it is active. If not, swap active state. If active, prompt for quantity.
      const isBettingOverlay = (this.currentScreen || '').includes('投注畫面');
      if (isBettingOverlay) {
        const cardEl = e.target.closest('[data-figma-name="_a"]') || 
                       e.target.closest('[data-figma-name="_b"]') || 
                       e.target.closest('[data-figma-name="_c"]') || 
                       e.target.closest('[data-figma-name*="item_block_bg"]') || 
                       e.target.closest('[class*="item_block_bg"]');
        if (cardEl) {
          const screenContainer = cardEl.closest(`[data-figma-name="${this.resolvedScreenNames.bet1}"]`) || 
                                  cardEl.closest(`[data-figma-name="${this.resolvedScreenNames.bet2}"]`);
          if (screenContainer) {
            const allCards = Array.from(screenContainer.querySelectorAll(
              '[data-figma-name="_a"], [data-figma-name="_b"], [data-figma-name="_c"], [data-figma-name*="item_block_bg"], [class*="item_block_bg"]'
            )).filter(c => c.parentNode === cardEl.parentNode);
            
            const activeCard = allCards.find(c => {
              const name = (c.getAttribute('data-figma-name') || '').toLowerCase();
              const cls = c.className || '';
              return name === '_b' || cls.includes('item_block_bg1');
            });
            
            if (activeCard && activeCard !== cardEl) {
              e.preventDefault();
              e.stopPropagation();
              
              // Swap backgrounds by swapping class names
              const activeClass = activeCard.className;
              const clickedClass = cardEl.className;
              activeCard.className = clickedClass;
              cardEl.className = activeClass;
              
              // Swap controls (active: 57/key_point, inactive: 58)
              const activeControls = Array.from(activeCard.querySelectorAll('*')).filter(el => {
                const name = (el.getAttribute('data-figma-name') || '').toLowerCase();
                const cls = (el.className || '').toLowerCase();
                return name.includes('57') || name.includes('key_point') || cls.includes('57') || cls.includes('key_point');
              });
              
              const inactiveControls = Array.from(cardEl.querySelectorAll('*')).filter(el => {
                const name = (el.getAttribute('data-figma-name') || '').toLowerCase();
                const cls = (el.className || '').toLowerCase();
                return name.includes('58') || cls.includes('58');
              });
              
              if (activeControls.length > 0 && inactiveControls.length > 0) {
                activeControls.forEach((actEl, idx) => {
                  const inactEl = inactiveControls[idx];
                  if (inactEl) {
                    const parentAct = actEl.parentNode;
                    const parentInact = inactEl.parentNode;
                    const nextAct = actEl.nextSibling;
                    const nextInact = inactEl.nextSibling;
                    
                    parentAct.insertBefore(inactEl, nextAct);
                    parentInact.insertBefore(actEl, nextInact);
                  }
                });
              }
              
              if (this.onContentChange) this.onContentChange();
              return;
            }
          }

          // Active card clicked — no prompt needed, use +/- buttons instead
        }
      }

      if (_isBettingScreen) {
        // Prevent clicking inside active betting screens from bubbling up or triggering screen switches
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      // Find if we clicked on an interactive button
      let target = e.target;
      let figmaName = '';
      let figmaEl = null;

      // Bubble up the ancestor list up to the body/documentElement
      // to check if any parent has a figma name matching an interactive class
      let current = target;
      let firstFigmaEl = null;
      while (current && current !== iframeDoc.body && current !== iframeDoc.documentElement) {
        if (current.hasAttribute('data-figma-name')) {
          const name = current.getAttribute('data-figma-name') || '';
          if (!firstFigmaEl) {
            firstFigmaEl = current;
          }
          const nameLower = name.toLowerCase();
          const matchesAction = 
            nameLower.includes('switch') || nameLower.includes('top_l') || nameLower.includes('切分組') || nameLower.includes('賽季') || nameLower.includes('dropdown') ||
            nameLower.includes('注意事項') || nameLower.includes('說明') || nameLower.includes('規則') || nameLower.includes('問號') || nameLower.includes('?') || nameLower.includes('question') || nameLower.includes('btn_question') || nameLower.includes('btn__question') ||
            nameLower.includes('btn_result') || nameLower.includes('btn__result') || nameLower.includes('btn_record') || nameLower.includes('btn__record') || nameLower.includes('查看結果') || nameLower.includes('察看結果') || nameLower.includes('結果') || nameLower.includes('record') ||
            nameLower.includes('btn_ok') || nameLower.includes('投注') || nameLower.includes('押注') || nameLower.includes('展開投注') || nameLower.includes('betbtn') || nameLower.includes('betbox_betbtn') ||
            nameLower.includes('betall') || nameLower.includes('btn_betall') || nameLower.includes('btn__betall') || nameLower.includes('sure') || nameLower.includes('confirm') || nameLower.includes('確定押注') || nameLower.includes('確定投注') || nameLower.includes('確認') ||
            nameLower.includes('reselect') || nameLower.includes('clear') || nameLower.includes('btn_reselect') || nameLower.includes('btn__reselect') || nameLower.includes('重新選擇') || nameLower.includes('重新') ||
            nameLower.includes('btn_close') || nameLower.includes('btn__close') || nameLower.includes('close') || nameLower.includes('回到') || nameLower.includes('關閉');

          if (matchesAction) {
            figmaEl = current;
            figmaName = name;
            break;
          }
        }
        current = current.parentElement;
      }

      if (!figmaEl) {
        figmaEl = firstFigmaEl;
        figmaName = figmaEl ? figmaEl.getAttribute('data-figma-name') : '';
      }

      if (!figmaEl) return;

      const nameLower = figmaName.toLowerCase();
      
      // Pre-calculate if knockout stage is active
      let isKnockout = false;
      const activeImg = iframeDoc.querySelector('.gameswitch--active img') || iframeDoc.querySelector('#gsSwitchActive img');
      if (activeImg) {
        const src = (activeImg.getAttribute('src') || '').toLowerCase();
        if (src.includes('text_team') && !src.includes('text_team1')) {
          isKnockout = true;
        }
      }
      
      const iframeWin = iframeDoc.defaultView || iframeDoc.parentWindow;
      if (iframeWin && iframeWin.g_selectedStageKey) {
        const selectedStageKey = iframeWin.g_selectedStageKey;
        if (iframeWin.getStageData) {
          const stageData = iframeWin.getStageData(selectedStageKey);
          if (stageData && !stageData.isGroupStage) {
            isKnockout = true;
          }
        } else if (selectedStageKey !== 'GROUP') {
          isKnockout = true;
        }
      }
      if (this._currentStage && this._currentStage !== 'text_team1.png') {
        isKnockout = true;
      }
      if (!isKnockout) {
        // 1. Check if the active visible dropdown image indicates a knockout stage
        const dropdownImages = iframeDoc.querySelectorAll('[data-figma-name*="switch"] img, [data-figma-name*="top_l"] img, [class*="top_l"] img, [class*="switch"] img');
        for (const img of dropdownImages) {
          const computed = iframeDoc.defaultView.getComputedStyle(img);
          if (computed.display !== 'none' && computed.visibility !== 'hidden') {
            const src = (img.getAttribute('src') || '').toLowerCase();
            const alt = (img.getAttribute('alt') || '').toLowerCase();
            if ((src.includes('text_team') && !src.includes('text_team1')) ||
                alt.includes('淘汰') || alt.includes('16強') || alt.includes('32強') || alt.includes('決賽') || alt.includes('準決')) {
              isKnockout = true;
              break;
            }
          }
        }
      }
      if (!isKnockout) {
        // 2. Check if any currently visible Figma element has knockout keywords
        const knockoutKeywords = ['淘汰', '16強', '32強', '決賽', '準決', 'knockout', 'betbox2', 'bet2'];
        const allElements = iframeDoc.querySelectorAll('[data-figma-name]');
        for (const el of allElements) {
          const comp = iframeDoc.defaultView.getComputedStyle(el);
          if (comp.display !== 'none' && comp.visibility !== 'hidden') {
            const fname = (el.getAttribute('data-figma-name') || '').toLowerCase();
            if (knockoutKeywords.some(k => fname.includes(k))) {
              isKnockout = true;
              break;
            }
          }
        }
      }
      if (!isKnockout && figmaEl) {
        let parent = figmaEl;
        while (parent && parent !== iframeDoc.body) {
          const fname = (parent.getAttribute('data-figma-name') || '').toLowerCase();
          const parentText = parent.textContent || '';
          
          let hasKnockoutImg = false;
          const imgs = parent.querySelectorAll('img');
          for (const img of imgs) {
            const alt = (img.getAttribute('alt') || '').toLowerCase();
            const src = (img.getAttribute('src') || '').toLowerCase();
            if (alt.includes('淘汰') || alt.includes('16強') || alt.includes('32強') || alt.includes('決賽') || alt.includes('準決') ||
                src.includes('bet2_title') || (src.includes('text_team') && !src.includes('text_team1'))) {
              hasKnockoutImg = true;
              break;
            }
          }

          if (fname.includes('淘汰') || fname.includes('16強') || fname.includes('32強') || 
              fname.includes('決賽') || fname.includes('準決') || fname.includes('knockout') ||
              fname.includes('betbox2') || fname.includes('bet2') ||
              parentText.includes('準決') || parentText.includes('淘汰') || 
              parentText.includes('16強') || parentText.includes('32強') || parentText.includes('決賽') ||
              hasKnockoutImg ||
              parent.querySelector('.nationVs') ||
              parent.classList.contains('nationVs')) {
            isKnockout = true;
            break;
          }
          parent = parent.parentElement;
        }
      }

      // Determine action based on name or annotations
      const isQuestion = nameLower.includes('注意事項') || nameLower.includes('說明') || nameLower.includes('規則') || nameLower.includes('問號') || nameLower.includes('?') || nameLower.includes('question') || nameLower.includes('btn_question') || nameLower.includes('btn__question') || nameLower.includes('btn-question');
      const isResult = nameLower.includes('btn_result') || nameLower.includes('btn__result') || nameLower.includes('查看結果') || nameLower.includes('察看結果') || nameLower.includes('結果') || nameLower.includes('record') || nameLower.includes('btn_record') || nameLower.includes('btn__record');
      const isBet = nameLower.includes('btn_ok') || nameLower.includes('投注') || nameLower.includes('押注') || nameLower.includes('展開投注') || nameLower.includes('betbtn') || nameLower.includes('betbox_betbtn');
      const isConfirm = nameLower.includes('betall') || nameLower.includes('sure') || nameLower.includes('confirm') || nameLower.includes('確定押注') || nameLower.includes('確定投注') || nameLower.includes('確認');
      const isClear = nameLower.includes('reselect') || nameLower.includes('clear') || nameLower.includes('重新選擇') || nameLower.includes('重新');
      const isClose = nameLower.includes('btn_close') || nameLower.includes('close') || nameLower.includes('回到') || nameLower.includes('關閉');
      const isStageDropdown = nameLower.includes('switch') || nameLower.includes('top_l') || nameLower.includes('切分組') || nameLower.includes('賽季') || nameLower.includes('dropdown');

      if (isStageDropdown) {
        e.preventDefault();
        e.stopPropagation();
        
        let menu = iframeDoc.getElementById('mock-stage-dropdown');
        if (!menu) {
          menu = iframeDoc.createElement('div');
          menu.id = 'mock-stage-dropdown';
          menu.style.cssText = `
            position: absolute;
            background: rgba(13, 17, 23, 0.95);
            border: 1px solid rgba(88, 166, 255, 0.4);
            border-radius: 6px;
            padding: 4px;
            z-index: 10000;
            display: none;
            flex-direction: column;
            box-shadow: 0 4px 12px rgba(0,0,0,0.5);
          `;
          
          const stages = this.isWorldCup ? [
            { name: '分組賽', file: 'text_team1.png' },
            { name: '32強', file: 'text_team2.png' },
            { name: '16強', file: 'text_team3.png' },
            { name: '冠軍決賽', file: 'text_team7.png' }
          ] : [
            { name: '第一季', file: 'season1.png' },
            { name: '第二季', file: 'season2.png' },
            { name: '第三季', file: 'season3.png' }
          ];
          
          stages.forEach(st => {
            const item = iframeDoc.createElement('div');
            item.textContent = st.name;
            item.style.cssText = `
              padding: 8px 16px;
              color: #e6edf3;
              cursor: pointer;
              font-size: 14px;
              border-radius: 4px;
              white-space: nowrap;
              font-family: sans-serif;
            `;
            item.addEventListener('mouseenter', () => { item.style.backgroundColor = 'rgba(88,166,255,0.2)'; });
            item.addEventListener('mouseleave', () => { item.style.backgroundColor = ''; });
            item.addEventListener('click', (ev) => {
              ev.stopPropagation();
              menu.style.display = 'none';
              
              // Find the image element inside the stage dropdown group (avoid background base and arrow)
              const imgEl = figmaEl.querySelector('[data-figma-name*="text_team"]') || 
                            figmaEl.querySelector('[data-figma-name*="text-team"]') || 
                            figmaEl.querySelector('[data-figma-name*="team"]') ||
                            figmaEl.querySelector('img:not([src*="base"]):not([src*="arrow"])') ||
                            figmaEl.querySelector('img') || 
                            figmaEl.querySelector('[class*="text_team"]') || 
                            figmaEl.querySelector('[class*="text-team"]');
              if (imgEl) {
                let currentSrc = imgEl.src || '';
                if (currentSrc) {
                  const parts = currentSrc.split('/');
                  parts[parts.length - 1] = st.file;
                  imgEl.src = parts.join('/');
                }
              }
              // Also update any header text elements containing season keywords in their text
              // or figma-names like "名稱", "標題", "banner", "title"
              const headerEl = iframeDoc.querySelector('[data-figma-name*="名稱"]') || 
                               iframeDoc.querySelector('[data-figma-name*="標題"]') ||
                               iframeDoc.querySelector('[data-figma-name*="title"]') ||
                               iframeDoc.querySelector('[data-figma-name*="banner"]') ||
                               iframeDoc.querySelector('.game__banner p');
              if (headerEl) {
                let txt = headerEl.textContent || '';
                if (txt) {
                  const stageKeywords = ['分組賽', '32強', '16強', '8強', '4強', '準決賽', '決賽', '冠軍決賽', '淘汰賽'];
                  let replaced = false;
                  for (const kw of stageKeywords) {
                    if (txt.includes(kw)) {
                      txt = txt.replace(kw, st.name);
                      replaced = true;
                    }
                  }
                  if (!replaced) {
                    txt = this.isWorldCup 
                      ? `國際足球賽事 — ${st.name}`
                      : `${this.cleanProjectName || '活動遊戲'} — ${st.name}`;
                  }
                  headerEl.textContent = txt;
                }
              }

              // Store the current stage selection for knockout detection
              this._currentStage = st.file;
              this._currentStageName = st.name;
              console.log('[VisualEditor] Stage changed to:', st.name, '(' + st.file + ')');
              alert('已切換至賽季階段：' + st.name);
            });
            menu.appendChild(item);
          });
          iframeDoc.body.appendChild(menu);
        }
        
        const rect = figmaEl.getBoundingClientRect();
        menu.style.left = `${rect.left}px`;
        menu.style.top = `${rect.bottom + 5}px`;
        menu.style.display = menu.style.display === 'none' ? 'flex' : 'none';
        return;
      }

      if (isQuestion) {
        e.preventDefault();
        e.stopPropagation();
        console.log('[VisualEditor] isQuestion handler triggered for:', figmaName);
        this._showQuestionPopup(iframeDoc);
      } else if (isResult) {
        e.preventDefault();
        e.stopPropagation();
        const popup = iframeDoc.querySelector('.popup');
        const bg = iframeDoc.querySelector('.ingame__popup--bg');
        const r = iframeDoc.querySelector('.popup-base.record');
        if (popup && bg && r) {
          popup.classList.add('show');
          bg.classList.add('show');
          r.classList.add('show');
        }
      } else if (isBet) {
        e.preventDefault();
        e.stopPropagation();
        
        console.log('[VisualEditor] Bet clicked, isKnockout:', isKnockout, 'figmaName:', figmaName);
        
        const targetScreen = isKnockout ? this.resolvedScreenNames.bet2 : this.resolvedScreenNames.bet1;
        const select = window.parent.document.getElementById('select-editor-screen');
        if (select) {
          select.value = targetScreen;
        }
        this.setScreen(targetScreen);
      } else if (isConfirm) {
        e.preventDefault();
        e.stopPropagation();
        this._handleBetConfirm();
        return;
      } else if (isClear) {
        e.preventDefault();
        e.stopPropagation();
        this._handleBetClear(iframeDoc);
        return;
      } else if (isClose) {
        if (this.currentScreen !== this.resolvedScreenNames.main && this.currentScreen !== 'main' && this.currentScreen !== '__all__') {
          e.preventDefault();
          e.stopPropagation();
          const targetScreen = this.resolvedScreenNames.main;
          const select = window.parent.document.getElementById('select-editor-screen');
          if (select) {
            select.value = targetScreen;
          }
          this.setScreen(targetScreen);
        }
      }
    });

    // ── Right click: show layer picker for overlapping elements ──
    iframeDoc.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (!this.editMode) return;
      const el = e.target;
      if (el === iframeDoc.body || el === iframeDoc.documentElement) return;

      // Collect all elements at this point (from deepest to shallowest)
      const elements = this._getElementsAtPoint(e.clientX, e.clientY);
      if (elements.length > 1) {
        this._showLayerPicker(e.clientX, e.clientY, elements);
      } else if (elements.length === 1) {
        this.selectElement(elements[0]);
      }
    });

    // ── Mouse move for drag or resize ──
    iframeDoc.addEventListener('mousemove', (e) => {
      if (this._dragManager.hasResizeState) {
        e.preventDefault();
        this._dragManager.onResize(e, iframeDoc);
        return;
      }
      if (!this._dragManager.hasDragState) return;
      e.preventDefault();
      this._dragManager.onDrag(e);
    });

    // ── Mouse up to end drag or resize ──
    iframeDoc.addEventListener('mouseup', (e) => {
      if (this._dragManager.hasResizeState) {
        e.preventDefault();
        this._dragManager.endResize(e, iframeDoc);
        return;
      }
      if (this._dragManager.hasDragState) {
        e.preventDefault();
        this._dragManager.endDrag(e, iframeDoc);
      }
    });

    // ── Prevent click after drag ──
    iframeDoc.addEventListener('click', (e) => {
      if (this._dragManager.justDragged) {
        e.preventDefault();
        e.stopPropagation();
        this._dragManager.justDragged = false;
      }
    }, true);

    // ── Double-click: edit text content ──
    iframeDoc.addEventListener('dblclick', (e) => {
      if (!this.editMode) return;
      const el = e.target;
      if (LayerPicker.isEditorElement(el)) return;
      if (el === iframeDoc.body || el === iframeDoc.documentElement) return;
      // Only allow text editing on leaf elements or elements with direct text
      const hasDirectText = Array.from(el.childNodes).some(n => n.nodeType === 3 && n.textContent.trim());
      if (!hasDirectText && el.children.length > 0) return;
      e.preventDefault();
      e.stopPropagation();
      this._saveUndoState();
      el.setAttribute('contenteditable', 'true');
      el.focus();
      // Select all text
      const range = iframeDoc.createRange();
      range.selectNodeContents(el);
      const sel = iframeDoc.defaultView.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      const finishEdit = () => {
        el.removeAttribute('contenteditable');
        el.removeEventListener('blur', finishEdit);
        el.removeEventListener('keydown', onKey);
        if (this.onContentChange) this.onContentChange();
      };
      const onKey = (ke) => {
        if (ke.key === 'Enter' && !ke.shiftKey) { ke.preventDefault(); finishEdit(); }
        if (ke.key === 'Escape') { ke.preventDefault(); finishEdit(); }
      };
      el.addEventListener('blur', finishEdit);
      el.addEventListener('keydown', onKey);
    });

    // ── Image error detection ──
    this._imageErrors = [];
    const allImages = iframeDoc.querySelectorAll('img');
    const reportErrors = () => {
      if (this._imageErrors.length > 0 && this.onImageErrors) {
        this.onImageErrors(this._imageErrors);
      }
    };
    const debouncedReport = (() => {
      let timer;
      return () => { clearTimeout(timer); timer = setTimeout(reportErrors, 1000); };
    })();

    allImages.forEach(img => {
      if (img.complete && img.naturalWidth === 0 && img.src && !img.src.startsWith('data:')) {
        const w = img.getAttribute('width') || img.style.width || 'auto';
        const h = img.getAttribute('height') || img.style.height || 'auto';
        this._imageErrors.push({ src: img.src, size: `${w}×${h}`, type: 'img' });
        debouncedReport();
      }
      img.addEventListener('error', () => {
        if (img.src && !img.src.startsWith('data:')) {
          const w = img.getAttribute('width') || img.style.width || 'auto';
          const h = img.getAttribute('height') || img.style.height || 'auto';
          this._imageErrors.push({ src: img.src, size: `${w}×${h}`, type: 'img' });
          debouncedReport();
        }
      });
    });

    // Also check elements with background-image
    iframeDoc.querySelectorAll('*').forEach(el => {
      const bg = el.style.backgroundImage || iframeDoc.defaultView.getComputedStyle(el).backgroundImage;
      if (bg && bg !== 'none') {
        const match = bg.match(/url\(['"]?(.*?)['"]?\)/);
        if (match && match[1] && !match[1].startsWith('data:') && !match[1].startsWith('linear-gradient')) {
          const testImg = new Image();
          testImg.onerror = () => {
            this._imageErrors.push({ src: match[1], size: 'bg', type: 'background' });
            debouncedReport();
          };
          testImg.src = match[1];
        }
      }
    });

    // ── Keyboard: arrow nudge, delete ──
    iframeDoc.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        this._closeLayerPicker();
        return;
      }
      if (!this.editMode) return;

      const selected = iframeDoc.querySelector('[data-editor-selected]');
      if (!selected) return;

      const step = e.shiftKey ? 10 : 1;
      let moved = false;

      switch (e.key) {
        case 'ArrowUp':    this._dragManager.nudgeElement(selected, 0, -step, iframeDoc); moved = true; break;
        case 'ArrowDown':  this._dragManager.nudgeElement(selected, 0, step, iframeDoc);  moved = true; break;
        case 'ArrowLeft':  this._dragManager.nudgeElement(selected, -step, 0, iframeDoc); moved = true; break;
        case 'ArrowRight': this._dragManager.nudgeElement(selected, step, 0, iframeDoc);  moved = true; break;
        case 'Delete':
        case 'Backspace':
          selected.remove();
          this.selectElement(null);
          break;
      }

      if (moved) {
        e.preventDefault();
        this._dragManager._refreshSelectedProps(selected);
      }
    });

    // ── Monitor popup state to sync the toolbar dropdown ──
    const popupEl = iframeDoc.querySelector('.popup');
    if (popupEl) {
      const observer = new MutationObserver(() => {
        let currentScreen = 'main';
        if (popupEl.classList.contains('show')) {
          const isQuestion = iframeDoc.querySelector('.popup-base.question')?.classList.contains('show');
          const isRecord = iframeDoc.querySelector('.popup-base.record')?.classList.contains('show');
          const isBetpage = iframeDoc.querySelector('.popup-bet.betpage')?.classList.contains('show');
          
          if (isQuestion) {
            currentScreen = 'question';
          } else if (isRecord) {
            currentScreen = 'record';
          } else if (isBetpage) {
            const predictBox = iframeDoc.getElementById('betPredictBox');
            const predictVisible = predictBox && predictBox.style.display !== 'none';
            currentScreen = predictVisible ? 'betpage-3' : 'betpage-2';
          }
        }
        
        if (this.currentScreen !== currentScreen) {
          // Only auto-sync for popup states, don't override main state variants
          if (currentScreen === 'main' && (this.currentScreen === 'main-allactive' || this.currentScreen === 'main-allended')) {
            // Keep the current main variant
          } else {
            this.currentScreen = currentScreen;
            const select = document.getElementById('select-editor-screen');
            if (select) {
              let val = currentScreen;
              if (currentScreen === 'main') val = this.resolvedScreenNames.main;
              else if (currentScreen === 'question') val = this.resolvedScreenNames.main;
              else if (currentScreen === 'record') val = this.resolvedScreenNames.main;
              else if (currentScreen === 'betpage-3') val = this.resolvedScreenNames.bet1;
              else if (currentScreen === 'betpage-2') val = this.resolvedScreenNames.bet2;
              
              if (select.querySelector(`option[value="${val}"]`)) {
                select.value = val;
              } else if (select.querySelector(`option[value="${currentScreen}"]`)) {
                select.value = currentScreen;
              }
            }
          }
        }
      });
      
      observer.observe(popupEl, { attributes: true, attributeFilter: ['class'] });
      iframeDoc.querySelectorAll('.popup__main').forEach(el => {
        observer.observe(el, { attributes: true, attributeFilter: ['class'] });
      });
      
      const predictBox = iframeDoc.getElementById('betPredictBox');
      const gameBox = iframeDoc.getElementById('betGameBox');
      if (predictBox) observer.observe(predictBox, { attributes: true, attributeFilter: ['style'] });
      if (gameBox) observer.observe(gameBox, { attributes: true, attributeFilter: ['style'] });
    }
  }

  // ── Layer Picker (delegates to LayerPicker module) ──

  _getElementsAtPoint(x, y) {
    const iframeDoc = this._getDoc();
    return this._layerPicker.getElementsAtPoint(iframeDoc, x, y);
  }

  _showLayerPicker(x, y, elements) {
    const iframeDoc = this._getDoc();
    this._layerPicker.show(iframeDoc, x, y, elements);
  }

  _closeLayerPicker() {
    const iframeDoc = this._getDoc();
    this._layerPicker.close(iframeDoc);
  }

  _isEditorElement(el) {
    return LayerPicker.isEditorElement(el);
  }

  // ── Drag & Drop (delegated to DragManager) ──

  _startDrag(element, e) {
    this._dragManager.activeScope = this.activeScope;
    this._dragManager.startDrag(element, e, this._getDoc(), () => this._saveUndoState());
  }

  _onDrag(e) { this._dragManager.onDrag(e); }

  _endDrag(e) { this._dragManager.endDrag(e, this._getDoc()); }

  _startResize(handle, e) {
    this._dragManager.startResize(handle, e, this._getDoc(), this.selectedElement, () => this._saveUndoState());
  }

  _onResize(e) { this._dragManager.onResize(e, this._getDoc()); }

  _endResize(e) { this._dragManager.endResize(e, this._getDoc()); }

  _updateResizeHandles(element) {
    this._dragManager.updateResizeHandles(element, this._getDoc());
  }

  _nudgeElement(element, dx, dy) {
    this._dragManager.activeScope = this.activeScope;
    this._dragManager.nudgeElement(element, dx, dy, this._getDoc());
  }

  _updatePosBadge(mx, my, left, top) {
    this._dragManager._updatePosBadge(mx, my, left, top, this._getDoc());
  }

  _removePosBadge() { this._dragManager._removePosBadge(this._getDoc()); }

  _updateDragGuides(x, y) {
    this._dragManager._updateDragGuides(x, y, this._getDoc());
  }

  _removeDragGuides() { this._dragManager._removeDragGuides(this._getDoc()); }

  _refreshSelectedProps(element) {
    this._dragManager._refreshSelectedProps(element);
  }

  // ── Selection ──

  selectElement(element) {
    const iframeDoc = this._getDoc();
    if (!iframeDoc) return;

    iframeDoc.querySelectorAll('[data-editor-selected]').forEach(n => n.removeAttribute('data-editor-selected'));
    iframeDoc.querySelectorAll('.editor-drag-resize-handle').forEach(h => h.remove());

    if (!element) {
      this.selectedElement = null;
      if (this.onSelectElement) this.onSelectElement(null);
      return;
    }

    element.setAttribute('data-editor-selected', '');
    this.selectedElement = element;

    const parent = element.parentElement;
    if (parent) {
      const classes = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
      classes.forEach(cls => {
        const handle = iframeDoc.createElement('div');
        handle.className = `editor-drag-resize-handle ${cls}`;
        if (cls === 'top-left' || cls === 'bottom-right') {
          handle.style.cursor = 'nwse-resize';
        } else {
          handle.style.cursor = 'nesw-resize';
        }
        parent.appendChild(handle);
      });
      this._updateResizeHandles(element);
    }

    const className = element.classList?.[0] || '';
    const eid = element.getAttribute('data-eid') || '';
    // Use data-eid for unique selector (only affects THIS element)
    this.selectedSelector = eid ? `[data-eid="${eid}"]` : (className ? `.${className}` : null);

    const computed = iframeDoc.defaultView.getComputedStyle(element);
    const props = {};
    const relevantProps = [
      'position', 'top', 'left', 'right', 'bottom',
      'width', 'height', 'padding', 'margin',
      'background-color', 'background-image', 'color', 'border',
      'border-radius', 'font-family', 'font-size',
      'font-weight', 'line-height', 'letter-spacing',
      'text-align', 'display', 'flex-direction',
      'justify-content', 'align-items', 'gap',
      'opacity', 'box-shadow', 'overflow', 'z-index',
    ];

    for (const prop of relevantProps) {
      const val = computed.getPropertyValue(prop);
      if (val && val !== 'none' && val !== 'normal' && val !== 'auto') {
        if (['position', 'top', 'left', 'right', 'bottom'].includes(prop)) {
          if (val !== 'static' || prop === 'position') props[prop] = val;
        } else if (val !== '0px') {
          props[prop] = val;
        }
      }
    }

    if (this.onSelectElement) {
      this.onSelectElement({
        element,
        selector: this.selectedSelector,
        eid,
        tagName: element.tagName.toLowerCase(),
        className,
        id: element.id || '',
        textContent: element.childNodes.length === 1 && element.childNodes[0].nodeType === 3
          ? element.textContent.substring(0, 100) : '',
        properties: props,
        depth: this._getDepth(element),
      });
    }
  }

  _getDepth(el) {
    let depth = 0;
    let node = el;
    while (node.parentElement) { depth++; node = node.parentElement; }
    return depth;
  }

  selectByClassName(className) {
    const iframeDoc = this._getDoc();
    if (!iframeDoc) return;
    const el = iframeDoc.querySelector(`.${className}`);
    if (el) { this.selectElement(el); el.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
  }

  selectByEid(eid) {
    const iframeDoc = this._getDoc();
    if (!iframeDoc) return;
    const el = iframeDoc.querySelector(`[data-eid="${eid}"]`);
    if (el) { this.selectElement(el); el.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
  }

  getDomTree() {
    const doc = this._getDoc();
    if (!doc) return null;

    const buildNode = (el) => {
      if (LayerPicker.isEditorElement(el)) return null;
      if (el.tagName.toLowerCase() === 'style' || el.tagName.toLowerCase() === 'script') return null;

      const tagName = el.tagName.toLowerCase();
      // Filter out editor classes and common layout classes that make naming messy
      const classes = Array.from(el.classList).filter(c => !c.startsWith('editor-') && c !== 'show' && !c.includes('hover') && !c.includes('selected'));
      const className = classes.join(' ');
      const id = el.id ? `#${el.id}` : '';
      const eid = el.getAttribute('data-eid') || '';

      let type = 'FRAME';
      if (tagName === 'img') type = 'IMAGE';
      else if (['span', 'p', 'h1', 'h2', 'h3', 'li', 'a', 'td', 'th'].includes(tagName)) type = 'TEXT';
      else if (tagName === 'button' || className.includes('btn') || className.includes('button')) type = 'COMPONENT';

      // Human-readable node name
      let name = id;
      if (!name && className) {
        name = `.${classes[0]}`;
      }
      if (!name) {
        name = `<${tagName}>`;
      }

      const children = [];
      el.childNodes.forEach(child => {
        if (child.nodeType === 1) { // ELEMENT_NODE
          const childNode = buildNode(child);
          if (childNode) children.push(childNode);
        }
      });

      let imageUrl = undefined;
      if (tagName === 'img') {
        imageUrl = el.getAttribute('src');
      }

      return {
        id: eid,
        eid: eid,
        name: name,
        type: type,
        htmlTag: tagName,
        className: classes[0] || '',
        imageUrl: imageUrl,
        children: children
      };
    };

    return buildNode(doc.body);
  }

  updateProperty(prop, value, scope = 'class') {
    const el = this.selectedElement;
    if (!el) return;

    // Save state for undo before modifying properties
    this._saveUndoState();

    if (scope === 'individual') {
      el.setAttribute('data-style-scope', 'individual');
      el.style.setProperty(prop, value);
    } else {
      el.setAttribute('data-style-scope', 'class');
      
      const className = el.classList[0];
      if (className) {
        const iframeDoc = this._getDoc();
        if (iframeDoc) {
          iframeDoc.querySelectorAll(`.${className}`).forEach(item => {
            item.setAttribute('data-style-scope', 'class');
            item.style.setProperty(prop, value);
          });
        }
      } else {
        el.style.setProperty(prop, value);
      }
    }

    if (this.onPropertyChange) {
      this.onPropertyChange({ selector: this.selectedSelector, eid: el.getAttribute('data-eid'), prop, value, scope });
    }
    if (this.onContentChange) {
      this.onContentChange();
    }
  }

  setDeviceWidth(width) {
    const container = document.getElementById('preview-frame-container');
    if (!container) return;
    if (width === '100%') { container.style.width = '100%'; container.style.maxWidth = '100%'; }
    else { container.style.width = `${width}px`; container.style.maxWidth = `${width}px`; }
  }

  setDevicePreset(preset) {
    this.currentDevice = preset;
    const container = document.getElementById('preview-frame-container');
    const wrapper = document.getElementById('preview-frame-wrapper');
    if (!container) return;

    // The iframe renders at full device resolution to prevent responsive CSS issues
    // The container uses transform: scale() to fit within available space
    const iframeWidth = preset.width;
    const iframeHeight = preset.height;

    // Set container to the actual device size (it will be scaled by zoom)
    container.style.width = `${iframeWidth}px`;
    container.style.maxWidth = `${iframeWidth}px`;
    container.style.height = `${iframeHeight}px`;
    container.style.aspectRatio = 'auto';

    // Make the iframe fill the container at full resolution
    if (this.iframe) {
      this.iframe.style.width = `${iframeWidth}px`;
      this.iframe.style.height = `${iframeHeight}px`;
    }

    // Just apply current zoom — do NOT call fitToScreen here because
    // the wrapper may not be visible yet (getBoundingClientRect returns 0).
    // The caller should invoke fitToScreen() after the view is confirmed visible.
    this.setZoom(this.zoom);

    // Update device info bar
    const nameEl = document.getElementById('device-info-name');
    const resEl = document.getElementById('device-info-resolution');
    const ratioEl = document.getElementById('device-info-ratio');
    if (nameEl) nameEl.textContent = preset.name;
    if (resEl) resEl.textContent = `${preset.width} × ${preset.height}`;
    if (ratioEl) {
      const gcd = (a, b) => b === 0 ? a : gcd(b, a % b);
      const d = gcd(preset.width, preset.height);
      ratioEl.textContent = `${preset.width / d}:${preset.height / d}`;
    }
  }

  setZoom(level) {
    // Guard against invalid zoom values. fitToScreen() can legitimately
    // produce small values (large designs scale down well below the 25%
    // manual floor), but a non-finite, zero or NEGATIVE zoom must never reach
    // the transform — scale(-0.02) mirrors and shrinks the preview to a speck
    // (the "破圖" symptom). Clamp to a sane positive range.
    if (!Number.isFinite(level)) level = 100;
    level = Math.max(1, Math.min(level, 400));
    this.zoom = level;
    const container = document.getElementById('preview-frame-container');
    const wrapper = document.getElementById('preview-frame-wrapper');
    if (container) {
      const z = level / 100;
      // Prefer CSS `zoom`: it changes the used size so the iframe RE-RASTERISES at
      // the target scale (crisp at any fit ratio). `transform: scale` only composites
      // the already-rendered surface → blurry. Fall back to transform where `zoom`
      // is unsupported. Coordinate consistency (getBoundingClientRect / clientX /
      // elementFromPoint inside the iframe) is preserved under both, so drag/resize
      // and click hit-testing stay accurate.
      if ('zoom' in container.style) {
        container.style.transform = '';
        container.style.zoom = z;
      } else {
        container.style.zoom = '';
        container.style.transform = `scale(${z})`;
        container.style.transformOrigin = 'top center';
      }

      if (wrapper) {
        const containerW = parseInt(container.style.width) || container.offsetWidth;
        const containerH = parseInt(container.style.height) || container.offsetHeight;
        const scaledW = containerW * (level / 100);
        const scaledH = containerH * (level / 100);

        const wrapperRect = wrapper.getBoundingClientRect();
        if (wrapperRect.width > 0 && wrapperRect.height > 0 && 
            scaledW <= wrapperRect.width + 2 && scaledH <= wrapperRect.height + 2) {
          wrapper.style.overflow = 'hidden';
        } else {
          wrapper.style.overflow = 'auto';
        }
      }
    }
    const zoomLabel = document.getElementById('zoom-level');
    if (zoomLabel) {
      zoomLabel.textContent = `${level}%`;
    }

    // Changing the zoom resizes the iframe's rendered box, which lets the
    // generated page's injected RWD "scale-to-fit" script (doScale) fire on the
    // resize and clobber our per-screen focus translate — the focused screen
    // then drops off-viewport and the preview goes black ("放大縮小就變黑視窗").
    // doScale runs async on the resize event, so re-assert the focus just after
    // it (rAF + short timers) to make the focus stick at the new zoom.
    if (this._screenManager && this._screenManager.reapplyFocus) {
      requestAnimationFrame(() => this._screenManager.reapplyFocus());
      setTimeout(() => this._screenManager.reapplyFocus(), 60);
      setTimeout(() => this._screenManager.reapplyFocus(), 220);
    }
  }


  fitToScreen(_retry = 0) {
    const wrapper = document.getElementById('preview-frame-wrapper');
    const container = document.getElementById('preview-frame-container');
    if (!wrapper || !container) return;

    const wrapperRect = wrapper.getBoundingClientRect();
    const containerW = parseInt(container.style.width) || container.offsetWidth;
    const containerH = parseInt(container.style.height) || container.offsetHeight;

    if (containerW <= 0 || containerH <= 0) return;

    const padding = 20;
    const availableW = wrapperRect.width - padding * 2;
    const availableH = wrapperRect.height - padding * 2;

    // The wrapper hasn't been laid out yet (width/height 0 or smaller than the
    // padding). Computing a scale here yields a negative/garbage zoom that
    // breaks the preview. Retry instead of applying it. A heavy converted page
    // (hundreds of images) can keep the wrapper at 0 well past a few frames, so
    // retry on a short timer over a generous window (~2s) — otherwise the auto
    // fit silently gives up and the preview is left at 100%, showing only the
    // top of a tall design (looks "cut off").
    if (availableW <= 0 || availableH <= 0) {
      if (_retry < 40) setTimeout(() => this.fitToScreen(_retry + 1), 50);
      return;
    }

    const scaleX = availableW / containerW;
    const scaleY = availableH / containerH;
    const fitScale = Math.min(scaleX, scaleY, 1); // Don't scale up beyond 100%

    const zoomPercent = Math.max(1, Math.round(fitScale * 100));
    this.setZoom(zoomPercent);
    return zoomPercent;
  }

  // ── Undo/Redo System (delegated to HistoryManager) ──
  _saveUndoState() {
    this._history.saveState(() => this._getDoc()?.body?.innerHTML);
  }

  undo() {
    const iframeDoc = this._getDoc();
    if (!iframeDoc) return false;
    const prev = this._history.undo(() => iframeDoc.body.innerHTML);
    if (prev == null) return false;
    iframeDoc.body.innerHTML = prev;
    this._tagElements();
    this._resolveFigmaScreenNames();
    this._setupInteractions();
    if (this.onContentChange) this.onContentChange();
    return true;
  }

  redo() {
    const iframeDoc = this._getDoc();
    if (!iframeDoc) return false;
    const next = this._history.redo(() => iframeDoc.body.innerHTML);
    if (next == null) return false;
    iframeDoc.body.innerHTML = next;
    this._tagElements();
    this._resolveFigmaScreenNames();
    this._setupInteractions();
    if (this.onContentChange) this.onContentChange();
    return true;
  }

  canUndo() { return this._history.canUndo(); }
  canRedo() { return this._history.canRedo(); }

  getImageErrors() { return [...this._imageErrors]; }

  getPreviewSrcdoc() {
    return this.iframe.srcdoc || '';
  }

  /** Show a brief "loading" mask over the preview while a screen's images settle. */
  _showSwitchMask() {
    const wrapper = document.getElementById('preview-frame-wrapper');
    if (!wrapper) return;
    let mask = document.getElementById('preview-switch-mask');
    if (!mask) {
      mask = document.createElement('div');
      mask.id = 'preview-switch-mask';
      mask.style.cssText = 'position:absolute;inset:0;z-index:50;display:flex;align-items:center;justify-content:center;' +
        'background:rgba(20,20,24,0.55);backdrop-filter:blur(1px);transition:opacity 0.2s;pointer-events:none;';
      mask.innerHTML = '<div style="width:34px;height:34px;border:3px solid rgba(255,255,255,0.25);' +
        'border-top-color:#fff;border-radius:50%;animation:previewSpin 0.8s linear infinite;"></div>';
      if (!document.getElementById('preview-switch-mask-style')) {
        const st = document.createElement('style');
        st.id = 'preview-switch-mask-style';
        st.textContent = '@keyframes previewSpin{to{transform:rotate(360deg)}}';
        document.head.appendChild(st);
      }
      if (getComputedStyle(wrapper).position === 'static') wrapper.style.position = 'relative';
      wrapper.appendChild(mask);
    }
    mask.style.display = 'flex';
    mask.style.opacity = '1';
  }

  _hideSwitchMask() {
    const mask = document.getElementById('preview-switch-mask');
    if (!mask) return;
    mask.style.opacity = '0';
    setTimeout(() => { mask.style.display = 'none'; }, 200);
  }

  /** Wait until the focused screen's images are loaded (or a timeout), then hide the mask. */
  _hideMaskWhenReady(screenType) {
    const doc = this._getDoc();
    if (!doc) { this._hideSwitchMask(); return; }
    const root = doc.body.querySelector('[data-figma-name]');
    const screenEl = root && Array.from(root.querySelectorAll(':scope > [data-figma-name]'))
      .find(el => el.getAttribute('data-figma-name') === screenType);
    const scope = screenEl || doc.body;

    // Gather image URLs to wait on (img src + background-image) within the focused screen.
    const win = doc.defaultView;
    const urls = new Set();
    const isImg = (u) => u && (u.includes('/api/figma/image-proxy') || u.startsWith('/ingame-assets/') || u.includes('figma'));
    scope.querySelectorAll('img[src]').forEach(img => { if (isImg(img.getAttribute('src'))) urls.add(img.src); });
    scope.querySelectorAll('[data-figma-name]').forEach(el => {
      let bg = el.style && el.style.backgroundImage;
      if (!bg || bg === 'none') { try { bg = win.getComputedStyle(el).backgroundImage; } catch { bg = ''; } }
      const m = bg && bg.match(/url\(['"]?([^'")]+)['"]?\)/i);
      if (m && isImg(m[1])) urls.add(m[1]);
    });

    const list = [...urls];
    if (list.length === 0) { this._hideSwitchMask(); return; }

    let remaining = list.length;
    let done = false;
    const finish = () => { if (done) return; done = true; this._hideSwitchMask(); };
    const timeout = setTimeout(finish, 1500); // hard cap so the mask never gets stuck
    list.forEach(u => {
      const im = new Image();
      const tick = () => { if (--remaining <= 0) { clearTimeout(timeout); finish(); } };
      im.onload = tick;
      im.onerror = tick;
      im.src = u;
      if (im.complete) tick();
    });
  }

  /**
   * Generic button → popup-screen resolver for browse mode (公版-wide, no config).
   * Given a click event, finds the button under the pointer, derives its key
   * (btn_swap → "swap"), and returns the name of the screen it should open
   * (matched by key, then by a synonym dictionary). Close/cancel buttons return
   * the main screen name. Returns null when nothing maps, so normal handling
   * continues. The caller passes the result to setScreen().
   */
  _resolvePopupNav(e, doc) {
    doc = doc || this._getDoc();
    if (!doc) return null;
    const pts = doc.elementsFromPoint ? doc.elementsFromPoint(e.clientX, e.clientY) : [e.target];
    let raw = null;
    for (const el of pts) {
      if (!el || el === doc.body || el === doc.documentElement) continue;
      const nm = (el.getAttribute && el.getAttribute('data-figma-name') || '').toLowerCase();
      const cn = typeof el.className === 'string' ? el.className.toLowerCase() : '';
      if (el.tagName === 'BUTTON' || el.tagName === 'A' ||
          /(^|[_-])btn([_-]|$)|button/.test(nm) || /btn[_-]/.test(cn) ||
          /close|cancel|取消|關閉/.test(nm)) { raw = nm || cn; break; }
      // The scan deliberately looks PAST small decorative overlays (亮/win …) layered
      // on a button. But it must NOT look past the popup's own dim backdrop: when a
      // popup is open, that backdrop covers the whole game, and the game buttons behind
      // it (交付/說明/紀錄) are NOT clickable. Without this, clicking the dialog body —
      // anywhere except the dialog's own controls, which sit ABOVE the backdrop — would
      // resolve to whatever game button happens to be behind and wrongly switch popups
      // (e.g. 說明 dialog → 交付). Stop at the backdrop so a body click resolves to
      // nothing (null) and the popup stays put.
      if (/popup--bg|遮罩|backdrop|dim\b|overlay/.test(nm) || /popup--bg/.test(cn)) break;
    }
    return this._navByButtonName(raw);
  }

  /**
   * Core 公版 mapping: given a button's name (e.g. "btn_swap"), return the screen
   * to navigate to — the popup whose key matches (with synonyms), or the main
   * screen for close/cancel. Returns null when nothing maps. Shared by the
   * browse-mode click handler and the per-button direct handlers.
   */
  _navByButtonName(raw) {
    raw = (raw || '').toLowerCase();
    if (!raw) return null;
    const names = Object.keys((this.screenGeometry && this.screenGeometry.byName) || {});
    if (!names.length) return null;
    const isPop = n => /popup|modal|dialog|彈窗/.test(n.toLowerCase());
    const popups = names.filter(isPop);
    const mains = names.filter(n => !isPop(n));

    if (/close|cancel|取消|關閉|返回|\bback\b/.test(raw)) {
      return mains[0] || null;
    }

    const keyOf = s => {
      s = (s || '').toLowerCase().trim();
      while (/^(img[_-]?)?(btn|button)[_-]/.test(s)) s = s.replace(/^(img[_-]?)?(btn|button)[_-]/, '');
      s = s.replace(/^popup[_]*(main[_]*)?/, '').replace(/^popup[_-]*/, '').trim();
      return s;
    };
    const GROUPS = [
      ['deliver', 'swap', 'change', 'exchange', 'pay', '交付', '兌換'],
      ['record', 'history', 'log', 'result', '紀錄', '記錄', '獲獎', '結果'],
      ['description', 'desc', 'tip', 'question', 'help', 'info', 'rule', '說明', '注意', '規則', '問號'],
      ['prize', 'reward', 'get', 'win', '獎', '領取', '大獎', '中獎'],
      ['choose', 'select', '選擇'],
    ];
    const conceptOf = k => { k = (k || '').toLowerCase(); for (const g of GROUPS) for (const t of g) if (k.indexOf(t) >= 0) return g[0]; return null; };

    const key = keyOf(raw);
    if (!key) return null;
    let target = popups.find(p => { const pk = keyOf(p); return pk && (pk.indexOf(key) >= 0 || key.indexOf(pk) >= 0); });
    if (!target) { const c = conceptOf(key); if (c) target = popups.find(p => conceptOf(keyOf(p)) === c); }
    return target || null;
  }

  setScreen(screenType) {
    if (screenType === 'main') {
      screenType = this.resolvedScreenNames.main || '主畫面 1';
    }
    // Show a loading mask for real user-initiated switches (not the first paint).
    const isSwitch = this._screenInitialized && screenType !== '__all__' && screenType !== this._lastShownScreen;
    if (isSwitch) this._showSwitchMask();
    this._lastShownScreen = screenType;
    this.currentScreen = screenType;
    this._screenManager.currentScreen = screenType;
    const doc = this._getDoc();
    if (!doc) { this._hideSwitchMask(); return; }

    const win = this.iframe.contentWindow;
    if (!win) { this._hideSwitchMask(); return; }

    // ── Part 1: Game-specific screen switching (World Cup plugin, jQuery path) ──
    if (this.isWorldCup) {
      WorldCupScreens.setScreen(doc, win, screenType, {
        showQuestionPopup: (d) => this._showQuestionPopup(d),
        showRecordPopup: (d) => this._showRecordPopup(d)
      });
    }

    // ── Part 2: Vanilla DOM fallback (when jQuery is not available) ──
    if (!win.$) {
      doc.querySelectorAll('.popup, .ingame__popup--bg, .popup__main').forEach(el => el.classList.remove('show'));

      if (screenType === 'main') {
        // Mixed state - restore original classes
        doc.querySelectorAll('.gamemain-bet .swiper-slide').forEach(el => {
          const orig = el.getAttribute('data-orig-class');
          if (orig) el.setAttribute('class', orig);
          const btn = el.querySelector('.betbox__BetBtn');
          if (btn) btn.style.display = '';
        });
      } else if (screenType === 'main-allactive') {
        doc.querySelectorAll('.gamemain-bet .swiper-slide').forEach(el => {
          if (!el.getAttribute('data-orig-class')) {
            el.setAttribute('data-orig-class', el.getAttribute('class'));
          }
          el.classList.remove('off', 'winbet');
          const btn = el.querySelector('.betbox__BetBtn');
          if (btn) btn.style.display = '';
          const marquee = el.querySelector('ul.marquee');
          if (marquee) marquee.classList.remove('has-winner');
          el.querySelectorAll('li.win').forEach(li => {
            li.classList.remove('win');
            li.style.position = '';
            li.style.opacity = '';
          });
        });
      } else if (screenType === 'main-allended') {
        doc.querySelectorAll('.gamemain-bet .swiper-slide').forEach(el => {
          if (!el.getAttribute('data-orig-class')) {
            el.setAttribute('data-orig-class', el.getAttribute('class'));
          }
          el.classList.add('off');
          const btn = el.querySelector('.betbox__BetBtn');
          if (btn) btn.style.display = 'none';
        });
      } else if (screenType === 'question') {
        this._showQuestionPopup(doc);
      } else if (screenType === 'record') {
        this._showRecordPopup(doc);
      } else if (screenType === 'betpage-3') {
        doc.querySelectorAll('.popup, .ingame__popup--bg, .betpage').forEach(el => el.classList.add('show'));
        const pBox = doc.getElementById('betPredictBox');
        const gBox = doc.getElementById('betGameBox');
        if (pBox) pBox.style.display = 'block';
        if (gBox) gBox.style.display = 'none';

        const titleImg = doc.getElementById('editorBetPageTitleImg');
        const titleWords = doc.getElementById('editorBetPageTitleWords');
        if (titleImg) titleImg.style.display = 'none';
        if (titleWords) titleWords.style.display = 'flex';
      } else if (screenType === 'betpage-2') {
        doc.querySelectorAll('.popup, .ingame__popup--bg, .betpage').forEach(el => el.classList.add('show'));
        const pBox = doc.getElementById('betPredictBox');
        const gBox = doc.getElementById('betGameBox');
        if (pBox) pBox.style.display = 'none';
        if (gBox) gBox.style.display = 'block';

        const titleImg = doc.getElementById('editorBetPageTitleImg');
        const titleWords = doc.getElementById('editorBetPageTitleWords');
        if (titleImg) titleImg.style.display = 'block';
        if (titleWords) titleWords.style.display = 'none';
      } else if (screenType === 'reward') {
        doc.querySelectorAll('.popup, .ingame__popup--bg, .reward').forEach(el => el.classList.add('show'));
      }
    }

    // ── Part 3: Generic Figma-mode screen switching (delegates to ScreenManager) ──
    this._screenManager.setScreenFigma(screenType, doc, this.iframe, {
      currentDevice: this.currentDevice,
      zoom: this.zoom,
      setZoom: (z) => this.setZoom(z),
      fitToScreen: () => this.fitToScreen(),
      // Exact Figma geometry (source of truth for size/offset; the DOM lies for
      // width:100% frames).
      screenGeometry: this.screenGeometry
    });

    // After screen change, re-apply overlay fixes and inject interactive buttons
    requestAnimationFrame(() => {
      const doc = this._getDoc();
      if (doc) this._fixFigmaOverlays(doc);
    });

    // Hide the loading mask once the focused screen's images have settled.
    if (isSwitch) {
      requestAnimationFrame(() => this._hideMaskWhenReady(screenType));
    }
  }

  // ── Betting screen helper methods ──
  _adjustBetNumber(clickedEl, iframeDoc, delta) {
    // Walk up to find a card container with number elements
    let container = clickedEl.closest('[data-figma-name]');
    if (!container) container = clickedEl.parentElement;
    for (let i = 0; i < 8 && container && container !== iframeDoc.body; i++) {
      const allNums = Array.from(container.querySelectorAll('*')).filter(el => {
        const txt = (el.textContent || '').trim();
        return /^\d+$/.test(txt) && el.children.length === 0;
      });
      if (allNums.length > 0) {
        // Pick the number closest to the clicked +/- button by position
        const btnRect = clickedEl.getBoundingClientRect();
        allNums.sort((a, b) => {
          const ra = a.getBoundingClientRect();
          const rb = b.getBoundingClientRect();
          return (Math.abs(ra.top - btnRect.top) + Math.abs(ra.left - btnRect.left))
               - (Math.abs(rb.top - btnRect.top) + Math.abs(rb.left - btnRect.left));
        });
        const numEl = allNums[0];
        let val = parseInt(numEl.textContent) || 0;
        val = Math.max(0, val + delta);
        numEl.textContent = String(val);
        if (this.onContentChange) this.onContentChange();
        return;
      }
      container = container.parentElement;
    }
  }

  /** Centralized helper to show the question/rules popup reliably (delegates to WorldCupScreens) */
  _showQuestionPopup(iframeDoc) {
    if (!iframeDoc) iframeDoc = this._getDoc();
    if (!iframeDoc) return;
    if (!this.isWorldCup) {
      const q = iframeDoc.querySelector('.popup-base.question');
      if (q) {
        iframeDoc.querySelectorAll('.popup-base').forEach(el => el.classList.remove('show'));
        q.style.zIndex = '99999';
        q.classList.add('show');
        
        const popup = iframeDoc.querySelector('.popup');
        const bg = iframeDoc.querySelector('.ingame__popup--bg');
        if (popup) {
          popup.style.zIndex = '99999';
          popup.classList.add('show');
        }
        if (bg) {
          bg.style.zIndex = '99998';
          bg.classList.add('show');
        }
        console.log('[VisualEditor] Generic question popup shown successfully');
        return;
      }
      if (!this.resolvedScreenNames || !this.resolvedScreenNames.question) {
        alert('本專案未包含「注意事項」或「活動說明」的彈窗設計稿頁面，無法開啟說明彈窗。');
        return;
      }
    }
    WorldCupScreens.showQuestionPopup(iframeDoc, this.resolvedScreenNames, (s) => this.setScreen(s));
  }

  /** Centralized helper to show the record/results popup reliably (delegates to WorldCupScreens) */
  _showRecordPopup(iframeDoc) {
    if (!iframeDoc) iframeDoc = this._getDoc();
    if (!iframeDoc) return;
    if (!this.isWorldCup) {
      const r = iframeDoc.querySelector('.popup-base.record');
      if (r) {
        iframeDoc.querySelectorAll('.popup-base').forEach(el => el.classList.remove('show'));
        r.style.zIndex = '99999';
        r.classList.add('show');
        
        const popup = iframeDoc.querySelector('.popup');
        const bg = iframeDoc.querySelector('.ingame__popup--bg');
        if (popup) {
          popup.style.zIndex = '99999';
          popup.classList.add('show');
        }
        if (bg) {
          bg.style.zIndex = '99998';
          bg.classList.add('show');
        }
        console.log('[VisualEditor] Generic record popup shown successfully');
        return;
      }
      alert('本專案不支援世足賽的「我的押注」紀錄彈窗。');
      return;
    }
    WorldCupScreens.showRecordPopup(iframeDoc, (s) => this.setScreen(s));
  }

  _handleBetClear(iframeDoc) {
    if (!iframeDoc) iframeDoc = this._getDoc();
    if (!iframeDoc) return;
    WorldCupScreens.handleBetClear(iframeDoc, this.iframe, () => { if (this.onContentChange) this.onContentChange(); });
  }

  _handleBetConfirm() {
    WorldCupScreens.handleBetConfirm(this.iframe, this.resolvedScreenNames, (s) => this.setScreen(s));
  }

  _handleBetClose() {
    WorldCupScreens.handleBetClose(this.resolvedScreenNames, (s) => this.setScreen(s));
  }

  setEditMode(enabled) {
    this.editMode = enabled;
    const iframeDoc = this._getDoc();
    if (!iframeDoc) return;

    // Toggle the edit-mode body class so screens stop clipping while editing
    // (lets objects be dragged/resized freely past the frame edge). Export is
    // unaffected — the rule is editor-only and never serialised.
    if (iframeDoc.body) iframeDoc.body.classList.toggle('editor-edit-mode', !!enabled);

    if (enabled) {
      // In edit mode: enable pointer-events on ALL elements so they can be selected/dragged
      iframeDoc.querySelectorAll('[data-figma-name]').forEach(el => {
        el.style.pointerEvents = 'auto';
      });
      // Also enable pointer-events on all visible elements for non-Figma content
      iframeDoc.querySelectorAll('*').forEach(el => {
        if (el.style.pointerEvents === 'none') {
          el.setAttribute('data-edit-restore-pe', 'none');
          el.style.pointerEvents = 'auto';
        }
      });
    } else {
      // Leaving edit mode: clear selection and restore overlay pointer-events
      iframeDoc.querySelectorAll('[data-editor-selected]').forEach(n => n.removeAttribute('data-editor-selected'));
      iframeDoc.querySelectorAll('[data-editor-hover]').forEach(n => n.removeAttribute('data-editor-hover'));
      iframeDoc.querySelectorAll('.editor-drag-resize-handle').forEach(n => n.remove());
      this.selectedElement = null;
      if (this.onSelectElement) this.onSelectElement(null);

      // Restore pointer-events that were disabled for browse mode
      iframeDoc.querySelectorAll('[data-edit-restore-pe]').forEach(el => {
        el.style.pointerEvents = el.getAttribute('data-edit-restore-pe');
        el.removeAttribute('data-edit-restore-pe');
      });
      // Re-apply Figma overlay fixes for browse mode
      this._fixFigmaOverlays(iframeDoc);
    }
  }

  getModifiedCode() {
    const iframeDoc = this._getDoc();
    if (!iframeDoc) return { html: this.currentHtml, css: this.currentCss };

    return CodeSync.getModifiedCode(iframeDoc, this.currentCss);
  }

  _showStorePopup(iframeDoc) {
    if (!iframeDoc) iframeDoc = this._getDoc();
    if (!iframeDoc) return;
    
    const popup = iframeDoc.querySelector('.popup');
    const bg = iframeDoc.querySelector('.ingame__popup--bg');
    const s = iframeDoc.querySelector('.popup-base.store');

    if (s) {
      // Hide other popups first
      iframeDoc.querySelectorAll('.popup-base').forEach(el => el.classList.remove('show'));
      
      s.style.zIndex = '99999';
      s.classList.add('show');

      if (popup) {
        popup.style.zIndex = '99999';
        popup.style.position = 'fixed';
        popup.style.top = '0';
        popup.style.left = '0';
        popup.style.width = '100%';
        popup.style.height = '100%';
        popup.classList.add('show');
      }
      if (bg) {
        bg.style.zIndex = '99998';
        bg.style.position = 'fixed';
        bg.style.top = '0';
        bg.style.left = '0';
        bg.style.width = '100%';
        bg.style.height = '100%';
        bg.classList.add('show');
      }
      console.log('[VisualEditor] Store popup shown successfully');
    }
  }

  _showCurrencyNumbers() {
    const iframeDoc = this._getDoc();
    if (!iframeDoc) return;
    
    const memberBg = iframeDoc.querySelector('[data-figma-name="member_bg"]');
    if (!memberBg) return;
    
    if (iframeDoc.getElementById('custom-gold-display')) return;
    
    const goldDisplay = iframeDoc.createElement('div');
    goldDisplay.id = 'custom-gold-display';
    goldDisplay.style.position = 'absolute';
    goldDisplay.style.color = '#fff';
    goldDisplay.style.fontFamily = 'Arial, sans-serif';
    goldDisplay.style.fontSize = '18px';
    goldDisplay.style.fontWeight = 'bold';
    goldDisplay.style.zIndex = '100';
    goldDisplay.style.pointerEvents = 'none';
    goldDisplay.innerText = '123,456';
    
    const diamondDisplay = iframeDoc.createElement('div');
    diamondDisplay.id = 'custom-diamond-display';
    diamondDisplay.style.position = 'absolute';
    diamondDisplay.style.color = '#fff';
    diamondDisplay.style.fontFamily = 'Arial, sans-serif';
    diamondDisplay.style.fontSize = '18px';
    diamondDisplay.style.fontWeight = 'bold';
    diamondDisplay.style.zIndex = '100';
    diamondDisplay.style.pointerEvents = 'none';
    diamondDisplay.innerText = '9,999';
    
    const left = parseFloat(memberBg.style.left) || 0;
    const top = parseFloat(memberBg.style.top) || 0;
    const width = parseFloat(memberBg.style.width) || memberBg.offsetWidth || 1121;
    const height = parseFloat(memberBg.style.height) || memberBg.offsetHeight || 81;
    
    goldDisplay.style.left = `${left + width * 0.58}px`;
    goldDisplay.style.top = `${top + height * 0.28}px`;
    goldDisplay.style.width = `${width * 0.12}px`;
    goldDisplay.style.textAlign = 'center';
    
    diamondDisplay.style.left = `${left + width * 0.81}px`;
    diamondDisplay.style.top = `${top + height * 0.28}px`;
    diamondDisplay.style.width = `${width * 0.1}px`;
    diamondDisplay.style.textAlign = 'center';
    
    memberBg.parentNode.insertBefore(goldDisplay, memberBg.nextSibling);
    memberBg.parentNode.insertBefore(diamondDisplay, goldDisplay.nextSibling);
  }

  _initNonWorldCupFeatures() {
    const iframeDoc = this._getDoc();
    if (!iframeDoc) return;
    
    const roleEl = iframeDoc.querySelector('[data-figma-name="icon_role"]');
    if (!roleEl) return;
    
    const sqEl = iframeDoc.querySelector('[data-figma-name="s1"]') ||
                 iframeDoc.querySelector('[data-figma-name="s_1"]') ||
                 iframeDoc.querySelector('[data-figma-name="square1"]');
    if (sqEl) {
      setTimeout(() => {
        const bounds = sqEl.getBoundingClientRect();
        const parentRect = roleEl.parentElement.getBoundingClientRect();
        const targetLeft = bounds.left - parentRect.left + bounds.width / 2 - roleEl.offsetWidth / 2;
        const targetTop = bounds.top - parentRect.top + bounds.height / 2 - roleEl.offsetHeight / 2;
        roleEl.style.left = `${targetLeft}px`;
        roleEl.style.top = `${targetTop}px`;
        window._currentSquare = 1;
      }, 500);
    }
  }

  _handleRoll(times = 1) {
    const iframeDoc = this._getDoc();
    if (!iframeDoc) return;
    
    const roleEl = iframeDoc.querySelector('[data-figma-name="icon_role"]');
    if (!roleEl) {
      console.warn('[VisualEditor] icon_role element not found for board game simulation.');
      return;
    }
    
    if (!roleEl.style.transition) {
      roleEl.style.transition = 'left 0.3s ease-in-out, top 0.3s ease-in-out';
    }
    
    const cost = times === 1 ? 300 : 3000;
    const goldDisplay = iframeDoc.getElementById('custom-gold-display');
    if (goldDisplay) {
      let currentVal = parseInt(goldDisplay.innerText.replace(/,/g, '')) || 123456;
      currentVal = Math.max(0, currentVal - cost);
      goldDisplay.innerText = currentVal.toLocaleString();
    }
    
    let totalRoll = 0;
    if (times === 1) {
      totalRoll = Math.floor(Math.random() * 6) + 1;
      alert(`🎲 擲骰子得到 ${totalRoll} 點！`);
    } else {
      totalRoll = Math.floor(Math.random() * 20) + 10;
      alert(`🎲 骰全部！前進 ${totalRoll} 步！`);
    }
    
    let currentSquare = window._currentSquare || 1;
    let delay = 0;
    
    const getSquarePosition = (num) => {
      let sqEl = iframeDoc.querySelector(`[data-figma-name="s${num}"]`) ||
                 iframeDoc.querySelector(`[data-figma-name="s_${num}"]`) ||
                 iframeDoc.querySelector(`[data-figma-name="square${num}"]`);
      if (sqEl) return sqEl.getBoundingClientRect();
      
      let prevNum = num - 1;
      let nextNum = num + 1;
      let prevEl = null, nextEl = null;
      while (prevNum >= 1 && !prevEl) {
        prevEl = iframeDoc.querySelector(`[data-figma-name="s${prevNum}"]`) || iframeDoc.querySelector(`[data-figma-name="square${prevNum}"]`);
        prevNum--;
      }
      while (nextNum <= 24 && !nextEl) {
        nextEl = iframeDoc.querySelector(`[data-figma-name="s${nextNum}"]`) || iframeDoc.querySelector(`[data-figma-name="square${nextNum}"]`);
        nextNum++;
      }
      
      if (prevEl && nextEl) {
        const r1 = prevEl.getBoundingClientRect();
        const r2 = nextEl.getBoundingClientRect();
        return {
          left: (r1.left + r2.left) / 2,
          top: (r1.top + r2.top) / 2,
          width: (r1.width + r2.width) / 2,
          height: (r1.height + r2.height) / 2
        };
      } else if (prevEl) {
        return prevEl.getBoundingClientRect();
      } else if (nextEl) {
        return nextEl.getBoundingClientRect();
      }
      
      const memberBg = iframeDoc.querySelector('[data-figma-name="member_bg"]');
      if (memberBg) {
        const r = memberBg.getBoundingClientRect();
        return { left: r.left + 100, top: r.top + 200, width: 80, height: 80 };
      }
      return { left: 100, top: 100, width: 80, height: 80 };
    };
    
    for (let step = 0; step < totalRoll; step++) {
      currentSquare = (currentSquare % 24) + 1;
      const targetSq = currentSquare;
      
      setTimeout(() => {
        const bounds = getSquarePosition(targetSq);
        const parentRect = roleEl.parentElement.getBoundingClientRect();
        const targetLeft = bounds.left - parentRect.left + bounds.width / 2 - roleEl.offsetWidth / 2;
        const targetTop = bounds.top - parentRect.top + bounds.height / 2 - roleEl.offsetHeight / 2;
        
        roleEl.style.left = `${targetLeft}px`;
        roleEl.style.top = `${targetTop}px`;
      }, delay);
      
      delay += 200;
    }
    
    window._currentSquare = currentSquare;
  }

  _getDoc() {
    try { return this.iframe.contentDocument || this.iframe.contentWindow?.document; }
    catch { return null; }
  }
}
