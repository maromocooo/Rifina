// @ts-check
import fs from 'node:fs';
import path from 'node:path';
import { PKG_ROOT } from '../util.mjs';

export const KIT_DIR = path.join(PKG_ROOT, 'kit');

/** @type {{classes: Set<string>, icons: string[]} | null} */
let cache = null;

function load() {
  if (cache) return cache;
  /** @type {Set<string>} */
  const classes = new Set();
  /** @type {string[]} */
  const icons = [];
  for (const file of ['kit.css', 'icons.css']) {
    let css = '';
    try {
      css = fs.readFileSync(path.join(KIT_DIR, file), 'utf8');
    } catch {
      continue;
    }
    // strip data URIs and comments so their contents are not mistaken for selectors
    css = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/url\((?:"[^"]*"|'[^']*'|[^)]*)\)/g, 'url()');
    for (const m of css.matchAll(/\.((?:rd|is|has)-[A-Za-z0-9_-]+)/g)) {
      classes.add(m[1]);
      if (file === 'icons.css' && m[1].startsWith('rd-i-')) icons.push(m[1].slice(5));
    }
  }
  cache = { classes, icons: [...new Set(icons)].sort() };
  return cache;
}

/** Every class the kit defines (`rd-*`, `is-*`, `has-*`). */
export function kitClasses() {
  return load().classes;
}

/** Icon names usable as `rd-i-<name>`. */
export function kitIcons() {
  return load().icons;
}

/** Closest known name by edit distance, for "did you mean" hints. */
export function closest(/** @type {string} */ name, /** @type {Iterable<string>} */ candidates, maxDistance = 3) {
  let best = null;
  let bestD = maxDistance + 1;
  for (const cand of candidates) {
    if (Math.abs(cand.length - name.length) > maxDistance) continue;
    const d = distance(name, cand, bestD);
    if (d < bestD) {
      bestD = d;
      best = cand;
    }
  }
  return best;
}

function distance(/** @type {string} */ a, /** @type {string} */ b, /** @type {number} */ cap) {
  if (a === b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      rowMin = Math.min(rowMin, cur[j]);
    }
    if (rowMin >= cap) return cap;
    prev = cur;
  }
  return prev[b.length];
}
