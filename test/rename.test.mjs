// Until 0.5.0 the tool was called redesign. What it left behind under that name keeps working.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { cli, copyExample, tmp, ROOT } from './helpers.mjs';
import { adoptLegacyDir } from '../src/util.mjs';

test('a project\'s .redesign/ becomes .rifina/ on the first command, once', (t) => {
  const root = copyExample(t);
  fs.renameSync(path.join(root, '.rifina'), path.join(root, '.redesign'));

  const first = cli(['check'], { cwd: root });
  assert.equal(first.code, 0, first.err + first.out);
  assert.match(first.err, /moved .*\.redesign to .*\.rifina \(redesign is now called rifina\)/);
  assert.ok(fs.existsSync(path.join(root, '.rifina', 'inventory.json')));
  assert.ok(!fs.existsSync(path.join(root, '.redesign')));

  const second = cli(['check'], { cwd: root });
  assert.equal(second.code, 0);
  assert.doesNotMatch(second.err, /moved/);
});

test('nothing moves when both folders exist or the old one is a file', (t) => {
  const both = tmp(t);
  fs.mkdirSync(path.join(both, '.redesign'));
  fs.mkdirSync(path.join(both, '.rifina'));
  assert.equal(adoptLegacyDir(both), null);
  assert.ok(fs.existsSync(path.join(both, '.redesign')), 'the old folder is left for the user to look at');

  const file = tmp(t);
  fs.writeFileSync(path.join(file, '.redesign'), 'not ours');
  assert.equal(adoptLegacyDir(file), null);
  assert.ok(!fs.existsSync(path.join(file, '.rifina')));

  assert.equal(adoptLegacyDir(tmp(t)), null, 'a fresh directory is left alone');
});

test('the personal dictionary in ~/.redesign/ moves to ~/.rifina/', (t) => {
  const home = tmp(t);
  const old = path.join(home, '.redesign', 'taste');
  fs.mkdirSync(path.join(old, 'avoid'), { recursive: true });
  fs.writeFileSync(path.join(old, 'taste.json'), JSON.stringify({ schema: 'redesign/taste@1', limit: 12 }));
  fs.writeFileSync(path.join(old, 'avoid', 'mine.json'), JSON.stringify({ schema: 'redesign/taste-entry@1', title: 'Mine', note: 'An entry saved before the rename.' }));
  const env = { HOME: home, USERPROFILE: home, RIFINA_HOME: '', RIFINA_TASTE_DIR: '' };

  const res = cli(['taste', 'list'], { cwd: tmp(t), env });
  assert.equal(res.code, 0, res.err + res.out);
  assert.match(res.out, /Mine/, 'entries written under the old name and old schema still load');
  assert.match(res.err, /moved .*\.redesign to .*\.rifina/);
  assert.ok(fs.existsSync(path.join(home, '.rifina', 'taste', 'avoid', 'mine.json')));
  assert.ok(!fs.existsSync(path.join(home, '.redesign')));
});

test('install removes the skill of the old name, and only if it is ours', (t) => {
  const home = tmp(t);
  const env = { HOME: home, USERPROFILE: home };
  const old = path.join(home, '.claude', 'skills', 'redesign');
  fs.mkdirSync(old, { recursive: true });
  fs.writeFileSync(path.join(old, 'SKILL.md'), '---\nname: redesign\ndescription: Redesign the app.\n---\n\nRun `redesign status` and follow it.\n');

  const res = cli(['install', 'claude'], { env });
  assert.equal(res.code, 0, res.err);
  assert.match(res.out, /Removed the skill of the earlier name: ~\/\.claude\/skills\/redesign/);
  assert.match(res.out, /Installed the rifina skill/);
  assert.ok(!fs.existsSync(old));
  assert.ok(fs.existsSync(path.join(home, '.claude', 'skills', 'rifina', 'SKILL.md')));

  // someone's own skill that happens to be called redesign is not touched
  const codexOld = path.join(home, '.agents', 'skills', 'redesign');
  fs.mkdirSync(codexOld, { recursive: true });
  fs.writeFileSync(path.join(codexOld, 'SKILL.md'), '---\nname: redesign\ndescription: My own notes on redesigning things.\n---\n');
  assert.equal(cli(['install', 'codex'], { env }).code, 0);
  assert.ok(fs.existsSync(codexOld));
  assert.equal(cli(['uninstall', 'codex'], { env }).code, 0);
  assert.ok(fs.existsSync(codexOld));
});

test('the viewer still reads a setting saved under the old name', async (t) => {
  const file = path.join(tmp(t), 'dom.mjs');
  fs.copyFileSync(path.join(ROOT, 'viewer/js/dom.js'), file);
  const saved = new Map([['redesign:lang', '"ja"']]);
  globalThis.localStorage = /** @type {any} */ ({ getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v) });
  t.after(() => delete globalThis.localStorage);
  const { store } = await import(file);
  assert.equal(store.get('lang'), 'ja');
  store.set('lang', 'en');
  assert.equal(saved.get('rifina:lang'), '"en"');
  assert.equal(store.get('lang'), 'en', 'the new name wins once it is written');
});
