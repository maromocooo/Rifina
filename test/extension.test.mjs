import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, readJsonFile, viewerLocales } from './helpers.mjs';
import { STUDIO_PORT } from '../src/server/server.mjs';

const EXT = path.join(ROOT, 'extension');
const read = (rel) => fs.readFileSync(path.join(EXT, rel), 'utf8');
const manifest = readJsonFile(path.join(EXT, 'manifest.json'));
const SCRIPTS = ['shared.js', 'background.js', 'popup.js', 'options.js', 'region.js'];

test('the extension manifest asks for no more than it needs', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.version, readJsonFile(path.join(ROOT, 'package.json')).version, 'bump it with the package');
  // it sees a page only when its button is pressed, and talks only to this computer
  assert.deepEqual([...manifest.permissions].sort(), ['activeTab', 'alarms', 'scripting', 'storage', 'unlimitedStorage']);
  assert.deepEqual(manifest.host_permissions, ['http://127.0.0.1/*', 'http://localhost/*']);
  assert.equal(manifest.content_scripts, undefined, 'nothing runs in pages until asked');
  assert.equal(manifest.content_security_policy, undefined, 'the default policy (own scripts only) stands');
  for (const file of [manifest.action.default_popup, manifest.background.service_worker, manifest.options_ui.page, ...Object.values(manifest.icons)]) {
    assert.ok(fs.existsSync(path.join(EXT, file)), `${file} exists`);
  }
  assert.equal(manifest.background.type, 'module');
});

test('extension scripts parse, load nothing remote and never build markup from strings', () => {
  for (const file of SCRIPTS) {
    const source = read(file);
    const module = file !== 'region.js';
    const res = spawnSync(process.execPath, module ? ['--input-type=module', '--check'] : ['--check', path.join(EXT, file)], { input: module ? source : undefined, encoding: 'utf8' });
    assert.equal(res.status, 0, `${file}: ${res.stderr}`);
    assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/.test(source), `${file} builds no markup or code from strings`);
    for (const url of source.match(/https?:\/\/[^\s'"`)]+/g) ?? []) assert.match(url, /^http:\/\/(127\.0\.0\.1|localhost)\b/, `${file}: ${url}`);
  }
  for (const page of ['popup.html', 'options.html']) {
    const html = read(page);
    assert.ok(!/<script(?![^>]*\bsrc=)/.test(html), `${page} has no inline script`);
    assert.ok(!/\son[a-z]+=/.test(html), `${page} has no inline handlers`);
    for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) assert.ok(fs.existsSync(path.join(EXT, m[1])), `${page}: ${m[1]} exists`);
  }
  assert.match(read('shared.js'), new RegExp(`DEFAULT_PORT = ${STUDIO_PORT}\\b`), 'the extension looks where `redesign taste open` listens');
  assert.match(read('shared.js'), /'X-Redesign-Token': code/);
});

/** Chrome's folder for a language of the viewer: it names Chinese by region and writes `_` for `-`. */
const chromeLocale = (code) => ({ 'zh-Hans': 'zh_CN', 'zh-Hant': 'zh_TW' })[code] ?? code.replace('-', '_');

test('extension messages: one catalog for every language of the viewer, and every key used exists', async (t) => {
  const viewer = await viewerLocales(t);
  const folders = fs.readdirSync(path.join(EXT, '_locales')).sort();
  assert.deepEqual(folders, [...viewer.keys()].map(chromeLocale).sort(), 'the extension speaks the languages the viewer does');
  assert.equal(manifest.default_locale, 'en');
  const en = readJsonFile(path.join(EXT, '_locales/en/messages.json'));
  const names = (message) => message.match(/\$[A-Z]+\$/g) ?? [];
  for (const [code, words] of viewer) {
    const folder = chromeLocale(code);
    const catalog = readJsonFile(path.join(EXT, '_locales', folder, 'messages.json'));
    assert.deepEqual(Object.keys(catalog), Object.keys(en), `${folder}: the keys of the English catalog, in its order`);
    for (const [key, value] of Object.entries(catalog)) {
      assert.ok(typeof value.message === 'string' && value.message.trim().length > 0, `${folder}: ${key}`);
      assert.equal(names(value.message).length > 0, Boolean(value.placeholders), `${folder}: ${key}: placeholders are declared`);
      assert.deepEqual(value.placeholders, en[key].placeholders, `${folder}: ${key}: the placeholders of the English message`);
      assert.deepEqual(names(value.message), names(en[key].message), `${folder}: ${key}: every placeholder is used`);
      // what people type stays as it is typed
      for (const command of en[key].message.match(/`[^`]+`/g) ?? []) assert.ok(value.message.includes(command), `${folder}: ${key} keeps ${command}`);
    }
    assert.ok(catalog.extName.message.length <= 45 && catalog.extDescription.message.length <= 132, `${folder}: store limits for name and description`);
    // the extension sends people to a button of the dictionary manager, under the name it has there
    for (const key of ['optionsIntro', 'helpUnpaired']) assert.ok(catalog[key].message.includes(words.tasteConnect), `${folder}: ${key} names "${words.tasteConnect}"`);
  }
  const used = new Set();
  for (const file of [...SCRIPTS, 'popup.html', 'options.html', 'manifest.json']) {
    const source = read(file);
    for (const m of source.matchAll(/(?:msg|getMessage)\('([A-Za-z_]+)'/g)) used.add(m[1]);
    for (const m of source.matchAll(/data-i18n(?:-placeholder)?="([A-Za-z_]+)"/g)) used.add(m[1]);
    for (const m of source.matchAll(/__MSG_([A-Za-z_]+)__/g)) used.add(m[1]);
  }
  for (const p of ['any', 'ios', 'android', 'mobile', 'web', 'desktop', 'image']) used.add(`platform_${p}`);
  for (const key of used) assert.ok(en[key], `message "${key}" exists`);
  // nothing left over: every message is named somewhere (some only inside a condition)
  const all = [...SCRIPTS, 'popup.html', 'options.html', 'manifest.json'].map(read).join('\n');
  for (const key of Object.keys(en)) assert.ok(used.has(key) || all.includes(`'${key}'`), `message "${key}" is used`);
});
