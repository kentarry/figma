import { figmaColorToRgba, sanitizeClassName, rgbaToHex } from './utils.js';

export class NodeParser {
  constructor() {
    this.imageNodes = [];
    this.colors = new Map();
    this.fonts = new Map();
  }

  isGraphicOnly(node) {
    if (!node) return false;
    // TEXT is considered graphic because Figma's render API renders it perfectly as an image.
    // Keeping TEXT as non-graphic caused decorative containers (reward tables, speech bubbles)
    // to NOT be flattened into images, resulting in overlapping HTML elements.
    if (node.type === 'TEXT') return true;
    if (node.children && node.children.length > 0) {
      return node.children.every(child => this.isGraphicOnly(child));
    }
    const graphicTypes = ['RECTANGLE', 'ELLIPSE', 'LINE', 'VECTOR', 'STAR', 'REGULAR_POLYGON', 'BOOLEAN_OPERATION'];
    return graphicTypes.includes(node.type);
  }

  /**
   * Does this node's subtree contain actual interactive controls (buttons, inputs, links)
   * that would break if flattened into a single image? TEXT nodes alone do NOT qualify —
   * they are decorative/informational and should be flattened. Only named controls qualify.
   * MUST mirror the server-side exporter's hasNestedInteractive so client and server agree.
   */
  _hasNestedInteractive(node) {
    if (!node) return false;
    const type = node.type || '';
    const nameLower = (node.name || '').toLowerCase();
    // Actual interactive element types (NOT TEXT — text is decorative in most Figma designs)
    if (type === 'INPUT' || type === 'BUTTON') return true;
    if (nameLower.includes('btn') || nameLower.includes('button') ||
        nameLower.includes('close') || nameLower.includes('betall') ||
        nameLower.includes('reselect') || nameLower.includes('按鈕') ||
        nameLower.includes('arrow') || nameLower.includes('switch') ||
        nameLower.includes('question') || nameLower.includes('result') ||
        nameLower.includes('record') || nameLower.includes('注意事項') ||
        nameLower.includes('說明') || nameLower.includes('ok') ||
        nameLower.includes('confirm') || nameLower.includes('cancel') ||
        nameLower.includes('投注') || nameLower.includes('選擇') ||
        nameLower.includes('?') || nameLower.includes('關閉') ||
        nameLower.includes('領取') || nameLower.includes('兌換') ||
        nameLower.includes('tab') || nameLower.includes('nav') ||
        nameLower.includes('menu') || nameLower.includes('link') ||
        nameLower.includes('click') || nameLower.includes('tap') ||
        nameLower.includes('返回') ||
        nameLower.includes('確認') || nameLower.includes('確定') ||
        nameLower.includes('取消') || nameLower.includes('送出') ||
        nameLower.includes('開始') || nameLower.includes('遊戲') ||
        nameLower.includes('play') || nameLower.includes('start') ||
        nameLower.includes('go')) return true;
    if (node.children && node.children.length > 0) {
      return node.children.some(child => this._hasNestedInteractive(child));
    }
    return false;
  }

  parse(figmaNode, depth = 0, isParentGraphicOnly = false, parentLayoutMode = null) {
    if (!figmaNode) return null;

    const node = {
      id: figmaNode.id,
      name: figmaNode.name,
      type: figmaNode.type,
      className: sanitizeClassName(figmaNode.name),
      htmlTag: this.inferHtmlTag(figmaNode),
      styles: this.extractStyles(figmaNode, depth, parentLayoutMode),
      children: [],
      visible: figmaNode.visible !== false,
      depth,
      originalNode: figmaNode,
    };

    if (figmaNode.absoluteBoundingBox) {
      node.bounds = { ...figmaNode.absoluteBoundingBox };
    }

    if (figmaNode.type === 'TEXT') {
      node.characters = figmaNode.characters || '';
      if (figmaNode.characterStyleOverrides && figmaNode.styleOverrideTable) {
        node.mixedCharacters = this._parseMixedText(figmaNode);
      }
    }

    const hasImageFill = Array.isArray(figmaNode.fills) && figmaNode.fills.some(f => f.type === 'IMAGE');
    const hasExportSettings = Array.isArray(figmaNode.exportSettings) && figmaNode.exportSettings.length > 0;
    const isGraphic = this.isGraphicOnly(figmaNode);
    // A graphic-only node with no interactive descendants is exported by the SERVER
    // (findExportableNodes) as ONE flat image slice, after which it stops recursing.
    // We MUST honour the same rule so client and server agree on the image set.
    const graphicOnly = isGraphic && !this._hasNestedInteractive(figmaNode);

    if (hasImageFill || hasExportSettings || (graphicOnly && !isParentGraphicOnly)) {
      this.imageNodes.push(node.id);
      node.hasImage = true;
    }

    // When this node is itself the flattened image slice, DO NOT descend into its
    // children: the server never exported them individually, so keeping them would
    // emit URL-less nodes that paint as blank/transparent boxes over the slice —
    // which is exactly how images "go missing" after conversion. This mirrors the
    // server's `if (graphicOnly) return;`.
    const truncateForImage = graphicOnly && !isParentGraphicOnly;

    if (Array.isArray(figmaNode.children) && figmaNode.visible !== false && !truncateForImage) {
      node.children = figmaNode.children
        .filter(c => c.visible !== false)
        .map(c => this.parse(c, depth + 1, isParentGraphicOnly || graphicOnly, figmaNode.layoutMode || null))
        .filter(Boolean);
    }

    if (depth === 0) {
      this.deduplicateTextNodes(node);
    }

    return node;
  }

  deduplicateTextNodes(root) {
    if (!root) return;
    const allTextNodes = [];
    const collectTextNodes = (node, parent) => {
      if (!node) return;
      if (node.type === 'TEXT') {
        allTextNodes.push({ node, parent });
      }
      if (node.children) {
        for (const child of node.children) {
          collectTextNodes(child, node);
        }
      }
    };
    collectTextNodes(root, null);

    const toRemove = new Set();

    for (let i = 0; i < allTextNodes.length; i++) {
      const itemA = allTextNodes[i];
      if (toRemove.has(itemA.node)) continue;

      for (let j = i + 1; j < allTextNodes.length; j++) {
        const itemB = allTextNodes[j];
        if (toRemove.has(itemB.node)) continue;

        const textA = (itemA.node.characters || '').trim();
        const textB = (itemB.node.characters || '').trim();

        if (textA === textB && itemA.node.bounds && itemB.node.bounds) {
          const bA = itemA.node.bounds;
          const bB = itemB.node.bounds;
          const dx = Math.abs(bA.x - bB.x);
          const dy = Math.abs(bA.y - bB.y);
          const dw = Math.abs(bA.width - bB.width);
          const dh = Math.abs(bA.height - bB.height);

          if (dx <= 6 && dy <= 6 && dw <= 6 && dh <= 6) {
            toRemove.add(itemB.node);
          }
        }
      }
    }

    const removeFromTree = (node) => {
      if (!node || !node.children) return;
      node.children = node.children.filter(child => {
        if (toRemove.has(child)) {
          console.log(`[NodeParser] Global deduplicated overlapping text node: "${child.characters}" (${child.id})`);
          return false;
        }
        return true;
      });
      for (const child of node.children) {
        removeFromTree(child);
      }
    };
    removeFromTree(root);
  }

  extractStyles(node, depth, parentLayoutMode = null) {
    if (!node) return {};
    const styles = {};

    const bbox = node.absoluteBoundingBox;
    if (bbox && bbox.width != null && bbox.height != null) {
      styles.width = `${Math.round(bbox.width)}px`;
      styles.height = `${Math.round(bbox.height)}px`;
    }

    this._extractFills(node, styles);
    this._extractStrokes(node, styles);
    this._extractEffects(node, styles);
    this._extractLayout(node, styles, parentLayoutMode);
    this._extractCornerRadius(node, styles);
    this._extractTextStyles(node, styles);

    if (node.opacity !== undefined && node.opacity < 1) {
      styles.opacity = node.opacity.toFixed(2);
    }

    if (node.clipsContent) {
      styles.overflow = 'hidden';
    }

    // Strip borders and backgrounds from image tags to prevent visual blank frames
    const htmlTag = this.inferHtmlTag(node);
    const hasImageFill = Array.isArray(node.fills) && node.fills.some(f => f.type === 'IMAGE');
    const hasExportSettings = Array.isArray(node.exportSettings) && node.exportSettings.length > 0;
    const isGraphic = this.isGraphicOnly(node);

    if (htmlTag === 'img') {
      delete styles.border;
      delete styles.outline;
      delete styles['background-color'];
      delete styles['background-image'];
      delete styles['background'];
    } else if (hasImageFill || hasExportSettings || (isGraphic && depth > 0)) {
      // For buttons/divs with image fill, export settings, or graphic-only assets,
      // strip layout border, outline, background-color, and solid background
      // shorthand to ensure transparent png/svg backgrounds render cleanly.
      delete styles.border;
      delete styles.outline;
      delete styles['background-color'];
      delete styles['background'];
      if (styles['background-image'] && !styles['background-image'].includes('url(')) {
        delete styles['background-image'];
      }
    }

    return styles;
  }

  _extractFills(node, styles) {
    if (node?.type === 'TEXT') return;
    if (!Array.isArray(node?.fills) || !node.fills.length) return;
    const visibleFills = node.fills.filter(f => f.visible !== false);
    if (!visibleFills.length) return;

    // Single fill: use simple properties for backward compatibility
    if (visibleFills.length === 1) {
      const fill = visibleFills[0];
      this._applySingleFill(fill, styles);
      return;
    }

    // Multiple fills: generate layered CSS background (last fill = bottom layer)
    // Figma renders fills top-to-bottom, CSS layers are also top-to-bottom in shorthand
    const layers = [];
    let hasImage = false;

    for (const fill of visibleFills) {
      if (fill.type === 'SOLID' && fill.color) {
        const rgba = figmaColorToRgba(fill.color, fill.opacity);
        layers.push(`linear-gradient(${rgba}, ${rgba})`);
        this._trackColor(rgba);
      } else if ((fill.type === 'GRADIENT_LINEAR' || fill.type === 'GRADIENT_RADIAL' || fill.type === 'GRADIENT_ANGULAR' || fill.type === 'GRADIENT_DIAMOND') && fill.gradientStops) {
        layers.push(this._calculateGradient(fill));
      } else if (fill.type === 'IMAGE') {
        hasImage = true;
      }
    }

    if (layers.length) {
      styles['background'] = layers.join(', ');
    }
    if (hasImage) {
      styles['background-size'] = 'cover';
      styles['background-position'] = 'center';
      styles['background-repeat'] = 'no-repeat';
    }
  }

  /**
   * Apply a single fill to styles (used when there's exactly one visible fill).
   * @param {object} fill - The Figma fill object
   * @param {object} styles - The styles object to populate
   */
  _applySingleFill(fill, styles) {
    if (fill.type === 'SOLID' && fill.color) {
      const rgba = figmaColorToRgba(fill.color, fill.opacity);
      styles['background-color'] = rgba;
      this._trackColor(rgba);
    } else if ((fill.type === 'GRADIENT_LINEAR' || fill.type === 'GRADIENT_RADIAL' || fill.type === 'GRADIENT_ANGULAR' || fill.type === 'GRADIENT_DIAMOND') && fill.gradientStops) {
      styles['background-image'] = this._calculateGradient(fill);
    } else if (fill.type === 'IMAGE') {
      styles['background-size'] = fill.scaleMode === 'FILL' ? 'cover' : 'contain';
      styles['background-position'] = 'center';
      styles['background-repeat'] = 'no-repeat';
    }
  }

  _extractStrokes(node, styles) {
    if (!Array.isArray(node?.strokes) || !node.strokes.length) return;
    const stroke = node.strokes.find(s => s.visible !== false);
    if (!stroke?.color) return;

    const color = figmaColorToRgba(stroke.color, stroke.opacity);
    const weight = node.strokeWeight || 1;
    const align = node.strokeAlign || 'INSIDE';
    styles.border = `${weight}px solid ${color}`;

    if (align === 'OUTSIDE') {
      styles['outline'] = `${weight}px solid ${color}`;
      delete styles.border;
    }
  }

  _extractEffects(node, styles) {
    if (!Array.isArray(node?.effects) || !node.effects.length) return;

    const shadows = [];
    const filters = [];

    for (const effect of node.effects) {
      if (effect.visible === false) continue;

      if (effect.type === 'DROP_SHADOW' || effect.type === 'INNER_SHADOW') {
        const c = effect.color ? figmaColorToRgba(effect.color) : 'rgba(0,0,0,0.25)';
        const x = Math.round(effect.offset?.x || 0);
        const y = Math.round(effect.offset?.y || 0);
        const blur = Math.round(effect.radius || 0);
        const spread = Math.round(effect.spread || 0);
        const inset = effect.type === 'INNER_SHADOW' ? 'inset ' : '';
        shadows.push(`${inset}${x}px ${y}px ${blur}px ${spread}px ${c}`);
      } else if (effect.type === 'LAYER_BLUR') {
        filters.push(`blur(${Math.round(effect.radius || 0)}px)`);
      } else if (effect.type === 'BACKGROUND_BLUR') {
        styles['backdrop-filter'] = `blur(${Math.round(effect.radius || 0)}px)`;
      }
    }

    if (shadows.length) styles['box-shadow'] = shadows.join(', ');
    if (filters.length) styles.filter = filters.join(' ');
  }

  _extractLayout(node, styles, parentLayoutMode = null) {
    if (!node) return;

    if (node.layoutMode) {
      styles.display = 'flex';
      styles['flex-direction'] = node.layoutMode === 'HORIZONTAL' ? 'row' : 'column';

      const justifyMap = {
        MIN: 'flex-start',
        CENTER: 'center',
        MAX: 'flex-end',
        SPACE_BETWEEN: 'space-between',
      };
      const alignMap = {
        MIN: 'flex-start',
        CENTER: 'center',
        MAX: 'flex-end',
        STRETCH: 'stretch',
      };

      if (node.primaryAxisAlignItems) {
        styles['justify-content'] = justifyMap[node.primaryAxisAlignItems] || 'flex-start';
      }
      if (node.counterAxisAlignItems) {
        styles['align-items'] = alignMap[node.counterAxisAlignItems] || 'flex-start';
      }
      if (node.itemSpacing !== undefined && node.itemSpacing > 0) {
        styles.gap = `${node.itemSpacing}px`;
      }
      if (node.layoutWrap === 'WRAP') {
        styles['flex-wrap'] = 'wrap';
      }
    }

    // Auto Layout sizing (set on the CHILD, interpreted against the PARENT's
    // direction). layoutSizingHorizontal/Vertical are ABSOLUTE axes, but CSS
    // needs them mapped to MAIN vs CROSS axis:
    //   • CROSS-axis FILL  → stretch the size (width/height: 100%)
    //   • MAIN-axis  FILL  → grow to share the parent's free space (flex-grow)
    // Mapping every FILL blindly to `flex: 1` (which is flex-basis:0) makes a
    // child ignore its own size and split the parent equally with its siblings —
    // so deeply nested fixed/hug frames get crushed to a fraction of their
    // height. Using the parent direction keeps cross-axis FILL as a plain
    // stretch and leaves fixed/hug heights intact.
    const parentIsRow = parentLayoutMode === 'HORIZONTAL';
    const parentIsCol = parentLayoutMode === 'VERTICAL';

    if (node.layoutSizingHorizontal === 'FILL') {
      if (parentIsRow) {
        // horizontal is the MAIN axis of a row → grow
        styles['flex-grow'] = '1';
        styles['flex-basis'] = '0';
      } else {
        // horizontal is the CROSS axis of a column (or unknown parent) → stretch
        styles['width'] = '100%';
      }
    } else if (node.layoutSizingHorizontal === 'HUG') {
      // HUG = size to content. Keep the Figma-measured bbox width (already set in
      // extractStyles) so containers that own a flattened background image render
      // at their true size; only fall back to `auto` when no bbox width is known.
      if (!styles['width']) styles['width'] = 'auto';
    }

    if (node.layoutSizingVertical === 'FILL') {
      if (parentIsCol) {
        // vertical is the MAIN axis of a column → grow
        styles['flex-grow'] = '1';
        styles['flex-basis'] = '0';
      } else {
        // vertical is the CROSS axis of a row (or unknown parent) → stretch
        styles['height'] = '100%';
      }
    } else if (node.layoutSizingVertical === 'HUG') {
      // Keep the Figma-measured bbox height rather than collapsing to content —
      // deep flex/hug chains otherwise shrink to a fraction of the design height.
      if (!styles['height']) styles['height'] = 'auto';
    }

    // layoutAlign for cross-axis alignment of individual children
    if (node.layoutAlign === 'STRETCH') {
      styles['align-self'] = 'stretch';
    }

    // layoutGrow for main-axis fill (set independently of the sizing mode)
    if (node.layoutGrow === 1) {
      styles['flex-grow'] = '1';
    }

    // Note: constraint-based positioning is intentionally NOT applied here.
    // All positioning (absolute/relative) is handled by _applyAbsolutePositions in app.js
    // to avoid conflicts between the two systems.

    if (node.paddingLeft !== undefined || node.paddingTop !== undefined) {
      const pt = node.paddingTop || 0;
      const pr = node.paddingRight || 0;
      const pb = node.paddingBottom || 0;
      const pl = node.paddingLeft || 0;
      if (pt === pr && pr === pb && pb === pl && pt > 0) {
        styles.padding = `${pt}px`;
      } else if (pt === pb && pl === pr && (pt > 0 || pl > 0)) {
        styles.padding = `${pt}px ${pl}px`;
      } else if (pt > 0 || pr > 0 || pb > 0 || pl > 0) {
        styles.padding = `${pt}px ${pr}px ${pb}px ${pl}px`;
      }
    }
  }

  _extractCornerRadius(node, styles) {
    if (node.cornerRadius !== undefined && node.cornerRadius > 0) {
      styles['border-radius'] = `${node.cornerRadius}px`;
    } else if (node.rectangleCornerRadii) {
      const [tl, tr, br, bl] = node.rectangleCornerRadii;
      if (tl === tr && tr === br && br === bl && tl > 0) {
        styles['border-radius'] = `${tl}px`;
      } else {
        styles['border-radius'] = `${tl}px ${tr}px ${br}px ${bl}px`;
      }
    }
  }

  _extractTextStyles(node, styles) {
    if (node?.type !== 'TEXT') return;

    const s = node.style || {};
    if (s.fontFamily) {
      styles['font-family'] = `'${s.fontFamily}', sans-serif`;
      this._trackFont(s.fontFamily, s.fontWeight);
    }
    if (s.fontSize) styles['font-size'] = `${s.fontSize}px`;
    if (s.fontWeight) styles['font-weight'] = String(s.fontWeight);
    if (s.lineHeightPx) styles['line-height'] = `${Math.round(s.lineHeightPx)}px`;
    if (s.letterSpacing != null) styles['letter-spacing'] = `${Number(s.letterSpacing).toFixed(1)}px`;
    if (s.textAlignHorizontal) {
      const map = { LEFT: 'left', CENTER: 'center', RIGHT: 'right', JUSTIFIED: 'justify' };
      styles['text-align'] = map[s.textAlignHorizontal] || 'left';
    }
    if (s.textDecoration === 'UNDERLINE') styles['text-decoration'] = 'underline';
    if (s.textCase === 'UPPER') styles['text-transform'] = 'uppercase';
    if (s.textCase === 'LOWER') styles['text-transform'] = 'lowercase';

    if (Array.isArray(node.fills) && node.fills.length) {
      const fill = node.fills.find(f => f.visible !== false && f.type === 'SOLID');
      if (fill?.color) {
        const rgba = figmaColorToRgba(fill.color, fill.opacity);
        styles.color = rgba;
        this._trackColor(rgba);
      }
    }

    // ── Prevent text reflow/overlap (跑版) when a TEXT node is emitted as real HTML ──
    // This path runs for text inside button-bearing containers (popups, bet boxes) that
    // are NOT flattened to an image. The design font is rarely available at runtime, so the
    // fallback font is wider; combined with the Figma bbox locked as a FIXED width and the
    // default white-space:normal, the text wraps onto extra lines and overflows its box,
    // colliding with neighbouring elements. Restore the design's wrapping intent via
    // textAutoResize, and let the box grow (height:auto) instead of clipping:
    //   • WIDTH_AND_HEIGHT (auto width, single line) → never auto-wrap, size to content.
    //   • HEIGHT / NONE / TRUNCATE (wraps by design) → keep width, allow growth, honour \n.
    if (s.textAutoResize === 'WIDTH_AND_HEIGHT') {
      styles['white-space'] = 'pre';      // honour explicit \n, never auto-wrap
      styles['width'] = 'auto';           // bbox.x is the text's true left edge, so grow right
      styles['height'] = 'auto';
    } else {
      styles['white-space'] = 'pre-wrap'; // wrap within the fixed width, honour explicit \n
      styles['height'] = 'auto';          // grow vertically rather than clip/overlap
    }
  }

  _trackColor(colorStr) {
    if (!this.colors.has(colorStr)) {
      this.colors.set(colorStr, (this.colors.size + 1));
    }
  }

  _trackFont(family, weight) {
    const key = `${family}:${weight || 400}`;
    if (!this.fonts.has(key)) {
      this.fonts.set(key, { family, weight: weight || 400 });
    }
  }

  inferHtmlTag(node) {
    const name = (node.name || '').toLowerCase();
    const type = node.type;

    if (type === 'TEXT') return 'p';
    if (name.includes('button') || name.includes('btn')) return 'button';
    if (name.includes('input') || name.includes('field')) return 'input';
    if (name.includes('image') || name.includes('img') || name.includes('photo') || name.includes('avatar')) return 'img';
    if (name.includes('icon')) return 'span';
    if (name.includes('link') || name.includes('url')) return 'a';
    if (name.includes('heading') || name.includes('title') || name.match(/^h[1-6]$/)) {
      const match = name.match(/h([1-6])/);
      return match ? `h${match[1]}` : 'h2';
    }
    if (name.includes('nav')) return 'nav';
    if (name.includes('header')) return 'header';
    if (name.includes('footer')) return 'footer';
    if (name.includes('section')) return 'section';
    if (name.includes('list')) return 'ul';
    if (name.includes('item')) return 'li';

    // If the node has an IMAGE fill and no children, render as <img>
    if (Array.isArray(node.fills) && node.fills.some(f => f.type === 'IMAGE') && (!Array.isArray(node.children) || !node.children.length)) {
      return 'img';
    }

    if (type === 'FRAME' || type === 'COMPONENT' || type === 'INSTANCE' || type === 'GROUP') return 'div';
    if (type === 'RECTANGLE' || type === 'ELLIPSE' || type === 'LINE' || type === 'VECTOR') return 'div';

    return 'div';
  }

  getColorSystem() {
    return [...this.colors.entries()].map(([color, index]) => ({ color, index }));
  }

  getFontSystem() {
    return [...this.fonts.values()];
  }

  getImageNodeIds() {
    return [...this.imageNodes];
  }

  reset() {
    this.imageNodes = [];
    this.colors.clear();
    this.fonts.clear();
  }

  _escapeHtml(str) {
    if (!str) return '';
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  _calculateGradient(fill) {
    if (!fill.gradientStops) return '';
    const stops = fill.gradientStops
      .map(s => `${figmaColorToRgba(s.color)} ${Math.round(s.position * 100)}%`)
      .join(', ');
      
    if (fill.type === 'GRADIENT_LINEAR') {
      let angleStr = '';
      if (fill.gradientHandlePositions && fill.gradientHandlePositions.length >= 2) {
        const p0 = fill.gradientHandlePositions[0];
        const p1 = fill.gradientHandlePositions[1];
        const dx = p1.x - p0.x;
        const dy = p1.y - p0.y;
        let angle = Math.round(Math.atan2(dy, dx) * 180 / Math.PI + 90);
        if (angle < 0) angle += 360;
        angleStr = `${angle}deg, `;
      }
      return `linear-gradient(${angleStr}${stops})`;
    } else if (fill.type === 'GRADIENT_RADIAL') {
      return `radial-gradient(circle, ${stops})`;
    } else if (fill.type === 'GRADIENT_ANGULAR') {
      return `conic-gradient(${stops})`;
    } else if (fill.type === 'GRADIENT_DIAMOND') {
      return `radial-gradient(ellipse, ${stops})`;
    }
    return `linear-gradient(${stops})`;
  }

  _parseMixedText(node) {
    const chars = node.characters || '';
    if (!chars) return '';
    const overrides = node.characterStyleOverrides;
    const table = node.styleOverrideTable;
    
    if (!overrides || !table || !overrides.length || Object.keys(table).length === 0) {
      return this._escapeHtml(chars);
    }
    
    let html = '';
    let currentStyleId = overrides[0];
    let startIdx = 0;
    
    for (let i = 1; i <= chars.length; i++) {
      const styleId = i < chars.length ? overrides[i] : null;
      if (styleId !== currentStyleId || i === chars.length) {
        const textSegment = chars.substring(startIdx, i);
        const styleObj = currentStyleId ? table[currentStyleId] : null;
        
        if (styleObj && Object.keys(styleObj).length > 0) {
          const styles = {};
          this._extractFills({ fills: styleObj.fills }, styles);
          this._extractTextStyles({ type: 'TEXT', style: styleObj }, styles);
          
          let styleStr = '';
          for (const [prop, val] of Object.entries(styles)) {
            styleStr += `${prop}:${val};`;
          }
          if (styleStr) {
            html += `<span style="${styleStr}">${this._escapeHtml(textSegment)}</span>`;
          } else {
            html += this._escapeHtml(textSegment);
          }
        } else {
          html += this._escapeHtml(textSegment);
        }
        
        currentStyleId = styleId;
        startIdx = i;
      }
    }
    return html;
  }
}
