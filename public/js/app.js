import { FigmaAPI } from './figma-api.js';
import { NodeParser } from './node-parser.js';
import { CodeGenerator } from './code-generator.js';
import { EditorView } from './views/editor-view.js';
import { PromptBuilder } from './prompt-builder.js';
import { ConnectView } from './views/connect-view.js';
import { SelectView } from './views/select-view.js';
import { copyToClipboard, downloadAsZip, debounce, formatDate, escapeHtml } from './utils.js';
import { PromptView } from './views/prompt-view.js';

class App {
  constructor() {
    this.state = {
      currentView: 'view-connect',
      fileKey: null,
      fileData: null,
      selectedNodes: new Set(),
      parsedTree: null,
      generatedCode: null,
      generatedPrompt: '',
      screenNodes: {},
      screenImages: {},
      localImagesMap: new Map(),
    };

    // Device presets
    this.DEVICE_PRESETS = {
      ios:     { name: 'iOS 橫屏',    width: 844,  height: 390 },
      android: { name: 'Android 橫屏', width: 800,  height: 360 },
      win:     { name: 'WIN 桌面',     width: 1280, height: 720 },
      event:   { name: '活動頁',       width: 800,  height: 600 },
    };

    // Auto-save state
    this._saveTimer = null;
    this._hasUnsavedChanges = false;
    this._backupCreated = false;

    this.figmaApi = new FigmaAPI();
    this.nodeParser = new NodeParser();
    this.codeGenerator = new CodeGenerator();
    this.promptBuilder = new PromptBuilder();

    // Editor view (owns visualEditor instance; access via this.visualEditor getter)
    this.editorView = new EditorView({
      figmaApi: this.figmaApi,
      nodeParser: this.nodeParser,
      codeGenerator: this.codeGenerator,
      promptBuilder: this.promptBuilder,
      app: this,
    });

    // Delegate connect view to extracted module
    this.connectView = new ConnectView({
      figmaApi: this.figmaApi,
      nodeParser: this.nodeParser,
      codeGenerator: this.codeGenerator,
      promptBuilder: this.promptBuilder,
      app: this,
    });

    // Delegate select view to extracted module
    this.selectView = new SelectView({
      figmaApi: this.figmaApi,
      nodeParser: this.nodeParser,
      codeGenerator: this.codeGenerator,
      promptBuilder: this.promptBuilder,
      app: this,
    });

    // Delegate prompt view to extracted module
    this.promptView = new PromptView({ promptBuilder: this.promptBuilder, app: this });

    this._init();
  }

  _init() {
    this._initLucide();
    this._initNavigation();
    this.connectView.init();
    this.selectView.init();
    this.editorView.init();
    this._initPromptView();
    this._initShortcuts();
    this._initKeyboardShortcuts();
    this._initImageErrorPanel();
    this.connectView.restoreToken();
    this.loadLocalImagesList();
  }

  _initLucide() {
    if (window.lucide) {
      lucide.createIcons();
    }
  }

  // ─── Toast ───
  toast(message, type = 'info', duration = 3000) {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;

    const iconMap = { success: 'check-circle', error: 'x-circle', info: 'info', warning: 'alert-triangle' };
    toast.innerHTML = `
      <i data-lucide="${iconMap[type] || 'info'}" class="toast-icon"></i>
      <span class="toast-message">${message}</span>
      <button class="toast-close" onclick="this.parentElement.remove()">
        <i data-lucide="x"></i>
      </button>
    `;

    container.appendChild(toast);
    lucide.createIcons({ nodes: [toast] });
    requestAnimationFrame(() => toast.classList.add('show'));

    setTimeout(() => {
      toast.classList.remove('show');
      setTimeout(() => toast.remove(), 300);
    }, duration);
  }

  // ─── Progress Bar ───
  setProgress(percent, show = true) {
    const bar = document.getElementById('progress-bar');
    const fill = document.getElementById('progress-fill');
    bar.classList.toggle('hidden', !show);
    fill.style.width = `${percent}%`;
    if (percent >= 100) {
      setTimeout(() => bar.classList.add('hidden'), 600);
    }
  }

  // ─── Navigation ───
  _initNavigation() {
    document.querySelectorAll('.nav-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        this.showView(btn.dataset.view);
      });
    });
  }

  showView(viewId) {
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));

    const view = document.getElementById(viewId);
    const nav = document.querySelector(`[data-view="${viewId}"]`);
    if (view) view.classList.add('active');
    if (nav) nav.classList.add('active');

    this.state.currentView = viewId;

    if (viewId === 'view-editor') {
      requestAnimationFrame(() => {
        setTimeout(() => {
          if (this.visualEditor) {
            const zoomPercent = this.visualEditor.fitToScreen();
            const zoomEl = document.getElementById('zoom-level');
            if (zoomEl && zoomPercent) {
              zoomEl.textContent = `${zoomPercent}%`;
            }
          }
        }, 200);
      });
    }
  }

  enableNav(viewId) {
    const btn = document.querySelector(`[data-view="${viewId}"]`);
    if (btn) btn.disabled = false;
  }


  // ─── Connect View (delegated to ConnectView module) ───
  _restoreToken() { this.connectView.restoreToken(); }
  _initConnectView() { this.connectView.init(); }
  _detectNodeIdInUrl(url) { this.connectView.detectNodeIdInUrl(url); }
  async _handleLocalDemo() { return this.connectView.handleLocalDemo(); }
  async _handleConnect() { return this.connectView.handleConnect(); }

  _updateConnectionStatus(connected) {
    const badge = document.getElementById('connection-status');
    const text = badge.querySelector('.status-text');
    badge.className = `status-badge ${connected ? 'connected' : 'disconnected'}`;
    text.textContent = connected ? '已連接' : '未連接';
  }

  // ─── Select View (delegated to SelectView module) ───
  _initSelectView() { this.selectView.init(); }
  _populateSelectView(fileData) { this.selectView.populate(fileData); }
  _buildNodeTree(docNode) { this.selectView._buildNodeTree(docNode); }
  _createTreeItem(node, expanded) { return this.selectView._createTreeItem(node, expanded); }
  _previewNode(node) { this.selectView._previewNode(node); }
  _toggleAllNodes(checked) { this.selectView._toggleAllNodes(checked); }
  _updateSelectedCount() { this.selectView._updateSelectedCount(); }
  _updateParentCheckboxState(itemEl) { this.selectView._updateParentCheckboxState(itemEl); }
  _filterNodes(query) { this.selectView._filterNodes(query); }
  async _handleConvert() { return this.selectView.handleConvert(); }
  async _handleLocalConvert(nodeIds, spinner) { return this.selectView.handleLocalConvert(nodeIds, spinner); }

  // --- Editor View (delegated to EditorView module) ---
  get visualEditor() { return this.editorView?.visualEditor; }

  _initEditorView() { this.editorView.init(); }
  _loadEditorView(code, tree) { this.editorView.loadEditorView(code, tree); }
  _buildDesignTree(tree, container, depth) { this.editorView._buildDesignTree(tree, container, depth); }
  _populateScreenSelector(tree) { this.editorView.populateScreenSelector(tree); }
  _showAllDevicePreview() { this.editorView._showAllDevicePreview(); }
  _checkImageErrors() { this.editorView._checkImageErrors(); }
  _updateUndoRedoButtons() { this.editorView._updateUndoRedoButtons(); }
  _setSaveStatus(status) { this.editorView._setSaveStatus(status); }
  _markUnsaved() { this.editorView._markUnsaved(); }
  async _ensureBackup() { return this.editorView._ensureBackup(); }
  async _saveToServer() { return this.editorView._saveToServer(); }
  async _restoreFromBackup() { return this.editorView._restoreFromBackup(); }
  _initShortcuts() { this.editorView._initShortcuts(); }
  _initKeyboardShortcuts() { this.editorView._initKeyboardShortcuts(); }
  _initImageErrorPanel() { this.editorView._initImageErrorPanel(); }
  _updateFigmaOverlay(v) { this.editorView._updateFigmaOverlay(v); }
  _getScreenNodeId(v) { return this.editorView._getScreenNodeId(v); }
  _getFigmaOverlayUrl(v) { return this.editorView._getFigmaOverlayUrl(v); }

  _renderProperties(info) {
    const panel = document.getElementById('properties-panel');
    if (!info) {
      panel.innerHTML = '<div class="properties-placeholder"><i data-lucide="mouse-pointer-click"></i><p>選擇元素以檢視屬性</p></div>';
      lucide.createIcons({ nodes: [panel] });
      return;
    }

    const currentScope = info.element.getAttribute('data-style-scope') || 'class';
    this.visualEditor.activeScope = currentScope;

    let html = `
      <div class="prop-header">
        <span class="prop-tag">&lt;${info.tagName}&gt;</span>
        ${info.id ? `<span class="prop-id">#${info.id}</span>` : ''}
        <span class="prop-class">.${info.className || '—'}</span>
        ${info.eid ? `<span class="prop-eid" title="元素唯一 ID">${info.eid}</span>` : ''}
      </div>

      <div class="prop-section">
        <div class="prop-section-title">編輯設定 (自動同步 HTML/CSS)</div>
        <div class="prop-row">
          <label class="prop-label">編輯範圍</label>
          <div class="prop-value-wrapper">
            <select class="form-select" id="prop-edit-scope" style="width:100%; height:28px; font-size:12px; background-color: var(--bg-input); color: var(--text-main); border: 1px solid var(--border-color); border-radius: 4px; outline:none; cursor:pointer;">
              <option value="individual" ${currentScope === 'individual' ? 'selected' : ''}>僅限此物件 (Inline)</option>
              <option value="class" ${currentScope === 'class' ? 'selected' : ''}>同類別元件 (Class)</option>
            </select>
          </div>
        </div>
      </div>
    `;

    if (info.textContent) {
      html += `<div class="prop-section">
        <div class="prop-section-title">內容</div>
        <div class="prop-text-content">${escapeHtml(info.textContent)}</div>
      </div>`;
    }

    html += `<div class="prop-section"><div class="prop-section-title">CSS 屬性</div>`;

    const editableProps = ['position', 'top', 'left', 'right', 'bottom', 'width', 'height', 'padding', 'margin', 'background-color', 'color', 'border-radius', 'font-size', 'font-weight', 'gap', 'opacity'];

    // Ensure core position/size fields always appear even with default values
    const coreFields = ['width', 'height', 'left', 'top'];
    const mergedProps = { ...info.properties };
    for (const field of coreFields) {
      if (!(field in mergedProps)) {
        mergedProps[field] = 'auto';
      }
    }

    for (const [prop, value] of Object.entries(mergedProps)) {
      const isEditable = editableProps.includes(prop);
      const isColor = prop.includes('color') || prop.includes('background');
      const colorMatch = value.match(/rgba?\([\d\s,.]+\)/);

      html += `<div class="prop-row">
        <label class="prop-label">${prop}</label>
        <div class="prop-value-wrapper">`;

      if (isColor && colorMatch) {
        const colorVal = colorMatch[0];
        html += `<input type="color" class="prop-color-input" data-prop="${prop}" value="${this._rgbaToHexInput(colorVal)}">`;
      }

      if (isEditable) {
        html += `<input type="text" class="prop-input" data-prop="${prop}" value="${value}">`;
      } else {
        html += `<span class="prop-value">${value}</span>`;
      }

      html += `</div></div>`;
    }

    html += `</div>`;

    panel.innerHTML = html;

    const scopeSelect = panel.querySelector('#prop-edit-scope');
    scopeSelect.addEventListener('change', (e) => {
      const val = e.target.value;
      this.visualEditor.activeScope = val;
      info.element.setAttribute('data-style-scope', val);
      this.toast(`編輯範圍切換為: ${val === 'individual' ? '僅限此物件 (Inline → 同步 HTML)' : '同類別所有元件 (Class → 同步 CSS)'}`, 'info');
    });

    panel.querySelectorAll('.prop-input').forEach(input => {
      input.addEventListener('change', () => {
        const scope = scopeSelect.value;
        this.visualEditor.updateProperty(input.dataset.prop, input.value, scope);
      });
    });

    panel.querySelectorAll('.prop-color-input').forEach(input => {
      input.addEventListener('input', () => {
        const propInput = panel.querySelector(`.prop-input[data-prop="${input.dataset.prop}"]`);
        if (propInput) propInput.value = input.value;
        const scope = scopeSelect.value;
        this.visualEditor.updateProperty(input.dataset.prop, input.value, scope);
      });
    });
  }

  _rgbaToHexInput(rgba) {
    const match = rgba.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
    if (!match) return '#000000';
    const [, r, g, b] = match;
    return `#${[r, g, b].map(v => parseInt(v).toString(16).padStart(2, '0')).join('')}`;
  }

  // ─── Prompt View (delegated to PromptView module) ───
  _initPromptView() { this.promptView.init(); }

  _getPromptOptions() {
    return this.promptView.getOptions();
  }

  _loadPromptView(prompt) {
    this.promptView.load(prompt);
  }

  async loadLocalImagesList() {
    if (this._localImagesPromise) return this._localImagesPromise;
    this._localImagesPromise = (async () => {
      try {
        const res = await fetch('/api/local/images-list');
        if (res.ok) {
          const data = await res.json();
          const map = new Map();
          if (Array.isArray(data.images)) {
            for (const path of data.images) {
              const filename = path.split('/').pop();
              const key = filename.toLowerCase().replace(/\.(png|jpg|jpeg|gif|svg)$/i, '');
              map.set(key, path);
            }
          }
          this.state.localImagesMap = map;
          console.log(`[App] Loaded ${map.size} local image mappings.`);
        }
      } catch (e) {
        console.warn('[App] Failed to load local images list:', e.message);
        this.state.localImagesMap = new Map();
      }
    })();
    return this._localImagesPromise;
  }

  /**
   * Recursively walk the parsed tree and inject Figma-exported image URLs
   * into each node's styles so CodeGenerator can render them.
   */
  /**
   * True if this node IS a non-empty TEXT node or has one anywhere in its subtree.
   * Used by the editable-output policy to decide a frame must stay a live
   * container (real text) instead of being flattened into a picture.
   */
  _hasTextDescendant(node) {
    if (!node) return false;
    if (node.type === 'TEXT' && node.characters && String(node.characters).trim()) return true;
    if (Array.isArray(node.children)) {
      for (const c of node.children) {
        if (this._hasTextDescendant(c)) return true;
      }
    }
    return false;
  }

  /**
   * True if this node, or anything in its subtree, has its own exported image
   * slice. Used by the slice engine to tell a layout container (whose parts are
   * individually sliced → recurse) from an atomic asset (paint once → stop).
   */
  _subtreeHasSlice(node, imageUrls) {
    if (!node) return false;
    if (node.id && imageUrls[node.id]) return true;
    if (Array.isArray(node.children)) {
      return node.children.some(c => this._subtreeHasSlice(c, imageUrls));
    }
    return false;
  }

  /**
   * The flatten render URL for a screen: its OWN Figma export if available,
   * otherwise the largest near-full-frame descendant render (e.g. the inner
   * "Main" frame inside a 首頁 component instance). (Retained for optional
   * flatten use; slice mode does not call it.)
   */
  _findScreenRender(screen, imageUrls) {
    if (screen.id && imageUrls[screen.id]) return imageUrls[screen.id];
    const sb = screen.bounds || (screen.originalNode && screen.originalNode.absoluteBoundingBox);
    const screenArea = sb ? (sb.width || 0) * (sb.height || 0) : 0;
    let best = null, bestArea = 0;
    const walk = (n) => {
      if (!n) return;
      if (n.id && imageUrls[n.id]) {
        const b = n.bounds || (n.originalNode && n.originalNode.absoluteBoundingBox);
        const a = b ? (b.width || 0) * (b.height || 0) : 0;
        // only a render covering most of the screen counts as a full-frame flatten
        if (screenArea > 0 && a >= screenArea * 0.6 && a > bestArea) { best = imageUrls[n.id]; bestArea = a; }
      }
      (n.children || []).forEach(walk);
    };
    walk(screen);
    return best;
  }

  /**
   * Collect every interactive control (button/link/input) anywhere under a screen
   * and return them as a FLAT list, re-parented directly under the screen and
   * stripped of all baked visuals — transparent, absolutely-positioned hotspots
   * layered over the flattened render. The render already shows the buttons, so
   * the hotspots must paint nothing (otherwise they ghost). This keeps the screen
   * clickable while staying pixel-identical to Figma.
   */
  _collectHotspots(node, out) {
    for (const child of (node.children || [])) {
      const tag = child.htmlTag;
      const interactive = tag === 'button' || tag === 'a' || tag === 'input';
      if (interactive && child.bounds) {
        child.children = [];
        child.styles = child.styles || {};
        delete child.styles['background-image'];
        delete child.styles['background'];
        delete child.styles['background-color'];
        delete child.styles.border;
        delete child.styles.outline;
        child.styles['background-color'] = 'transparent';
        child.styles.cursor = 'pointer';
        child.imageUrl = null;
        out.push(child);
      } else {
        this._collectHotspots(child, out); // dig for nested controls
      }
    }
    return out;
  }

  _applyImageUrls(node, imageUrls, _stats, ancestorImaged = false, isTopScreen = false) {
    if (!node || !imageUrls) return;
    // Track stats on the first (root) call only
    const isRoot = !_stats;
    if (isRoot) {
      _stats = { total: 0, hasImage: 0, matched: 0, missingUrl: [] };
    }
    // Tracks whether THIS node ends up carrying a flattened frame image, so its
    // descendants know their visuals are already baked into an ancestor.
    let appliedImage = false;
    try {
      _stats.total++;

      // ── SLICE MODE: keep every object as its own editable / resizable element ──
      // Mark each top-level screen (so code-generator emits data-screen for the
      // interactive runtime). Clip horizontally (never a sideways strip) but allow
      // VERTICAL SCROLL: a popup taller than the viewport (歷史紀錄 / 快速儲值 …) then
      // scrolls inside its own window instead of being cut off or spilling below the
      // page. A normal screen whose content fits shows no scrollbar. We do NOT flatten
      // — each asset stays an individual, selectable/resizable slice.
      const _isContainer = node.type === 'CANVAS' || node.type === 'DOCUMENT';
      const _isScreen = (isRoot && !_isContainer) || isTopScreen;
      if (_isScreen) {
        node._isScreen = true;
        node.styles = node.styles || {};
        delete node.styles.overflow;
        node.styles['overflow-x'] = 'hidden';
        node.styles['overflow-y'] = 'auto';
      }

      // Under a node that already baked an ancestor frame image, every
      // non-interactive descendant just re-paints pixels the ancestor render
      // already shows. A solid-fill box (e.g. an empty table cell) then COVERS
      // that render with a blank rectangle, and a live TEXT copy double-prints
      // its glyphs (the ghosted overlap). Neutralise both so only the faithful
      // ancestor image shows. Interactive controls are left untouched.
      if (ancestorImaged) {
        const st = node.styles || {};
        const interactive = node.htmlTag === 'button' || node.htmlTag === 'a' || node.htmlTag === 'input';
        const hasText = !!(node.characters && String(node.characters).trim());
        const ownExport = node.id && imageUrls[node.id];
        if (!interactive) {
          if (hasText) {
            // Hide the live duplicate (kept in the DOM, just not painted).
            st.visibility = 'hidden';
          } else if (!ownExport) {
            // A solid-colour overlay box with no image of its own — drop its fill.
            const solidFill =
              (st['background-image'] && st['background-image'].includes('gradient')) ||
              (st['background-color'] && st['background-color'] !== 'transparent' && st['background-color'] !== 'rgba(0, 0, 0, 0)');
            if (solidFill) {
              delete st['background-color'];
              delete st['background'];
              if (st['background-image'] && !st['background-image'].includes('url(')) {
                delete st['background-image'];
              }
            }
          }
        }
        node.styles = st;
      }

      // Allow root to get its image unless it's a CANVAS/DOCUMENT container
      const isContainerType = node.type === 'CANVAS' || node.type === 'DOCUMENT';
      const hasExportedImage = node.id && imageUrls[node.id] && !(isRoot && isContainerType);

      // ── LAYOUT-CONTAINER vs ATOMIC-ASSET ──
      // A real slicing tool must paint each asset's OWN image, not bake the whole
      // screen into one flattened screenshot. The previous policy made the screen
      // frame (e.g. "Main") the image keeper and neutralised every descendant —
      // that is exactly why the homepage came out as one giant picture with 70+
      // empty <img> placeholders ("破圖") and no individual image data.
      //
      // Treat a node as a LAYOUT CONTAINER (do NOT flatten it; recurse so its
      // children paint their own slices) when it is:
      //   • the root, or a top-level screen (direct child of a CANVAS/DOCUMENT), or
      //   • a FRAME whose layout holds ≥2 children that each carry their own slice.
      // Everything else with a slice URL is an ATOMIC ASSET (INSTANCE / component /
      // graphic / image) and is painted once, then stops (descendants baked in).
      // A node is a pass-through layout container when its OWN children already
      // carry their individual slices — painting (or flattening) it would bury
      // those child slices. Only a node with no sliced children is an atomic asset
      // worth painting itself (e.g. the whole reward table, a single background).
      const childHasSlice = Array.isArray(node.children) &&
        node.children.some(c => this._subtreeHasSlice(c, imageUrls));
      const isLayoutContainer = isRoot || isTopScreen || isContainerType || childHasSlice;

      if (isLayoutContainer) {
        // Mark so downstream (e.g. the root-frame background in handleConvert) does
        // not re-flatten this container.
        node._layoutContainer = true;
        node.styles = node.styles || {};
        // A wrapper must be a real container, never an <img>: code-generator drops
        // the children of an <img>, which would discard the very slices nested
        // inside it (this is why nested img_left_bg / prize slides came out blank).
        if (node.htmlTag === 'img') node.htmlTag = 'div';
        // Strip any flattened fill that would cover the child slices painted on top.
        if (node.styles['background-image'] && node.styles['background-image'].includes('url(')) {
          delete node.styles['background-image'];
          delete node.styles['background-size'];
          delete node.styles['background-position'];
          delete node.styles['background-repeat'];
        }
        node.imageUrl = null;
      } else if (node.hasImage || hasExportedImage) {
        _stats.hasImage++;
        if (node.id && imageUrls[node.id]) {
          _stats.matched++;
          const proxyUrl = this.figmaApi.getImageProxyUrl(imageUrls[node.id]);
          // ── IMAGE-FIDELITY POLICY ──
          // The OUTERMOST flattened frame image is the figma render of the whole
          // frame, so it ALREADY contains every descendant's pixels. Re-painting a
          // nested frame image on top stacks a second, slightly-misaligned copy of
          // the same content → the ghosted/"doubled" banner and text. So under a
          // node that already baked an ancestor image, withhold this node's own
          // image and let the faithful ancestor render show through. Interactive
          // controls (button/a/input) keep their image so they stay usable.
          const _interactive = node.htmlTag === 'button' || node.htmlTag === 'a' || node.htmlTag === 'input';
          if (proxyUrl && ancestorImaged && !_interactive) {
            node.styles = node.styles || {};
            delete node.styles['background-image'];
            delete node.styles['background'];
            delete node.styles['background-color'];
          } else if (proxyUrl) {
            node.styles = node.styles || {};

            // Clean up styles to ensure transparent PNG backgrounds show correctly and avoid overlapping borders/backgrounds
            delete node.styles.border;
            delete node.styles.outline;
            delete node.styles['background-color'];
            delete node.styles['background'];
            if (node.styles['background-image'] && !node.styles['background-image'].includes('url(')) {
              delete node.styles['background-image'];
            }
            
            node.styles['background-image'] = `url('${proxyUrl}')`;
            // A flattened FRAME export (a container with children) is rendered at
            // its exact Figma bbox size, so the image must fill the box edge-to-edge.
            // `cover` crops it whenever the export's aspect ratio differs from the
            // box (Figma trims exports to visible content, so a 1920-wide frame can
            // export a 1400-wide image) — that crop is what fractures the page
            // background and shoves the baked-in content out of alignment. Stretch
            // these to fill the box instead. Leaf graphics (logos/cards/icons) keep
            // their aspect-preserving cover/contain so they are not distorted.
            const isContainerFrame = Array.isArray(node.children) && node.children.length > 0;
            const defaultBgSize = isContainerFrame ? '100% 100%' : 'cover';
            node.styles['background-size'] = node.styles['background-size'] || defaultBgSize;
            node.styles['background-position'] = node.styles['background-position'] || (isContainerFrame ? 'top center' : 'center');
            node.styles['background-repeat'] = 'no-repeat';
            
            // Also set imageUrl for <img> tag rendering
            node.imageUrl = proxyUrl;
            node.hasImage = true;
            appliedImage = true;

            // If it's a child node and has been exported as an image asset slice,
            // we override its HTML tag to 'img' and clear its children to prevent rendering duplicate/broken HTML children.
            // We only do this for elements at depth > 1 to avoid flattening top-level screen container frames.
            if (node.depth > 1) {
              const nameLower = (node.name || '').toLowerCase();
              const hasExportSettings = node.originalNode && Array.isArray(node.originalNode.exportSettings) && node.originalNode.exportSettings.length > 0;
              
              // Helper to check if a node contains nested interactive elements (like inputs, buttons, links, or text nodes)
              const hasNestedInteractive = (n) => {
                if (!n) return false;
                const tag = n.htmlTag || '';
                const nameLower = (n.name || '').toLowerCase();
                if (tag === 'input' || tag === 'a' || tag === 'button') return true;
                // Actual interactive element types (NOT TEXT — text is decorative in most Figma designs)
                if (n.type === 'INPUT' || n.type === 'BUTTON') return true;
                if (nameLower.includes('btn') || nameLower.includes('button') || 
                    nameLower.includes('close') || nameLower.includes('betall') || 
                    nameLower.includes('reselect') || nameLower.includes('按鈕') ||
                    nameLower.includes('arrow') || nameLower.includes('switch') ||
                    nameLower.includes('question') || nameLower.includes('result') ||
                    nameLower.includes('record') || nameLower.includes('注意事項') ||
                    nameLower.includes('說明') || nameLower.includes('ok') ||
                    nameLower.includes('confirm') || nameLower.includes('cancel') ||
                    nameLower.includes('投注') || nameLower.includes('選擇') ||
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
                if (n.children && n.children.length > 0) {
                  return n.children.some(child => hasNestedInteractive(child));
                }
                return false;
              };
              
              const isGraphic = this.nodeParser.isGraphicOnly(node.originalNode);
              const shouldBeImageTag = (hasExportSettings && !hasNestedInteractive(node)) || 
                                       (isGraphic && !hasNestedInteractive(node)) ||
                                       ((nameLower.includes('img') || 
                                         nameLower.includes('image') || 
                                         nameLower.includes('icon') || 
                                         nameLower.includes('logo') || 
                                         nameLower.includes('avatar')) && !hasNestedInteractive(node)) ||
                                       !node.children?.length;
              
              if (shouldBeImageTag) {
                // Preserve interactive tags — button/a/input must stay clickable.
                // Use background-image (already set in styles) instead of <img>.
                const isInteractiveTag = node.htmlTag === 'button' || node.htmlTag === 'a' || node.htmlTag === 'input';
                if (!isInteractiveTag) {
                  node.htmlTag = 'img';
                }
                node.children = []; // Clear children to prevent duplicate rendering
              }
            }
          }
        } else {
          // Fallback: try local ingame-assets path, checking nodeName with/without extension
          const nodeName = (node.name || '').trim();
          const cleanKey = nodeName.toLowerCase().replace(/\.(png|jpg|jpeg|gif|svg)$/i, '');
          const localImagesMap = this.state.localImagesMap || new Map();
          
          if (localImagesMap.has(cleanKey)) {
            const mappedPath = localImagesMap.get(cleanKey);
            const localUrl = `/ingame-assets/images/${mappedPath}`;
            node.styles = node.styles || {};
            
            // Clean up styling to prevent borders or color backgrounds hiding the PNG
            delete node.styles.border;
            delete node.styles.outline;
            delete node.styles['background-color'];
            delete node.styles['background'];
            
            node.styles['background-image'] = `url('${localUrl}')`;
            node.styles['background-size'] = node.styles['background-size'] || 'contain';
            node.styles['background-position'] = node.styles['background-position'] || 'center';
            node.styles['background-repeat'] = 'no-repeat';
            node.imageUrl = localUrl;
            node.hasImage = true;
            appliedImage = true;
            _stats.matched++;
            console.log(`[_applyImageUrls] Fallback local image for "${nodeName}" matched to: ${localUrl}`);
          } else {
            console.log(`[_applyImageUrls] Fallback local image skipped for "${nodeName}" (file does not exist locally)`);
            if (node.styles) {
              delete node.styles['background-image'];
            }
            node.imageUrl = '';
            node.hasImage = false;
          }
        }
      }
      if (node.children && node.children.length > 0) {
        // Children of a CANVAS/DOCUMENT root are top-level screens — never flatten
        // them into a single screenshot; let their own assets slice through.
        const childrenAreTopScreens = node.type === 'CANVAS' || node.type === 'DOCUMENT';
        for (const child of node.children) {
          this._applyImageUrls(child, imageUrls, _stats, ancestorImaged || appliedImage, childrenAreTopScreens);
        }
      }
    } catch (err) {
      console.warn('[_applyImageUrls] Error processing node:', node?.id, err.message);
    }
    // Print summary on root exit
    if (isRoot) {
      console.log(`[_applyImageUrls] Summary: ${_stats.total} nodes total, ${_stats.hasImage} with hasImage, ${_stats.matched} matched URLs`);
      if (_stats.missingUrl.length > 0) {
        console.warn(`[_applyImageUrls] Nodes with hasImage but NO URL: ${_stats.missingUrl.join(', ')}`);
      }
      console.log(`[_applyImageUrls] Available image IDs: ${Object.keys(imageUrls).slice(0, 10).join(', ')}`);
    }
  }


  /**
   * Calculate the bounding box that encompasses all children on a page.
   * Used when creating a virtual container for page-scope auto-convert.
   */
  _calculatePageBounds(children) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const child of children) {
      const box = child.absoluteBoundingBox;
      if (!box) continue;
      minX = Math.min(minX, box.x);
      minY = Math.min(minY, box.y);
      maxX = Math.max(maxX, box.x + box.width);
      maxY = Math.max(maxY, box.y + box.height);
    }
    if (minX === Infinity) return { x: 0, y: 0, width: 1400, height: 800 };
    return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  }

  /**
   * Convert Figma's absolute coordinates into parent-relative positions.
   * The root node becomes position:relative, children become position:absolute.
   */
  _applyAbsolutePositions(node, parentBounds, isRoot = true) {
    if (!node) return;
    try {
      node.styles = node.styles || {};

      let isFlexContainer = node.styles.display === 'flex';

      // ── CAROUSEL / FILMSTRIP DETECTION ──
      // A swiper lays its slides in a strip far longer than the visible window —
      // slide N's Figma bounds start at/after the frame's right (or bottom) edge,
      // meant to be revealed by swiper JS at runtime. Figma marks the wrapper as
      // auto-layout, so we'd otherwise render it as flex and squeeze every slide
      // into the narrow window while each slide's image keeps its full size — the 4
      // prize/超商 cards then pile up on top of each other. Lay such a strip out by
      // its absolute Figma coordinates and clip it instead, so only the first slide
      // shows (the rest stay in the DOM, off-screen, keeping their real slices).
      // Never treat a top-level SCREEN as a filmstrip: a screen with a tall child
      // (a popup taller than the viewport) is scrollable content, not a horizontal
      // carousel — clipping it here would override its overflow-y:auto and stop it
      // scrolling (e.g. the 交付 dialog). Only real inner strips (swiper) qualify.
      let isFilmstrip = false;
      if (!isRoot && !node._isScreen && node.bounds && Array.isArray(node.children) && node.children.length >= 2) {
        const right = node.bounds.x + node.bounds.width;
        const bottom = node.bounds.y + node.bounds.height;
        isFilmstrip = node.children.some(c => {
          const b = c.bounds;
          return b && (b.x >= right - 1 || b.y >= bottom - 1);
        });
      }
      if (isFilmstrip) {
        isFlexContainer = false;
        delete node.styles.display;
        delete node.styles['flex-direction'];
        delete node.styles['justify-content'];
        delete node.styles['align-items'];
        delete node.styles.gap;
        node.styles.overflow = 'hidden';
      }

      // A Figma auto-layout frame has a definite size. When one of its children
      // uses flex-grow (Figma "FILL"), an `auto` main-axis size on the container
      // collapses to 0 — flex-basis:0 on the grow child wins over its own height,
      // and the container shrinks to nothing. Pin the container's main-axis size
      // to its Figma bounds so the FILL child resolves to the designed height.
      if (isFlexContainer && node.bounds && Array.isArray(node.children)) {
        const mainAxisProp = (node.originalNode && node.originalNode.layoutMode === 'HORIZONTAL')
          ? 'width' : 'height';
        const hasGrowChild = node.children.some(c => {
          const f = c.styles && (c.styles.flex || c.styles['flex-grow']);
          return f && f !== 'none' && f !== '0' && f !== '0 0 auto';
        });
        const cur = node.styles[mainAxisProp];
        if (hasGrowChild && (!cur || cur === 'auto')) {
          node.styles[mainAxisProp] = `${Math.round(node.bounds[mainAxisProp])}px`;
        }
      }

      if (isRoot && node.bounds) {
        // Root frame: use relative positioning, set explicit size
        node.styles.position = 'relative';
        node.styles.width = `${Math.round(node.bounds.width)}px`;
        node.styles.height = `${Math.round(node.bounds.height)}px`;
        // Don't clip content — allow elements extending beyond frame to be visible
        node.styles.overflow = 'visible';
      } else if (!isRoot && node.bounds && node.children && node.children.length > 0 && !isFlexContainer) {
        // Non-root containers with children: must be a positioning context
        // so that their absolutely-positioned children reference them correctly
        if (!node.styles.position || node.styles.position === 'static') {
          node.styles.position = node.styles.position === 'absolute' ? 'absolute' : 'relative';
        }
      }

      if (node.children) {
        // Figma auto-layout (flex) frames can still hold children whose
        // `layoutPositioning` is "ABSOLUTE": those are pinned over the frame and
        // must NOT take part in the flex flow. If they stay in flow they occupy
        // vertical/horizontal space and shove their siblings aside — which is
        // exactly how a full-page background slice "breaks" the wrapper and leaves
        // the real content misaligned below it.
        const absChildren = isFlexContainer
          ? node.children.filter(c => c.originalNode && c.originalNode.layoutPositioning === 'ABSOLUTE')
          : [];
        if (absChildren.length && (!node.styles.position || node.styles.position === 'static')) {
          // The flex frame must become a positioning context to anchor them.
          node.styles.position = 'relative';
        }

        for (let i = 0; i < node.children.length; i++) {
          const child = node.children[i];
          const childIsAbsolute = !!(child.originalNode && child.originalNode.layoutPositioning === 'ABSOLUTE');
          if (child.bounds && node.bounds) {
            child.styles = child.styles || {};
            if (!isFlexContainer || childIsAbsolute) {
              // Absolutely positioned: either the whole frame is non-flex, or this
              // specific child opted out of the auto-layout flow.
              child.styles.position = 'absolute';
              child.styles.left = `${Math.round(child.bounds.x - node.bounds.x)}px`;
              child.styles.top = `${Math.round(child.bounds.y - node.bounds.y)}px`;
              // Preserve Figma layer order: later children render on top
              child.styles['z-index'] = String(i + 1);
              if (childIsAbsolute) {
                // Strip auto-layout sizing that would fight absolute positioning.
                delete child.styles.flex;
                delete child.styles['flex-grow'];
                delete child.styles['align-self'];
              }
            } else if (absChildren.length) {
              // In-flow flex sibling living next to absolute siblings: keep it in
              // the flex flow, but give it a stacking context so Figma's paint
              // order (later child = on top) still holds against the absolute layers.
              if (!child.styles.position || child.styles.position === 'static') {
                child.styles.position = 'relative';
              }
              child.styles['z-index'] = String(i + 1);
            }
          }
          this._applyAbsolutePositions(child, node.bounds, false);
        }
      }
    } catch (err) {
      console.warn('[_applyAbsolutePositions] Error:', node?.id, err.message);
    }
  }

}

document.addEventListener('DOMContentLoaded', () => {
  try {
    window.app = new App();
  } catch (err) {
    console.error('[App Init Error]', err);
    document.body.innerHTML = `<div style="padding:40px;text-align:center;color:#ff6b6b;font-family:sans-serif;">
      <h2>初始化錯誤</h2><p>${err.message}</p>
      <button onclick="location.reload()" style="margin-top:16px;padding:8px 24px;cursor:pointer;">重新載入</button>
    </div>`;
  }
});