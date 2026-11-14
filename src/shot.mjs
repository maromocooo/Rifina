// @ts-check
/**
 * Pictures of mockups, so a design can be reviewed by eye (`redesign shot`).
 *
 * Uses a Chromium-family browser that is already installed, in headless mode:
 * the tool itself stays free of dependencies. The browser only ever loads the
 * local viewer's screen pages, which are served without scripts or network
 * access.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const MAC_APPS = [
  'Google Chrome.app/Contents/MacOS/Google Chrome',
  'Chromium.app/Contents/MacOS/Chromium',
  'Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  'Brave Browser.app/Contents/MacOS/Brave Browser',
  'Vivaldi.app/Contents/MacOS/Vivaldi',
  'Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary',
];
const WINDOWS_APPS = ['Google\\Chrome\\Application\\chrome.exe', 'Microsoft\\Edge\\Application\\msedge.exe', 'BraveSoftware\\Brave-Browser\\Application\\brave.exe', 'Chromium\\Application\\chrome.exe'];
const PATH_NAMES = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'microsoft-edge-stable', 'brave-browser', 'chrome'];

const isFile = (/** @type {string} */ p) => {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
};

/**
 * Locate a browser that can take headless screenshots.
 * `REDESIGN_BROWSER` (or `CHROME_PATH`) names one explicitly.
 * @param {{env?: NodeJS.ProcessEnv, platform?: string, home?: string}} [opts]
 * @returns {{path: string, error?: undefined} | {path?: undefined, error: string}}
 */
export function findBrowser(opts = {}) {
  const env = opts.env ?? process.env;
  const platform = opts.platform ?? process.platform;
  const home = opts.home ?? os.homedir();
  const explicit = env.REDESIGN_BROWSER || env.CHROME_PATH;
  if (explicit) return isFile(explicit) ? { path: explicit } : { error: `REDESIGN_BROWSER points to ${explicit}, which is not a file` };

  /** @type {string[]} */
  const candidates = [];
  if (platform === 'darwin') {
    for (const base of ['/Applications', path.join(home, 'Applications')]) for (const app of MAC_APPS) candidates.push(path.join(base, app));
  } else if (platform === 'win32') {
    for (const base of [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA]) if (base) for (const app of WINDOWS_APPS) candidates.push(path.join(base, app));
  }
  const exts = platform === 'win32' ? ['.exe'] : [''];
  for (const dir of (env.PATH ?? '').split(path.delimiter).filter(Boolean)) for (const name of PATH_NAMES) for (const ext of exts) candidates.push(path.join(dir, name + ext));

  const found = candidates.find(isFile);
  if (found) return { path: found };
  return { error: 'no Chrome, Edge, Brave or Chromium was found on this machine. Install one, or set REDESIGN_BROWSER to the browser\'s executable' };
}

/**
 * Take one screenshot per job, a few at a time.
 * @param {string} browser
 * @param {{url: string, out: string}[]} jobs
 * @param {{width: number, height: number, scale?: number, timeoutMs?: number, concurrency?: number}} opts
 * @returns {Promise<{out: string, ok: boolean, error?: string}[]>}
 */
export async function capture(browser, jobs, opts) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'redesign-shot-'));
  /** @type {{out: string, ok: boolean, error?: string}[]} */
  const results = new Array(jobs.length);
  let next = 0;
  const worker = async (/** @type {number} */ n) => {
    // each worker gets a profile of its own: the user's browser may be running, and two instances cannot share one
    const profile = path.join(tmp, `profile-${n}`);
    for (let i = next++; i < jobs.length; i = next++) results[i] = await shoot(browser, jobs[i], profile, opts);
  };
  try {
    await Promise.all(Array.from({ length: Math.min(opts.concurrency ?? 4, jobs.length) }, (_, n) => worker(n)));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 });
  }
  return results;
}

/**
 * @param {string} browser
 * @param {{url: string, out: string}} job
 * @param {string} profile
 * @param {{width: number, height: number, scale?: number, timeoutMs?: number}} opts
 * @returns {Promise<{out: string, ok: boolean, error?: string}>}
 */
function shoot(browser, job, profile, opts) {
  fs.mkdirSync(path.dirname(job.out), { recursive: true });
  fs.rmSync(job.out, { force: true });
  const args = [
    '--headless',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-default-apps',
    '--disable-sync',
    '--disable-dev-shm-usage',
    '--mute-audio',
    // a throwaway profile must not ask for the system keychain or a keyring
    '--use-mock-keychain',
    '--password-store=basic',
    '--force-color-profile=srgb',
    `--user-data-dir=${profile}`,
    `--window-size=${opts.width},${opts.height}`,
    `--force-device-scale-factor=${opts.scale ?? 1}`,
    `--screenshot=${job.out}`,
  ];
  // Chromium refuses to start its sandbox as root on Linux (containers, CI)
  if (process.platform === 'linux' && process.getuid?.() === 0) args.push('--no-sandbox');
  args.push(job.url);

  return new Promise((resolve) => {
    let stderr = '';
    let settled = false;
    const done = (/** @type {string | null} */ error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const ok = !error && fs.existsSync(job.out);
      resolve(ok ? { out: job.out, ok } : { out: job.out, ok: false, error: error ?? lastLine(stderr) ?? 'the browser wrote no picture' });
    };
    const child = spawn(browser, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      done('the browser did not finish in time');
    }, opts.timeoutMs ?? 30000);
    child.stderr.on('data', (d) => {
      if (stderr.length < 8192) stderr += d;
    });
    child.on('error', (e) => done(e.message));
    child.on('close', () => done(null));
  });
}

function lastLine(/** @type {string} */ text) {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  return lines.length ? lines[lines.length - 1].slice(0, 200) : null;
}
