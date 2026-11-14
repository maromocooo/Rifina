import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadProject } from '../src/core/project.mjs';
import { buildState } from '../src/core/state.mjs';
import { EXAMPLE, ROOT, tmp, viewerLocales } from './helpers.mjs';

const VIEWER = path.join(ROOT, 'viewer');

/** The viewer's modules are browser ES modules (.js); copy one out as .mjs so every Node version loads it. */
async function loadLayout(t) {
  const file = path.join(tmp(t), 'layout.mjs');
  fs.copyFileSync(path.join(VIEWER, 'js/layout.js'), file);
  return (await import(pathToFileURL(file).href)).layoutDesign;
}

const BOX = { width: 200, height: 420 };
const GAP = { x: 80, y: 140 };
const overlaps = (a, b, box) => a.x < b.x + box.width && b.x < a.x + box.width && a.y < b.y + box.height && b.y < a.y + box.height;

test('layout places every screen of every example design without overlap', async (t) => {
  const layoutDesign = await loadLayout(t);
  const state = buildState(loadProject(EXAMPLE));
  for (const design of state.designs) {
    const res = layoutDesign(design, BOX, GAP);
    assert.equal(res.dir, 'down', 'portrait screens grow the tree downward');
    assert.equal(res.nodes.size, design.screens.length, `${design.id}: every screen has a position`);
    const placed = [...res.nodes.entries()];
    for (let i = 0; i < placed.length; i++) {
      for (let j = i + 1; j < placed.length; j++) {
        assert.ok(!overlaps(placed[i][1], placed[j][1], BOX), `${design.id}: ${placed[i][0]} overlaps ${placed[j][0]}`);
      }
    }
    for (const [, n] of placed) assert.ok(n.x >= 0 && n.y >= 0 && n.x + BOX.width <= res.bounds.width && n.y + BOX.height <= res.bounds.height);
    assert.deepEqual(res.orphans, []);

    // navigation items sit in one row; the entry is on the first row
    const rows = new Set(res.nav.map((id) => res.nodes.get(id).y));
    assert.ok(rows.size <= 1, `${design.id}: tabs share a row`);
    assert.equal(res.nodes.get(design.entry).depth, 0);
    // a screen is always placed below the screen that leads to it
    for (const [id, n] of placed) if (n.parent) assert.ok(n.y > res.nodes.get(n.parent).y, `${design.id}: ${id} is below its parent`);
  }
});

test('layout: direction, detached screens, cycles and degenerate input', async (t) => {
  const layoutDesign = await loadLayout(t);
  const design = {
    entry: 'a',
    navigation: { items: [] },
    screens: ['a', 'b', 'c', 'lost'].map((id) => ({ id })),
    edges: [
      { from: 'a', to: 'b' },
      { from: 'b', to: 'c' },
      { from: 'c', to: 'a' }, // cycle
      { from: 'a', to: 'a' }, // self loop
      { from: 'a', to: 'ghost' }, // unknown target
    ],
  };
  const wide = layoutDesign(design, { width: 400, height: 250 }, GAP);
  assert.equal(wide.dir, 'right', 'landscape screens grow the tree to the right');
  assert.deepEqual([...wide.nodes.keys()].sort(), ['a', 'b', 'c', 'lost']);
  assert.ok(wide.nodes.get('b').x > wide.nodes.get('a').x && wide.nodes.get('c').x > wide.nodes.get('b').x);
  assert.deepEqual(wide.orphans, ['lost']);
  assert.equal(wide.nodes.get('lost').orphan, true);

  const down = layoutDesign(design, BOX, GAP, 'down');
  assert.ok(down.nodes.get('c').y > down.nodes.get('b').y);

  const empty = layoutDesign({ entry: null, navigation: { items: [] }, screens: [], edges: [] }, BOX, GAP);
  assert.equal(empty.nodes.size, 0);
  assert.deepEqual(empty.bounds, { x: 0, y: 0, width: 0, height: 0 });

  // an entry that is not a tab comes first; the tabs hang below it as one group
  const tabs = layoutDesign(
    { entry: 'splash', navigation: { items: [{ screen: 't1' }, { screen: 't2' }] }, screens: ['splash', 't1', 't2', 'd'].map((id) => ({ id })), edges: [{ from: 'splash', to: 't1' }, { from: 't2', to: 'd' }] },
    BOX,
    GAP,
  );
  assert.equal(tabs.nodes.get('splash').depth, 0);
  assert.deepEqual([tabs.nodes.get('t1').depth, tabs.nodes.get('t2').depth, tabs.nodes.get('d').depth], [1, 1, 2]);
  assert.deepEqual(tabs.nav, ['t1', 't2']);
});

/** Every script of the viewer, as [name relative to viewer/js, source]. */
function viewerScripts() {
  const root = path.join(VIEWER, 'js');
  const out = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, e.name);
      if (e.isDirectory()) walk(file);
      else if (e.name.endsWith('.js')) out.push([path.relative(root, file).split(path.sep).join('/'), fs.readFileSync(file, 'utf8')]);
    }
  };
  walk(root);
  return out;
}

test('the viewer never builds markup from strings', () => {
  // everything it shows comes from files an agent wrote; text must stay text
  const scripts = viewerScripts();
  assert.ok(scripts.length > 15);
  for (const [name, src] of scripts) {
    for (const api of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write', 'eval(', 'new Function', 'srcdoc']) {
      assert.ok(!src.includes(api), `${name} uses ${api}`);
    }
  }
});

test('the viewer shell loads only its own files', () => {
  const html = fs.readFileSync(path.join(VIEWER, 'index.html'), 'utf8');
  const refs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(refs.length >= 3);
  for (const ref of refs) {
    assert.match(ref, /^\/assets\//, `${ref} is same-origin`);
    assert.ok(fs.existsSync(path.join(VIEWER, ref.slice('/assets/'.length))), `${ref} exists`);
  }
  const css = fs.readFileSync(path.join(VIEWER, 'app.css'), 'utf8');
  assert.ok(!/url\(\s*['"]?(https?:)?\/\//.test(css), 'no remote fonts or images');
  for (const m of css.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)) {
    if (m[1].startsWith('data:')) continue;
    assert.ok(fs.existsSync(path.join(VIEWER, m[1].replace(/^\/assets\//, ''))), `${m[1]} exists`);
  }
  // every module a script imports is there, and nothing is imported from anywhere else
  for (const [name, src] of viewerScripts()) {
    for (const m of src.matchAll(/(?:from|import)\s+'([^']+)'/g)) {
      assert.match(m[1], /^\.\.?\//, `${name} imports only relative modules (${m[1]})`);
      assert.ok(fs.existsSync(path.join(VIEWER, 'js', path.dirname(name), m[1])), `${name} imports ${m[1]}`);
    }
  }
});

test('every language of the viewer has the same strings as English', async (t) => {
  const locales = await viewerLocales(t);
  const en = locales.get('en');
  const keys = Object.keys(en);
  assert.ok(keys.length > 120);
  assert.deepEqual([...locales.keys()].sort(), ['de', 'en', 'es', 'fr', 'id', 'it', 'ja', 'ko', 'pt-BR', 'ru', 'zh-Hans', 'zh-Hant']);

  for (const [code, table] of locales) {
    assert.deepEqual(Object.keys(table), keys, `${code}: the same keys, in the same order`);
    for (const key of keys) {
      const a = en[key];
      const b = table[key];
      assert.equal(typeof b, typeof a, `${code}.${key} is a ${typeof a}`);
      if (typeof a === 'string') assert.ok(b.trim(), `${code}.${key} is not empty`);
      else if (typeof a === 'function') {
        assert.equal(b.length, a.length, `${code}.${key} takes the same arguments`);
        // counts of every plural class, and a name where the string takes one
        for (const n of [0, 1, 2, 5, 11, 21, 104]) {
          const text = b(...(key === 'promptApply' ? ['b'] : [n, 5, 7]).slice(0, a.length));
          assert.equal(typeof text, 'string', `${code}.${key}(${n})`);
          assert.ok(text.trim() && !/undefined|NaN|null|\[object/.test(text), `${code}.${key}(${n}) reads "${text}"`);
        }
      } else assert.deepEqual(Object.keys(b), Object.keys(a), `${code}.${key} has the same entries`);
    }
    // what the user copies for the agent names the command to run, whatever the language
    assert.match(table.promptTranslate('X', 'ko'), /`redesign translate ko`/, code);
    assert.match(table.promptApply('b'), /`redesign handoff b`/, code);
    assert.match(table.promptIterate, /`redesign feedback`/, code);
    assert.match(table.langMore, /`redesign translate <[^>`]+>`/, code);
  }

  // the registry lists exactly these files
  const registry = fs.readFileSync(path.join(VIEWER, 'js/i18n.js'), 'utf8');
  const listed = [...registry.matchAll(/\{ code: '([^']+)', name: '([^']+)', strings: \w+ \}/g)].map((m) => m[1]);
  assert.deepEqual([...listed].sort(), [...locales.keys()].sort());
  for (const code of listed) assert.ok(registry.includes(`from './locales/${code}.js'`), `${code} is imported`);

  // every key the viewer asks for exists, and none is carried along unused
  const used = new Set();
  const tables = new Set();
  for (const [name, text] of viewerScripts()) {
    if (name.startsWith('locales/')) continue;
    for (const m of text.matchAll(/(?<![\w.])t\(\s*'([A-Za-z_]\w*)'/g)) used.add(m[1]);
    for (const m of text.matchAll(/(?<![\w.])tv\(\s*'([A-Za-z_]\w*)'/g)) tables.add(m[1]);
  }
  assert.ok(used.size > 100);
  for (const key of used) assert.ok(keys.includes(key), `t('${key}') has no string`);
  for (const key of tables) assert.equal(typeof en[key], 'object', `tv('${key}', …) has no table`);
  for (const key of keys) assert.ok(used.has(key) || tables.has(key), `"${key}" is not used by the viewer`);
});
