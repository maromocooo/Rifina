import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadProject } from '../src/core/project.mjs';
import { buildState } from '../src/core/state.mjs';
import { composeScreen } from '../src/core/compose.mjs';
import { computeStatus } from '../src/core/status.mjs';
import { mapText, textStrings } from '../src/core/html.mjs';
import { catalogFor, collect, languageDoubt, languageName, localize, normalizeLang, progress, sameLanguage, sourceStrings } from '../src/core/i18n.mjs';
import { handleMessage } from '../src/mcp/server.mjs';
import { EXAMPLE, cli, copyExample, editJson, minimalProject, readJsonFile, tmp, write } from './helpers.mjs';

const i18n = (root, ...rest) => path.join(root, '.redesign', 'i18n', ...rest);
const mini = (t) => write(tmp(t), minimalProject());
/** Write a catalog the way `redesign translate` saves one. */
const catalog = (root, lang, strings, extra = {}) => write(root, { [`.redesign/i18n/${lang}.json`]: { schema: 'redesign/translation@1', lang, from: 'en', strings, ...extra } });

/** Fill the pending batch from a table; anything the table does not cover stays empty. */
function fill(root, lang, table) {
  const file = i18n(root, `${lang}.todo.json`);
  const doc = readJsonFile(file);
  let n = 0;
  for (const strings of Object.values(doc.todo)) {
    for (const source of Object.keys(strings)) {
      if (typeof table === 'function' ? true : source in table) {
        strings[source] = typeof table === 'function' ? table(source) : table[source];
        n++;
      }
    }
  }
  fs.writeFileSync(file, JSON.stringify(doc, null, 2));
  return n;
}

test('language tags: canonical form, same written language, names', () => {
  assert.equal(normalizeLang('ja'), 'ja');
  assert.equal(normalizeLang('JA_jp.UTF-8'), 'ja-JP');
  assert.equal(normalizeLang('pt_br'), 'pt-BR');
  assert.equal(normalizeLang('en-us'), 'en-US');
  // Chinese is named by its script: that is what decides the text
  assert.equal(normalizeLang('zh'), 'zh-Hans');
  assert.equal(normalizeLang('zh-CN'), 'zh-Hans');
  assert.equal(normalizeLang('zh-TW'), 'zh-Hant');
  assert.equal(normalizeLang('zh-Hant-HK'), 'zh-Hant');
  for (const bad of ['', 'english', 'C', 'POSIX', 'und', 'x', '../en', 'en/../..', 'en json', null, undefined, 5, {}]) assert.equal(normalizeLang(bad), null, String(bad));

  assert.ok(sameLanguage('en', 'en-GB'));
  assert.ok(sameLanguage('pt', 'pt-BR'));
  assert.ok(sameLanguage('zh-CN', 'zh-Hans'));
  assert.ok(!sameLanguage('zh-TW', 'zh-Hans'));
  assert.ok(!sameLanguage('ja', 'en'));
  assert.ok(!sameLanguage(null, 'en') && !sameLanguage('nonsense!', 'nonsense!'));

  assert.equal(languageName('ja'), 'Japanese');
  assert.equal(languageName('zh-Hans'), 'Simplified Chinese');
  assert.equal(languageName('ja', 'ja'), '日本語');
});

test('mapText offers every piece of readable text, and leaves untouched markup byte for byte', () => {
  const html = [
    '<!-- 本棚: a comment is never offered -->',
    '<style>.x::after { content: "保存"; }</style>',
    '<header class="rd-nav"><h1>  本棚\n  </h1><button data-goto="add" aria-label="本を追加" title=\'並び替え\'><i class="rd-i rd-i-plus"></i></button></header>',
    '<main class="rd-body" data-feature="book-list">',
    '  <input type="search" placeholder="タイトルで検索" value="三体"><input type="hidden" value="秘密"><input type="checkbox" value="読了">',
    '  <a class="rd-row" data-goto="detail" data-label="本をタップ"><b>三体</b><small>64% &amp; 12:30</small></a>',
    '  <p>A &lt; B なら<b>保存</b>する</p><img alt="表紙" src="cover.png">',
    '  <svg><text x="1">1月</text></svg><script>var 保存 = 1</script>',
    '</main>',
  ].join('\n');

  assert.deepEqual(textStrings(html), ['本棚', '本を追加', '並び替え', 'タイトルで検索', '三体', '本をタップ', '64% & 12:30', 'A < B なら', '保存', 'する', '表紙', '1月']);
  assert.equal(mapText(html, () => null), html, 'nothing to translate: nothing changes');
  assert.equal(mapText(html, (s) => s), html, 'the same text back: nothing changes');

  const en = { 本棚: 'Library', 本を追加: 'Add a "book"', 並び替え: 'Sort', タイトルで検索: 'Search <by> title', 三体: 'The Three-Body Problem', 本をタップ: 'Tap a book', 'A < B なら': 'If A < B,', 保存: 'save', する: 'it', 表紙: 'Cover', '1月': 'Jan' };
  const out = mapText(html, (s) => en[s]);
  // whitespace around text survives, so the layout of the source file does
  assert.ok(out.includes('<h1>  Library\n  </h1>'));
  // attributes are rewritten with their value escaped; other attributes and their order are kept
  assert.ok(out.includes('<button data-goto="add" aria-label="Add a &quot;book&quot;" title="Sort">'));
  assert.ok(out.includes('<input type="search" placeholder="Search &lt;by&gt; title" value="The Three-Body Problem">'));
  // values that are not shown as text are left alone
  assert.ok(out.includes('<input type="hidden" value="秘密"><input type="checkbox" value="読了">'));
  assert.ok(out.includes('data-label="Tap a book"><b>The Three-Body Problem</b><small>64% &amp; 12:30</small>'));
  assert.ok(out.includes('<p>If A &lt; B,<b>save</b>it</p><img alt="Cover" src="cover.png">'));
  assert.ok(out.includes('<text x="1">Jan</text>'));
  // comments, styles and scripts pass through as they are
  assert.ok(out.includes('<!-- 本棚: a comment is never offered -->'));
  assert.ok(out.includes('<style>.x::after { content: "保存"; }</style>'));
  assert.ok(out.includes('<script>var 保存 = 1</script>'));
  assert.ok(out.includes('data-feature="book-list"') && out.includes('data-goto="detail"'));

  // a translation can never bring markup with it
  const evil = mapText('<p>hello</p><a title="x">y</a>', (s) => ({ hello: '<img src=x onerror=alert(1)>', x: '" onmouseover="alert(1)', y: '</a><script>alert(1)</script>' })[s]);
  assert.ok(!/<img|<script|onmouseover="alert/.test(evil), evil);
  assert.equal(mapText('', () => 'x'), '');
  assert.equal(mapText('plain text', (s) => s.toUpperCase()), 'PLAIN TEXT');
});

test('collect lists what a person reads, by where it appears, and nothing else', (t) => {
  const root = mini(t);
  editJson(path.join(root, '.redesign/proposals/a/proposal.json'), (p) => {
    p.features.dropped = [{ id: 'reminder', reason: 'Nobody turned it on.' }];
    p.features.notes = { 'add-item': 'On the list itself.' };
    p.transitions = [{ from: 'add', to: 'home', type: 'auto', trigger: 'After saving' }];
  });
  write(root, { '.redesign/proposals/a/screens/home.html': '<main class="rd-body"><div class="rd-list" data-feature="item-list"><div class="rd-row">Milk<span class="rd-row-end">2 × 1.5 L</span></div></div><button class="rd-btn" data-goto="add" aria-label="Add item">＋</button><p>12:30 — 64%</p></main>\n' });
  const project = loadProject(root);
  const sections = collect(project);
  const by = Object.fromEntries(sections.map((s) => [s.name, s]));

  assert.deepEqual(by.app.strings, ['Mini', 'A tiny list app.', 'Make adding items faster']);
  assert.equal(by.app.scope, 'inventory');
  assert.deepEqual(by['features: names and groups'].strings, ['Item list', 'Add item', 'Reminder']);
  assert.deepEqual(by['problems found'].strings, ['Adding is buried', 'Adding an item takes 1 tap and lives on the detail screen.']);
  // the strategy is one of the viewer's own words, so it is not on the list; the agent's wording is
  assert.deepEqual(by['proposal a'].strings, ['Add from the list', 'The add button moves to the first screen.', 'Adding happens where the list is, so the detail screen only shows an item.', 'The list screen gets one more control.', 'Nobody turned it on.', 'On the list itself.']);
  assert.ok(by['proposal a: screens and navigation'].strings.includes('After saving'), 'a transition that happens without a tap has words too');
  // text without letters is shown as written; attributes that are read count
  assert.deepEqual(by['proposal a: screen home (Items)'].strings, ['Milk', '2 × 1.5 L', 'Add item']);
  assert.equal(by['proposal a: screen home (Items)'].scope, 'a/home');
  assert.ok(by['current app: screen list (Items)'].strings.includes('Open item'), 'data-label');

  const all = sourceStrings(project);
  for (const s of all) assert.ok(/\p{L}/u.test(s), s);
  assert.ok(!all.has('conservative') && !all.has('list') && !all.has('p1') && !all.has('App/ListView.swift'), 'ids, enums and paths are not text');
  assert.ok(all.has('Milk') && all.size < sections.reduce((n, s) => n + s.strings.length, 0), 'a string that appears twice is one string');

  editJson(path.join(root, '.redesign/proposals/a/proposal.json'), (p) => (p.strategy = 'Add first'));
  assert.ok(sourceStrings(loadProject(root)).has('Add first'));
});

test('redesign translate hands out batches and saves what was filled in', (t) => {
  const root = mini(t);
  const run = (...args) => cli(['translate', ...args, '--root', root]);

  const none = run();
  assert.equal(none.code, 0);
  assert.match(none.out, /Languages of Mini/);
  assert.match(none.out, /en +English — the language the content is written in/);

  assert.match(run('en-GB').out, /already written in English \(en\)/);
  const bad = run('japanese');
  assert.equal(bad.code, 1);
  assert.match(bad.err, /"japanese" is not a language code/);
  assert.ok(!fs.existsSync(i18n(root)), 'nothing was written so far');

  // first batch: small, in the order of the sections
  const first = run('ja', '--batch', '6');
  assert.equal(first.code, 0, first.err);
  assert.match(first.out, /^# Japanese \(ja\) — translated from English \(en\)/);
  const total = sourceStrings(loadProject(root)).size;
  assert.match(first.out, new RegExp(`${total} of ${total} strings to go`));
  assert.match(first.out, /\.redesign\/i18n\/ja\.todo\.json now holds the next 6/);
  assert.match(first.out, /Plain text: no HTML/, 'the rules come with the first batch');
  const todo = readJsonFile(i18n(root, 'ja.todo.json'));
  assert.equal(todo.schema, 'redesign/translation-todo@1');
  assert.equal(todo.lang, 'ja');
  assert.equal(todo.from, 'en');
  assert.deepEqual(Object.keys(todo.todo), ['app', 'features: names and groups']);
  assert.deepEqual(todo.todo.app, { Mini: '', 'A tiny list app.': '', 'Make adding items faster': '' });
  assert.deepEqual(readJsonFile(i18n(root, 'ja.json')), { schema: 'redesign/translation@1', lang: 'ja', from: 'en', strings: {} }, 'the language exists from the first run on');
  assert.match(fs.readFileSync(i18n(root, '.gitignore'), 'utf8'), /^\*\.todo\.json$/m, 'a batch is a working file, not something to commit');

  // running again without filling anything in hands out the same batch
  assert.deepEqual(readJsonFile(i18n(root, 'ja.todo.json')), (run('ja', '--batch', '6'), readJsonFile(i18n(root, 'ja.todo.json'))));

  // fill in some, leave one empty, change one key by mistake
  fill(root, 'ja', { Mini: 'ミニ', 'A tiny list app.': '小さなリストアプリ。', 'Item list': '項目の一覧', 'Add item': '  項目を追加  ' });
  editJson(i18n(root, 'ja.todo.json'), (doc) => {
    delete doc.todo['features: names and groups'].Reminder;
    doc.todo['features: names and groups']['Reminders'] = 'リマインダー';
  });
  const second = run('ja', '--batch', '6');
  assert.equal(second.code, 0, second.err);
  assert.match(second.out, /Saved 4 translations\./);
  assert.match(second.out, /1 value was left empty; it comes back in the next batch/);
  assert.match(second.out, /1 key did not match a string of the project and was skipped[^\n]*"Reminders"/);
  assert.ok(!/Plain text: no HTML/.test(second.out), 'the rules are not repeated');
  const saved = readJsonFile(i18n(root, 'ja.json'));
  assert.deepEqual(saved.strings, { Mini: 'ミニ', 'A tiny list app.': '小さなリストアプリ。', 'Item list': '項目の一覧', 'Add item': '項目を追加' });
  const next = readJsonFile(i18n(root, 'ja.todo.json'));
  assert.deepEqual(Object.keys(next.todo.app), ['Make adding items faster'], 'what was left empty leads the next batch');
  assert.ok('Reminder' in next.todo['features: names and groups']);
  // terms translated so far come along, for consistency
  assert.deepEqual(next.glossary, { 'Item list': '項目の一覧', 'Add item': '項目を追加' });

  assert.match(run('ja', '--status').out, new RegExp(`Japanese \\(ja\\): 4 of ${total} strings translated, ${total - 4} to go`));
  assert.deepEqual(JSON.parse(run('ja', '--status', '--json').out), { lang: 'ja', from: 'en', total, done: 4, missing: total - 4 });

  // a broken file is reported with its position; nothing is saved and nothing is overwritten
  const before = fs.readFileSync(i18n(root, 'ja.json'), 'utf8');
  fs.writeFileSync(i18n(root, 'ja.todo.json'), '{ "todo": { "app": { "Make adding items faster": "項目の追加を速くしたい", } } }');
  const broken = run('ja');
  assert.equal(broken.code, 1);
  assert.match(broken.out, /ja\.todo\.json is not valid JSON: .*line 1, column \d+ — remove the trailing comma/);
  assert.match(broken.out, /Nothing was saved, and nothing is lost/);
  assert.equal(fs.readFileSync(i18n(root, 'ja.json'), 'utf8'), before);
  assert.match(fs.readFileSync(i18n(root, 'ja.todo.json'), 'utf8'), /項目の追加を速くしたい/);

  // a flat {source: translation} is understood as well
  fs.writeFileSync(i18n(root, 'ja.todo.json'), JSON.stringify({ todo: { 'Make adding items faster': '項目の追加を速くしたい' } }));
  assert.match(run('ja').out, /Saved 1 translation\./);

  // the rest in one go
  let rounds = 0;
  for (;;) {
    assert.ok(rounds++ < 5, 'the loop ends');
    const n = fill(root, 'ja', (source) => `訳:${source}`);
    const res = run('ja');
    assert.equal(res.code, 0, res.err);
    if (n === 0 || /All \d+ strings are translated/.test(res.out)) {
      assert.match(res.out, new RegExp(`All ${total} strings are translated\\. The viewer shows them when the user picks Japanese`));
      break;
    }
  }
  assert.ok(!fs.existsSync(i18n(root, 'ja.todo.json')), 'the batch file is gone when nothing is left');
  assert.equal(Object.keys(readJsonFile(i18n(root, 'ja.json')).strings).length, total);
  assert.match(run().out, new RegExp(`ja +Japanese — complete \\(${total} strings\\)`));
  assert.match(run('ja').out, /All \d+ strings are translated/, 'running it again changes nothing');

  // the source moves on: only the new string is handed out, and a dropped one can be pruned
  editJson(path.join(root, '.redesign/inventory.json'), (inv) => (inv.app.summary = 'A small app for lists.'));
  const later = run('ja');
  assert.match(later.out, new RegExp(`1 of ${total} strings to go`));
  assert.deepEqual(readJsonFile(i18n(root, 'ja.todo.json')).todo, { app: { 'A small app for lists.': '' } });
  assert.match(run('ja', '--prune').out, /Dropped 1 translation of strings the project no longer contains/);
  assert.ok(!('A tiny list app.' in readJsonFile(i18n(root, 'ja.json')).strings));
  assert.match(run('ja', '--prune').out, /Nothing to drop/);

  const removed = run('ja', '--remove');
  assert.match(removed.out, /Removed Japanese \(ja\): \.redesign\/i18n\/ja\.json, \.redesign\/i18n\/ja\.todo\.json/);
  assert.deepEqual(fs.readdirSync(i18n(root)), ['.gitignore']);
  assert.match(run('ja', '--remove').out, /There was no translation into Japanese/);

  assert.equal(run('ja', '--batch', '0').code, 1);
  const empty = tmp(t);
  assert.equal(cli(['translate', 'ja', '--root', empty]).code, 1, 'nothing to translate without an inventory');
  assert.match(cli(['translate', '--root', empty]).out, /Nothing to translate yet/);
});

test('localize gives the project in another language without touching the original', (t) => {
  const root = mini(t);
  const before = loadProject(root);
  assert.equal(localize(before, 'ja'), before, 'no catalog: the project itself');
  assert.equal(localize(before, 'en-GB'), before, 'its own language: the project itself');

  catalog(root, 'ja', {
    'A tiny list app.': '小さなリストアプリ。',
    'Item list': '項目の一覧',
    'Add item': '項目を追加',
    'Adding is buried': '追加が奥にある',
    Items: '項目',
    'Add from the list': '一覧から追加',
    'The list screen gets one more control.': '一覧の画面に操作が 1 つ増える。',
    'Open item': '項目を開く',
    Add: '追加',
    Milk: '牛乳',
  });
  const project = loadProject(root);
  const ja = localize(project, 'ja');
  assert.notEqual(ja, project);
  assert.equal(localize(project, 'ja'), ja, 'the same view is handed out again');
  assert.equal(localize(ja, 'ja'), ja, 'a view can be localized again');
  assert.equal(localize(project, 'ja-JP'), ja, 'a region does not make another language');
  assert.equal(localize(project, 'ko'), project);
  assert.equal(localize(project, 'not a language'), project);

  assert.equal(ja.app.summary, '小さなリストアプリ。');
  assert.equal(ja.app.name, 'Mini', 'what has no translation stays as written');
  assert.deepEqual(ja.features.map((f) => f.name), ['項目の一覧', '項目を追加', 'Reminder']);
  assert.equal(ja.painPoints[0].title, '追加が奥にある');
  const a = ja.proposals[0];
  assert.equal(a.name, '一覧から追加');
  assert.equal(a.strategy, 'conservative', 'the viewer has its own word for it');
  assert.deepEqual(a.tradeoffs, ['一覧の画面に操作が 1 つ増える。']);
  assert.deepEqual(a.screens.map((s) => s.title), ['項目', 'New item']);
  // arrow labels are made of the screen's own strings, so they follow
  assert.equal(ja.current.edges.find((e) => e.from === 'list').label, '項目を開く');
  assert.equal(a.edges.find((e) => e.to === 'add').label, '追加');
  assert.equal(a.screens[0].hotspots[0].label, '追加');
  // structure and numbers are the same
  assert.deepEqual(a.metrics, project.proposals[0].metrics);
  assert.deepEqual(a.featureMap, project.proposals[0].featureMap);
  assert.equal(ja.diagnostics, project.diagnostics);

  // a picture is new when its words are: the revision changes for translated screens only
  assert.notEqual(a.screens[0].rev, project.proposals[0].screens[0].rev);
  assert.match(a.screens[0].rev, /^[0-9a-f]{10}$/);
  catalog(root, 'ja', { Milk: '牛乳' });
  const less = localize(loadProject(root), 'ja');
  assert.notEqual(less.proposals[0].screens[0].rev, a.screens[0].rev);
  assert.notEqual(less.proposals[0].screens[1].rev, project.proposals[0].screens[1].rev, 'the language is part of the revision');

  // the original is untouched
  assert.equal(project.app.summary, 'A tiny list app.');
  assert.equal(project.proposals[0].name, 'Add from the list');
  assert.equal(project.i18n, undefined);
  assert.deepEqual(computeStatus(ja).phase, computeStatus(project).phase);

  // what the viewer is told
  const state = buildState(ja);
  assert.equal(state.i18n.source, 'en');
  assert.equal(state.i18n.lang, 'ja');
  assert.equal(state.i18n.total, sourceStrings(project).size);
  assert.deepEqual(state.i18n.catalogs, [{ lang: 'ja', done: 10, requested: null }]);
  assert.equal(state.designs[1].name, '一覧から追加');
  assert.equal(buildState(project).i18n.lang, null);
  assert.equal(buildState(project).designs[1].name, 'Add from the list');
  assert.ok(!JSON.stringify(state).includes(root), 'no absolute path leaves the server');
});

test('one word, two translations: overrides for a design or a screen', (t) => {
  const root = mini(t);
  catalog(root, 'ja', { Items: '項目', Add: '追加', Milk: '牛乳' }, { scoped: { a: { Items: 'リスト' }, 'a/home': { Add: '新規' }, 'current/list': { Milk: 'ミルク' }, 'zz/none': { Milk: 'x' } } });
  const ja = localize(loadProject(root), 'ja');
  assert.deepEqual(ja.current.screens.map((s) => s.title), ['項目', 'Item'], 'everywhere else: the common translation');
  assert.deepEqual(ja.proposals[0].screens.map((s) => s.title), ['リスト', 'New item'], 'in design a');
  assert.equal(ja.proposals[0].edges.find((e) => e.to === 'add').label, '新規', 'on screen a/home');
  const html = (design, id) => composeScreen(ja, design, design.screens.find((s) => s.id === id));
  assert.match(html(ja.current, 'list'), />ミルク</);
  assert.match(html(ja.proposals[0], 'home'), />牛乳</);
  assert.match(html(ja.proposals[0], 'home'), />新規</);
  // an override does not count as progress, and one for a place that does not exist does no harm
  assert.deepEqual(progress(loadProject(root), catalogFor(loadProject(root).translations, 'ja')).done, 3);
});

test('a screen is composed in the language asked for', (t) => {
  const root = mini(t);
  editJson(path.join(root, '.redesign/proposals/a/proposal.json'), (p) => {
    p.navigation = { type: 'tabs', items: [{ screen: 'home', label: 'Items', icon: 'home' }, { screen: 'add', label: 'New item', icon: 'plus' }] };
    p.screens[1].kind = 'screen';
  });
  write(root, { '.redesign/proposals/a/screens/home.html': '<header class="rd-nav"><h1>Items</h1></header>\n<main class="rd-body">\n  <div class="rd-list" data-feature="item-list"><div class="rd-row">Milk &amp; eggs</div></div>\n  <button class="rd-btn" data-goto="add" aria-label="Add item"><i class="rd-i rd-i-plus"></i></button>\n</main>\n' });
  catalog(root, 'ja', { Items: '項目', 'New item': '新しい項目', 'Milk & eggs': '牛乳と卵 <2 個>', 'Add item': '項目を追加' });
  const project = loadProject(root);
  assert.deepEqual(project.diagnostics.filter((d) => d.level === 'error'), []);
  const page = (pr) => composeScreen(pr, pr.proposals[0], pr.proposals[0].screens[0]);

  const en = page(project);
  assert.match(en, /<html lang="en">/);
  assert.match(en, /<h1>Items<\/h1>/);
  assert.match(en, /<span>New item<\/span>/);

  const ja = page(localize(project, 'ja'));
  assert.match(ja, /<html lang="ja">/);
  assert.match(ja, /<title>項目<\/title>/);
  assert.match(ja, /<h1>項目<\/h1>/);
  assert.match(ja, /<div class="rd-row">牛乳と卵 &lt;2 個&gt;<\/div>/, 'a translation is text, whatever it contains');
  assert.match(ja, /<button class="rd-btn" data-goto="add" aria-label="項目を追加">/);
  assert.match(ja, /<a class="rd-tab is-active" data-goto="home"><i class="rd-i rd-i-home"><\/i><span>項目<\/span><\/a>/);
  assert.match(ja, /<span>新しい項目<\/span>/);
  // only words differ
  const strip = (s) => s.replace(/>[^<]*</g, '><').replace(/(aria-label|lang)="[^"]*"/g, '$1').replace(/\?v=[0-9a-f]+/g, '');
  assert.equal(strip(ja), strip(en));
});

test('status names the languages that are behind, after the design and the comments', (t) => {
  const root = mini(t);
  const project = () => loadProject(root);
  assert.deepEqual(computeStatus(project()).translations, []);
  assert.ok(!/languages/.test(cli(['status', '--root', root]).out));

  // asked for in the viewer: an empty catalog
  write(root, { '.redesign/i18n/ko.json': { schema: 'redesign/translation@1', lang: 'ko', from: 'en', requested: '2026-11-14T10:00:00.000Z', strings: {} } });
  const total = sourceStrings(project()).size;
  let st = computeStatus(project());
  assert.equal(st.phase, 'review');
  assert.deepEqual(st.translations, [{ lang: 'ko', total, done: 0, missing: total }]);
  assert.match(st.next[0], /The user wants the content in another language: Korean — `redesign translate ko` \(\d+ of \d+ strings to go\)/);
  assert.match(st.next[1], /All 1 proposals are valid/);
  const text = cli(['status', '--root', root]).out;
  assert.match(text, /languages {2}en \(as written\) · ko 0\/\d+ \(asked for in the viewer\)/);

  // partly translated: the content moved on after the translation, which is said in other words
  const asked = readJsonFile(path.join(root, '.redesign/i18n/ko.json'));
  write(root, { '.redesign/i18n/ko.json': { schema: 'redesign/translation@1', lang: 'ko', from: 'en', strings: { [[...sourceStrings(project())][0]]: '가' } } });
  st = computeStatus(project());
  assert.match(st.next[0], /The content changed after it was translated\. Bring the translation up to date: Korean — `redesign translate ko` \(\d+ of \d+ strings to go\)\./);
  assert.ok(!st.next.some((line) => /wants the content/.test(line)));
  write(root, { '.redesign/i18n/ko.json': asked });

  // open comments come first: they change the text
  write(root, { '.redesign/feedback.json': { selected: null, items: [{ id: 'c1', at: '2026-11-14T10:00:00.000Z', design: 'a', screen: null, text: 'Bigger button', status: 'open' }] } });
  st = computeStatus(project());
  assert.equal(st.phase, 'feedback');
  assert.match(st.next[0], /The user left 1 comment/);
  assert.match(st.next.at(-1), /Afterwards, bring the translations up to date: Korean/);
  fs.rmSync(path.join(root, '.redesign/feedback.json'));

  // a proposal that is still broken comes first as well
  fs.rmSync(path.join(root, '.redesign/proposals/a/screens/add.html'));
  st = computeStatus(project());
  assert.equal(st.phase, 'proposals-fix');
  assert.match(st.next.at(-1), /Once the proposals are complete, translate the content: Korean/);
  write(root, { '.redesign/proposals/a/screens/add.html': minimalProject()['.redesign/proposals/a/screens/add.html'] });

  // complete: nothing to do, and it shows as done
  catalog(root, 'ko', Object.fromEntries([...sourceStrings(project())].map((s) => [s, `번역 ${s}`])));
  st = computeStatus(project());
  assert.deepEqual(st.translations, []);
  assert.match(st.next[0], /All 1 proposals are valid/);
  assert.match(cli(['status', '--root', root]).out, /languages {2}en \(as written\) · ko ✔/);
  assert.match(cli(['guide', 'translate', '--root', root]).out, /- Korean \(`ko`\): complete \(\d+ strings\)\./);
  assert.match(cli(['guide', 'translate', '--root', root]).out, /The content is written in English \(`en`, from "app.language" in the inventory\)/);
});

test('catalogs that cannot be read are reported and ignored', (t) => {
  const root = mini(t);
  write(root, {
    '.redesign/i18n/ja.json': '{ "strings": { "Items": "項目", } }',
    '.redesign/i18n/english.json': { strings: {} },
    '.redesign/i18n/ko.json': ['not', 'an', 'object'],
    '.redesign/i18n/de.json': { strings: { Items: 'Einträge', 'Add item': 5, Milk: '   ', '': 'x' }, scoped: 'nope' },
    '.redesign/i18n/de.todo.json': 'not json at all',
    '.redesign/i18n/notes.txt': 'ignored',
  });
  const project = loadProject(root);
  assert.deepEqual(project.translations.catalogs.map((c) => [c.lang, [...c.strings]]), [['de', [['Items', 'Einträge']]]], 'only real translations count');
  const problems = project.diagnostics.filter((d) => d.code === 'W_I18N_FILE');
  assert.equal(problems.length, 3);
  assert.ok(problems.every((d) => d.level === 'warning' && d.scope === 'project'));
  assert.match(problems.map((d) => d.message).join('\n'), /english\.json[^\n]*is not named after a language/);
  assert.match(problems.map((d) => d.message).join('\n'), /ja\.json — not valid JSON: .*remove the trailing comma/);
  assert.match(problems.map((d) => d.message).join('\n'), /ko\.json — must contain a JSON object/);
  assert.equal(project.diagnostics.filter((d) => d.level === 'error').length, 0, 'a broken translation never fails the check');
  assert.equal(localize(project, 'ja'), project);
  assert.equal(localize(project, 'de').proposals[0].screens[0].title, 'Einträge');
});

test('the language the inventory names is checked against what is written', (t) => {
  const root = copyExample(t);
  const inv = path.join(root, '.redesign', 'inventory.json');
  const name = (language) => editJson(inv, (v) => (language === undefined ? delete v.app.language : (v.app.language = language)));
  const warnings = () => loadProject(root).diagnostics.filter((d) => d.code === 'W_LANGUAGE');

  // the example is written in Japanese and says so
  assert.equal(languageDoubt(loadProject(root)), null);
  assert.deepEqual(warnings(), []);

  // named as English: the viewer would call the Japanese text the English original, and offer no translation
  name('en');
  const doubt = languageDoubt(loadProject(root));
  assert.equal(doubt.source, 'en');
  assert.equal(doubt.looks, 'ja');
  assert.ok(doubt.off * 2 > doubt.total);
  const [warning] = warnings();
  assert.equal(warning.level, 'warning');
  assert.match(warning.message, /app\.language is "en", but \d+ of \d+ descriptions are written in another script \(they look like "ja"\)/);
  assert.match(warning.fix, /set "app\.language" to "ja"; `redesign translate en` then gives the rest/);
  const asked = cli(['translate', 'en', '--root', root]);
  assert.equal(asked.code, 1, 'not "already written in English"');
  assert.match(asked.err, /they look like Japanese \(ja\)/);
  assert.match(asked.err, /set "app\.language" in \.redesign\/inventory\.json to "ja" and run `redesign translate en` again/);

  // another language of another script
  name('ko');
  assert.equal(languageDoubt(loadProject(root)).looks, 'ja');
  // a language that shares the script is not told apart, and no doubt is raised
  name('zh-Hans');
  assert.equal(languageDoubt(loadProject(root)), null);

  // no code at all
  name('Japanese');
  assert.match(warnings()[0].message, /app\.language "Japanese" is not a language code/);
  name(undefined);
  assert.match(warnings()[0].message, /app\.language is missing/);
  assert.match(warnings()[0].fix, /the code of the language everything here is written in/);

  // English prose that quotes other scripts here and there stays English; a handful of sentences is too little to judge
  const small = mini(t);
  assert.equal(languageDoubt(loadProject(small)), null);
  editJson(path.join(small, '.redesign', 'inventory.json'), (v) => (v.app.summary = 'A tiny list app, 小さなリスト.'));
  assert.equal(languageDoubt(loadProject(small)), null);
  assert.deepEqual(loadProject(small).diagnostics.filter((d) => d.code === 'W_LANGUAGE'), []);
});

test('shot --lang needs a translation to picture', (t) => {
  const root = mini(t);
  const none = cli(['shot', 'a', '--lang', 'ja', '--root', root]);
  assert.equal(none.code, 1);
  assert.match(none.err, /there is no translation into "ja" \(none yet; start one with `redesign translate ja`\)/);
  assert.match(cli(['shot', 'a', '--lang', 'klingon!', '--root', root]).err, /there is no translation into "klingon!"/);
});

test('the translate tool of the MCP server runs the same loop', async (t) => {
  const root = mini(t);
  const call = async (args) => (await handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'redesign_translate', arguments: { root, ...args } } }, { root })).result;
  assert.match((await call({})).content[0].text, /Languages of Mini/);
  const first = await call({ lang: 'ja', batch: 100 });
  assert.equal(first.isError, false);
  assert.match(first.content[0].text, /ja\.todo\.json now holds the next \d+/);
  fill(root, 'ja', (s) => `訳:${s}`);
  assert.match((await call({ lang: 'ja' })).content[0].text, /All \d+ strings are translated/);
  assert.match((await call({ lang: 'ja', status: true })).content[0].text, /Japanese \(ja\): complete/);
  assert.equal((await call({ lang: 'nope!' })).isError, true);
  assert.match((await call({ lang: 'ja', remove: true })).content[0].text, /Removed Japanese/);
});

test('the bundled example ships a complete English translation', () => {
  const project = loadProject(EXAMPLE);
  assert.equal(project.translations.source, 'ja');
  const en = catalogFor(project.translations, 'en');
  assert.ok(en, 'examples/tsundoku-ios/.redesign/i18n/en.json exists');
  const p = progress(project, en);
  assert.equal(p.missing, 0, `the example changed without its translation: run \`redesign translate en\` in examples/tsundoku-ios (${p.missing} strings)`);
  const all = sourceStrings(project);
  for (const key of en.strings.keys()) assert.ok(all.has(key), `"${key}" is translated but no longer in the example (redesign translate en --prune)`);
  // overrides point at screens that exist and at strings those screens contain
  assert.ok(en.scoped.size >= 1);
  for (const [scope, map] of en.scoped) {
    const [designId, screenId] = scope.split('/');
    const design = designId === 'current' ? project.current : project.proposals.find((d) => d.id === designId);
    const screen = design?.screens.find((s) => s.id === screenId);
    assert.ok(screen, `scoped "${scope}" names a screen`);
    for (const key of map.keys()) assert.ok(screen.strings.includes(key), `${scope}: "${key}" is on that screen`);
  }
  assert.ok(!fs.existsSync(path.join(EXAMPLE, '.redesign/i18n/en.todo.json')), 'no unfinished batch is shipped');
  assert.deepEqual(project.diagnostics.filter((d) => d.code === 'W_I18N_FILE'), []);

  const view = localize(project, 'en');
  assert.deepEqual(view.proposals.map((d) => d.name), ['Pick up where you left off', 'Today · Books · Review', 'Open and read']);
  assert.deepEqual(view.proposals[1].navigation.items.map((i) => i.label), ['Today', 'Books', 'Review']);
  const state = buildState(view);
  // nothing a reader of English would still see in Japanese. The taste dictionary is the user's own words and stays;
  // the check messages are the tool's, in English, and quote the source where they name something.
  const { taste, feedback, diagnostics, status, ...shown } = state;
  const japanese = JSON.stringify(shown).match(/[぀-ヿ一-鿿][^"]*/g) ?? [];
  assert.deepEqual([...new Set(japanese)].filter((s) => !project.taste.entries.some((e) => e.title.includes(s) || s.includes(e.title))), []);
  const home = composeScreen(view, view.proposals[1], view.proposals[1].screens.find((s) => s.id === 'home'));
  assert.match(home, /<html lang="en">/);
  assert.ok(!/[぀-ヿ一-鿿]/.test(home.replace(/<style[\s\S]*?<\/style>/g, '')), 'the screen is in English throughout');
  assert.match(home, />14 \/ 24</, 'the override for this screen');
});

test('a copy of the example can be translated further without disturbing what is there', (t) => {
  const root = copyExample(t);
  const res = cli(['translate', 'en', '--root', root]);
  assert.match(res.out, /All \d+ strings are translated/);
  const first = cli(['translate', 'ko', '--root', root]);
  assert.match(first.out, /^# Korean \(ko\) — translated from Japanese \(ja\)/);
  const todo = readJsonFile(i18n(root, 'ko.todo.json'));
  assert.equal(Object.values(todo.todo).reduce((n, s) => n + Object.keys(s).length, 0), 150, 'the default batch');
  assert.match(cli(['status', '--root', root]).out, /languages {2}ja \(as written\) · en ✔ · ko 0\/\d+/);
});
