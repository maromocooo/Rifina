// @ts-check
/**
 * What rifina keeps for the user outside any project: `~/.rifina/`.
 * The personal taste dictionary lives there, and so do the dictionary manager's
 * runtime files and the code that pairs the browser extension with this machine.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { DIR_NAME, adoptLegacyDir } from '../util.mjs';

let adopted = false;

/** `RIFINA_HOME` moves it (tests, a synced folder). The `~/.rifina/` of earlier versions is taken over once. */
export function homeDir() {
  const env = process.env.RIFINA_HOME;
  if (env && env.trim()) return path.resolve(env.trim());
  if (!adopted) {
    adopted = true;
    const moved = adoptLegacyDir(os.homedir());
    if (moved) process.stderr.write(`${moved}\n`);
  }
  return path.join(os.homedir(), DIR_NAME);
}

/**
 * The directory the dictionary manager (`rifina taste open`) runs in. It is
 * never a real project: its only job is to give that server a place for its
 * runtime files, so no project directory is touched.
 */
export function studioRoot() {
  return path.join(homeDir(), 'studio');
}

const tokenFile = () => path.join(homeDir(), 'extension-code');

/**
 * The code the browser extension must present to write to the dictionary.
 * Created on first request; never created just by checking a request.
 * @param {{create?: boolean}} [opts]
 * @returns {string | null}
 */
export function pairingCode(opts = {}) {
  try {
    const value = fs.readFileSync(tokenFile(), 'utf8').trim();
    if (/^[0-9a-f]{32}$/.test(value)) return value;
  } catch {
    /* not created yet */
  }
  if (!opts.create) return null;
  const value = crypto.randomBytes(16).toString('hex');
  fs.mkdirSync(homeDir(), { recursive: true });
  fs.writeFileSync(tokenFile(), `${value}\n`, { mode: 0o600 });
  return value;
}

/** Constant-time comparison of a presented code with the stored one. */
export function codeMatches(/** @type {unknown} */ presented) {
  const real = pairingCode();
  if (!real || typeof presented !== 'string' || presented.length !== real.length) return false;
  return crypto.timingSafeEqual(Buffer.from(presented), Buffer.from(real));
}
