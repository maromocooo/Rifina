import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { cli, copyExample, tmp, write, minimalProject, FIXTURES, readJsonFile, ROOT } from './helpers.mjs';
import { GUIDE_TOPICS, renderSkill } from '../src/commands.mjs';

const pkg = readJsonFile(path.join(ROOT, 'package.json'));

test('--version, --help and unknown commands', () => {
  assert.equal(cli(['--version']).out.trim(), pkg.version);
  const help = cli(['--help']);
  assert.equal(help.code, 0);
  for (const cmd of ['status', 'scan', 'guide', 'kit', 'scaffold', 'check', 'open', 'feedback', 'handoff', 'install', 'mcp', 'demo', 'serve', 'stop']) {
    assert.match(help.out, new RegExp(`^  ${cmd}\\b`, 'm'), `help lists ${cmd}`);
  }
  assert.equal(cli([]).out, help.out, 'no arguments prints the help');
  const bad = cli(['frobnicate']);
  assert.equal(bad.code, 1);
  assert.match(bad.err, /unknown command "frobnicate"/);
  assert.equal(cli(['serve', '--port', 'abc']).code, 1);
});

test('status → scan → status in a fresh project', (t) => {
  const dir = tmp(t);
  fs.cpSync(path.join(FIXTURES, 'swiftui-modern'), dir, { recursive: true });

  let st = cli(['status'], { cwd: dir });
  assert.equal(st.code, 0);
  assert.match(st.out, /scan\s+— not run/);
  assert.match(st.out, /1\. Run `redesign scan`/);
  assert.ok(!fs.existsSync(path.join(dir, '.redesign')), 'status does not create files');

  const sc = cli(['scan'], { cwd: dir });
  assert.equal(sc.code, 0);
  assert.match(sc.out, /^redesign scan — Trails \[ios\]/);
  assert.match(sc.out, /Next: `redesign guide inventory`/);
  const saved = readJsonFile(path.join(dir, '.redesign/scan.json'));
  assert.equal(saved.schema, 'redesign/scan@1');
  assert.equal(saved.entry, 'RootView');
  assert.match(fs.readFileSync(path.join(dir, '.redesign/.gitignore'), 'utf8'), /scan\.json/);

  st = cli(['status'], { cwd: dir });
  assert.match(st.out, /^redesign status — Trails/);
  assert.match(st.out, /scan\s+✔ swiftui · 13 screen candidates/);
  assert.match(st.out, /`redesign guide inventory`/);

  const json = JSON.parse(cli(['status', '--json'], { cwd: dir }).out);
  assert.equal(json.status.phase, 'inventory');

  assert.equal(cli(['scan', '--no-write', '--root', path.join(FIXTURES, 'web-html')]).code, 0);
  assert.ok(!fs.existsSync(path.join(FIXTURES, 'web-html', '.redesign')), '--no-write leaves the project untouched');
  const asJson = JSON.parse(cli(['scan', '--json', '--no-write', '--ignore', 'Trails/Profile, Trails/Saved'], { cwd: dir }).out);
  assert.ok(!asJson.candidates.some((c) => c.key === 'ProfileView'));
});

test('check exits 1 on errors and prints how to fix them', (t) => {
  const dir = write(tmp(t), minimalProject());
  const ok = cli(['check'], { cwd: dir });
  assert.equal(ok.code, 0);
  assert.match(ok.out, /No errors/);

  fs.writeFileSync(path.join(dir, '.redesign/proposals/a/screens/add.html'), '<main class="rd-body"><button data-goto="hom">x</button></main>');
  const bad = cli(['check', 'a'], { cwd: dir });
  assert.equal(bad.code, 1);
  assert.match(bad.out, /✖ proposal a/);
  assert.match(bad.out, /E_GOTO/);
  assert.match(bad.out, /Did you mean "home"\?/);
  assert.match(bad.out, /E_COVERAGE/);
  assert.match(bad.out, /\.redesign\/proposals\/a\/screens\/add\.html:1/);
  assert.equal(cli(['check', 'inventory'], { cwd: dir }).code, 0, 'the inventory itself is still fine');
  assert.equal(cli(['validate'], { cwd: dir }).code, 1, '`validate` is an alias');

  const json = JSON.parse(cli(['check', '--json'], { cwd: dir }).out);
  assert.ok(json.diagnostics.some((d) => d.code === 'E_COVERAGE' && d.scope === 'proposal:a'));
  assert.equal(json.status.phase, 'proposals-fix');

  assert.match(cli(['check'], { cwd: tmp(t) }).out, /nothing to check yet/);
});

test('guide prints every topic, with live project facts', (t) => {
  const dir = copyExample(t);
  for (const topic of Object.keys(GUIDE_TOPICS)) {
    const res = cli(['guide', topic], { cwd: dir });
    assert.equal(res.code, 0, topic);
    assert.match(res.out, /^# redesign/, `${topic} starts with a title`);
    assert.ok(res.out.length > 800, `${topic} has content`);
  }
  assert.equal(cli(['guide'], { cwd: dir }).out, cli(['guide', 'start'], { cwd: dir }).out);

  const proposal = cli(['guide', 'proposal'], { cwd: dir }).out;
  assert.match(proposal, /## This project right now/);
  assert.match(proposal, /App: Tsundoku — device `ios`, mockup size 390×844, UI language "ja"/);
  assert.match(proposal, /Features to place: 30 UI \(4 core\) \+ 2 system/);
  assert.match(proposal, /Proposals: 3 of 3 complete/);

  assert.match(cli(['guide', 'inventory'], { cwd: tmp(t) }).out, /No scan yet/);
  const unknown = cli(['guide', 'nope'], { cwd: dir });
  assert.equal(unknown.code, 1);
  assert.match(unknown.out + unknown.err, /unknown topic "nope"[\s\S]*inventory/);
});

test('kit prints the class reference and every icon name', () => {
  const res = cli(['kit']);
  assert.equal(res.code, 0);
  assert.match(res.out, /^# redesign — mockup kit/);
  assert.match(res.out, /## Icons \(\d{3}\)/);
  assert.match(res.out, /\bchevron-right\b/);
});

test('scaffold copies a design as a starting point', (t) => {
  const dir = write(tmp(t), minimalProject());
  const res = cli(['scaffold', '--from', 'current'], { cwd: dir });
  assert.equal(res.code, 0);
  assert.match(res.out, /Created \.redesign\/proposals\/b\/ from the current app: 2 screens, 2 fragments copied/);
  const b = readJsonFile(path.join(dir, '.redesign/proposals/b/proposal.json'));
  assert.deepEqual(b.screens.map((s) => [s.id, s.replaces]), [['list', ['list']], ['detail', ['detail']]]);
  assert.equal(b.entry, 'list');
  assert.equal(fs.readFileSync(path.join(dir, '.redesign/proposals/b/screens/list.html'), 'utf8'), fs.readFileSync(path.join(dir, '.redesign/current/screens/list.html'), 'utf8'));

  // an unfinished scaffold is not a valid proposal yet
  const check = cli(['check', 'b'], { cwd: dir });
  assert.equal(check.code, 1);
  assert.match(check.out, /"name" is missing/);

  assert.equal(cli(['scaffold', 'b'], { cwd: dir }).code, 1, 'refuses to overwrite');
  assert.equal(cli(['scaffold', 'b', '--force'], { cwd: dir }).code, 0);
  assert.equal(cli(['scaffold', 'c', '--from', 'a'], { cwd: dir }).code, 0);
  assert.deepEqual(readJsonFile(path.join(dir, '.redesign/proposals/c/proposal.json')).screens.map((s) => s.id), ['home', 'add']);
  for (const bad of [['scaffold', 'Bad_Id'], ['scaffold', 'current'], ['scaffold', 'd', '--from', 'zz']]) assert.equal(cli(bad, { cwd: dir }).code, 1, bad.join(' '));
  assert.equal(cli(['scaffold'], { cwd: tmp(t) }).code, 1, 'needs an inventory');
});

test('feedback lists comments and marks them done', (t) => {
  const dir = copyExample(t);
  assert.match(cli(['feedback'], { cwd: dir }).out, /Selected proposal: none yet\n\nNo open comments\./);
  write(dir, {
    '.redesign/feedback.json': {
      selected: 'b',
      items: [
        { id: 'c111111', at: '2026-01-01T00:00:00Z', design: 'b', screen: 'home', text: '次に読むを上に\n2 行目', status: 'open' },
        { id: 'c222222', at: '2026-01-01T00:00:00Z', design: 'current', screen: null, text: 'Looks right', status: 'done' },
      ],
    },
  });
  const list = cli(['feedback'], { cwd: dir }).out;
  assert.match(list, /Selected proposal: b — 今日・本・ふりかえり/);
  assert.match(list, /Open comments \(1\):\n- \[c111111\] proposal b, screen "home" \(今日\):\n    次に読むを上に\n    2 行目/);
  assert.ok(!list.includes('c222222'));
  assert.match(cli(['feedback', '--all'], { cwd: dir }).out, /\[c222222\] \(done\) current app, whole proposal/);
  assert.match(cli(['status'], { cwd: dir }).out, /feedback\s+1 open comment · selected: b/);

  assert.equal(cli(['feedback', 'done'], { cwd: dir }).code, 1);
  const done = cli(['feedback', 'done', 'c111111', '--note', 'Moved it up'], { cwd: dir });
  assert.match(done.out, /Marked 1 comment as done: c111111/);
  const saved = readJsonFile(path.join(dir, '.redesign/feedback.json'));
  assert.deepEqual([saved.items[0].status, saved.items[0].resolution], ['done', 'Moved it up']);
  assert.match(cli(['feedback', 'done', 'all'], { cwd: dir }).out, /No open comment matched/);
  assert.match(cli(['status'], { cwd: dir }).out, /The user chose proposal "b"/);
});

test('handoff prints a brief, writes it inside the project only, and needs a valid proposal', (t) => {
  const dir = copyExample(t);
  const res = cli(['handoff', 'c'], { cwd: dir });
  assert.equal(res.code, 0);
  assert.match(res.out, /^# Handoff — proposal C: ひらけば読書/);

  assert.match(cli(['handoff', 'a', '--out', 'docs/HANDOFF.md'], { cwd: dir }).out, /Wrote docs\/HANDOFF\.md/);
  assert.match(fs.readFileSync(path.join(dir, 'docs/HANDOFF.md'), 'utf8'), /^# Handoff — proposal A/);
  for (const out of ['../escape.md', path.join(path.dirname(dir), 'escape.md'), '.']) {
    const r = cli(['handoff', 'a', '--out', out], { cwd: dir });
    assert.equal(r.code, 1, out);
    assert.match(r.err + r.out, /inside the project|is a directory/);
  }
  assert.ok(!fs.existsSync(path.join(path.dirname(dir), 'escape.md')));

  assert.equal(cli(['handoff'], { cwd: dir }).code, 1, 'no id and nothing selected');
  write(dir, { '.redesign/feedback.json': { selected: 'b', items: [] } });
  assert.match(cli(['handoff'], { cwd: dir }).out, /proposal B/, 'defaults to the selected proposal');
  assert.equal(cli(['handoff', 'zz'], { cwd: dir }).code, 1);

  fs.writeFileSync(path.join(dir, '.redesign/proposals/b/screens/home.html'), '<main></main>');
  const broken = cli(['handoff', 'b'], { cwd: dir });
  assert.equal(broken.code, 1);
  assert.match(broken.err + broken.out, /Fix them first: `redesign check b`/);
});

test('install writes the skill for Claude Code and Codex; uninstall removes only its own', (t) => {
  const home = tmp(t);
  const env = { HOME: home, USERPROFILE: home };
  const claudeSkill = path.join(home, '.claude/skills/redesign/SKILL.md');
  const codexSkill = path.join(home, '.agents/skills/redesign/SKILL.md');

  const c = cli(['install', 'claude'], { env });
  assert.equal(c.code, 0);
  assert.match(c.out, /Installed the redesign skill for Claude Code: ~\/\.claude\/skills\/redesign/);
  assert.match(c.out, /run: {2}\/redesign/);
  const claudeText = fs.readFileSync(claudeSkill, 'utf8');
  assert.match(claudeText, /^---\nname: redesign\ndescription: .+\nargument-hint: .+\nallowed-tools: Bash\(redesign \*\)\n---\n/);
  assert.ok(claudeText.includes(path.join(ROOT, 'bin', 'redesign')), 'records where the CLI lives as a PATH fallback');
  assert.equal(claudeText, renderSkill('claude'));

  const x = cli(['install', 'codex'], { env });
  assert.match(x.out, /Codex: ~\/\.agents\/skills\/redesign/);
  assert.match(x.out, /codex mcp add redesign -- redesign mcp/);
  const codexText = fs.readFileSync(codexSkill, 'utf8');
  assert.match(codexText, /^---\nname: redesign\ndescription: .+\n---\n/, 'Codex gets only the fields every agent understands');

  assert.match(cli(['install', 'claude'], { env }).out, /Already installed and up to date/);
  fs.appendFileSync(claudeSkill, '\nedited\n');
  assert.match(cli(['install', 'claude-code'], { env }).out, /Updated the redesign skill/);
  assert.equal(fs.readFileSync(claudeSkill, 'utf8'), claudeText);

  // project-level install has no machine-specific path in it
  const repo = tmp(t);
  const pr = cli(['install', 'codex', '--project'], { cwd: repo, env });
  assert.match(pr.out, /\.agents\/skills\/redesign/);
  const projectText = fs.readFileSync(path.join(repo, '.agents/skills/redesign/SKILL.md'), 'utf8');
  assert.ok(!projectText.includes(ROOT));

  // never clobber or delete somebody else's skill of the same name
  const other = path.join(repo, '.claude/skills/redesign');
  write(repo, { '.claude/skills/redesign/SKILL.md': '---\nname: something-else\ndescription: mine\n---\n' });
  assert.equal(cli(['install', 'claude', '--project'], { cwd: repo, env }).code, 1);
  assert.equal(cli(['uninstall', 'claude', '--project'], { cwd: repo, env }).code, 1);
  assert.ok(fs.existsSync(path.join(other, 'SKILL.md')));
  assert.equal(cli(['install', 'claude', '--project', '--force'], { cwd: repo, env }).code, 0);

  assert.match(cli(['uninstall', 'claude'], { env }).out, /Removed ~\/\.claude\/skills\/redesign/);
  assert.ok(!fs.existsSync(claudeSkill));
  assert.match(cli(['uninstall', 'claude'], { env }).out, /Nothing to remove/);
  assert.ok(fs.existsSync(codexSkill));

  for (const bad of [['install'], ['install', 'cursor'], ['uninstall']]) assert.equal(cli(bad, { env }).code, 1, bad.join(' '));
});

test('open starts a background viewer, reuses it, and stop ends it', async (t) => {
  const dir = copyExample(t);
  t.after(() => cli(['stop'], { cwd: dir }));

  const first = cli(['open', '--no-browser', '--port', '0'], { cwd: dir });
  assert.equal(first.code, 0, first.err);
  const url = /Viewer started: (http:\/\/127\.0\.0\.1:\d+\/)/.exec(first.out)?.[1];
  assert.ok(url, first.out);
  const state = await (await fetch(`${url}api/state`)).json();
  assert.equal(state.app.name, 'Tsundoku');

  const again = cli(['open', '--no-browser'], { cwd: dir });
  assert.match(again.out, new RegExp(`Viewer already running: ${url.replace(/[/.]/g, '\\$&')}`));

  assert.match(cli(['stop'], { cwd: dir }).out, /Viewer stopped/);
  await assert.rejects(fetch(`${url}api/ping`));
  assert.match(cli(['stop'], { cwd: dir }).out, /No viewer was running/);
  assert.ok(!fs.existsSync(path.join(dir, '.redesign/.server.json')));
});
