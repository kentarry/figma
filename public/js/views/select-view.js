import { debounce, formatDate, escapeHtml } from '../utils.js';

/**
 * SelectView — handles the "select nodes" step of the conversion pipeline.
 *
 * Responsibilities:
 *  - Rendering the Figma document tree with checkboxes
 *  - Node preview (local & Figma modes)
 *  - Select/deselect all, search/filter
 *  - Triggering conversion (Figma mode & local mode)
 */
export class SelectView {
  constructor({ figmaApi, nodeParser, codeGenerator, promptBuilder, app }) {
    this.figmaApi = figmaApi;
    this.nodeParser = nodeParser;
    this.codeGenerator = codeGenerator;
    this.promptBuilder = promptBuilder;
    this.app = app;

    /** @private race-guard token for async preview requests */
    this._currentPreviewRequest = null;
  }

  // ─── Initialisation ───

  init() {
    document.getElementById('btn-back-connect').addEventListener('click', () => this.app.showView('view-connect'));
    document.getElementById('btn-select-all').addEventListener('click', () => this._toggleAllNodes(true));
    document.getElementById('btn-deselect-all').addEventListener('click', () => this._toggleAllNodes(false));
    document.getElementById('btn-start-convert').addEventListener('click', () => this.handleConvert());

    const searchInput = document.getElementById('input-search-nodes');
    const clearBtn = document.getElementById('btn-clear-search');

    searchInput.addEventListener('input',
      debounce((e) => {
        this._filterNodes(e.target.value);
        if (clearBtn) clearBtn.style.display = e.target.value ? '' : 'none';
      }, 200)
    );

    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        searchInput.value = '';
        this._filterNodes('');
        clearBtn.style.display = 'none';
        searchInput.focus();
      });
    }

    // Dismiss preselect hint
    const dismissBtn = document.getElementById('btn-dismiss-preselect');
    if (dismissBtn) {
      dismissBtn.addEventListener('click', () => {
        const hint = document.getElementById('preselect-hint');
        if (hint) hint.classList.add('hidden');
      });
    }
  }

  // ─── Populate ───

  populate(fileData) {
    document.getElementById('file-name').textContent = fileData.name || '未命名檔案';
    document.getElementById('file-last-modified').querySelector('span').textContent = formatDate(fileData.lastModified);
    const versionText = fileData.version === 'local' ? '本地模式' : `v${fileData.version || '—'}`;
    document.getElementById('file-version').querySelector('span').textContent = versionText;

    if (fileData.thumbnailUrl) {
      const thumb = document.getElementById('file-thumbnail');
      thumb.innerHTML = `<img src="${this.figmaApi.getImageProxyUrl(fileData.thumbnailUrl)}" alt="縮圖" onerror="this.style.display='none'">`;
    }

    this._buildNodeTree(fileData.document);

    // Show/hide the preselect hint
    const hintEl = document.getElementById('preselect-hint');
    if (hintEl) hintEl.classList.add('hidden');
  }

  // ─── Pre-select a node by ID (from URL node-id) ───

  preselectNode(nodeId) {
    if (!nodeId) return;
    const normalizedId = nodeId.replace(/-/g, ':');
    const container = document.getElementById('node-tree');
    if (!container) return;

    // Find the tree-item whose checkbox has data-node-id matching
    const allCheckboxes = container.querySelectorAll('.node-checkbox');
    let targetCheckbox = null;
    for (const cb of allCheckboxes) {
      if (cb.dataset.nodeId === normalizedId) {
        targetCheckbox = cb;
        break;
      }
    }

    if (!targetCheckbox) {
      console.warn(`[preselectNode] Node ${normalizedId} not found in tree`);
      return;
    }

    // Expand all ancestor tree-items so the node is visible
    let parentItem = targetCheckbox.closest('.tree-item');
    const targetItem = parentItem;
    while (parentItem) {
      const parentChildren = parentItem.parentElement;
      if (parentChildren && parentChildren.classList.contains('tree-children')) {
        parentChildren.classList.remove('collapsed');
        const chevron = parentChildren.previousElementSibling?.querySelector('.tree-chevron');
        if (chevron) chevron.classList.add('expanded');
      }
      parentItem = parentChildren?.closest('.tree-item');
    }

    // Check the checkbox and trigger cascade to children
    targetCheckbox.checked = true;
    targetCheckbox.dispatchEvent(new Event('change', { bubbles: true }));

    // Scroll into view and highlight
    requestAnimationFrame(() => {
      const row = targetCheckbox.closest('.tree-row');
      if (row) {
        row.scrollIntoView({ behavior: 'smooth', block: 'center' });
        row.classList.add('preselected-highlight');
        setTimeout(() => row.classList.remove('preselected-highlight'), 3000);
      }
    });

    // Show hint banner
    const hintEl = document.getElementById('preselect-hint');
    if (hintEl) {
      hintEl.classList.remove('hidden');
      const nameEl = hintEl.querySelector('.preselect-node-name');
      if (nameEl) {
        const nameSpan = targetCheckbox.closest('.tree-row')?.querySelector('.tree-name');
        nameEl.textContent = nameSpan?.textContent || normalizedId;
      }
    }
  }

  // ─── Tree Building ───

  _buildNodeTree(docNode) {
    const container = document.getElementById('node-tree');
    container.innerHTML = '';

    if (!docNode?.children) return;

    for (const page of docNode.children) {
      const pageEl = this._createTreeItem(page, true);
      container.appendChild(pageEl);
    }

    lucide.createIcons({ nodes: [container] });
  }

  _createTreeItem(node, expanded = false) {
    const hasChildren = node.children?.length > 0;
    const item = document.createElement('div');
    item.className = 'tree-item';
    item.dataset.nodeId = node.id;
    item.dataset.nodeName = node.name || '';

    const typeIconMap = {
      CANVAS: 'file', FRAME: 'square', GROUP: 'group', COMPONENT: 'component',
      INSTANCE: 'copy', TEXT: 'type', RECTANGLE: 'square', ELLIPSE: 'circle',
      LINE: 'minus', VECTOR: 'pen-tool', IMAGE: 'image', BOOLEAN_OPERATION: 'layers',
      COMPONENT_SET: 'grid', SECTION: 'layout', TABLE: 'table', STICKY: 'sticky-note',
      SHAPE_WITH_TEXT: 'message-square', CONNECTOR: 'link', STAMP: 'badge',
      WIDGET: 'puzzle', SLICE: 'scissors', STAR: 'star',
    };

    const iconName = typeIconMap[node.type] || 'box';
    const dims = node.absoluteBoundingBox
      ? `${Math.round(node.absoluteBoundingBox.width)}×${Math.round(node.absoluteBoundingBox.height)}`
      : '';

    // Escape node.id for safe use in HTML attributes (handles quotes, special chars)
    const safeId = escapeHtml(node.id).replace(/'/g, '&#39;').replace(/"/g, '&quot;');
    const safeName = escapeHtml(node.name || '未命名');

    const row = document.createElement('div');
    row.className = 'tree-row';
    row.innerHTML = `
      ${hasChildren ? `<span class="tree-chevron ${expanded ? 'expanded' : ''}"><i data-lucide="chevron-right"></i></span>` : '<span class="tree-chevron-spacer"></span>'}
      <label class="tree-checkbox">
        <input type="checkbox" class="node-checkbox">
        <span class="checkmark"></span>
      </label>
      <i data-lucide="${iconName}" class="tree-type-icon"></i>
      <span class="tree-name">${safeName}</span>
      ${dims ? `<span class="tree-dims">${dims}</span>` : ''}
      <span class="tree-type-label">${node.type}</span>
    `;

    // Set data-node-id via DOM API instead of innerHTML to avoid escaping issues
    const checkbox = row.querySelector('.node-checkbox');
    if (checkbox) {
      checkbox.dataset.nodeId = node.id;
    }

    item.appendChild(row);

    row.querySelector('.tree-checkbox input')?.addEventListener('change', (e) => {
      e.stopPropagation();
      const isChecked = e.target.checked;

      const toggleFn = (targetNode, targetEl) => {
        if (isChecked) {
          this.app.state.selectedNodes.add(targetNode.id);
        } else {
          this.app.state.selectedNodes.delete(targetNode.id);
        }

        const cb = targetEl.querySelector(':scope > .tree-row .node-checkbox');
        if (cb) {
          cb.checked = isChecked;
          cb.indeterminate = false;
        }

        if (targetNode.children && targetNode.children.length > 0) {
          const childrenContainer = targetEl.querySelector(':scope > .tree-children');
          if (childrenContainer) {
            const childItems = childrenContainer.children;
            for (let i = 0; i < targetNode.children.length; i++) {
              if (childItems[i]) {
                toggleFn(targetNode.children[i], childItems[i]);
              }
            }
          }
        }
      };

      toggleFn(node, item);

      // Bubble up: update parent checkbox indeterminate state
      this._updateParentCheckboxState(item);

      this._updateSelectedCount();
    });


    if (hasChildren) {
      const chevron = row.querySelector('.tree-chevron');
      const childContainer = document.createElement('div');
      childContainer.className = `tree-children ${expanded ? '' : 'collapsed'}`;

      for (const child of node.children) {
        childContainer.appendChild(this._createTreeItem(child, false));
      }

      chevron.addEventListener('click', (e) => {
        e.stopPropagation();
        chevron.classList.toggle('expanded');
        childContainer.classList.toggle('collapsed');
      });

      item.appendChild(childContainer);
    }

    row.addEventListener('click', (e) => {
      if (e.target.closest('.tree-checkbox') || e.target.closest('.tree-chevron')) return;
      document.querySelectorAll('.tree-row.selected').forEach(r => r.classList.remove('selected'));
      row.classList.add('selected');
      this._previewNode(node);
    });

    return item;
  }

  // ─── Preview ───

  _previewNode(node) {
    const preview = document.getElementById('node-preview');
    const info = document.getElementById('preview-info');

    // Show loading state
    preview.innerHTML = `<div class="preview-placeholder"><div class="spinner" style="border-color:rgba(88,166,255,0.3);border-top-color:#58a6ff;width:24px;height:24px;"></div><p style="margin-top:8px">載入中...</p></div>`;
    const previewRequestId = Symbol();
    this._currentPreviewRequest = previewRequestId;

    if (node.absoluteBoundingBox) {
      const b = node.absoluteBoundingBox;
      info.innerHTML = `
        <div class="info-row"><span>類型</span><span>${node.type}</span></div>
        <div class="info-row"><span>尺寸</span><span>${Math.round(b.width)} × ${Math.round(b.height)}</span></div>
        <div class="info-row"><span>位置</span><span>(${Math.round(b.x)}, ${Math.round(b.y)})</span></div>
      `;
    } else {
      info.innerHTML = `
        <div class="info-row"><span>類型</span><span>${node.type || 'FILE'}</span></div>
        <div class="info-row"><span>名稱</span><span>${escapeHtml(node.name || '')}</span></div>
      `;
    }

    // Local mode: preview images directly or show file info
    if (this.app.state.isLocalMode && node._localPath) {
      const ext = (node._localPath || '').split('.').pop().toLowerCase();
      if (['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp'].includes(ext)) {
        preview.innerHTML = `<img src="/ingame-assets/${node._localPath}" alt="${escapeHtml(node.name || '')}" class="preview-image" onerror="this.parentElement.innerHTML='<p style=color:var(--text-tertiary)>圖片載入失敗</p>'">`;
      } else if (['aspx', 'html', 'htm'].includes(ext)) {
        preview.innerHTML = `<div class="preview-placeholder"><i data-lucide="file-code" style="width:32px;height:32px;color:var(--accent-primary)"></i><p style="margin-top:8px">${escapeHtml(node.name)}</p><p style="font-size:11px;color:var(--text-tertiary);margin-top:4px">${node._fileSize ? Math.round(node._fileSize / 1024) + ' KB' : ''} · 點擊「開始轉換」預覽</p></div>`;
        lucide.createIcons({ nodes: [preview] });
      } else if (['css', 'scss', 'sass'].includes(ext)) {
        preview.innerHTML = `<div class="preview-placeholder"><i data-lucide="palette" style="width:32px;height:32px;color:var(--accent-primary)"></i><p style="margin-top:8px">${escapeHtml(node.name)}</p><p style="font-size:11px;color:var(--text-tertiary);margin-top:4px">樣式檔案 · ${node._fileSize ? Math.round(node._fileSize / 1024) + ' KB' : ''}</p></div>`;
        lucide.createIcons({ nodes: [preview] });
      } else {
        preview.innerHTML = `<div class="preview-placeholder"><i data-lucide="file" style="width:32px;height:32px"></i><p style="margin-top:8px">${escapeHtml(node.name)}</p></div>`;
        lucide.createIcons({ nodes: [preview] });
      }
      return;
    }

    // Figma mode: fetch rendered image
    if (this.app.state.fileKey) {
      this.figmaApi.getImages(this.app.state.fileKey, node.id, 'png', 2)
        .then(data => {
          if (this._currentPreviewRequest !== previewRequestId) return; // race guard
          const url = data.images?.[node.id];
          if (url) {
            preview.innerHTML = `<img src="${this.figmaApi.getImageProxyUrl(url)}" alt="預覽" class="preview-image">`;
          } else {
            preview.innerHTML = `<div class="preview-placeholder"><p>此節點無法預覽</p></div>`;
          }
        })
        .catch(() => {
          if (this._currentPreviewRequest !== previewRequestId) return;
          preview.innerHTML = `<div class="preview-placeholder"><p>預覽載入失敗</p></div>`;
        });
    } else {
      preview.innerHTML = `<div class="preview-placeholder"><i data-lucide="mouse-pointer-click"></i><p>選擇節點以預覽</p></div>`;
      lucide.createIcons({ nodes: [preview] });
    }
  }

  // ─── Checkbox Helpers ───

  _toggleAllNodes(checked) {
    // Directly toggle all checkboxes without expanding nodes (performance fix)
    this.app.state.selectedNodes.clear();
    const checkboxes = document.querySelectorAll('.node-checkbox');
    checkboxes.forEach(cb => {
      cb.checked = checked;
      if (checked && cb.dataset.nodeId) {
        this.app.state.selectedNodes.add(cb.dataset.nodeId);
      }
    });
    this._updateSelectedCount();
  }

  _updateSelectedCount() {
    const count = this.app.state.selectedNodes.size;
    const countEl = document.getElementById('selected-count');
    const detailEl = document.getElementById('selected-detail');
    countEl.textContent = count;
    document.getElementById('btn-start-convert').disabled = count === 0;

    // Show type breakdown if available
    if (detailEl && count > 0) {
      const types = {};
      document.querySelectorAll('.node-checkbox:checked').forEach(cb => {
        const treeItem = cb.closest('.tree-item');
        if (treeItem) {
          const typeLabel = treeItem.querySelector(':scope > .tree-row .tree-type-label');
          if (typeLabel) {
            const t = typeLabel.textContent.trim();
            types[t] = (types[t] || 0) + 1;
          }
        }
      });
      const typeSummary = Object.entries(types)
        .sort(([,a], [,b]) => b - a)
        .slice(0, 4)
        .map(([t, n]) => `${t}×${n}`)
        .join('  ');
      detailEl.textContent = typeSummary || '';
      detailEl.style.display = typeSummary ? '' : 'none';
    } else if (detailEl) {
      detailEl.textContent = '';
      detailEl.style.display = 'none';
    }
  }

  /** Bubble up parent checkbox indeterminate state */
  _updateParentCheckboxState(itemEl) {
    let parentItem = itemEl.parentElement?.closest('.tree-item');
    while (parentItem) {
      const childCheckboxes = parentItem.querySelectorAll(':scope > .tree-children .node-checkbox');
      const total = childCheckboxes.length;
      let checkedCount = 0;
      childCheckboxes.forEach(cb => { if (cb.checked) checkedCount++; });

      const parentCb = parentItem.querySelector(':scope > .tree-row .node-checkbox');
      if (parentCb) {
        if (checkedCount === 0) {
          parentCb.checked = false;
          parentCb.indeterminate = false;
        } else if (checkedCount === total) {
          parentCb.checked = true;
          parentCb.indeterminate = false;
        } else {
          parentCb.checked = false;
          parentCb.indeterminate = true;
        }
      }
      parentItem = parentItem.parentElement?.closest('.tree-item');
    }
  }

  // ─── Search / Filter ───

  _filterNodes(query) {
    const q = query.toLowerCase();
    const allItems = document.querySelectorAll('.tree-item');

    if (!q) {
      // Clear search: show all
      allItems.forEach(item => { item.style.display = ''; });
      return;
    }

    // Mark matching items and propagate visibility to ancestors
    const matchSet = new Set();
    allItems.forEach(item => {
      const name = (item.dataset.nodeName || '').toLowerCase();
      if (name.includes(q)) {
        matchSet.add(item);
        // Also mark all ancestor .tree-item so parent folders stay visible
        let parent = item.parentElement?.closest('.tree-item');
        while (parent) {
          matchSet.add(parent);
          parent = parent.parentElement?.closest('.tree-item');
        }
      }
    });

    allItems.forEach(item => {
      item.style.display = matchSet.has(item) ? '' : 'none';
    });

    // Auto-expand matching items' parents
    matchSet.forEach(item => {
      const children = item.querySelector(':scope > .tree-children');
      if (children) children.classList.remove('collapsed');
      const chevron = item.querySelector(':scope > .tree-row .tree-chevron');
      if (chevron) chevron.classList.add('expanded');
    });
  }

  // ─── Convert (Figma mode) ───

  async handleConvert() {
    const originalNodeIds = [...this.app.state.selectedNodes];
    if (!originalNodeIds.length) return;

    // Load local images list to ensure mapping is ready
    await this.app.loadLocalImagesList();

    // Filter out redundant child nodes if their parent/ancestor is already selected
    const selectedSet = new Set(originalNodeIds);
    const nodeIds = [];
    const parentMap = new Map();

    if (this.app.state.fileData && this.app.state.fileData.document) {
      const walkBuildParentMap = (node, parent) => {
        if (!node) return;
        if (parent) parentMap.set(node.id, parent.id);
        if (node.children) {
          for (const child of node.children) {
            walkBuildParentMap(child, node);
          }
        }
      };
      walkBuildParentMap(this.app.state.fileData.document, null);

      for (const id of originalNodeIds) {
        let isChildOfSelected = false;
        let currId = id;
        while (parentMap.has(currId)) {
          const parentId = parentMap.get(currId);
          if (selectedSet.has(parentId)) {
            isChildOfSelected = true;
            break;
          }
          currId = parentId;
        }
        if (!isChildOfSelected) {
          nodeIds.push(id);
        }
      }
    } else {
      // Fallback
      nodeIds.push(...originalNodeIds);
    }

    if (nodeIds.length > 20) {
      const confirmConvert = confirm(`[提示] 您選擇了 ${nodeIds.length} 個頂層節點。通常您只需要勾選最頂層的 1~2 個 Frame 節點即可。\n\n一次轉換過多頂層節點會導致轉換速度變慢，是否仍然要繼續轉換？`);
      if (!confirmConvert) return;
    }

    const spinner = document.getElementById('convert-spinner');
    spinner.classList.remove('hidden');
    const convertBtn = document.getElementById('btn-start-convert');
    const convertBtnText = convertBtn?.querySelector('.btn-text') || convertBtn;
    if (convertBtnText) convertBtnText.textContent = '轉換中...';
    this.app.setProgress(10);

    try {
      // Local mode: parse ASPX/HTML files directly
      if (this.app.state.isLocalMode) {
        return await this.handleLocalConvert(nodeIds, spinner);
      }

      // ── Use /api/figma/convert-nodes: only fetch & export selected nodes ──
      this.app.setProgress(20);
      const token = this.figmaApi.getToken();

      let convertRes;
      const maxRetries = 3;
      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        convertRes = await fetch(
          `/api/figma/convert-nodes?fileKey=${encodeURIComponent(this.app.state.fileKey)}&nodeIds=${encodeURIComponent(nodeIds.join(','))}`,
          { headers: { 'X-Figma-Token': token } }
        );

        if (convertRes.status === 429) {
          const errData = await convertRes.json().catch(() => ({}));
          if (errData.canRetry === false) {
            throw new Error(errData.error || '您的 Figma Token 已被官方限制呼叫，請更換 Token 或使用地端本地模式。');
          }
          if (attempt < maxRetries) {
            const waitSec = errData.retryAfter || 30;
            this.app.toast(`Figma API 限流中，${waitSec} 秒後自動重試 (${attempt + 1}/${maxRetries})`, 'warning', waitSec * 1000);
            await new Promise(r => setTimeout(r, waitSec * 1000));
            continue;
          }
        }
        break;
      }

      if (!convertRes.ok) {
        const errData = await convertRes.json().catch(() => ({}));
        throw new Error(errData.error || `API 錯誤: ${convertRes.status}`);
      }

      const convertData = await convertRes.json();
      this.app.setProgress(50);

      // Parse the returned node documents
      this.nodeParser.reset();
      const nodeEntries = Object.entries(convertData.nodesData?.nodes || {});
      const allParsed = [];

      for (const [id, nodeObj] of nodeEntries) {
        const parsed = this.nodeParser.parse(nodeObj.document);
        if (parsed) allParsed.push(parsed);
      }

      if (!allParsed.length) {
        this.app.toast('無法解析節點', 'error');
        return;
      }

      // Merge multiple selected nodes into a single container
      let firstTree;
      if (allParsed.length === 1) {
        firstTree = allParsed[0];
      } else {
        const mergedBounds = this.app._calculatePageBounds(
          allParsed.map(n => n.originalNode).filter(Boolean)
        );
        firstTree = {
          id: 'multi-root',
          name: 'Selected Nodes',
          type: 'FRAME',
          className: 'selected-nodes',
          htmlTag: 'div',
          styles: { position: 'relative' },
          children: allParsed,
          visible: true,
          bounds: mergedBounds,
          depth: 0,
          originalNode: { absoluteBoundingBox: mergedBounds },
        };
      }

      firstTree._colorSystem = this.nodeParser.getColorSystem();
      firstTree._fontSystem = this.nodeParser.getFontSystem();
      this.app.setProgress(60);

      // A single selected CANVAS/DOCUMENT (a whole Figma page) carries no bounds
      // of its own — Figma only reports absoluteBoundingBox on frames/shapes, not
      // on page/canvas nodes. Without bounds the root never gets a size, the
      // device preset stays at the default 1280×720, and the iframe clips the
      // (much taller) page → the preview is cut off ("介面被切除"). It also leaves
      // screenGeometry.rootBounds null, breaking per-screen focus. Derive bounds
      // from the child frames so the whole pipeline (absolute positioning, device
      // preset, screen geometry) sees the real page size.
      if (!firstTree.bounds && Array.isArray(firstTree.children) && firstTree.children.length) {
        const childBoxes = firstTree.children
          .map(c => c.originalNode || (c.bounds ? { absoluteBoundingBox: c.bounds } : null))
          .filter(Boolean);
        if (childBoxes.length) {
          const derived = this.app._calculatePageBounds(childBoxes);
          firstTree.bounds = derived;
          if (firstTree.originalNode && !firstTree.originalNode.absoluteBoundingBox) {
            firstTree.originalNode.absoluteBoundingBox = derived;
          }
        }
      }

      // PER-SCREEN FLATTEN needs each top-level screen to have its OWN Figma render
      // (a 1400×788 frame render = exactly what Figma shows, popups clipped and all).
      // convert-nodes only exports nodes that carry image fills / export settings, so
      // many screen frames have no own render. Fetch a flat render for every top-level
      // screen whose own id is missing, and merge it BEFORE _applyImageUrls so the
      // flatten engine paints each screen faithfully (no blank popups, no 跑版).
      if ((firstTree.type === 'CANVAS' || firstTree.type === 'DOCUMENT') &&
          Array.isArray(firstTree.children) && firstTree.children.length) {
        convertData.images = convertData.images || {};
        const missingIds = firstTree.children
          .filter(c => c.id && c.visible !== false && !convertData.images[c.id])
          .map(c => c.id);
        if (missingIds.length) {
          try {
            const res = await this.figmaApi.getImages(this.app.state.fileKey, missingIds, 'png', 2);
            if (res && res.images) {
              let added = 0;
              for (const [id, url] of Object.entries(res.images)) {
                if (url) { convertData.images[id] = url; added++; }
              }
              console.log(`[Convert] fetched ${added} per-screen flatten renders`);
            }
          } catch (err) {
            console.warn('[Convert] failed to fetch screen renders:', err.message);
          }
          // Retry at scale 1 for any screen still missing — a tall popup (歷史紀錄 /
          // 快速儲值 …) exceeds Figma's image-size limit at 2× and returns null; at
          // 1× it usually fits. This stops their live text leaking as a black strip.
          const stillMissing = firstTree.children
            .filter(c => c.id && c.visible !== false && !convertData.images[c.id])
            .map(c => c.id);
          if (stillMissing.length) {
            try {
              const res1 = await this.figmaApi.getImages(this.app.state.fileKey, stillMissing, 'png', 1);
              if (res1 && res1.images) {
                let added1 = 0;
                for (const [id, url] of Object.entries(res1.images)) {
                  if (url) { convertData.images[id] = url; added1++; }
                }
                console.log(`[Convert] fetched ${added1} screen renders at scale 1 (tall screens)`);
              }
            } catch (err) {
              console.warn('[Convert] scale-1 retry failed:', err.message);
            }
          }
        }
      }

      // Apply image URLs from the convert-nodes response
      if (convertData.images) {
        const imgCount = Object.keys(convertData.images).length;
        console.log(`[Convert] convertData.images has ${imgCount} entries`);
        firstTree._imageUrls = convertData.images;
        this.app._applyImageUrls(firstTree, convertData.images);

        // Populate screen image cache
        this.app.state.screenImages = {};
        this.app.state.screenNodes = {};
        if (firstTree && firstTree.children) {
          firstTree.children.forEach(child => {
            if (convertData.images[child.id]) {
              this.app.state.screenImages[child.name] = this.figmaApi.getImageProxyUrl(convertData.images[child.id]);
            }
          });
        }

        // Apply root frame render as background ONLY for a true atomic root. In slice
        // mode a single-screen root is a layout container (its parts are sliced), so
        // re-flattening it would bury every editable object under one screenshot.
        if (convertData.images[firstTree.id] && firstTree.type !== 'CANVAS' && firstTree.type !== 'DOCUMENT' && !firstTree._layoutContainer && !firstTree._flattened) {
          const rootImgUrl = this.figmaApi.getImageProxyUrl(convertData.images[firstTree.id]);
          firstTree.styles['background-image'] = `url('${rootImgUrl}')`;
          firstTree.styles['background-size'] = '100% 100%';
          firstTree.styles['background-position'] = 'top left';
          firstTree.styles['background-repeat'] = 'no-repeat';
        }
      }

      // Apply absolute positioning for Figma nodes
      this.app._applyAbsolutePositions(firstTree, firstTree.bounds);

      this.app.state.parsedTree = firstTree;
      this.app.setProgress(75);

      const options = this.app._getPromptOptions();
      const code = this.codeGenerator.generate(firstTree, options);
      this.app.state.generatedCode = code;
      this.app.setProgress(85);

      const prompt = this.promptBuilder.build(firstTree, options);
      this.app.state.generatedPrompt = prompt;
      this.app.setProgress(100);

      this.app.enableNav('view-editor');
      this.app.enableNav('view-prompt');

      this.app._loadEditorView(code, firstTree);
      this.app._loadPromptView(prompt);

      // Populate screen selector with the selected frames
      this.app._populateScreenSelector(firstTree);

      // Show at zoom-to-fit initially when conversion/slicing is done
      const zoomPercent = this.app.visualEditor.fitToScreen();
      const zoomLabel = document.getElementById('zoom-level');
      if (zoomLabel && zoomPercent) zoomLabel.textContent = `${zoomPercent}%`;

      const imgCount = convertData.images ? Object.keys(convertData.images).length : 0;
      this.app.toast(`✨ 轉換完成！${nodeIds.length} 個節點 — ${imgCount} 張圖片`, 'success', 5000);

      // Jump to editor
      setTimeout(() => this.app.showView('view-editor'), 400);

      // Set device preset from bounds
      if (firstTree.bounds) {
        const customPreset = {
          name: 'Figma 設計稿',
          width: Math.round(firstTree.bounds.width),
          height: Math.round(firstTree.bounds.height),
        };
        this.app.DEVICE_PRESETS.figma = customPreset;
        setTimeout(() => {
          this.app.visualEditor.setDevicePreset(customPreset);
          document.querySelectorAll('.device-btn').forEach(b => b.classList.remove('active'));
          requestAnimationFrame(() => {
            this.app.visualEditor.fitToScreen();
          });
        }, 800);
      } else {
        // Fallback: fit to screen
        this.app.visualEditor.fitToScreen();
      }
    } catch (err) {
      this.app.toast(`轉換失敗: ${err.message}`, 'error');
      this.app.setProgress(0, false);
    } finally {
      spinner.classList.add('hidden');
      if (convertBtnText) convertBtnText.textContent = '開始轉換';
    }
  }

  // ─── Convert (Local mode) ───

  async handleLocalConvert(nodeIds, spinner) {
    this.app.setProgress(30);

    // Walk fileData to find selected ASPX/HTML files.
    // A selected node may itself be a page file (has _localPath) OR a container
    // such as the CANVAS parent that has no _localPath — in the latter case we
    // descend and collect every page file beneath it. This makes "全部選取"
    // (which keeps only the CANVAS after parent-filtering) work the same as
    // selecting the leaf page node directly.
    const htmlNodes = [];
    const collectLocalPaths = (node) => {
      if (!node) return;
      if (node._localPath) htmlNodes.push(node);
      if (node.children) {
        for (const child of node.children) collectLocalPaths(child);
      }
    };
    const walkDoc = (docNode) => {
      if (!docNode) return;
      if (nodeIds.includes(docNode.id)) {
        // Gather this node and any page files in its subtree, then stop
        // descending — its whole subtree is already accounted for.
        collectLocalPaths(docNode);
        return;
      }
      if (docNode.children) {
        for (const child of docNode.children) walkDoc(child);
      }
    };
    walkDoc(this.app.state.fileData.document);

    // Filter to only ASPX/HTML files
    const pageFiles = htmlNodes.filter(n => {
      const ext = (n._localPath || '').split('.').pop().toLowerCase();
      return ['aspx', 'html', 'htm'].includes(ext);
    });

    // Determine which file to parse (dedupe — a subtree may surface the same path)
    const filesToParse = pageFiles.length > 0
      ? [...new Set(pageFiles.map(n => n._localPath))]
      : ['index.aspx'];

    this.app.state.localFiles = {};

    for (const filePath of filesToParse) {
      try {
        const parseRes = await fetch(`/api/local/parse?path=${encodeURIComponent(filePath)}`);
        if (parseRes.ok) {
          const data = await parseRes.json();
          this.app.state.localFiles[filePath] = {
            html: data.html,
            css: data.css
          };
        }
      } catch (err) {
        console.error(`Error parsing file ${filePath}:`, err);
      }
    }

    this.app.setProgress(60);

    // Choose preferred file to show first (e.g. index.aspx if present, or the first file)
    let activePath = filesToParse.find(p => p.toLowerCase().endsWith('index.aspx'));
    if (!activePath || !this.app.state.localFiles[activePath]) {
      activePath = Object.keys(this.app.state.localFiles)[0];
    }

    if (!activePath) {
      this.app.toast('無法解析選取的任何檔案', 'error');
      spinner.classList.add('hidden');
      this.app.setProgress(0, false);
      return;
    }

    this.app.state.activeFilePath = activePath;
    const activeFileData = this.app.state.localFiles[activePath];
    this.app.state.generatedCode = { html: activeFileData.html, css: activeFileData.css };

    this.app.setProgress(80);

    // Build a simple tree for the editor
    const simpleTree = {
      id: 'root',
      name: 'ingame',
      type: 'FRAME',
      className: 'ingame',
      htmlTag: 'div',
      styles: {},
      children: [],
      visible: true,
      _colorSystem: [],
      _fontSystem: [],
    };

    this.app.state.parsedTree = simpleTree;

    const options = this.app._getPromptOptions();
    const prompt = this.promptBuilder.build(simpleTree, options);
    this.app.state.generatedPrompt = prompt;
    this.app.setProgress(100);

    this.app.enableNav('view-editor');
    this.app.enableNav('view-prompt');

    this.app._loadEditorView(this.app.state.generatedCode, simpleTree);
    this.app._loadPromptView(prompt);

    // Populate screen selector with local mode screens (main + betting pages + popups)
    const select = document.getElementById('select-editor-screen');
    if (select) {
      select.innerHTML = '';
      const localScreens = [
        { value: 'main', label: '主畫面' },
        { value: 'betpage-3', label: '投注畫面 (分組賽)' },
        { value: 'betpage-2', label: '投注畫面 (淘汰賽)' },
      ];
      const virtualScreens = [
        { value: 'question', label: '📋 活動說明' },
        { value: 'record', label: '📊 查看結果' },
      ];
      for (const s of localScreens) {
        const opt = document.createElement('option');
        opt.value = s.value;
        opt.textContent = s.label;
        select.appendChild(opt);
      }
      const sep = document.createElement('option');
      sep.disabled = true;
      sep.textContent = '── 彈窗畫面 ──';
      select.appendChild(sep);
      for (const vs of virtualScreens) {
        const opt = document.createElement('option');
        opt.value = vs.value;
        opt.textContent = vs.label;
        select.appendChild(opt);
      }
    }

    // Show at zoom-to-fit initially when conversion/slicing is done
    const zoomPercent = this.app.visualEditor.fitToScreen();
    const zoomLabel = document.getElementById('zoom-level');
    if (zoomLabel && zoomPercent) zoomLabel.textContent = `${zoomPercent}%`;

    this.app.toast('本地檔案轉換完成！', 'success');
    setTimeout(() => this.app.showView('view-editor'), 400);

    spinner.classList.add('hidden');
  }
}
