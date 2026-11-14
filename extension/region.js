// Injected into the page when "Select an area" is chosen: drag a rectangle,
// then the service worker pictures the tab and the form opens in its own window.
(() => {
  if (window.__redesignRegion) return;
  window.__redesignRegion = true;

  const overlay = document.createElement('div');
  overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483647;cursor:crosshair;background:rgba(15,20,25,.28);user-select:none;';
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;display:none;border:2px solid #fff;box-shadow:0 0 0 1px #17212b,0 0 0 9999px rgba(15,20,25,.28);background:transparent;pointer-events:none;';
  const hint = document.createElement('div');
  hint.textContent = chrome.i18n.getMessage('regionHint');
  hint.style.cssText = 'position:fixed;left:50%;top:16px;transform:translateX(-50%);padding:8px 14px;border-radius:8px;background:#17212b;color:#fff;font:500 14px/1.3 system-ui,sans-serif;pointer-events:none;';
  overlay.append(box, hint);

  let start = null;
  const rectOf = (ev) => {
    const x = Math.min(start.x, ev.clientX);
    const y = Math.min(start.y, ev.clientY);
    return { x, y, w: Math.abs(ev.clientX - start.x), h: Math.abs(ev.clientY - start.y) };
  };
  const close = () => {
    overlay.remove();
    window.removeEventListener('keydown', onKey, true);
    window.__redesignRegion = false;
  };
  const onKey = (ev) => {
    if (ev.key !== 'Escape') return;
    ev.preventDefault();
    ev.stopPropagation();
    close();
  };

  overlay.addEventListener('mousedown', (ev) => {
    ev.preventDefault();
    start = { x: ev.clientX, y: ev.clientY };
    overlay.style.background = 'transparent';
    box.style.display = 'block';
    Object.assign(box.style, { left: `${start.x}px`, top: `${start.y}px`, width: '0px', height: '0px' });
  });
  overlay.addEventListener('mousemove', (ev) => {
    if (!start) return;
    const r = rectOf(ev);
    Object.assign(box.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
  });
  overlay.addEventListener('mouseup', (ev) => {
    if (!start) return;
    const rect = rectOf(ev);
    start = null;
    close();
    if (rect.w < 8 || rect.h < 8) return;
    // two frames, so the overlay is really off the screen before the picture is taken
    requestAnimationFrame(() => requestAnimationFrame(() => chrome.runtime.sendMessage({ type: 'region-done', rect, viewport: { w: window.innerWidth, h: window.innerHeight }, title: document.title, url: location.href })));
  });

  window.addEventListener('keydown', onKey, true);
  document.documentElement.append(overlay);
})();
