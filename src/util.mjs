// @ts-check
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PKG_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DIR_NAME = '.rifina';
export const TOOL = 'rifina';
/** The name this tool had before 0.5.0. Its folders are taken over, see `adoptLegacyDir`. */
export const LEGACY_DIR_NAME = '.redesign';

/**
 * Until 0.5.0 this tool was called redesign and kept its files in `.rifina/`.
 * When `<parent>/.rifina/` exists and `<parent>/.rifina/` does not, the old
 * folder is renamed, so a project (or the personal dictionary) carries on as it
 * was. Returns a line to show when it moved something, otherwise null.
 * @param {string} parent
 * @returns {string | null}
 */
export function adoptLegacyDir(parent) {
  const from = path.join(parent, LEGACY_DIR_NAME);
  const to = path.join(parent, DIR_NAME);
  try {
    if (!fs.statSync(from).isDirectory() || fs.existsSync(to)) return null;
    fs.renameSync(from, to);
    return `rifina: moved ${from} to ${to} (redesign is now called rifina)`;
  } catch {
    return null;
  }
}

/** @type {{name: string, version: string, homepage?: string} | null} */
let pkgCache = null;

/** This package's own package.json. */
export function pkg() {
  pkgCache ??= JSON.parse(fs.readFileSync(path.join(PKG_ROOT, 'package.json'), 'utf8'));
  return /** @type {{name: string, version: string, homepage?: string}} */ (pkgCache);
}

const force = process.env.FORCE_COLOR;
const useColor = !process.env.NO_COLOR && (force != null && force !== '' ? force !== '0' && force !== 'false' : Boolean(process.stdout.isTTY));
const wrap = (/** @type {number} */ open, /** @type {number} */ close) => (/** @type {unknown} */ s) =>
  useColor ? `\x1b[${open}m${s}\x1b[${close}m` : String(s);
export const c = {
  bold: wrap(1, 22),
  dim: wrap(2, 22),
  red: wrap(31, 39),
  green: wrap(32, 39),
  yellow: wrap(33, 39),
  blue: wrap(34, 39),
  cyan: wrap(36, 39),
};

/** POSIX-style relative path, stable across platforms. */
export function rel(/** @type {string} */ root, /** @type {string} */ file) {
  return path.relative(root, file).split(path.sep).join('/');
}

export function exists(/** @type {string} */ p) {
  try {
    fs.accessSync(p);
    return true;
  } catch {
    return false;
  }
}

export function isDir(/** @type {string} */ p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Read a text file, or null when it is missing / unreadable / too large.
 * @param {string} p
 * @param {number} [maxBytes]
 */
export function readText(p, maxBytes = 2 * 1024 * 1024) {
  try {
    const st = fs.statSync(p);
    if (!st.isFile() || st.size > maxBytes) return null;
    return fs.readFileSync(p, 'utf8');
  } catch {
    return null;
  }
}

/**
 * Parse JSON with a readable error instead of a throw.
 * @param {string} p
 * @returns {{ok: true, value: any} | {ok: false, error: string, missing: boolean}}
 */
export function readJson(p) {
  let text;
  try {
    text = fs.readFileSync(p, 'utf8');
  } catch (e) {
    const err = /** @type {NodeJS.ErrnoException} */ (e);
    return { ok: false, error: err.message, missing: err.code === 'ENOENT' };
  }
  try {
    return { ok: true, value: JSON.parse(text.replace(/^﻿/, '')) };
  } catch (e) {
    return { ok: false, error: describeJsonError(text, /** @type {Error} */ (e)), missing: false };
  }
}

/**
 * Say where a JSON syntax error is. V8 only reports a position for some kinds
 * of error, so the offset is located here when it does not.
 */
function describeJsonError(/** @type {string} */ text, /** @type {Error} */ err) {
  const reported = /position (\d+)/.exec(err.message);
  const pos = reported ? Number(reported[1]) : jsonErrorOffset(text);
  const what = err.message
    .replace(/ in JSON at position \d+[\s\S]*$/, '')
    .replace(/, "[\s\S]*" is not valid JSON$/, '')
    .replace(/, \.\.\.[\s\S]*is not valid JSON$/, '')
    .replace(/^Unexpected end of JSON input$/, 'Unexpected end of file');
  if (pos < 0) return what;
  const before = text.slice(0, pos);
  const line = before.split('\n').length;
  const col = pos - before.lastIndexOf('\n');
  const at = text[pos];
  let hint = '';
  if ((at === '}' || at === ']') && /,\s*$/.test(before)) hint = ' — remove the trailing comma before it';
  else if (at === '/' && (text[pos + 1] === '/' || text[pos + 1] === '*')) hint = ' — JSON has no comments; remove it';
  else if (at === "'") hint = ' — JSON strings use double quotes';
  return `${what} (line ${line}, column ${col}${hint})`;
}

const JSON_LITERAL = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null/y;

/**
 * Offset of the first JSON syntax error in `text`, or -1 when there is none.
 * @param {string} text
 */
export function jsonErrorOffset(text) {
  const n = text.length;
  let i = 0;
  const ws = () => {
    while (i < n && (text[i] === ' ' || text[i] === '\n' || text[i] === '\r' || text[i] === '\t')) i++;
  };
  /** @returns {never} */
  const fail = () => {
    throw new JsonOffset(i);
  };
  const string = () => {
    for (i++; i < n; i++) {
      const ch = text[i];
      if (ch === '"') {
        i++;
        return;
      }
      if (ch === '\\') {
        i++;
        if (text[i] === 'u') {
          if (!/^[0-9a-fA-F]{4}$/.test(text.slice(i + 1, i + 5))) fail();
          i += 4;
        } else if (i >= n || !'"\\/bfnrt'.includes(text[i])) fail();
      } else if (ch < ' ') fail();
    }
    fail();
  };
  const value = () => {
    ws();
    const ch = text[i];
    if (ch === '{' || ch === '[') {
      const close = ch === '{' ? '}' : ']';
      i++;
      ws();
      if (text[i] === close) {
        i++;
        return;
      }
      for (;;) {
        if (ch === '{') {
          ws();
          if (text[i] !== '"') fail();
          string();
          ws();
          if (text[i] !== ':') fail();
          i++;
        }
        value();
        ws();
        if (text[i] === ',') i++;
        else if (text[i] === close) {
          i++;
          return;
        } else fail();
      }
    }
    if (ch === '"') return string();
    JSON_LITERAL.lastIndex = i;
    const m = JSON_LITERAL.exec(text);
    if (!m) fail();
    i += /** @type {RegExpExecArray} */ (m)[0].length;
  };
  try {
    value();
    ws();
    if (i < n) fail();
    return -1;
  } catch (e) {
    if (e instanceof JsonOffset) return e.offset;
    return -1; // e.g. nesting too deep to walk: report no position rather than a wrong one
  }
}

class JsonOffset {
  constructor(/** @type {number} */ offset) {
    this.offset = offset;
  }
}

/** Write via a temp file + rename so readers never see a half-written file. */
export function writeFileAtomic(/** @type {string} */ p, /** @type {string} */ data) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const tmp = `${p}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, p);
}

export function writeJson(/** @type {string} */ p, /** @type {unknown} */ value) {
  writeFileAtomic(p, JSON.stringify(value, null, 2) + '\n');
}

export function truncate(/** @type {string} */ s, /** @type {number} */ n) {
  const chars = Array.from(s);
  return chars.length <= n ? s : chars.slice(0, Math.max(0, n - 1)).join('') + '…';
}

export const ID_RE = /^[a-z0-9][a-z0-9-]*$/;

export function plural(/** @type {number} */ n, /** @type {string} */ word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

/**
 * Minimal argv parser: `--flag`, `--key value`, `--key=value`, `-k`, positionals.
 * `booleans` lists flags that never take a value. Flags named in `multi` may be
 * repeated; all their values are collected in `lists` (`flags` keeps the last).
 * @param {string[]} argv
 * @param {{booleans?: string[], aliases?: Record<string, string>, multi?: string[]}} [spec]
 */
export function parseArgs(argv, spec = {}) {
  const booleans = new Set(spec.booleans ?? []);
  const aliases = spec.aliases ?? {};
  const multi = new Set(spec.multi ?? []);
  /** @type {Record<string, string | boolean>} */
  const flags = {};
  /** @type {Record<string, string[]>} */
  const lists = {};
  /** @type {string[]} */
  const positionals = [];
  const set = (/** @type {string} */ key, /** @type {string | boolean} */ value) => {
    flags[key] = value;
    if (multi.has(key) && typeof value === 'string') (lists[key] ??= []).push(value);
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') {
      positionals.push(...argv.slice(i + 1));
      break;
    }
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      const key = eq === -1 ? a.slice(2) : a.slice(2, eq);
      if (eq !== -1) set(key, a.slice(eq + 1));
      else if (booleans.has(key) || i + 1 >= argv.length || argv[i + 1].startsWith('--')) set(key, true);
      else set(key, argv[++i]);
    } else if (a.length === 2 && a[0] === '-' && aliases[a[1]]) {
      const key = aliases[a[1]];
      if (booleans.has(key) || i + 1 >= argv.length) set(key, true);
      else set(key, argv[++i]);
    } else {
      positionals.push(a);
    }
  }
  return { flags, positionals, lists };
}
