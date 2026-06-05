import { VisualEditor } from '../visual-editor.js';
import { copyToClipboard, downloadAsZip, escapeHtml } from '../utils.js';
import { interactiveRuntimeMarkup, stripRwdScript, stripEditorChrome } from '../interactive-runtime.js';

/**
 * EditorView — owns the VisualEditor instance and coordinates all editor-view
 * UI: panel resizers, code tabs, toolbar, save/backup/restore, undo/redo,
 * design tree, screen selector, all-device preview, image errors, keyboard
 * shortcuts, and Figma overlay comparison.
 */
export class EditorView {
  constructor({ figmaApi, nodeParser, codeGenerator, promptBuilder, app }) {
    this.figmaApi = figmaApi;
    this.nodeParser = nodeParser;
    this.codeGenerator = codeGenerator;
    this.promptBuilder = promptBuilder;
    this.app = app;

    /** @type {VisualEditor|null} */
    this.visualEditor = null;
  }

  // ─────────────────────────── Public API ───────────────────────────

  /** Bootstrap the entire editor view (call once). */
  init() {
    this._initEditorView();
    this._initShortcuts();
    this._initKeyboardShortcuts();
    this._initImageErrorPanel();
  }

  /** Load generated code + tree into the editor panels. */
  loadEditorView(code, parsedTree) {
    this._loadEditorView(code, parsedTree);
  }

  /** Populate screen dropdown from a Figma parsed tree. */
  populateScreenSelector(tree) {
    this._populateScreenSelector(tree);
  }

  // ─────────────────────── _initEditorView ──────────────────────────

  _initEditorView() {
    this.visualEditor = new VisualEditor(document.getElementById('view-editor'));

    // Hook setScreen to synchronize screen selector dropdown and update Figma visual comparison overlay
    const origSetScreen = this.visualEditor.setScreen.bind(this.visualEditor);
    this.visualEditor.setScreen = (screenType) => {
      origSetScreen(screenType);
      
      const select = document.getElementById('select-editor-screen');
      if (select && select.value !== screenType) {
        const opt = Array.from(select.options).find(o => o.value === screenType);
        if (opt) {
          select.value = screenType;
        } else {
          let mapped = screenType;
          if (screenType === this.visualEditor.resolvedScreenNames.bet1) mapped = 'betpage-3';
          if (screenType === this.visualEditor.resolvedScreenNames.bet2) mapped = 'betpage-2';
          if (screenType === this.visualEditor.resolvedScreenNames.main) mapped = 'main';
          
          const opt2 = Array.from(select.options).find(o => o.value === mapped);
          if (opt2) select.value = mapped;
        }
      }
      
      const selectVal = select ? select.value : screenType;
      this._updateFigmaOverlay(selectVal);
    };

    // Back button handler
    const backBtn = document.getElementById('btn-back-to-select');
    if (backBtn) {
      backBtn.addEventListener('click', () => {
        // Auto-save before leaving
        if (this.app._hasUnsavedChanges) {
          this._saveToServer();
        }
        this.app.showView('view-select');
        this.app.toast('已返回選擇畫面', 'info');
      });
    }

    this.visualEditor.onSelectElement = (info) => {
      this.app._renderProperties(info);
      if (info && info.eid) {
        // Highlight active Design Tree node
        const treeContainer = document.getElementById('design-tree');
        treeContainer.querySelectorAll('.tree-row.selected').forEach(r => r.classList.remove('selected'));
        const row = treeContainer.querySelector(`.tree-row[data-eid="${info.eid}"]`);
        if (row) {
          row.classList.add('selected');
          row.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      }
    };

    this.visualEditor.onLoad = () => {
      const domTree = this.visualEditor.getDomTree();
      this._buildDesignTree(domTree, document.getElementById('design-tree'));
      // Check for image loading errors after iframe loads
      this._checkImageErrors();
      // Set initial device preset (fitToScreen is called later when view becomes
      // visible). For a Figma design with known bounds, use the design-sized
      // preset — otherwise the iframe stays at the default desktop 1280×720 and
      // CLIPS the (often much taller) page. This handler fires on iframe load,
      // which for a heavy page can resolve AFTER the convert flow's own preset
      // call, so it must pick the right preset itself rather than always WIN.
      const tree = this.app.state.parsedTree;
      const figmaPreset = this.app.DEVICE_PRESETS.figma;
      const useFigmaPreset = !this.app.state.isLocalMode && figmaPreset && tree && tree.bounds;
      this.visualEditor.setDevicePreset(useFigmaPreset ? figmaPreset : this.app.DEVICE_PRESETS.win);
      // Fit the (now correctly-sized) preset into the viewport. This must run
      // AFTER setDevicePreset — the iframe's own onload runs setScreen('__all__')
      // BEFORE this handler, so any fit it did used the stale default preset.
      // fitToScreen self-retries until the wrapper is laid out, so it's safe to
      // call even if the editor view isn't visible yet.
      this.visualEditor.fitToScreen();
    };

    // Hook content change for auto-save
    this.visualEditor.onContentChange = () => {
      this._markUnsaved();
      this._updateUndoRedoButtons();
    };

    // Hook image loading errors
    this.visualEditor.onImageErrors = (errors) => {
      this._checkImageErrors();
    };

    const fileSelect = document.getElementById('editor-file-select');
    fileSelect.addEventListener('change', () => {
      const selectedPath = fileSelect.value;
      if (!selectedPath || selectedPath === this.app.state.activeFilePath) return;

      const currentCode = this.visualEditor.getModifiedCode();
      if (this.app.state.activeFilePath && this.app.state.localFiles[this.app.state.activeFilePath]) {
        this.app.state.localFiles[this.app.state.activeFilePath].html = currentCode.html;
        this.app.state.localFiles[this.app.state.activeFilePath].css = currentCode.css;
      }
      // Auto-save current file before switching
      if (this.app._hasUnsavedChanges) {
        this._saveToServer();
      }

      this.app.state.activeFilePath = selectedPath;
      const fileData = this.app.state.localFiles[selectedPath];
      if (!fileData) {
        this.app.toast('無法讀取檔案資料', 'error');
        return;
      }
      
      this.app.state.generatedCode = { html: fileData.html, css: fileData.css };

      this.visualEditor.loadCode(this.app.state.generatedCode.html, this.app.state.generatedCode.css);
      this.app._renderProperties(null);

      document.getElementById('code-html').textContent = this.app.state.generatedCode.html;
      document.getElementById('code-css').textContent = this.app.state.generatedCode.css;
      if (typeof Prism !== 'undefined') {
        Prism.highlightElement(document.getElementById('code-html'));
        Prism.highlightElement(document.getElementById('code-css'));
      }
      
      this.app.toast(`已載入檔案: ${selectedPath.split('/').pop().split('\\').pop()}`, 'info');
    });

    // Handle window resize to automatically recalculate and fit preview scale
    window.addEventListener('resize', () => {
      if (this.app.state.currentView === 'view-editor' && this.visualEditor) {
        this.visualEditor.fitToScreen();
      }
    });

    this._initPanelResizers();
    this._initCodeTabs();
    this._initEditorToolbar();
  }

  // ─────────────────────── Panel Resizers ────────────────────────────

  _initPanelResizers() {
    const setupDivider = (dividerId, panelId, direction, min, max) => {
      const divider = document.getElementById(dividerId);
      const panel = document.getElementById(panelId);
      if (!divider || !panel) return;

      let startPos, startSize;

      const onMouseMove = (e) => {
        const delta = direction === 'horizontal'
          ? e.clientX - startPos
          : startPos - e.clientY;
        const isRight = dividerId === 'divider-right';
        const newSize = isRight ? startSize - delta : startSize + delta;
        const clamped = Math.max(min, Math.min(max, newSize));
        panel.style[direction === 'horizontal' ? 'width' : 'height'] = `${clamped}px`;
      };

      const onMouseUp = () => {
        document.removeEventListener('mousemove', onMouseMove);
        document.removeEventListener('mouseup', onMouseUp);
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
      };

      divider.addEventListener('mousedown', (e) => {
        e.preventDefault();
        startPos = direction === 'horizontal' ? e.clientX : e.clientY;
        startSize = direction === 'horizontal' ? panel.offsetWidth : panel.offsetHeight;
        document.body.style.cursor = direction === 'horizontal' ? 'col-resize' : 'row-resize';
        document.body.style.userSelect = 'none';
        document.addEventListener('mousemove', onMouseMove);
        document.addEventListener('mouseup', onMouseUp);
      });
    };

    setupDivider('divider-left', 'panel-left', 'horizontal', 180, 400);
    setupDivider('divider-right', 'panel-right', 'horizontal', 200, 450);
    setupDivider('divider-bottom', 'panel-code', 'vertical', 100, 500);
  }

  // ─────────────────────── Code Tabs ────────────────────────────────

  _initCodeTabs() {
    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.code-panel').forEach(p => p.classList.remove('active'));
        btn.classList.add('active');
        document.getElementById(btn.dataset.tab)?.classList.add('active');

        // Update code tab content with current edits
        const code = this.visualEditor.getModifiedCode();
        document.getElementById('code-html').textContent = code.html;
        document.getElementById('code-css').textContent = code.css;
        if (typeof Prism !== 'undefined') {
          Prism.highlightElement(document.getElementById('code-html'));
          Prism.highlightElement(document.getElementById('code-css'));
        }
      });
    });

    document.getElementById('btn-copy-code').addEventListener('click', async () => {
      const activeTab = document.querySelector('.tab-btn.active')?.dataset.tab;
      const code = this.visualEditor.getModifiedCode();
      let text = '';
      if (activeTab === 'tab-html') text = code.html;
      else if (activeTab === 'tab-css') text = code.css;
      else if (activeTab === 'tab-prompt') text = this.app.state.generatedPrompt || '';

      if (text) {
        await copyToClipboard(text);
        this.app.toast('已複製到剪貼簿', 'success');
      }
    });

    document.getElementById('btn-download-zip').addEventListener('click', async () => {
      const currentActiveCode = this.visualEditor.getModifiedCode();
      if (this.app.state.activeFilePath && this.app.state.localFiles && this.app.state.localFiles[this.app.state.activeFilePath]) {
        this.app.state.localFiles[this.app.state.activeFilePath].html = currentActiveCode.html;
        this.app.state.localFiles[this.app.state.activeFilePath].css = currentActiveCode.css;
      }

      try {
        const zipFiles = [];

        // Build a mapping from figma proxy URL to its Layer name (data-figma-name)
        const urlToFigmaNameMap = new Map();
        const usedFilenames = new Set();
        const iframeDoc = this.visualEditor?.iframe?.contentDocument;
        if (iframeDoc) {
          iframeDoc.querySelectorAll('[data-figma-name]').forEach(el => {
            const figmaName = el.getAttribute('data-figma-name');
            if (!figmaName) return;

            // Handle <img> src
            if (el.tagName.toLowerCase() === 'img') {
              const srcAttr = el.getAttribute('src');
              if (srcAttr && (srcAttr.startsWith('/api/figma/image-proxy') || srcAttr.includes('figma'))) {
                urlToFigmaNameMap.set(srcAttr, figmaName);
                try {
                  const urlObj = new URL(srcAttr, window.location.origin);
                  const relativePath = urlObj.pathname + urlObj.search;
                  urlToFigmaNameMap.set(relativePath, figmaName);
                } catch(e){}
              }
            }

            // Handle background-image
            const bgImg = el.style.backgroundImage || window.getComputedStyle(el).backgroundImage;
            if (bgImg && bgImg !== 'none') {
              const match = bgImg.match(/url\(['"]?([^'"]+)['"]?\)/i);
              if (match) {
                const bgUrl = match[1];
                if (bgUrl.startsWith('/api/figma/image-proxy') || bgUrl.includes('figma')) {
                  urlToFigmaNameMap.set(bgUrl, figmaName);
                  try {
                    const urlObj = new URL(bgUrl, window.location.origin);
                    const relativePath = urlObj.pathname + urlObj.search;
                    urlToFigmaNameMap.set(relativePath, figmaName);
                  } catch(e){}
                }
              }
            }
          });
        }

        // Helper: scan HTML for image references and fetch them as blobs
        const collectImages = async (htmlContent) => {
          const imageFiles = [];
          const processedUrls = new Set();

          // Match <img src="..."> references
          const imgSrcRegex = /<img[^>]+src=["']([^"']+)["']/gi;
          let match;
          while ((match = imgSrcRegex.exec(htmlContent)) !== null) {
            const src = match[1];
            if (processedUrls.has(src)) continue;
            processedUrls.add(src);

            try {
              if (src.startsWith('/ingame-assets/')) {
                // Local mode: fetch from server
                const resp = await fetch(src);
                if (resp.ok) {
                  const blob = await resp.blob();
                  // e.g. /ingame-assets/images/foo.png → images/foo.png
                  const relativePath = src.replace(/^\/ingame-assets\//, '');
                  imageFiles.push({ src, relativePath, blob });
                }
              } else if (src.startsWith('/api/figma/image-proxy') || src.includes('figma')) {
                // Figma proxy images
                const resp = await fetch(src);
                if (resp.ok) {
                  const blob = await resp.blob();
                  
                  // Look up figma layer name mapping
                  let figmaName = null;
                  for (const [key, name] of urlToFigmaNameMap.entries()) {
                    if (src === key || src.includes(key) || key.includes(src)) {
                      figmaName = name;
                      break;
                    }
                  }

                  let filename = '';
                  if (figmaName) {
                    // Sanitize filename to avoid invalid characters, spaces replaced by underscores
                    filename = figmaName.trim().replace(/[/\\?%*:|"<>\s]/g, '_');
                    if (!filename.match(/\.(png|jpg|jpeg|gif|svg|webp)$/i)) {
                      filename += '.png';
                    }
                  } else {
                    const urlObj = new URL(src, window.location.origin);
                    const originalUrl = urlObj.searchParams.get('url') || src;
                    filename = originalUrl.split('/').pop().split('?')[0] || 'image.png';
                    if (!filename.match(/\.(png|jpg|jpeg|gif|svg|webp)$/i)) filename += '.png';
                  }

                  // Deduplicate filename inside zip to prevent conflicts
                  let finalFilename = filename;
                  let baseName = finalFilename.substring(0, finalFilename.lastIndexOf('.'));
                  let ext = finalFilename.substring(finalFilename.lastIndexOf('.'));
                  let count = 1;
                  while (usedFilenames.has(finalFilename)) {
                    finalFilename = `${baseName}_${count}${ext}`;
                    count++;
                  }
                  usedFilenames.add(finalFilename);

                  const relativePath = `images/${finalFilename}`;
                  imageFiles.push({ src, relativePath, blob });
                }
              }
            } catch (imgErr) {
              console.warn(`[Download] Failed to fetch image: ${src}`, imgErr);
            }
          }

          // Scan CSS for background-image url() references
          const bgUrlRegex = /url\(['"]?(\/ingame-assets\/[^'"\)\s]+|\/api\/figma\/[^'"\)\s]+)['"]?\)/gi;
          const cssContent = currentActiveCode.css || '';
          const allContent = htmlContent + '\n' + cssContent;
          while ((match = bgUrlRegex.exec(allContent)) !== null) {
            const src = match[1];
            if (processedUrls.has(src)) continue;
            processedUrls.add(src);

            try {
              const resp = await fetch(src);
              if (resp.ok) {
                const blob = await resp.blob();
                let relativePath = '';
                if (src.startsWith('/ingame-assets/')) {
                  relativePath = src.replace(/^\/ingame-assets\//, '');
                } else {
                  // Figma proxy background image
                  let figmaName = null;
                  for (const [key, name] of urlToFigmaNameMap.entries()) {
                    if (src === key || src.includes(key) || key.includes(src)) {
                      figmaName = name;
                      break;
                    }
                  }

                  let filename = '';
                  if (figmaName) {
                    filename = figmaName.trim().replace(/[/\\?%*:|"<>\s]/g, '_');
                    if (!filename.match(/\.(png|jpg|jpeg|gif|svg|webp)$/i)) {
                      filename += '.png';
                    }
                  } else {
                    filename = src.split('/').pop().split('?')[0] || 'bg.png';
                    if (!filename.match(/\.(png|jpg|jpeg|gif|svg|webp)$/i)) filename += '.png';
                  }

                  // Deduplicate filename inside zip to prevent conflicts
                  let finalFilename = filename;
                  let baseName = finalFilename.substring(0, finalFilename.lastIndexOf('.'));
                  let ext = finalFilename.substring(finalFilename.lastIndexOf('.'));
                  let count = 1;
                  while (usedFilenames.has(finalFilename)) {
                    finalFilename = `${baseName}_${count}${ext}`;
                    count++;
                  }
                  usedFilenames.add(finalFilename);

                  relativePath = `images/${finalFilename}`;
                }
                imageFiles.push({ src, relativePath, blob });
              }
            } catch (imgErr) {
              console.warn(`[Download] Failed to fetch bg image: ${src}`, imgErr);
            }
          }

          // Also scan for relative url() paths in CSS (e.g., url(images/betpage/foo.png))
          const relBgUrlRegex = /url\(['"]?((?:images|style|css)\/[^'")\s]+)['"]?\)/gi;
          while ((match = relBgUrlRegex.exec(allContent)) !== null) {
            const relSrc = match[1];
            const absSrc = `/ingame-assets/${relSrc}`;
            if (processedUrls.has(absSrc) || processedUrls.has(relSrc)) continue;
            processedUrls.add(absSrc);

            try {
              const resp = await fetch(absSrc);
              if (resp.ok) {
                const blob = await resp.blob();
                imageFiles.push({ src: relSrc, relativePath: relSrc, blob });
              }
            } catch (imgErr) {
              console.warn(`[Download] Failed to fetch relative bg image: ${relSrc}`, imgErr);
            }
          }

          return imageFiles;
        };

        // Helper: rewrite image paths in content from absolute to relative
        const rewriteImagePaths = (content, imageFiles) => {
          let result = content;
          for (const img of imageFiles) {
            // Replace all occurrences of the original src with the relative path
            result = result.split(img.src).join(img.relativePath);
          }
          return result;
        };

        // Collect all HTML content for image scanning
        let allHtmlContent = '';

        if (this.app.state.isLocalMode && this.app.state.localFiles && Object.keys(this.app.state.localFiles).length > 0) {
          for (const [filePath, fileData] of Object.entries(this.app.state.localFiles)) {
            allHtmlContent += fileData.html + '\n';
          }
        } else {
          allHtmlContent = currentActiveCode.html;
        }

        // Fetch all referenced images
        this.app.toast('正在收集圖片資源...', 'info', 2000);
        const imageFiles = await collectImages(allHtmlContent);

        if (this.app.state.isLocalMode && this.app.state.localFiles && Object.keys(this.app.state.localFiles).length > 0) {
          for (const [filePath, fileData] of Object.entries(this.app.state.localFiles)) {
            const baseName = filePath.split('/').pop().split('\\').pop();
            const htmlName = baseName.replace(/\.aspx$/i, '.html');
            let htmlBody = fileData.html;
            htmlBody = rewriteImagePaths(htmlBody, imageFiles);
            zipFiles.push({
              name: htmlName,
              content: `<!DOCTYPE html>\n<html>\n<head>\n<meta charset="UTF-8">\n<link rel="stylesheet" href="style.css">\n</head>\n<body>\n${stripEditorChrome(htmlBody)}\n${interactiveRuntimeMarkup()}\n</body>\n</html>`
            });
          }
          let cssContent = currentActiveCode.css;
          cssContent = rewriteImagePaths(cssContent, imageFiles);
          zipFiles.push({ name: 'style.css', content: cssContent });
          zipFiles.push({ name: 'prompt.md', content: this.app.state.generatedPrompt });
        } else {
          let htmlBody = rewriteImagePaths(currentActiveCode.html, imageFiles);
          let cssContent = rewriteImagePaths(currentActiveCode.css, imageFiles);
          // Inline the CSS (not just <link>) so the interactive HTML is fully
          // operable on its own — if style.css is ever opened without its sibling
          // file, the buttons would otherwise have no size and nothing would click.
          zipFiles.push({ name: 'index.html', content: `<!DOCTYPE html>\n<html>\n<head>\n<meta charset="UTF-8">\n<link rel="stylesheet" href="style.css">\n<style>\n${cssContent}\n</style>\n</head>\n<body>\n${stripEditorChrome(htmlBody)}\n${interactiveRuntimeMarkup()}\n</body>\n</html>` });
          zipFiles.push({ name: 'style.css', content: cssContent });
          zipFiles.push({ name: 'prompt.md', content: this.app.state.generatedPrompt });
        }

        // Add image blobs to the zip
        for (const img of imageFiles) {
          zipFiles.push({ name: img.relativePath, blob: img.blob });
        }

        console.log('[ZIP DOWNLOAD FILES]:' + JSON.stringify(zipFiles.map(f => f.name)));
        await downloadAsZip(zipFiles);
        const imgCount = imageFiles.length;
        this.app.toast(`ZIP 已下載${imgCount > 0 ? ` (含 ${imgCount} 張圖片)` : ''}`, 'success');
      } catch (err) {
        this.app.toast(`下載失敗: ${err.message}`, 'error');
      }
    });

    document.getElementById('btn-toggle-code').addEventListener('click', () => {
      const panel = document.getElementById('panel-code');
      panel.classList.toggle('collapsed');
    });
  }

  // ─────────────────────── Editor Toolbar ────────────────────────────

  _initEditorToolbar() {
    document.getElementById('btn-zoom-in').addEventListener('click', () => {
      this.visualEditor.zoom = Math.min(200, this.visualEditor.zoom + 10);
      this.visualEditor.setZoom(this.visualEditor.zoom);
      document.getElementById('zoom-level').textContent = `${this.visualEditor.zoom}%`;
    });

    document.getElementById('btn-zoom-out').addEventListener('click', () => {
      this.visualEditor.zoom = Math.max(25, this.visualEditor.zoom - 10);
      this.visualEditor.setZoom(this.visualEditor.zoom);
      document.getElementById('zoom-level').textContent = `${this.visualEditor.zoom}%`;
    });

    document.getElementById('btn-zoom-reset').addEventListener('click', () => {
      this.visualEditor.fitToScreen();
    });

    // Device preset buttons
    document.querySelectorAll('.device-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.device-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const device = btn.dataset.device;
        if (device && this.app.DEVICE_PRESETS[device]) {
          this.visualEditor.setDevicePreset(this.app.DEVICE_PRESETS[device]);
        }
      });
    });

    // All-device preview
    const allDeviceBtn = document.getElementById('btn-device-all');
    if (allDeviceBtn) {
      allDeviceBtn.addEventListener('click', () => this._showAllDevicePreview());
    }
    const closeAllDevice = document.getElementById('btn-close-all-device');
    if (closeAllDevice) {
      closeAllDevice.addEventListener('click', () => {
        document.getElementById('all-device-overlay')?.classList.add('hidden');
      });
    }

    document.getElementById('btn-refresh-preview').addEventListener('click', () => {
      if (this.app.state.generatedCode) {
        this.visualEditor.loadCode(this.app.state.generatedCode.html, this.app.state.generatedCode.css);
      }
    });

    // Save now button.
    // Local mode writes back to the source file; Figma mode has no source file on
    // disk, so "save" means exporting the edited result — route it to Download ZIP
    // (otherwise the button would silently do nothing for Figma conversions).
    const saveBtn = document.getElementById('btn-save-now');
    if (saveBtn) {
      saveBtn.addEventListener('click', () => {
        if (this.app.state.isLocalMode) {
          this._saveToServer();
        } else {
          this.app.toast('Figma 模式：將編輯結果匯出為新檔案 (ZIP)…', 'info');
          document.getElementById('btn-download-zip')?.click();
        }
      });
    }

    // Restore button
    const restoreBtn = document.getElementById('btn-restore');
    if (restoreBtn) {
      restoreBtn.addEventListener('click', () => this._restoreFromBackup());
    }

    // Undo/Redo buttons
    const undoBtn = document.getElementById('btn-undo');
    const redoBtn = document.getElementById('btn-redo');
    if (undoBtn) {
      undoBtn.addEventListener('click', () => {
        this.visualEditor.undo();
        this._updateUndoRedoButtons();
      });
    }
    if (redoBtn) {
      redoBtn.addEventListener('click', () => {
        this.visualEditor.redo();
        this._updateUndoRedoButtons();
      });
    }

    const screenSelect = document.getElementById('select-editor-screen');
    if (screenSelect) {
      screenSelect.addEventListener('change', () => {
        this.visualEditor.setScreen(screenSelect.value);
        this._updateFigmaOverlay(screenSelect.value);
      });
    }

    // Figma comparison overlay toggle and opacity controls
    const toggleOverlayBtn = document.getElementById('btn-toggle-figma-overlay');
    const opacitySlider = document.getElementById('figma-overlay-opacity');
    const opacityLabel = document.getElementById('figma-overlay-opacity-label');
    const overlayDiv = document.getElementById('figma-overlay');

    if (toggleOverlayBtn && opacitySlider && overlayDiv) {
      toggleOverlayBtn.addEventListener('click', () => {
        const isActive = toggleOverlayBtn.classList.toggle('active');
        overlayDiv.style.display = isActive ? 'block' : 'none';
        
        if (isActive) {
          const select = document.getElementById('select-editor-screen');
          this._updateFigmaOverlay(select ? select.value : 'main');
        }
      });

      opacitySlider.addEventListener('input', () => {
        const val = opacitySlider.value;
        overlayDiv.style.opacity = val;
        if (opacityLabel) opacityLabel.textContent = `${Math.round(val * 100)}%`;
      });
    }

    // Edit mode toggle
    const editBtn = document.getElementById('btn-toggle-edit');
    const editLabel = document.getElementById('edit-mode-label');
    if (editBtn) {
      editBtn.addEventListener('click', () => {
        const newMode = !this.visualEditor.editMode;
        this.visualEditor.setEditMode(newMode);
        editBtn.classList.toggle('active', newMode);
        if (editLabel) {
          editLabel.textContent = newMode ? '編輯模式' : '瀏覽模式';
          editLabel.style.color = newMode ? '#58a6ff' : '';
        }
        const iconEl = document.getElementById('icon-edit-mode');
        if (iconEl) {
          iconEl.setAttribute('data-lucide', newMode ? 'pencil' : 'mouse-pointer');
          lucide.createIcons({ nodes: [iconEl.parentElement] });
        }
        if (!newMode) {
          document.getElementById('img-error-panel')?.classList.add('hidden');
        }
        this.app.toast(newMode ? '已進入編輯模式 - 點擊元素可選取編輯，雙擊可編輯文字' : '已切換為瀏覽模式 - 可正常操作介面', 'info');
      });
    }

    // Interactive preview: open the operable interface in a new tab (same runtime as
    // the export, so what you test here is exactly what ships in the ZIP).
    const interactiveBtn = document.getElementById('btn-interactive-preview');
    if (interactiveBtn) {
      interactiveBtn.addEventListener('click', () => this._openInteractivePreview());
    }
  }

  /**
   * Build the operable interactive HTML (button→popup wiring) and open it in a new
   * browser tab. Reuses the export runtime; absolutises proxy/asset URLs so images
   * load over the dev server from the blob: page.
   */
  _openInteractivePreview() {
    try {
      const code = this.visualEditor.getModifiedCode();
      const origin = window.location.origin;
      const absolutise = (s) => (s || '')
        .split('"/api/figma/').join('"' + origin + '/api/figma/')
        .split("'/api/figma/").join("'" + origin + '/api/figma/')
        .split('(/api/figma/').join('(' + origin + '/api/figma/')
        .split('"/ingame-assets/').join('"' + origin + '/ingame-assets/')
        .split("'/ingame-assets/").join("'" + origin + '/ingame-assets/')
        .split('(/ingame-assets/').join('(' + origin + '/ingame-assets/');
      const html = absolutise(stripEditorChrome(code.html));
      const css = absolutise(code.css);
      const doc = `<!DOCTYPE html>\n<html>\n<head>\n<meta charset="UTF-8">\n<title>互動預覽</title>\n<style>\n${css}\n</style>\n</head>\n<body>\n${html}\n${interactiveRuntimeMarkup()}\n</body>\n</html>`;
      const blob = new Blob([doc], { type: 'text/html' });
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank');
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      this.app.toast('已開啟互動預覽：點按鈕即可開啟對應彈窗', 'success');
    } catch (err) {
      this.app.toast('互動預覽失敗：' + err.message, 'error');
      console.error('[InteractivePreview]', err);
    }
  }

  // ─────────────────────── Load Editor View ─────────────────────────

  _loadEditorView(code, tree) {
    this.visualEditor.loadCode(code.html, code.css);
    
    // Re-populate the screen selector dropdown with the current parsed tree screens
    this.populateScreenSelector(tree);

    document.getElementById('code-html').textContent = code.html;
    document.getElementById('code-css').textContent = code.css;
    document.getElementById('code-prompt').textContent = this.app.state.generatedPrompt;

    if (typeof Prism !== 'undefined') Prism.highlightAll();

    // Handle Right Panel File Selector
    const fileSelectorContainer = document.getElementById('editor-file-selector-container');
    const fileSelect = document.getElementById('editor-file-select');

    if (this.app.state.isLocalMode && this.app.state.localFiles && Object.keys(this.app.state.localFiles).length > 1) {
      fileSelectorContainer.classList.remove('hidden');
      fileSelect.innerHTML = '';
      
      const seenNames = new Set();
      for (const filePath of Object.keys(this.app.state.localFiles)) {
        const fileName = filePath.split('/').pop().split('\\').pop();
        if (seenNames.has(fileName.toLowerCase())) {
          continue;
        }
        seenNames.add(fileName.toLowerCase());

        const option = document.createElement('option');
        option.value = filePath;
        option.textContent = fileName;
        if (filePath === this.app.state.activeFilePath) {
          option.selected = true;
        }
        fileSelect.appendChild(option);
      }
    } else {
      fileSelectorContainer.classList.add('hidden');
    }
  }

  // ─────────────────────── Design Tree ──────────────────────────────

  _buildDesignTree(node, container, depth = 0) {
    if (!node) return;
    container.innerHTML = '';
    this._appendDesignTreeNode(node, container, depth);
    lucide.createIcons({ nodes: [container] });
  }

  _appendDesignTreeNode(node, container, depth) {
    const item = document.createElement('div');
    item.className = 'tree-item';
    item.style.paddingLeft = `${depth * 16}px`;

    const hasChildren = node.children?.length > 0;
    const typeIconMap = {
      FRAME: 'square', GROUP: 'group', TEXT: 'type', COMPONENT: 'component',
      INSTANCE: 'copy', RECTANGLE: 'square', ELLIPSE: 'circle', VECTOR: 'pen-tool',
    };
    const iconName = typeIconMap[node.type] || 'box';

    item.innerHTML = `
      <div class="tree-row design-tree-row" data-eid="${node.eid || ''}">
        ${hasChildren ? '<span class="tree-chevron expanded"><i data-lucide="chevron-right"></i></span>' : '<span class="tree-chevron-spacer"></span>'}
        <i data-lucide="${iconName}" class="tree-type-icon"></i>
        <span class="tree-name">${escapeHtml(node.name || '—')}</span>
      </div>
    `;

    const row = item.querySelector('.tree-row');
    row.addEventListener('click', () => {
      container.querySelectorAll('.tree-row.selected').forEach(r => r.classList.remove('selected'));
      row.classList.add('selected');
      if (node.eid) {
        this.visualEditor.selectByEid(node.eid);
      } else if (node.className) {
        this.visualEditor.selectByClassName(node._resolvedClass || node.className);
      }

      // Navigate main preview: find the top-level Figma frame that contains this element
      // Use the iframe DOM to walk up and find the direct child of root
      const iframeDoc = this.visualEditor._getDoc();
      if (iframeDoc) {
        // Find the element in the iframe
        const figmaName = node.figmaName || node.name;
        let targetEl = null;
        if (node.eid) {
          targetEl = iframeDoc.querySelector(`[data-eid="${node.eid}"]`);
        }
        if (!targetEl && figmaName) {
          try {
            targetEl = iframeDoc.querySelector(`[data-figma-name="${CSS.escape(figmaName)}"]`);
          } catch(e) {}
        }

        if (targetEl) {
          // Walk up the iframe DOM to find the top-level frame
          // (direct child of the root [data-figma-name] element)
          const rootEl = iframeDoc.body.querySelector('[data-figma-name]');
          if (rootEl) {
            let topFrame = targetEl;
            let parent = targetEl.parentElement;
            while (parent && parent !== rootEl && parent !== iframeDoc.body) {
              topFrame = parent;
              parent = parent.parentElement;
            }

            // If we found a top-level child of root, switch to it
            if (parent === rootEl) {
              const topFrameName = topFrame.getAttribute('data-figma-name');
              if (topFrameName) {
                const select = document.getElementById('select-editor-screen');
                if (select) {
                  for (const opt of select.options) {
                    if (opt.value === topFrameName) {
                      select.value = opt.value;
                      this.visualEditor.setScreen(opt.value);
                      break;
                    }
                  }
                }
              }
            }
          }

          // Scroll the selected element into view
          setTimeout(() => {
            targetEl.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
          }, 100);
        }
      }
    });

    container.appendChild(item);

    if (hasChildren) {
      const childContainer = document.createElement('div');
      childContainer.className = 'tree-children';

      const chevron = item.querySelector('.tree-chevron');
      chevron?.addEventListener('click', (e) => {
        e.stopPropagation();
        chevron.classList.toggle('expanded');
        childContainer.classList.toggle('collapsed');
      });

      for (const child of node.children) {
        this._appendDesignTreeNode(child, childContainer, depth + 1);
      }

      container.appendChild(childContainer);
    }
  }

  // ─────────────────────── Screen Selector ───────────────────────────

  /**
   * Populate the screen selector dropdown based on Figma tree structure.
   * Uses the top-level children of the root node as available screens.
   * Each top-level child becomes a selectable screen option.
   */
  _populateScreenSelector(tree) {
    const select = document.getElementById('select-editor-screen');
    if (!select) return;

    // Reset screenNodes mapping for new tree
    this.app.state.screenNodes = {};
    const screens = [];

    // When the converted tree is a whole page (CANVAS/DOCUMENT), every direct child
    // frame IS a screen the user designed — including popups whose all-lowercase
    // underscore names (popup__main__change …) would otherwise be misread as
    // component assets and dropped from the dropdown. Skip the component-name filter
    // for those so all screens are listed.
    const treeIsPage = !!(tree && (tree.type === 'CANVAS' || tree.type === 'DOCUMENT'));

    // Build a geometry map keyed by screen name from the Figma bounds. This is the
    // SOURCE OF TRUTH for screen switching: the page frames often use width:100% /
    // auto in CSS, so measuring the DOM gives the parent's size, not the frame's —
    // which is what made the container fail to resize. Figma bounds are exact.
    const rootBounds = (tree && (tree.bounds || (tree.originalNode && tree.originalNode.absoluteBoundingBox))) || null;
    const screenGeometry = { rootBounds, byName: {} };

    if (tree && tree.children && tree.children.length > 0) {
      // Step 1: collect all FRAME-type children with their bounds
      const candidates = [];
      for (const child of tree.children) {
        if (!child.name || !child.visible) continue;
        // Only true FRAME nodes qualify as pages (not COMPONENT/INSTANCE/GROUP which are components)
        const SCREEN_TYPES = ['FRAME', 'GROUP', 'COMPONENT', 'COMPONENT_SET', 'SECTION', 'INSTANCE'];
        if (!SCREEN_TYPES.includes(child.type)) continue;
        const bounds = child.bounds || (child.originalNode && child.originalNode.absoluteBoundingBox);
        if (!bounds || bounds.width <= 0 || bounds.height <= 0) continue;
        candidates.push({ child, bounds });
      }

      // Step 2: filter to page-level frames only.
      // Component/asset frames typically use all-lowercase-underscore names (e.g. betbox_bg, btn_active).
      // Real page frames use Chinese characters, spaces, or Title Case (e.g. 主畫面 1, 投注畫面1 1).
      // Size guard: keep frames that are reasonably large in absolute terms. We use a
      // loose threshold (15% of the largest, floored at 200px) so that genuine page
      // frames of differing sizes (e.g. a full-bleed bg vs a narrower panel) all survive,
      // while tiny component frames are still dropped.
      const maxWidth = candidates.reduce((m, c) => Math.max(m, c.bounds.width), 0);
      const minPageWidth = maxWidth > 0 ? Math.min(300, Math.max(100, maxWidth * 0.10)) : 100;

      const looksLikeComponent = (name) => {
        const trimmed = name.trim();
        // Never filter names containing CJK characters — those are real page names
        if (/[\u4e00-\u9fff\u3400-\u4dbf]/.test(trimmed)) return false;
        // Only filter names that look like CSS class/component asset names:
        // must contain an underscore AND be all-lowercase AND be short (e.g. btn_active, betbox_bg)
        // Names like ingame1, ingamebg, popbg-bg2 should NOT be filtered out
        if (trimmed.length > 30) return false; // Long names are usually real page labels
        return /^[a-z][a-z0-9]*_[a-z0-9_]*$/.test(trimmed);
      };

      // For same-named duplicates (e.g. several 'ingamebg' frames), keep the LARGEST
      // one — that's the complete page that includes the background. The dropdown
      // still gets a single entry per name. setScreenFigma later focuses the element
      // whose CSS position matches these bounds, so the two stay consistent.
      const considerCandidate = ({ child, bounds }) => {
        const cand = { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height };
        const ex = screenGeometry.byName[child.name];
        if (!ex || (cand.width * cand.height) > (ex.width * ex.height)) {
          screenGeometry.byName[child.name] = cand;
          this.app.state.screenNodes[child.name] = child.id;
        }
      };

      const seenNames = new Set();
      for (const { child, bounds } of candidates) {
        if (!treeIsPage && looksLikeComponent(child.name)) continue;   // skip asset/component frames (only when not a full page)
        if (bounds.width < minPageWidth) continue;       // skip frames much smaller than main screens
        considerCandidate({ child, bounds });             // record largest bounds per name
        if (seenNames.has(child.name)) continue;          // de-duplicate the dropdown entry
        seenNames.add(child.name);
        screens.push({ value: child.name, label: child.name });
      }

      // Step 3: fallback — if strict filter removed everything, include all size-passing candidates
      if (screens.length === 0) {
        const seen2 = new Set();
        for (const { child, bounds } of candidates) {
          if (bounds.width >= minPageWidth) {
            considerCandidate({ child, bounds });
            if (seen2.has(child.name)) continue;
            seen2.add(child.name);
            screens.push({ value: child.name, label: child.name });
          }
        }
      }
    }

    // Expose the geometry map to the visual editor for screen switching.
    if (this.visualEditor) this.visualEditor.screenGeometry = screenGeometry;
    this.app.state.screenGeometry = screenGeometry;

    // Fallback if no screens found at all
    if (screens.length === 0) {
      screens.push({ value: 'main', label: '主畫面' });
    }

    // Sort screens to prioritize "主畫面" (main screen) at the top
    screens.sort((a, b) => {
      const aLower = a.value.toLowerCase();
      const bLower = b.value.toLowerCase();
      const aMain = a.value.includes('主畫面') || aLower.includes('main') || aLower.includes('ingame') || aLower.includes('in-game');
      const bMain = b.value.includes('主畫面') || bLower.includes('main') || bLower.includes('ingame') || bLower.includes('in-game');
      if (aMain && !bMain) return -1;
      if (!aMain && bMain) return 1;
      return 0;
    });

    select.innerHTML = '';

    // Always add "全部顯示" as first option so all frames are visible on load
    const allOption = document.createElement('option');
    allOption.value = '__all__';
    allOption.textContent = '全部顯示';
    select.appendChild(allOption);

    for (const screen of screens) {
      const option = document.createElement('option');
      option.value = screen.value;
      option.textContent = screen.label;
      select.appendChild(option);
    }

    // NOTE: the screen-change handler is registered once via addEventListener in
    // _initEditorToolbar(). We intentionally do NOT add an onchange handler here —
    // having both fired setScreen() twice per switch and raced two fitToScreen
    // passes, which caused intermittent layout glitches.

    // Default to showing all frames (not just the first detected screen)
    select.value = '__all__';
    this.visualEditor.setScreen('__all__');
  }

  // ─────────────────────── All-Device Preview ───────────────────────

  _showAllDevicePreview() {
    const overlay = document.getElementById('all-device-overlay');
    const grid = document.getElementById('all-device-grid');
    if (!overlay || !grid) return;

    grid.innerHTML = '';
    const srcdoc = this.visualEditor.getPreviewSrcdoc();

    // Define different screen states for each device
    // Generic states that work with any Figma design (公版 compatible)
    const screenStates = [
      { label: '完整預覽', stateJS: '' },
      { label: '互動狀態', stateJS: `
        document.querySelectorAll('[class*="popup"], [class*="modal"], [class*="overlay"]').forEach(el => {
          el.style.visibility = 'visible'; el.style.opacity = '1';
        });
      ` },
      { label: 'Hover 效果', stateJS: `
        document.querySelectorAll('button, [class*="btn"], a').forEach(el => {
          el.style.transform = 'scale(1.05)'; el.style.transition = 'transform 0.2s';
        });
      ` },
      { label: '原始狀態', stateJS: '' }
    ];

    const presetEntries = Object.entries(this.app.DEVICE_PRESETS);

    presetEntries.forEach(([key, preset], index) => {
      const card = document.createElement('div');
      card.className = 'all-device-card';

      const state = screenStates[index % screenStates.length];
      const aspectRatio = (preset.width / preset.height).toFixed(4);

      card.innerHTML = `
        <div class="all-device-card-header">
          <strong>${preset.name}</strong>
          <span style="color:var(--accent-secondary); margin:0 6px;">[ ${state.label} ]</span>
          <span>${preset.width}×${preset.height}</span>
        </div>
        <div class="all-device-card-body" style="width:100%; aspect-ratio:${aspectRatio};">
          <iframe sandbox="allow-same-origin allow-scripts"
            style="width:${preset.width}px; height:${preset.height}px; transform-origin:top left;"></iframe>
        </div>
      `;

      grid.appendChild(card);

      // Scale iframe to fit the card body after it's laid out
      requestAnimationFrame(() => {
        const body = card.querySelector('.all-device-card-body');
        const iframe = card.querySelector('iframe');
        if (body && iframe) {
          const bodyWidth = body.clientWidth;
          const scale = bodyWidth / preset.width;
          iframe.style.transform = `scale(${scale})`;

          // Inject the srcdoc with the state JS appended
          if (state.stateJS) {
            // Add state JS to the srcdoc after load
            const stateScript = `<script>window.addEventListener('load', function(){ ${state.stateJS} });<\/script>`;
            iframe.srcdoc = srcdoc.replace('</body>', stateScript + '</body>');
          } else {
            iframe.srcdoc = srcdoc;
          }
        }
      });
    });

    overlay.classList.remove('hidden');
    lucide.createIcons({ nodes: [overlay] });
  }

  // ─────────────────────── Image Error Checking ─────────────────────

  _checkImageErrors() {
    if (!this.visualEditor) return;
    setTimeout(() => {
      // Hide panel in browse mode (checked inside the timeout to avoid async race conditions)
      if (!this.visualEditor.editMode) {
        document.getElementById('img-error-panel')?.classList.add('hidden');
        return;
      }
      const errors = this.visualEditor.getImageErrors();
      const warnings = [];

      // Check for oversized images in the iframe (公版: no hardcoded filenames)
      try {
        const iframeDoc = this.visualEditor._getDoc();
        if (iframeDoc) {
          const allImgs = iframeDoc.querySelectorAll('img');
          allImgs.forEach(img => {
            if (img.src && !img.src.startsWith('data:') && img.naturalWidth > 0) {
              // Estimate image size by dimensions — flag potentially large images
              const pixels = img.naturalWidth * img.naturalHeight;
              if (pixels > 4000000) { // > ~2000x2000 (Figma exports at 2x scale, so raise threshold)
                const filename = img.src.split('/').pop().split('?')[0];
                warnings.push(`⚠️ ${filename} (${img.naturalWidth}×${img.naturalHeight}) — 可能過大，建議壓縮`);
              }
            }
          });
        }
      } catch (e) { /* cross-origin iframe */ }

      if (errors.length > 0 || warnings.length > 0) {
        const panel = document.getElementById('img-error-panel');
        const list = document.getElementById('img-error-list');
        if (panel && list) {
          const items = [];
          // De-duplicate errors by src
          const seenSrcs = new Set();
          errors.forEach(err => {
            const src = typeof err === 'string' ? err : err.src;
            if (seenSrcs.has(src)) return;
            seenSrcs.add(src);
            const shortSrc = src.split('/').slice(-2).join('/');
            const sizeInfo = (typeof err === 'object' && err.size) ? ` (${err.size})` : '';
            const typeLabel = (typeof err === 'object' && err.type === 'background') ? ' [背景圖]' : '';
            items.push(`<div class="img-error-item">❌ ${shortSrc}${sizeInfo}${typeLabel}</div>`);
          });
          // Only show size warnings alongside real load errors
          if (errors.length > 0 && warnings.length > 0) {
            const uniqueWarnings = [...new Set(warnings)];
            uniqueWarnings.forEach(w => {
              items.push(`<div class="img-error-item" style="color:var(--accent-warning, #d29922)">${w}</div>`);
            });
          }
          // Only display panel if there are actual items to show
          if (items.length > 0) {
            list.innerHTML = items.join('');
            panel.classList.remove('hidden');
            lucide.createIcons({ nodes: [panel] });
          }
        }
      }
    }, 2000);
  }

  _initImageErrorPanel() {
    const closeBtn = document.getElementById('btn-close-img-errors');
    if (closeBtn) {
      closeBtn.addEventListener('click', () => {
        document.getElementById('img-error-panel')?.classList.add('hidden');
      });
    }
  }

  // ─────────────────────── Undo/Redo UI ─────────────────────────────

  _updateUndoRedoButtons() {
    const undoBtn = document.getElementById('btn-undo');
    const redoBtn = document.getElementById('btn-redo');
    if (undoBtn) undoBtn.disabled = !this.visualEditor.canUndo();
    if (redoBtn) redoBtn.disabled = !this.visualEditor.canRedo();
  }

  // ─────────────────────── Auto-Save System ─────────────────────────

  _setSaveStatus(status) {
    const el = document.getElementById('save-status');
    if (!el) return;
    el.classList.remove('hidden', 'saved', 'saving', 'unsaved');
    el.classList.add(status);
    const text = el.querySelector('.save-text');
    if (text) {
      switch (status) {
        case 'saved':   text.textContent = '✓ 已儲存'; break;
        case 'saving':  text.textContent = '儲存中...'; break;
        case 'unsaved': text.textContent = '● 未儲存'; break;
      }
    }
  }

  _markUnsaved() {
    this.app._hasUnsavedChanges = true;
    this._setSaveStatus('unsaved');
    clearTimeout(this.app._saveTimer);
    this.app._saveTimer = setTimeout(() => this._saveToServer(), 2000);
  }

  async _ensureBackup() {
    if (this.app._backupCreated || !this.app.state.isLocalMode || !this.app.state.activeFilePath) return;
    try {
      await fetch('/api/local/backup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: this.app.state.activeFilePath })
      });
      this.app._backupCreated = true;
    } catch (err) {
      console.warn('Backup failed:', err);
    }
  }

  collectImageUrlsAndNames(htmlContent, cssContent) {
    const images = [];
    const processedUrls = new Set();
    const urlToFigmaNameMap = new Map();
    const usedFilenames = new Set();

    const iframeDoc = this.visualEditor?.iframe?.contentDocument;
    if (iframeDoc) {
      iframeDoc.querySelectorAll('[data-figma-name]').forEach(el => {
        const figmaName = el.getAttribute('data-figma-name');
        if (!figmaName) return;

        // Handle <img> src
        if (el.tagName.toLowerCase() === 'img') {
          const srcAttr = el.getAttribute('src');
          if (srcAttr && (srcAttr.startsWith('/api/figma/image-proxy') || srcAttr.includes('figma'))) {
            urlToFigmaNameMap.set(srcAttr, figmaName);
            try {
              const urlObj = new URL(srcAttr, window.location.origin);
              const relativePath = urlObj.pathname + urlObj.search;
              urlToFigmaNameMap.set(relativePath, figmaName);
            } catch(e){}
          }
        }

        // Handle background-image
        const bgImg = el.style.backgroundImage || window.getComputedStyle(el).backgroundImage;
        if (bgImg && bgImg !== 'none') {
          const match = bgImg.match(/url\(['"]?([^'"]+)['"]?\)/i);
          if (match) {
            const bgUrl = match[1];
            if (bgUrl.startsWith('/api/figma/image-proxy') || bgUrl.includes('figma')) {
              urlToFigmaNameMap.set(bgUrl, figmaName);
              try {
                const urlObj = new URL(bgUrl, window.location.origin);
                const relativePath = urlObj.pathname + urlObj.search;
                urlToFigmaNameMap.set(relativePath, figmaName);
              } catch(e){}
            }
          }
        }
      });
    }

    // Scan HTML for img tags
    const imgSrcRegex = /<img[^>]+src=["']([^"']+)["']/gi;
    let match;
    while ((match = imgSrcRegex.exec(htmlContent)) !== null) {
      const src = match[1];
      if (processedUrls.has(src)) continue;
      processedUrls.add(src);

      if (src.startsWith('/api/figma/image-proxy') || src.includes('figma')) {
        let figmaName = null;
        for (const [key, name] of urlToFigmaNameMap.entries()) {
          if (src === key || src.includes(key) || key.includes(src)) {
            figmaName = name;
            break;
          }
        }
        let filename = '';
        if (figmaName) {
          filename = figmaName.trim().replace(/[/\\?%*:|"<>\s]/g, '_');
          if (!filename.match(/\.(png|jpg|jpeg|gif|svg|webp)$/i)) filename += '.png';
        } else {
          try {
            const urlObj = new URL(src, window.location.origin);
            const originalUrl = urlObj.searchParams.get('url') || src;
            filename = originalUrl.split('/').pop().split('?')[0] || 'image.png';
            if (!filename.match(/\.(png|jpg|jpeg|gif|svg|webp)$/i)) filename += '.png';
          } catch(e) {
            filename = 'image.png';
          }
        }
        
        let finalFilename = filename;
        let baseName = finalFilename.substring(0, finalFilename.lastIndexOf('.'));
        let ext = finalFilename.substring(finalFilename.lastIndexOf('.'));
        let count = 1;
        while (usedFilenames.has(finalFilename)) {
          finalFilename = `${baseName}_${count}${ext}`;
          count++;
        }
        usedFilenames.add(finalFilename);
        images.push({ url: src, filename: finalFilename });
      }
    }

    // Scan CSS for background-image
    const bgUrlRegex = /url\(['"]?(\/api\/figma\/[^'"\)\s]+)['"]?\)/gi;
    const allContent = htmlContent + '\n' + cssContent;
    while ((match = bgUrlRegex.exec(allContent)) !== null) {
      const src = match[1];
      if (processedUrls.has(src)) continue;
      processedUrls.add(src);

      let figmaName = null;
      for (const [key, name] of urlToFigmaNameMap.entries()) {
        if (src === key || src.includes(key) || key.includes(src)) {
          figmaName = name;
          break;
        }
      }
      let filename = '';
      if (figmaName) {
        filename = figmaName.trim().replace(/[/\\?%*:|"<>\s]/g, '_');
        if (!filename.match(/\.(png|jpg|jpeg|gif|svg|webp)$/i)) filename += '.png';
      } else {
        filename = 'bg.png';
      }

      let finalFilename = filename;
      let baseName = finalFilename.substring(0, finalFilename.lastIndexOf('.'));
      let ext = finalFilename.substring(finalFilename.lastIndexOf('.'));
      let count = 1;
      while (usedFilenames.has(finalFilename)) {
        finalFilename = `${baseName}_${count}${ext}`;
        count++;
      }
      usedFilenames.add(finalFilename);
      images.push({ url: src, filename: finalFilename });
    }

    return images;
  }

  async _saveToServer() {
    const activePath = this.app.state.activeFilePath || 'index.aspx';
    await this._ensureBackup();
    this._setSaveStatus('saving');
    try {
      const code = this.visualEditor.getModifiedCode();
      // Update in-memory state
      if (this.app.state.localFiles && this.app.state.localFiles[activePath]) {
        this.app.state.localFiles[activePath].html = code.html;
        this.app.state.localFiles[activePath].css = code.css;
      }
      this.app.state.generatedCode = { html: code.html, css: code.css };

      // Collect image proxy URLs and filenames to send to the server
      const imagesList = this.collectImageUrlsAndNames(code.html, code.css);

      const res = await fetch('/api/local/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          path: activePath, 
          html: code.html, 
          css: code.css,
          images: imagesList
        })
      });
      if (res.ok) {
        this.app._hasUnsavedChanges = false;
        this._setSaveStatus('saved');
        
        // Refresh local images list in the background
        this.app.loadLocalImagesList().catch(() => {});

        // Update code panels
        document.getElementById('code-html').textContent = code.html;
        document.getElementById('code-css').textContent = code.css;
        if (typeof Prism !== 'undefined') {
          Prism.highlightElement(document.getElementById('code-html'));
          Prism.highlightElement(document.getElementById('code-css'));
        }
        // Show sync badge briefly
        const badge = document.getElementById('code-sync-badge');
        if (badge) {
          badge.classList.remove('hidden');
          setTimeout(() => badge.classList.add('hidden'), 3000);
        }
      } else {
        this._setSaveStatus('unsaved');
        this.app.toast('儲存失敗，請重試', 'error');
      }
    } catch (err) {
      this._setSaveStatus('unsaved');
      this.app.toast(`儲存失敗: ${err.message}`, 'error');
    }
  }

  async _restoreFromBackup() {
    if (!this.app.state.isLocalMode || !this.app.state.activeFilePath) {
      this.app.toast('僅支援本地檔案還原', 'warning');
      return;
    }
    if (!confirm('確定要還原檔案嗎？所有未儲存的修改將會丟失。')) return;
    try {
      const res = await fetch('/api/local/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: this.app.state.activeFilePath })
      });
      if (res.ok) {
        // Re-parse the original file
        const parseRes = await fetch(`/api/local/parse?path=${encodeURIComponent(this.app.state.activeFilePath)}`);
        if (parseRes.ok) {
          const data = await parseRes.json();
          this.app.state.localFiles[this.app.state.activeFilePath] = { html: data.html, css: data.css };
          this.app.state.generatedCode = { html: data.html, css: data.css };
          this.visualEditor.loadCode(data.html, data.css);
          document.getElementById('code-html').textContent = data.html;
          document.getElementById('code-css').textContent = data.css;
          if (typeof Prism !== 'undefined') Prism.highlightAll();
          this.app._hasUnsavedChanges = false;
          this._setSaveStatus('saved');
          this.app.toast('檔案已還原到原始狀態！', 'success');
        }
      } else {
        const errData = await res.json();
        this.app.toast(`還原失敗: ${errData.error || '未知錯誤'}`, 'error');
      }
    } catch (err) {
      this.app.toast(`還原失敗: ${err.message}`, 'error');
    }
  }

  // ─────────────────────── Keyboard Shortcuts ───────────────────────

  _initShortcuts() {
    const modal = document.getElementById('shortcuts-modal');
    const shortcutsBtn = document.getElementById('btn-shortcuts');
    const closeBtn = document.getElementById('btn-close-shortcuts');
    const backdrop = document.getElementById('shortcuts-backdrop');

    if (shortcutsBtn) {
      shortcutsBtn.addEventListener('click', () => {
        modal?.classList.toggle('hidden');
        lucide.createIcons({ nodes: [modal] });
      });
    }
    if (closeBtn) closeBtn.addEventListener('click', () => modal?.classList.add('hidden'));
    if (backdrop) backdrop.addEventListener('click', () => modal?.classList.add('hidden'));
  }

  _initKeyboardShortcuts() {
    document.addEventListener('keydown', (e) => {
      // Only handle shortcuts when in editor view
      if (this.app.state.currentView !== 'view-editor') return;

      // Ctrl+S: Save
      if (e.ctrlKey && e.key === 's') {
        e.preventDefault();
        this._saveToServer();
        return;
      }

      // Ctrl+Z: Undo
      if (e.ctrlKey && !e.shiftKey && e.key === 'z') {
        e.preventDefault();
        this.visualEditor.undo();
        this._updateUndoRedoButtons();
        return;
      }

      // Ctrl+Y or Ctrl+Shift+Z: Redo
      if ((e.ctrlKey && e.key === 'y') || (e.ctrlKey && e.shiftKey && e.key === 'z')) {
        e.preventDefault();
        this.visualEditor.redo();
        this._updateUndoRedoButtons();
        return;
      }

      // Ctrl+E: Toggle edit mode
      if (e.ctrlKey && e.key === 'e') {
        e.preventDefault();
        document.getElementById('btn-toggle-edit')?.click();
        return;
      }

      // Ctrl+0: Reset zoom
      if (e.ctrlKey && e.key === '0') {
        e.preventDefault();
        document.getElementById('btn-zoom-reset')?.click();
        return;
      }

      // Ctrl+=: Zoom in
      if (e.ctrlKey && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        document.getElementById('btn-zoom-in')?.click();
        return;
      }

      // Ctrl+-: Zoom out
      if (e.ctrlKey && e.key === '-') {
        e.preventDefault();
        document.getElementById('btn-zoom-out')?.click();
        return;
      }
    });
  }

  // ─────────────────── Figma Overlay Comparison ─────────────────────

  _updateFigmaOverlay(screenValue) {
    const overlay = document.getElementById('figma-overlay');
    if (!overlay || overlay.style.display === 'none') return;

    const imageUrl = this._getFigmaOverlayUrl(screenValue);
    if (imageUrl) {
      overlay.style.backgroundImage = `url('${imageUrl}')`;
    } else {
      overlay.style.backgroundImage = 'none';
      const nodeId = this._getScreenNodeId(screenValue);
      if (nodeId && this.app.state.fileKey) {
        this.figmaApi.getImages(this.app.state.fileKey, nodeId, 'png', 2)
          .then(data => {
            const url = data.images?.[nodeId];
            if (url) {
              const proxyUrl = this.figmaApi.getImageProxyUrl(url);
              if (!this.app.state.screenImages) this.app.state.screenImages = {};
              this.app.state.screenImages[screenValue] = proxyUrl;
              
              const select = document.getElementById('select-editor-screen');
              if (select && select.value === screenValue) {
                overlay.style.backgroundImage = `url('${proxyUrl}')`;
              }
            }
          })
          .catch(err => console.warn('[App] Failed to load screen overlay image:', err));
      }
    }
  }

  _getScreenNodeId(screenValue) {
    if (!this.app.state.screenNodes) return null;
    if (this.app.state.screenNodes[screenValue]) return this.app.state.screenNodes[screenValue];
    
    let matchedName = null;
    if (screenValue === 'main' || screenValue.includes('main')) {
      matchedName = Object.keys(this.app.state.screenNodes).find(k => k.includes('主畫面') || k.toLowerCase().includes('main'));
    } else if (screenValue === 'betpage-3' || screenValue === 'bet1') {
      matchedName = Object.keys(this.app.state.screenNodes).find(k => k.includes('投注畫面1') || k.includes('bet1'));
    } else if (screenValue === 'betpage-2' || screenValue === 'bet2') {
      matchedName = Object.keys(this.app.state.screenNodes).find(k => k.includes('投注畫面2') || k.includes('bet2'));
    }
    return matchedName ? this.app.state.screenNodes[matchedName] : null;
  }

  _getFigmaOverlayUrl(screenValue) {
    if (!this.app.state.screenImages) return null;
    if (this.app.state.screenImages[screenValue]) return this.app.state.screenImages[screenValue];
    
    let matchedName = null;
    if (screenValue === 'main' || screenValue.includes('main')) {
      matchedName = Object.keys(this.app.state.screenImages).find(k => k.includes('主畫面') || k.toLowerCase().includes('main'));
    } else if (screenValue === 'betpage-3' || screenValue === 'bet1') {
      matchedName = Object.keys(this.app.state.screenImages).find(k => k.includes('投注畫面1') || k.includes('bet1'));
    } else if (screenValue === 'betpage-2' || screenValue === 'bet2') {
      matchedName = Object.keys(this.app.state.screenImages).find(k => k.includes('投注畫面2') || k.includes('bet2'));
    }
    return matchedName ? this.app.state.screenImages[matchedName] : null;
  }
}
