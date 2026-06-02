/**
 * @module ScreenManager
 * @description Generic (non-game-specific) screen switching logic.
 * Handles Figma screen name resolution, visibility toggling of top-level
 * frames, popup overlay positioning, container dimension adjustments,
 * and fixing pointer-events on decorative overlays.
 */

export class ScreenManager {
  constructor() {
    this.currentScreen = 'main';

    /** Resolved Figma screen names (mapped from generic keys to actual data-figma-name values) */
    this.resolvedScreenNames = {
      main: '主畫面 1',
      bet1: '投注畫面1 1',
      bet2: '投注畫面2 1'
    };

    /** Callback fired after a screen change completes */
    this.onScreenChange = null;
  }

  /**
   * Resolve Figma screen names from iframe document.
   * Looks at top-level [data-figma-name] children and matches
   * against known patterns for main, bet1, bet2, and question screens.
   * @param {Document} iframeDoc
   */
  resolveFigmaScreenNames(iframeDoc) {
    if (!iframeDoc) return;

    // Default fallback values
    this.resolvedScreenNames = {
      main: '主畫面 1',
      bet1: '投注畫面1 1',
      bet2: '投注畫面2 1'
    };

    const rootEl = iframeDoc.body.querySelector('[data-figma-name]');
    if (rootEl) {
      const topChildren = rootEl.querySelectorAll(':scope > [data-figma-name]');
      if (topChildren.length > 0) {
        const topList = Array.from(topChildren);

        // Find main screen: matches '主畫面' or case-insensitive synonyms
        const mainEl = topList.find(el => {
          const name = (el.getAttribute('data-figma-name') || '').toLowerCase();
          return name.includes('主畫面') || name.includes('main') || name.includes('desktop') || name.includes('home') || name.includes('ingame') || name.includes('in-game') || name.includes('game');
        });
        if (mainEl) {
          this.resolvedScreenNames.main = mainEl.getAttribute('data-figma-name');
        }

        // Find bet1 screen: matches '投注畫面1' or case-insensitive synonyms
        const bet1El = topList.find(el => {
          const name = (el.getAttribute('data-figma-name') || '').toLowerCase();
          return name.includes('投注畫面1') || name.includes('bet1') || name.includes('predict');
        });
        if (bet1El) {
          this.resolvedScreenNames.bet1 = bet1El.getAttribute('data-figma-name');
        }

        // Find bet2 screen: matches '投注畫面2' or case-insensitive synonyms
        const bet2El = topList.find(el => {
          const name = (el.getAttribute('data-figma-name') || '').toLowerCase();
          return name.includes('投注畫面2') || name.includes('bet2') || name.includes('game');
        });
        if (bet2El) {
          this.resolvedScreenNames.bet2 = bet2El.getAttribute('data-figma-name');
        }

        // Find question/popup screen: matches '彈窗', '說明', 'popup', 'question'
        const questionEl = topList.find(el => {
          const name = (el.getAttribute('data-figma-name') || '').toLowerCase();
          return name.includes('彈窗') || name.includes('說明') || name.includes('popup') || name.includes('question') || name.includes('注意事項');
        });
        if (questionEl) {
          this.resolvedScreenNames.question = questionEl.getAttribute('data-figma-name');
        }
      }
    }
    console.log('[ScreenManager] Dynamically resolved screen names: main=' + this.resolvedScreenNames.main + ', bet1=' + this.resolvedScreenNames.bet1 + ', bet2=' + this.resolvedScreenNames.bet2 + ', question=' + (this.resolvedScreenNames.question || 'N/A'));
  }

  /**
   * Figma-mode screen switching.
   * Handles showing/hiding top-level frames, popup overlays,
   * and adjusting container dimensions.
   *
   * @param {string}  screenType  — The screen key or data-figma-name to switch to
   * @param {Document} doc        — The iframe document
   * @param {HTMLIFrameElement} iframe — The preview iframe element
   * @param {Object}  opts       — Additional options
   * @param {Object}  opts.currentDevice  — Current device preset { width, height }
   * @param {number}  opts.zoom           — Current zoom level
   * @param {Function} opts.setZoom       — Callback to set zoom level
   * @param {Function} opts.fitToScreen   — Callback to fit to screen
   */
  setScreenFigma(screenType, doc, iframe, opts = {}) {
    if (!doc) return;

    const rootEl = doc.body.querySelector('[data-figma-name]');
    if (!rootEl) return;

    const topChildren = rootEl.querySelectorAll(':scope > [data-figma-name]');
    if (topChildren.length === 0) return;

    // Save original root dimensions on first use
    if (!rootEl._origWidth) {
      rootEl._origWidth = rootEl.style.width;
      rootEl._origHeight = rootEl.style.height;
    }

    // Find the selected screen element
    const selectedScreenEl = Array.from(topChildren).find(el =>
      el.getAttribute('data-figma-name') === screenType
    );

    // Find the anchor main screen element (prioritize matched name, fallback to first frame-like layer)
    const mainScreenEl = Array.from(topChildren).find(el => {
      const fname = (el.getAttribute('data-figma-name') || '').toLowerCase();
      return fname.includes('主畫面') ||
             fname.includes('main') ||
             fname.includes('desktop') ||
             fname.includes('home') ||
             fname.includes('ingame') ||
             fname.includes('in-game') ||
             fname.includes('game') ||
             el.getAttribute('data-figma-name') === this.resolvedScreenNames.main;
    }) || Array.from(topChildren).find(el => {
      const isFrameOrGroup = el.classList.contains('frame') || el.classList.contains('group') || el.tagName.toLowerCase() === 'div';
      const w = el.offsetWidth || 0;
      return isFrameOrGroup && w > 200;
    });

    const mainScreenName = mainScreenEl ? mainScreenEl.getAttribute('data-figma-name') : this.resolvedScreenNames.main;

    // Determine if the selected screen is a popup overlay
    const isSelectedPopup = screenType !== mainScreenName && (
      screenType.includes('投注') ||
      screenType.includes('材料合成') ||
      screenType.includes('合成') ||
      screenType.toLowerCase().includes('popup') ||
      screenType.toLowerCase().includes('modal') ||
      screenType.toLowerCase().includes('dialog') ||
      screenType.toLowerCase().includes('betpage') ||
      screenType === 'betpage-3' ||
      screenType === 'betpage-2' ||
      (selectedScreenEl && mainScreenEl && (selectedScreenEl.offsetWidth < mainScreenEl.offsetWidth || selectedScreenEl.offsetHeight < mainScreenEl.offsetHeight))
    );

    // Extract all top-level children that act as valid screen layers (frames/groups)
    const screenNames = Array.from(topChildren)
      .map(el => el.getAttribute('data-figma-name'))
      .filter(name => {
        if (!name) return false;
        const el = Array.from(topChildren).find(x => x.getAttribute('data-figma-name') === name);
        const isFrame = el.classList.contains('frame') || el.classList.contains('group') || el.tagName.toLowerCase() === 'div';
        const bounds = el.getBoundingClientRect();
        const w = bounds.width || parseFloat(el.style.width) || parseFloat(el.getAttribute('width')) || 0;
        const h = bounds.height || parseFloat(el.style.height) || parseFloat(el.getAttribute('height')) || 0;
        return isFrame && (w > 200 && h > 200 || w === 0);
      });

    if (screenType === '__all__') {
      // Show all screen frames, hide others
      topChildren.forEach(el => {
        const name = el.getAttribute('data-figma-name') || '';
        if (screenNames.includes(name)) {
          el.style.display = 'block';
          el.style.position = '';
          el.style.left = '';
          el.style.top = '';
          el.style.zIndex = '';
        } else {
          el.style.display = 'none';
        }
      });
      // Reset root container offset
      rootEl.style.transform = '';
      rootEl.style.transformOrigin = '';
      if (rootEl._origWidth) {
        rootEl.style.width = rootEl._origWidth;
        rootEl.style.height = rootEl._origHeight;

        const container = document.getElementById('preview-frame-container');
        if (container && opts.currentDevice) {
          container.style.width = `${opts.currentDevice.width}px`;
          container.style.maxWidth = `${opts.currentDevice.width}px`;
          container.style.height = `${opts.currentDevice.height}px`;
        }
        if (iframe && opts.currentDevice) {
          iframe.style.width = `${opts.currentDevice.width}px`;
          iframe.style.height = `${opts.currentDevice.height}px`;
        }

        requestAnimationFrame(() => {
          if (opts.fitToScreen) opts.fitToScreen();
        });
      }
    } else {
      // Special mapping for legacy betting screens if selected
      let isLegacyBet1 = (screenType === 'betpage-3' || (screenType || '').includes('投注畫面1') || screenType === this.resolvedScreenNames.bet1);
      let isLegacyBet2 = (screenType === 'betpage-2' || (screenType || '').includes('投注畫面2') || screenType === this.resolvedScreenNames.bet2);

      topChildren.forEach(el => {
        const name = el.getAttribute('data-figma-name') || '';
        const isMain = name === mainScreenName;

        let isSelected = name === screenType ||
                         (isLegacyBet1 && (name.includes('投注畫面1') || name === this.resolvedScreenNames.bet1)) ||
                         (isLegacyBet2 && (name.includes('投注畫面2') || name === this.resolvedScreenNames.bet2));

        if (isSelected) {
          el.style.display = 'block';
          if (isSelectedPopup && mainScreenEl) {
            const compMain = doc.defaultView.getComputedStyle(mainScreenEl);
            el.style.position = 'absolute';
            el.style.left = compMain.left;
            el.style.top = compMain.top;
            el.style.zIndex = '999';
          } else {
            el.style.zIndex = '1';
          }
        } else if (isMain) {
          el.style.display = isSelectedPopup ? 'block' : 'none';
          el.style.zIndex = '1';
        } else if (screenNames.includes(name)) {
          el.style.display = 'none';
        } else {
          el.style.display = 'none';
        }
      });

      const bg = doc.querySelector('.ingame__popup--bg');
      if (bg) {
        if (screenType === 'question' || screenType === 'record' || screenType === 'reward') {
          bg.classList.add('show');
        } else {
          bg.classList.remove('show');
        }
      }

      // Adjust viewport to focus on the selected or main screen
      const focusScreenEl = (selectedScreenEl && !isSelectedPopup) ? selectedScreenEl : mainScreenEl;
      if (focusScreenEl) {
        const computed = doc.defaultView.getComputedStyle(focusScreenEl);
        const childLeft = parseInt(computed.left) || 0;
        const childTop = parseInt(computed.top) || 0;
        const childWidth = focusScreenEl.offsetWidth || parseInt(computed.width) || 0;
        const childHeight = focusScreenEl.offsetHeight || parseInt(computed.height) || 0;

        rootEl.style.transform = `translate(${-childLeft}px, ${-childTop}px)`;
        rootEl.style.transformOrigin = 'top left';

        if (childWidth > 0 && childHeight > 0) {
          rootEl.style.width = `${childWidth}px`;
          rootEl.style.height = `${childHeight}px`;

          const container = document.getElementById('preview-frame-container');
          if (container) {
            container.style.width = `${childWidth}px`;
            container.style.maxWidth = `${childWidth}px`;
            container.style.height = `${childHeight}px`;
          }
          if (iframe) {
            iframe.style.width = `${childWidth}px`;
            iframe.style.height = `${childHeight}px`;
          }

          requestAnimationFrame(() => {
            // Keep the current zoom level instead of fitting to screen
            if (opts.setZoom) opts.setZoom(opts.zoom || 100);
          });
        }
      }
    }
  }

  /**
   * Fix Figma overlay issues - make interactive elements clickable
   * even when decorative layers cover them.
   *
   * @param {Document} doc           — The iframe document
   * @param {boolean}  isFigmaMode   — Whether we're in Figma mode
   * @param {Object}   [config]      — Optional configuration
   * @param {string[]} [config.overlayNames]      — Decorative element names to disable pointer-events on
   * @param {string[]} [config.interactiveNames]   — Element names that must receive clicks
   * @param {Function} [config.onAfterFix]         — Callback after overlay fixes are applied
   */
  fixFigmaOverlays(doc, isFigmaMode, config = {}) {
    if (!doc) return;
    if (isFigmaMode === false) return; // Skip in local HTML mode

    // Decorative/overlay element names that should not intercept clicks
    const OVERLAY_NAMES = config.overlayNames || [
      '亮', 'win', '群組 56', '左右按鈕', 'body-bg', 'BG', '群組 44', '矩形 3', '總投組數', '總投注數'
    ];

    // Interactive element names that MUST receive clicks
    const INTERACTIVE_NAMES = config.interactiveNames || [
      '注意事項', '說明', '規則', 'btn_question',
      'btn_result', '查看結果',
      'btn_ok', '投注', '押注', 'betbtn',
      'btn_betall', 'btn_reselect', 'betall', 'reselect',
      'btn_close', 'close',
      'switch', 'top_l', '切分組', '賽季', 'dropdown',
      '下方__按鈕', '下方按鈕', '+'
    ];

    const allFigmaEls = doc.querySelectorAll('[data-figma-name]');
    allFigmaEls.forEach(el => {
      const fname = el.getAttribute('data-figma-name') || '';
      const fnameLower = fname.toLowerCase();

      // Check if this is a large layout/container frame
      const isContainer = fnameLower.includes('主畫面') ||
                          fnameLower.includes('投注畫面') ||
                          fnameLower.includes('page') ||
                          el.classList.contains('page') ||
                          (el.tagName.toLowerCase() === 'div' && (el.offsetWidth > 400 || el.offsetHeight > 400));
      if (isContainer) {
        el.style.pointerEvents = 'none';
      }

      // Check if this is a decorative overlay
      if (OVERLAY_NAMES.some(n => fname === n || fnameLower === n.toLowerCase())) {
        el.style.pointerEvents = 'none';
      }

      // Ensure interactive elements can receive clicks
      if (INTERACTIVE_NAMES.some(n => fnameLower.includes(n.toLowerCase()))) {
        el.style.pointerEvents = 'auto';
        el.style.cursor = 'pointer';
        const currentZ = parseInt(el.style.zIndex) || 0;
        if (currentZ < 50) {
          el.style.zIndex = '50';
        }
      }
    });

    if (config.onAfterFix) {
      config.onAfterFix(doc);
    }

    console.log('[ScreenManager] Fixed overlay pointer-events');
  }

  /**
   * Attach direct click handlers to detected interactive elements.
   * Uses configurable button patterns to find elements by data-figma-name or CSS class,
   * then binds the provided callbacks.
   *
   * @param {Document} doc        — The iframe document
   * @param {Object}   callbacks  — Handler callbacks keyed by action type
   * @param {Function} [callbacks.onQuestion]      — Called when question/rules button is clicked
   * @param {Function} [callbacks.onRecord]         — Called when record/results button is clicked
   * @param {Function} [callbacks.onClose]          — Called when close button is clicked
   * @param {Function} [callbacks.onConfirm]        — Called when confirm/bet-all button is clicked
   * @param {Function} [callbacks.onClear]          — Called when clear/reselect button is clicked
   * @param {Function} [callbacks.onBetClick]       — Called when a bet button on main cards is clicked
   * @param {Object}   [buttonPatterns]             — Custom patterns for detecting interactive elements
   * @param {string[]} [buttonPatterns.question]    — Patterns for question/rules buttons
   * @param {string[]} [buttonPatterns.record]      — Patterns for record/results buttons
   * @param {string[]} [buttonPatterns.close]       — Patterns for close buttons
   * @param {string[]} [buttonPatterns.confirm]     — Patterns for confirm buttons
   * @param {string[]} [buttonPatterns.clear]       — Patterns for clear/reselect buttons
   */
  attachDirectHandlers(doc, callbacks = {}, buttonPatterns = {}) {
    // Helper to find elements by partial data-figma-name match OR CSS class match
    const findByName = (pattern) => {
      const results = [];
      const patternLower = pattern.toLowerCase();
      // Search by data-figma-name
      doc.querySelectorAll('[data-figma-name]').forEach(el => {
        const fname = (el.getAttribute('data-figma-name') || '').toLowerCase();
        if (fname.includes(patternLower)) results.push(el);
      });
      // Also search by CSS class (for local mode ASPX elements)
      doc.querySelectorAll('[class]').forEach(el => {
        if (results.includes(el)) return; // skip duplicates
        const cls = (el.getAttribute('class') || '').toLowerCase();
        if (cls.includes(patternLower)) results.push(el);
      });
      return results;
    };

    // Default patterns
    const patterns = {
      question: buttonPatterns.question || [
        '注意事項', '活動說明', '規則說明',
        'btn_question', 'btn__question', 'btn-question',
        'rule', '?', '❓'
      ],
      record: buttonPatterns.record || [
        'btn_result', 'btn__result', 'btn_record', 'btn__record',
        'btn-result', '查看結果', '歷史紀錄', '我的押注', 'record'
      ],
      close: buttonPatterns.close || [
        'btn_close', 'btn__close', 'btn-close', 'close', '關閉'
      ],
      confirm: buttonPatterns.confirm || [
        'btn_betall', 'btn__betall', 'btn-betall',
        'btn_betsure', 'btn_confirm', 'btn__confirm', 'btn-confirm',
        '確定', '確認', 'betall'
      ],
      clear: buttonPatterns.clear || [
        'btn_reselect', 'btn__reselect', 'btn-reselect',
        'btn_betclear', '重新選擇', '重選', 'reselect'
      ]
    };

    // ── 說明 / 注意事項 button ──
    if (callbacks.onQuestion) {
      const ruleButtons = [];
      patterns.question.forEach(p => ruleButtons.push(...findByName(p)));
      const uniqueRuleButtons = [...new Set(ruleButtons)];
      uniqueRuleButtons.forEach(el => {
        if (el._directHandler) return; // Prevent duplicate
        el._directHandler = true;
        el.style.pointerEvents = 'auto';
        el.style.cursor = 'pointer';
        el.style.zIndex = '100';
        el.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          console.log('[ScreenManager] Direct: 注意事項/下方按鈕 clicked, name:', el.getAttribute('data-figma-name'));
          callbacks.onQuestion(doc);
        });
      });
    }

    // ── 查看結果 / btn_result button ──
    if (callbacks.onRecord) {
      const recordButtons = [];
      patterns.record.forEach(p => recordButtons.push(...findByName(p)));
      recordButtons.forEach(el => {
        if (el._directHandler) return;
        el._directHandler = true;
        el.style.pointerEvents = 'auto';
        el.style.cursor = 'pointer';
        el.style.zIndex = '100';
        el.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          console.log('[ScreenManager] Direct: btn_result clicked');
          callbacks.onRecord(doc);
        });
      });
    }

    // ── btn_close button ──
    if (callbacks.onClose) {
      const closeButtons = [];
      patterns.close.forEach(p => closeButtons.push(...findByName(p)));
      closeButtons.forEach(el => {
        if (el._directHandler) return;
        el._directHandler = true;
        el.style.pointerEvents = 'auto';
        el.style.cursor = 'pointer';
        el.style.zIndex = '100';
        el.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          console.log('[ScreenManager] Direct: btn_close clicked');
          callbacks.onClose(doc);
        });
      });
    }

    // ── btn_betall / btn_betSure (確定押注) button ──
    if (callbacks.onConfirm) {
      const confirmButtons = [];
      patterns.confirm.forEach(p => confirmButtons.push(...findByName(p)));
      confirmButtons.forEach(el => {
        if (el._directHandler) return;
        el._directHandler = true;
        el.style.pointerEvents = 'auto';
        el.style.cursor = 'pointer';
        el.style.zIndex = '100';
        el.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          console.log('[ScreenManager] Direct: btn_betall (確認) clicked');
          callbacks.onConfirm();
        });
      });
    }

    // ── btn_reselect / btn_betClear (重新選擇) button ──
    if (callbacks.onClear) {
      const resetButtons = [];
      patterns.clear.forEach(p => resetButtons.push(...findByName(p)));
      resetButtons.forEach(el => {
        if (el._directHandler) return;
        el._directHandler = true;
        el.style.pointerEvents = 'auto';
        el.style.cursor = 'pointer';
        el.style.zIndex = '100';
        el.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          console.log('[ScreenManager] Direct: btn_reselect (重新選擇) clicked');
          callbacks.onClear(doc);
        });
      });
    }

    // ── betbox__BetBtn (投注 button on main cards) ── for local mode
    if (callbacks.onBetClick) {
      doc.querySelectorAll('.betbox__BetBtn').forEach(el => {
        if (el._directHandler) return;
        el._directHandler = true;
        el.style.pointerEvents = 'auto';
        el.style.cursor = 'pointer';
        el.style.zIndex = '100';
        el.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          console.log('[ScreenManager] Direct: betbox__BetBtn clicked');
          callbacks.onBetClick(el, e);
        });
      });
    }

    // Log all data-figma-name values for debugging
    const allFigmaNames = [];
    doc.querySelectorAll('[data-figma-name]').forEach(el => {
      allFigmaNames.push(el.getAttribute('data-figma-name'));
    });
    console.log('[ScreenManager] Attached direct handlers. All figma-names in DOM (' + allFigmaNames.length + '): ' + allFigmaNames.slice(0, 30).join(', '));
  }
}
