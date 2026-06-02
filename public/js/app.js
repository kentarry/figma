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
      setTimeout(() => {
        if (this.visualEditor) {
          const zoomPercent = this.visualEditor.fitToScreen();
          const zoomEl = document.getElementById('zoom-level');
          if (zoomEl && zoomPercent) {
            zoomEl.textContent = `${zoomPercent}%`;
          }
        }
      }, 150);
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
  _applyImageUrls(node, imageUrls, _stats) {
    if (!node || !imageUrls) return;
    // Track stats on the first (root) call only
    const isRoot = !_stats;
    if (isRoot) {
      _stats = { total: 0, hasImage: 0, matched: 0, missingUrl: [] };
    }
    try {
      _stats.total++;
      
      const hasExportedImage = node.id && imageUrls[node.id] && !isRoot;

      if (node.hasImage || hasExportedImage) {
        _stats.hasImage++;
        if (node.id && imageUrls[node.id]) {
          _stats.matched++;
          const proxyUrl = this.figmaApi.getImageProxyUrl(imageUrls[node.id]);
          if (proxyUrl) {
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
            node.styles['background-size'] = node.styles['background-size'] || 'cover';
            node.styles['background-position'] = node.styles['background-position'] || 'center';
            node.styles['background-repeat'] = 'no-repeat';
            
            // Also set imageUrl for <img> tag rendering
            node.imageUrl = proxyUrl;
            node.hasImage = true;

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
                if (tag === 'input' || tag === 'a' || tag === 'button' || n.type === 'TEXT' || tag === 'p') return true;
                if (nameLower.includes('btn') || nameLower.includes('button') || 
                    nameLower.includes('close') || nameLower.includes('betall') || 
                    nameLower.includes('reselect') || nameLower.includes('按鈕') ||
                    nameLower.includes('arrow') || nameLower.includes('switch') ||
                    nameLower.includes('question') || nameLower.includes('result') ||
                    nameLower.includes('record') || nameLower.includes('注意事項') ||
                    nameLower.includes('說明') || nameLower.includes('ok') ||
                    nameLower.includes('confirm') || nameLower.includes('cancel') ||
                    nameLower.includes('投注') || nameLower.includes('選擇')) return true;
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
                node.htmlTag = 'img';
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
        for (const child of node.children) {
          this._applyImageUrls(child, imageUrls, _stats);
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

      const isFlexContainer = node.styles.display === 'flex';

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
        for (let i = 0; i < node.children.length; i++) {
          const child = node.children[i];
          if (child.bounds && node.bounds) {
            child.styles = child.styles || {};
            // Only apply absolute positioning if the parent doesn't use auto-layout (flex)
            if (!isFlexContainer) {
              child.styles.position = 'absolute';
              child.styles.left = `${Math.round(child.bounds.x - node.bounds.x)}px`;
              child.styles.top = `${Math.round(child.bounds.y - node.bounds.y)}px`;
              // Preserve Figma layer order: later children render on top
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