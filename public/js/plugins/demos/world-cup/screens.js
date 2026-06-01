/**
 * @module WorldCupScreens
 * @description World Cup betting game specific screen logic.
 * Contains all jQuery-based screen switching, popup show/hide,
 * bet confirm/clear, and bet button injection for the World Cup demo.
 */

export const WorldCupScreens = {
  /**
   * Return the list of screen definitions for the World Cup game.
   * Used to populate the screen selector dropdown.
   * @returns {Array<{value: string, label: string, type: string}>}
   */
  getScreenDefinitions() {
    return [
      { value: 'main', label: '主畫面', type: 'frame' },
      { value: 'main-allactive', label: '主畫面 (全開)', type: 'variant' },
      { value: 'main-allended', label: '主畫面 (全結束)', type: 'variant' },
      { value: 'question', label: '📋 活動說明', type: 'virtual' },
      { value: 'record', label: '📊 查看結果', type: 'virtual' },
      { value: 'betpage-3', label: '投注畫面 (分組賽)', type: 'popup' },
      { value: 'betpage-2', label: '投注畫面 (淘汰賽)', type: 'popup' },
      { value: 'reward', label: '🏆 領獎畫面', type: 'popup' },
    ];
  },

  /**
   * Handle game-specific screen switching via jQuery.
   * This is the LOCAL/ingame mode path. Returns true if handled, false otherwise.
   *
   * @param {Document}  doc         — The iframe document
   * @param {Window}    win         — The iframe window (with jQuery)
   * @param {string}    screenType  — The screen type to switch to
   * @param {Object}    helpers     — Helper callbacks from the editor
   * @param {Function}  helpers.showQuestionPopup  — Show question popup
   * @param {Function}  helpers.showRecordPopup    — Show record popup
   * @returns {boolean} true if the screen was handled by this method
   */
  setScreen(doc, win, screenType, helpers = {}) {
    const $ = win && win.$;
    if (!$) return false;

    // If jQuery is loaded in the iframe, use it to ensure everything transitions cleanly
    $('.popup, .ingame__popup--bg, .popup__main').removeClass('show');

    if (screenType === 'main') {
      // Mixed state - restore original classes from server render
      $('.gamemain-bet .swiper-slide').each(function() {
        const orig = $(this).data('orig-class');
        if (orig !== undefined) {
          $(this).attr('class', orig);
        }
        $(this).find('.betbox__BetBtn').css('display', '');
        $(this).find('ul.marquee').each(function() {
          const origMq = $(this).data('orig-class');
          if (origMq !== undefined) $(this).attr('class', origMq);
        });
        $(this).find('li').each(function() {
          const origLi = $(this).data('orig-class');
          if (origLi !== undefined) $(this).attr('class', origLi);
          $(this).css({position: '', opacity: ''});
        });
      });
    } else if (screenType === 'main-allactive') {
      // All cards in active betting state
      $('.gamemain-bet .swiper-slide').each(function() {
        if ($(this).data('orig-class') === undefined) {
          $(this).data('orig-class', $(this).attr('class'));
        }
        $(this).removeClass('off winbet');
        $(this).find('.betbox__BetBtn').css('display', '');
        const $mq = $(this).find('ul.marquee');
        if ($mq.data('orig-class') === undefined) $mq.data('orig-class', $mq.attr('class'));
        $mq.removeClass('has-winner');
        $(this).find('li').each(function() {
          if ($(this).data('orig-class') === undefined) $(this).data('orig-class', $(this).attr('class'));
          $(this).removeClass('win').css({position: '', opacity: ''});
        });
      });
    } else if (screenType === 'main-allended') {
      // All cards in bet-ended state
      $('.gamemain-bet .swiper-slide').each(function() {
        if ($(this).data('orig-class') === undefined) {
          $(this).data('orig-class', $(this).attr('class'));
        }
        $(this).addClass('off');
        $(this).find('.betbox__BetBtn').css('display', 'none');
      });
    } else if (screenType === 'question') {
      if (helpers.showQuestionPopup) helpers.showQuestionPopup(doc);
    } else if (screenType === 'record') {
      if (helpers.showRecordPopup) helpers.showRecordPopup(doc);
      if (typeof win.renderRecord === 'function') {
        win.renderRecord();
      }
    } else if (screenType === 'betpage-3') {
      $('.popup, .ingame__popup--bg, .betpage').addClass('show');
      $('#betPredictBox').show();
      $('#betGameBox').hide();
      $('#editorBetPageTitleImg').hide();
      $('#editorBetPageTitleWords').show();
    } else if (screenType === 'betpage-2') {
      $('.popup, .ingame__popup--bg, .betpage').addClass('show');
      $('#betPredictBox').hide();
      $('#betGameBox').show();
      $('#editorBetPageTitleImg').show();
      $('#editorBetPageTitleWords').hide();
    } else if (screenType === 'reward') {
      $('.popup, .ingame__popup--bg, .reward').addClass('show');
    }

    return true;
  },

  /**
   * Show the question/rules popup reliably.
   * Tries iframe native function first, then resolved Figma screen, then DOM manipulation.
   *
   * @param {Document}  iframeDoc           — The iframe document
   * @param {Object}    resolvedScreenNames — Resolved screen name mappings
   * @param {Function}  setScreen           — Callback to switch screens (for fallback)
   */
  showQuestionPopup(iframeDoc, resolvedScreenNames, setScreen) {
    if (!iframeDoc) return;

    const iframeWin = iframeDoc.defaultView || iframeDoc.parentWindow;
    if (iframeWin && typeof iframeWin.question === 'function') {
      console.log('[WorldCupScreens] Calling iframe native question()');
      iframeWin.question();
      return;
    }

    // Try resolved Figma screen name first (Figma mode)
    if (resolvedScreenNames.question) {
      console.log('[WorldCupScreens] Switching to resolved question screen:', resolvedScreenNames.question);
      const select = window.parent.document.getElementById('select-editor-screen');
      if (select) {
        for (const opt of select.options) {
          if (opt.value === resolvedScreenNames.question) {
            select.value = opt.value;
            break;
          }
        }
      }
      if (setScreen) setScreen(resolvedScreenNames.question);
      return;
    }

    const popup = iframeDoc.querySelector('.popup');
    const bg = iframeDoc.querySelector('.ingame__popup--bg');
    const q = iframeDoc.querySelector('.popup-base.question') || iframeDoc.querySelector('.popup__main.question');

    if (q) {
      q.style.zIndex = '99999';
      q.classList.add('show');

      if (popup) {
        // Ensure popup is on top of all Figma content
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
      console.log('[WorldCupScreens] Question popup shown successfully');
    } else {
      console.warn('[WorldCupScreens] Popup elements not found:', { popup: !!popup, bg: !!bg, q: !!q });
      // Fallback: show via setScreen
      if (setScreen) setScreen('question');
    }
  },

  /**
   * Show the record/results popup reliably.
   *
   * @param {Document}  iframeDoc           — The iframe document
   * @param {Function}  setScreen           — Callback to switch screens (for fallback)
   */
  showRecordPopup(iframeDoc, setScreen) {
    if (!iframeDoc) return;

    const iframeWin = iframeDoc.defaultView || iframeDoc.parentWindow;
    if (iframeWin && typeof iframeWin.record === 'function') {
      console.log('[WorldCupScreens] Calling iframe native record()');
      iframeWin.record();
      return;
    }

    const popup = iframeDoc.querySelector('.popup');
    const bg = iframeDoc.querySelector('.ingame__popup--bg');
    const r = iframeDoc.querySelector('.popup-base.record') || iframeDoc.querySelector('.popup__main.record') || iframeDoc.querySelector('.popup__main.reward');

    if (r) {
      r.style.zIndex = '99999';
      r.classList.add('show');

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
      console.log('[WorldCupScreens] Record popup shown successfully');
    } else {
      console.warn('[WorldCupScreens] Record popup elements not found:', { popup: !!popup, bg: !!bg, r: !!r });
      if (setScreen) setScreen('record');
    }
  },

  /**
   * Handle bet confirmation.
   * Collects bet totals via jQuery, and returns to main screen if bets were placed.
   *
   * @param {HTMLIFrameElement} iframe              — The preview iframe
   * @param {Object}            resolvedScreenNames — Resolved screen name mappings
   * @param {Function}          setScreen           — Callback to switch screens
   * @returns {boolean} true if bets were confirmed, false if no bets placed
   */
  handleBetConfirm(iframe, resolvedScreenNames, setScreen) {
    const win = iframe.contentWindow;
    const $ = win && win.$;
    const iframeDoc = iframe.contentDocument || (iframe.contentWindow && iframe.contentWindow.document);

    // Collect bet data summary for feedback
    let totalBets = 0;
    if ($ && $('.betNum').length > 0) {
      // Local mode: collect from jQuery input elements
      $('.betNum').each(function() {
        totalBets += parseInt($(this).val()) || 0;
      });
    } else if (iframeDoc) {
      // Figma mode: collect numeric text from visible betting screen
      const betScreen = iframeDoc.querySelector('[data-figma-name*="投注畫面"]');
      if (betScreen && betScreen.style.display !== 'none') {
        betScreen.querySelectorAll('*').forEach(el => {
          const txt = (el.textContent || '').trim();
          if (/^\d+$/.test(txt) && el.children.length === 0 && parseInt(txt) > 0) {
            totalBets += parseInt(txt);
          }
        });
      }
    }

    console.log('[WorldCupScreens] Bet confirmed with total:', totalBets);

    // Return to main screen (Figma demo mode doesn't need real validation)
    const select = window.parent.document.getElementById('select-editor-screen');
    let mainScreenValue = resolvedScreenNames.main;
    if (select) {
      for (const opt of select.options) {
        if (opt.value.includes('主畫面')) { mainScreenValue = opt.value; select.value = opt.value; break; }
      }
    }
    if (setScreen) setScreen(mainScreenValue);
    return true;
  },

  /**
   * Handle bet clear/reset.
   * Resets all .betNum inputs to 0 and clears Figma numeric text elements.
   *
   * @param {Document}          iframeDoc           — The iframe document
   * @param {HTMLIFrameElement} iframe              — The preview iframe
   * @param {Function}          onContentChange    — Callback when content changes
   */
  handleBetClear(iframeDoc, iframe, onContentChange) {
    if (!iframeDoc) return;

    const win = iframe.contentWindow;
    const $ = win && win.$;

    // Local mode: reset .betNum inputs via jQuery
    if ($) {
      $('.betNum').val('0');
      $('.btn-reduce').addClass('off');
    }

    // Figma mode: reset numeric text elements in the visible betting screen
    const screenEl = iframeDoc.querySelector('[data-figma-name*="投注畫面"]');
    if (screenEl && screenEl.style.display !== 'none') {
      screenEl.querySelectorAll('*').forEach(el => {
        const txt = (el.textContent || '').trim();
        if (/^\d+$/.test(txt) && el.children.length === 0 && parseInt(txt) > 0) {
          el.textContent = '0';
        }
      });
    }
    if (onContentChange) onContentChange();
    console.log('[WorldCupScreens] Bet amounts cleared');
  },

  /**
   * Handle bet close — return to main screen.
   *
   * @param {Object}   resolvedScreenNames — Resolved screen name mappings
   * @param {Function} setScreen           — Callback to switch screens
   */
  handleBetClose(resolvedScreenNames, setScreen) {
    const select = window.parent.document.getElementById('select-editor-screen');
    let mainScreenValue = resolvedScreenNames.main;
    if (select) {
      for (const opt of select.options) {
        if (opt.value.includes('主畫面')) { mainScreenValue = opt.value; select.value = opt.value; break; }
      }
    }
    if (setScreen) setScreen(mainScreenValue);
  },

  /**
   * Clean up any previously injected UI elements from betting cards.
   * The Figma design's own images already contain the +/- visuals,
   * so we do NOT inject additional buttons or overlays.
   *
   * @param {Document} doc — The iframe document
   */
  injectBetButtons(doc) {
    // Remove any previously injected elements (from earlier code versions)
    doc.querySelectorAll('.injected-bet-btn, .injected-overlay-btn, .injected-minus-cover, .injected-minus-bar').forEach(el => el.remove());
  },
};
