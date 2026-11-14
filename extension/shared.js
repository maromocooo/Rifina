// Shared by the popup, the options page and the service worker.
// Everything the extension sends goes to the redesign server on this computer
// (127.0.0.1); nothing leaves the machine.

export const PLATFORMS = ['any', 'ios', 'android', 'mobile', 'web', 'desktop', 'image'];
export const DEFAULT_PORT = 4777;

export const msg = (key, ...args) => chrome.i18n.getMessage(key, args.map(String)) || key;

/** Fill in the text of elements marked with data-i18n / data-i18n-placeholder. */
export function localize(root = document) {
  for (const el of root.querySelectorAll('[data-i18n]')) el.textContent = msg(el.dataset.i18n);
  for (const el of root.querySelectorAll('[data-i18n-placeholder]')) el.placeholder = msg(el.dataset.i18nPlaceholder);
  document.documentElement.lang = chrome.i18n.getUILanguage();
}

export async function settings() {
  const s = await chrome.storage.local.get(['port', 'code']);
  const port = Number(s.port);
  return { port: Number.isInteger(port) && port > 0 && port < 65536 ? port : DEFAULT_PORT, code: typeof s.code === 'string' ? s.code : '' };
}

export const address = (port) => `http://127.0.0.1:${port}`;

/**
 * One request to the local redesign server.
 * @returns {Promise<{ok: boolean, status?: number, body?: any, offline?: boolean}>}
 */
export async function call(body, { port, code }, timeoutMs = 20000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${address(port)}/api/taste`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Redesign-Token': code },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    let json = {};
    try {
      json = await res.json();
    } catch {
      /* not JSON: something else is listening on that port */
    }
    return { ok: res.ok && json.ok === true, status: res.status, body: json };
  } catch {
    return { ok: false, offline: true };
  } finally {
    clearTimeout(timer);
  }
}

/** 'ready' | 'offline' (nothing answers) | 'unpaired' (no code yet, or the wrong one) */
export async function status() {
  const s = await settings();
  const res = await call({ action: 'hello' }, s, 2500);
  if (res.ok) return { state: 'ready', version: res.body.version, ...s };
  if (res.offline || (res.status !== 403 && res.body?.tool !== 'redesign')) return { state: 'offline', ...s };
  return { state: 'unpaired', ...s };
}

// Entries that could not be delivered yet wait in the extension's own storage.
export async function waiting() {
  const { queue } = await chrome.storage.local.get('queue');
  return Array.isArray(queue) ? queue : [];
}

async function setWaiting(queue) {
  await chrome.storage.local.set({ queue });
  await chrome.action.setBadgeBackgroundColor({ color: '#51606e' });
  await chrome.action.setBadgeText({ text: queue.length ? String(queue.length) : '' });
}

/**
 * Save one entry: straight to the dictionary when redesign answers, otherwise
 * into the waiting list. A rejected entry (400) is reported, not kept.
 * @returns {Promise<{saved?: true, queued?: 'offline' | 'unpaired', error?: string}>}
 */
export async function save(entry) {
  const s = await settings();
  const res = s.code ? await call({ action: 'add', ...entry }, s) : { ok: false, status: 403 };
  if (res.ok) return { saved: true };
  if (res.offline || res.status === 403) {
    await setWaiting([...(await waiting()), entry]);
    return { queued: res.offline ? 'offline' : 'unpaired' };
  }
  return { error: res.body?.error || `HTTP ${res.status}` };
}

let flushing = null;
/** Try to deliver what is waiting. Stops at the first entry the server cannot take right now. */
export function flush() {
  flushing ??= (async () => {
    try {
      const s = await settings();
      let sent = 0;
      if (s.code) {
        for (let queue = await waiting(); queue.length; queue = await waiting()) {
          const res = await call({ action: 'add', ...queue[0] }, s);
          if (res.offline || res.status === 403) break;
          // delivered, or refused for good (a bad entry would otherwise block the rest forever)
          if (res.ok) sent++;
          await setWaiting(queue.slice(1));
        }
      }
      return { sent, left: (await waiting()).length };
    } finally {
      flushing = null;
    }
  })();
  return flushing;
}

export async function discardWaiting() {
  await setWaiting([]);
}
