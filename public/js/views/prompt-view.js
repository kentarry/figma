import { copyToClipboard } from '../utils.js';

export class PromptView {
  constructor({ promptBuilder, app }) {
    this.promptBuilder = promptBuilder;
    this.app = app;
  }

  // ─── Prompt View ───
  init() {
    document.getElementById('btn-copy-prompt').addEventListener('click', async () => {
      if (this.app.state.generatedPrompt) {
        await copyToClipboard(this.app.state.generatedPrompt);
        const btn = document.getElementById('btn-copy-prompt');
        const origHTML = btn.innerHTML;
        btn.innerHTML = '<i data-lucide="check" class="btn-icon"></i> 已複製！';
        btn.classList.add('btn-success');
        lucide.createIcons({ nodes: [btn] });
        setTimeout(() => {
          btn.innerHTML = origHTML;
          btn.classList.remove('btn-success');
          lucide.createIcons({ nodes: [btn] });
        }, 2000);
      }
    });

    document.getElementById('btn-regenerate-prompt').addEventListener('click', () => {
      if (this.app.state.parsedTree) {
        const options = this.getOptions();
        const prompt = this.promptBuilder.build(this.app.state.parsedTree, options);
        this.app.state.generatedPrompt = prompt;
        this.load(prompt);
        this.app.toast('提示詞已重新生成', 'success');
      }
    });
  }

  getOptions() {
    return {
      framework: document.getElementById('select-framework')?.value || 'html-css',
      responsive: document.getElementById('select-responsive')?.value || 'mobile-first',
      naming: document.getElementById('select-naming')?.value || 'bem',
      units: document.getElementById('select-units')?.value || 'px',
      includeImages: document.getElementById('check-include-images')?.checked ?? true,
      includeColors: document.getElementById('check-include-colors')?.checked ?? true,
      includeTypography: document.getElementById('check-include-typography')?.checked ?? true,
    };
  }

  load(prompt) {
    const output = document.getElementById('prompt-output');
    output.textContent = prompt;
    if (typeof Prism !== 'undefined') Prism.highlightElement(output);
  }
}
