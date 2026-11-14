// @ts-check
/**
 * The taste dictionary: looks the user wants to avoid (their blacklist, the
 * `avoid` list) and looks they like (their whitelist, the `like` list). Each
 * entry is a small JSON file with words, tags and optional screenshots.
 *
 * It lives in two places that are read together:
 *   personal  ~/.redesign/taste/      follows the user across projects
 *   project   <repo>/.redesign/taste/ applies to one project, travels with it
 *
 * Agents read it before designing (`redesign taste`). Afterwards every
 * proposal is scored against the avoid list: entries with `detect` rules are
 * checked mechanically, the rest are judged by the agent and recorded in
 * `taste-review.json`. A proposal whose score reaches the limit must be
 * reworked.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DIR_NAME, ID_RE, PKG_ROOT, readJson, readText, isDir, exists, writeJson, truncate } from '../util.mjs';
import { walkHtml } from './html.mjs';
import { homeDir } from './home.mjs';
import { toHsl } from './theme.mjs';

/** @typedef {import('./project.mjs').Project} Project */
/** @typedef {import('./project.mjs').Design} Design */

export const LISTS = /** @type {const} */ (['avoid', 'like']);
export const PLATFORMS = ['any', 'ios', 'android', 'mobile', 'web', 'desktop', 'image'];
export const DEFAULT_LIMIT = 5;
export const DEFAULT_WEIGHT = 2;
export const REVIEW_FILE = 'taste-review.json';
const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const RULE_TYPES = ['gradient', 'css', 'text', 'emoji', 'class', 'theme'];
const TEXT_SCOPES = ['any', 'headings', 'buttons', 'nav'];

/**
 * @typedef {object} DetectRule
 * @property {string} type
 * @property {RegExp} [re]
 * @property {string[]} [scopes]        for text / emoji: where to look
 * @property {number} [min]
 * @property {[number, number][]} [hues]
 * @property {number} [minStops]
 * @property {number} [minSaturation]
 * @property {number} [minLightness]
 * @property {number} [maxLightness]
 * @property {string} [name]            class name
 * @property {string} [within]          class name of an ancestor
 * @property {string} [key]             theme key
 * @property {string} [equals]
 * @property {number} [max]
 * @property {boolean} [unlessCurrent]
 */

/**
 * @typedef {object} TasteEntry
 * @property {string} id
 * @property {'avoid'|'like'} list
 * @property {'personal'|'project'} scope
 * @property {string} title
 * @property {string} note
 * @property {string[]} platforms
 * @property {string[]} tags
 * @property {number} weight            avoid only: how much a match adds to the score
 * @property {DetectRule[]} detect      avoid only: rules `check` evaluates by itself
 * @property {{name: string, file: string}[]} images
 * @property {string} source
 * @property {string} added
 * @property {string} file              absolute path of the entry's JSON
 */

/**
 * @typedef {object} Taste
 * @property {boolean} active           there is at least one entry
 * @property {{personal: string, project: string}} dirs
 * @property {boolean} usesPersonal
 * @property {number} limit
 * @property {'project'|'personal'|'default'} limitFrom   which dictionary sets the limit
 * @property {TasteEntry[]} entries
 * @property {{message: string, file: string}[]} problems
 */

/**
 * @typedef {object} TasteMatch
 * @property {string} id
 * @property {string} title
 * @property {number} weight
 * @property {'detect'|'review'|'both'} by
 * @property {{screen: string | null, line?: number, detail: string}[]} where   what the detectors found
 * @property {string[]} screens         screens named by the agent's review
 * @property {string} why               the agent's reason
 */

/**
 * @typedef {object} DesignTaste
 * @property {number} score
 * @property {number} limit
 * @property {number} considered       how many blacklist entries apply to this project
 * @property {TasteMatch[]} matches
 * @property {string[]} pending         avoid entries without a verdict (a "match" and a "why")
 * @property {string[]} stale           screens that changed since the review
 * @property {boolean} needsReview      some applicable entries can only be judged by reading the design
 * @property {string} reviewFile        relative to the project root
 * @property {{id: string, title: string}[]} inspiredBy
 * @property {string[]} unknownInspiredBy
 * @property {string[]} problems        things wrong with the review file itself
 */

// ---- locations ---------------------------------------------------------------------

/** The personal dictionary. `REDESIGN_TASTE_DIR` moves it (dotfiles, a synced folder, tests). */
export function personalDir() {
  const env = process.env.REDESIGN_TASTE_DIR;
  return env && env.trim() ? path.resolve(env.trim()) : path.join(homeDir(), 'taste');
}

export function projectDir(/** @type {string} */ root) {
  return path.join(root, DIR_NAME, 'taste');
}

/** A path for messages: relative inside the project, `~/…` inside the home directory. */
export function displayPath(/** @type {string} */ file, /** @type {string} */ root) {
  const rel = path.relative(root, file);
  if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) return rel.split(path.sep).join('/');
  const home = os.homedir();
  return file === home || file.startsWith(home + path.sep) ? `~${file.slice(home.length)}` : file;
}

// ---- loading -----------------------------------------------------------------------

const str = (/** @type {unknown} */ v) => (typeof v === 'string' ? v.trim() : '');
const strs = (/** @type {unknown} */ v) => (Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : []).filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim());

/**
 * Read both dictionaries. Never throws: malformed entries become `problems`.
 * @param {string} root
 * @returns {Taste}
 */
export function loadTaste(root) {
  const dirs = { personal: personalDir(), project: projectDir(root) };
  /** @type {Taste} */
  const taste = { active: false, dirs, usesPersonal: true, limit: DEFAULT_LIMIT, limitFrom: 'default', entries: [], problems: [] };

  const projectSettings = readSettings(dirs.project, taste);
  if (projectSettings.personal === false) taste.usesPersonal = false;
  const personalSettings = taste.usesPersonal && dirs.personal !== dirs.project ? readSettings(dirs.personal, taste) : {};
  taste.limit = projectSettings.limit ?? personalSettings.limit ?? DEFAULT_LIMIT;
  taste.limitFrom = projectSettings.limit != null ? 'project' : personalSettings.limit != null ? 'personal' : 'default';

  const project = readEntries(dirs.project, 'project', taste);
  const personal = taste.usesPersonal && dirs.personal !== dirs.project ? readEntries(dirs.personal, 'personal', taste) : [];
  // a project entry replaces the personal entry with the same id
  const taken = new Set(project.map((e) => e.id));
  taste.entries = [...personal.filter((e) => !taken.has(e.id)), ...project].sort((a, b) => (a.list === b.list ? b.weight - a.weight || a.id.localeCompare(b.id) : a.list === 'avoid' ? -1 : 1));
  taste.active = taste.entries.length > 0;
  return taste;
}

/** @param {string} dir @param {Taste} taste @returns {{limit?: number, personal?: boolean}} */
function readSettings(dir, taste) {
  const file = path.join(dir, 'taste.json');
  const res = readJson(file);
  if (!res.ok) {
    if (!res.missing) taste.problems.push({ message: `taste.json is not valid JSON: ${res.error}`, file });
    return {};
  }
  const v = res.value && typeof res.value === 'object' ? res.value : {};
  /** @type {{limit?: number, personal?: boolean}} */
  const out = {};
  if (v.limit != null) {
    if (Number.isFinite(v.limit) && v.limit >= 1 && v.limit <= 100) out.limit = Number(v.limit);
    else taste.problems.push({ message: `"limit" must be a number between 1 and 100 (got ${JSON.stringify(v.limit)})`, file });
  }
  if (typeof v.personal === 'boolean') out.personal = v.personal;
  return out;
}

/** @param {string} dir @param {'personal'|'project'} scope @param {Taste} taste */
function readEntries(dir, scope, taste) {
  /** @type {TasteEntry[]} */
  const out = [];
  /** @type {Set<string>} */
  const seen = new Set();
  for (const list of LISTS) {
    const listDir = path.join(dir, list);
    if (!isDir(listDir)) continue;
    const names = fs.readdirSync(listDir).sort();
    for (const name of names) {
      if (!name.endsWith('.json') || name.startsWith('.')) continue;
      const file = path.join(listDir, name);
      const id = name.slice(0, -5);
      if (!ID_RE.test(id)) {
        taste.problems.push({ message: `entry file name "${name}" must be lower-case letters, digits and hyphens`, file });
        continue;
      }
      if (seen.has(id)) {
        taste.problems.push({ message: `"${id}" is in both avoid/ and like/; using the avoid entry`, file });
        continue;
      }
      const res = readJson(file);
      if (!res.ok) {
        taste.problems.push({ message: `not valid JSON: ${res.error}`, file });
        continue;
      }
      const entry = normalizeEntry(res.value, { id, list, scope, file, images: names }, taste);
      if (entry) {
        seen.add(id);
        out.push(entry);
      }
    }
  }
  return out;
}

/**
 * @param {any} raw
 * @param {{id: string, list: 'avoid'|'like', scope: 'personal'|'project', file: string, images: string[]}} at
 * @param {{problems: {message: string, file: string}[]}} sink
 * @returns {TasteEntry | null}
 */
export function normalizeEntry(raw, at, sink) {
  const problem = (/** @type {string} */ message) => sink.problems.push({ message, file: at.file });
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    problem('must contain a JSON object');
    return null;
  }
  const title = str(raw.title) || str(raw.name);
  if (!title) {
    problem('needs a "title"');
    return null;
  }
  const platforms = strs(raw.platforms ?? raw.platform).map((p) => p.toLowerCase());
  const unknown = platforms.filter((p) => !PLATFORMS.includes(p));
  if (unknown.length) problem(`unknown platform ${unknown.map((p) => `"${p}"`).join(', ')} (use: ${PLATFORMS.join(', ')})`);
  const known = platforms.filter((p) => PLATFORMS.includes(p));

  let weight = DEFAULT_WEIGHT;
  if (raw.weight != null) {
    if (Number.isFinite(raw.weight) && raw.weight >= 1 && raw.weight <= 5) weight = Math.round(Number(raw.weight));
    else problem(`"weight" must be 1–5 (got ${JSON.stringify(raw.weight)}); using ${DEFAULT_WEIGHT}`);
  }

  /** @type {DetectRule[]} */
  const detect = [];
  if (raw.detect != null) {
    if (at.list === 'like') problem('"detect" only applies to avoid entries; ignored');
    else if (!Array.isArray(raw.detect)) problem('"detect" must be an array of rules');
    else {
      for (const [i, r] of raw.detect.entries()) {
        const res = compileRule(r);
        if (res.rule) detect.push(res.rule);
        else problem(`detect[${i}]: ${res.problem}`);
      }
    }
  }

  // screenshots: the names listed in "images", plus files named after the entry
  const dir = path.dirname(at.file);
  /** @type {{name: string, file: string}[]} */
  const images = [];
  const addImage = (/** @type {string} */ name) => {
    if (images.some((i) => i.name === name)) return;
    images.push({ name, file: path.join(dir, name) });
  };
  for (const name of strs(raw.images ?? raw.image)) {
    if (name !== path.basename(name) || !IMAGE_EXT.has(path.extname(name).toLowerCase())) problem(`image "${name}" must be a png, jpg, webp or gif file next to the entry`);
    else if (!at.images.includes(name)) problem(`image "${name}" was not found next to the entry`);
    else addImage(name);
  }
  const own = new RegExp(`^${at.id}(?:-\\d+)?\\.(?:png|jpe?g|webp|gif)$`, 'i');
  for (const name of at.images) if (own.test(name)) addImage(name);

  return {
    id: at.id,
    list: at.list,
    scope: at.scope,
    title,
    note: str(raw.note) || str(raw.why) || str(raw.description),
    platforms: known.length ? [...new Set(known)] : ['any'],
    tags: [...new Set(strs(raw.tags).map((t) => t.toLowerCase()))],
    weight,
    detect,
    images,
    source: str(raw.source),
    added: str(raw.added),
    file: at.file,
  };
}

// ---- detect rules ------------------------------------------------------------------

/**
 * Validate one rule from an entry's "detect" array.
 * @param {any} raw
 * @returns {{rule: DetectRule, problem?: undefined} | {rule?: undefined, problem: string}}
 */
export function compileRule(raw) {
  if (!raw || typeof raw !== 'object') return { problem: 'a rule must be an object' };
  const type = str(raw.type).toLowerCase();
  if (!RULE_TYPES.includes(type)) return { problem: `unknown rule type "${raw.type}" (use: ${RULE_TYPES.join(', ')})` };
  /** @type {DetectRule} */
  const rule = { type };
  const num = (/** @type {string} */ key, /** @type {number} */ lo, /** @type {number} */ hi) => {
    if (raw[key] == null) return null;
    if (!Number.isFinite(raw[key]) || raw[key] < lo || raw[key] > hi) return `"${key}" must be a number between ${lo} and ${hi}`;
    /** @type {any} */ (rule)[key] = Number(raw[key]);
    return null;
  };
  const range = (/** @type {unknown} */ v) => Array.isArray(v) && v.length === 2 && v.every((x) => Number.isFinite(x) && x >= 0 && x <= 360);

  for (const check of [num('min', 1, 1000), num('max', 0, 1000), num('minStops', 1, 20), num('minSaturation', 0, 1), num('minLightness', 0, 1), num('maxLightness', 0, 1)]) {
    if (check) return { problem: check };
  }

  if (type === 'css' || type === 'text') {
    if (typeof raw.pattern !== 'string' || !raw.pattern) return { problem: `a "${type}" rule needs a "pattern" (a regular expression)` };
    const flags = [...new Set(`${typeof raw.flags === 'string' ? raw.flags : 'i'}u`.replace(/[gy]/g, ''))].join('');
    try {
      rule.re = new RegExp(raw.pattern, flags);
    } catch (e) {
      return { problem: `"pattern" is not a valid regular expression: ${/** @type {Error} */ (e).message}` };
    }
  }
  if (type === 'text' || type === 'emoji') {
    const scopes = strs(raw.in).map((s) => s.toLowerCase());
    const bad = scopes.filter((s) => !TEXT_SCOPES.includes(s));
    if (bad.length) return { problem: `"in" must be one of ${TEXT_SCOPES.join(', ')} (got "${bad[0]}")` };
    rule.scopes = scopes.length && !scopes.includes('any') ? scopes : ['any'];
  }
  if (type === 'gradient' || type === 'theme') {
    const hues = raw.hues ?? (raw.hue != null ? [raw.hue] : null);
    if (hues != null) {
      if (!Array.isArray(hues) || !hues.every(range)) return { problem: '"hue" is a range like [250, 335] in degrees (0–360); "hues" is a list of ranges' };
      rule.hues = hues.map((/** @type {number[]} */ h) => /** @type {[number, number]} */ ([h[0], h[1]]));
    }
  }
  if (type === 'class') {
    if (!str(raw.name)) return { problem: 'a "class" rule needs "name" (the class to count)' };
    rule.name = str(raw.name);
    if (str(raw.within)) rule.within = str(raw.within);
  }
  if (type === 'theme') {
    if (!str(raw.key)) return { problem: 'a "theme" rule needs "key" (a theme color such as "accent", or "font", "radius", "scheme", "density")' };
    rule.key = str(raw.key);
    if (raw.equals != null) rule.equals = String(raw.equals);
    if (raw.unlessCurrent === true) rule.unlessCurrent = true;
    if (!rule.hues && rule.equals == null && rule.min == null && rule.max == null && rule.minSaturation == null && rule.minLightness == null && rule.maxLightness == null) {
      return { problem: 'a "theme" rule needs a condition: "hue", "equals", "min", "max", "minSaturation", "minLightness" or "maxLightness"' };
    }
  }
  return { rule };
}

/** One-line description of a rule, for listings. */
export function describeRule(/** @type {DetectRule} */ r) {
  const hues = r.hues ? ` hue ${r.hues.map((h) => `${h[0]}–${h[1]}°`).join(' / ')}` : '';
  if (r.type === 'gradient') return `gradient${hues}`;
  if (r.type === 'css') return `css /${truncate(r.re?.source ?? '', 48)}/`;
  if (r.type === 'text') return `text /${truncate(r.re?.source ?? '', 48)}/${r.scopes && r.scopes[0] !== 'any' ? ` in ${r.scopes.join('+')}` : ''}`;
  if (r.type === 'emoji') return `emoji${r.scopes && r.scopes[0] !== 'any' ? ` in ${r.scopes.join('+')}` : ''}${r.min && r.min > 1 ? ` ×${r.min}` : ''}`;
  if (r.type === 'class') return `${r.min ?? 1}+ .${r.name}${r.within ? ` inside .${r.within}` : ''} on a screen`;
  return `theme ${r.key}${hues}${r.equals != null ? ` = ${r.equals}` : ''}${r.min != null ? ` ≥ ${r.min}` : ''}${r.max != null ? ` ≤ ${r.max}` : ''}`;
}

const inHues = (/** @type {number} */ h, /** @type {[number, number][]} */ ranges) => ranges.some(([a, b]) => (a <= b ? h >= a && h <= b : h >= a || h <= b));
const EMOJI = /\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F/gu;
const HEADING_CLASSES = new Set(['rd-h', 'rd-title', 'rd-display']);
const BUTTON_CLASSES = new Set(['rd-btn', 'rd-nav-btn', 'rd-chip', 'rd-tab', 'rd-fab']);
const NAV_CLASSES = new Set(['rd-nav', 'rd-tabs', 'rd-topnav', 'rd-sidenav']);

/** Whether element `index` (or one of its ancestors) falls in a text scope. */
function inScope(/** @type {import('./html.mjs').HtmlWalk} */ walk, /** @type {number} */ index, /** @type {string[]} */ scopes) {
  if (scopes.includes('any')) return true;
  for (let i = index; i >= 0; i = walk.elements[i].parent) {
    const el = walk.elements[i];
    if (scopes.includes('headings') && (/^h[1-6]$/.test(el.tag) || el.classes.some((c) => HEADING_CLASSES.has(c)))) return true;
    if (scopes.includes('buttons') && (el.tag === 'button' || el.classes.some((c) => BUTTON_CLASSES.has(c)))) return true;
    if (scopes.includes('nav') && (el.tag === 'nav' || el.classes.some((c) => NAV_CLASSES.has(c)))) return true;
  }
  return false;
}

/** Color stops of every gradient in a piece of CSS, resolved against the theme. */
function gradientsIn(/** @type {string} */ css, /** @type {Record<string, string>} */ colors) {
  /** @type {{text: string, stops: {h: number, s: number, l: number}[]}[]} */
  const out = [];
  const re = /(?:repeating-)?(?:linear|radial|conic)-gradient\(/gi;
  for (let m = re.exec(css); m; m = re.exec(css)) {
    let depth = 1;
    let i = re.lastIndex;
    for (; i < css.length && depth > 0; i++) {
      if (css[i] === '(') depth++;
      else if (css[i] === ')') depth--;
    }
    const text = css.slice(m.index, i);
    /** @type {{h: number, s: number, l: number}[]} */
    const stops = [];
    for (const c of text.matchAll(/#[0-9a-fA-F]{3,8}\b|(?:rgb|hsl)a?\([^()]*\)|var\(\s*--rd-([a-z0-9-]+)[^()]*\)|\b[a-z]{3,20}\b/gi)) {
      const token = c[1] ? colors[c[1].replace(/-([a-z])/g, (_, ch) => ch.toUpperCase())] ?? '' : c[0];
      const hsl = token ? toHsl(token) : null;
      if (hsl) stops.push(hsl);
    }
    out.push({ text, stops });
  }
  return out;
}

/**
 * Everything the detectors look at for one design: each screen's own markup
 * and styles, plus the design's extra stylesheet. The kit is never part of it.
 * @param {Project} project
 * @param {Design} design
 */
function designContent(project, design) {
  const screens = design.screens.map((s) => {
    const html = s.file ? readText(path.join(project.root, s.file), 512 * 1024) : null;
    const walk = walkHtml(html ?? '');
    const css = [...walk.elements.filter((e) => e.style).map((e) => ({ css: e.style, line: e.line })), ...walk.styles];
    // gradients drawn in inline SVG, written out the way CSS would say them
    walk.elements.forEach((el, i) => {
      if (el.tag !== 'lineargradient' && el.tag !== 'radialgradient') return;
      const stops = walk.elements.filter((x) => x.parent === i && x.tag === 'stop').map((x) => x.attrs['stop-color'] || /stop-color\s*:\s*([^;]+)/i.exec(x.style)?.[1] || '');
      if (stops.some(Boolean)) css.push({ css: `${el.tag === 'lineargradient' ? 'linear' : 'radial'}-gradient(${stops.filter(Boolean).join(', ')})`, line: el.line });
    });
    return { id: s.id, walk, css };
  });
  let extra = null;
  if (design.theme.css) {
    const abs = path.resolve(design.dir, design.theme.css);
    const rel = path.relative(project.dir, abs);
    if (!rel.startsWith('..') && !path.isAbsolute(rel)) extra = readText(abs);
  }
  return { screens, extra };
}

/**
 * Evaluate one rule against a design.
 * @param {DetectRule} rule
 * @param {ReturnType<typeof designContent>} content
 * @param {Design} design
 * @param {Project} project
 * @returns {{screen: string | null, line?: number, detail: string}[]}
 */
function runRule(rule, content, design, project) {
  /** @type {{screen: string | null, line?: number, detail: string}[]} */
  const found = [];
  const colors = design.theme.colors;
  const sheets = [...content.screens.flatMap((s) => s.css.map((c) => ({ screen: /** @type {string | null} */ (s.id), ...c }))), ...(content.extra ? [{ screen: null, css: content.extra, line: undefined }] : [])];

  if (rule.type === 'gradient') {
    for (const sheet of sheets) {
      for (const g of gradientsIn(sheet.css, colors)) {
        if (rule.hues) {
          const hits = g.stops.filter((c) => c.s >= (rule.minSaturation ?? 0.25) && c.l > 0.08 && c.l < 0.95 && inHues(c.h, /** @type {[number, number][]} */ (rule.hues)));
          if (hits.length < (rule.minStops ?? 1)) continue;
        }
        found.push({ screen: sheet.screen, line: sheet.line, detail: truncate(g.text.replace(/\s+/g, ' '), 70) });
      }
    }
  } else if (rule.type === 'css') {
    for (const sheet of sheets) {
      const m = /** @type {RegExp} */ (rule.re).exec(sheet.css);
      if (m) found.push({ screen: sheet.screen, line: sheet.line, detail: truncate(m[0].replace(/\s+/g, ' '), 70) });
    }
  } else if (rule.type === 'text' || rule.type === 'emoji') {
    for (const s of content.screens) {
      /** @type {{line: number, detail: string}[]} */
      const hits = [];
      for (const t of s.walk.texts) {
        if (!inScope(s.walk, t.el, rule.scopes ?? ['any'])) continue;
        if (rule.type === 'emoji') for (const e of t.text.match(EMOJI) ?? []) hits.push({ line: t.line, detail: `${e} in "${truncate(t.text, 40)}"` });
        else {
          const m = /** @type {RegExp} */ (rule.re).exec(t.text);
          if (m) hits.push({ line: t.line, detail: `"${truncate(m[0], 40)}"` });
        }
      }
      if (hits.length >= (rule.min ?? 1)) found.push({ screen: s.id, line: hits[0].line, detail: hits.length > 1 ? `${hits[0].detail} (+${hits.length - 1} more)` : hits[0].detail });
    }
    // the labels of the tab bar / sidebar come from proposal.json, not from a fragment
    const scopes = rule.scopes ?? ['any'];
    if (scopes.includes('any') || scopes.includes('nav')) {
      const hits = design.navigation.items.flatMap((item) => {
        if (rule.type === 'emoji') return (item.label.match(EMOJI) ?? []).map((e) => `${e} in the navigation label "${truncate(item.label, 40)}"`);
        const m = /** @type {RegExp} */ (rule.re).exec(item.label);
        return m ? [`"${truncate(m[0], 40)}" in a navigation label`] : [];
      });
      if (hits.length >= (rule.min ?? 1)) found.push({ screen: null, detail: hits.length > 1 ? `${hits[0]} (+${hits.length - 1} more)` : hits[0] });
    }
  } else if (rule.type === 'class') {
    const name = /** @type {string} */ (rule.name);
    for (const s of content.screens) {
      const els = s.walk.elements.filter((el) => {
        if (!el.classes.includes(name)) return false;
        if (!rule.within) return true;
        for (let i = el.parent; i >= 0; i = s.walk.elements[i].parent) if (s.walk.elements[i].classes.includes(rule.within)) return true;
        return false;
      });
      if (els.length >= (rule.min ?? 1)) found.push({ screen: s.id, line: els[0].line, detail: `${els.length} × .${name}${rule.within ? ` inside .${rule.within}` : ''}` });
    }
  } else if (rule.type === 'theme') {
    const hit = (/** @type {import('./theme.mjs').Theme} */ theme) => themeMatches(rule, theme);
    const detail = hit(design.theme);
    // the app's own brand color is not a tell: skip when the current app already has it
    if (detail && !(rule.unlessCurrent && project.current && hit(project.current.theme))) found.push({ screen: null, detail });
  }
  return found;
}

/** @returns {string | null} what matched, or null */
function themeMatches(/** @type {DetectRule} */ rule, /** @type {import('./theme.mjs').Theme} */ theme) {
  const key = /** @type {string} */ (rule.key);
  if (key === 'font' || key === 'scheme' || key === 'density') {
    const value = String(theme[/** @type {'font'|'scheme'|'density'} */ (key)]);
    return rule.equals != null && value === rule.equals ? `theme ${key} is ${value}` : null;
  }
  if (key === 'radius') {
    if ((rule.min != null && theme.radius < rule.min) || (rule.max != null && theme.radius > rule.max)) return null;
    return rule.min != null || rule.max != null ? `theme radius is ${theme.radius}` : null;
  }
  const value = theme.colors[key];
  if (!value) return null;
  if (rule.equals != null) return value.toLowerCase() === rule.equals.toLowerCase() ? `theme ${key} is ${value}` : null;
  const hsl = toHsl(value);
  if (!hsl) return null;
  if (rule.hues && !(hsl.s >= (rule.minSaturation ?? 0.25) && inHues(hsl.h, rule.hues))) return null;
  if (!rule.hues && rule.minSaturation != null && hsl.s < rule.minSaturation) return null;
  if (rule.minLightness != null && hsl.l < rule.minLightness) return null;
  if (rule.maxLightness != null && hsl.l > rule.maxLightness) return null;
  return `theme ${key} is ${value}`;
}

// ---- applying to a project ---------------------------------------------------------

/**
 * Platform tags that apply to a project's mockups: its device's OS, plus
 * both phone platforms for cross-platform stacks.
 * @param {Project} project
 * @returns {Set<string>}
 */
export function projectPlatforms(project) {
  const out = new Set(['any']);
  const deviceOs = project.device.os;
  out.add(deviceOs);
  const hint = `${project.app?.platform ?? ''} ${project.app?.stack ?? ''}`.toLowerCase();
  if (/flutter|react[- ]?native|expo|cross|multiplatform|kmp|maui/.test(hint)) for (const p of ['ios', 'android']) out.add(p);
  if (/\bios\b|iphone|ipad|swift/.test(hint)) out.add('ios');
  if (/android|compose|kotlin/.test(hint)) out.add('android');
  if (/\bweb\b|next|nuxt|svelte|astro|remix|html/.test(hint) && deviceOs !== 'ios' && deviceOs !== 'android') out.add('web');
  if (out.has('ios') || out.has('android')) out.add('mobile');
  return out;
}

export function applies(/** @type {TasteEntry} */ entry, /** @type {Set<string>} */ platforms) {
  return entry.platforms.some((p) => platforms.has(p));
}

/** @param {Design} design */
export function reviewPath(design) {
  return path.join(design.dir, REVIEW_FILE);
}

/**
 * The agent's verdicts for one proposal.
 * @param {Design} design
 * @returns {{exists: boolean, screens: Record<string, string>, verdicts: Record<string, {match: boolean | null, why: string, screens: string[]}>, problems: string[]}}
 */
export function readReview(design) {
  /** @type {ReturnType<typeof readReview>} */
  const out = { exists: false, screens: {}, verdicts: {}, problems: [] };
  const res = readJson(reviewPath(design));
  if (!res.ok) {
    if (!res.missing) out.problems.push(`${REVIEW_FILE} is not valid JSON: ${res.error}`);
    return out;
  }
  out.exists = true;
  const v = res.value && typeof res.value === 'object' ? res.value : {};
  if (v.screens && typeof v.screens === 'object') for (const [k, rev] of Object.entries(v.screens)) if (typeof rev === 'string') out.screens[k] = rev;
  if (v.verdicts && typeof v.verdicts === 'object' && !Array.isArray(v.verdicts)) {
    for (const [id, raw] of Object.entries(v.verdicts)) {
      const r = /** @type {any} */ (raw);
      if (!r || typeof r !== 'object') continue;
      out.verdicts[id] = { match: typeof r.match === 'boolean' ? r.match : null, why: str(r.why), screens: strs(r.screens) };
    }
  } else if (v.verdicts != null) out.problems.push('"verdicts" must be an object keyed by entry id');
  return out;
}

/**
 * Score one proposal against the avoid list.
 * @param {Project} project
 * @param {Design} design
 * @param {Taste} taste
 * @param {string[]} [inspiredBy]   like-entry ids named in proposal.json
 * @returns {DesignTaste}
 */
export function evaluateDesign(project, design, taste, inspiredBy = []) {
  const platforms = projectPlatforms(project);
  const avoid = taste.entries.filter((e) => e.list === 'avoid' && applies(e, platforms));
  const review = readReview(design);
  const content = avoid.some((e) => e.detect.length) ? designContent(project, design) : null;
  const screenIds = new Set(design.screens.map((s) => s.id));

  /** @type {TasteMatch[]} */
  const matches = [];
  /** @type {string[]} */
  const pending = [];
  const problems = [...review.problems];
  for (const e of avoid) {
    /** @type {TasteMatch['where']} */
    const where = [];
    if (content) for (const rule of e.detect) where.push(...runRule(rule, content, design, project));
    const verdict = review.verdicts[e.id];
    // a verdict counts once it says both whether and why
    if (!e.detect.length && !(verdict && verdict.match != null && verdict.why)) pending.push(e.id);
    const said = verdict?.match === true;
    if (!where.length && !said) continue;
    matches.push({
      id: e.id,
      title: e.title,
      weight: e.weight,
      by: where.length && said ? 'both' : where.length ? 'detect' : 'review',
      where: where.slice(0, 6),
      screens: said ? verdict.screens.filter((s) => screenIds.has(s)) : [],
      why: said ? verdict.why : '',
    });
  }

  const needsReview = avoid.some((e) => !e.detect.length);
  const stale = needsReview && review.exists ? design.screens.filter((s) => review.screens[s.id] !== s.rev).map((s) => s.id) : [];
  const likes = new Map(taste.entries.filter((e) => e.list === 'like').map((e) => [e.id, e]));
  return {
    score: matches.reduce((sum, m) => sum + m.weight, 0),
    limit: taste.limit,
    considered: avoid.length,
    matches,
    pending,
    stale,
    needsReview,
    reviewFile: `${design.relDir}/${REVIEW_FILE}`,
    inspiredBy: inspiredBy.filter((id) => likes.has(id)).map((id) => ({ id, title: /** @type {TasteEntry} */ (likes.get(id)).title })),
    unknownInspiredBy: inspiredBy.filter((id) => !likes.has(id)),
    problems,
  };
}

/**
 * Create or refresh a proposal's review file: one slot per entry the agent has
 * to judge, and the revision of every screen at this moment. Existing
 * verdicts are kept.
 * @param {Project} project
 * @param {Design} design
 * @param {Taste} taste
 */
export function startReview(project, design, taste) {
  const platforms = projectPlatforms(project);
  const avoid = taste.entries.filter((e) => e.list === 'avoid' && applies(e, platforms));
  const toJudge = avoid.filter((e) => !e.detect.length);
  const prev = readReview(design);
  /** @type {Record<string, {match: boolean | null, why: string, screens?: string[]}>} */
  const verdicts = {};
  for (const e of toJudge) {
    const old = prev.verdicts[e.id];
    verdicts[e.id] = old ? { match: old.match, why: old.why, ...(old.screens.length ? { screens: old.screens } : {}) } : { match: null, why: '' };
  }
  // verdicts the agent added on its own (an auto-checked entry it also saw) are kept as they are
  for (const [id, old] of Object.entries(prev.verdicts)) {
    if (!(id in verdicts) && avoid.some((e) => e.id === id) && old.match === true) verdicts[id] = { match: true, why: old.why, ...(old.screens.length ? { screens: old.screens } : {}) };
  }
  const changed = prev.exists ? design.screens.filter((s) => prev.screens[s.id] !== s.rev).map((s) => s.id) : [];
  const file = reviewPath(design);
  const written = toJudge.length > 0 || prev.exists;
  if (written) writeJson(file, { schema: 'redesign/taste-review@1', screens: Object.fromEntries(design.screens.map((s) => [s.id, s.rev])), verdicts });
  return { file, toJudge, pending: toJudge.filter((e) => verdicts[e.id].match == null || !verdicts[e.id].why), changed, existed: prev.exists, written };
}

// ---- writing the dictionary --------------------------------------------------------

/** An id for a new entry: the title as a slug. Empty when the title has no Latin letters to make one from. */
export function entryId(/** @type {string} */ title) {
  const slug = title.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48).replace(/-+$/, '');
  return slug.length >= 3 ? slug : '';
}

/** The first free `avoid-1`, `like-2`, …: the id of an entry whose title gives no slug (a Japanese title, say). */
function numberedId(/** @type {string} */ root, /** @type {'avoid'|'like'} */ list) {
  const taken = new Set();
  for (const base of [personalDir(), projectDir(root)]) {
    for (const l of LISTS) {
      try {
        for (const name of fs.readdirSync(path.join(base, l))) if (name.endsWith('.json')) taken.add(name.slice(0, -5));
      } catch {
        /* no such list yet */
      }
    }
  }
  let n = 1;
  while (taken.has(`${list}-${n}`)) n++;
  return `${list}-${n}`;
}

/**
 * Add an entry (and copy its screenshots) to the personal or the project dictionary.
 * @param {string} root
 * @param {{scope?: 'personal'|'project', list: 'avoid'|'like', id?: string, title: string, note?: string, platforms?: string[], tags?: string[], weight?: number, detect?: unknown, images?: ImageInput[], source?: string, force?: boolean}} input
 * @returns {{ok: true, entry: TasteEntry, file: string, warnings: string[]} | {ok: false, error: string}}
 */
export function addEntry(root, input) {
  const scope = input.scope ?? 'personal';
  const base = scope === 'project' ? projectDir(root) : personalDir();
  const title = str(input.title);
  if (!title) return { ok: false, error: 'an entry needs a title' };
  if (!LISTS.includes(input.list)) return { ok: false, error: 'say which list: avoid (the blacklist) or like (the whitelist)' };
  const id = input.id ? str(input.id) : entryId(title) || numberedId(root, input.list);
  if (!ID_RE.test(id)) return { ok: false, error: `id "${id}" must be lower-case letters, digits and hyphens` };
  const dir = path.join(base, input.list);
  const file = path.join(dir, `${id}.json`);
  const other = path.join(base, input.list === 'avoid' ? 'like' : 'avoid', `${id}.json`);
  if (exists(other)) return { ok: false, error: `"${id}" already exists in the ${input.list === 'avoid' ? 'like' : 'avoid'} list; pick another --id or remove it first` };
  if (exists(file) && !input.force) return { ok: false, error: `"${id}" already exists (${displayPath(file, root)}); pass --force to replace it or choose another --id` };

  // validate before touching the disk
  const prepared = prepareImages(root, input.images ?? []);
  if (!prepared.ok) return prepared;
  const copies = prepared.images.map((img, i) => ({ ...img, name: `${id}${i === 0 ? '' : `-${i + 1}`}${img.ext}` }));
  /** @type {Record<string, unknown>} */
  const json = { schema: 'redesign/taste-entry@1', title };
  if (str(input.note)) json.note = str(input.note);
  json.platforms = input.platforms?.length ? input.platforms.map((p) => p.toLowerCase()) : ['any'];
  if (input.tags?.length) json.tags = input.tags;
  if (input.list === 'avoid') json.weight = input.weight ?? DEFAULT_WEIGHT;
  if (input.detect != null) json.detect = input.detect;
  if (copies.length) json.images = copies.map((c) => c.name);
  if (str(input.source)) json.source = str(input.source);
  const now = new Date();
  json.added = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  /** @type {{problems: {message: string, file: string}[]}} */
  const sink = { problems: [] };
  const entry = normalizeEntry(json, { id, list: input.list, scope, file, images: copies.map((c) => c.name) }, sink);
  // anything wrong with what the caller typed is an error here, not a warning to find later
  if (!entry || sink.problems.length) return { ok: false, error: (sink.problems[0]?.message ?? 'invalid entry').replace(/; (using \d+|ignored)$/, '') };

  fs.mkdirSync(dir, { recursive: true });
  if (input.force) for (const old of ownImages(dir, id)) fs.rmSync(path.join(dir, old), { force: true });
  for (const c of copies) writeImage(path.join(dir, c.name), c);
  writeJson(file, json);
  /** @type {string[]} */
  const warnings = [];
  if (input.list === 'avoid' && !entry.note && !entry.detect.length) {
    warnings.push(entry.images.length ? 'no note: say in words what in the picture to avoid, so the review does not have to guess. Add --note.' : 'no note and no detect rule: an agent has only the title to judge by. Add --note.');
  }
  return { ok: true, entry, file, warnings };
}

/** @typedef {string | {name?: string, data: Buffer}} ImageInput   a path, or bytes that arrived over the local API */

/** What kind of picture these bytes are, by their first bytes rather than by a name. */
export function sniffImage(/** @type {Buffer} */ b) {
  if (b.length >= 8 && b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(4) === 0x0d0a1a0a) return '.png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return '.jpg';
  if (b.length >= 6 && (b.subarray(0, 6).toString('latin1') === 'GIF87a' || b.subarray(0, 6).toString('latin1') === 'GIF89a')) return '.gif';
  if (b.length >= 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return '.webp';
  return null;
}

/**
 * Check pictures before anything is written.
 * @param {string} root
 * @param {ImageInput[]} items
 * @returns {{ok: true, images: {ext: string, from?: string, data?: Buffer}[]} | {ok: false, error: string}}
 */
function prepareImages(root, items) {
  /** @type {{ext: string, from?: string, data?: Buffer}[]} */
  const images = [];
  const tooBig = `larger than ${MAX_IMAGE_BYTES / 1024 / 1024} MB`;
  for (const item of items) {
    if (typeof item === 'string') {
      const abs = path.resolve(root, item.replace(/^~(?=$|\/)/, os.homedir()));
      const ext = path.extname(abs).toLowerCase();
      if (!IMAGE_EXT.has(ext)) return { ok: false, error: `${item}: screenshots must be png, jpg, webp or gif` };
      let st;
      try {
        st = fs.statSync(abs);
      } catch {
        return { ok: false, error: `${item}: file not found` };
      }
      if (!st.isFile()) return { ok: false, error: `${item}: not a file` };
      if (st.size > MAX_IMAGE_BYTES) return { ok: false, error: `${item}: ${tooBig}` };
      images.push({ ext: ext === '.jpeg' ? '.jpg' : ext, from: abs });
    } else {
      const label = item?.name || 'the picture';
      if (!item || !Buffer.isBuffer(item.data) || item.data.length === 0) return { ok: false, error: `${label}: no data` };
      if (item.data.length > MAX_IMAGE_BYTES) return { ok: false, error: `${label}: ${tooBig}` };
      const ext = sniffImage(item.data);
      if (!ext) return { ok: false, error: `${label}: not a png, jpg, webp or gif picture` };
      images.push({ ext, data: item.data });
    }
  }
  return { ok: true, images };
}

function writeImage(/** @type {string} */ file, /** @type {{from?: string, data?: Buffer}} */ img) {
  if (img.data) fs.writeFileSync(file, img.data);
  else if (img.from) fs.copyFileSync(img.from, file);
}

/** Pictures in a directory that entries other than `exceptFile` list by name. */
function sharedImages(/** @type {string} */ dir, /** @type {string} */ exceptFile) {
  /** @type {Set<string>} */
  const names = new Set();
  let files = [];
  try {
    files = fs.readdirSync(dir);
  } catch {
    return names;
  }
  for (const other of files) {
    if (!other.endsWith('.json') || path.join(dir, other) === exceptFile) continue;
    const res = readJson(path.join(dir, other));
    if (res.ok) for (const n of strs(res.value?.images)) names.add(n);
  }
  return names;
}

/**
 * Find an entry's file in the dictionaries, as they are on disk.
 * @param {string} root
 * @param {string} id
 * @param {'personal'|'project'} [scope]
 * @returns {{ok: true, found: {scope: 'personal'|'project', list: 'avoid'|'like', file: string}[]} | {ok: false, error: string}}
 */
function locate(root, id, scope) {
  if (!ID_RE.test(id)) return { ok: false, error: `"${id}" is not an entry id` };
  /** @type {{scope: 'personal'|'project', list: 'avoid'|'like', file: string}[]} */
  const found = [];
  for (const sc of /** @type {const} */ (['project', 'personal'])) {
    if (scope && scope !== sc) continue;
    const base = sc === 'project' ? projectDir(root) : personalDir();
    for (const list of LISTS) {
      const file = path.join(base, list, `${id}.json`);
      if (exists(file) && !found.some((f) => f.file === file)) found.push({ scope: sc, list, file });
    }
  }
  if (!found.length) return { ok: false, error: `no entry "${id}"${scope ? ` in the ${scope} dictionary` : ''}` };
  if (new Set(found.map((f) => f.scope)).size > 1) return { ok: false, error: `"${id}" exists in both dictionaries; say which with --project or --personal` };
  return { ok: true, found };
}

/**
 * Change an entry in place: its words, tags, weight, pictures, or the list it is on.
 * Fields that are not given stay as they are.
 * @param {string} root
 * @param {string} id
 * @param {{scope?: 'personal'|'project', title?: string, note?: string, platforms?: string[], tags?: string[], weight?: number, source?: string, list?: 'avoid'|'like', detect?: unknown, addImages?: ImageInput[], removeImages?: string[]}} patch
 * @returns {{ok: true, entry: TasteEntry, file: string} | {ok: false, error: string}}
 */
export function updateEntry(root, id, patch) {
  const where = locate(root, id, patch.scope);
  if (!where.ok) return where;
  const from = where.found[0];
  const res = readJson(from.file);
  if (!res.ok || !res.value || typeof res.value !== 'object') return { ok: false, error: `${displayPath(from.file, root)} is not valid JSON; fix the file first` };
  /** @type {Record<string, any>} */
  const json = { ...res.value };

  if (patch.title != null) {
    if (!str(patch.title)) return { ok: false, error: 'an entry needs a title' };
    json.title = str(patch.title);
  }
  if (patch.note != null) json.note = str(patch.note);
  if (patch.source != null) json.source = str(patch.source);
  if (patch.platforms) json.platforms = patch.platforms.length ? patch.platforms.map((p) => p.toLowerCase()) : ['any'];
  if (patch.tags) json.tags = patch.tags;
  for (const key of ['note', 'source', 'tags']) if (json[key] == null || json[key].length === 0) delete json[key];

  const list = patch.list ?? from.list;
  if (!LISTS.includes(list)) return { ok: false, error: 'the list is "avoid" or "like"' };
  const fromDir = path.dirname(from.file);
  const toDir = path.join(path.dirname(fromDir), list);
  const file = path.join(toDir, `${id}.json`);
  if (list !== from.list && exists(file)) return { ok: false, error: `"${id}" already exists in the ${list} list` };
  if (list === 'avoid') {
    if (patch.weight != null) json.weight = patch.weight;
    else if (json.weight == null) json.weight = DEFAULT_WEIGHT;
    if (patch.detect !== undefined) json.detect = patch.detect;
    if (json.detect == null || (Array.isArray(json.detect) && !json.detect.length)) delete json.detect;
  } else {
    // weights and detect rules only mean something on the blacklist
    delete json.weight;
    delete json.detect;
  }

  // pictures: what the entry has now, minus what goes, plus what is new
  /** @type {{problems: {message: string, file: string}[]}} */
  const scratch = { problems: [] };
  const now = normalizeEntry(res.value, { id, list: from.list, scope: from.scope, file: from.file, images: safeList(fromDir) }, scratch)?.images.map((i) => i.name) ?? [];
  const going = new Set((patch.removeImages ?? []).filter((n) => now.includes(n)));
  const keep = now.filter((n) => !going.has(n));
  const prepared = prepareImages(root, patch.addImages ?? []);
  if (!prepared.ok) return prepared;
  // new pictures are named after the entry: <id>.png, <id>-2.jpg, … (the next free one, whatever the type)
  const stem = (/** @type {string} */ n) => n.replace(/\.[^.]+$/, '');
  const taken = new Set([...now, ...safeList(toDir)].map(stem));
  const added = prepared.images.map((img) => {
    let base = id;
    for (let n = 2; taken.has(base); n++) base = `${id}-${n}`;
    taken.add(base);
    return { ...img, name: `${base}${img.ext}` };
  });
  const names = [...keep, ...added.map((a) => a.name)];
  if (names.length) json.images = names;
  else delete json.images;

  /** @type {{problems: {message: string, file: string}[]}} */
  const sink = { problems: [] };
  const entry = normalizeEntry(json, { id, list, scope: from.scope, file, images: names }, sink);
  if (!entry || sink.problems.length) return { ok: false, error: (sink.problems[0]?.message ?? 'invalid entry').replace(/; (using \d+|ignored)$/, '') };

  fs.mkdirSync(toDir, { recursive: true });
  const shared = sharedImages(fromDir, from.file);
  for (const a of added) writeImage(path.join(toDir, a.name), a);
  if (toDir !== fromDir) {
    for (const n of keep) {
      if (shared.has(n)) fs.copyFileSync(path.join(fromDir, n), path.join(toDir, n));
      else fs.renameSync(path.join(fromDir, n), path.join(toDir, n));
    }
  }
  writeJson(file, json);
  if (file !== from.file) fs.rmSync(from.file, { force: true });
  for (const n of going) if (!shared.has(n)) fs.rmSync(path.join(fromDir, n), { force: true });
  return { ok: true, entry, file };
}

const safeList = (/** @type {string} */ dir) => {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
};

/**
 * Set the score at which a proposal is sent back.
 * @param {string} root
 * @param {number} limit
 * @param {'personal'|'project'} [scope]
 * @returns {{ok: true, file: string} | {ok: false, error: string}}
 */
export function setLimit(root, limit, scope = 'personal') {
  if (!(Number.isFinite(limit) && limit >= 1 && limit <= 100)) return { ok: false, error: 'the limit is a number from 1 to 100' };
  const file = path.join(scope === 'project' ? projectDir(root) : personalDir(), 'taste.json');
  const res = readJson(file);
  const value = res.ok && res.value && typeof res.value === 'object' && !Array.isArray(res.value) ? res.value : { schema: 'redesign/taste@1' };
  value.limit = Math.round(limit);
  writeJson(file, value);
  return { ok: true, file };
}

/** Files named after an entry in its directory: `<id>.png`, `<id>-2.jpg`, … */
function ownImages(/** @type {string} */ dir, /** @type {string} */ id) {
  const own = new RegExp(`^${id}(?:-\\d+)?\\.(?:png|jpe?g|webp|gif)$`, 'i');
  try {
    return fs.readdirSync(dir).filter((n) => own.test(n));
  } catch {
    return [];
  }
}

/**
 * Delete an entry and its screenshots.
 * @param {string} root
 * @param {string} id
 * @param {{scope?: 'personal'|'project'}} [opts]
 * @returns {{ok: true, removed: string[]} | {ok: false, error: string}}
 */
export function removeEntry(root, id, opts = {}) {
  // read the directories directly: a project entry hides the personal one with the same id
  const where = locate(root, id, opts.scope);
  if (!where.ok) return where;
  /** @type {string[]} */
  const removed = [];
  for (const { file } of where.found) {
    const dir = path.dirname(file);
    const listed = readJson(file);
    const names = new Set(ownImages(dir, id));
    if (listed.ok) for (const n of strs(listed.value?.images)) if (n === path.basename(n) && IMAGE_EXT.has(path.extname(n).toLowerCase())) names.add(n);
    // a picture another entry also lists stays
    for (const n of sharedImages(dir, file)) names.delete(n);
    for (const target of [file, ...[...names].map((n) => path.join(dir, n))]) {
      try {
        fs.rmSync(target);
        removed.push(target);
      } catch {
        /* already gone */
      }
    }
  }
  return { ok: true, removed };
}

/**
 * Create a dictionary, optionally with the starter blacklist of common
 * "AI-looking" traits. Existing entries are never overwritten.
 * @param {string} root
 * @param {{scope?: 'personal'|'project', empty?: boolean, lang?: string}} [opts]
 */
export function initDictionary(root, opts = {}) {
  const base = opts.scope === 'project' ? projectDir(root) : personalDir();
  for (const list of LISTS) fs.mkdirSync(path.join(base, list), { recursive: true });
  const settings = path.join(base, 'taste.json');
  if (!exists(settings)) writeJson(settings, { schema: 'redesign/taste@1', limit: DEFAULT_LIMIT });
  /** @type {string[]} */
  const added = [];
  /** @type {string[]} */
  const skipped = [];
  if (!opts.empty) {
    const lang = (opts.lang ?? '').toLowerCase().startsWith('ja') ? 'ja' : 'en';
    const dir = path.join(PKG_ROOT, 'taste', 'starter');
    for (const name of isDir(dir) ? fs.readdirSync(dir).sort() : []) {
      if (!name.endsWith('.json')) continue;
      const res = readJson(path.join(dir, name));
      if (!res.ok) continue;
      const src = res.value;
      const id = name.slice(0, -5);
      const list = src.list === 'like' ? 'like' : 'avoid';
      const file = path.join(base, list, `${id}.json`);
      if (exists(file) || exists(path.join(base, list === 'avoid' ? 'like' : 'avoid', `${id}.json`))) {
        skipped.push(id);
        continue;
      }
      const pick = (/** @type {any} */ v) => (v && typeof v === 'object' ? v[lang] ?? v.en : v);
      /** @type {Record<string, unknown>} */
      const json = { schema: 'redesign/taste-entry@1', title: pick(src.title), note: pick(src.note), platforms: src.platforms ?? ['any'] };
      if (src.tags) json.tags = src.tags;
      if (list === 'avoid') json.weight = src.weight ?? DEFAULT_WEIGHT;
      if (src.detect) json.detect = src.detect;
      json.source = 'redesign starter';
      writeJson(file, json);
      added.push(id);
    }
  }
  return { dir: base, added, skipped };
}

// ---- text for agents and people ----------------------------------------------------

/**
 * The dictionary as an agent should read it before designing.
 * @param {Taste} taste
 * @param {{platforms?: Set<string> | null, root: string, label?: string}} opts   platforms null = everything
 */
export function formatBrief(taste, opts) {
  const pick = (/** @type {'avoid'|'like'} */ list) => taste.entries.filter((e) => e.list === list && (!opts.platforms || applies(e, opts.platforms)));
  const avoid = pick('avoid');
  const like = pick('like');
  /** @type {string[]} */
  const out = [];
  out.push(`# Taste dictionary${opts.label ? ` — ${opts.label}` : ''}`, '');
  out.push(`What the user wants their designs to look like, and not look like, in their own words. ${avoid.length} to avoid, ${like.length} they like.`);
  out.push('');
  if (avoid.length) {
    out.push(`## Avoid (the user's blacklist)`, '');
    out.push(`Each entry has a weight. A proposal whose matched weights add up to ${taste.limit} or more fails \`redesign check\` and must be reworked.`, '');
    for (const e of avoid) out.push(...entryLines(e, opts.root));
  }
  if (like.length) {
    out.push(`## Like (the user's whitelist)`, '');
    out.push('Direction, not templates: take the principle behind each one (rhythm, restraint, hierarchy, tone). Never copy a specific app\'s screens, name, logo or artwork.', '');
    for (const e of like) out.push(...entryLines(e, opts.root));
  }
  if (!avoid.length && !like.length) out.push('No entries apply to this platform.', '');
  return out.join('\n').trimEnd();
}

/** @param {TasteEntry} e @param {string} root */
function entryLines(e, root) {
  const tags = [e.platforms.join('+'), ...e.tags.map((t) => `#${t}`)].join(' ');
  const how = e.list === 'like' ? '' : e.detect.length ? '  — checked automatically' : '  — you judge this one';
  const lines = [`- ${e.list === 'avoid' ? `[${e.weight}] ` : ''}\`${e.id}\` ${e.title}  (${tags})${how}`];
  if (e.note) for (const l of e.note.split('\n')) lines.push(`    ${l}`);
  else if (e.images.length) lines.push('    (no description yet: go by the picture, and offer the user to write one)');
  if (e.detect.length) lines.push(`    detected by: ${e.detect.map(describeRule).join(' · ')}`);
  if (e.source) lines.push(`    source: ${e.source}`);
  for (const img of e.images) lines.push(`    image: ${img.file}`);
  lines.push('');
  return lines;
}
