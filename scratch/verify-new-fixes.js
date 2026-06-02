import puppeteer from 'puppeteer-core';
import { fork } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function main() {
  console.log('🚀 Starting verification of new fixes...');

  // Start the server
  console.log('📦 Launching server...');
  const serverProc = fork(path.resolve(__dirname, '../server.js'), [], { silent: true });
  
  // Wait for server to start
  await sleep(3000);

  if (!fs.existsSync(CHROME_PATH)) {
    console.error('❌ Google Chrome was not found at:', CHROME_PATH);
    serverProc.kill();
    process.exit(1);
  }

  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-gpu']
  });

  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800 });

  page.on('console', msg => {
    const text = msg.text();
    if (text.includes('[NodeParser]') || text.includes('[ScreenManager]') || text.includes('error')) {
      console.log('🌐 [BROWSER CONSOLE]', text);
    }
  });

  try {
    console.log('🌐 Opening home page...');
    await page.goto('http://localhost:3000', { waitUntil: 'networkidle2', timeout: 30000 });
    
    // Test local demo mode
    console.log('🖱️ Clicking Local Demo...');
    await page.click('#btn-local-demo');
    await sleep(2000);

    // Select index.aspx
    console.log('🖱️ Selecting index.aspx and converting...');
    await page.evaluate(() => {
      const checkboxes = document.querySelectorAll('input[type="checkbox"]');
      for (const cb of checkboxes) {
        const label = cb.closest('label, li, .file-item, tr, div');
        if (label && (label.textContent || '').includes('index.aspx')) {
          cb.checked = true;
          cb.dispatchEvent(new Event('change', { bubbles: true }));
          break;
        }
      }
      document.getElementById('btn-start-convert')?.click();
    });

    console.log('⏳ Waiting for editor to load...');
    await page.waitForSelector('#preview-iframe', { timeout: 30000 });
    await sleep(4000);

    // Verify Zoom Auto-Fit
    console.log('\n--- 1. Zoom Auto-Fit Verification ---');
    const zoomText = await page.evaluate(() => {
      return document.getElementById('zoom-level')?.textContent;
    });
    console.log('Calculated Adaptive Zoom Level:', zoomText);
    if (zoomText && zoomText !== '100%') {
      console.log('✅ Zoom Auto-Fit: PASS (viewport auto-adjusted to fit)');
    } else {
      console.log('⚠️ Zoom Auto-Fit: CHECK (zoom level stayed at 100% or is null)');
    }

    // Verify Screen Prioritization in dropdown selector
    console.log('\n--- 2. Dropdown Screen Selector Priority Verification ---');
    const screenOptions = await page.evaluate(() => {
      const select = document.getElementById('select-editor-screen');
      if (!select) return null;
      return Array.from(select.options).map(opt => ({ value: opt.value, label: opt.textContent }));
    });
    console.log('Resolved Editor Screens dropdown list:', screenOptions);
    if (screenOptions && screenOptions.length > 0) {
      const firstScreen = screenOptions[0];
      if (firstScreen.value.toLowerCase().includes('main') || firstScreen.value.toLowerCase().includes('ingame')) {
        console.log(`✅ Screen Prioritization: PASS (first option is "${firstScreen.label}" / "${firstScreen.value}")`);
      } else {
        console.log(`❌ Screen Prioritization: FAIL (first option is not main/ingame: "${firstScreen.value}")`);
      }
    } else {
      console.log('❌ Screen Prioritization: FAIL (dropdown selector is empty or not found)');
    }

    // Verify Broken Image Fallbacks inside generated HTML code
    console.log('\n--- 3. Broken Image Error Handlers Verification ---');
    const generatedHtml = await page.evaluate(() => {
      return document.getElementById('code-html')?.textContent || '';
    });
    const hasBase64Fallback = generatedHtml.includes("onerror=\"this.onerror=null;this.src='data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';this.style.background='#333';this.style.objectFit='contain';\"");
    if (hasBase64Fallback) {
      console.log('✅ Broken Image Fallback: PASS (generated HTML images contain the base64 transparent GIF fallback)');
    } else {
      console.log('❌ Broken Image Fallback: FAIL (generated HTML images do not have the base64 transparent GIF fallback)');
    }

    // Take screenshot for visual validation
    const screenshotPath = path.resolve(__dirname, 'v_local_01_loaded.png');
    await page.screenshot({ path: screenshotPath });
    console.log(`📸 Screenshot saved to: ${screenshotPath}`);

  } catch (err) {
    console.error('❌ Verification failed with error:', err.message);
  } finally {
    console.log('🔌 Shutting down browser and server...');
    await browser.close();
    serverProc.kill();
  }
}

main();
