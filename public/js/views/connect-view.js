// ─── Connect View Module ───
// Extracted from app.js — handles the Figma connection UI,
// token management, URL parsing, and the one-click / standard connect flows.

export class ConnectView {
  /**
   * @param {Object} deps
   * @param {import('../figma-api.js').FigmaAPI} deps.figmaApi
   * @param {import('../node-parser.js').NodeParser} deps.nodeParser
   * @param {import('../code-generator.js').CodeGenerator} deps.codeGenerator
   * @param {import('../prompt-builder.js').PromptBuilder} deps.promptBuilder
   * @param {import('../app.js').default} deps.app  — back-reference for showView, toast, etc.
   */
  constructor({ figmaApi, nodeParser, codeGenerator, promptBuilder, app }) {
    this.figmaApi = figmaApi;
    this.nodeParser = nodeParser;
    this.codeGenerator = codeGenerator;
    this.promptBuilder = promptBuilder;
    this.app = app; // reference to app for showView, toast, setProgress, enableNav
  }

  // ─── Restore saved token ───
  restoreToken() {
    const token = this.figmaApi.getToken();
    if (token) {
      document.getElementById('input-token').value = token;
      document.getElementById('token-status').textContent = '✓ Token 已儲存';
      document.getElementById('token-status').className = 'token-status saved';
    }
  }

  // ─── Init connect view UI bindings ───
  init() {
    const tokenInput = document.getElementById('input-token');
    const toggleBtn = document.getElementById('btn-toggle-token');
    const saveBtn = document.getElementById('btn-save-token');
    const pasteBtn = document.getElementById('btn-paste-url');
    const connectBtn = document.getElementById('btn-connect');

    toggleBtn.addEventListener('click', () => {
      const isPassword = tokenInput.type === 'password';
      tokenInput.type = isPassword ? 'text' : 'password';
      const icon = document.getElementById('icon-toggle-token');
      icon.setAttribute('data-lucide', isPassword ? 'eye' : 'eye-off');
      lucide.createIcons({ nodes: [icon.parentElement] });
    });

    saveBtn.addEventListener('click', () => {
      const token = tokenInput.value.trim();
      if (!token) {
        this.app.toast('請輸入 Token', 'warning');
        return;
      }
      this.figmaApi.setToken(token);
      document.getElementById('token-status').textContent = '✓ Token 已儲存';
      document.getElementById('token-status').className = 'token-status saved';
      this.app.toast('Token 已儲存至瀏覽器', 'success');
    });

    pasteBtn.addEventListener('click', async () => {
      try {
        const text = await navigator.clipboard.readText();
        document.getElementById('input-figma-url').value = text;
        this.detectNodeIdInUrl(text);
      } catch {
        this.app.toast('無法存取剪貼簿', 'warning');
      }
    });

    // Real-time URL monitoring for node-id detection
    const urlInput = document.getElementById('input-figma-url');
    urlInput.addEventListener('input', (e) => {
      this.detectNodeIdInUrl(e.target.value);
    });
    urlInput.addEventListener('paste', (e) => {
      setTimeout(() => this.detectNodeIdInUrl(urlInput.value), 50);
    });

    connectBtn.addEventListener('click', () => this.handleConnect());

    // Local demo button
    const demoBtn = document.getElementById('btn-local-demo');
    if (demoBtn) {
      demoBtn.addEventListener('click', () => this.handleLocalDemo());
    }

    // Clear disk cache button
    const clearCacheBtn = document.getElementById('btn-clear-disk-cache');
    if (clearCacheBtn) {
      clearCacheBtn.addEventListener('click', async () => {
        try {
          clearCacheBtn.disabled = true;
          const oldText = clearCacheBtn.innerHTML;
          clearCacheBtn.innerHTML = '<span class="spinner inline" style="width:12px;height:12px;border-width:1.5px;"></span> 清除中...';
          const res = await fetch('/api/figma/clear-cache', { method: 'POST' });
          const data = await res.json();
          if (res.ok) {
            this.app.toast(data.message || '快取已成功清除！', 'success');
            this.figmaApi.clearCache();
          } else {
            this.app.toast(data.error || '清除快取失敗', 'error');
          }
          clearCacheBtn.disabled = false;
          clearCacheBtn.innerHTML = oldText;
        } catch (err) {
          this.app.toast(`連線錯誤: ${err.message}`, 'error');
          clearCacheBtn.disabled = false;
          clearCacheBtn.innerHTML = '<i data-lucide="trash-2" style="width:12px;height:12px;margin-right:4px;"></i> 清除快取';
        }
      });
    }
  }

  // ─── Detect node-id in URL ───
  detectNodeIdInUrl(url) {
    const hintEl = document.getElementById('url-node-hint');
    const nodeIdEl = document.getElementById('detected-node-id');
    const btnText = document.querySelector('#btn-connect .btn-text');
    const btnIcon = document.querySelector('#btn-connect [data-lucide]');
    
    if (!hintEl || !nodeIdEl) return;
    
    const parsed = this.figmaApi.parseUrl(url || '');
    if (parsed && parsed.nodeId) {
      nodeIdEl.textContent = parsed.nodeId;
      hintEl.classList.remove('hidden');
      if (btnText) btnText.textContent = '⚡ 一鍵切版';
      lucide.createIcons({ nodes: [hintEl] });
    } else {
      hintEl.classList.add('hidden');
      if (btnText) btnText.textContent = '連接 Figma';
    }
  }

  // ─── Handle local demo ───
  async handleLocalDemo() {
    const spinner = document.getElementById('connect-spinner');
    const btnText = document.querySelector('#btn-local-demo .btn-text');
    const stepsContainer = document.getElementById('status-steps');

    if (spinner) spinner.classList.remove('hidden');
    if (btnText) btnText.textContent = '讀取中...';
    stepsContainer.innerHTML = '';

    const addStep = (text, status = 'loading') => {
      const step = document.createElement('div');
      step.className = `status-step ${status}`;
      step.innerHTML = `<span class="step-indicator"></span><span class="step-text">${text}</span>`;
      stepsContainer.appendChild(step);
      return step;
    };

    try {
      this.app.setProgress(20);
      const step1 = addStep('掃描本地設計稿資料夾...');

      const res = await fetch('/api/local/scan');
      if (!res.ok) throw new Error('無法掃描本地檔案');
      const fileData = await res.json();
      this.app.state.fileData = fileData;
      this.app.state.isLocalMode = true;
      step1.className = 'status-step success';
      this.app.setProgress(60);

      const step2 = addStep('解析檔案結構...');
      await new Promise(r => setTimeout(r, 300));
      step2.className = 'status-step success';
      this.app.setProgress(100);

      this.app._updateConnectionStatus(true);
      this.app.enableNav('view-select');
      this.app._populateSelectView(fileData);
      this.app.toast('成功讀取本地設計稿！', 'success');

      setTimeout(() => this.app.showView('view-select'), 500);
    } catch (err) {
      addStep(`錯誤: ${err.message}`, 'error');
      this.app.setProgress(0, false);
      this.app.toast(`讀取失敗: ${err.message}`, 'error');
    } finally {
      if (spinner) spinner.classList.add('hidden');
      if (btnText) btnText.textContent = '使用本地設計稿';
    }
  }

  // ─── Main connect handler ───
  async handleConnect() {
    const url = document.getElementById('input-figma-url').value.trim();
    const token = document.getElementById('input-token').value.trim();

    if (!token) {
      this.app.toast('請先輸入並儲存 Token', 'warning');
      return;
    }

    if (!url) {
      this.app.toast('請輸入 Figma 檔案連結', 'warning');
      return;
    }

    this.figmaApi.setToken(token);
    const parsed = this.figmaApi.parseUrl(url);
    if (!parsed) {
      this.app.toast('無效的 Figma 連結格式', 'error');
      return;
    }

    this.app.state.fileKey = parsed.fileKey;
    const spinner = document.getElementById('connect-spinner');
    const btnText = document.querySelector('#btn-connect .btn-text');
    const stepsContainer = document.getElementById('status-steps');

    spinner.classList.remove('hidden');
    document.getElementById('btn-connect').disabled = true;
    stepsContainer.innerHTML = '';

    const addStep = (text, status = 'loading') => {
      const step = document.createElement('div');
      step.className = `status-step ${status}`;
      step.innerHTML = `
        <span class="step-indicator"></span>
        <span class="step-text">${text}</span>
      `;
      stepsContainer.appendChild(step);
      return step;
    };

    // ── ONE-CLICK AUTO-CONVERT: when URL has node-id ──
    if (parsed.nodeId) {
      btnText.textContent = '一鍵切版中...';
      try {
        await this.app.loadLocalImagesList();
        this.app.setProgress(5);
        const step1 = addStep('驗證 Token...');
        await new Promise(r => setTimeout(r, 200));
        step1.className = 'status-step success';

        this.app.setProgress(15);
        const step2 = addStep(`讀取設計稿 (${parsed.nodeId})...`);
        
        // Call the auto-convert endpoint (with auto-retry on rate limit)
        let autoRes;
        const maxRetries = 3;
        for (let attempt = 0; attempt <= maxRetries; attempt++) {
          autoRes = await fetch(
            `/api/figma/auto-convert?fileKey=${encodeURIComponent(parsed.fileKey)}&nodeId=${encodeURIComponent(parsed.nodeId)}`,
            { headers: { 'X-Figma-Token': token } }
          );

          if (autoRes.status === 429) {
            const errData = await autoRes.json().catch(() => ({}));
            if (errData.canRetry === false) {
              // Paywall or extreme limit - throw error immediately without retrying
              throw new Error(errData.error || '您的 Figma Token 已被官方限制呼叫，請更換 Token 或使用地端本地模式。');
            }
            
            if (attempt < maxRetries) {
              const waitSec = errData.retryAfter || 30;
              step2.querySelector('.step-text').textContent = `Figma API 限流，等待重試...`;
              step2.className = 'status-step loading';

              // Live countdown
              for (let s = waitSec; s > 0; s--) {
                step2.querySelector('.step-text').textContent = `Figma API 限流中，${s} 秒後自動重試 (${attempt + 1}/${maxRetries})`;
                await new Promise(r => setTimeout(r, 1000));
              }
              step2.querySelector('.step-text').textContent = `重試讀取設計稿...`;
              continue;
            }
          }
          break;
        }
        
        if (!autoRes.ok) {
          const errData = await autoRes.json().catch(() => ({}));
          throw new Error(errData.error || `API 錯誤: ${autoRes.status}`);
        }
        
        const autoData = await autoRes.json();
        const scope = autoData.scope || 'node';
        step2.className = 'status-step success';
        this.app.setProgress(40);

        const step3 = addStep(scope === 'page' ? '解析整頁設計結構...' : '解析節點結構...');
        
        let targetDoc;
        let rootName;
        
        if (scope === 'node') {
          // Single frame mode: use the specific node
          const normalizedId = parsed.nodeId.replace(/-/g, ':');
          const targetNodeWrapper = autoData.nodeData?.nodes?.[normalizedId];
          targetDoc = targetNodeWrapper?.document;
          if (!targetDoc) {
            throw new Error(`找不到節點 ${parsed.nodeId}，請確認連結是否正確`);
          }
          rootName = targetDoc.name;
        } else {
          // Page mode: find the primary frame (largest FRAME on the first page)
          const pages = autoData.nodeData?.document?.children || [];
          if (pages.length === 0) {
            throw new Error('Figma 檔案沒有頁面');
          }
          
          const firstPage = pages[0];
          const pageChildren = firstPage.children || [];
          
          // Find the largest FRAME/SECTION by area as the primary design
          let primaryFrame = null;
          let maxArea = 0;
          for (const child of pageChildren) {
            if ((child.type === 'FRAME' || child.type === 'SECTION' || child.type === 'COMPONENT_SET') && child.absoluteBoundingBox) {
              const area = (child.absoluteBoundingBox.width || 0) * (child.absoluteBoundingBox.height || 0);
              if (area > maxArea) {
                maxArea = area;
                primaryFrame = child;
              }
            }
          }
          
          if (primaryFrame) {
            // Use the primary frame as the root, but wrap all page children into it
            targetDoc = {
              ...primaryFrame,
              name: firstPage.name || primaryFrame.name,
              _pageChildren: pageChildren, // Keep reference to all page children
            };
            rootName = `${firstPage.name} (${pageChildren.length} 個元素)`;
          } else {
            // No FRAME found, use the first page as a virtual container
            targetDoc = {
              id: firstPage.id,
              name: firstPage.name || 'Page 1',
              type: 'FRAME',
              children: pageChildren,
              absoluteBoundingBox: this.app._calculatePageBounds(pageChildren),
            };
            rootName = firstPage.name || 'Page 1';
          }
        }

        // Store file data for the select view
        this.app.state.fileData = {
          name: autoData.fileInfo?.name || '未命名',
          lastModified: autoData.fileInfo?.lastModified,
          version: autoData.fileInfo?.version,
          thumbnailUrl: autoData.fileInfo?.thumbnailUrl,
          document: autoData.nodeData?.document || { id: '0:0', name: 'Document', type: 'DOCUMENT', children: [] },
        };

        // Parse the Figma node tree into our internal format
        this.nodeParser.reset();
        const parsedTree = this.nodeParser.parse(targetDoc);
        
        if (!parsedTree) {
          throw new Error('無法解析節點結構');
        }

        parsedTree._colorSystem = this.nodeParser.getColorSystem();
        parsedTree._fontSystem = this.nodeParser.getFontSystem();

        step3.className = 'status-step success';
        this.app.setProgress(55);

        const step4 = addStep(`套用 ${autoData.exportedNodeCount || 0} 個圖片素材...`);
        
        // Apply image URLs from the auto-convert response
        if (autoData.images) {
          const imgCount = Object.keys(autoData.images).length;
          console.log(`[Auto-Convert Client] autoData.images has ${imgCount} entries. First 5 keys:`, Object.keys(autoData.images).slice(0, 5));
          parsedTree._imageUrls = autoData.images;
          this.app._applyImageUrls(parsedTree, autoData.images);
          
          // Populate screen image cache from autoData.images
          // Reset screen image cache for the new project
          this.app.state.screenImages = {};
          this.app.state.screenNodes = {};
          if (parsedTree && parsedTree.children) {
            parsedTree.children.forEach(child => {
              if (autoData.images[child.id]) {
                this.app.state.screenImages[child.name] = this.figmaApi.getImageProxyUrl(autoData.images[child.id]);
              }
            });
          }
          
          // Apply root frame render as background
          if (autoData.images[targetDoc.id]) {
            const rootImgUrl = this.figmaApi.getImageProxyUrl(autoData.images[targetDoc.id]);
            parsedTree.styles['background-image'] = `url('${rootImgUrl}')`;
            parsedTree.styles['background-size'] = '100% 100%';
            parsedTree.styles['background-position'] = 'top left';
            parsedTree.styles['background-repeat'] = 'no-repeat';
          }
        }

        // Apply absolute positioning
        this.app._applyAbsolutePositions(parsedTree, parsedTree.bounds);
        step4.className = 'status-step success';
        this.app.setProgress(70);

        this.app.state.parsedTree = parsedTree;

        const step5 = addStep('產生 HTML/CSS...');
        const options = this.app._getPromptOptions();
        const code = this.codeGenerator.generate(parsedTree, options);
        this.app.state.generatedCode = code;
        this.app.setProgress(85);

        const prompt = this.promptBuilder.build(parsedTree, options);
        this.app.state.generatedPrompt = prompt;
        step5.className = 'status-step success';
        this.app.setProgress(100);

        this.app._updateConnectionStatus(true);
        this.app.enableNav('view-select');
        this.app.enableNav('view-editor');
        this.app.enableNav('view-prompt');

        // Populate select view (for reference)
        this.app._populateSelectView(this.app.state.fileData);

        // Load editor
        this.app._loadEditorView(code, parsedTree);
        this.app._loadPromptView(prompt);

        // Populate screen selector with detected screens
        this.app._populateScreenSelector(parsedTree);

        const imgCount = autoData.images ? Object.keys(autoData.images).length : 0;
        this.app.toast(`✨ 一鍵切版完成！${rootName} — ${imgCount} 張圖片。可點擊「選擇節點」瀏覽完整結構`, 'success', 6000);
        
        // Jump directly to editor FIRST (so the view is visible for fitToScreen)
        setTimeout(() => this.app.showView('view-editor'), 600);

        // THEN set device preset and fit to screen AFTER the view is confirmed visible
        if (parsedTree.bounds) {
          const customPreset = {
            name: `Figma 設計稿`,
            width: Math.round(parsedTree.bounds.width),
            height: Math.round(parsedTree.bounds.height),
          };
          this.app.DEVICE_PRESETS.figma = customPreset;
          // Wait for view to be visible (600ms) + DOM layout time (400ms)
          setTimeout(() => {
            this.app.visualEditor.setDevicePreset(customPreset);
            document.querySelectorAll('.device-btn').forEach(b => b.classList.remove('active'));
             // Set zoom to fit screen initially as requested by the user
             requestAnimationFrame(() => {
               const zoomPercent = this.app.visualEditor.fitToScreen();
               const zoomLabel = document.getElementById('zoom-level');
               if (zoomLabel && zoomPercent) zoomLabel.textContent = `${zoomPercent}%`;
             });
          }, 1200);
        }

      } catch (err) {
        addStep(`錯誤: ${err.message}`, 'error');
        this.app.setProgress(0, false);
        this.app.toast(`一鍵切版失敗: ${err.message}`, 'error');
        this.app._updateConnectionStatus(false);
      } finally {
        spinner.classList.add('hidden');
        btnText.textContent = '連接 Figma';
        document.getElementById('btn-connect').disabled = false;
      }
      return;
    }

    // ── STANDARD FLOW: no node-id, go through node selection ──
    btnText.textContent = '連接中...';
    try {
      this.app.setProgress(10);
      const step1 = addStep('驗證 Token...');

      await new Promise(r => setTimeout(r, 300));
      step1.className = 'status-step success';
      this.app.setProgress(30);

      const step2 = addStep('讀取檔案結構...');
      const fileData = await this.figmaApi.getFile(parsed.fileKey, { depth: 6 });
      this.app.state.fileData = fileData;
      step2.className = 'status-step success';
      this.app.setProgress(70);

      const step3 = addStep('載入縮圖...');
      await new Promise(r => setTimeout(r, 300));
      step3.className = 'status-step success';
      this.app.setProgress(100);

      this.app._updateConnectionStatus(true);
      this.app.enableNav('view-select');
      this.app._populateSelectView(fileData);
      this.app.toast('成功連接 Figma 檔案！', 'success');

      setTimeout(() => this.app.showView('view-select'), 500);
    } catch (err) {
      const errStep = addStep(`錯誤: ${err.message}`, 'error');
      this.app.setProgress(0, false);
      this.app.toast(`連接失敗: ${err.message}`, 'error');
      this.app._updateConnectionStatus(false);
    } finally {
      spinner.classList.add('hidden');
      btnText.textContent = '連接 Figma';
      document.getElementById('btn-connect').disabled = false;
    }
  }
}
