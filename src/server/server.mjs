// @ts-check
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DIR_NAME, PKG_ROOT, pkg, isDir } from '../util.mjs';
import { loadProject } from '../core/project.mjs';
import { buildState } from '../core/state.mjs';
import { composeScreen, SCREEN_CSP } from '../core/compose.mjs';
import { addFeedback, selectProposal, updateFeedback } from '../core/feedback.mjs';
import { KIT_DIR } from '../core/kit.mjs';
import { addEntry, personalDir, removeEntry, setLimit, updateEntry } from '../core/taste.mjs';
import { codeMatches, pairingCode } from '../core/home.mjs';
import { cancelTranslation, localize, requestTranslation } from '../core/i18n.mjs';

const VIEWER_DIR = path.join(PKG_ROOT, 'viewer');

const MIME = /** @type {Record<string, string>} */ ({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
});

/** What a design directory may serve to its mockups. */
const DESIGN_FILE_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.svg', '.css', '.woff2']);

/** Where the dictionary manager listens unless told otherwise; the browser extension looks here. */
export const STUDIO_PORT = 4777;

/** A request that adds pictures to the dictionary: a few screenshots as base64. */
const TASTE_BODY_BYTES = 64 * 1024 * 1024;

/** Screenshots attached to taste-dictionary entries. */
const TASTE_IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp']);

/** The viewer shell: only same-origin resources, no inline script. */
const VIEWER_CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "frame-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

export function rootHash(/** @type {string} */ root) {
  return crypto.createHash('sha1').update(path.resolve(root)).digest('hex').slice(0, 16);
}

/**
 * Cheap change detector: every file under .redesign with its size and mtime.
 * @param {string} dir
 */
export function fingerprint(dir) {
  const h = crypto.createHash('sha1');
  /** @param {string} d */
  const visit = (d) => {
    /** @type {fs.Dirent[]} */
    let entries;
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : 1));
    for (const e of entries) {
      if (e.name.startsWith('.')) continue; // runtime files (.server.json, .server.log)
      const p = path.join(d, e.name);
      if (e.isDirectory()) visit(p);
      else if (e.isFile()) {
        try {
          const st = fs.statSync(p);
          h.update(`${p}|${st.size}|${st.mtimeMs}\n`);
        } catch {
          /* file vanished between readdir and stat */
        }
      }
    }
  };
  visit(dir);
  return h.digest('hex');
}

/**
 * Start the local viewer server.
 * `studio` runs it as the taste-dictionary manager: no project, only the personal dictionary.
 * @param {{root: string, port?: number, host?: string, idleMs?: number, onIdle?: () => void, quiet?: boolean, studio?: boolean}} opts
 * @returns {Promise<{port: number, url: string, close: () => Promise<void>, server: http.Server}>}
 */
export async function startServer(opts) {
  const root = path.resolve(opts.root);
  const dir = path.join(root, DIR_NAME);
  const host = opts.host ?? '127.0.0.1';
  const tasteDir = personalDir();
  /** @type {Set<http.ServerResponse>} */
  const clients = new Set();
  let lastPrint = '';
  /** @type {import('../core/project.mjs').Project | null} */
  let cached = null;
  let lastActivity = Date.now();
  let port = 0;

  const project = () => {
    // the personal taste dictionary lives outside the project; changes there count too
    const fp = `${isDir(dir) ? fingerprint(dir) : 'none'}-${isDir(tasteDir) && tasteDir !== path.join(dir, 'taste') ? fingerprint(tasteDir) : 'none'}`;
    if (!cached || fp !== lastPrint) {
      cached = loadProject(root);
      lastPrint = fp;
    }
    return cached;
  };

  /** The version is the directory fingerprint, so any file change is visible. */
  const version = () => {
    project();
    return crypto.createHash('sha1').update(lastPrint).digest('hex').slice(0, 12);
  };

  /**
   * State for the viewer, in the language it asks for. Without a translation
   * into that language the content comes as it was written.
   * @param {string | null} [lang]
   */
  const state = (lang) => {
    const pr = lang ? localize(project(), lang) : project();
    return { ...buildState(pr), studio: opts.studio === true, version: version() };
  };

  /** @param {http.ServerResponse} res @param {number} status @param {string | Buffer} body @param {Record<string, string>} [headers] */
  const send = (res, status, body, headers = {}) => {
    res.writeHead(status, {
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cross-Origin-Resource-Policy': 'same-origin',
      ...headers,
    });
    res.end(body);
  };
  /** @param {http.ServerResponse} res @param {number} status @param {unknown} value @param {Record<string, string>} [headers] */
  const json = (res, status, value, headers = {}) => send(res, status, JSON.stringify(value), { 'Content-Type': MIME['.json'], ...headers });

  /** @param {http.ServerResponse} res @param {string} base @param {string} relPath @param {Record<string, string>} [headers] */
  const sendFile = (res, base, relPath, headers = {}) => {
    const abs = path.resolve(base, relPath);
    const r = path.relative(base, abs);
    if (r.startsWith('..') || path.isAbsolute(r)) return send(res, 403, 'Forbidden');
    let real;
    try {
      real = fs.realpathSync(abs);
      const realBase = fs.realpathSync(base);
      const rr = path.relative(realBase, real);
      if (rr.startsWith('..') || path.isAbsolute(rr)) return send(res, 403, 'Forbidden');
      if (!fs.statSync(real).isFile()) return send(res, 404, 'Not found');
    } catch {
      return send(res, 404, 'Not found');
    }
    const type = MIME[path.extname(real).toLowerCase()];
    if (!type) return send(res, 415, 'Unsupported file type');
    send(res, 200, fs.readFileSync(real), { 'Content-Type': type, ...headers });
  };

  const server = http.createServer((req, res) => {
    lastActivity = Date.now();
    try {
      // DNS-rebinding guard: only answer requests addressed to this loopback origin.
      const hostHeader = String(req.headers.host ?? '').toLowerCase();
      const allowedHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`]);
      if (!allowedHosts.has(hostHeader)) return send(res, 403, 'Forbidden host');

      /** @type {string} */
      let p;
      /** @type {string | null} */
      let lang;
      try {
        const url = new URL(req.url ?? '/', `http://${hostHeader}`);
        p = decodeURIComponent(url.pathname);
        lang = url.searchParams.get('lang');
      } catch {
        return send(res, 400, 'Bad request');
      }

      // CSRF guard for everything that writes: a custom header (which forces a preflight
      // we never grant to web pages) and, when the browser sends one, a same-origin Origin.
      const origin = req.headers.origin;
      const ownPage = req.headers['x-redesign'] === '1' && (!origin || allowedHosts.has(origin.replace(/^https?:\/\//, '').toLowerCase()));
      // The browser extension is a different origin. It may add to the dictionary, and only
      // with the pairing code the user copied from this viewer.
      const extensionOrigin = typeof origin === 'string' && /^chrome-extension:\/\/[a-p]{32}$/.test(origin) ? origin : null;
      const cors = extensionOrigin ? { 'Access-Control-Allow-Origin': extensionOrigin, Vary: 'Origin' } : undefined;

      if (req.method === 'OPTIONS') {
        if (p !== '/api/taste' || !extensionOrigin) return send(res, 403, 'Forbidden');
        return send(res, 204, '', {
          ...cors,
          'Access-Control-Allow-Methods': 'POST',
          'Access-Control-Allow-Headers': 'content-type, x-redesign-token',
          'Access-Control-Max-Age': '600',
          ...(req.headers['access-control-request-private-network'] ? { 'Access-Control-Allow-Private-Network': 'true' } : {}),
        });
      }
      if (req.method === 'POST') {
        if (p === '/api/taste') {
          const paired = !ownPage && (!origin || extensionOrigin) && codeMatches(req.headers['x-redesign-token']);
          if (!ownPage && !paired) return json(res, 403, { error: 'pairing' }, cors);
          return readBody(req, res, (body) => handleTaste(res, body, paired ? 'extension' : 'page', cors), TASTE_BODY_BYTES);
        }
        if (!ownPage) return send(res, 403, 'Forbidden');
        if (p === '/api/feedback') return readBody(req, res, (body) => handleFeedback(res, body));
        if (p === '/api/translate') return readBody(req, res, (body) => handleTranslate(res, body));
        return send(res, 404, 'Not found');
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed', { Allow: 'GET, HEAD, POST' });

      if (p === '/' || p === '/index.html') {
        return sendFile(res, VIEWER_DIR, 'index.html', { 'Content-Security-Policy': VIEWER_CSP });
      }
      if (p.startsWith('/assets/')) return sendFile(res, VIEWER_DIR, p.slice('/assets/'.length));
      if (p.startsWith('/_kit/')) return sendFile(res, KIT_DIR, p.slice('/_kit/'.length));

      if (p === '/api/ping') return json(res, 200, { ok: true, tool: 'redesign', version: pkg().version, root: rootHash(root), pid: process.pid, studio: opts.studio === true });
      if (p === '/api/taste/pairing') {
        // what the "connect the extension" panel shows; this viewer's own pages only
        if (!ownPage) return send(res, 403, 'Forbidden');
        return json(res, 200, { code: pairingCode({ create: true }), address: `http://127.0.0.1:${port}`, extension: path.join(PKG_ROOT, 'extension') });
      }
      if (p === '/api/state') return json(res, 200, state(lang));
      if (p === '/api/events') return openEvents(res);

      const sm = /^\/screen\/([a-z0-9-]+)\/([a-z0-9-]+)$/.exec(p);
      if (sm) {
        const pr = lang ? localize(project(), lang) : project();
        const design = sm[1] === 'current' ? pr.current : pr.proposals.find((d) => d.id === sm[1]);
        const screen = design?.screens.find((s) => s.id === sm[2]);
        if (!design || !screen) return send(res, 404, 'Unknown screen');
        return send(res, 200, composeScreen(pr, design, screen), { 'Content-Type': MIME['.html'], 'Content-Security-Policy': SCREEN_CSP });
      }

      // screenshots of taste-dictionary entries: only files an entry actually lists
      const tm = /^\/taste\/(personal|project)\/(avoid|like)\/([^/]+)$/.exec(p);
      if (tm) {
        const entry = project().taste.entries.find((e) => e.scope === tm[1] && e.list === tm[2] && e.images.some((i) => i.name === tm[3]));
        if (!entry || !TASTE_IMAGE_EXT.has(path.extname(tm[3]).toLowerCase())) return send(res, 404, 'Not found');
        return sendFile(res, path.dirname(entry.file), tm[3], { 'Content-Security-Policy': "default-src 'none'" });
      }

      if (p.startsWith(`/file/${DIR_NAME}/`)) {
        const relPath = p.slice(`/file/${DIR_NAME}/`.length);
        if (relPath.split('/').some((seg) => seg.startsWith('.'))) return send(res, 403, 'Forbidden');
        if (!DESIGN_FILE_EXT.has(path.extname(relPath).toLowerCase())) return send(res, 415, 'Unsupported file type');
        return sendFile(res, dir, relPath, { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:" });
      }
      return send(res, 404, 'Not found');
    } catch (e) {
      if (!opts.quiet) process.stderr.write(`redesign server: ${/** @type {Error} */ (e).stack}\n`);
      if (!res.headersSent) send(res, 500, 'Internal error');
      else res.end();
    }
  });

  /** @param {http.ServerResponse} res */
  function openEvents(res) {
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write(`event: hello\ndata: ${JSON.stringify({ version: version() })}\n\n`);
    clients.add(res);
    res.on('close', () => clients.delete(res));
  }

  /** @param {http.IncomingMessage} req @param {http.ServerResponse} res @param {(body: any) => void} done @param {number} [limit] */
  function readBody(req, res, done, limit = 64 * 1024) {
    /** @type {Buffer[]} */
    const chunks = [];
    let size = 0;
    req.on('data', (ch) => {
      size += ch.length;
      if (size > limit) {
        send(res, 413, 'Body too large');
        req.destroy();
      } else chunks.push(ch);
    });
    req.on('end', () => {
      if (res.writableEnded) return;
      try {
        done(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        send(res, 400, 'Invalid JSON');
      }
    });
  }

  /** @param {http.ServerResponse} res @param {any} body */
  function handleFeedback(res, body) {
    if (!isDir(dir)) return json(res, 409, { error: `${DIR_NAME}/ does not exist yet` });
    const pr = project();
    const designIds = new Set(['current', ...pr.proposals.map((d) => d.id)]);
    try {
      if (body.action === 'add') {
        if (!designIds.has(body.design)) return json(res, 400, { error: 'unknown design' });
        addFeedback(root, { design: body.design, screen: typeof body.screen === 'string' ? body.screen : null, text: body.text });
      } else if (body.action === 'select') {
        if (body.design != null && !pr.proposals.some((d) => d.id === body.design)) return json(res, 400, { error: 'unknown proposal' });
        selectProposal(root, body.design ?? null);
      } else if (body.action === 'remove' || body.action === 'reopen') {
        updateFeedback(root, String(body.id), body.action);
      } else return json(res, 400, { error: 'unknown action' });
    } catch (e) {
      return json(res, 400, { error: /** @type {Error} */ (e).message });
    }
    lastPrint = ''; // force a reload
    const next = state();
    knownVersion = next.version;
    broadcast(next.version);
    json(res, 200, { ok: true, feedback: next.feedback, version: next.version });
  }

  /**
   * The user asks for the content in another language, or takes that back.
   * Translating is the agent's work: this only records the wish, as an empty
   * catalog that `redesign status` turns into the agent's next step.
   * @param {http.ServerResponse} res
   * @param {any} body
   */
  function handleTranslate(res, body) {
    const pr = project();
    if (opts.studio || !pr.hasInventory) return json(res, 409, { error: 'there is nothing to translate here yet' });
    const lang = typeof body?.lang === 'string' ? body.lang : '';
    /** @type {{ok: boolean, error?: string}} */
    let result;
    try {
      if (body?.action === 'request') result = requestTranslation(root, pr.translations, lang);
      else if (body?.action === 'cancel') result = cancelTranslation(root, pr.translations, lang);
      else return json(res, 400, { error: 'unknown action' });
    } catch (e) {
      return json(res, 400, { error: /** @type {Error} */ (e).message });
    }
    if (!result.ok) return json(res, 400, { error: result.error });
    lastPrint = ''; // force a reload
    knownVersion = version();
    broadcast(knownVersion);
    json(res, 200, { ok: true, version: knownVersion });
  }

  /**
   * Changes to the taste dictionary, from this viewer's pages or from the paired extension.
   * @param {http.ServerResponse} res
   * @param {any} body
   * @param {'page' | 'extension'} from
   * @param {Record<string, string>} [headers]
   */
  function handleTaste(res, body, from, headers) {
    const reply = (/** @type {number} */ status, /** @type {unknown} */ value) => json(res, status, value, headers);
    const action = typeof body?.action === 'string' ? body.action : '';
    if (action === 'hello') return reply(200, { ok: true, tool: 'redesign', version: pkg().version, entries: project().taste.entries.length });
    if (from === 'extension' && action !== 'add') return reply(403, { error: 'the extension may only add entries' });

    const text = (/** @type {unknown} */ v) => (typeof v === 'string' ? v : undefined);
    const texts = (/** @type {unknown} */ v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : undefined);
    const number = (/** @type {unknown} */ v) => (typeof v === 'number' ? v : undefined);
    const pictures = (/** @type {unknown} */ v) => {
      if (!Array.isArray(v)) return [];
      if (v.length > 8) throw new Error('at most 8 pictures at a time');
      return v.map((x) => ({ name: text(x?.name), data: Buffer.from(String(x?.data ?? '').replace(/^data:[^,]*,/, ''), 'base64') }));
    };
    // the extension and the dictionary manager only ever touch the personal dictionary
    const personalOnly = from === 'extension' || opts.studio === true;
    /** @type {'personal' | 'project' | undefined} */
    const scope = personalOnly ? 'personal' : body.scope === 'project' ? 'project' : body.scope === 'personal' ? 'personal' : undefined;
    if (scope === 'project' && !isDir(dir)) return reply(400, { error: `this directory has no ${DIR_NAME}/ yet, so there is no project dictionary` });

    /** @type {{ok: boolean, error?: string, entry?: {id: string}}} */
    let result;
    try {
      if (action === 'add') {
        result = addEntry(root, { scope: scope ?? 'personal', list: body.list, id: text(body.id), title: text(body.title) ?? '', note: text(body.note), platforms: texts(body.platforms), tags: texts(body.tags), weight: number(body.weight), source: text(body.source), images: pictures(body.images) });
      } else if (action === 'update') {
        result = updateEntry(root, String(body.id ?? ''), { scope, title: text(body.title), note: text(body.note), platforms: texts(body.platforms), tags: texts(body.tags), weight: number(body.weight), source: text(body.source), list: body.list === 'avoid' || body.list === 'like' ? body.list : undefined, addImages: pictures(body.addImages), removeImages: texts(body.removeImages) });
      } else if (action === 'remove') {
        result = removeEntry(root, String(body.id ?? ''), { scope });
      } else if (action === 'limit') {
        result = setLimit(root, Number(body.limit), scope ?? 'personal');
      } else return reply(400, { error: 'unknown action' });
    } catch (e) {
      return reply(400, { error: /** @type {Error} */ (e).message });
    }
    if (!result.ok) return reply(400, { error: result.error });
    lastPrint = ''; // force a reload
    knownVersion = version();
    broadcast(knownVersion);
    reply(200, { ok: true, id: result.entry?.id ?? null, version: knownVersion });
  }

  function broadcast(/** @type {string} */ version) {
    for (const c of clients) c.write(`event: change\ndata: ${JSON.stringify({ version })}\n\n`);
  }

  // Watch by polling: tiny directory, identical behavior on every platform.
  let knownVersion = '';
  let beat = 0;
  const timer = setInterval(() => {
    if (clients.size > 0) {
      const v = version();
      if (v !== knownVersion) {
        if (knownVersion) broadcast(v);
        knownVersion = v;
      }
      if (++beat % 30 === 0) for (const c of clients) c.write(': keep-alive\n\n');
      lastActivity = Date.now();
    } else if (opts.idleMs && Date.now() - lastActivity > opts.idleMs) {
      opts.onIdle?.();
    }
  }, 700);
  timer.unref();

  const tryListen = (/** @type {number} */ candidate) =>
    new Promise((resolve, reject) => {
      const onError = (/** @type {NodeJS.ErrnoException} */ err) => {
        server.off('listening', onListen);
        reject(err);
      };
      const onListen = () => {
        server.off('error', onError);
        resolve(/** @type {import('node:net').AddressInfo} */ (server.address()).port);
      };
      server.once('error', onError);
      server.once('listening', onListen);
      server.listen(candidate, host);
    });

  const wanted = opts.port ?? (opts.studio ? STUDIO_PORT : 4747);
  const candidates = wanted === 0 ? [0] : [...Array.from({ length: 20 }, (_, i) => wanted + i), 0];
  for (const candidate of candidates) {
    try {
      port = /** @type {number} */ (await tryListen(candidate));
      break;
    } catch (e) {
      if (/** @type {NodeJS.ErrnoException} */ (e).code !== 'EADDRINUSE' && /** @type {NodeJS.ErrnoException} */ (e).code !== 'EACCES') throw e;
    }
  }
  if (!port) throw new Error('could not find a free port');

  return {
    port,
    url: `http://127.0.0.1:${port}/`,
    server,
    close: () =>
      new Promise((resolve) => {
        clearInterval(timer);
        for (const c of clients) c.end();
        server.close(() => resolve());
        server.closeAllConnections?.();
      }),
  };
}
