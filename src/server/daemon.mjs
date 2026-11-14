// @ts-check
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { DIR_NAME, PKG_ROOT, readJson, writeJson } from '../util.mjs';
import { rootHash } from './server.mjs';

const infoPath = (/** @type {string} */ root) => path.join(root, DIR_NAME, '.server.json');
const logPath = (/** @type {string} */ root) => path.join(root, DIR_NAME, '.server.log');

/** @param {string} url @param {number} ms @returns {Promise<any>} parsed JSON, or null when unreachable */
async function getJson(url, ms) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

/**
 * The viewer server already running for this project, if any.
 * A server is only trusted when it answers /api/ping for the same root.
 * @param {string} root
 * @returns {Promise<{pid: number, port: number, url: string} | null>}
 */
export async function findRunning(root) {
  const info = readJson(infoPath(root));
  if (!info.ok || !Number.isInteger(info.value?.port)) return null;
  const ping = await getJson(`http://127.0.0.1:${info.value.port}/api/ping`, 800);
  if (ping && ping.tool === 'redesign' && ping.root === rootHash(root)) {
    return { pid: ping.pid, port: info.value.port, url: `http://127.0.0.1:${info.value.port}/` };
  }
  try {
    fs.unlinkSync(infoPath(root));
  } catch {
    /* already gone */
  }
  return null;
}

/** Called by `serve` once it is listening. */
export function recordServer(/** @type {string} */ root, /** @type {number} */ port) {
  writeJson(infoPath(root), { pid: process.pid, port, startedAt: new Date().toISOString() });
}

export function forgetServer(/** @type {string} */ root) {
  try {
    const info = readJson(infoPath(root));
    if (info.ok && info.value?.pid === process.pid) fs.unlinkSync(infoPath(root));
  } catch {
    /* nothing to clean */
  }
}

/**
 * Start the viewer in the background and wait until it answers.
 * @param {string} root
 * @param {{port?: number, studio?: boolean}} [opts]   studio: run as the taste-dictionary manager
 */
export async function startDetached(root, opts = {}) {
  fs.mkdirSync(path.join(root, DIR_NAME), { recursive: true });
  const log = fs.openSync(logPath(root), 'a');
  const args = [path.join(PKG_ROOT, 'bin', 'redesign'), 'serve', '--root', root, '--daemon'];
  if (opts.studio) args.push('--studio');
  if (opts.port != null) args.push('--port', String(opts.port));
  const child = spawn(process.execPath, args, { detached: true, stdio: ['ignore', log, log], windowsHide: true });
  child.unref();
  fs.closeSync(log);
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 100));
    const running = await findRunning(root);
    if (running) return running;
  }
  throw new Error(`the viewer did not start; see ${DIR_NAME}/.server.log`);
}

/** Stop this project's background viewer. Returns false when none was running. */
export async function stopServer(/** @type {string} */ root) {
  const running = await findRunning(root);
  if (!running) return false;
  try {
    process.kill(running.pid, 'SIGTERM');
  } catch {
    return false;
  }
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 100));
    if (!(await getJson(`${running.url}api/ping`, 300))) break;
  }
  try {
    fs.unlinkSync(infoPath(root));
  } catch {
    /* removed by the server itself */
  }
  return true;
}

/** Open a URL in the default browser. Returns false when that is not possible here. */
export function openBrowser(/** @type {string} */ url) {
  if (process.env.REDESIGN_NO_BROWSER || process.env.CI) return false;
  /** @type {[string, string[]]} */
  let cmd;
  if (process.platform === 'darwin') cmd = ['open', [url]];
  else if (process.platform === 'win32') cmd = ['cmd', ['/c', 'start', '""', url]];
  else {
    if (!process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) return false;
    cmd = ['xdg-open', [url]];
  }
  try {
    const child = spawn(cmd[0], cmd[1], { detached: true, stdio: 'ignore' });
    child.on('error', () => {});
    child.unref();
    return true;
  } catch {
    return false;
  }
}
