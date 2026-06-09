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

    /**
     * The currently focused screen's geometry, captured by setScreenFigma so a
     * later reapplyFocus() (after a manual zoom) can re-assert the focus translate
     * WITHOUT resetting the user's zoom. Null when no single screen is focused
     * (e.g. __all__ mode), so reapplyFocus() is a no-op there.
     */
    this._activeFocus = null;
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

        // Find main screen: matches common main/home page patterns
        const mainPatterns = ['主畫面', 'main', 'desktop', 'home', 'ingame', 'in-game', 'game', '活動', 'event', '首頁', 'index', 'landing'];
        const mainEl = topList.find(el => {
          const name = (el.getAttribute('data-figma-name') || '').toLowerCase();
          return mainPatterns.some(p => name.includes(p));
        });
        if (mainEl) {
          this.resolvedScreenNames.main = mainEl.getAttribute('data-figma-name');
        } else {
          // Fallback: pick the largest visible frame as main
          const win = iframeDoc.defaultView;
          let bestEl = null, bestArea = 0;
          topList.forEach(el => {
            const cs = win.getComputedStyle(el);
            const w = parseFloat(cs.width) || 0;
            const h = parseFloat(cs.height) || 0;
            if (w * h > bestArea) { bestArea = w * h; bestEl = el; }
          });
          if (bestEl) {
            this.resolvedScreenNames.main = bestEl.getAttribute('data-figma-name');
          }
        }

        // Find bet/popup screens: expanded patterns
        const bet1Patterns = ['投注畫面1', 'bet1', 'predict', '投注1', '下注1'];
        const bet1El = topList.find(el => {
          const name = (el.getAttribute('data-figma-name') || '').toLowerCase();
          return bet1Patterns.some(p => name.includes(p));
        });
        if (bet1El) {
          this.resolvedScreenNames.bet1 = bet1El.getAttribute('data-figma-name');
        }

        const bet2Patterns = ['投注畫面2', 'bet2', 'game', '投注2', '下注2'];
        const bet2El = topList.find(el => {
          const name = (el.getAttribute('data-figma-name') || '').toLowerCase();
          return bet2Patterns.some(p => name.includes(p));
        });
        if (bet2El) {
          this.resolvedScreenNames.bet2 = bet2El.getAttribute('data-figma-name');
        }

        // Find question/popup screen: expanded patterns
        const questionPatterns = ['彈窗', '說明', 'popup', 'question', '注意事項', '規則', 'rule', 'dialog', 'modal', '提示'];
        const questionEl = topList.find(el => {
          const name = (el.getAttribute('data-figma-name') || '').toLowerCase();
          return questionPatterns.some(p => name.includes(p));
        });
        if (questionEl) {
          this.resolvedScreenNames.question = questionEl.getAttribute('data-figma-name');
        }

        // Register ALL top-level frames as dynamic screen names for maximum discoverability
        topList.forEach(el => {
          const name = el.getAttribute('data-figma-name');
          if (!name) return;
          // Skip tiny elements (likely buttons/icons, not screens)
          const win2 = iframeDoc.defaultView;
          const cs = win2.getComputedStyle(el);
          const w = parseFloat(cs.width) || 0;
          const h = parseFloat(cs.height) || 0;
          if (w > 100 && h > 100) {
            // Add as a dynamic screen if not already mapped
            const isAlreadyMapped = Object.values(this.resolvedScreenNames).includes(name);
            if (!isAlreadyMapped) {
              const key = 'dynamic_' + name.replace(/\s+/g, '_').toLowerCase();
              this.resolvedScreenNames[key] = name;
            }
          }
        });
      }
    }
    console.log('[ScreenManager] Dynamically resolved screen names:', JSON.stringify(this.resolvedScreenNames));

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

    // Revert any position/display overrides from the previous switch so this one
    // starts from a clean slate (prevents a prior focus's zeroed left/top or
    // hidden siblings from leaking into the new screen).
    this._restoreScreenOverrides();

    // Clear any prior focus geometry; it's re-captured below only when a single
    // screen is actually focused. Leaving it null for __all__/unfocused states
    // makes reapplyFocus() a safe no-op there.
    this._activeFocus = null;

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
    const win = doc.defaultView;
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
      // _readGeom, not offsetWidth — these frames may be display:none here.
      const w = this._readGeom(el, win).width;
      return isFrameOrGroup && w > 200;
    });

    const mainScreenName = mainScreenEl ? mainScreenEl.getAttribute('data-figma-name') : this.resolvedScreenNames.main;

    // Determine if the selected screen is a popup overlay.
    // NOTE: only an explicit popup-type *name* qualifies. We deliberately do NOT
    // infer "popup" from size — full pages of differing heights (e.g. 兌換 1 at
    // 1400×640 vs ingamebg at 1400×1023) must each replace the view, not overlay
    // on top of another frame.
    let isSelectedPopup = screenType !== mainScreenName && (
      screenType.includes('投注') ||
      screenType.includes('材料合成') ||
      screenType.includes('合成') ||
      screenType.toLowerCase().includes('popup') ||
      screenType.toLowerCase().includes('modal') ||
      screenType.toLowerCase().includes('dialog') ||
      screenType.toLowerCase().includes('betpage') ||
      screenType === 'betpage-3' ||
      screenType === 'betpage-2'
    );

    // SIZE GATE (公版): a popup-named frame that is essentially the SAME SIZE as the
    // anchor is really a FULL PAGE (e.g. 投注畫面1 1 at 1400×788 == main), not a
    // dialog. Overlaying a full page on the anchor leaves the anchor's header/edges
    // bleeding around it and can spawn scrollbars ("旁邊多了邊框、沒適配"). Such a
    // frame must REPLACE the view (focus it, hide siblings, clip to its bounds), so
    // only keep the overlay treatment when the frame is clearly smaller than the
    // anchor in at least one axis. This is geometry-driven, hence works for any file.
    if (isSelectedPopup) {
      const byName = (opts.screenGeometry && opts.screenGeometry.byName) || null;
      const aBounds = byName && byName[mainScreenName];
      const sBounds = byName && byName[screenType];
      if (aBounds && sBounds && aBounds.width > 0 && aBounds.height > 0) {
        const nearlyFull = sBounds.width >= aBounds.width * 0.85 &&
                           sBounds.height >= aBounds.height * 0.85;
        if (nearlyFull) isSelectedPopup = false;
      }
    }

    // Extract all top-level children that act as valid screen layers (frames/groups)
    const screenNames = Array.from(topChildren)
      .map(el => el.getAttribute('data-figma-name'))
      .filter(name => {
        if (!name) return false;
        const el = Array.from(topChildren).find(x => x.getAttribute('data-figma-name') === name);
        const isFrame = el.classList.contains('frame') || el.classList.contains('group') || el.tagName.toLowerCase() === 'div';
        // _readGeom (computed px) — robust to display:none and zoom, unlike
        // offsetWidth (0 when hidden) or getBoundingClientRect (zoom-scaled).
        const g = this._readGeom(el, win);
        const w = g.width, h = g.height;
        return isFrame && (w > 200 && h > 200 || w === 0);
      });

    if (screenType === '__all__') {
      // Show all screen frames; leave non-screen elements (buttons, backgrounds) as-is
      topChildren.forEach(el => {
        const name = el.getAttribute('data-figma-name') || '';
        if (screenNames.includes(name)) {
          el.style.display = 'block';
          el.style.position = '';
          el.style.left = '';
          el.style.top = '';
          el.style.zIndex = '';
        }
        // Non-screen elements keep their CSS display (do not forcibly hide them)
      });
      // Reset root container offset
      rootEl.style.transform = '';
      rootEl.style.transformOrigin = '';
      rootEl.style.overflow = '';   // undo the per-screen clip
      if (rootEl._origWidth) {
        rootEl.style.width = rootEl._origWidth;
        rootEl.style.height = rootEl._origHeight;

        const container = document.getElementById('preview-frame-container');
        if (container && opts.currentDevice) {
          container.style.width = `${opts.currentDevice.width}px`;
          container.style.maxWidth = `${opts.currentDevice.width}px`;
          container.style.height = `${opts.currentDevice.height}px`;
          container.style.overflow = '';   // undo the per-screen clip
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

      // Exact Figma bounds keyed by frame name (source of truth for sizes/offsets —
      // the DOM lies for width:100%/auto frames). Used for popup centring and the
      // viewport-geometry resolution further below.
      const geoByName = (opts.screenGeometry && opts.screenGeometry.byName) || null;

      topChildren.forEach(el => {
        const name = el.getAttribute('data-figma-name') || '';
        const isMain = name === mainScreenName;

        let isSelected = name === screenType ||
                         (isLegacyBet1 && (name.includes('投注畫面1') || name === this.resolvedScreenNames.bet1)) ||
                         (isLegacyBet2 && (name.includes('投注畫面2') || name === this.resolvedScreenNames.bet2));

        if (isSelected) {
          el.style.display = 'block';
          if (isSelectedPopup && mainScreenEl) {
            // A popup overlays the ANCHOR (main) frame, so the viewport is focused on
            // the anchor (see the geometry block below) and the popup is pinned over
            // it. Position it relative to the anchor's CSS offset — NEVER leave it at
            // its own far-away canvas offset, or focusing the anchor shoves it off the
            // viewport (that mismatch is what rendered popups as a solid black screen).
            const compMain = doc.defaultView.getComputedStyle(mainScreenEl);
            const baseL = parseFloat(compMain.left) || 0;
            const baseT = parseFloat(compMain.top) || 0;
            el.style.position = 'absolute';
            // Centre a genuine (smaller) dialog over the anchor; pin a full-size frame
            // to the anchor's top-left so it covers it exactly. Use Figma bounds for the
            // sizes — the DOM lies for width:100%/auto frames.
            const mainB = geoByName && geoByName[mainScreenName];
            const popB = geoByName && geoByName[name];
            if (mainB && popB && popB.width > 0 && popB.width < mainB.width) {
              el.style.left = Math.round(baseL + (mainB.width - popB.width) / 2) + 'px';
              el.style.top = Math.round(baseT + Math.max(0, (mainB.height - popB.height) / 2)) + 'px';
            } else {
              el.style.left = compMain.left;
              el.style.top = compMain.top;
            }
            el.style.zIndex = '999';
          } else {
            el.style.zIndex = '1';
          }
        } else if (isMain) {
          el.style.display = isSelectedPopup ? 'block' : 'none';
          el.style.zIndex = '1';
        } else if (screenNames.includes(name)) {
          el.style.display = 'none';
        }
        // Non-screen elements (buttons, background, decorative) keep their existing display
      });

      const bg = doc.querySelector('.ingame__popup--bg');
      if (bg) {
        if (screenType === 'question' || screenType === 'record' || screenType === 'reward') {
          bg.classList.add('show');
        } else {
          bg.classList.remove('show');
        }
      }

      // ── Focus the selected screen ──
      // Resolve the element to focus. We search the WHOLE subtree for every element
      // with this name (handles both direct children and frames nested in a SECTION)
      // and ALWAYS pick the LARGEST instance — never just the first DOM match.
      // This is critical when several frames share a name (e.g. there are multiple
      // 'ingamebg' frames of different sizes); the real page is the biggest one
      // (1400×1023), and focusing a smaller duplicate is what left the container
      // sized to the whole canvas → black with the content shrunk in a corner.
      let focusScreenEl = null;
      const geo = opts.screenGeometry;
      const gb = geo && geo.byName && geo.byName[screenType];
      const grb = geo && geo.rootBounds;

      // Bounds that drive the VIEWPORT translate + size. For a normal screen this is
      // the selected frame itself. For a popup we focus the ANCHOR (main) frame and
      // overlay the popup on it, so the viewport must be derived from the anchor —
      // NOT the popup's own canvas bounds. (Translating to the popup's far-away offset
      // while the popup is pinned over main is exactly what pushed it off-screen →
      // solid black, for any popup whose canvas position differs from main.) Falls
      // back to the popup's own bounds when no anchor bounds exist (e.g. a Figma file
      // with no detectable main frame), so the popup still renders standalone.
      const focusBounds = (isSelectedPopup && geo && geo.byName && geo.byName[mainScreenName])
        ? geo.byName[mainScreenName]
        : gb;
      if (!isSelectedPopup) {
        const matches = Array.from(rootEl.querySelectorAll('[data-figma-name]'))
          .filter(el => el.getAttribute('data-figma-name') === screenType);
        if (matches.length) {
          // Prefer DIRECT CHILDREN of the root (real top-level screen frames) over
          // nested elements that merely share the name.
          const directKids = matches.filter(el => el.parentElement === rootEl);
          const pool = directKids.length ? directKids : matches;

          // PRIMARY: pick the element whose CSS position matches the Figma bounds we
          // stored for this screen. This GUARANTEES the focused element is the same
          // node the size/offset are computed from — so they can never mismatch
          // (which was selecting the empty 1400×640 'ingamebg' while sizing to the
          // 1400×1023 one, losing the background).
          if (gb && grb) {
            const tL = Math.round(gb.x - grb.x), tT = Math.round(gb.y - grb.y);
            focusScreenEl = pool.find(el => {
              const cs = win.getComputedStyle(el);
              return Math.abs((parseFloat(cs.left) || 0) - tL) < 2 &&
                     Math.abs((parseFloat(cs.top) || 0) - tT) < 2;
            });
          }
          // FALLBACK: largest by area (when no bounds are available).
          if (!focusScreenEl) {
            const area = (el) => { const g = this._readGeom(el, win); return g.width * g.height; };
            focusScreenEl = pool.sort((a, b) => area(b) - area(a))[0];
          }
        }
      }
      if (!focusScreenEl) focusScreenEl = mainScreenEl;

      if (focusScreenEl && !isSelectedPopup) {
        // Identify the top-level frame (direct child of root) that OWNS the focus
        // (the focus itself when it's a direct child, or its outermost ancestor).
        let owner = focusScreenEl;
        while (owner.parentElement && owner.parentElement !== rootEl) {
          owner = owner.parentElement;
        }
        // Hide EVERY other direct child of the root — not just large "screen" frames
        // but also the loose nav buttons (btn1/btn2/btn3, pagebtn…) and decorations
        // that otherwise float over the focused page, and the other frames whose
        // off-canvas width creates the black bar + horizontal scrollbar.
        Array.from(rootEl.children).forEach(child => {
          if (child === owner) return;
          this._setScreenOverride(child, 'display', 'none');
        });
        // Ensure the focus + its ancestor chain are visible (DO NOT touch their
        // left/top — that would drag unrelated children to the corner).
        let cur = focusScreenEl;
        while (cur && cur !== rootEl) {
          this._setScreenOverride(cur, 'display', 'block');
          cur = cur.parentElement;
        }
        // NOTE: we deliberately do NOT set overflow:hidden on rootEl — rootEl is the
        // TRANSLATED element, and overflow clips in its own (pre-transform) coords,
        // which would cut off any frame positioned at left/top > 0. Clipping is done
        // by the untranslated container + the iframe body (overflow:hidden in the
        // preview CSS), which clip the actual viewport correctly.
      }

      if (focusScreenEl) {
        this._setScreenOverride(focusScreenEl, 'display', 'block');

        // ── Geometry: size + offset ──
        // SOURCE OF TRUTH is the exact Figma bounds passed in via opts.screenGeometry.
        // The DOM cannot be trusted here: the page frames use width:100%/auto, so
        // measuring them returns the PARENT's width (which is why the container kept
        // staying at 5782 / never shrank). Figma bounds are absolute px:
        //   • size   = bounds.width × bounds.height
        //   • offset = bounds.(x,y) − rootBounds.(x,y)   (frame's position within root;
        //              equals the CSS left/top _applyAbsolutePositions assigned, so the
        //              translate lands the frame at the viewport's (0,0))
        // This is immune to display:none, CSS scale, AND %/auto sizing.
        let offsetX, offsetY, childWidth, childHeight;
        // focusBounds (the focused/anchor frame's Figma bounds) and grb (root bounds)
        // were resolved above. focusBounds === gb for normal screens, and === the main
        // frame's bounds for popups (so the viewport matches the frame we focus).
        if (focusBounds && grb && focusBounds.width > 0 && focusBounds.height > 0) {
          offsetX = Math.round(focusBounds.x - grb.x);
          offsetY = Math.round(focusBounds.y - grb.y);
          childWidth = Math.round(focusBounds.width);
          childHeight = Math.round(focusBounds.height);
        } else {
          // DOM fallback (only when no Figma bounds are available): sum computed
          // left/top up the parentElement chain; measure size via _readGeom.
          offsetX = 0; offsetY = 0;
          let op = focusScreenEl;
          while (op && op !== rootEl && op !== doc.body) {
            const g = this._readGeom(op, win);
            offsetX += g.left; offsetY += g.top;
            op = op.parentElement;
          }
          const fg = this._readGeom(focusScreenEl, win);
          childWidth = fg.width; childHeight = fg.height;
        }

        rootEl.style.transform = `translate(${-offsetX}px, ${-offsetY}px)`;
        rootEl.style.transformOrigin = 'top left';

        // Remember this focus so a manual zoom can re-assert it (see reapplyFocus).
        this._activeFocus = { rootEl, offsetX, offsetY, childWidth, childHeight };

        if (childWidth > 0 && childHeight > 0) {
          const container = document.getElementById('preview-frame-container');

          // Apply the frame's true size to root + container + iframe, then fit.
          const applyAndFit = () => {
            rootEl.style.width = `${childWidth}px`;
            rootEl.style.height = `${childHeight}px`;
            if (container) {
              container.style.width = `${childWidth}px`;
              container.style.maxWidth = `${childWidth}px`;
              container.style.height = `${childHeight}px`;
              container.style.overflow = 'hidden';
            }
            if (iframe) {
              iframe.style.width = `${childWidth}px`;
              iframe.style.height = `${childHeight}px`;
            }
            if (opts.fitToScreen) {
              opts.fitToScreen();
            } else if (opts.setZoom) {
              opts.setZoom(opts.zoom || 100);
            }
          };

          // Re-assert ONLY the root translate (no resize). The generated page may
          // contain an injected RWD "scale-to-fit" script that, on every iframe
          // resize, scales the WHOLE 5782px root down to the iframe width —
          // clobbering our per-frame translate and shrinking the page to a tiny box.
          // That script fires ASYNCHRONOUSLY on the resize event (AFTER our
          // synchronous translate), so we re-assert the translate on a short delay,
          // AFTER the resize/scale has run and WITHOUT resizing again — which makes
          // it stick (confirmed empirically).
          const reassertTransform = () => {
            // doScale sets root width=5782 + scale; undo BOTH (but never touch the
            // iframe element here, or we'd trigger another doScale).
            rootEl.style.width = `${childWidth}px`;
            rootEl.style.height = `${childHeight}px`;
            rootEl.style.transform = `translate(${-offsetX}px, ${-offsetY}px)`;
            rootEl.style.transformOrigin = 'top left';
            if (container) {
              container.style.width = `${childWidth}px`;
              container.style.height = `${childHeight}px`;
              container.style.overflow = 'hidden';
            }
            if (opts.fitToScreen) {
              opts.fitToScreen();
            } else if (opts.setZoom) {
              opts.setZoom(opts.zoom || 100);
            }
          };

          // Clear any pending timers from a previous (rapid) switch.
          if (this._switchTimers) this._switchTimers.forEach(t => clearTimeout(t));
          this._switchTimers = [];

          applyAndFit();                                                  // immediate
          requestAnimationFrame(() => requestAnimationFrame(() => { applyAndFit(); reassertTransform(); }));
          this._switchTimers.push(setTimeout(() => { applyAndFit(); reassertTransform(); }, 120));
          this._switchTimers.push(setTimeout(reassertTransform, 260));    // after the last doScale — sticks
          this._switchTimers.push(setTimeout(reassertTransform, 550));    // extra safety
        }
      }
    }
  }

  /**
   * Re-assert ONLY the active screen-focus translate + frame size, preserving
   * the caller's CURRENT zoom (unlike setScreenFigma's reassert, which also
   * re-fits/zooms).
   *
   * Why this exists: a manual editor zoom changes the iframe's rendered size,
   * which lets the generated page's injected RWD "scale-to-fit" script (doScale)
   * fire on the resize and overwrite our focus — it resets the root to
   * `transform: scale(1)` + full design height, dropping the focused screen far
   * below the viewport (the "縮放就變黑視窗" symptom). doScale runs async on the
   * resize, so the zoom path calls this just after to make the focus stick.
   *
   * Deliberately does NOT touch the <iframe> element's own width/height (that
   * would trigger another doScale) and does NOT change zoom.
   */
  reapplyFocus() {
    const f = this._activeFocus;
    if (!f || !f.rootEl) return;
    const { rootEl, offsetX, offsetY, childWidth, childHeight } = f;
    if (!(childWidth > 0 && childHeight > 0)) return;
    rootEl.style.width = `${childWidth}px`;
    rootEl.style.height = `${childHeight}px`;
    rootEl.style.transform = `translate(${-offsetX}px, ${-offsetY}px)`;
    rootEl.style.transformOrigin = 'top left';
    const container = document.getElementById('preview-frame-container');
    if (container) {
      container.style.width = `${childWidth}px`;
      container.style.height = `${childHeight}px`;
      container.style.overflow = 'hidden';
    }
  }

  /**
   * Read a frame's geometry (left/top/width/height) in LAYOUT pixels, robust to
   * BOTH the CSS `transform: scale()` zoom AND `display:none`.
   *
   * - getComputedStyle returns the original CSS px values, unaffected by any
   *   ancestor transform (so it's zoom-independent) and resolvable even while the
   *   element is display:none (so hidden candidate frames still report their size).
   * - For frames whose size isn't a fixed px (auto-layout FILL/HUG → 'auto'/'%'),
   *   we briefly toggle the element renderable (visibility:hidden + display:block)
   *   to measure offsetWidth/Height, then restore.
   *
   * @param {HTMLElement} el
   * @param {Window} win  iframe window (for getComputedStyle)
   * @returns {{left:number, top:number, width:number, height:number}}
   */
  _readGeom(el, win) {
    const cs = win.getComputedStyle(el);
    const px = (v) => (/px$/.test(v) ? parseFloat(v) : NaN);
    let left = px(cs.left), top = px(cs.top);
    let width = px(cs.width), height = px(cs.height);

    if (!(width > 0) || !(height > 0)) {
      // Non-px size (or hidden ancestor). Force a brief measurement.
      const prevDisplay = el.style.display;
      const prevVisibility = el.style.visibility;
      el.style.visibility = 'hidden';
      el.style.display = 'block';
      if (!(width > 0)) width = el.offsetWidth || 0;
      if (!(height > 0)) height = el.offsetHeight || 0;
      el.style.display = prevDisplay;
      el.style.visibility = prevVisibility;
    }

    return {
      left: Number.isFinite(left) ? left : 0,
      top: Number.isFinite(top) ? top : 0,
      width: width || 0,
      height: height || 0,
    };
  }

  /**
   * Record a style override so it can be reverted before the next screen switch.
   * Stores the element's prior inline value the first time it's touched.
   */
  _setScreenOverride(el, prop, value) {
    if (!this._screenOverrides) this._screenOverrides = [];
    this._screenOverrides.push({ el, prop, prev: el.style[prop] });
    el.style[prop] = value;
  }

  /** Revert all style overrides applied by the previous screen switch. */
  _restoreScreenOverrides() {
    if (!this._screenOverrides) return;
    // Revert in reverse so the earliest-saved (original) value wins per element.
    for (let i = this._screenOverrides.length - 1; i >= 0; i--) {
      const { el, prop, prev } = this._screenOverrides[i];
      el.style[prop] = prev;
    }
    this._screenOverrides = [];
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
      '下方__按鈕', '下方按鈕', '+',
      '兌換', '合成', '領取', '確認', '確定', '取消', '返回',
      'btn', 'button', 'btn2', 'btn1', 'btn3',
      'exchange', 'redeem', 'craft', 'compose',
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
      const isDecorative = OVERLAY_NAMES.some(n => fname === n || fnameLower === n.toLowerCase()) ||
        // Pure background/image layers: name ends with 'bg', 'bg1', 'bg2', or starts with 'bg', or is just a rectangle/image
        /^(bg|background|backdrop|摨?|矩形|Rectangle|Image)\b/i.test(fname) ||
        (fnameLower === 'bg' || fnameLower === 'bg1' || fnameLower === 'bg2' || fnameLower === 'background') ||
        fnameLower.endsWith('_bg') || fnameLower.endsWith('-bg');
      if (isDecorative) {
        el.style.pointerEvents = 'none';
      }

      // Ensure interactive elements can receive clicks
      const isInteractive = INTERACTIVE_NAMES.some(n => fnameLower.includes(n.toLowerCase()));
      if (isInteractive) {
        el.style.pointerEvents = 'auto';
        el.style.cursor = 'pointer';
        // PROMOTE z-index ONLY for control-sized elements (real buttons). The name
        // match is a loose substring test, so a large card BACKGROUND image whose
        // name merely CONTAINS an interactive word — e.g. "總投注數" contains 投注 —
        // would otherwise be lifted to z:50 and cover the in-card content stacked
        // above it (the flag 群組 58 at z:2). That is exactly why flags vanished on
        // every card whose background name happened to contain an interactive word,
        // while the card named "總投組數" (no 投注) kept its flag. Big backgrounds
        // keep their original Figma layer order; only true small controls float up.
        const iw = el.offsetWidth || parseFloat(el.style.width) || 0;
        const ih = el.offsetHeight || parseFloat(el.style.height) || 0;
        const looksLikeControl = iw > 0 && iw <= 300 && ih > 0 && ih <= 160;
        const currentZ = parseInt(el.style.zIndex) || 0;
        if (looksLikeControl && currentZ < 50) {
          el.style.zIndex = '50';
        }
      }

      // The popup dim overlay (ingame__popup--bg) WRAPS the dialog content, so it
      // must sit ABOVE the game buttons promoted to z:50/100 above — otherwise the
      // game's 交付/說明/紀錄 buttons (and other promoted controls) bleed on top of
      // an open popup dialog. It only paints when its popup screen is active, so a
      // high z-index here is harmless on non-popup screens.
      if (fnameLower.includes('popup--bg')) {
        // Figma dims the game behind a popup using THIS overlay's own 0.8 black fill
        // — the game shows at ~20% brightness (measured against the Figma export),
        // not transparent and not pure black. An earlier pass forced it transparent,
        // which exposed the full-bright game UI (the right prize panel / character
        // bubble) in the margins of SMALL dialogs like 大獎獲得 / prize_choose,
        // diverging from Figma. Restore the dim and fix the stacking instead: the
        // overlay stays above the game and the promoted game buttons (z:200), and the
        // popup content — every sibling Figma stacks AFTER the overlay — is lifted
        // above it (z:201) so the dialog paints bright over the dimmed game. (When the
        // dialog is a CHILD of the overlay it already sits above this background, so
        // only the sibling case needs lifting.)
        el.style.zIndex = '200';
        el.style.background = 'rgba(0, 0, 0, 0.8)';
        el.style.backgroundColor = 'rgba(0, 0, 0, 0.8)';
        // Make the dim a real modal backdrop that CAPTURES clicks (pointer-events:auto).
        // Otherwise it is excluded from elementsFromPoint and a click on the dimmed game
        // falls straight through to the game buttons behind it (交付/說明/紀錄) — so
        // clicking the dialog body or any margin would wrongly switch popups
        // (說明 → 交付). With the backdrop catching them, the game stays non-interactive
        // while a popup is open; the dialog and its controls sit ABOVE it (z:201) and
        // keep working.
        el.style.pointerEvents = 'auto';
        const sibs = el.parentElement ? Array.from(el.parentElement.children) : [];
        const di = sibs.indexOf(el);
        for (let i = di + 1; i < sibs.length; i++) {
          if (sibs[i].nodeType === 1) sibs[i].style.zIndex = '201';
        }
      }

      // Small elements (likely buttons/icons) that aren't decorative get pointer-events auto
      const w = el.offsetWidth || parseFloat(el.style.width) || 0;
      const h = el.offsetHeight || parseFloat(el.style.height) || 0;
      if (!isDecorative && w > 0 && w < 300 && h > 0 && h < 150 && !isInteractive) {
        el.style.pointerEvents = 'auto';
      }
    });

    // ── Pathological flattened-image overflow (e.g. the 活動說明 popup's rules list) ──
    // Some Figma "instance" frames flatten a tall, structured section into ONE image
    // whose intrinsic height is LARGER than the flex slot Figma sized for the original
    // (un-flattened) content. That image's flex parent centres the overflow
    // (align-items:center), so the picture spills equally above AND below its slot and
    // collides with the section headers (h3) stacked before/after it in the column —
    // e.g. 「活動說明」overlaps the list's first line and 「獎品內容:」its last line.
    // Fix: grow every ancestor the image overflows up to (but not including) the tall
    // stacking column, and top-align them, so the column reflows and the neighbouring
    // headers separate cleanly. Self-targeting (only fires when an image is genuinely
    // taller than its flex parent) and idempotent (after the grow, image == parent
    // height, so a re-run no longer matches the overflow test).
    doc.querySelectorAll('img').forEach(img => {
      const parent = img.parentElement;
      if (!parent) return;
      const win = parent.ownerDocument.defaultView || window;
      const parentIsFlex = win.getComputedStyle(parent).display.includes('flex');
      const imgH = img.offsetHeight;
      if (!parentIsFlex || imgH <= parent.offsetHeight + 12) return; // image fits its slot — leave it
      // Walk up, growing each ancestor the image still overflows, until we reach an
      // ancestor already tall enough to contain it (the section's stacking column).
      let node = parent;
      while (node && node.offsetHeight < imgH - 1) {
        node.style.setProperty('height', imgH + 'px', 'important');
        node.style.setProperty('min-height', imgH + 'px', 'important');
        node.style.setProperty('flex-shrink', '0', 'important');
        node.style.setProperty('align-items', 'flex-start', 'important');
        node = node.parentElement;
      }
    });

    // ── Carousel "next slide" peek (e.g. the 最大獎 prize swiper) ──
    // A Figma carousel ("swiper-wrapper") lays its slides in a horizontal strip.
    // Two things clip that strip to EXACTLY the first slide: our filmstrip pass in
    // app.js (_applyAbsolutePositions) and the bundled swiper-bundle.css `.swiper`
    // rule. But Figma does NOT clip the inner window — those wrappers have
    // clipsContent:false — it lets the next slide PEEK out, bounded only by the
    // OUTER panel's clip (game__award has clipsContent:true → clips at its right
    // edge). So the 超商禮券卡 ($1000/7-11) edge shows between the panel and the
    // bear in Figma, but the slice cut it off at the window edge.
    //   Fix: when a horizontal filmstrip sits inside a WIDER clipping ancestor,
    // delegate the clip outward — unclip the filmstrip and every same-width
    // clipping wrapper up to (but not including) that wider ancestor. The wider
    // ancestor then reproduces the exact Figma peek; later slides (slide3/4) still
    // fall outside it and stay hidden, so nothing leaks onto the scene.
    //   Targeted: only fires for a strip whose 2nd+ child starts at/after the
    // window's right edge (a real carousel), and only when a clipping ancestor at
    // most ~3× the window width exists (a panel, never a full-screen container, so
    // real Swiper-driven betpage carousels inside large frames are left alone).
    doc.querySelectorAll('[data-figma-name]').forEach(strip => {
      const win = strip.ownerDocument.defaultView || window;
      const cs = win.getComputedStyle(strip);
      if (cs.overflowX !== 'hidden' && cs.overflowX !== 'clip') return;
      const kids = [...strip.children].filter(c => win.getComputedStyle(c).position === 'absolute');
      if (kids.length < 2) return;
      const stripW = strip.clientWidth;
      if (stripW <= 0) return;
      // A horizontal strip: at least one later slide begins at/after the window edge.
      if (!kids.some(c => c.offsetLeft >= stripW - 2)) return;
      // Find a clipping ancestor wider than the window — it sets the natural peek bound.
      let anc = strip.parentElement, bound = null;
      const chain = [];
      while (anc && anc !== doc.body && !anc.hasAttribute('data-screen')) {
        const ac = win.getComputedStyle(anc);
        const clips = ac.overflowX === 'hidden' || ac.overflowX === 'clip';
        if (clips && anc.clientWidth > stripW + 2 && anc.clientWidth <= stripW * 3) { bound = anc; break; }
        chain.push(anc);
        anc = anc.parentElement;
      }
      if (!bound) return; // no tight wider clip → keep the strip's own clip (don't spill)
      strip.style.setProperty('overflow', 'visible', 'important');
      chain.forEach(w => w.style.setProperty('overflow', 'visible', 'important'));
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

    // ── General: make all elements with 'btn' in figma-name clickable and trigger onGenericBtn ──
    if (callbacks.onGenericBtn) {
      doc.querySelectorAll('[data-figma-name]').forEach(el => {
        const fname = (el.getAttribute('data-figma-name') || '').toLowerCase();
        const isBtnLike = fname.includes('btn') || fname.includes('button') ||
          fname.includes('兌換') || fname.includes('合成') || fname.includes('領取') ||
          fname.includes('確認') || fname.includes('確定') || fname.includes('取消') ||
          fname.includes('返回') || fname.includes('exchange') || fname.includes('redeem');
        if (!isBtnLike) return;
        if (el._directHandler) return;
        el._directHandler = true;
        el.style.pointerEvents = 'auto';
        el.style.cursor = 'pointer';
        const currentZ = parseInt(el.style.zIndex) || 0;
        if (currentZ < 50) el.style.zIndex = '50';
        el.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          console.log('[ScreenManager] Generic btn clicked, name:', el.getAttribute('data-figma-name'));
          callbacks.onGenericBtn(el, el.getAttribute('data-figma-name'), doc);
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
