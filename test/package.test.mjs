import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { GUIDE_TOPICS, renderSkill } from '../src/commands.mjs';
import { ROOT, readJsonFile } from './helpers.mjs';

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const pkg = readJsonFile(path.join(ROOT, 'package.json'));

/** Split a SKILL.md into its frontmatter fields and body. */
function skill(rel) {
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(read(rel));
  assert.ok(m, `${rel} has frontmatter`);
  const fields = {};
  for (const line of m[1].split('\n')) {
    const kv = /^([a-z-]+): (.*)$/.exec(line);
    assert.ok(kv, `${rel}: frontmatter line "${line}" is a simple "key: value" pair`);
    fields[kv[1]] = kv[2];
  }
  return { fields, body: m[2] };
}

const SKILLS = ['agent/skill/SKILL.md', 'skills/start/SKILL.md', 'skills/iterate/SKILL.md', 'skills/apply/SKILL.md', 'skills/taste/SKILL.md', 'skills/translate/SKILL.md'];
const DOCS = [...SKILLS, ...Object.keys(GUIDE_TOPICS).map((t) => `playbook/${t}.md`), 'playbook/kit.md', 'README.md', 'README.ja.md', 'extension/README.md'];
const COMMANDS = ['status', 'scan', 'guide', 'kit', 'scaffold', 'check', 'validate', 'open', 'stop', 'feedback', 'handoff', 'translate', 'taste', 'shot', 'install', 'uninstall', 'mcp', 'demo', 'serve'];

test('package metadata is consistent', () => {
  assert.equal(pkg.name, '@maromocooo/redesign');
  assert.equal(pkg.license, 'Apache-2.0');
  assert.deepEqual(pkg.bin, { redesign: 'bin/redesign' });
  assert.equal(pkg.dependencies, undefined, 'no runtime dependencies');
  assert.ok(fs.statSync(path.join(ROOT, 'bin/redesign')).mode & 0o111, 'the bin is executable');
  for (const entry of pkg.files) assert.ok(fs.existsSync(path.join(ROOT, entry)), `files: ${entry} exists`);
  assert.match(read('LICENSE'), /Apache License\s+Version 2\.0/);
  assert.match(read('THIRD_PARTY_NOTICES.md'), /Lucide/);
  assert.match(read('THIRD_PARTY_NOTICES.md'), /Barlow/);
});

test('plugin and marketplace manifests match the package', () => {
  const plugin = readJsonFile(path.join(ROOT, '.claude-plugin/plugin.json'));
  assert.equal(plugin.name, 'redesign');
  assert.equal(plugin.version, pkg.version, 'bump both together');
  assert.equal(plugin.license, pkg.license);
  assert.ok(!/claude|anthropic/i.test(plugin.name));
  const market = readJsonFile(path.join(ROOT, '.claude-plugin/marketplace.json'));
  assert.deepEqual(market.plugins.map((p) => [p.name, p.source]), [['redesign', './']]);
  assert.ok(market.owner.name && market.description);
  assert.ok(fs.existsSync(path.join(ROOT, '.claude-plugin/icon.png')));
});

test('skills have valid frontmatter and stay in sync', () => {
  for (const rel of SKILLS) {
    const { fields, body } = skill(rel);
    assert.match(fields.name, /^[a-z0-9-]{1,64}$/, rel);
    assert.ok(fields.description.length >= 80 && fields.description.length <= 1024, `${rel}: description length ${fields.description.length}`);
    assert.ok(!/: |^["'[{>|*&!%@`]/.test(fields.description), `${rel}: the description is a plain YAML scalar`);
    assert.ok(!/[<>]/.test(fields.description), `${rel}: no angle brackets in the description`);
    assert.ok(body.split('\n').length < 200, `${rel} is short`);
    assert.match(body, /`redesign (status|feedback|check) ?/);
  }
  const standalone = skill('agent/skill/SKILL.md');
  assert.deepEqual(Object.keys(standalone.fields), ['name', 'description'], 'the portable skill uses only fields every agent understands');
  assert.equal(standalone.fields.name, 'redesign');

  // the two differ in one sentence: where to find the CLI when it is not on PATH
  const start = skill('skills/start/SKILL.md');
  const notFound = /If the `redesign` command is not found, [^\n]+/;
  assert.match(start.body, /run it as `node "\$\{CLAUDE_PLUGIN_ROOT\}\/bin\/redesign" <command>` instead/);
  assert.equal(start.body.replace(notFound, ''), standalone.body.replace(notFound, ''), 'the plugin skill and the installable skill give the same instructions');
  assert.equal(start.fields.description, standalone.fields.description);
  assert.equal(start.fields['allowed-tools'], 'Bash(redesign *)');

  const taste = skill('skills/taste/SKILL.md');
  assert.equal(taste.fields['allowed-tools'], 'Bash(redesign *)');
  assert.equal(taste.fields['disable-model-invocation'], undefined, 'recording a look is something the model may start when the user asks in plain words');
  assert.match(taste.body, /`redesign guide taste`/);
  assert.match(taste.body, /Never edit the dictionary, the weights, the limit or a verdict/);
  for (const rel of ['agent/skill/SKILL.md', 'skills/start/SKILL.md']) assert.match(skill(rel).body, /`redesign taste add`/, `${rel} covers the dictionary for installs without the plugin`);

  const translate = skill('skills/translate/SKILL.md');
  assert.equal(translate.fields['allowed-tools'], 'Bash(redesign *)');
  assert.equal(translate.fields['disable-model-invocation'], undefined, 'asking for another language in plain words is enough to start it');
  assert.match(translate.body, /`redesign guide translate`/);
  assert.match(translate.body, /Never edit `inventory\.json`, `proposal\.json` or the screen fragments/);
  for (const rel of ['agent/skill/SKILL.md', 'skills/start/SKILL.md']) assert.match(skill(rel).body, /`redesign translate <lang>`/, `${rel} covers translation for installs without the plugin`);

  const apply = skill('skills/apply/SKILL.md');
  assert.equal(apply.fields['disable-model-invocation'], 'true', 'changing source code is never started by the model on its own');
  assert.match(apply.body, /\$ARGUMENTS/);
  for (const rel of ['agent/skill/SKILL.md', 'skills/start/SKILL.md', 'skills/iterate/SKILL.md', 'skills/taste/SKILL.md', 'skills/translate/SKILL.md']) {
    const body = skill(rel).body.replaceAll('${CLAUDE_PLUGIN_ROOT}', '');
    assert.ok(!/\$[A-Za-z0-9{]/.test(body), `${rel}: no accidental substitution variables`);
  }
  assert.ok(!standalone.body.includes('CLAUDE_PLUGIN_ROOT'), 'the portable skill has no Claude Code plugin variables');
});

test('renderSkill adds Claude Code fields and a PATH fallback only where they belong', () => {
  const claude = renderSkill('claude');
  const codex = renderSkill('codex');
  const project = renderSkill('claude', { project: true });
  assert.match(claude, /\nallowed-tools: Bash\(redesign \*\)\n/);
  assert.match(claude, /\nargument-hint: /);
  assert.ok(!codex.includes('allowed-tools') && !codex.includes('argument-hint'));
  assert.ok(claude.includes(path.join(ROOT, 'bin', 'redesign')) && codex.includes(path.join(ROOT, 'bin', 'redesign')));
  assert.ok(!project.includes(ROOT), 'a skill committed to a repository carries no machine-specific path');
  assert.equal(renderSkill('codex', { project: true }), read('agent/skill/SKILL.md'), 'a project install for Codex is the source file as it is');
  assert.match(codex, /If the `redesign` command is not found, run it as `"[^"]+" "[^"]+redesign" <command>` instead/);
  assert.equal(codex.split('\n').length, read('agent/skill/SKILL.md').split('\n').length, 'the fallback is added in place, not as a new section');
});

test('every guide topic has a playbook file and vice versa', () => {
  const files = fs.readdirSync(path.join(ROOT, 'playbook')).map((f) => f.replace(/\.md$/, '')).sort();
  assert.deepEqual(files, [...Object.keys(GUIDE_TOPICS), 'kit'].sort());
});

test('documentation only mentions commands, topics and flags that exist', () => {
  const cliSource = read('src/cli.mjs');
  for (const rel of DOCS) {
    const text = read(rel);
    for (const m of text.matchAll(/`(?:npx )?redesign ([a-z]+)\b([^`\n]*)`/g)) {
      assert.ok(COMMANDS.includes(m[1]), `${rel}: \`redesign ${m[1]}\` is not a command`);
      if (m[1] === 'guide') {
        const topic = /^\s+([a-z]+)/.exec(m[2])?.[1];
        if (topic) assert.ok(topic in GUIDE_TOPICS, `${rel}: guide topic "${topic}" does not exist`);
      }
      for (const flag of m[2].matchAll(/(?<![\w-])--([a-z-]+)/g)) {
        const name = flag[1];
        assert.ok(cliSource.includes(`'${name}'`) || cliSource.includes(`flags.${name}`) || cliSource.includes(`flags['${name}']`), `${rel}: --${name} is not a flag of the CLI`);
      }
    }
    for (const m of text.matchAll(/\b(E|W)_[A-Z_]{3,}\b/g)) {
      assert.ok(read('src/core/validate.mjs').includes(`'${m[0]}'`) || read('src/core/project.mjs').includes(`'${m[0]}'`), `${rel}: ${m[0]} is not a diagnostic the tool emits`);
    }
  }
});

test('the format reference documents what the loader accepts', () => {
  const doc = read('playbook/format.md');
  for (const key of ['schema', 'app', 'brief', 'features', 'navigation', 'entry', 'screens', 'transitions', 'components', 'ignored', 'painPoints', 'theme', 'tradeoffs', 'addresses', 'replaces', 'dropped', 'added']) {
    assert.ok(doc.includes(`"${key}"`), `format.md mentions "${key}"`);
  }
  for (const attr of ['data-feature', 'data-goto', 'data-transition', 'data-label']) assert.ok(doc.includes(attr), attr);
  // the example fragment in the reference follows its own rule: a button that only navigates carries no data-feature
  const example = /```html\n([\s\S]*?)```/.exec(doc)[1];
  for (const line of example.split('\n').filter((l) => l.includes('data-goto='))) assert.ok(!line.includes('data-feature='), line.trim());
});

test('the icon stylesheet matches the build script input', { skip: !fs.existsSync(path.join(ROOT, 'node_modules/lucide-static')) && 'lucide-static is not installed' }, () => {
  const before = read('kit/icons.css');
  const res = spawnSync(process.execPath, [path.join(ROOT, 'scripts/build-icons.mjs'), '--check'], { encoding: 'utf8', cwd: ROOT });
  assert.equal(res.status, 0, res.stderr || res.stdout);
  assert.equal(read('kit/icons.css'), before, '--check does not rewrite the file');
});

test('the published tarball contains what the tool needs and nothing else', { skip: spawnSync('npm', ['--version']).status !== 0 && 'npm is not available' }, () => {
  const res = spawnSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { encoding: 'utf8', cwd: ROOT });
  assert.equal(res.status, 0, res.stderr);
  const files = JSON.parse(res.stdout)[0].files.map((f) => f.path);
  const has = (p) => files.includes(p);
  for (const need of [
    'package.json', 'README.md', 'LICENSE', 'THIRD_PARTY_NOTICES.md', 'bin/redesign', 'src/cli.mjs', 'src/mcp/server.mjs', 'src/scan/swift.mjs',
    'kit/kit.css', 'kit/icons.css', 'viewer/index.html', 'viewer/app.css', 'viewer/js/app.js', 'viewer/fonts/OFL.txt',
    'playbook/start.md', 'playbook/kit.md', 'playbook/taste.md', 'agent/skill/SKILL.md', 'skills/start/SKILL.md', 'skills/taste/SKILL.md', '.claude-plugin/plugin.json', '.claude-plugin/marketplace.json',
    'src/core/taste.mjs', 'src/core/home.mjs', 'src/shot.mjs', 'viewer/js/taste.js', 'taste/starter/purple-gradient.json', 'taste/starter/web-in-native.json',
    'extension/manifest.json', 'extension/popup.html', 'extension/background.js', 'extension/_locales/ja/messages.json', 'extension/icons/icon128.png', 'extension/README.md',
    'examples/tsundoku-ios/.redesign/taste/taste.json', 'examples/tsundoku-ios/.redesign/taste/avoid/home-stat-tiles.json', 'examples/tsundoku-ios/.redesign/taste/avoid/generated-home.png', 'examples/tsundoku-ios/.redesign/proposals/b/taste-review.json',
    'examples/tsundoku-ios/.redesign/inventory.json', 'examples/tsundoku-ios/.redesign/proposals/b/proposal.json', 'examples/tsundoku-ios/Tsundoku/TsundokuApp.swift',
    'src/core/i18n.mjs', 'playbook/translate.md', 'skills/translate/SKILL.md', 'viewer/js/i18n.js', 'viewer/js/locales/en.js', 'viewer/js/locales/ja.js', 'viewer/js/locales/zh-Hans.js', 'viewer/js/locales/pt-BR.js',
    'examples/tsundoku-ios/.redesign/i18n/en.json', 'viewer/js/compare.js', 'viewer/js/board.js', 'viewer/js/features.js', 'viewer/js/flow.js',
  ]) assert.ok(has(need), `${need} is packed`);
  for (const f of files) {
    assert.ok(!/^(test|scripts|node_modules|\.github)\//.test(f), `${f} should not be packed`);
    assert.ok(!/(^|\/)(scan\.json|feedback\.json|\.server\.(json|log))$/.test(f) && !f.includes('/.shots/') && !f.endsWith('.todo.json'), `${f} is a runtime file`);
  }
  const size = JSON.parse(res.stdout)[0].unpackedSize;
  assert.ok(size < 2 * 1024 * 1024, `unpacked size ${size} stays small`);
});
