/**
 * Interactive runtime for exported ingame mock-ups.
 *
 * Produces a self-contained <style> + <script> block that is appended to the
 * exported HTML so the flattened screens become an OPERABLE interface:
 *   • all top-level screens are stacked at the origin and scaled to fit the window
 *   • the main screen shows first; every popup screen is hidden
 *   • each button is auto-wired to OPEN the popup it belongs to (交付→交付彈窗 …)
 *   • close / cancel buttons (and the dim backdrop) hide the current popup
 *
 * The wiring is convention-based (no per-project config) so it works for the
 * 公版 of every ingame: it reads each element's data-figma-name, derives a key
 * (btn_swap → "swap", popup__main__change → "change"), and pairs them by exact
 * match first, then by a small synonym dictionary of common game-UI concepts.
 *
 * Pure ES5 in the emitted script — it runs in the plain exported page with no
 * build step or dependencies.
 */
/**
 * Remove the code-generator's RWD scale-to-fit <script> from a generated HTML body.
 * That script sizes the root to the WHOLE canvas (e.g. 1400×7004 for a vertical
 * stack of 8 screens) and scales it to the window — which fights the interactive
 * runtime (it must size the stage to ONE screen and overlap the popups). Strip it
 * so the interactive runtime is the single owner of sizing/scaling.
 */
export function stripRwdScript(html) {
  return (html || '').replace(/<!--\s*RWD Scale Script\s*-->[\s\S]*?<\/script>/gi, '');
}

/**
 * Strip editor-only chrome that getModifiedCode() captures from the live preview
 * iframe but must NOT ship in the export:
 *   • the injected mock popups (.popup / .ingame__popup--bg) — the 活動規則 / 歷史紀錄 /
 *     快速儲值+NT$ blocks that otherwise leak as a tall black text strip,
 *   • all <script> tags (jQuery/swiper/editor init) — the interactive runtime is
 *     self-contained and adds its own.
 * Uses DOMParser so nested structure is removed cleanly (not via fragile regex).
 * The real design screens use class names like `popup__main__change` (and are tagged
 * data-screen), so the exact `.popup` / `.ingame__popup--bg` editor classes never
 * collide with them.
 */
export function stripEditorChrome(html) {
  try {
    const doc = new DOMParser().parseFromString('<!DOCTYPE html><body>' + (html || '') + '</body>', 'text/html');
    doc.querySelectorAll('.popup, .ingame__popup--bg, #mock-stage-dropdown, #preview-switch-mask').forEach(el => el.remove());
    doc.querySelectorAll('script').forEach(el => el.remove());
    doc.querySelectorAll('[data-editor-hover]').forEach(el => el.removeAttribute('data-editor-hover'));
    return doc.body.innerHTML;
  } catch (e) {
    // Fallback: at least drop the RWD script if DOMParser is unavailable.
    return stripRwdScript(html);
  }
}

export function interactiveRuntimeMarkup() {
  const css = `
<style id="ingame-runtime-style">
  html,body{margin:0;padding:0;background:#0b0b0f;overflow:hidden;}
  [data-ingame-root]{position:absolute;left:0;top:0;overflow:hidden;transform-origin:top left;}
  /* Force stacking + show/hide with !important so no generated rule or inline style
     can leave a screen visible/hidden incorrectly when opened standalone. */
  [data-ingame-screen]{position:absolute !important;left:0 !important;top:0 !important;display:none !important;}
  [data-ingame-screen].is-active{display:block !important;}
  [data-ingame-hotspot]{cursor:pointer;}
</style>`;

  const js = `
<script id="ingame-runtime">
(function(){
  function run(){
    // Prefer screens explicitly tagged at generation; fall back to the top
    // container's direct children for older output.
    var tagged = document.querySelectorAll('[data-screen]');
    var root, screens = [];
    if (tagged.length) {
      root = tagged[0].parentElement;
      for(var i=0;i<tagged.length;i++){ screens.push(tagged[i]); }
    } else {
      root = document.querySelector('[data-ingame-root]') || document.body.firstElementChild;
      if(!root) return;
      for(var j=0;j<root.children.length;j++){ if(root.children[j].nodeType===1) screens.push(root.children[j]); }
    }
    if(!root || !screens.length) return;
    root.setAttribute('data-ingame-root','');

    function nameOf(el){ return (el.getAttribute && el.getAttribute('data-figma-name') || el.className || '').toString().toLowerCase(); }
    function isPopup(el){ return /popup|modal|dialog|彈窗|遮罩/.test(nameOf(el)); }

    var popups=[], mains=[];
    for(var p=0;p<screens.length;p++){ (isPopup(screens[p])?popups:mains).push(screens[p]); }

    // ---- stage = the MAIN screen's box (the game viewport) ----
    // Sizing to the main screen (not the largest of all) means a tall popup can't
    // stretch the page into a long black strip — popups are clipped to the stage.
    // getComputedStyle returns the specified size even for display:none screens, so
    // this never depends on paint timing. Measure the reference BEFORE tagging.
    var win = root.ownerDocument.defaultView;
    function sizeOf(el, prop){
      var v = parseFloat((win.getComputedStyle(el)[prop]) || '');
      if (!v || isNaN(v)) v = (prop === 'width' ? el.offsetWidth : el.offsetHeight);
      if (!v) { var r = el.getBoundingClientRect(); v = (prop === 'width' ? r.width : r.height); }
      return v || 0;
    }
    var ref = mains[0] || screens[0];
    var W = Math.round(sizeOf(ref, 'width')), H = Math.round(sizeOf(ref, 'height'));
    // Tag every screen and force it to the viewport box so all screens overlap
    // exactly and any taller popup is clipped to the stage.
    for(var m=0;m<screens.length;m++){
      screens[m].setAttribute('data-ingame-screen','');
      if(W) screens[m].style.width = W+'px';
      if(H) screens[m].style.height = H+'px';
    }
    if(W){ root.style.width=W+'px'; root.style.height=H+'px'; }

    // ---- concept synonym groups (first token = canonical concept) ----
    var GROUPS=[
      ['deliver','swap','change','exchange','pay','deliver','交付','兑換'],
      ['record','history','log','result','record','紀錄','記錄','獲獎','結果'],
      ['description','desc','tip','question','help','info','rule','note','說明','注意','規則','問號'],
      ['prize','reward','get','win','prize','獎','領取','大獎','中獎'],
      ['choose','select','choose','選擇']
    ];
    function conceptOf(key){ key=(key||'').toLowerCase(); for(var i=0;i<GROUPS.length;i++){ for(var j=0;j<GROUPS[i].length;j++){ if(key.indexOf(GROUPS[i][j])>=0) return GROUPS[i][0]; } } return null; }
    function keyOf(name){
      name=(name||'').toLowerCase().trim();
      while(/^(img[_-]?)?(btn|button)[_-]/.test(name)) name=name.replace(/^(img[_-]?)?(btn|button)[_-]/,'');
      name=name.replace(/^popup[_]*(main[_]*)?/,'').replace(/^popup[_-]*/,'');
      return name;
    }

    function popupFor(key){
      if(!key) return null;
      for(var i=0;i<popups.length;i++){ var pk=keyOf(nameOf(popups[i])); if(pk && (pk.indexOf(key)>=0 || key.indexOf(pk)>=0)) return popups[i]; }
      var c=conceptOf(key);
      if(c){ for(var k=0;k<popups.length;k++){ if(conceptOf(keyOf(nameOf(popups[k])))===c) return popups[k]; } }
      return null;
    }

    // Each popup frame is a FULL-SCREEN design that already bakes in the game
    // background (every "popup__main__*" frame is the whole screen WITH the popup,
    // not just the dialog). So while a popup is open the main screen MUST be hidden
    // — otherwise the two full-screen layers overlap exactly and every shared
    // element (counters like 000000, backgrounds, text) renders twice, producing
    // the ghosted/duplicated text. Restore the main only once no popup is open.
    function anyPopupOpen(){ for(var i=0;i<popups.length;i++){ if(popups[i].classList.contains('is-active')) return true; } return false; }
    function hideMains(){ for(var i=0;i<mains.length;i++) mains[i].classList.remove('is-active'); }
    function showMain(){ var m = mains[0] || screens[0]; if(m) m.classList.add('is-active'); }
    function closeAll(){ for(var i=0;i<popups.length;i++) popups[i].classList.remove('is-active'); showMain(); }
    function closePopup(pop){ if(pop) pop.classList.remove('is-active'); if(!anyPopupOpen()) showMain(); }
    function openPopup(pop){ if(!pop) return; for(var i=0;i<popups.length;i++) popups[i].classList.remove('is-active'); hideMains(); pop.classList.add('is-active'); }

    // ---- initial state: first main visible, popups hidden ----
    for(var a=0;a<screens.length;a++) screens[a].classList.remove('is-active');
    (mains[0]||screens[0]).classList.add('is-active');

    // ---- wire every interactive control across all screens ----
    function wire(scr){
      var ctrls=scr.querySelectorAll('button,a,input,[data-figma-name^="btn"],[data-figma-name*="_btn"],[class*="btn_"],[class*="btn-"]');
      for(var b=0;b<ctrls.length;b++){ (function(btn){
        var raw=nameOf(btn); var key=keyOf(raw);
        btn.setAttribute('data-ingame-hotspot','');
        var isClose=/close|cancel|return|back|dismiss|取消|關閉|返回/.test(raw) || /^(close|cancel|x|back)$/.test(key);
        var isConfirm=/confirm|確認|確定|送出|ok\b/.test(raw) || /^(confirm|ok|min|max)$/.test(key);
        btn.addEventListener('click', function(e){
          e.preventDefault(); e.stopPropagation();
          var inPopup=btn.closest ? btn.closest('[data-ingame-screen]') : null;
          if(isClose){ if(inPopup && isPopup(inPopup)) closePopup(inPopup); else closeAll(); return; }
          if(isConfirm){ var pr=popupFor('prize'); if(pr){ openPopup(pr); } else if(inPopup&&isPopup(inPopup)){ closePopup(inPopup); } return; }
          var target=popupFor(key);
          if(target) openPopup(target);
        }, false);
      })(ctrls[b]); }
    }
    for(var w=0;w<screens.length;w++) wire(screens[w]);

    // click on a popup's own dim backdrop (the screen element itself) closes it
    for(var d=0;d<popups.length;d++){ (function(pop){
      pop.addEventListener('click', function(e){ if(e.target===pop) closePopup(pop); }, false);
    })(popups[d]); }

    // ---- scale-to-fit the window (mobile + desktop), CRISP ----
    // Use CSS zoom rather than transform scale: transform composites the
    // already-rendered raster and bilinearly scales it (blurry); zoom changes the
    // used size so the browser re-rasterises text/images at the target size (sharp)
    // at any fit ratio. Centre via flex (zoom affects the layout box, so normal flow
    // centring works and clicks still hit correctly).
    var supportsZoom = (function(){ try { return 'zoom' in document.body.style; } catch(e){ return false; } })();
    document.body.style.minHeight = '100%';
    document.body.style.display = 'flex';
    document.body.style.alignItems = 'flex-start';
    document.body.style.justifyContent = 'center';
    function fit(){
      if(!W||!H) return;
      var vw = win.innerWidth || document.documentElement.clientWidth;
      var vh = win.innerHeight || document.documentElement.clientHeight;
      var sc = Math.min(vw / W, vh / H);
      if (sc > 1) sc = 1;
      if (supportsZoom) {
        // 'none' (not '') so an INLINE override beats any leftover transform RULE in
        // the exported CSS — getModifiedCode bakes the editor's per-screen focus
        // translate (e.g. translate(0,-3552px) for a popup) into the .root rule, which
        // an empty inline value would expose and shove the whole page off-screen (black).
        root.style.transform = 'none';
        root.style.position = 'relative';
        root.style.zoom = sc;
      } else {
        // Fallback for engines without CSS zoom: centred translate+scale.
        root.style.position = 'absolute';
        var tx = Math.max(0, (vw - W * sc) / 2), ty = Math.max(0, (vh - H * sc) / 2);
        root.style.transformOrigin = 'top left';
        root.style.transform = 'translate(' + tx + 'px,' + ty + 'px) scale(' + sc + ')';
      }
    }
    window.addEventListener('resize', fit);
    if (win.addEventListener) win.addEventListener('orientationchange', fit);
    fit();
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',run); else run();
})();
<\/script>`;

  return css + '\n' + js;
}
