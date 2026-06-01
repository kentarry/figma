/**
 * LayerPicker — right-click layer picker for overlapping elements.
 *
 * Extracted from VisualEditor so the picker logic is self-contained.
 * The caller wires `onSelectElement` to feed selections back into the editor.
 */
export class LayerPicker {
  constructor() {
    /** @type {((el: Element) => void) | null} */
    this.onSelectElement = null; // callback when user picks a layer
  }

  /**
   * Get all elements at a point, from deepest to shallowest.
   * @param {Document} iframeDoc
   * @param {number} x
   * @param {number} y
   * @returns {Element[]}
   */
  getElementsAtPoint(iframeDoc, x, y) {
    if (!iframeDoc) return [];

    const results = [];
    const seen = new Set();

    // Get elements from the deepest point up
    let el = iframeDoc.elementFromPoint(x, y);
    while (el && el !== iframeDoc.body && el !== iframeDoc.documentElement) {
      if (!LayerPicker.isEditorElement(el) && !seen.has(el)) {
        seen.add(el);
        results.push(el);
      }
      el = el.parentElement;
    }

    // Also check using getElementsFromPoint if available
    if (typeof iframeDoc.elementsFromPoint === 'function') {
      const fromPoint = iframeDoc.elementsFromPoint(x, y);
      for (const e of fromPoint) {
        if (e !== iframeDoc.body && e !== iframeDoc.documentElement && !LayerPicker.isEditorElement(e) && !seen.has(e)) {
          seen.add(e);
          results.push(e);
        }
      }
    }

    return results;
  }

  /**
   * Show the layer picker popup.
   * @param {Document} iframeDoc
   * @param {number} x
   * @param {number} y
   * @param {Element[]} elements
   */
  show(iframeDoc, x, y, elements) {
    if (!iframeDoc) return;

    this.close(iframeDoc);

    const picker = iframeDoc.createElement('div');
    picker.className = 'editor-layer-picker';

    const title = iframeDoc.createElement('div');
    title.className = 'editor-layer-picker-title';
    title.textContent = `${elements.length} 個圖層 — 點擊選取`;
    picker.appendChild(title);

    elements.forEach((el, idx) => {
      const item = iframeDoc.createElement('button');
      item.className = 'editor-layer-item';
      if (el.hasAttribute('data-editor-selected')) {
        item.classList.add('active');
      }

      const tag = iframeDoc.createElement('span');
      tag.className = 'editor-layer-tag';
      tag.textContent = el.tagName.toLowerCase();

      const name = iframeDoc.createElement('span');
      name.className = 'editor-layer-name';
      const className = el.className ? `.${el.className.split(' ')[0]}` : '';
      const idStr = el.id ? `#${el.id}` : '';
      const text = el.childNodes.length === 1 && el.childNodes[0].nodeType === 3
        ? `"${el.textContent.substring(0, 20)}…"` : '';
      name.textContent = idStr || className || text || `(${el.tagName.toLowerCase()})`;

      const depth = iframeDoc.createElement('span');
      depth.className = 'editor-layer-depth';
      depth.textContent = `L${idx}`;

      item.appendChild(tag);
      item.appendChild(name);
      item.appendChild(depth);

      item.addEventListener('click', (e) => {
        e.stopPropagation();
        this.close(iframeDoc);
        if (this.onSelectElement) {
          this.onSelectElement(el);
        }
      });

      // Hover preview
      item.addEventListener('mouseenter', () => {
        iframeDoc.querySelectorAll('[data-editor-hover]').forEach(n => n.removeAttribute('data-editor-hover'));
        el.setAttribute('data-editor-hover', '');
      });
      item.addEventListener('mouseleave', () => {
        el.removeAttribute('data-editor-hover');
      });

      picker.appendChild(item);
    });

    // Position the picker
    const viewW = iframeDoc.documentElement.clientWidth;
    const viewH = iframeDoc.documentElement.clientHeight;
    picker.style.left = `${Math.min(x, viewW - 240)}px`;
    picker.style.top = `${Math.min(y, viewH - 200)}px`;

    iframeDoc.body.appendChild(picker);
  }

  /**
   * Close/remove the layer picker.
   * @param {Document} iframeDoc
   */
  close(iframeDoc) {
    if (!iframeDoc) return;
    iframeDoc.querySelectorAll('.editor-layer-picker').forEach(el => el.remove());
  }

  /**
   * Check if an element is an editor-injected UI element.
   * Static because it is used broadly across the editor, not just the picker.
   * @param {Element} el
   * @returns {boolean}
   */
  static isEditorElement(el) {
    if (!el || !el.className) return false;
    const cls = typeof el.className === 'string' ? el.className : '';
    return cls.includes('editor-layer-') || cls.includes('editor-drag-') || cls.includes('editor-pos-');
  }
}
