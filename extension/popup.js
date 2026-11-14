import { PLATFORMS, address, flush, localize, msg, save, settings, status, waiting } from './shared.js';

const $ = (id) => document.getElementById(id);
const pending = new URLSearchParams(location.search).has('pending');
const state = { list: 'avoid', platforms: new Set(['web']), weight: 2, image: '', source: '' };

function seg(el, options, current, pick) {
  el.replaceChildren(
    ...options.map(([value, label]) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.className = value === current ? 'is-active' : '';
      b.setAttribute('aria-pressed', String(value === current));
      b.addEventListener('click', () => pick(value));
      return b;
    }),
  );
}

function draw() {
  seg($('list'), [['avoid', msg('listAvoid')], ['like', msg('listLike')]], state.list, (v) => ((state.list = v), draw()));
  seg($('weight'), [1, 2, 3, 4, 5].map((n) => [n, String(n)]), state.weight, (v) => ((state.weight = v), draw()));
  $('weight-field').hidden = state.list !== 'avoid';
  $('platforms').replaceChildren(
    ...PLATFORMS.map((p) => {
      const b = document.createElement('button');
      b.textContent = msg(`platform_${p}`);
      b.className = state.platforms.has(p) ? 'chip is-active' : 'chip';
      b.setAttribute('aria-pressed', String(state.platforms.has(p)));
      b.addEventListener('click', () => {
        // "any" stands alone; an empty choice falls back to it
        if (p === 'any') state.platforms = new Set(['any']);
        else {
          state.platforms.delete('any');
          if (state.platforms.has(p)) state.platforms.delete(p);
          else state.platforms.add(p);
          if (!state.platforms.size) state.platforms.add('any');
        }
        draw();
      });
      return b;
    }),
  );
}

function say(text, kind = '') {
  $('message').textContent = text;
  $('message').className = kind;
  $('message').hidden = !text;
}

/**
 * Crop a capture to the selected area and scale it down to a size a dictionary can afford.
 * `rect` is in the page's CSS pixels; the picture's own size over the viewport's gives the scale,
 * whatever the screen density or the zoom level.
 */
async function shrink(dataUrl, rect, viewport) {
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const kx = rect ? img.naturalWidth / viewport.w : 1;
  const ky = rect ? img.naturalHeight / viewport.h : 1;
  const sx = rect ? Math.round(rect.x * kx) : 0;
  const sy = rect ? Math.round(rect.y * ky) : 0;
  const sw = Math.max(1, Math.min(img.naturalWidth - sx, rect ? Math.round(rect.w * kx) : img.naturalWidth));
  const sh = Math.max(1, Math.min(img.naturalHeight - sy, rect ? Math.round(rect.h * ky) : img.naturalHeight));
  const scale = Math.min(1, 1600 / sw);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(sw * scale));
  canvas.height = Math.max(1, Math.round(sh * scale));
  canvas.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.9);
}

/** A picture of the tab. A tab that has not painted yet fails once or twice; pages Chrome protects fail for good. */
async function visibleTab() {
  for (let attempt = 0; ; attempt++) {
    try {
      return await chrome.tabs.captureVisibleTab({ format: 'png' });
    } catch (e) {
      if (attempt === 2) throw e;
      await new Promise((r) => setTimeout(r, 250));
    }
  }
}

async function capture() {
  try {
    if (pending) {
      const { pending: p } = await chrome.storage.session.get('pending');
      await chrome.storage.session.remove('pending');
      if (!p) throw new Error('nothing pending');
      state.image = await shrink(p.image, p.rect, p.viewport);
      return { title: p.title, url: p.url };
    }
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    state.image = await shrink(await visibleTab(), null, null);
    return { title: tab?.title ?? '', url: tab?.url ?? '', tabId: tab?.id };
  } catch {
    return null;
  }
}

async function showStatus() {
  const st = await status();
  const n = (await waiting()).length;
  $('status').className = `is-${st.state}`;
  $('status').textContent = n ? msg('waiting', n) : msg(st.state === 'ready' ? 'statusReady' : st.state === 'offline' ? 'statusOffline' : 'statusUnpaired');
  $('send').hidden = !(n && st.state === 'ready');
  return st;
}

async function main() {
  localize();
  document.body.classList.toggle('is-window', pending);
  const prefs = (await chrome.storage.local.get('prefs')).prefs;
  if (prefs?.list === 'like') state.list = 'like';
  if (Array.isArray(prefs?.platforms) && prefs.platforms.length) state.platforms = new Set(prefs.platforms.filter((p) => PLATFORMS.includes(p)));
  if (!state.platforms.size) state.platforms.add('web');
  draw();

  const page = await capture();
  if (page) {
    $('preview').src = state.image;
    $('title').value = page.title.trim().slice(0, 80);
    state.source = /^https?:/.test(page.url) ? page.url : '';
  } else {
    $('preview').hidden = true;
    $('shot-error').hidden = false;
    $('shot-error').textContent = msg('captureFailed');
    $('save').disabled = true;
  }
  $('region').hidden = pending || !page?.tabId;
  $('region').addEventListener('click', async () => {
    try {
      await chrome.scripting.executeScript({ target: { tabId: page.tabId }, files: ['region.js'] });
      window.close();
    } catch {
      say(msg('captureFailed'), 'is-bad');
    }
  });

  $('save').addEventListener('click', async () => {
    const title = $('title').value.trim();
    if (!title) {
      say(msg('needTitle'), 'is-bad');
      $('title').focus();
      return;
    }
    $('save').disabled = true;
    $('save').textContent = msg('saving');
    await chrome.storage.local.set({ prefs: { list: state.list, platforms: [...state.platforms] } });
    const res = await save({
      list: state.list,
      title,
      note: $('note').value.trim(),
      platforms: [...state.platforms],
      tags: $('tags').value.split(/[,\s、#]+/).map((x) => x.trim()).filter(Boolean),
      ...(state.list === 'avoid' ? { weight: state.weight } : {}),
      source: state.source,
      images: [{ name: 'capture.jpg', data: state.image }],
    });
    $('save').textContent = msg('save');
    if (res.error) {
      $('save').disabled = false;
      return say(res.error, 'is-bad');
    }
    say(res.saved ? msg('saved') : msg(res.queued === 'offline' ? 'queuedOffline' : 'queuedUnpaired'), res.saved ? 'is-good' : '');
    await showStatus();
    if (res.saved) setTimeout(() => window.close(), 900);
  });

  $('send').addEventListener('click', async () => {
    $('send').disabled = true;
    await flush();
    $('send').disabled = false;
    await showStatus();
  });
  $('options').addEventListener('click', () => chrome.runtime.openOptionsPage());
  $('open').addEventListener('click', async () => chrome.tabs.create({ url: `${address((await settings()).port)}/#/taste` }));

  // whatever is waiting goes out as soon as redesign answers
  if ((await showStatus()).state === 'ready' && (await waiting()).length) {
    await flush();
    await showStatus();
  }
}

main();
