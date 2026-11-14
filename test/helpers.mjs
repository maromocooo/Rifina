import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const BIN = path.join(ROOT, 'bin', 'redesign');
export const FIXTURES = path.join(ROOT, 'test', 'fixtures');
export const EXAMPLE = path.join(ROOT, 'examples', 'tsundoku-ios');

// Tests must not read the taste dictionary of whoever runs them. Point the personal
// dictionary at a path that does not exist; tests of the dictionary use `personalTaste`.
process.env.REDESIGN_TASTE_DIR = path.join(os.tmpdir(), `redesign-no-taste-${process.pid}`);
// …nor anything else under ~/.redesign (the extension's pairing code, the dictionary manager's files).
process.env.REDESIGN_HOME = path.join(os.tmpdir(), `redesign-no-home-${process.pid}`);

/** A temp directory that is removed when the test (or suite) finishes. */
export function tmp(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'redesign-test-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/**
 * The viewer's own words, by language code. The tables are browser modules,
 * so each is loaded from a copy that Node reads as a module.
 * @returns {Promise<Map<string, Record<string, any>>>}
 */
export async function viewerLocales(t) {
  const from = path.join(ROOT, 'viewer', 'js', 'locales');
  const dir = path.join(tmp(t), 'locales');
  fs.mkdirSync(dir);
  const out = new Map();
  for (const name of fs.readdirSync(from).sort()) {
    const file = path.join(dir, name.replace(/\.js$/, '.mjs'));
    fs.copyFileSync(path.join(from, name), file);
    out.set(name.replace(/\.js$/, ''), (await import(pathToFileURL(file).href)).default);
  }
  return out;
}

/** An empty personal taste dictionary for one test; the previous setting comes back afterwards. */
export function personalTaste(t) {
  const dir = path.join(tmp(t), 'taste');
  const before = process.env.REDESIGN_TASTE_DIR;
  process.env.REDESIGN_TASTE_DIR = dir;
  t.after(() => {
    process.env.REDESIGN_TASTE_DIR = before;
  });
  return dir;
}

/** A `~/.redesign` of its own for one test (pairing code, dictionary manager). */
export function personalHome(t) {
  const dir = path.join(tmp(t), 'home');
  const before = process.env.REDESIGN_HOME;
  process.env.REDESIGN_HOME = dir;
  t.after(() => {
    process.env.REDESIGN_HOME = before;
  });
  return dir;
}

/** Write `{relative path: content}` under `dir`. Objects are written as JSON. */
export function write(dir, files) {
  for (const [rel, content] of Object.entries(files)) {
    const file = path.join(dir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content, null, 2));
  }
  return dir;
}

/** Run the CLI. Never opens a browser, never colors output. */
export function cli(args, opts = {}) {
  const r = spawnSync(process.execPath, [BIN, ...args], {
    encoding: 'utf8',
    cwd: opts.cwd ?? os.tmpdir(),
    input: opts.input,
    env: { ...process.env, REDESIGN_NO_BROWSER: '1', NO_COLOR: '1', FORCE_COLOR: '0', ...(opts.env ?? {}) },
    timeout: 30000,
  });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

/** A writable copy of the bundled example project. */
export function copyExample(t) {
  const dir = tmp(t);
  fs.cpSync(EXAMPLE, dir, { recursive: true });
  return dir;
}

/**
 * The smallest project that passes `check` with no errors and no warnings:
 * two screens, three features, one pain point, one proposal.
 */
export function minimalProject() {
  const theme = { scheme: 'light' };
  return {
    '.redesign/inventory.json': {
      schema: 'redesign/inventory@1',
      app: { name: 'Mini', summary: 'A tiny list app.', platform: 'ios', stack: 'swiftui', device: 'ios', language: 'en', theme },
      brief: { request: 'Make adding items faster', goals: [], constraints: [], proposalCount: 1 },
      features: [
        { id: 'item-list', name: 'Item list', description: 'See all items.', importance: 'core', kind: 'ui', sources: [{ file: 'App/ListView.swift', line: 3 }] },
        { id: 'add-item', name: 'Add item', description: 'Create an item.', importance: 'core', kind: 'ui', sources: [{ file: 'App/DetailView.swift', line: 9 }] },
        { id: 'reminder', name: 'Reminder', description: 'Daily notification.', importance: 'regular', kind: 'system', sources: [{ file: 'App/Notifier.swift' }] },
      ],
      navigation: { type: 'none', items: [] },
      entry: 'list',
      screens: [
        { id: 'list', title: 'Items', kind: 'screen', source: { file: 'App/ListView.swift', symbol: 'ListView', line: 3 }, summary: 'All items.' },
        { id: 'detail', title: 'Item', kind: 'screen', source: { file: 'App/DetailView.swift', symbol: 'DetailView', line: 3 }, summary: 'One item.' },
      ],
      transitions: [],
      components: [],
      ignored: [],
      painPoints: [{ id: 'p1', title: 'Adding is buried', detail: 'Adding an item takes 1 tap and lives on the detail screen.', severity: 'high', screens: ['detail'], features: ['add-item'] }],
    },
    '.redesign/current/screens/list.html': '<main class="rd-body"><div class="rd-list" data-feature="item-list"><a class="rd-row" data-goto="detail" data-label="Open item">Milk</a></div></main>\n',
    '.redesign/current/screens/detail.html': '<main class="rd-body"><button class="rd-btn" data-feature="add-item">Add item</button><a data-goto="back">Back</a></main>\n',
    '.redesign/proposals/a/proposal.json': {
      schema: 'redesign/proposal@1',
      id: 'a',
      name: 'Add from the list',
      tagline: 'The add button moves to the first screen.',
      strategy: 'conservative',
      concept: 'Adding happens where the list is, so the detail screen only shows an item.',
      addresses: ['p1'],
      tradeoffs: ['The list screen gets one more control.'],
      theme,
      navigation: { type: 'none', items: [] },
      entry: 'home',
      screens: [
        { id: 'home', title: 'Items', kind: 'screen', replaces: ['list'] },
        { id: 'add', title: 'New item', kind: 'sheet', replaces: ['detail'] },
      ],
      transitions: [],
      features: { dropped: [], added: [], notes: {} },
    },
    '.redesign/proposals/a/screens/home.html':
      '<main class="rd-body"><div class="rd-list" data-feature="item-list"><div class="rd-row">Milk</div></div><button class="rd-btn" data-goto="add">Add</button></main>\n',
    '.redesign/proposals/a/screens/add.html': '<main class="rd-body"><button class="rd-btn" data-feature="add-item" data-goto="close">Save</button></main>\n',
  };
}

/** Parse a JSON file written by `write`. */
export function readJsonFile(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** Rewrite a JSON file through a mutator. */
export function editJson(file, mutate) {
  const value = readJsonFile(file);
  mutate(value);
  fs.writeFileSync(file, JSON.stringify(value, null, 2));
}
