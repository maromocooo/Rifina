// @ts-check
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DIR_NAME, readJson, readText, isDir, ID_RE } from '../util.mjs';
import { scanHtml, textStrings, sanitizeFragment, bodyOf } from './html.mjs';
import { normalizeTheme } from './theme.mjs';
import { normalizeDevice } from './devices.mjs';
import { validateProject } from './validate.mjs';
import { loadTaste, evaluateDesign } from './taste.mjs';
import { loadTranslations } from './i18n.mjs';

/** `data-goto` values that are valid but do not lead to another screen. */
export const SPECIAL_GOTO = new Set(['back', 'close', 'dismiss', 'external', 'none']);
export const SCREEN_KINDS = ['screen', 'sheet', 'cover', 'dialog'];
export const EDGE_TYPES = ['push', 'sheet', 'cover', 'dialog', 'tab', 'replace', 'auto'];
export const NAV_TYPES = ['tabs', 'drawer', 'sidebar', 'topbar', 'none'];

const KIND_ALIASES = /** @type {Record<string, string>} */ ({
  push: 'screen', page: 'screen', tab: 'screen', root: 'screen', view: 'screen', stack: 'screen',
  modal: 'sheet', bottomsheet: 'sheet', 'bottom-sheet': 'sheet', drawer: 'sheet',
  fullscreen: 'cover', 'full-screen': 'cover', fullscreencover: 'cover', 'fullscreen-cover': 'cover',
  alert: 'dialog', popover: 'dialog', menu: 'dialog', actionsheet: 'dialog', 'action-sheet': 'dialog', confirm: 'dialog',
});
const EDGE_ALIASES = /** @type {Record<string, string>} */ ({
  modal: 'sheet', present: 'sheet', fullscreen: 'cover', fullscreencover: 'cover', alert: 'dialog', popover: 'dialog',
  link: 'push', navigate: 'push', show: 'push', redirect: 'replace', switch: 'tab', automatic: 'auto',
});
const IMPORTANCE = /** @type {Record<string, string>} */ ({
  core: 'core', primary: 'core', main: 'core', high: 'core',
  regular: 'regular', secondary: 'regular', normal: 'regular', medium: 'regular',
  rare: 'rare', minor: 'rare', peripheral: 'rare', low: 'rare',
});

/**
 * @typedef {object} Diagnostic
 * @property {'error'|'warning'|'info'} level
 * @property {string} code
 * @property {string} scope     'project' | 'inventory' | 'current' | `proposal:<id>`
 * @property {string} message
 * @property {string} [fix]     what to change, written for the agent
 * @property {string} [file]    path relative to the project root
 * @property {number} [line]
 */

/**
 * @typedef {object} Feature
 * @property {string} id
 * @property {string} name
 * @property {string} description
 * @property {string} group
 * @property {'core'|'regular'|'rare'} importance
 * @property {'ui'|'system'} kind
 * @property {{file: string, line?: number, symbol?: string}[]} sources
 * @property {string} notes
 */

/**
 * @typedef {object} Hotspot
 * @property {string} to          screen id or a SPECIAL_GOTO value
 * @property {string} type        edge type
 * @property {string} label
 * @property {string[]} parts     the strings the label is made of
 * @property {string[]} features
 * @property {number} line
 */

/**
 * @typedef {object} Screen
 * @property {string} id
 * @property {string} title
 * @property {'screen'|'sheet'|'cover'|'dialog'} kind
 * @property {'large'|'medium'|'small'} size   sheet height
 * @property {string | null} file       fragment path relative to the project root
 * @property {string | null} image      screenshot path relative to the project root
 * @property {boolean} hasVisual
 * @property {boolean | null} navOverride
 * @property {boolean} nav              global navigation is shown on this screen
 * @property {string} summary
 * @property {string} notes
 * @property {string[]} replaces
 * @property {{file?: string, symbol?: string, symbols?: string[], route?: string, line?: number} | null} source
 * @property {string[]} declaredFeatures  from JSON (current design only)
 * @property {string[]} features          every feature present on the screen
 * @property {Hotspot[]} hotspots
 * @property {import('./html.mjs').HtmlScan | null} html
 * @property {string[]} strings           every distinct piece of text in the fragment
 * @property {number | null} depth        taps from the entry screen
 * @property {string} rev                 content hash, for cache-busting
 */

/**
 * @typedef {object} Edge
 * @property {string} from
 * @property {string} to
 * @property {string} type
 * @property {string} label
 * @property {string[]} parts     the strings the label is made of
 * @property {'hotspot'|'declared'} origin
 */

/**
 * @typedef {object} Design
 * @property {string} id                'current' or the proposal id
 * @property {'current'|'proposal'} kind
 * @property {string} scope             diagnostic scope
 * @property {string} dir               absolute directory holding the design's files
 * @property {string} relDir            same, relative to the project root
 * @property {string} name
 * @property {string} tagline
 * @property {string} strategy
 * @property {string} concept
 * @property {string[]} addresses
 * @property {string[]} tradeoffs
 * @property {import('./theme.mjs').Theme} theme
 * @property {{type: string, items: {screen: string, label: string, icon: string}[], persist: boolean}} navigation
 * @property {string | null} entry
 * @property {Screen[]} screens
 * @property {Edge[]} edges
 * @property {Record<string, string[]>} featureMap    feature id → screen ids
 * @property {{id: string, reason: string}[]} dropped
 * @property {{id: string, name: string, description: string}[]} added
 * @property {Record<string, string>} featureNotes
 * @property {Metrics} metrics
 * @property {boolean} loaded           false when its JSON could not be read
 * @property {string[]} inspiredBy      like-entries of the taste dictionary this proposal draws on
 * @property {import('./taste.mjs').DesignTaste | null} taste   score against the avoid list (proposals only, when a dictionary exists)
 */

/**
 * @typedef {object} Metrics
 * @property {number} screens
 * @property {number} transitions
 * @property {number} maxDepth
 * @property {string[]} unreachable
 * @property {Record<string, number | null>} taps   feature id → taps from entry (null = not reachable / not placed)
 * @property {number | null} coreAvgTaps
 * @property {number} placed          ui features placed
 * @property {number} total           ui features in the inventory
 */

/**
 * @typedef {object} Project
 * @property {string} root
 * @property {string} dir
 * @property {boolean} exists
 * @property {import('../scan/index.mjs').ScanResult | null} scan
 * @property {boolean} hasInventory
 * @property {any} app
 * @property {{request: string, goals: string[], constraints: string[], proposalCount: number}} brief
 * @property {import('./devices.mjs').Device} device
 * @property {Feature[]} features
 * @property {{id: string, title: string, detail: string, severity: string, screens: string[], features: string[]}[]} painPoints
 * @property {string[]} components
 * @property {{key: string, reason: string}[]} ignored
 * @property {Design | null} current
 * @property {Design[]} proposals
 * @property {Diagnostic[]} diagnostics
 * @property {any} feedback
 * @property {import('./taste.mjs').Taste} taste   the user's taste dictionary (personal + project)
 * @property {import('./i18n.mjs').Translations} translations   the language the content is written in, and its translations
 * @property {{lang: string, tr: (text: string, scope?: string) => string, base: Project}} [i18n]   set on a translated view of a project (see `localize`)
 * @property {string} version   changes whenever anything under .redesign changes
 */

/** Small helper that accumulates diagnostics. */
export class Diag {
  constructor() {
    /** @type {Diagnostic[]} */
    this.items = [];
  }
  /**
   * @param {Diagnostic['level']} level @param {string} code @param {string} scope @param {string} message
   * @param {{fix?: string, file?: string, line?: number}} [extra]
   */
  add(level, code, scope, message, extra = {}) {
    this.items.push({ level, code, scope, message, ...extra });
  }
  /** @param {string} code @param {string} scope @param {string} message @param {{fix?: string, file?: string, line?: number}} [extra] */
  error(code, scope, message, extra) {
    this.add('error', code, scope, message, extra);
  }
  /** @param {string} code @param {string} scope @param {string} message @param {{fix?: string, file?: string, line?: number}} [extra] */
  warn(code, scope, message, extra) {
    this.add('warning', code, scope, message, extra);
  }
}

const str = (/** @type {unknown} */ v, fallback = '') => (typeof v === 'string' ? v.trim() : fallback);
const arr = (/** @type {unknown} */ v) => (Array.isArray(v) ? v : []);
const strs = (/** @type {unknown} */ v) => arr(v).filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim());
const slugify = (/** @type {string} */ s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'id';

/**
 * Load, normalize, derive and validate everything under `<root>/.redesign`.
 * Never throws for bad input: problems come back as diagnostics.
 * @param {string} root
 * @returns {Project}
 */
export function loadProject(root) {
  const dir = path.join(root, DIR_NAME);
  const diag = new Diag();
  /** @type {Project} */
  const project = {
    root,
    dir,
    exists: isDir(dir),
    scan: null,
    hasInventory: false,
    app: {},
    brief: { request: '', goals: [], constraints: [], proposalCount: 3 },
    device: normalizeDevice(null).device,
    features: [],
    painPoints: [],
    components: [],
    ignored: [],
    current: null,
    proposals: [],
    diagnostics: diag.items,
    feedback: { selected: null, items: [] },
    taste: loadTaste(root),
    translations: { source: null, catalogs: [], problems: [] },
    version: '',
  };
  if (!project.exists) return finish(project);

  const scanJson = readJson(path.join(dir, 'scan.json'));
  if (scanJson.ok && scanJson.value && Array.isArray(scanJson.value.candidates)) project.scan = scanJson.value;

  const fb = readJson(path.join(dir, 'feedback.json'));
  if (fb.ok && fb.value && typeof fb.value === 'object') {
    project.feedback = { selected: typeof fb.value.selected === 'string' ? fb.value.selected : null, items: arr(fb.value.items) };
  }

  const invFile = `${DIR_NAME}/inventory.json`;
  const inv = readJson(path.join(dir, 'inventory.json'));
  if (!inv.ok) {
    if (!inv.missing) diag.error('E_JSON', 'inventory', `inventory.json is not valid JSON: ${inv.error}`, { file: invFile, fix: 'Fix the syntax error and run `redesign check` again.' });
  } else if (!inv.value || typeof inv.value !== 'object' || Array.isArray(inv.value)) {
    diag.error('E_SCHEMA', 'inventory', 'inventory.json must contain a JSON object', { file: invFile });
  } else {
    project.hasInventory = true;
    readInventory(project, inv.value, diag);
  }

  project.translations = loadTranslations(root, project.app.language ?? null);

  const propRoot = path.join(dir, 'proposals');
  if (isDir(propRoot)) {
    const ids = fs
      .readdirSync(propRoot, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
      .map((e) => e.name)
      .sort();
    for (const id of ids) project.proposals.push(readProposal(project, id, diag));
  }

  for (const d of [project.current, ...project.proposals]) if (d) derive(d, project);
  if (project.taste.active && project.hasInventory) {
    for (const d of project.proposals) if (d.loaded) d.taste = evaluateDesign(project, d, project.taste, d.inspiredBy);
  }
  validateProject(project, diag);
  return finish(project);
}

function finish(/** @type {Project} */ project) {
  const order = { error: 0, warning: 1, info: 2 };
  project.diagnostics.sort((a, b) => order[a.level] - order[b.level]);
  const h = crypto.createHash('sha1');
  h.update(JSON.stringify([project.app, project.brief, project.features, project.painPoints, project.feedback]));
  for (const d of [project.current, ...project.proposals]) {
    if (!d) continue;
    h.update(JSON.stringify([d.id, d.name, d.tagline, d.concept, d.theme, d.navigation, d.entry, d.dropped, d.added, d.tradeoffs, d.addresses]));
    for (const s of d.screens) h.update(`${s.id}:${s.rev}:${s.title}:${s.kind}:${s.notes}`);
    if (d.taste) h.update(JSON.stringify(d.taste));
  }
  h.update(JSON.stringify(project.taste.entries.map((e) => [e.id, e.list, e.title, e.note, e.weight, e.platforms, e.tags, e.images.length])));
  h.update(JSON.stringify(project.translations.catalogs.map((c) => [c.lang, c.requested, [...c.strings], [...c.scoped].map(([k, m]) => [k, [...m]])])));
  h.update(String(project.diagnostics.length));
  project.version = h.digest('hex').slice(0, 12);
  return project;
}

/** @param {Project} project @param {any} raw @param {Diag} diag */
function readInventory(project, raw, diag) {
  const file = `${DIR_NAME}/inventory.json`;
  const app = raw.app && typeof raw.app === 'object' ? raw.app : {};
  if (!raw.app || typeof raw.app !== 'object') diag.error('E_SCHEMA', 'inventory', '"app" is missing', { file, fix: 'Add "app": {"name", "summary", "platform", "device", "language"}.' });
  project.app = {
    name: str(app.name) || str(project.scan?.app?.name) || 'App',
    summary: str(app.summary),
    platform: str(app.platform),
    stack: str(app.stack),
    language: str(app.language),
  };
  const dev = normalizeDevice(app.device ?? project.scan?.app?.device);
  project.device = dev.device;
  if (dev.problem) diag.error('E_SCHEMA', 'inventory', `app.device: ${dev.problem}`, { file });
  if (!str(app.summary)) diag.warn('W_SCHEMA', 'inventory', 'app.summary is empty', { file, fix: 'Describe in one sentence what the app is for.' });

  const brief = raw.brief && typeof raw.brief === 'object' ? raw.brief : {};
  const count = Number(brief.proposalCount);
  project.brief = {
    request: str(brief.request),
    goals: strs(brief.goals),
    constraints: strs(brief.constraints),
    proposalCount: Number.isInteger(count) && count >= 1 && count <= 8 ? count : 3,
  };

  // features
  const seen = new Set();
  for (const [i, f] of arr(raw.features).entries()) {
    const at = `features[${i}]`;
    if (!f || typeof f !== 'object') {
      diag.error('E_SCHEMA', 'inventory', `${at} must be an object`, { file });
      continue;
    }
    const id = str(f.id);
    if (!checkId(id, at, 'inventory', file, diag, seen)) continue;
    const kind = str(f.kind, 'ui').toLowerCase();
    const importance = IMPORTANCE[str(f.importance, 'regular').toLowerCase()];
    if (!str(f.name)) diag.error('E_SCHEMA', 'inventory', `${at} ("${id}") needs a "name"`, { file });
    if (kind !== 'ui' && kind !== 'system') diag.error('E_SCHEMA', 'inventory', `${at}.kind must be "ui" or "system" (got "${kind}")`, { file });
    if (!importance) diag.error('E_SCHEMA', 'inventory', `${at}.importance must be "core", "regular" or "rare"`, { file });
    project.features.push({
      id,
      name: str(f.name) || id,
      description: str(f.description),
      group: str(f.group),
      importance: /** @type {Feature['importance']} */ (importance ?? 'regular'),
      kind: kind === 'system' ? 'system' : 'ui',
      sources: arr(f.sources)
        .filter((s) => s && typeof s === 'object' && typeof s.file === 'string')
        .map((s) => ({ file: s.file, ...(Number.isInteger(s.line) ? { line: s.line } : {}), ...(typeof s.symbol === 'string' ? { symbol: s.symbol } : {}) })),
      notes: str(f.notes),
    });
  }
  if (!Array.isArray(raw.features) || project.features.length === 0) {
    diag.error('E_SCHEMA', 'inventory', '"features" is empty', { file, fix: 'List every user-facing feature and every system-level feature (notifications, widgets, sync…).' });
  }

  for (const [i, p] of arr(raw.painPoints).entries()) {
    if (!p || typeof p !== 'object') continue;
    project.painPoints.push({
      id: str(p.id) || `p${i + 1}`,
      title: str(p.title) || str(p.detail).slice(0, 40),
      detail: str(p.detail),
      severity: ['high', 'medium', 'low'].includes(str(p.severity)) ? str(p.severity) : 'medium',
      screens: strs(p.screens),
      features: strs(p.features),
    });
  }

  project.components = strs(raw.components);
  for (const ig of arr(raw.ignored)) {
    if (typeof ig === 'string') project.ignored.push({ key: ig, reason: '' });
    else if (ig && typeof ig === 'object') {
      const key = str(ig.symbol) || str(ig.route) || str(ig.key);
      if (key) project.ignored.push({ key, reason: str(ig.reason) });
    }
  }

  project.current = readDesign({
    project,
    diag,
    id: 'current',
    kind: 'current',
    scope: 'current',
    raw,
    relDir: `${DIR_NAME}/current`,
    jsonFile: file,
    themeRaw: app.theme,
    loaded: true,
  });
}

/** @param {Project} project @param {string} id @param {Diag} diag */
function readProposal(project, id, diag) {
  const relDir = `${DIR_NAME}/proposals/${id}`;
  const jsonFile = `${relDir}/proposal.json`;
  const scope = `proposal:${id}`;
  const res = readJson(path.join(project.root, jsonFile));
  /** @type {any} */
  let raw = {};
  let loaded = true;
  if (!res.ok) {
    loaded = false;
    if (res.missing) diag.error('E_PROP_MISSING', scope, `proposals/${id}/ has no proposal.json`, { file: jsonFile, fix: 'Write proposal.json (see `redesign guide format`) or remove the directory.' });
    else diag.error('E_JSON', scope, `proposal.json is not valid JSON: ${res.error}`, { file: jsonFile });
  } else if (!res.value || typeof res.value !== 'object' || Array.isArray(res.value)) {
    loaded = false;
    diag.error('E_SCHEMA', scope, 'proposal.json must contain a JSON object', { file: jsonFile });
  } else raw = res.value;

  if (!ID_RE.test(id)) diag.error('E_ID', scope, `proposal directory name "${id}" must be lower-case letters, digits and hyphens`, { fix: `Rename it, e.g. to "${slugify(id)}".` });
  if (loaded && str(raw.id) && str(raw.id) !== id) {
    diag.error('E_ID', scope, `proposal.json has id "${raw.id}" but lives in proposals/${id}/`, { file: jsonFile, fix: `Set "id": "${id}".` });
  }

  const design = readDesign({ project, diag, id, kind: 'proposal', scope, raw, relDir, jsonFile, themeRaw: raw.theme, loaded });
  if (!loaded) return design;

  design.name = str(raw.name) || `Proposal ${id.toUpperCase()}`;
  design.tagline = str(raw.tagline);
  design.strategy = str(raw.strategy);
  design.concept = str(raw.concept);
  design.addresses = strs(raw.addresses);
  design.tradeoffs = strs(raw.tradeoffs);
  design.inspiredBy = strs(raw.inspiredBy);
  if (!str(raw.name)) diag.error('E_SCHEMA', scope, '"name" is missing', { file: jsonFile, fix: 'Give the proposal a short, descriptive name.' });
  if (!str(raw.concept)) diag.error('E_SCHEMA', scope, '"concept" is missing', { file: jsonFile, fix: 'Explain the idea in 2–4 sentences: what changes structurally and who benefits.' });
  if (design.tradeoffs.length === 0) diag.warn('W_SCHEMA', scope, '"tradeoffs" is empty', { file: jsonFile, fix: 'Every redesign costs something. Name at least one honest downside.' });

  const feats = raw.features && typeof raw.features === 'object' && !Array.isArray(raw.features) ? raw.features : {};
  if (Array.isArray(raw.features)) diag.error('E_SCHEMA', scope, '"features" must be an object: {"dropped": [], "added": [], "notes": {}}', { file: jsonFile });
  for (const d of arr(feats.dropped)) {
    if (typeof d === 'string') design.dropped.push({ id: d, reason: '' });
    else if (d && typeof d === 'object' && str(d.id)) design.dropped.push({ id: str(d.id), reason: str(d.reason) });
  }
  for (const a of arr(feats.added)) {
    if (a && typeof a === 'object' && str(a.id)) design.added.push({ id: str(a.id), name: str(a.name) || str(a.id), description: str(a.description) });
  }
  if (feats.notes && typeof feats.notes === 'object') {
    for (const [k, v] of Object.entries(feats.notes)) if (typeof v === 'string') design.featureNotes[k] = v;
  }
  return design;
}

/**
 * Shared reader for the current design (from inventory.json) and proposals.
 * @param {{project: Project, diag: Diag, id: string, kind: 'current'|'proposal', scope: string, raw: any, relDir: string, jsonFile: string, themeRaw: any, loaded: boolean}} o
 * @returns {Design}
 */
function readDesign(o) {
  const { project, diag, raw, scope, relDir, jsonFile } = o;
  /** @type {Design} */
  const design = {
    id: o.id,
    kind: o.kind,
    scope,
    dir: path.join(project.root, relDir),
    relDir,
    name: o.kind === 'current' ? 'Current' : '',
    tagline: '',
    strategy: '',
    concept: '',
    addresses: [],
    tradeoffs: [],
    theme: normalizeTheme(o.themeRaw),
    navigation: { type: 'none', items: [], persist: false },
    entry: null,
    screens: [],
    edges: [],
    featureMap: {},
    dropped: [],
    added: [],
    featureNotes: {},
    metrics: { screens: 0, transitions: 0, maxDepth: 0, unreachable: [], taps: {}, coreAvgTaps: null, placed: 0, total: 0 },
    loaded: o.loaded,
    inspiredBy: [],
    taste: null,
  };

  // screens
  const seen = new Set();
  for (const [i, s] of arr(raw.screens).entries()) {
    const at = `screens[${i}]`;
    if (!s || typeof s !== 'object') {
      diag.error('E_SCHEMA', scope, `${at} must be an object`, { file: jsonFile });
      continue;
    }
    const id = str(s.id);
    if (!checkId(id, at, scope, jsonFile, diag, seen)) continue;
    if (SPECIAL_GOTO.has(id)) {
      diag.error('E_ID', scope, `screen id "${id}" is reserved (it is a special data-goto value)`, { file: jsonFile, fix: 'Pick a different id.' });
      continue;
    }
    const rawKind = str(s.kind, 'screen').toLowerCase();
    const kind = SCREEN_KINDS.includes(rawKind) ? rawKind : KIND_ALIASES[rawKind];
    if (!kind) diag.error('E_SCHEMA', scope, `${at} ("${id}"): kind "${rawKind}" is not one of ${SCREEN_KINDS.join(', ')}`, { file: jsonFile });

    /** @type {Screen} */
    const screen = {
      id,
      title: str(s.title) || id,
      kind: /** @type {Screen['kind']} */ (kind ?? 'screen'),
      size: /** @type {Screen['size']} */ (['medium', 'small'].includes(str(s.size)) ? str(s.size) : 'large'),
      file: null,
      image: null,
      hasVisual: false,
      navOverride: typeof s.nav === 'boolean' ? s.nav : null,
      nav: false,
      summary: str(s.summary),
      notes: str(s.notes),
      replaces: strs(s.replaces),
      source: s.source && typeof s.source === 'object' ? s.source : null,
      declaredFeatures: strs(s.features),
      features: [],
      hotspots: [],
      html: null,
      strings: [],
      depth: null,
      rev: '',
    };
    if (!str(s.title)) diag.warn('W_SCHEMA', scope, `${at} ("${id}") has no "title"`, { file: jsonFile });

    // fragment
    const declared = str(s.file);
    const candidate = declared || `screens/${id}.html`;
    const resolved = resolveInside(design.dir, candidate, project.dir);
    let fragment = /** @type {string | null} */ (null);
    if (!resolved) {
      diag.error('E_SCREEN_FILE', scope, `${at} ("${id}"): file "${candidate}" points outside ${DIR_NAME}/`, { file: jsonFile });
    } else {
      fragment = readText(resolved, 512 * 1024);
      if (fragment != null) screen.file = path.relative(project.root, resolved).split(path.sep).join('/');
      else if (declared) {
        diag.error('E_SCREEN_FILE', scope, `screen "${id}": ${relDir}/${candidate} does not exist`, { file: jsonFile, fix: `Write the fragment to ${relDir}/${candidate}.` });
      }
    }
    // screenshot (current design only, optional)
    const img = str(s.image);
    if (img) {
      const ri = resolveInside(design.dir, img, project.dir);
      if (ri && fs.existsSync(ri)) screen.image = path.relative(project.root, ri).split(path.sep).join('/');
      else diag.error('E_SCREEN_FILE', scope, `screen "${id}": image "${img}" was not found under ${relDir}/`, { file: jsonFile });
    }
    if (fragment != null) {
      screen.html = scanHtml(fragment);
      screen.strings = textStrings(sanitizeFragment(bodyOf(fragment)));
      if (screen.html.elements === 0) {
        diag.error('E_SCREEN_FILE', scope, `screen "${id}": ${screen.file} is empty`, { file: screen.file ?? undefined, fix: 'Write the screen content.' });
      }
    }
    screen.hasVisual = Boolean((fragment != null && screen.html && screen.html.elements > 0) || screen.image);
    screen.rev = crypto.createHash('sha1').update((fragment ?? '').replace(/\r\n/g, '\n')).update(img).digest('hex');
    design.screens.push(screen);
  }
  if (design.loaded && design.screens.length === 0) {
    diag.error('E_SCHEMA', scope, '"screens" is empty', { file: jsonFile, fix: 'List every screen as {"id", "title", "kind", "file"}.' });
  }

  // navigation
  const nav = raw.navigation && typeof raw.navigation === 'object' ? raw.navigation : null;
  if (nav) {
    const ids = new Set(design.screens.map((s) => s.id));
    const type = str(nav.type, arr(nav.items).length ? 'tabs' : 'none').toLowerCase();
    if (!NAV_TYPES.includes(type)) diag.error('E_SCHEMA', scope, `navigation.type "${type}" is not one of ${NAV_TYPES.join(', ')}`, { file: jsonFile });
    design.navigation.type = NAV_TYPES.includes(type) ? type : 'tabs';
    design.navigation.persist = nav.persist === true;
    for (const [i, it] of arr(nav.items).entries()) {
      const sid = typeof it === 'string' ? it : str(it?.screen);
      if (!ids.has(sid)) {
        diag.error('E_REF', scope, `navigation.items[${i}] refers to unknown screen "${sid}"`, { file: jsonFile, fix: `Use one of: ${[...ids].join(', ')}` });
        continue;
      }
      const target = /** @type {Screen} */ (design.screens.find((s) => s.id === sid));
      design.navigation.items.push({ screen: sid, label: str(it?.label) || target.title, icon: str(it?.icon) });
    }
    if (design.navigation.type !== 'none' && design.navigation.items.length < 2) {
      diag.warn('W_SCHEMA', scope, `navigation.type is "${design.navigation.type}" but it has fewer than two items`, { file: jsonFile });
    }
    if (design.navigation.type === 'tabs' && design.navigation.items.length > 5) {
      diag.warn('W_NAV', scope, `the tab bar has ${design.navigation.items.length} items; more than five does not fit a phone tab bar`, { file: jsonFile });
    }
  }
  const navIds = new Set(design.navigation.items.map((i) => i.screen));
  // everything a rendered screen depends on besides its own fragment
  const extraCss = design.theme.css ? resolveInside(design.dir, design.theme.css, project.dir) : null;
  if (design.theme.css && (!extraCss || !fs.existsSync(extraCss))) {
    diag.error('E_SCREEN_FILE', scope, `theme.css: "${design.theme.css}" was not found under ${relDir}/`, { file: jsonFile });
  }
  const chrome = JSON.stringify([design.theme, design.navigation, project.device, extraCss ? readText(extraCss) : null]);
  for (const s of design.screens) {
    s.nav = navVisible(design, s, navIds);
    s.rev = crypto.createHash('sha1').update(s.rev).update(chrome).update(`${s.kind}|${s.size}|${s.nav}|${s.title}`).digest('hex').slice(0, 10);
  }

  // entry
  const entry = str(raw.entry);
  if (entry) {
    if (design.screens.some((s) => s.id === entry)) design.entry = entry;
    else diag.error('E_REF', scope, `entry "${entry}" is not a screen id`, { file: jsonFile });
  }
  if (!design.entry) design.entry = design.navigation.items[0]?.screen ?? design.screens[0]?.id ?? null;
  if (!entry && design.screens.length > 1 && design.navigation.items.length === 0) {
    diag.warn('W_SCHEMA', scope, `"entry" is not set; assuming the first screen ("${design.entry}")`, { file: jsonFile });
  }

  // declared transitions
  const ids = new Set(design.screens.map((s) => s.id));
  for (const [i, t] of arr(raw.transitions).entries()) {
    if (!t || typeof t !== 'object') continue;
    const from = str(t.from);
    const to = str(t.to);
    if (!ids.has(from) || !ids.has(to)) {
      diag.error('E_REF', scope, `transitions[${i}]: ${!ids.has(from) ? `unknown "from" screen "${from}"` : `unknown "to" screen "${to}"`}`, { file: jsonFile });
      continue;
    }
    const rawType = str(t.type).toLowerCase();
    const type = EDGE_TYPES.includes(rawType) ? rawType : EDGE_ALIASES[rawType] ?? '';
    if (rawType && !type) diag.error('E_SCHEMA', scope, `transitions[${i}].type "${rawType}" is not one of ${EDGE_TYPES.join(', ')}`, { file: jsonFile });
    const label = str(t.trigger) || str(t.label);
    design.edges.push({ from, to, type: type || defaultEdgeType(design, from, to, navIds), label, parts: label ? [label] : [], origin: 'declared' });
  }
  return design;
}

function checkId(/** @type {string} */ id, /** @type {string} */ at, /** @type {string} */ scope, /** @type {string} */ file, /** @type {Diag} */ diag, /** @type {Set<string>} */ seen) {
  if (!id) {
    diag.error('E_ID', scope, `${at} has no "id"`, { file });
    return false;
  }
  if (!ID_RE.test(id)) {
    diag.error('E_ID', scope, `${at}: id "${id}" must be lower-case letters, digits and hyphens`, { file, fix: `Use "${slugify(id)}".` });
    return false;
  }
  if (seen.has(id)) {
    diag.error('E_ID', scope, `${at}: duplicate id "${id}"`, { file });
    return false;
  }
  seen.add(id);
  return true;
}

/** Resolve `relPath` under `base`, refusing anything that escapes `jail`. */
function resolveInside(/** @type {string} */ base, /** @type {string} */ relPath, /** @type {string} */ jail) {
  if (path.isAbsolute(relPath)) return null;
  const abs = path.resolve(base, relPath);
  const r = path.relative(jail, abs);
  if (r.startsWith('..') || path.isAbsolute(r)) return null;
  return abs;
}

/** Whether the global navigation is drawn on a screen. */
export function navVisible(/** @type {Design} */ design, /** @type {Screen} */ screen, /** @type {Set<string>} */ navIds) {
  if (design.navigation.type === 'none' || design.navigation.items.length === 0) return false;
  if (screen.navOverride != null) return screen.navOverride;
  if (screen.kind !== 'screen') return false;
  if (navIds.has(screen.id)) return true;
  return design.navigation.persist;
}

/**
 * How a transition presents when the author did not say: modals by the
 * target's kind; a navigation item is a tab switch from screens that show the
 * navigation, and a return ("replace") from anywhere else.
 */
function defaultEdgeType(/** @type {Design} */ design, /** @type {string} */ from, /** @type {string} */ to, /** @type {Set<string>} */ navIds) {
  const target = design.screens.find((s) => s.id === to);
  if (!target) return 'push';
  if (target.kind !== 'screen') return target.kind;
  if (!navIds.has(to)) return 'push';
  return design.screens.find((s) => s.id === from)?.nav ? 'tab' : 'replace';
}

/**
 * Hotspots, edges, feature placement and metrics for one design.
 * @param {Design} design
 * @param {Project} project
 */
function derive(design, project) {
  const ids = new Set(design.screens.map((s) => s.id));
  const navIds = new Set(design.navigation.items.map((i) => i.screen));
  /** @type {Edge[]} */
  const hotspotEdges = [];

  for (const s of design.screens) {
    const present = new Set(design.kind === 'current' ? s.declaredFeatures : []);
    for (const a of s.html?.annotated ?? []) {
      for (const f of a.features) present.add(f);
      if (a.goto == null) continue;
      const rawType = (a.transition ?? '').toLowerCase();
      const type = EDGE_TYPES.includes(rawType) ? rawType : EDGE_ALIASES[rawType] ?? defaultEdgeType(design, s.id, a.goto, navIds);
      s.hotspots.push({ to: a.goto, type: SPECIAL_GOTO.has(a.goto) ? a.goto : type, label: a.label, parts: a.parts, features: a.features, line: a.line });
      if (ids.has(a.goto) && a.goto !== s.id) hotspotEdges.push({ from: s.id, to: a.goto, type, label: a.label, parts: a.parts, origin: 'hotspot' });
    }
    s.features = [...present];
  }

  // merge: one edge per (from, to); tab switches between nav items are implied by the navigation itself
  /** @type {Map<string, Edge>} */
  const merged = new Map();
  for (const e of [...hotspotEdges, ...design.edges]) {
    const k = `${e.from}→${e.to}`;
    const prev = merged.get(k);
    if (!prev) merged.set(k, { ...e });
    else if (!prev.label && e.label) {
      prev.label = e.label;
      prev.parts = e.parts;
    }
  }
  design.edges = [...merged.values()].filter((e) => !(e.type === 'tab' && navIds.has(e.from) && navIds.has(e.to)));

  // depth (taps from entry)
  /** @type {Map<string, number>} */
  const depth = new Map();
  if (design.entry) {
    depth.set(design.entry, 0);
    const queue = [design.entry];
    while (queue.length) {
      const cur = /** @type {string} */ (queue.shift());
      const d = /** @type {number} */ (depth.get(cur));
      const screen = design.screens.find((s) => s.id === cur);
      /** @type {string[]} */
      const next = design.edges.filter((e) => e.from === cur).map((e) => e.to);
      if (screen?.nav) next.push(...navIds);
      for (const n of next) {
        if (!depth.has(n)) {
          depth.set(n, d + 1);
          queue.push(n);
        }
      }
    }
  }
  for (const s of design.screens) s.depth = depth.get(s.id) ?? null;

  // feature placement
  /** @type {Record<string, string[]>} */
  const featureMap = {};
  for (const s of [...design.screens].sort((a, b) => (a.depth ?? 99) - (b.depth ?? 99))) {
    for (const f of s.features) (featureMap[f] ??= []).push(s.id);
  }
  design.featureMap = featureMap;

  const ui = project.features.filter((f) => f.kind === 'ui');
  /** @type {Record<string, number | null>} */
  const taps = {};
  for (const f of project.features) {
    const depths = (featureMap[f.id] ?? []).map((sid) => depth.get(sid)).filter((d) => d != null);
    taps[f.id] = depths.length ? Math.min(.../** @type {number[]} */ (depths)) : null;
  }
  const coreTaps = ui.filter((f) => f.importance === 'core').map((f) => taps[f.id]).filter((t) => t != null);
  design.metrics = {
    screens: design.screens.length,
    transitions: design.edges.length,
    maxDepth: Math.max(0, ...depth.values()),
    unreachable: design.screens.filter((s) => s.depth == null).map((s) => s.id),
    taps,
    coreAvgTaps: coreTaps.length ? Math.round((/** @type {number[]} */ (coreTaps).reduce((a, b) => a + b, 0) / coreTaps.length) * 100) / 100 : null,
    placed: ui.filter((f) => (featureMap[f.id] ?? []).length > 0).length,
    total: ui.length,
  };
}
