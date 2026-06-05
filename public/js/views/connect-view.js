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
      if (btnText) btnText.textContent = '⚡ 連接並選取節點';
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
    // Store the detected nodeId so SelectView can pre-select it
    this.app.state.detectedNodeId = parsed.nodeId ? parsed.nodeId.replace(/-/g, ':') : null;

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

    // ── UNIFIED FLOW: always fetch file structure first, then go to select view ──
    btnText.textContent = '讀取中...';
    try {
      this.app.setProgress(10);
      const step1 = addStep('驗證 Token...');

      await new Promise(r => setTimeout(r, 300));
      step1.className = 'status-step success';
      this.app.setProgress(30);

      const step2 = addStep('讀取檔案結構...');
      const fileData = await this.figmaApi.getFile(parsed.fileKey, { depth: 4 });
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

      // If a nodeId was detected in the URL, pre-select it in the tree
      if (this.app.state.detectedNodeId) {
        this.app.selectView.preselectNode(this.app.state.detectedNodeId);
        this.app.toast('成功連接！已自動選取 URL 中指定的節點，您可以調整後按「開始轉換」', 'success', 5000);
      } else {
        this.app.toast('成功連接 Figma 檔案！請選擇要切版的節點', 'success');
      }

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

