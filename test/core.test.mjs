import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { scanHtml, sanitizeFragment, bodyOf, decodeEntities, escapeHtml } from '../src/core/html.mjs';
import { normalizeTheme, themeCss, isColor, contrast, contrastIssues } from '../src/core/theme.mjs';
import { normalizeDevice } from '../src/core/devices.mjs';
import { kitClasses, kitIcons, closest } from '../src/core/kit.mjs';
import { loadProject } from '../src/core/project.mjs';
import { computeStatus, formatCheck, nextProposalId } from '../src/core/status.mjs';
import { composeScreen, SCREEN_CSP } from '../src/core/compose.mjs';
import { buildHandoff } from '../src/core/handoff.mjs';
import { buildState } from '../src/core/state.mjs';
import { addFeedback, readFeedback, resolveFeedback, selectProposal, updateFeedback } from '../src/core/feedback.mjs';
import { parseArgs, readJson, jsonErrorOffset } from '../src/util.mjs';
import { scan } from '../src/scan/index.mjs';
import { EXAMPLE, tmp, write, minimalProject, editJson, copyExample } from './helpers.mjs';

const codes = (project, level) => project.diagnostics.filter((d) => !level || d.level === level).map((d) => d.code);
const diag = (project, code) => project.diagnostics.find((d) => d.code === code);
const minimal = (t, patch = {}) => write(tmp(t), { ...minimalProject(), ...patch });

// ---- fragments ---------------------------------------------------------------------

test('scanHtml collects annotations with labels and line numbers', () => {
  const html = [
    '<header class="rd-nav"><h1>Books</h1>',
    '  <button class="rd-nav-btn" data-goto="add" aria-label="Add a book"><i class="rd-i rd-i-plus"></i></button>',
    '</header>',
    '<div class="rd-list" data-feature="book-list book-sort">',
    '  <a class="rd-row" data-goto="detail" data-transition="push" data-label="Tap a book"><b>Dune</b><small>Herbert</small></a>',
    '  <a class="rd-row" data-goto="detail">  The   Hobbit <small>Tolkien &amp; co</small></a>',
    '</div>',
    '<input data-feature="search" placeholder="Search">',
  ].join('\n');
  const r = scanHtml(html);
  assert.deepEqual(
    r.annotated.map((a) => [a.tag, a.line, a.features.join('+'), a.goto, a.transition, a.label]),
    [
      ['button', 2, '', 'add', null, 'Add a book'],
      ['div', 4, 'book-list+book-sort', null, null, 'Dune Herbert The Hobbit Tolkien & co'],
      ['a', 5, '', 'detail', 'push', 'Tap a book'],
      ['a', 6, '', 'detail', null, 'The Hobbit Tolkien & co'],
      ['input', 8, 'search', null, null, 'Search'],
    ],
  );
  assert.ok(r.classes.includes('rd-nav-btn'));
  assert.equal(r.issues.length, 0);
  assert.equal(scanHtml('').empty, true);
});

test('scanHtml flags scripts, handlers, frames, remote resources and full documents', () => {
  const r = scanHtml('<!doctype html><html><body><script>alert(1)</script><img src="https://x.dev/a.png" onerror="x()"><iframe src="/a"></iframe><div style="background:url(http://x.dev/b.png)"></div></body></html>');
  assert.deepEqual([...new Set(r.issues.map((i) => i.kind))].sort(), ['document', 'external', 'handler', 'iframe', 'script']);
  const quoted = scanHtml('<p data-feature="notes">Use the &lt;script&gt; tag &amp; "onclick"</p>');
  assert.equal(quoted.issues.length, 0, 'text that merely mentions markup is not flagged');
  assert.equal(quoted.annotated[0].label, 'Use the <script> tag & "onclick"');
});

test('sanitizeFragment removes active content and keeps the rest', () => {
  const dirty = '<p onclick="steal()" class="a">Hi</p><script>fetch("/x")</script><a href="javascript:alert(1)">x</a><meta http-equiv="refresh" content="0;url=http://x"><iframe src="//x"></iframe><link rel="stylesheet" href="http://x"><base href="http://x"><b>ok</b>';
  const clean = sanitizeFragment(dirty);
  for (const bad of ['onclick', '<script', 'javascript:', '<meta', '<iframe', '<link', '<base', 'steal', 'fetch(']) assert.ok(!clean.includes(bad), `${bad} removed`);
  assert.ok(clean.includes('<p class="a">Hi</p>'));
  assert.ok(clean.includes('<b>ok</b>'));
  assert.equal(sanitizeFragment('<script>unterminated'), '');
});

test('bodyOf, decodeEntities, escapeHtml', () => {
  assert.equal(bodyOf('<div>x</div>'), '<div>x</div>');
  const body = bodyOf('<!doctype html><html><head><title>t</title><style>.a{color:red}</style></head><body class="x"><main>y</main></body></html>');
  assert.match(body, /<style>\.a\{color:red\}<\/style>/);
  assert.match(body, /<main>y<\/main>/);
  assert.ok(!body.includes('<title>'));
  assert.equal(decodeEntities('&lt;a&gt; &amp; &#x41;&#66; &nbsp;&unknown;'), '<a> & AB  &unknown;');
  assert.equal(escapeHtml('<a href="x">&</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
});

// ---- theme, device, kit ------------------------------------------------------------

test('normalizeTheme fills defaults and refuses values that are not colors', () => {
  const dark = normalizeTheme({ scheme: 'dark', colors: { accent: '#ff0', accent2: 'oklch(70% 0.1 200)', bg: 'red; } body { display:none', 'bad key': '#fff' }, font: 'comic', radius: 99, density: 'spacious', css: ' theme.css ' });
  assert.equal(dark.scheme, 'dark');
  assert.equal(dark.colors.accent, '#ff0');
  assert.equal(dark.colors.accent2, 'oklch(70% 0.1 200)');
  assert.equal(dark.colors.bg, '#0d0d10', 'an injected value falls back to the default');
  assert.ok(!('bad key' in dark.colors));
  assert.equal(dark.font, 'system');
  assert.equal(dark.radius, 40);
  assert.equal(dark.css, 'theme.css');
  assert.equal(normalizeTheme(null).scheme, 'light');
  assert.equal(normalizeTheme('nonsense').colors.text, '#111114');

  assert.ok(isColor('#abc') && isColor('#aabbccdd') && isColor('rgb(1 2 3 / 50%)'));
  assert.ok(!isColor('red') && !isColor('url(x)') && !isColor('#12') && !isColor('rgb(0,0,0);x'));

  const css = themeCss(dark);
  assert.match(css, /--rd-on-accent: /);
  assert.match(css, /--rd-accent2: oklch\(70% 0\.1 200\);/);
  assert.match(css, /color-scheme: dark;/);
  assert.match(css, /--rd-density: 1\.15;/);
});

test('contrast follows WCAG and flags unreadable themes', () => {
  assert.equal(Math.round(contrast('#000000', '#ffffff')), 21);
  assert.equal(contrast('#fff', '#fff'), 1);
  assert.equal(contrast('oklch(50% 0 0)', '#fff'), null);
  assert.deepEqual(contrastIssues(normalizeTheme({})), []);
  assert.deepEqual(contrastIssues(normalizeTheme({ scheme: 'dark' })), []);
  const bad = contrastIssues(normalizeTheme({ colors: { text: '#bbbbbb', bg: '#ffffff', surface: '#ffffff' } }));
  assert.deepEqual(bad.map((b) => b.pair), ['text on bg', 'text on surface']);
  assert.ok(bad.every((b) => b.ratio < 4.5 && b.min === 4.5));
});

test('normalizeDevice accepts presets and custom sizes', () => {
  assert.deepEqual([normalizeDevice('ios').device.width, normalizeDevice('ios').device.height], [390, 844]);
  assert.equal(normalizeDevice('web').device.width, 1280);
  assert.equal(normalizeDevice(null).problem ?? null, null);
  const custom = normalizeDevice({ width: 1024, height: 768 });
  assert.deepEqual([custom.device.width, custom.device.height], [1024, 768]);
  assert.ok(normalizeDevice('toaster').problem, 'unknown presets are reported');
  assert.ok(normalizeDevice({ width: 5, height: 99999 }).problem, 'absurd sizes are reported');
});

test('kit: classes and icons are read from the stylesheets; closest() suggests fixes', () => {
  const classes = kitClasses();
  for (const c of ['rd-body', 'rd-nav', 'rd-row', 'rd-btn', 'rd-list', 'is-large', 'has-chevron', 'rd-i']) assert.ok(classes.has(c), c);
  const icons = kitIcons();
  assert.ok(icons.length > 100);
  for (const i of ['plus', 'search', 'settings', 'chevron-right', 'book-open']) assert.ok(icons.includes(i), i);
  assert.equal(closest('rd-buton', classes), 'rd-btn');
  assert.equal(closest('serch', icons), 'search');
  assert.equal(closest('completely-different-thing', icons), null);
});

test('every class and icon named in the kit reference exists in the stylesheets', () => {
  const doc = fs.readFileSync(new URL('../playbook/kit.md', import.meta.url), 'utf8');
  const classes = kitClasses();
  const icons = new Set(kitIcons());
  const named = new Set([...doc.matchAll(/(?<![\w-])((?:rd|is|has)-[a-z0-9-]+)/g)].map((m) => m[1]));
  assert.ok(named.size > 60, 'the reference documents the kit');
  for (const name of named) {
    if (name === 'rd-i-NAME' || name === 'rd-i-') continue;
    if (name.startsWith('rd-i-')) assert.ok(icons.has(name.slice(5)), `icon ${name} is documented but not built`);
    else assert.ok(classes.has(name), `${name} is documented but not defined in kit.css`);
  }
});

// ---- project loading ----------------------------------------------------------------

test('a directory without .redesign is an empty project in the start phase', (t) => {
  const p = loadProject(tmp(t));
  assert.equal(p.exists, false);
  assert.equal(p.hasInventory, false);
  assert.deepEqual(p.diagnostics, []);
  assert.equal(computeStatus(p).phase, 'start');
});

test('the minimal project is clean and derives transitions, depth and tap counts', (t) => {
  const p = loadProject(minimal(t));
  assert.deepEqual(p.diagnostics, [], JSON.stringify(p.diagnostics, null, 2));
  assert.equal(p.app.name, 'Mini');
  assert.deepEqual([p.device.width, p.device.height], [390, 844]);

  const cur = p.current;
  assert.deepEqual(cur.edges.map((e) => [e.from, e.to, e.type, e.label, e.origin]), [['list', 'detail', 'push', 'Open item', 'hotspot']]);
  assert.deepEqual(cur.featureMap, { 'item-list': ['list'], 'add-item': ['detail'] });
  assert.deepEqual(cur.metrics.taps, { 'item-list': 0, 'add-item': 1, reminder: null });
  assert.equal(cur.metrics.coreAvgTaps, 0.5);
  assert.deepEqual([cur.metrics.screens, cur.metrics.transitions, cur.metrics.maxDepth, cur.metrics.placed, cur.metrics.total], [2, 1, 1, 2, 2]);

  const a = p.proposals[0];
  assert.equal(a.edges[0].type, 'sheet', 'the transition type comes from the target screen kind');
  assert.equal(a.metrics.coreAvgTaps, 0.5);
  assert.deepEqual(a.screens.map((s) => s.depth), [0, 1]);

  const st = computeStatus(p);
  assert.equal(st.phase, 'review');
  assert.deepEqual(st.proposals, { done: 1, target: 1, broken: [] });
});

test('status walks through the phases', (t) => {
  const dir = minimal(t);
  const phase = () => computeStatus(loadProject(dir)).phase;
  assert.equal(phase(), 'review');

  editJson(path.join(dir, '.redesign/inventory.json'), (inv) => (inv.brief.proposalCount = 2));
  assert.equal(phase(), 'proposals');
  assert.equal(nextProposalId(loadProject(dir)), 'b');

  addFeedback(dir, { design: 'a', screen: 'home', text: 'Bigger button please' });
  assert.equal(phase(), 'feedback', 'open comments come before writing more proposals');
  resolveFeedback(dir, ['all'], 'done');

  editJson(path.join(dir, '.redesign/inventory.json'), (inv) => (inv.brief.proposalCount = 1));
  selectProposal(dir, 'a');
  assert.equal(phase(), 'selected');

  fs.writeFileSync(path.join(dir, '.redesign/proposals/a/screens/add.html'), '<button data-goto="nowhere">x</button>');
  assert.equal(phase(), 'proposals-fix');

  fs.writeFileSync(path.join(dir, '.redesign/current/screens/detail.html'), '<p>no annotations</p>');
  assert.equal(phase(), 'inventory-fix');

  fs.rmSync(path.join(dir, '.redesign/inventory.json'));
  assert.equal(phase(), 'start');
  write(dir, { '.redesign/scan.json': { schema: 'redesign/scan@1', candidates: [] } });
  assert.equal(phase(), 'inventory');
});

// ---- validation rules ---------------------------------------------------------------

test('E_JSON reports where the syntax error is', (t) => {
  const dir = minimal(t, { '.redesign/inventory.json': '{\n  "app": {\n    "name": "x",\n  }\n}' });
  const p = loadProject(dir);
  assert.equal(p.hasInventory, false);
  const d = diag(p, 'E_JSON');
  assert.ok(d);
  assert.match(d.message, /line 4/);
  assert.equal(computeStatus(p).phase, 'inventory-fix');
});

test('E_COVERAGE: a feature that is not on any mockup fails the proposal', (t) => {
  const dir = minimal(t, { '.redesign/proposals/a/screens/add.html': '<main class="rd-body"><button class="rd-btn" data-goto="close">Save</button></main>' });
  const p = loadProject(dir);
  const d = diag(p, 'E_COVERAGE');
  assert.equal(d.scope, 'proposal:a');
  assert.match(d.message, /"add-item" \(Add item\) is not placed/);
  assert.match(d.fix, /data-feature="add-item"/);
  assert.equal(p.proposals[0].metrics.placed, 1);
  assert.equal(computeStatus(p).phase, 'proposals-fix');
  assert.equal(formatCheck(p).errors, 1);
});

test('dropping a feature needs a reason; dropping a core feature is called out', (t) => {
  const dir = minimal(t, { '.redesign/proposals/a/screens/add.html': '<main class="rd-body"><button class="rd-btn" data-goto="close">Save</button></main>' });
  const file = path.join(dir, '.redesign/proposals/a/proposal.json');

  editJson(file, (pr) => (pr.features.dropped = ['add-item']));
  assert.deepEqual(codes(loadProject(dir), 'error'), ['E_DROP_REASON']);

  editJson(file, (pr) => (pr.features.dropped = [{ id: 'add-item', reason: 'Items now come from a shared list.' }]));
  const p = loadProject(dir);
  assert.deepEqual(codes(p, 'error'), []);
  assert.deepEqual(codes(p, 'warning'), ['W_DROP_CORE']);
  assert.deepEqual([p.proposals[0].metrics.placed, p.proposals[0].metrics.total], [1, 2], 'a dropped feature still counts against the total');
  assert.match(formatCheck(p).text, /features 1\/2 placed, 1 dropped/);

  editJson(file, (pr) => (pr.features.dropped = [{ id: 'no-such-feature', reason: 'x' }, { id: 'item-list', reason: 'still placed' }]));
  const q = loadProject(dir);
  assert.ok(codes(q).includes('E_REF'));
  assert.ok(codes(q).includes('W_DROP_PLACED'));
});

test('E_GOTO and E_FEATURE_ID point at the line and suggest the nearest id', (t) => {
  const dir = minimal(t, {
    '.redesign/proposals/a/screens/home.html': '<main class="rd-body">\n<div data-feature="item-lst">x</div>\n<div data-feature="item-list">y</div>\n<button data-goto="ad">Add</button>\n<button data-goto="add">Add</button>\n</main>',
  });
  const p = loadProject(dir);
  const g = diag(p, 'E_GOTO');
  assert.deepEqual([g.file, g.line], ['.redesign/proposals/a/screens/home.html', 4]);
  assert.match(g.fix, /Did you mean "add"\?/);
  const f = diag(p, 'E_FEATURE_ID');
  assert.equal(f.line, 2);
  assert.match(f.fix, /Did you mean "item-list"\?/);
});

test('special data-goto values are not screens; features.added extends the vocabulary', (t) => {
  const dir = minimal(t, {
    '.redesign/proposals/a/screens/home.html':
      '<main class="rd-body"><div data-feature="item-list">x</div><div data-feature="weekly-recap">new</div><a data-goto="external">site</a><a data-goto="none">nothing</a><button data-goto="add">Add</button></main>',
  });
  editJson(path.join(dir, '.redesign/proposals/a/proposal.json'), (pr) => (pr.features.added = [{ id: 'weekly-recap', name: 'Weekly recap', description: 'A summary.' }]));
  const p = loadProject(dir);
  assert.deepEqual(codes(p), []);
  assert.deepEqual(p.proposals[0].edges.map((e) => e.to), ['add']);

  editJson(path.join(dir, '.redesign/proposals/a/proposal.json'), (pr) => (pr.features.added = [{ id: 'item-list', name: 'dup' }]));
  assert.ok(codes(loadProject(dir), 'error').includes('E_ID'), 'an added feature may not shadow an inventory feature');
});

test('E_UNREACHABLE: every proposal screen needs a way in; transitions without a tap count', (t) => {
  const dir = minimal(t);
  const file = path.join(dir, '.redesign/proposals/a/proposal.json');
  editJson(file, (pr) => pr.screens.push({ id: 'onboarding', title: 'Welcome', kind: 'cover', replaces: [] }));
  write(dir, { '.redesign/proposals/a/screens/onboarding.html': '<main class="rd-body"><button data-goto="close">Start</button></main>' });
  const p = loadProject(dir);
  const d = diag(p, 'E_UNREACHABLE');
  assert.match(d.message, /no path from "home" reaches: onboarding/);

  editJson(file, (pr) => (pr.transitions = [{ from: 'home', to: 'onboarding', type: 'auto', trigger: 'first launch' }]));
  const q = loadProject(dir);
  assert.deepEqual(codes(q), []);
  const auto = q.proposals[0].edges.find((e) => e.to === 'onboarding');
  assert.deepEqual([auto.type, auto.label, auto.origin], ['auto', 'first launch', 'declared']);
});

test('inventory rules: unplaced features, missing wireframes, unreachable current screens', (t) => {
  const dir = minimal(t, { '.redesign/current/screens/detail.html': '<main class="rd-body"><a data-goto="back">Back</a></main>' });
  let p = loadProject(dir);
  assert.match(diag(p, 'E_FEATURE_UNPLACED').message, /"add-item"/);
  assert.equal(computeStatus(p).phase, 'inventory-fix');

  editJson(path.join(dir, '.redesign/inventory.json'), (inv) => {
    inv.screens.push({ id: 'about', title: 'About', kind: 'screen', source: { file: 'App/About.swift', symbol: 'AboutView' }, features: ['add-item'] });
    inv.painPoints = [];
  });
  p = loadProject(dir);
  assert.ok(!codes(p).includes('E_FEATURE_UNPLACED'), 'a feature may be declared in the screen entry when it cannot be marked');
  assert.match(diag(p, 'W_NO_VISUAL').message, /"about"/);
  assert.match(diag(p, 'W_UNREACHABLE').message, /about/);
  assert.ok(codes(p).includes('W_NO_PAINPOINTS'));
  assert.deepEqual(codes(p, 'error'), [], 'for the current app these are warnings: the code is what it is');
});

test('scan reconciliation: every high candidate is a screen, a component or ignored', (t) => {
  const candidate = (key, likelihood, extra = {}) => ({ key, stack: 'swiftui', file: `App/${key}.swift`, line: 1, role: 'screen', likelihood, signals: [], texts: [], links: [], reasons: [], ...extra });
  const dir = minimal(t, {
    '.redesign/scan.json': {
      schema: 'redesign/scan@1',
      stacks: [{ id: 'swiftui', platform: 'apple', evidence: [] }],
      app: {},
      entry: 'ListView',
      candidates: [candidate('ListView', 'high'), candidate('DetailView', 'high'), candidate('SettingsView', 'high'), candidate('DebugMenu', 'high'), candidate('RootTabs', 'medium'), candidate('Row', 'low')],
      hints: [],
    },
  });
  let p = loadProject(dir);
  assert.match(diag(p, 'E_SCAN_UNACCOUNTED').message, /^2 screen candidates .*SettingsView \(App\/SettingsView\.swift:1\), DebugMenu/);
  assert.match(diag(p, 'W_SCAN_UNACCOUNTED').message, /RootTabs/);

  editJson(path.join(dir, '.redesign/inventory.json'), (inv) => {
    inv.components = ['RootTabs', 'SettingsView'];
    inv.ignored = [{ symbol: 'DebugMenu', reason: 'DEBUG builds only' }];
  });
  p = loadProject(dir);
  assert.deepEqual(codes(p), []);
});

test('web routes are accounted for by route or by source file', (t) => {
  const route = (key, file) => ({ key, route: key, stack: 'nextjs-app', file, line: 1, role: 'screen', likelihood: 'high', signals: [], texts: [], links: [], reasons: [] });
  const dir = minimal(t, { '.redesign/scan.json': { schema: 'redesign/scan@1', stacks: [], app: {}, entry: '/', candidates: [route('/', 'app/page.tsx'), route('/items/[id]', 'app/items/[id]/page.tsx')], hints: [] } });
  editJson(path.join(dir, '.redesign/inventory.json'), (inv) => {
    inv.screens[0].source = { route: '/' };
    inv.screens[1].source = { file: 'app/items/[id]/page.tsx' };
  });
  assert.deepEqual(codes(loadProject(dir)), []);
});

test('quality warnings: same structure, low contrast, unknown kit class, unsafe markup', (t) => {
  const base = minimalProject();
  const inv = base['.redesign/inventory.json'];
  const twin = {
    ...base['.redesign/proposals/a/proposal.json'],
    entry: 'list',
    screens: inv.screens.map((s) => ({ id: s.id, title: s.title, kind: s.kind, replaces: [s.id] })),
    theme: { scheme: 'light', colors: { text: '#cccccc' } },
  };
  const dir = write(tmp(t), {
    ...base,
    '.redesign/proposals/a/proposal.json': twin,
    '.redesign/proposals/a/screens/list.html': '<main class="rd-body rd-bodi"><div class="rd-list" data-feature="item-list"><a class="rd-row" data-goto="detail" onclick="go()">Milk <i class="rd-i rd-i-serch"></i></a></div></main>',
    '.redesign/proposals/a/screens/detail.html': '<main class="rd-body"><img src="https://example.com/a.png"><button class="rd-btn" data-feature="add-item">Add</button></main>',
  });
  const p = loadProject(dir);
  assert.deepEqual(codes(p, 'error'), []);
  assert.deepEqual([...new Set(codes(p, 'warning'))].sort(), ['W_CONTRAST', 'W_EXTERNAL', 'W_KIT_CLASS', 'W_SAME_STRUCTURE', 'W_UNSAFE_MARKUP']);
  assert.match(diag(p, 'W_KIT_CLASS').message, /rd-bodi \(did you mean rd-body\?\).*rd-i-serch \(did you mean rd-i-search\?\)/);
  assert.match(diag(p, 'W_SAME_STRUCTURE').message, /the current app/);
});

test('schema problems are reported with fixes, not thrown', (t) => {
  const dir = write(tmp(t), {
    '.redesign/inventory.json': { app: 'nope', features: [{ id: 'Bad Id', name: 'x' }, { id: 'a' }, { id: 'a', name: 'dup' }, 7], screens: [{ id: 'back' }, { id: 'home', kind: 'page' }], entry: 'missing', navigation: { type: 'carousel', items: [{ screen: 'ghost' }] } },
    '.redesign/proposals/B!/proposal.json': '[]',
    '.redesign/proposals/c/readme.txt': 'no proposal.json here',
    '.redesign/proposals/d/proposal.json': { id: 'x', screens: [] },
  });
  const p = loadProject(dir);
  const all = codes(p);
  for (const code of ['E_SCHEMA', 'E_ID', 'E_PROP_MISSING']) assert.ok(all.includes(code), code);
  assert.ok(p.diagnostics.every((d) => typeof d.message === 'string' && d.scope));
  assert.equal(computeStatus(p).phase, 'inventory-fix');
  assert.ok(formatCheck(p).text.length > 200);
  assert.doesNotThrow(() => buildState(p));
});

test('formatCheck narrows to one scope and reports unknown proposals', (t) => {
  const p = loadProject(minimal(t));
  assert.match(formatCheck(p).text, /✔ inventory .*\n✔ proposal a .*features 2\/2 placed.*\n\nNo errors/);
  assert.ok(!formatCheck(p, { only: 'a' }).text.includes('inventory'));
  assert.ok(!formatCheck(p, { only: 'inventory' }).text.includes('proposal a'));
  assert.equal(formatCheck(p, { only: 'zz' }).errors, 1);
});

// ---- navigation -------------------------------------------------------------------

test('tab navigation: items own their pushed screens; taps count a tab switch as one tap', (t) => {
  const base = minimalProject();
  const dir = write(tmp(t), base);
  editJson(path.join(dir, '.redesign/proposals/a/proposal.json'), (pr) => {
    pr.navigation = { type: 'tabs', items: [{ screen: 'home', label: 'Items', icon: 'list' }, { screen: 'more', label: 'More', icon: 'settings' }] };
    pr.screens.push({ id: 'more', title: 'More', kind: 'screen', replaces: [] }, { id: 'about', title: 'About', kind: 'screen', replaces: [] });
  });
  write(dir, {
    '.redesign/proposals/a/screens/more.html': '<main class="rd-body"><a class="rd-row" data-goto="about">About</a></main>',
    '.redesign/proposals/a/screens/about.html': '<main class="rd-body"><div data-feature="add-item">moved here</div></main>',
    '.redesign/proposals/a/screens/add.html': '<main class="rd-body"><button data-goto="close">Close</button></main>',
  });
  const p = loadProject(dir);
  assert.deepEqual(codes(p, 'error'), []);
  const a = p.proposals[0];
  assert.deepEqual(a.screens.map((s) => [s.id, s.nav, s.depth]), [['home', true, 0], ['add', false, 1], ['more', true, 1], ['about', false, 2]]);
  assert.equal(a.metrics.taps['add-item'], 2, 'tab → row');
  assert.ok(!a.edges.some((e) => e.to === 'more'), 'tab switches are implied by the navigation, not stored as transitions');
  assert.deepEqual(a.metrics.unreachable, []);

  const state = buildState(p);
  const design = state.designs.find((d) => d.id === 'a');
  assert.equal(design.screens.find((s) => s.id === 'about').navOwner, 'more');
  assert.equal(design.screens.find((s) => s.id === 'home').navOwner, 'home');
});

// ---- composition ------------------------------------------------------------------

test('composeScreen builds a self-contained, script-free document', () => {
  const p = loadProject(EXAMPLE);
  const b = p.proposals.find((d) => d.id === 'b');
  const home = composeScreen(p, b, b.screens.find((s) => s.id === 'home'));
  assert.match(home, /^<!doctype html>/i);
  assert.match(home, /<html lang="ja"/);
  assert.match(home, /--rd-accent: #1f6f5c;/);
  assert.match(home, /href="\/_kit\/kit\.css/);
  assert.ok(!/<script/i.test(home), 'no script is ever emitted');
  for (const label of ['今日', '本', 'ふりかえり']) assert.ok(home.includes(label), `tab bar shows ${label}`);
  assert.match(home, /<nav class="rd-tabs">/);
  assert.match(home, /<a class="rd-tab is-active" data-goto="home">/);

  const sheet = composeScreen(p, b, b.screens.find((s) => s.id === 'add-log'));
  assert.match(sheet, /rd-kind-sheet/);
  assert.ok(!sheet.includes('<nav class="rd-tabs">'), 'modal screens carry no tab bar');

  assert.match(SCREEN_CSP, /default-src 'none'/);
  assert.ok(!/script-src/.test(SCREEN_CSP), 'scripts stay blocked by default-src');
  assert.match(SCREEN_CSP, /form-action 'none'/);
});

test('composeScreen neutralizes active content and escapes titles', (t) => {
  const dir = minimal(t, {
    '.redesign/proposals/a/screens/home.html': '<main class="rd-body"><div data-feature="item-list" onclick="x()">a</div><script>alert(1)</script><button data-goto="add">Add</button></main>',
  });
  editJson(path.join(dir, '.redesign/proposals/a/proposal.json'), (pr) => (pr.screens[0].title = '"><img src=x onerror=alert(1)>'));
  const p = loadProject(dir);
  const doc = composeScreen(p, p.proposals[0], p.proposals[0].screens[0]);
  assert.ok(!doc.includes('<script'));
  assert.ok(!doc.includes('onclick'));
  assert.ok(!doc.includes('<img src=x'), 'the title is escaped');
});

// ---- handoff, feedback, misc --------------------------------------------------------

test('handoff lists, per screen, what it replaces and which features it must host', () => {
  const p = loadProject(EXAMPLE);
  const md = buildHandoff(p, p.proposals.find((d) => d.id === 'b'));
  assert.match(md, /^# Handoff — proposal B: 今日・本・ふりかえり/);
  assert.match(md, /Tsundoku\/Views\/Library\/LibraryView\.swift/);
  assert.match(md, /reminder-notification/);
  for (const f of p.features.filter((x) => x.kind === 'ui')) assert.ok(md.includes(f.id), `the brief mentions ${f.id}`);
  assert.match(md, /#1f6f5c/);
});

test('feedback: add, resolve, reopen, remove, select', (t) => {
  const dir = minimal(t);
  const a = addFeedback(dir, { design: 'a', screen: 'home', text: '  Make it bigger  ' });
  const b = addFeedback(dir, { design: 'current', text: 'x'.repeat(5000) });
  assert.match(a.id, /^c[0-9a-f]{6}$/);
  assert.equal(a.text, 'Make it bigger');
  assert.equal(b.text.length, 4000);
  assert.equal(b.screen, null);
  assert.throws(() => addFeedback(dir, { design: 'a', text: '   ' }), /empty/);

  assert.deepEqual(resolveFeedback(dir, [a.id], 'Enlarged the button').map((i) => i.id), [a.id]);
  assert.deepEqual(resolveFeedback(dir, [a.id]), [], 'already done');
  let fb = readFeedback(dir);
  assert.deepEqual(fb.items.map((i) => i.status), ['done', 'open']);
  assert.equal(fb.items[0].resolution, 'Enlarged the button');

  updateFeedback(dir, a.id, 'reopen');
  updateFeedback(dir, b.id, 'remove');
  fb = readFeedback(dir);
  assert.deepEqual(fb.items.map((i) => [i.id, i.status, i.resolution]), [[a.id, 'open', undefined]]);

  assert.equal(selectProposal(dir, 'a').selected, 'a');
  assert.equal(selectProposal(dir, null).selected, null);

  fs.writeFileSync(path.join(dir, '.redesign/feedback.json'), '{ broken');
  assert.deepEqual(readFeedback(dir), { selected: null, items: [] }, 'a damaged file is treated as empty');
});

test('parseArgs and readJson', (t) => {
  const { flags, positionals } = parseArgs(['check', 'a', '--json', '--port=8080', '--root', '/x', '-q', '--note', 'two words', '--', '--literal'], { booleans: ['json', 'quiet'], aliases: { q: 'quiet' } });
  assert.deepEqual(positionals, ['check', 'a', '--literal']);
  assert.deepEqual(flags, { json: true, port: '8080', root: '/x', quiet: true, note: 'two words' });

  const dir = tmp(t);
  const missing = readJson(path.join(dir, 'nope.json'));
  assert.deepEqual([missing.ok, missing.missing], [false, true]);
  const errorOf = (text) => {
    fs.writeFileSync(path.join(dir, 'bad.json'), text);
    const res = readJson(path.join(dir, 'bad.json'));
    assert.equal(res.ok, false);
    return res.error;
  };
  assert.equal(errorOf('{"a": 1,\n "b": }'), "Unexpected token '}' (line 2, column 7)");
  assert.match(errorOf('{\n  "a": [1, 2,\n  ],\n}'), /\(line 3, column 3 — remove the trailing comma before it\)$/);
  assert.match(errorOf('{\n  "a": 1, // note\n  "b": 2\n}'), /\(line 2, column 11 — JSON has no comments; remove it\)$/);
  assert.match(errorOf("{'a': 1}"), /\(line 1, column 2 — JSON strings use double quotes\)$/);
  assert.match(errorOf('{"a": "unterminated}'), /line 1/);
  assert.match(errorOf('{"a": 1'), /^Unexpected end of file|line 1/);
  assert.match(errorOf('{"a": 1} trailing'), /line 1, column 10/);
  for (const good of ['{}', '[]', ' {"a": [1, -2.5e3, true, null, "x\\n\\u00e9"], "b": {}} ', '"s"', '0']) assert.equal(jsonErrorOffset(good), -1, good);
  fs.writeFileSync(path.join(dir, 'bom.json'), '﻿{"a": 1}');
  assert.deepEqual(readJson(path.join(dir, 'bom.json')), { ok: true, value: { a: 1 } });
});

test('the example project is valid and its numbers add up', (t) => {
  const dir = copyExample(t);
  // with a fresh scan in place, the inventory accounts for every candidate the scanner reports
  write(dir, { '.redesign/scan.json': scan(dir) });
  const p = loadProject(dir);
  assert.ok(p.scan && p.scan.candidates.length >= 15);
  // one deliberate warning: proposal B shows what a match with the taste dictionary looks like
  assert.deepEqual(codes(p), ['W_TASTE'], JSON.stringify(p.diagnostics, null, 2));
  assert.equal(p.diagnostics[0].scope, 'proposal:b');
  assert.equal(p.features.length, 32);
  assert.equal(p.current.screens.length, 15);
  assert.deepEqual(p.proposals.map((d) => [d.id, d.strategy, d.screens.length, d.metrics.placed, d.metrics.total, d.metrics.coreAvgTaps]), [
    ['a', 'conservative', 15, 30, 30, 0.5],
    ['b', 'structural', 13, 30, 30, 0.75],
    ['c', 'bold', 14, 30, 30, 0.75],
  ]);
  assert.equal(p.current.metrics.coreAvgTaps, 1.25);
  for (const d of [p.current, ...p.proposals]) {
    assert.deepEqual(d.metrics.unreachable, [], `${d.id}: every screen is reachable`);
    assert.ok(d.screens.every((s) => s.hasVisual), `${d.id}: every screen has a mockup`);
  }
  assert.equal(computeStatus(p).phase, 'review');
});
