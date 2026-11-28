import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadProject } from '../src/core/project.mjs';
import { computeStatus } from '../src/core/status.mjs';
import { buildState } from '../src/core/state.mjs';
import { compileRule, entryId, loadTaste, projectPlatforms, sniffImage, updateEntry } from '../src/core/taste.mjs';
import { cmdShot, cmdTaste } from '../src/commands.mjs';
import { findBrowser } from '../src/shot.mjs';
import { ROOT, cli, copyExample, editJson, minimalProject, personalHome, personalTaste, readJsonFile, tmp, write } from './helpers.mjs';

// 1×1 transparent PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const HOME = (inner) => `<main class="rd-body">${inner}<div class="rd-list" data-feature="item-list"><div class="rd-row">Milk</div></div><button class="rd-btn" data-goto="add">Add</button></main>\n`;

/** A minimal project plus a personal dictionary for this test. `home` replaces the entry screen of proposal a. */
function setup(t, { home, files = {} } = {}) {
  const personal = personalTaste(t);
  const dir = write(tmp(t), { ...minimalProject(), ...(home != null ? { '.rifina/proposals/a/screens/home.html': HOME(home) } : {}), ...files });
  return { dir, personal };
}
const entry = (base, list, id, value) => write(base, { [`${list}/${id}.json`]: { schema: 'rifina/taste-entry@1', ...value } });
const proposal = (dir) => loadProject(dir).proposals[0];
const codes = (project, scope = 'proposal:a') => project.diagnostics.filter((d) => d.scope === scope).map((d) => d.code);
const matched = (dir) => proposal(dir).taste.matches.map((m) => m.id);
const verdicts = (dir, value) => editJson(path.join(dir, '.rifina/proposals/a/taste-review.json'), (r) => Object.assign(r.verdicts, value));

test('without a dictionary nothing changes', (t) => {
  const { dir } = setup(t);
  const p = loadProject(dir);
  assert.equal(p.taste.active, false);
  assert.equal(p.proposals[0].taste, null);
  assert.deepEqual(p.diagnostics, []);
  const out = cli(['taste', '--root', dir]).out;
  assert.match(out, /No taste dictionary yet/);
  assert.match(out, /rifina taste init/);
  assert.ok(!cli(['status', '--root', dir]).out.includes('taste '));
});

test('the starter entries are valid in both languages', (t) => {
  const dir = path.join(ROOT, 'taste', 'starter');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
  assert.ok(files.length >= 10);
  for (const f of files) {
    const e = readJsonFile(path.join(dir, f));
    assert.match(f, /^[a-z0-9][a-z0-9-]*\.json$/);
    for (const lang of ['en', 'ja']) {
      assert.ok(e.title[lang] && e.title[lang].length <= 60, `${f}: ${lang} title`);
      assert.ok(e.note[lang] && e.note[lang].length >= 40, `${f}: ${lang} note`);
    }
    assert.ok(e.weight >= 1 && e.weight <= 5, f);
    for (const rule of e.detect ?? []) assert.ok(compileRule(rule).rule, `${f}: ${JSON.stringify(rule)} → ${compileRule(rule).problem}`);
  }

  for (const [lang, word] of [['ja', 'グラデーション'], ['en', 'gradients']]) {
    const personal = personalTaste(t);
    const res = cli(['taste', 'init', '--lang', lang]);
    assert.equal(res.code, 0, res.err);
    const taste = loadTaste(tmp(t));
    assert.deepEqual(taste.problems, []);
    assert.equal(taste.entries.length, files.length);
    assert.ok(taste.entries.every((e) => e.list === 'avoid' && e.scope === 'personal' && e.source === 'rifina starter'));
    assert.ok(taste.entries.find((e) => e.id === 'purple-gradient').title.includes(word));
    assert.deepEqual(readJsonFile(path.join(personal, 'taste.json')), { schema: 'rifina/taste@1', limit: 5 });
  }
});

test('init never overwrites, and --empty adds nothing', (t) => {
  const personal = personalTaste(t);
  entry(personal, 'avoid', 'purple-gradient', { title: 'Mine', weight: 5 });
  const out = cli(['taste', 'init', '--lang', 'en']).out;
  assert.match(out, /Left 1 entry you already had untouched: purple-gradient/);
  assert.equal(readJsonFile(path.join(personal, 'avoid/purple-gradient.json')).title, 'Mine');

  const dir = tmp(t);
  const res = cli(['taste', 'init', '--empty', '--project', '--root', dir]);
  assert.equal(res.code, 0, res.err);
  assert.deepEqual(fs.readdirSync(path.join(dir, '.rifina/taste')).sort(), ['avoid', 'like', 'taste.json']);
  assert.deepEqual(fs.readdirSync(path.join(dir, '.rifina/taste/avoid')), []);
});

test('add records an entry with its screenshots; remove deletes them', (t) => {
  const { dir, personal } = setup(t);
  write(dir, { 'shots/one.png': '', 'shots/two.jpeg': '' });
  fs.writeFileSync(path.join(dir, 'shots/one.png'), PNG);
  fs.writeFileSync(path.join(dir, 'shots/two.jpeg'), PNG);

  const res = cli(['taste', 'add', '--avoid', 'Stat tiles on Home', '--note', 'Three number tiles above the list.', '--platform', 'ios,android', '--tag', 'layout', '--tag', 'home', '--weight', '3', '--image', 'shots/one.png', '--image', 'shots/two.jpeg', '--source', 'my old app', '--root', dir]);
  assert.equal(res.code, 0, res.err + res.out);
  assert.match(res.out, /Added to the blacklist \(avoid\): `stat-tiles-on-home`/);
  assert.match(res.out, /judged by the agent on every proposal/);
  const file = path.join(personal, 'avoid/stat-tiles-on-home.json');
  const saved = readJsonFile(file);
  assert.deepEqual({ ...saved, added: 'x' }, {
    schema: 'rifina/taste-entry@1',
    title: 'Stat tiles on Home',
    note: 'Three number tiles above the list.',
    platforms: ['ios', 'android'],
    tags: ['layout', 'home'],
    weight: 3,
    images: ['stat-tiles-on-home.png', 'stat-tiles-on-home-2.jpg'],
    source: 'my old app',
    added: 'x',
  });
  assert.match(saved.added, /^\d{4}-\d\d-\d\d$/);
  assert.deepEqual(fs.readFileSync(path.join(personal, 'avoid/stat-tiles-on-home.png')), PNG);
  const e = loadTaste(dir).entries[0];
  assert.deepEqual(e.images.map((i) => i.name), ['stat-tiles-on-home.png', 'stat-tiles-on-home-2.jpg']);

  // the brief an agent reads carries the words and the picture paths
  const brief = cli(['taste', '--root', dir]).out;
  assert.match(brief, /\[3\] `stat-tiles-on-home` Stat tiles on Home {2}\(ios\+android #layout #home\) {2}— you judge this one/);
  assert.ok(brief.includes(`image: ${path.join(personal, 'avoid/stat-tiles-on-home.png')}`));
  assert.match(cli(['taste', 'show', 'stat-tiles-on-home', '--root', dir]).out, /avoid \(blacklist\), weight 3, personal dictionary/);

  // a second entry sharing the first one's picture keeps it alive
  entry(personal, 'avoid', 'other', { title: 'Other', images: ['stat-tiles-on-home.png'] });
  assert.equal(cli(['taste', 'remove', 'stat-tiles-on-home', '--root', dir]).code, 0);
  assert.deepEqual(fs.readdirSync(path.join(personal, 'avoid')).sort(), ['other.json', 'stat-tiles-on-home.png']);
  assert.equal(cli(['taste', 'remove', 'other', '--root', dir]).code, 0);
  assert.deepEqual(fs.readdirSync(path.join(personal, 'avoid')), []);
  assert.equal(cli(['taste', 'remove', 'other', '--root', dir]).code, 1);
});

test('add validates before it writes', (t) => {
  const { dir, personal } = setup(t);
  const add = (...args) => cli(['taste', 'add', ...args, '--root', dir]);
  assert.match(add('No list').err, /--avoid \(your blacklist\) or --like/);
  assert.match(add('--avoid').err, /give the entry a title, e\.g\./);
  assert.match(add('--avoid', '--like', 'Both').err, /two different lists/);
  assert.match(add('--avoid', 'X y z', '--platform', 'watch').err, /unknown platform "watch"/);
  assert.match(add('--avoid', 'X y z', '--weight', '9').err, /"weight" must be 1–5 \(got 9\)\n$/);
  assert.match(add('--avoid', 'X y z', '--image', 'missing.png').err, /missing\.png: file not found/);
  assert.match(add('--avoid', 'X y z', '--image', 'package.json').err, /must be png, jpg, webp or gif/);
  assert.match(add('--avoid', 'X y z', '--detect', '{oops').err, /--detect is not valid JSON/);
  assert.match(add('--avoid', 'X y z', '--detect', '[{"type":"css","pattern":"("}]').err, /not a valid regular expression/);
  assert.match(add('--avoid', 'X y z', '--detect', '[{"type":"smell"}]').err, /unknown rule type "smell"/);
  assert.match(add('--like', 'X y z', '--detect', '[{"type":"emoji"}]').err, /only applies to avoid entries\n$/);
  assert.match(add('--avoid', 'X y z', '--id', 'Bad Id').err, /lower-case letters, digits and hyphens/);
  assert.ok(!fs.existsSync(personal), 'nothing was written');

  assert.equal(add('--like', 'Calm lists', '--note', 'Whitespace instead of lines.').code, 0);
  assert.match(add('--like', 'Calm lists').err, /already exists .* pass --force/);
  assert.match(add('--avoid', 'Calm lists').err, /already exists in the like list/);
  assert.equal(add('--like', 'Calm lists', '--note', 'Changed.', '--force').code, 0);
  assert.equal(readJsonFile(path.join(personal, 'like/calm-lists.json')).note, 'Changed.');

  // a title without Latin letters gets a numbered id; --id gives it a readable one
  assert.equal(entryId('ホームに数字のタイル'), '');
  assert.equal(entryId('  Purple → Pink gradients!  '), 'purple-pink-gradients');
  const ja = add('--avoid', 'ホームに数字のタイル', '--detect', '{"type":"class","name":"rd-card","min":7}');
  assert.equal(ja.code, 0, ja.err);
  assert.match(ja.out, /Added to the blacklist \(avoid\): `avoid-1` — ホームに数字のタイル/);
  assert.match(ja.out, /checked automatically \(7\+ \.rd-card on a screen\)/);
  assert.match(add('--avoid', '絵文字のアイコン').out, /`avoid-2`/);
  assert.match(add('--like', '余白で区切る').out, /`like-1`/);
  assert.match(add('--like', '色は 1 色だけ', '--id', 'one-accent').out, /`one-accent`/);
  write(dir, { '.rifina/taste/avoid/avoid-3.json': { title: 'Taken in the project dictionary' } });
  assert.match(add('--avoid', '宣伝文句').out, /`avoid-4`/, 'a numbered id never shadows an entry of the other dictionary');
});

test('edit changes an entry in place: words, weight, pictures, and the list it is on', (t) => {
  const { dir, personal } = setup(t);
  write(dir, { 'one.png': '', 'two.png': '' });
  fs.writeFileSync(path.join(dir, 'one.png'), PNG);
  fs.writeFileSync(path.join(dir, 'two.png'), PNG);
  const edit = (...args) => cli(['taste', 'edit', ...args, '--root', dir]);
  assert.equal(cli(['taste', 'add', '--avoid', 'Glass cards', '--image', 'one.png', '--detect', '{"type":"css","pattern":"backdrop-filter"}', '--root', dir]).code, 0);
  const file = path.join(personal, 'avoid/glass-cards.json');

  let res = edit('glass-cards', '--title', 'Frosted glass cards', '--note', 'Blurred translucent panels.', '--weight', '4', '--platform', 'web', '--tag', 'surface', '--image', 'two.png');
  assert.equal(res.code, 0, res.err);
  assert.match(res.out, /Updated `glass-cards` — Frosted glass cards\n.*\n {2}avoid \(blacklist\), weight 4 · platforms: web · tags: surface · 2 images/);
  let saved = readJsonFile(file);
  assert.deepEqual([saved.title, saved.note, saved.weight, saved.platforms, saved.tags, saved.images], ['Frosted glass cards', 'Blurred translucent panels.', 4, ['web'], ['surface'], ['glass-cards.png', 'glass-cards-2.png']]);
  assert.equal(saved.detect.length, 1, 'what was not mentioned stays');
  assert.match(saved.added, /^\d{4}-/);

  // an entry that only has a picture: the brief says so, and the note can be written later
  assert.equal(edit('glass-cards', '--note', '').code, 0);
  assert.match(cli(['taste', '--all', '--root', dir]).out, /\(no description yet: go by the picture, and offer the user to write one\)/);
  assert.equal(readJsonFile(file).note, undefined);

  // moving to the whitelist takes the pictures along and drops what only a blacklist entry has
  res = edit('glass-cards', '--like', '--remove-image', 'glass-cards.png');
  assert.equal(res.code, 0, res.err);
  assert.deepEqual(fs.readdirSync(path.join(personal, 'avoid')), []);
  assert.deepEqual(fs.readdirSync(path.join(personal, 'like')).sort(), ['glass-cards-2.png', 'glass-cards.json']);
  saved = readJsonFile(path.join(personal, 'like/glass-cards.json'));
  assert.deepEqual([saved.weight, saved.detect, saved.images], [undefined, undefined, ['glass-cards-2.png']]);
  // …and back: the next free picture name is used, never one that exists
  assert.equal(edit('glass-cards', '--avoid', '--image', 'one.png').code, 0);
  assert.deepEqual(readJsonFile(file).images, ['glass-cards-2.png', 'glass-cards.png']);
  assert.equal(readJsonFile(file).weight, 2);

  // nothing is written when the change is not valid
  const before = fs.readFileSync(file, 'utf8');
  assert.match(edit('glass-cards', '--weight', '9').err, /"weight" must be 1–5/);
  assert.match(edit('glass-cards', '--platform', 'watch').err, /unknown platform "watch"/);
  assert.match(edit('glass-cards', '--title', ' ').err, /needs a title/);
  assert.match(edit('glass-cards', '--image', 'missing.png').err, /file not found/);
  assert.match(edit('nope', '--note', 'x').err, /no entry "nope"/);
  assert.match(edit().err, /which entry\?/);
  assert.equal(fs.readFileSync(file, 'utf8'), before);

  // pictures that arrive as bytes are checked by what they are, not by their name
  assert.deepEqual([sniffImage(PNG), sniffImage(Buffer.from('GIF89a…')), sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), sniffImage(Buffer.from('RIFF0000WEBPVP8 ')), sniffImage(Buffer.from('<svg/>'))], ['.png', '.gif', '.jpg', '.webp', null]);
  assert.match(updateEntry(dir, 'glass-cards', { addImages: [{ name: 'evil.png', data: Buffer.from('<script>') }] }).error, /evil\.png: not a png, jpg, webp or gif picture/);
  assert.equal(updateEntry(dir, 'glass-cards', { addImages: [{ data: PNG }] }).entry.images.length, 3);
});

test('taste open runs the dictionary manager in the background; taste stop ends it', async (t) => {
  const home = personalHome(t);
  const personal = path.join(home, 'taste');
  const env = { RIFINA_HOME: home, RIFINA_TASTE_DIR: '' };
  t.after(() => cli(['taste', 'stop'], { env }));
  entry(personal, 'avoid', 'mine', { title: 'Mine' });

  const first = cli(['taste', 'open', '--no-browser', '--port', '0'], { env });
  assert.equal(first.code, 0, first.err);
  const url = /Taste dictionary opened: (http:\/\/127\.0\.0\.1:\d+\/)#\/taste/.exec(first.out)?.[1];
  assert.ok(url, first.out);
  assert.match(first.out, /Chrome extension: load .*extension as an unpacked extension/);
  const state = await (await fetch(`${url}api/state`)).json();
  assert.deepEqual([state.studio, state.hasInventory, state.designs.length, state.taste.entries.map((e) => [e.id, e.scope])], [true, false, 0, [['mine', 'personal']]]);
  assert.equal((await (await fetch(`${url}api/ping`)).json()).studio, true);

  assert.match(cli(['taste', 'open', '--no-browser'], { env }).out, /Taste dictionary already open/);
  assert.match(cli(['taste', 'stop'], { env }).out, /manager stopped/);
  await assert.rejects(fetch(`${url}api/ping`));
  assert.match(cli(['taste', 'stop'], { env }).out, /was not running/);
  // it keeps its runtime files to itself: no project directory, and nothing in the dictionary
  assert.deepEqual(fs.readdirSync(home).sort(), ['studio', 'taste']);
  assert.deepEqual(fs.readdirSync(path.join(personal)).sort(), ['avoid']);
});

test('personal and project dictionaries are read together; the project one wins', (t) => {
  const { dir, personal } = setup(t);
  entry(personal, 'avoid', 'shared', { title: 'Personal wording', weight: 1 });
  entry(personal, 'like', 'mine', { title: 'Only personal' });
  const project = path.join(dir, '.rifina/taste');
  entry(project, 'avoid', 'shared', { title: 'Project wording', weight: 4 });
  entry(project, 'avoid', 'local', { title: 'Only here' });

  let taste = loadTaste(dir);
  assert.deepEqual(taste.entries.map((e) => [e.id, e.scope, e.title]), [
    ['shared', 'project', 'Project wording'],
    ['local', 'project', 'Only here'],
    ['mine', 'personal', 'Only personal'],
  ]);
  assert.equal(taste.limit, 5);

  // the same id in both: remove has to be told which one
  assert.match(cli(['taste', 'remove', 'shared', '--root', dir]).err, /exists in both dictionaries/);
  assert.equal(cli(['taste', 'remove', 'shared', '--personal', '--root', dir]).code, 0);
  assert.ok(fs.existsSync(path.join(project, 'avoid/shared.json')));

  // limits: the project's setting beats the personal one
  write(personal, { 'taste.json': { limit: 8 } });
  assert.equal(loadTaste(dir).limit, 8);
  write(project, { 'taste.json': { limit: 3 } });
  assert.equal(loadTaste(dir).limit, 3);

  // a project can opt out of the personal dictionary altogether
  write(project, { 'taste.json': { limit: 3, personal: false } });
  taste = loadTaste(dir);
  assert.equal(taste.usesPersonal, false);
  assert.deepEqual(taste.entries.map((e) => e.id), ['shared', 'local']);
  assert.match(cli(['taste', 'path', '--root', dir]).out, /personal .*not used by this project/);

  // --project writes into the repository
  assert.equal(cli(['taste', 'add', '--like', 'Team rule', '--project', '--root', dir]).code, 0);
  assert.ok(fs.existsSync(path.join(project, 'like/team-rule.json')));
});

test('malformed dictionary files are reported and skipped, never fatal', (t) => {
  const { dir, personal } = setup(t);
  write(personal, {
    'taste.json': '{ "limit": 0 }',
    'avoid/broken.json': '{ "title": ',
    'avoid/untitled.json': {},
    'avoid/Bad Name.json': { title: 'x' },
    'avoid/twice.json': { title: 'In both' },
    'like/twice.json': { title: 'In both' },
    'avoid/odd.json': { title: 'Odd', platforms: ['ios', 'watch'], weight: 12, detect: [{ type: 'css' }, { type: 'emoji' }], images: ['nope.png', '../x.png'] },
  });
  const p = loadProject(dir);
  const messages = p.taste.problems.map((x) => x.message).join('\n');
  for (const want of [/"limit" must be a number between 1 and 100/, /not valid JSON/, /needs a "title"/, /entry file name "Bad Name\.json"/, /"twice" is in both avoid\/ and like\//, /unknown platform "watch"/, /"weight" must be 1–5/, /detect\[0\]: a "css" rule needs a "pattern"/, /image "nope\.png" was not found/, /image "\.\.\/x\.png" must be/]) {
    assert.match(messages, want);
  }
  assert.deepEqual(p.taste.entries.map((e) => e.id).sort(), ['odd', 'twice']);
  const odd = p.taste.entries.find((e) => e.id === 'odd');
  assert.deepEqual([odd.platforms, odd.weight, odd.detect.length, odd.images], [['ios'], 2, 1, []]);
  assert.equal(p.taste.limit, 5);
  // surfaced by check as warnings on the project, not as errors of a proposal
  const warned = p.diagnostics.filter((d) => d.code === 'W_TASTE_ENTRY');
  assert.equal(warned.length, p.taste.problems.length);
  assert.ok(warned.every((d) => d.level === 'warning' && d.scope === 'project' && d.file));
});

test('detect rules: gradients', (t) => {
  const { dir, personal } = setup(t);
  entry(personal, 'avoid', 'purple', { title: 'Purple gradient', detect: [{ type: 'gradient', hue: [235, 335] }] });
  entry(personal, 'avoid', 'any-gradient', { title: 'Any gradient', weight: 1, detect: [{ type: 'gradient' }] });
  const home = (inner) => write(dir, { '.rifina/proposals/a/screens/home.html': HOME(inner) });

  assert.deepEqual(matched(dir), [], 'kit classes alone never match, although the kit stylesheet uses gradients');

  home('<div style="background: linear-gradient(135deg, #6366f1 0%, #ec4899 100%)">Hi</div>');
  assert.deepEqual(matched(dir), ['purple', 'any-gradient']);
  const m = proposal(dir).taste.matches[0];
  assert.deepEqual([m.by, m.where[0].screen, m.where[0].line], ['detect', 'home', 1]);
  assert.match(m.where[0].detail, /^linear-gradient\(135deg, #6366f1/);

  home('<div style="background: linear-gradient(#3b82f6, #1d4ed8)">Blue is not purple</div>');
  assert.deepEqual(matched(dir), ['any-gradient']);
  home('<div style="background: linear-gradient(#ffffff, #f5f3ff 40%, #111111)">Near-white and near-black stops carry no hue</div>');
  assert.deepEqual(matched(dir), ['any-gradient']);

  home('<style>.hero { background: radial-gradient(circle at top, hsl(270 80% 60%), transparent) }</style><div class="hero">Hi</div>');
  assert.deepEqual(matched(dir), ['purple', 'any-gradient'], 'style blocks count, hsl() is understood');

  home('<svg viewBox="0 0 10 10"><defs><linearGradient id="g"><stop offset="0" stop-color="#8b5cf6"/><stop offset="1" style="stop-color: #ec4899"/></linearGradient></defs><rect fill="url(#g)" width="10" height="10"/></svg>');
  assert.deepEqual(matched(dir), ['purple', 'any-gradient'], 'a gradient drawn in inline SVG is a gradient');
  assert.match(proposal(dir).taste.matches[0].where[0].detail, /^linear-gradient\(#8b5cf6, #ec4899\)$/);

  // theme colors used through variables are resolved
  home('<div style="background: linear-gradient(var(--rd-accent), var(--rd-bg))">Hi</div>');
  assert.deepEqual(matched(dir), ['any-gradient']);
  editJson(path.join(dir, '.rifina/proposals/a/proposal.json'), (p) => (p.theme = { scheme: 'light', colors: { accent: '#7c3aed' } }));
  assert.deepEqual(matched(dir), ['purple', 'any-gradient']);

  // …and so is the proposal's own stylesheet
  home('');
  editJson(path.join(dir, '.rifina/proposals/a/proposal.json'), (p) => (p.theme = { scheme: 'light', css: 'theme.css' }));
  write(dir, { '.rifina/proposals/a/theme.css': '.rd-btn { background: linear-gradient(90deg, rebeccapurple, violet) }' });
  assert.deepEqual(matched(dir), ['purple', 'any-gradient']);
  assert.equal(proposal(dir).taste.matches[0].where[0].screen, null);
  assert.match(loadProject(dir).diagnostics[0].message, /"Purple gradient" \[2\] \(linear-gradient\(90deg, rebeccapurple, violet\)\)/);
});

test('detect rules: css, text, emoji, class and theme', (t) => {
  const { dir, personal } = setup(t);
  // the starter entries, as `taste init` would install them
  for (const id of ['gradient-text', 'emoji-icons', 'cards-everywhere', 'frosted-glass', 'neon-glow', 'blurred-blobs', 'default-indigo-accent']) {
    const { platforms, detect } = readJsonFile(path.join(ROOT, 'taste/starter', `${id}.json`));
    entry(personal, 'avoid', id, { title: id, platforms, detect });
  }
  entry(personal, 'avoid', 'hype', { title: 'Hype words', detect: [{ type: 'text', pattern: 'supercharge|seamless', in: ['headings', 'buttons'] }] });
  entry(personal, 'avoid', 'serif', { title: 'Serif', detect: [{ type: 'theme', key: 'font', equals: 'serif' }] });
  entry(personal, 'avoid', 'pill', { title: 'Very round', detect: [{ type: 'theme', key: 'radius', min: 24 }] });
  const home = (inner) => write(dir, { '.rifina/proposals/a/screens/home.html': HOME(inner) });
  const check = (inner, want, message) => {
    home(inner);
    assert.deepEqual(matched(dir).sort(), [...want].sort(), message ?? inner);
  };

  check('', []);
  check('<h2 style="background: linear-gradient(red, blue); -webkit-background-clip: text; color: transparent">Hi</h2>', ['gradient-text']);

  // emoji count only where they stand in for icons
  check('<h2>🚀 Get started</h2>', ['emoji-icons']);
  check('<button class="rd-btn is-secondary">Save ✨</button>', ['emoji-icons']);
  check('<header class="rd-nav"><span>Home 🏠</span></header>', ['emoji-icons']);
  check('<div class="rd-row"><b>Lunch with Ana 🍜</b></div><p>Great ★★★★ ✓ → ＋ © 1</p>', [], 'content emoji and plain symbols are fine');
  check('<h2>We ❤️ books</h2>', ['emoji-icons'], 'text-style pictographs count when shown as emoji');
  // tab labels live in proposal.json, not in a fragment
  home('');
  editJson(path.join(dir, '.rifina/proposals/a/proposal.json'), (p) => (p.navigation = { type: 'tabs', items: [{ screen: 'home', label: '🏠 Home', icon: 'home' }] }));
  assert.deepEqual(matched(dir), ['emoji-icons']);
  assert.deepEqual(proposal(dir).taste.matches[0].where, [{ screen: null, detail: '🏠 in the navigation label "🏠 Home"' }]);
  assert.match(loadProject(dir).diagnostics.find((d) => d.code === 'W_TASTE').message, /"emoji-icons" \[2\] \(🏠 in the navigation label "🏠 Home"\)/);
  editJson(path.join(dir, '.rifina/proposals/a/proposal.json'), (p) => (p.navigation = { type: 'none', items: [] }));

  const cards = (n) => Array.from({ length: n }, () => '<div class="rd-card">x</div>').join('');
  check(cards(6), []);
  check(cards(7), ['cards-everywhere']);
  check('<div class="rd-card"><div class="rd-stack"><div class="rd-card">nested</div></div></div>', ['cards-everywhere']);
  assert.match(proposal(dir).taste.matches[0].where.map((w) => w.detail).join(), /1 × \.rd-card inside \.rd-card/);

  // frosted glass is tagged for the web: it is not applied to this iOS project
  check('<div style="backdrop-filter: blur(20px)">x</div>', []);
  editJson(path.join(personal, 'avoid/frosted-glass.json'), (e) => (e.platforms = ['any']));
  check('<div style="-webkit-backdrop-filter: saturate(180%) blur(20px)">x</div>', ['frosted-glass'], 'and it does not trip the blurred-blobs rule');
  check('<div style="backdrop-filter: none">x</div>', []);
  check('<div style="box-shadow: 0 0 24px rgba(124,58,237,.5)">x</div>', ['neon-glow']);
  check('<div style="filter: drop-shadow(0 0 12px #f0f)">x</div>', ['neon-glow']);
  check('<div style="box-shadow: 0 4px 12px rgba(0,0,0,.1), 0 0 0 1px #ddd; text-shadow: 0 1px 0 #fff">x</div>', [], 'ordinary shadows and hairline rings are not glows');
  check('<div style="position:absolute; filter: blur(60px); background:#f0f">x</div>', ['blurred-blobs']);
  check('<div style="filter: blur(4px)">x</div>', []);

  check('<h2>Supercharge your reading</h2>', ['hype']);
  check('<p>Supercharge your reading</p>', [], 'only in headings and buttons');

  // theme rules
  const theme = (value) => editJson(path.join(dir, '.rifina/proposals/a/proposal.json'), (p) => (p.theme = { scheme: 'light', ...value }));
  home('');
  theme({ colors: { accent: '#6366f1' } });
  assert.deepEqual(matched(dir), ['default-indigo-accent']);
  assert.deepEqual(proposal(dir).taste.matches[0].where, [{ screen: null, detail: 'theme accent is #6366f1' }]);
  theme({ colors: { accent: '#b4532a' }, font: 'serif', radius: 28 });
  assert.deepEqual(matched(dir).sort(), ['pill', 'serif']);
  // an app whose own color is indigo is not following a default
  theme({ colors: { accent: '#6366f1' } });
  editJson(path.join(dir, '.rifina/inventory.json'), (inv) => (inv.app.theme = { scheme: 'light', colors: { accent: '#4f46e5' } }));
  assert.deepEqual(matched(dir), []);
});

test('platform tags decide which entries apply', (t) => {
  const { dir, personal } = setup(t);
  for (const p of ['any', 'ios', 'android', 'mobile', 'web', 'desktop', 'image']) entry(personal, 'avoid', `for-${p}`, { title: p, platforms: [p], detect: [{ type: 'class', name: 'rd-btn' }] });
  assert.deepEqual([...projectPlatforms(loadProject(dir))].sort(), ['any', 'ios', 'mobile']);
  assert.deepEqual(matched(dir).sort(), ['for-any', 'for-ios', 'for-mobile']);

  editJson(path.join(dir, '.rifina/inventory.json'), (inv) => Object.assign(inv.app, { platform: 'cross-platform', stack: 'flutter' }));
  assert.deepEqual(matched(dir).sort(), ['for-android', 'for-any', 'for-ios', 'for-mobile']);

  editJson(path.join(dir, '.rifina/inventory.json'), (inv) => Object.assign(inv.app, { platform: 'web', stack: 'next', device: 'web' }));
  assert.deepEqual(matched(dir).sort(), ['for-any', 'for-web']);

  // the brief follows the project unless asked otherwise; image entries are for generated images only
  const brief = cli(['taste', '--root', dir]).out;
  assert.match(brief, /# Taste dictionary — for Mini \(web\)/);
  assert.ok(brief.includes('`for-web`') && !brief.includes('`for-ios`') && !brief.includes('`for-image`'));
  assert.match(brief, /5 entries for other platforms are not shown/);
  const image = cli(['taste', '--platform', 'image', '--root', dir]).out;
  assert.ok(image.includes('`for-image`') && image.includes('`for-any`') && !image.includes('`for-web`'));
  assert.equal((cli(['taste', '--all', '--root', dir]).out.match(/^- \[/gm) ?? []).length, 7);
  assert.equal(JSON.parse(cli(['taste', 'list', '--json', '--root', dir]).out).entries.length, 7);
  assert.match(cli(['taste', 'list', '--root', dir]).out, /for-ios +ios {2}\(ios · automatic · no description · personal · not for this project\)/);
});

test('the score decides: below the limit a warning, at the limit the proposal is sent back', (t) => {
  const { dir, personal } = setup(t, { home: '<h2 style="background: linear-gradient(90deg, #7c3aed, #ec4899)">🚀 Welcome</h2>' });
  entry(personal, 'avoid', 'purple', { title: 'Purple gradient', weight: 3, detect: [{ type: 'gradient', hue: [235, 335] }] });

  let p = loadProject(dir);
  assert.deepEqual(codes(p), ['W_TASTE']);
  assert.deepEqual([p.proposals[0].taste.score, p.proposals[0].taste.limit], [3, 5]);
  assert.equal(computeStatus(p).phase, 'review');
  assert.match(cli(['check', '--root', dir]).out, /proposal a .* · blacklist 3\/5\n.*W_TASTE {2}resembles the user's blacklist — score 3 of 5: "Purple gradient" \[3\] \(home:1 linear-gradient/);

  entry(personal, 'avoid', 'emoji', { title: 'Emoji icons', weight: 2, detect: [{ type: 'emoji', in: ['headings'] }] });
  p = loadProject(dir);
  assert.deepEqual(codes(p), ['E_TASTE']);
  const err = p.diagnostics.find((d) => d.code === 'E_TASTE');
  assert.equal(err.level, 'error');
  assert.match(err.message, /score 5, limit 5: "Purple gradient" \[3\].*; "Emoji icons" \[2\] \(home:1 🚀 in "🚀 Welcome"\)/);
  assert.match(err.fix, /Do not edit the dictionary or flip a verdict/);
  const st = computeStatus(p);
  assert.equal(st.phase, 'proposals-fix');
  assert.match(st.next[0], /Rework proposal "a": it is too close to the user's blacklist/);
  const res = cli(['check', 'a', '--root', dir]);
  assert.equal(res.code, 1);
  assert.match(cli(['handoff', 'a', '--root', dir]).err, /has 1 error/, 'a proposal over the limit is not handed off');

  // the user can move the limit; a single weight-5 entry is enough on its own
  write(personal, { 'taste.json': { limit: 6 } });
  assert.deepEqual(codes(loadProject(dir)), ['W_TASTE']);
  editJson(path.join(personal, 'avoid/emoji.json'), (e) => (e.weight = 5));
  write(personal, { 'taste.json': { limit: 5 } });
  write(dir, { '.rifina/proposals/a/screens/home.html': HOME('<h2>🚀 Welcome</h2>') });
  assert.deepEqual(codes(loadProject(dir)), ['E_TASTE']);

  // reworking the screen is what clears it
  write(dir, { '.rifina/proposals/a/screens/home.html': HOME('<h2>Welcome</h2>') });
  p = loadProject(dir);
  assert.deepEqual(p.diagnostics, []);
  assert.equal(p.proposals[0].taste.score, 0);
});

test('entries without a detect rule wait for a verdict from the agent', (t) => {
  const { dir, personal } = setup(t);
  entry(personal, 'avoid', 'web-in-native', { title: 'A website squeezed into a phone', note: 'Hamburger menus, hero banners.', weight: 3, platforms: ['ios'] });
  entry(personal, 'avoid', 'stat-tiles', { title: 'Stat tiles', weight: 2 });
  entry(personal, 'avoid', 'cards', { title: 'Cards', weight: 2, detect: [{ type: 'class', name: 'rd-card', min: 3 }] });
  write(personal, { 'avoid/stat-tiles.png': '' });

  let p = loadProject(dir);
  assert.deepEqual(codes(p), ['E_TASTE_REVIEW']);
  assert.match(p.diagnostics[0].message, /2 blacklist entries have not been judged for this proposal: web-in-native, stat-tiles/);
  assert.match(computeStatus(p).next[0], /Review proposal "a" against the user's taste dictionary: `rifina taste review a`/);
  assert.ok(!fs.existsSync(path.join(dir, '.rifina/proposals/a/taste-review.json')), 'loading never writes');

  const review = cli(['taste', 'review', 'a', '--root', dir]);
  assert.equal(review.code, 0, review.err);
  assert.match(review.out, /## Checked automatically \(1\)\n\n- \[2\] `cards` Cards — no match/);
  assert.match(review.out, /## For you to judge \(2\)/);
  assert.match(review.out, /- \[3\] `web-in-native` A website squeezed into a phone — not judged yet\n {4}Hamburger menus, hero banners\./);
  assert.ok(review.out.includes(`image: ${path.join(personal, 'avoid/stat-tiles.png')}`));
  assert.match(review.out, /`rifina shot a`/);
  const file = path.join(dir, '.rifina/proposals/a/taste-review.json');
  const rev = readJsonFile(file);
  assert.deepEqual(rev.verdicts, { 'web-in-native': { match: null, why: '' }, 'stat-tiles': { match: null, why: '' } });
  assert.deepEqual(rev.screens, Object.fromEntries(proposal(dir).screens.map((s) => [s.id, s.rev])));
  assert.deepEqual(codes(loadProject(dir)), ['E_TASTE_REVIEW'], 'empty slots are still open');

  // a verdict needs both an answer and a reason
  verdicts(dir, { 'web-in-native': { match: false, why: '' }, 'stat-tiles': { match: false, why: 'The list comes first; there are no number tiles.' } });
  assert.match(loadProject(dir).diagnostics[0].message, /1 blacklist entry has not been judged for this proposal: web-in-native/);
  verdicts(dir, { 'web-in-native': { match: false, why: 'A plain list and a sheet; nothing borrowed from the web.' } });
  p = loadProject(dir);
  assert.deepEqual(p.diagnostics, []);
  assert.deepEqual([p.proposals[0].taste.score, p.proposals[0].taste.pending, p.proposals[0].taste.needsReview], [0, [], true]);

  // a "yes" counts with its weight and its reason
  verdicts(dir, { 'stat-tiles': { match: true, why: 'Home opens with three number tiles.', screens: ['home', 'nowhere'] } });
  p = loadProject(dir);
  assert.deepEqual(codes(p), ['W_TASTE']);
  assert.match(p.diagnostics[0].message, /score 2 of 5: "Stat tiles" \[2\] \(home: Home opens with three number tiles\.\)/);
  assert.deepEqual(p.proposals[0].taste.matches, [{ id: 'stat-tiles', title: 'Stat tiles', weight: 2, by: 'review', where: [], screens: ['home'], why: 'Home opens with three number tiles.' }]);
  verdicts(dir, { 'web-in-native': { match: true, why: 'There is a hero banner on Home.', screens: ['home'] } });
  assert.deepEqual(codes(loadProject(dir)), ['E_TASTE']);

  // running the review again keeps what was decided
  const again = cli(['taste', 'review', 'a', '--root', dir]).out;
  assert.match(again, /`web-in-native` .* — you said: MATCH — There is a hero banner on Home\./);
  assert.equal(readJsonFile(file).verdicts['stat-tiles'].why, 'Home opens with three number tiles.');
});

test('a verdict cannot overrule the automatic check, but it can add to it', (t) => {
  const { dir, personal } = setup(t, { home: '<div class="rd-card">1</div><div class="rd-card">2</div><div class="rd-card">3</div>' });
  entry(personal, 'avoid', 'cards', { title: 'Cards', weight: 2, detect: [{ type: 'class', name: 'rd-card', min: 3 }] });
  entry(personal, 'avoid', 'glow', { title: 'Glow', weight: 2, detect: [{ type: 'css', pattern: 'box-shadow' }] });
  write(dir, { '.rifina/proposals/a/taste-review.json': { verdicts: { cards: { match: false, why: 'They are fine.' }, glow: { match: true, why: 'The button is drawn as a glowing image.', screens: ['add'] } } } });
  const taste = proposal(dir).taste;
  assert.deepEqual(taste.matches.map((m) => [m.id, m.by]), [['cards', 'detect'], ['glow', 'review']]);
  assert.equal(taste.score, 4);
  assert.equal(taste.needsReview, false);
  assert.deepEqual(taste.stale, [], 'no hand-judged entries, so nothing can go stale');

  // with nothing to judge and no file, review writes nothing
  fs.rmSync(path.join(dir, '.rifina/proposals/a/taste-review.json'));
  assert.match(cli(['taste', 'review', 'a', '--root', dir]).out, /Nothing to judge by hand/);
  assert.ok(!fs.existsSync(path.join(dir, '.rifina/proposals/a/taste-review.json')));
});

test('changing a screen after the review makes the review stale', (t) => {
  const { dir, personal } = setup(t);
  entry(personal, 'avoid', 'stat-tiles', { title: 'Stat tiles' });
  cli(['taste', 'review', 'a', '--root', dir]);
  verdicts(dir, { 'stat-tiles': { match: false, why: 'No tiles.' } });
  assert.deepEqual(loadProject(dir).diagnostics, []);

  write(dir, { '.rifina/proposals/a/screens/home.html': HOME('<div class="rd-grid"><div class="rd-card">12</div><div class="rd-card">9</div></div>') });
  let p = loadProject(dir);
  assert.deepEqual(codes(p), ['W_TASTE_STALE']);
  assert.match(p.diagnostics[0].message, /screens changed since the taste review: home$/);
  assert.equal(computeStatus(p).phase, 'review', 'a stale review warns, it does not block');

  const out = cli(['taste', 'review', 'a', '--root', dir]).out;
  assert.match(out, /Changed since the last review: home — look at this screen again\./);
  assert.match(out, /`stat-tiles` Stat tiles — you said: no match/);
  assert.deepEqual(loadProject(dir).diagnostics, []);

  // a theme change touches every screen
  editJson(path.join(dir, '.rifina/proposals/a/proposal.json'), (x) => (x.theme = { scheme: 'dark' }));
  p = loadProject(dir);
  assert.match(p.diagnostics.find((d) => d.code === 'W_TASTE_STALE').message, /: home, add$/);

  // a review file that is not JSON is a warning, and the entries count as unjudged
  write(dir, { '.rifina/proposals/a/taste-review.json': '{ nope' });
  assert.deepEqual(codes(loadProject(dir)).sort(), ['E_TASTE_REVIEW', 'W_TASTE_REVIEW']);
});

test('liked looks: listed in the brief and linked from proposals with inspiredBy', (t) => {
  const { dir, personal } = setup(t);
  entry(personal, 'like', 'calm-lists', { title: 'Calm lists', note: 'Whitespace instead of lines.', source: 'my notes app' });
  let p = loadProject(dir);
  assert.equal(p.taste.active, true);
  assert.deepEqual(p.diagnostics, [], 'liked looks alone never block anything');
  assert.deepEqual(p.proposals[0].taste.inspiredBy, []);
  assert.equal(p.proposals[0].taste.considered, 0);
  assert.ok(!cli(['check', '--root', dir]).out.includes('blacklist'), 'no score is shown when there is no blacklist to score against');

  const brief = cli(['taste', '--root', dir]).out;
  assert.match(brief, /0 to avoid, 1 they like/);
  assert.match(brief, /Never copy a specific app's screens, name, logo or artwork/);
  assert.match(brief, /- `calm-lists` Calm lists {2}\(any\)\n {4}Whitespace instead of lines\.\n {4}source: my notes app/);

  editJson(path.join(dir, '.rifina/proposals/a/proposal.json'), (x) => (x.inspiredBy = ['calm-lists', 'no-such']));
  p = loadProject(dir);
  assert.deepEqual(p.proposals[0].taste.inspiredBy, [{ id: 'calm-lists', title: 'Calm lists' }]);
  assert.deepEqual(codes(p), ['W_REF']);
  assert.match(p.diagnostics[0].message, /"inspiredBy" names "no-such"/);
});

test('status, guides and the viewer state all know about the dictionary', (t) => {
  const { dir, personal } = setup(t, { home: '<h2>🚀 Welcome</h2>' });
  entry(personal, 'avoid', 'emoji', { title: 'Emoji icons', weight: 2, detect: [{ type: 'emoji', in: ['headings'] }], images: ['emoji.png'] });
  entry(personal, 'like', 'calm', { title: 'Calm', platforms: ['web'] });
  fs.writeFileSync(path.join(personal, 'avoid/emoji.png'), PNG);

  assert.match(cli(['status', '--root', dir]).out, /taste {6}1 to avoid · 1 liked · a proposal scoring 5\+ against the blacklist is reworked/);
  assert.match(cli(['guide', 'proposal', '--root', dir]).out, /- Taste dictionary: 1 looks to avoid, 0 liked\. Read it with `rifina taste` before designing/);
  const guide = cli(['guide', 'taste', '--root', dir]).out;
  assert.match(guide, /## Review every proposal against the blacklist/);
  assert.match(guide, /- Proposal a: score 2\/5\./);
  assert.match(guide, /- This project is ios \+ mobile/);

  // a new proposal is still to be written: status says to read the dictionary first
  editJson(path.join(dir, '.rifina/inventory.json'), (inv) => (inv.brief.proposalCount = 2));
  assert.match(cli(['status', '--root', dir]).out, /The user keeps a taste dictionary\. Read it with `rifina taste` before you design\./);

  const state = buildState(loadProject(dir));
  assert.deepEqual(state.taste.entries.map((e) => [e.id, e.list, e.auto, e.applies, e.images]), [
    ['emoji', 'avoid', true, true, [{ name: 'emoji.png', url: '/taste/personal/avoid/emoji.png' }]],
    ['calm', 'like', false, false, []],
  ]);
  assert.ok(!JSON.stringify(state.taste).includes(personal), 'no absolute paths in the viewer state');
  const [current, a] = state.designs;
  assert.equal(current.taste, null, 'the current app is not scored');
  assert.deepEqual([a.taste.score, a.taste.limit, a.taste.matches[0].id], [2, 5, 'emoji']);

  // the version changes with the dictionary, so an open viewer reloads
  const before = loadProject(dir).version;
  editJson(path.join(personal, 'avoid/emoji.json'), (e) => (e.weight = 4));
  assert.notEqual(loadProject(dir).version, before);
});

test('taste: usage errors', (t) => {
  const { dir } = setup(t);
  assert.match(cli(['taste', 'frobnicate', '--root', dir]).err + cli(['taste', 'frobnicate', '--root', dir]).out, /unknown subcommand "frobnicate"/);
  assert.match(cli(['taste', 'show', '--root', dir]).err, /which entry\?/);
  assert.match(cli(['taste', 'show', 'nope', '--root', dir]).err, /no entry "nope"/);
  assert.match(cli(['taste', 'review', '--root', dir]).err, /which proposal\? e\.g\. `rifina taste review a`/);
  assert.match(cli(['taste', 'review', 'zz', '--root', dir]).err, /no proposal "zz" \(found: a\)/);
  assert.match(cli(['taste', 'review', 'a', '--root', dir]).out, /There is no taste dictionary/);
  assert.match(cli(['taste', '--platform', 'watch', '--root', dir]).err, /unknown platform "watch"/);
  assert.match(cli(['taste', 'add', '--avoid', 'x y z', '--project', '--personal', '--root', dir]).err, /two different dictionaries/);
  // a home directory that cannot be written to gives advice, not a stack trace
  if (process.getuid?.() !== 0) {
    const locked = path.join(tmp(t), 'locked');
    fs.mkdirSync(locked, { mode: 0o555 });
    const res = cli(['taste', 'add', '--avoid', 'x y z', '--root', dir], { env: { RIFINA_TASTE_DIR: path.join(locked, 'taste') } });
    assert.equal(res.code, 1);
    assert.match(res.err, /could not write the dictionary .* add --project to keep it in this repository/);
  }
  // the same commands through the function the MCP server uses
  assert.equal(cmdTaste(dir, 'add', { list: 'like', title: 'Via MCP', platforms: ['web'], scope: 'project' }).code, 0);
  assert.deepEqual(loadTaste(dir).entries.map((e) => [e.id, e.scope, e.platforms]), [['via-mcp', 'project', ['web']]]);
});

test('the bundled example carries a dictionary of its own and honest reviews', (t) => {
  const dir = copyExample(t);
  const p = loadProject(dir);
  assert.equal(p.taste.usesPersonal, false, 'the demo looks the same on every machine');
  assert.deepEqual(p.taste.problems, []);
  assert.deepEqual(p.taste.entries.map((e) => `${e.list}/${e.id}`), ['avoid/home-stat-tiles', 'avoid/purple-gradient', 'avoid/web-in-native', 'avoid/cards-everywhere', 'avoid/emoji-icons', 'like/one-accent', 'like/one-thing-first']);
  assert.ok(p.taste.entries.every((e) => e.scope === 'project'));
  assert.deepEqual(p.proposals.map((d) => [d.id, d.taste.score, d.taste.pending.length, d.taste.stale.length, d.taste.inspiredBy.map((x) => x.id)]), [
    ['a', 0, 0, 0, []],
    ['b', 3, 0, 0, ['one-thing-first']],
    ['c', 0, 0, 0, ['one-thing-first', 'one-accent']],
  ]);
  const hit = p.proposals[1].taste.matches[0];
  assert.deepEqual([hit.id, hit.by, hit.screens], ['home-stat-tiles', 'review', ['home']]);
  // every hand-judged entry has a verdict with a reason, for every proposal
  for (const id of ['a', 'b', 'c']) {
    const review = readJsonFile(path.join(dir, `.rifina/proposals/${id}/taste-review.json`));
    assert.deepEqual(Object.keys(review.verdicts).sort(), ['home-stat-tiles', 'web-in-native']);
    for (const v of Object.values(review.verdicts)) assert.ok(typeof v.match === 'boolean' && v.why.length > 10);
  }
  // the screenshot in the dictionary is shared by three entries and exists
  const shots = p.taste.entries.flatMap((e) => e.images.map((i) => i.file));
  assert.equal(shots.length, 3);
  assert.equal(new Set(shots).size, 1);
  assert.ok(fs.statSync(shots[0]).size > 1000);
});

test('shot: finds a browser, and fails with a useful message when it cannot', async (t) => {
  const { dir } = setup(t);
  const fake = path.join(tmp(t), 'chromium');
  fs.writeFileSync(fake, '#!/bin/sh\nexit 0\n', { mode: 0o755 });

  assert.deepEqual(findBrowser({ env: { RIFINA_BROWSER: fake }, platform: 'linux' }), { path: fake });
  assert.match(findBrowser({ env: { RIFINA_BROWSER: '/no/such/browser' }, platform: 'linux' }).error, /RIFINA_BROWSER points to \/no\/such\/browser, which is not a file/);
  assert.deepEqual(findBrowser({ env: { PATH: `/nonexistent${path.delimiter}${path.dirname(fake)}` }, platform: 'linux' }), { path: fake });
  assert.match(findBrowser({ env: { PATH: '/nonexistent' }, platform: 'linux', home: '/nonexistent' }).error, /no Chrome, Edge, Brave or Chromium was found/);
  const mac = tmp(t);
  const app = path.join(mac, 'Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge');
  write(mac, { 'Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge': '' });
  // a browser in /Applications comes first, so on a machine that has one (GitHub's macOS runners do) that one is expected
  const systemWide = findBrowser({ env: {}, platform: 'darwin', home: '/nonexistent' }).path;
  assert.equal(findBrowser({ env: {}, platform: 'darwin', home: mac }).path, systemWide ?? app, 'a browser in ~/Applications is found (unless one is installed system-wide)');

  assert.match((await cmdShot(tmp(t), 'a')).text, /nothing to picture yet/);
  assert.match((await cmdShot(dir)).text, /which design\? e\.g\. `rifina shot a` \(designs: current, a\)/);
  assert.match((await cmdShot(dir, 'zz')).text, /no design "zz"/);
  assert.match((await cmdShot(dir, 'a', { screens: ['home,nope'] })).text, /a has no screen "nope" \(screens: home, add\)/);
  assert.match((await cmdShot(dir, 'a', { scale: 9 })).text, /--scale must be 1, 2 or 3/);

  // a browser that produces nothing is reported per screen, and the command fails
  const before = process.env.RIFINA_BROWSER;
  process.env.RIFINA_BROWSER = fake;
  t.after(() => (before === undefined ? delete process.env.RIFINA_BROWSER : (process.env.RIFINA_BROWSER = before)));
  const res = await cmdShot(dir, 'a');
  assert.equal(res.code, 1);
  assert.match(res.text, /2 screens could not be pictured[\s\S]*home: the browser wrote no picture/);
  assert.equal(fs.readFileSync(path.join(dir, '.rifina/.shots/.gitignore'), 'utf8'), '*\n');
  process.env.RIFINA_BROWSER = '/no/such/browser';
  assert.match((await cmdShot(dir, 'a')).text, /Without pictures, review the design by reading its fragments in \.rifina\/proposals\/a\/screens\//);
});

test('shot: writes one PNG per screen with a real browser', { skip: !process.env.RIFINA_TEST_SHOT && 'set RIFINA_TEST_SHOT=1 to run (needs a Chromium-family browser)' }, async (t) => {
  const { dir } = setup(t);
  const res = await cmdShot(dir, 'a');
  assert.equal(res.code, 0, res.text);
  assert.match(res.text, /2 pictures of proposal a \(390×844 px\), one per screen:/);
  for (const id of ['home', 'add']) {
    const png = fs.readFileSync(path.join(dir, `.rifina/.shots/a/${id}.png`));
    assert.equal(png.subarray(1, 4).toString(), 'PNG');
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [390, 844]);
  }
  const one = await cmdShot(dir, 'current', { screens: ['list'], scale: 2 });
  assert.match(one.text, /1 picture of the current app \(780×1688 px\)/);
  assert.equal(fs.readFileSync(path.join(dir, '.rifina/.shots/current/list.png')).readUInt32BE(16), 780);
});
