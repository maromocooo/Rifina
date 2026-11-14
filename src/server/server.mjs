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
import { personalDir } from '../core/taste.mjs';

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
 * @param {{root: string, port?: number, host?: string, idleMs?: number, onIdle?: () => void, quiet?: boolean}} opts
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

  /** State for the viewer. Its version is the directory fingerprint, so any file change is visible. */
  const state = () => {
    const pr = project();
    return { ...buildState(pr), version: crypto.createHash('sha1').update(lastPrint).digest('hex').slice(0, 12) };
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
  /** @param {http.ServerResponse} res @param {number} status @param {unknown} value */
  const json = (res, status, value) => send(res, status, JSON.stringify(value), { 'Content-Type': MIME['.json'] });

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
      try {
        p = decodeURIComponent(new URL(req.url ?? '/', `http://${hostHeader}`).pathname);
      } catch {
        return send(res, 400, 'Bad request');
      }

      if (req.method === 'POST') {
        // CSRF guard: custom header (forces a preflight we never grant) and same-origin Origin.
        const origin = req.headers.origin;
        if (req.headers['x-redesign'] !== '1' || (origin && !allowedHosts.has(origin.replace(/^https?:\/\//, '').toLowerCase()))) {
          return send(res, 403, 'Forbidden');
        }
        if (p === '/api/feedback') return readBody(req, res, (body) => handleFeedback(res, body));
        return send(res, 404, 'Not found');
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed', { Allow: 'GET, HEAD, POST' });

      if (p === '/' || p === '/index.html') {
        return sendFile(res, VIEWER_DIR, 'index.html', { 'Content-Security-Policy': VIEWER_CSP });
      }
      if (p.startsWith('/assets/')) return sendFile(res, VIEWER_DIR, p.slice('/assets/'.length));
      if (p.startsWith('/_kit/')) return sendFile(res, KIT_DIR, p.slice('/_kit/'.length));

      if (p === '/api/ping') return json(res, 200, { ok: true, tool: 'redesign', version: pkg().version, root: rootHash(root), pid: process.pid });
      if (p === '/api/state') return json(res, 200, state());
      if (p === '/api/events') return openEvents(res);

      const sm = /^\/screen\/([a-z0-9-]+)\/([a-z0-9-]+)$/.exec(p);
      if (sm) {
        const pr = project();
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
    res.write(`event: hello\ndata: ${JSON.stringify({ version: state().version })}\n\n`);
    clients.add(res);
    res.on('close', () => clients.delete(res));
  }

  /** @param {http.IncomingMessage} req @param {http.ServerResponse} res @param {(body: any) => void} done */
  function readBody(req, res, done) {
    /** @type {Buffer[]} */
    const chunks = [];
    let size = 0;
    req.on('data', (ch) => {
      size += ch.length;
      if (size > 64 * 1024) {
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

  function broadcast(/** @type {string} */ version) {
    for (const c of clients) c.write(`event: change\ndata: ${JSON.stringify({ version })}\n\n`);
  }

  // Watch by polling: tiny directory, identical behavior on every platform.
  let knownVersion = '';
  let beat = 0;
  const timer = setInterval(() => {
    if (clients.size > 0) {
      const v = state().version;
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

  const wanted = opts.port ?? 4747;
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
