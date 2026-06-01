/**
 * CodeSync – extracts clean HTML & CSS from the visual editor iframe.
 *
 * Handles:
 *   1. Cloning the iframe body
 *   2. Removing editor-injected UI elements (guides, badges, handles, overlays)
 *   3. Processing inline styles back to CSS (class-scoped changes merged into
 *      CSS rules, individual-scoped changes kept inline)
 *   4. Stripping editor data attributes (data-eid, data-style-scope, etc.)
 *   5. Returning { html, css }
 */
export class CodeSync {
  /**
   * Extract clean HTML & CSS from the editor iframe.
   * Removes all editor-injected elements and attributes,
   * merges class-scoped style changes back into CSS rules.
   *
   * @param {Document} iframeDoc - The iframe's document
   * @param {string} currentCss - The current CSS string
   * @returns {{html: string, css: string}}
   */
  static getModifiedCode(iframeDoc, currentCss) {
    const clone = iframeDoc.body.cloneNode(true);
    clone.querySelectorAll('.editor-drag-guide-x, .editor-drag-guide-y, .editor-pos-badge, .editor-layer-picker, .editor-drag-resize-handle').forEach(el => el.remove());
    
    const override = clone.querySelector('#editor-screen-override');
    if (override) override.remove();


    clone.querySelectorAll('[data-editor-hover], [data-editor-selected], [data-editor-dragging]').forEach(el => {
      el.removeAttribute('data-editor-hover');
      el.removeAttribute('data-editor-selected');
      el.removeAttribute('data-editor-dragging');
    });

    const allEls = clone.querySelectorAll('*');
    let modifiedCss = currentCss;

    allEls.forEach(el => {
      const scope = el.getAttribute('data-style-scope');
      
      if (el.style.cssText) {
        if (scope === 'individual') {
          // Keep inline style
        } else {
          const className = el.classList[0];
          if (className) {
            const inlineProps = el.style.cssText.split(';').filter(Boolean);
            for (const propStr of inlineProps) {
              const [prop, val] = propStr.split(':').map(s => s.trim());
              if (prop && val) {
                const regex = new RegExp(`(\\.${className}\\s*\\{[^}]*)(${prop}\\s*:[^;]+;)`, 's');
                if (regex.test(modifiedCss)) {
                  modifiedCss = modifiedCss.replace(regex, `$1${prop}: ${val};`);
                } else {
                  const selectorRegex = new RegExp(`(\\.${className}\\s*\\{)([^}]*)`, 's');
                  if (selectorRegex.test(modifiedCss)) {
                    modifiedCss = modifiedCss.replace(selectorRegex, `$1$2\n  ${prop}: ${val};`);
                  }
                }
              }
            }
          }
          el.removeAttribute('style');
        }
      }
      
      el.removeAttribute('data-eid');
      el.removeAttribute('data-style-scope');
    });

    return { html: clone.innerHTML.trim(), css: modifiedCss };
  }
}
