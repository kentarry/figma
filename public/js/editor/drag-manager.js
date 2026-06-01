/**
 * DragManager — Drag & Drop + Resize system extracted from VisualEditor.
 *
 * Responsibilities:
 * - Element dragging (start / move / end) with threshold detection
 * - Element resizing via corner handles with proportional font-size scaling
 * - Arrow-key nudging
 * - Visual feedback: position badge, drag guide lines
 * - Resize handle positioning
 *
 * Design:
 * - Does NOT store an iframe reference; receives `iframeDoc` as a parameter.
 * - Uses `saveUndoFn` callback for undo state capture.
 * - Uses `onSelectElement` callback for property refresh after drag/resize.
 * - `activeScope` is a simple string property synced by VisualEditor.
 */
export class DragManager {
  constructor() {
    /** @type {object|null} Current drag operation state */
    this._dragState = null;
    /** @type {object|null} Current resize operation state */
    this._resizeState = null;
    /** @type {boolean} Flag to suppress click after drag */
    this._justDragged = false;

    // Callbacks (set by VisualEditor after construction)
    /** @type {Function|null} Called when content changes (for auto-save) */
    this.onContentChange = null;
    /** @type {Function|null} Called to refresh selected-element properties panel */
    this.onSelectElement = null;
    /** @type {string} 'class' or 'individual' — mirrors VisualEditor.activeScope */
    this.activeScope = 'class';
  }

  // ── Public accessors ──

  get justDragged() { return this._justDragged; }
  set justDragged(v) { this._justDragged = v; }
  get hasDragState() { return !!this._dragState; }
  get hasResizeState() { return !!this._resizeState; }

  // ── Drag & Drop ──

  /**
   * Begin dragging an element.
   * @param {HTMLElement} element  The element being dragged
   * @param {MouseEvent}  e        The initiating mousedown event
   * @param {Document}    iframeDoc  The iframe document
   * @param {Function}    saveUndoFn Callback to save undo state
   */
  startDrag(element, e, iframeDoc, saveUndoFn) {
    if (!iframeDoc) return;

    // Save state for undo before drag modifies positions
    if (saveUndoFn) saveUndoFn();

    const computed = iframeDoc.defaultView.getComputedStyle(element);
    if (computed.position === 'static') {
      element.style.position = 'relative';
    }

    this._dragState = {
      element,
      startX: e.clientX,
      startY: e.clientY,
      origLeft: parseInt(computed.left) || 0,
      origTop: parseInt(computed.top) || 0,
      hasMoved: false,
      thresholdMet: false,
    };

    element.setAttribute('data-editor-dragging', '');
    element.removeAttribute('data-editor-hover');
    iframeDoc.body.style.cursor = 'move';
  }

  /**
   * Handle mousemove during a drag operation.
   * @param {MouseEvent} e The mousemove event
   */
  onDrag(e) {
    if (!this._dragState) return;
    const { element, startX, startY, origLeft, origTop } = this._dragState;

    const dx = e.clientX - startX;
    const dy = e.clientY - startY;

    // Require minimum 5px movement before starting drag (prevents accidental drags on close elements)
    if (!this._dragState.thresholdMet) {
      if (Math.abs(dx) < 5 && Math.abs(dy) < 5) return;
      this._dragState.thresholdMet = true;
    }

    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) this._dragState.hasMoved = true;

    const newLeft = origLeft + dx;
    const newTop = origTop + dy;

    element.style.left = `${newLeft}px`;
    element.style.top = `${newTop}px`;

    this.updateResizeHandles(element, this._getDocFromElement(element));

    this._updatePosBadge(e.clientX, e.clientY, newLeft, newTop, this._getDocFromElement(element));
    this._updateDragGuides(e.clientX, e.clientY, this._getDocFromElement(element));
  }

  /**
   * Finish a drag operation.
   * @param {MouseEvent} e         The mouseup event
   * @param {Document}   iframeDoc The iframe document
   */
  endDrag(e, iframeDoc) {
    if (!this._dragState) return;
    const { element, startX, startY, hasMoved } = this._dragState;

    element.removeAttribute('data-editor-dragging');
    this._removeDragGuides(iframeDoc);
    this._removePosBadge(iframeDoc);

    if (iframeDoc) iframeDoc.body.style.cursor = '';

    if (hasMoved && e) {
      this._justDragged = true;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;

      if (this.activeScope === 'class' && iframeDoc) {
        const className = element.classList[0];
        if (className) {
          iframeDoc.querySelectorAll(`.${className}`).forEach(target => {
            if (target !== element) {
              const computed = iframeDoc.defaultView.getComputedStyle(target);
              if (computed.position === 'static') target.style.position = 'relative';
              const curLeft = parseInt(computed.left) || 0;
              const curTop = parseInt(computed.top) || 0;
              target.style.left = `${curLeft + dx}px`;
              target.style.top = `${curTop + dy}px`;
            }
            target.setAttribute('data-style-scope', 'class');
          });
        }
      } else {
        element.setAttribute('data-style-scope', 'individual');
      }

      this._refreshSelectedProps(element);
    } else if (hasMoved) {
      this._justDragged = true;
      element.setAttribute('data-style-scope', this.activeScope);
      this._refreshSelectedProps(element);
    }

    this._dragState = null;

    // Trigger content change for auto-save
    if (hasMoved && this.onContentChange) {
      this.onContentChange();
    }
  }

  // ── Resize ──

  /**
   * Begin resizing an element via a corner handle.
   * @param {HTMLElement} handle        The resize handle element
   * @param {MouseEvent}  e             The initiating mousedown event
   * @param {Document}    iframeDoc     The iframe document
   * @param {HTMLElement} selectedElement The element being resized
   * @param {Function}    saveUndoFn    Callback to save undo state
   */
  startResize(handle, e, iframeDoc, selectedElement, saveUndoFn) {
    if (!iframeDoc) return;

    if (saveUndoFn) saveUndoFn();

    const element = selectedElement;
    const computed = iframeDoc.defaultView.getComputedStyle(element);

    const startWidth = element.offsetWidth;
    const startHeight = element.offsetHeight;
    const startLeft = parseInt(computed.left) || 0;
    const startTop = parseInt(computed.top) || 0;

    let type = '';
    if (handle.classList.contains('top-left')) type = 'top-left';
    else if (handle.classList.contains('top-right')) type = 'top-right';
    else if (handle.classList.contains('bottom-left')) type = 'bottom-left';
    else if (handle.classList.contains('bottom-right')) type = 'bottom-right';

    // Capture original font-sizes for proportional scaling
    const fontSizeMap = new Map();
    const computedFs = parseFloat(computed.fontSize) || 16;
    fontSizeMap.set(element, computedFs);
    const allChildren = element.querySelectorAll('*');
    const win = iframeDoc.defaultView;
    allChildren.forEach(child => {
      const childFs = parseFloat(win.getComputedStyle(child).fontSize) || 16;
      fontSizeMap.set(child, childFs);
    });

    this._resizeState = {
      element,
      type,
      startX: e.clientX,
      startY: e.clientY,
      startWidth,
      startHeight,
      startLeft,
      startTop,
      hasMoved: false,
      fontSizeMap,
    };

    iframeDoc.body.style.cursor = handle.style.cursor;
  }

  /**
   * Handle mousemove during a resize operation.
   * @param {MouseEvent} e         The mousemove event
   * @param {Document}   iframeDoc The iframe document
   */
  onResize(e, iframeDoc) {
    if (!this._resizeState) return;
    const { element, type, startX, startY, startWidth, startHeight, startLeft, startTop, fontSizeMap } = this._resizeState;

    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    this._resizeState.hasMoved = true;

    let newWidth = startWidth;
    let newHeight = startHeight;
    let newLeft = startLeft;
    let newTop = startTop;

    if (type === 'bottom-right') {
      newWidth = Math.max(10, startWidth + dx);
      newHeight = Math.max(10, startHeight + dy);
    } else if (type === 'bottom-left') {
      newWidth = Math.max(10, startWidth - dx);
      newHeight = Math.max(10, startHeight + dy);
      if (newWidth > 10) newLeft = startLeft + dx;
    } else if (type === 'top-right') {
      newWidth = Math.max(10, startWidth + dx);
      newHeight = Math.max(10, startHeight - dy);
      if (newHeight > 10) newTop = startTop + dy;
    } else if (type === 'top-left') {
      newWidth = Math.max(10, startWidth - dx);
      newHeight = Math.max(10, startHeight - dy);
      if (newWidth > 10) newLeft = startLeft + dx;
      if (newHeight > 10) newTop = startTop + dy;
    }

    element.style.width = `${newWidth}px`;
    element.style.height = `${newHeight}px`;
    element.style.left = `${newLeft}px`;
    element.style.top = `${newTop}px`;

    // Proportional font-size scaling based on width ratio
    const widthScale = newWidth / startWidth;
    if (fontSizeMap) {
      fontSizeMap.forEach((originalFs, el) => {
        const newFs = Math.max(1, originalFs * widthScale);
        el.style.fontSize = `${newFs.toFixed(2)}px`;
      });
    }

    this.updateResizeHandles(element, iframeDoc);
    this._updatePosBadge(e.clientX, e.clientY, newLeft, newTop, iframeDoc);
    let badge = iframeDoc?.querySelector('.editor-pos-badge');
    if (badge) {
      badge.textContent = `w: ${Math.round(newWidth)} h: ${Math.round(newHeight)} fs: ${(fontSizeMap?.get(element) * widthScale)?.toFixed(1) || '-'}px`;
    }
    this._updateDragGuides(e.clientX, e.clientY, iframeDoc);
  }

  /**
   * Finish a resize operation.
   * @param {MouseEvent} e         The mouseup event
   * @param {Document}   iframeDoc The iframe document
   */
  endResize(e, iframeDoc) {
    if (!this._resizeState) return;
    const { element, hasMoved } = this._resizeState;

    this._removeDragGuides(iframeDoc);
    this._removePosBadge(iframeDoc);

    if (iframeDoc) iframeDoc.body.style.cursor = '';

    if (hasMoved) {
      this._justDragged = true;

      if (this.activeScope === 'class' && iframeDoc) {
        const className = element.classList[0];
        if (className) {
          iframeDoc.querySelectorAll(`.${className}`).forEach(target => {
            if (target !== element) {
              target.style.width = element.style.width;
              target.style.height = element.style.height;
              target.style.left = element.style.left;
              target.style.top = element.style.top;
              target.style.fontSize = element.style.fontSize;
              // Propagate font-size to children of class peers
              const srcChildren = Array.from(element.querySelectorAll('*'));
              const tgtChildren = Array.from(target.querySelectorAll('*'));
              srcChildren.forEach((srcChild, idx) => {
                if (tgtChildren[idx] && srcChild.style.fontSize) {
                  tgtChildren[idx].style.fontSize = srcChild.style.fontSize;
                }
              });
            }
            target.setAttribute('data-style-scope', 'class');
          });
        }
      } else {
        element.setAttribute('data-style-scope', 'individual');
      }

      this._refreshSelectedProps(element);
    }

    this._resizeState = null;

    if (hasMoved && this.onContentChange) {
      this.onContentChange();
    }
  }

  // ── Resize Handles ──

  /**
   * Reposition resize handles around the given element.
   * @param {HTMLElement} element   The selected element
   * @param {Document}    iframeDoc The iframe document
   */
  updateResizeHandles(element, iframeDoc) {
    if (!iframeDoc || !element) return;

    const parent = element.parentElement;
    if (!parent) return;

    const top = element.offsetTop;
    const left = element.offsetLeft;
    const width = element.offsetWidth;
    const height = element.offsetHeight;

    const topLeft = iframeDoc.querySelector('.editor-drag-resize-handle.top-left');
    const topRight = iframeDoc.querySelector('.editor-drag-resize-handle.top-right');
    const bottomLeft = iframeDoc.querySelector('.editor-drag-resize-handle.bottom-left');
    const bottomRight = iframeDoc.querySelector('.editor-drag-resize-handle.bottom-right');

    if (topLeft) {
      topLeft.style.top = `${top - 4}px`;
      topLeft.style.left = `${left - 4}px`;
    }
    if (topRight) {
      topRight.style.top = `${top - 4}px`;
      topRight.style.left = `${left + width - 4}px`;
    }
    if (bottomLeft) {
      bottomLeft.style.top = `${top + height - 4}px`;
      bottomLeft.style.left = `${left - 4}px`;
    }
    if (bottomRight) {
      bottomRight.style.top = `${top + height - 4}px`;
      bottomRight.style.left = `${left + width - 4}px`;
    }
  }

  // ── Nudge ──

  /**
   * Move an element by (dx, dy) pixels via arrow keys.
   * @param {HTMLElement} element   The element to nudge
   * @param {number}      dx        Horizontal offset
   * @param {number}      dy        Vertical offset
   * @param {Document}    iframeDoc The iframe document
   */
  nudgeElement(element, dx, dy, iframeDoc) {
    if (!iframeDoc) return;

    const className = this.activeScope === 'class' ? element.classList[0] : null;
    const targets = (className && iframeDoc) ? iframeDoc.querySelectorAll(`.${className}`) : [element];

    targets.forEach(target => {
      const computed = iframeDoc.defaultView.getComputedStyle(target);
      if (computed.position === 'static') target.style.position = 'relative';
      target.style.left = `${(parseInt(computed.left) || 0) + dx}px`;
      target.style.top = `${(parseInt(computed.top) || 0) + dy}px`;
      target.setAttribute('data-style-scope', this.activeScope);
    });

    this.updateResizeHandles(element, iframeDoc);
  }

  // ── Visual feedback helpers ──

  /**
   * Show or update the position badge near the cursor.
   * @param {number}   mx        Mouse X
   * @param {number}   my        Mouse Y
   * @param {number}   left      Element's current left value
   * @param {number}   top       Element's current top value
   * @param {Document} iframeDoc The iframe document
   */
  _updatePosBadge(mx, my, left, top, iframeDoc) {
    if (!iframeDoc) return;
    let badge = iframeDoc.querySelector('.editor-pos-badge');
    if (!badge) { badge = iframeDoc.createElement('div'); badge.className = 'editor-pos-badge'; iframeDoc.body.appendChild(badge); }
    badge.textContent = `x: ${left}  y: ${top}`;
    badge.style.left = `${mx + 14}px`;
    badge.style.top = `${my + 14}px`;
  }

  /**
   * Remove the position badge.
   * @param {Document} iframeDoc The iframe document
   */
  _removePosBadge(iframeDoc) { iframeDoc?.querySelector('.editor-pos-badge')?.remove(); }

  /**
   * Show or update drag guide crosshair lines.
   * @param {number}   x         Mouse X
   * @param {number}   y         Mouse Y
   * @param {Document} iframeDoc The iframe document
   */
  _updateDragGuides(x, y, iframeDoc) {
    if (!iframeDoc) return;
    let gx = iframeDoc.querySelector('.editor-drag-guide-x');
    let gy = iframeDoc.querySelector('.editor-drag-guide-y');
    if (!gx) { gx = iframeDoc.createElement('div'); gx.className = 'editor-drag-guide-x'; iframeDoc.body.appendChild(gx); }
    if (!gy) { gy = iframeDoc.createElement('div'); gy.className = 'editor-drag-guide-y'; iframeDoc.body.appendChild(gy); }
    gx.style.left = `${x}px`;
    gy.style.top = `${y}px`;
  }

  /**
   * Remove drag guide crosshair lines.
   * @param {Document} iframeDoc The iframe document
   */
  _removeDragGuides(iframeDoc) { iframeDoc?.querySelectorAll('.editor-drag-guide-x, .editor-drag-guide-y').forEach(el => el.remove()); }

  // ── Internal helpers ──

  /**
   * Re-select the element after a short delay so the property panel refreshes.
   * Delegates to the onSelectElement callback if set.
   * @param {HTMLElement} element The element to re-select
   */
  _refreshSelectedProps(element) {
    if (!element) return;
    setTimeout(() => { if (this.onSelectElement) this.onSelectElement(element); }, 50);
  }

  /**
   * Utility: get the ownerDocument from a DOM element.
   * Used internally during onDrag where iframeDoc is not passed as a parameter.
   * @param {HTMLElement} element
   * @returns {Document|null}
   */
  _getDocFromElement(element) {
    return element?.ownerDocument || null;
  }
}
