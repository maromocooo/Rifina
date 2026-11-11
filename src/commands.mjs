// @ts-check
/**
 * Command implementations shared by the CLI and the MCP server. Each returns
 * `{text, code}` instead of printing, so both front ends behave identically.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DIR_NAME, PKG_ROOT, TOOL, ID_RE, pkg, readText, writeJson, writeFileAtomic, exists, isDir, plural } from './util.mjs';
import { scan, formatScan } from './scan/index.mjs';
import { loadProject } from './core/project.mjs';
import { computeStatus, formatStatus, formatCheck, nextProposalId, errorsIn } from './core/status.mjs';
import { buildState } from './core/state.mjs';
import { buildHandoff } from './core/handoff.mjs';
import { readFeedback, resolveFeedback } from './core/feedback.mjs';
import { kitIcons } from './core/kit.mjs';
import { findRunning, startDetached, stopServer, openBrowser } from './server/daemon.mjs';

/** @typedef {{text: string, code: number}} Result */

const ok = (/** @type {string} */ text) => ({ text, code: 0 });
const fail = (/** @type {string} */ text) => ({ text, code: 1 });

export const GUIDE_TOPICS = /** @type {Record<string, string>} */ ({
  start: 'Overview of the workflow and the rules that always apply',
  inventory: 'Phase 1 — inventory every feature and screen of the current app',
  proposal: 'Phase 2 — design one redesign proposal',
  iterate: 'Revise proposals from the user\'s comments',
  apply: 'Implement the proposal the user chose',
  format: 'Reference: inventory.json, proposal.json and HTML annotations',
});

/** Create `.redesign/` with a .gitignore for runtime files. */
function ensureDir(/** @type {string} */ root) {
  const dir = path.join(root, DIR_NAME);
  fs.mkdirSync(dir, { recursive: true });
  const gi = path.join(dir, '.gitignore');
  if (!exists(gi)) fs.writeFileSync(gi, '# redesign runtime files\n.server.json\n.server.log\nscan.json\n');
  return dir;
}

/**
 * @param {string} root
 * @param {{json?: boolean, write?: boolean, ignore?: string[]}} [opts]
 * @returns {Result}
 */
export function cmdScan(root, opts = {}) {
  if (!isDir(root)) return fail(`${TOOL} scan: ${root} is not a directory`);
  const result = scan(root, { ignore: opts.ignore });
  let outFile;
  if (opts.write !== false) {
    const dir = ensureDir(root);
    writeJson(path.join(dir, 'scan.json'), result);
    outFile = `${DIR_NAME}/scan.json`;
  }
  if (opts.json) return ok(JSON.stringify(result, null, 2));
  const lines = [formatScan(result, { outFile })];
  lines.push('', `Next: \`${TOOL} guide inventory\``);
  return ok(lines.join('\n'));
}

/** @param {string} root @param {{json?: boolean}} [opts] @returns {Result} */
export function cmdStatus(root, opts = {}) {
  const project = loadProject(root);
  if (opts.json) return ok(JSON.stringify({ status: computeStatus(project), state: buildState(project) }, null, 2));
  return ok(formatStatus(project));
}

/** @param {string} root @param {{only?: string | null, json?: boolean, quiet?: boolean}} [opts] @returns {Result} */
export function cmdCheck(root, opts = {}) {
  const project = loadProject(root);
  if (opts.json) {
    const errors = project.diagnostics.filter((d) => d.level === 'error').length;
    return { text: JSON.stringify({ diagnostics: project.diagnostics, status: computeStatus(project) }, null, 2), code: errors ? 1 : 0 };
  }
  const res = formatCheck(project, { only: opts.only ?? null, quiet: opts.quiet });
  return { text: res.text, code: res.errors ? 1 : 0 };
}

/** @param {string} root @param {string} [topic] @returns {Result} */
export function cmdGuide(root, topic) {
  const t = (topic ?? 'start').toLowerCase();
  if (!GUIDE_TOPICS[t]) {
    return fail(`${TOOL} guide: unknown topic "${topic}".\n\nTopics:\n${Object.entries(GUIDE_TOPICS).map(([k, v]) => `  ${k.padEnd(10)} ${v}`).join('\n')}`);
  }
  const body = readText(path.join(PKG_ROOT, 'playbook', `${t}.md`));
  if (body == null) return fail(`${TOOL} guide: playbook/${t}.md is missing from the installation`);
  const footer = guideContext(root, t);
  return ok(footer ? `${body.trimEnd()}\n\n${footer}` : body.trimEnd());
}

/** Live facts appended to a guide so the agent does not have to look them up. */
function guideContext(/** @type {string} */ root, /** @type {string} */ topic) {
  const project = loadProject(root);
  /** @type {string[]} */
  const out = ['---', '## This project right now', ''];
  if (topic === 'inventory') {
    if (!project.scan) out.push(`- No scan yet. Run \`${TOOL} scan\` first.`);
    else out.push(`- Scan: ${project.scan.candidates.filter((c) => c.likelihood === 'high').length} high-likelihood screen candidates in ${DIR_NAME}/scan.json (re-print the summary with \`${TOOL} scan\`).`);
    out.push(`- Suggested device preset: \`${project.scan?.app?.device ?? 'ios'}\`.`);
    if (project.hasInventory) out.push(`- An inventory already exists (${plural(project.features.length, 'feature')}, ${plural(project.current?.screens.length ?? 0, 'screen')}). Update it rather than starting over.`);
    return out.join('\n');
  }
  if (topic === 'proposal' || topic === 'iterate' || topic === 'apply') {
    if (!project.hasInventory) return `---\nNo inventory yet — run \`${TOOL} guide inventory\` first.`;
    const st = computeStatus(project);
    out.push(`- App: ${project.app.name} — device \`${project.device.id}\`, mockup size ${project.device.width}×${project.device.height}, UI language "${project.app.language || 'not set'}".`);
    if (project.brief.request) out.push(`- User's request: ${project.brief.request}`);
    for (const g of project.brief.goals) out.push(`- Goal: ${g}`);
    for (const g of project.brief.constraints) out.push(`- Constraint: ${g}`);
    out.push(`- Features to place: ${project.features.filter((f) => f.kind === 'ui').length} UI (${project.features.filter((f) => f.importance === 'core').length} core) + ${project.features.filter((f) => f.kind === 'system').length} system.`);
    if (project.painPoints.length) out.push(`- Pain points: ${project.painPoints.map((p) => `${p.id} "${p.title}"`).join('; ')}`);
    out.push(`- Proposals: ${st.proposals.done} of ${st.proposals.target} complete${project.proposals.length ? ` — ${project.proposals.map((p) => `${p.id}${p.strategy ? ` (${p.strategy})` : ''} "${p.name}"${errorsIn(project, p.scope).length ? ' [has errors]' : ''}`).join(', ')}` : ''}.`);
    if (topic === 'proposal' && st.proposals.done < st.proposals.target) out.push(`- Next proposal id: \`${nextProposalId(project)}\` → ${DIR_NAME}/proposals/${nextProposalId(project)}/`);
    if (project.feedback.selected) out.push(`- The user selected proposal "${project.feedback.selected}" in the viewer.`);
    return out.join('\n');
  }
  return '';
}

/** Kit reference: classes (static) + icon names (generated). @returns {Result} */
export function cmdKit() {
  const body = readText(path.join(PKG_ROOT, 'playbook', 'kit.md'));
  if (body == null) return fail(`${TOOL} kit: playbook/kit.md is missing from the installation`);
  const icons = kitIcons();
  return ok(`${body.trimEnd()}\n\n## Icons (${icons.length})\n\n\`<i class="rd-i rd-i-NAME"></i>\` — NAME is one of:\n\n${icons.join(' ')}\n`);
}

/**
 * Ensure the viewer is running in the background and report its URL.
 * @param {string} root
 * @param {{port?: number, browser?: boolean}} [opts]
 * @returns {Promise<Result>}
 */
export async function cmdOpen(root, opts = {}) {
  if (!isDir(root)) return fail(`${TOOL} open: ${root} is not a directory`);
  ensureDir(root);
  let running = await findRunning(root);
  const reused = Boolean(running);
  if (!running) {
    try {
      running = await startDetached(root, { port: opts.port });
    } catch (e) {
      return fail(`${TOOL} open: ${/** @type {Error} */ (e).message}\nIf this environment does not allow local servers (a sandbox), ask the user to run \`${TOOL} open\` in their own terminal, in the project directory.`);
    }
  }
  const opened = opts.browser === false ? false : openBrowser(running.url);
  const lines = [`Viewer ${reused ? 'already running' : 'started'}: ${running.url}`];
  lines.push(opened ? 'Opened it in the default browser.' : 'Open that URL in a browser (it updates live as files change).');
  lines.push(`Stop it with \`${TOOL} stop\`. It also exits on its own after 8 hours without a viewer.`);
  return ok(lines.join('\n'));
}

/** @param {string} root @returns {Promise<Result>} */
export async function cmdStop(root) {
  return ok((await stopServer(root)) ? 'Viewer stopped.' : 'No viewer was running for this project.');
}

/**
 * List comments left in the viewer, or mark them done.
 * @param {string} root
 * @param {{action?: 'list' | 'done', ids?: string[], note?: string, all?: boolean, json?: boolean}} [opts]
 * @returns {Result}
 */
export function cmdFeedback(root, opts = {}) {
  if (opts.action === 'done') {
    if (!opts.ids?.length) return fail(`${TOOL} feedback done: give comment ids (or "all")`);
    const changed = resolveFeedback(root, opts.ids, opts.note);
    return ok(changed.length ? `Marked ${plural(changed.length, 'comment')} as done: ${changed.map((c) => c.id).join(', ')}` : 'No open comment matched.');
  }
  const fb = readFeedback(root);
  if (opts.json) return ok(JSON.stringify(fb, null, 2));
  const project = loadProject(root);
  const items = fb.items.filter((i) => opts.all || i.status !== 'done');
  /** @type {string[]} */
  const out = [];
  if (fb.selected) {
    const p = project.proposals.find((x) => x.id === fb.selected);
    out.push(`Selected proposal: ${fb.selected}${p ? ` — ${p.name}` : ' (no longer exists)'}`);
  } else out.push('Selected proposal: none yet');
  if (items.length === 0) out.push('', opts.all ? 'No comments.' : 'No open comments.');
  else {
    out.push('', `${opts.all ? 'Comments' : 'Open comments'} (${items.length}):`);
    for (const i of items) {
      const design = i.design === 'current' ? 'current app' : `proposal ${i.design}`;
      const d = i.design === 'current' ? project.current : project.proposals.find((x) => x.id === i.design);
      const s = i.screen ? d?.screens.find((x) => x.id === i.screen) : null;
      out.push(`- [${i.id}]${i.status === 'done' ? ' (done)' : ''} ${design}${i.screen ? `, screen "${i.screen}"${s ? ` (${s.title})` : ''}` : ', whole proposal'}:`);
      for (const line of i.text.split('\n')) out.push(`    ${line}`);
    }
    if (!opts.all) out.push('', `After acting on a comment: \`${TOOL} feedback done <id> --note "what you changed"\``);
  }
  return ok(out.join('\n'));
}

/** @param {string} root @param {string | undefined} id @param {{out?: string}} [opts] @returns {Result} */
export function cmdHandoff(root, id, opts = {}) {
  const project = loadProject(root);
  const target = id ?? project.feedback.selected ?? undefined;
  if (!target) return fail(`${TOOL} handoff: which proposal? e.g. \`${TOOL} handoff ${project.proposals[0]?.id ?? 'a'}\``);
  const design = project.proposals.find((p) => p.id === target);
  if (!design) return fail(`${TOOL} handoff: no proposal "${target}" (found: ${project.proposals.map((p) => p.id).join(', ') || 'none'})`);
  const errs = errorsIn(project, design.scope).length;
  if (errs) return fail(`${TOOL} handoff: proposal "${target}" has ${plural(errs, 'error')}. Fix them first: \`${TOOL} check ${target}\``);
  const md = buildHandoff(project, design);
  if (opts.out) {
    const file = path.resolve(root, opts.out);
    const relOut = path.relative(root, file);
    // the brief is the only thing this tool writes outside .redesign/; keep it inside the project
    if (!relOut || relOut.startsWith('..') || path.isAbsolute(relOut)) return fail(`${TOOL} handoff: --out must be a file inside the project (got "${opts.out}")`);
    if (isDir(file)) return fail(`${TOOL} handoff: ${relOut} is a directory`);
    writeFileAtomic(file, md);
    return ok(`Wrote ${relOut}`);
  }
  return ok(md);
}

/**
 * Start a proposal from an existing design by copying its screens.
 * @param {string} root
 * @param {string | undefined} id
 * @param {{from?: string, force?: boolean}} [opts]
 * @returns {Result}
 */
export function cmdScaffold(root, id, opts = {}) {
  const project = loadProject(root);
  if (!project.hasInventory || !project.current) return fail(`${TOOL} scaffold: write the inventory first (\`${TOOL} guide inventory\`)`);
  const newId = id ?? nextProposalId(project);
  if (!ID_RE.test(newId) || newId === 'current') return fail(`${TOOL} scaffold: "${newId}" is not a valid proposal id (lower-case letters, digits, hyphens)`);
  const fromId = opts.from ?? 'current';
  const source = fromId === 'current' ? project.current : project.proposals.find((p) => p.id === fromId);
  if (!source) return fail(`${TOOL} scaffold: no design "${fromId}" to copy from`);
  const relDir = `${DIR_NAME}/proposals/${newId}`;
  const dir = path.join(root, relDir);
  if (exists(path.join(dir, 'proposal.json')) && !opts.force) return fail(`${TOOL} scaffold: ${relDir}/proposal.json already exists (use --force to overwrite)`);

  fs.mkdirSync(path.join(dir, 'screens'), { recursive: true });
  let copied = 0;
  const screens = source.screens.map((s) => {
    const file = `screens/${s.id}.html`;
    const text = s.file ? readText(path.join(root, s.file)) : null;
    if (text != null) {
      fs.writeFileSync(path.join(dir, file), text);
      copied++;
    }
    return {
      id: s.id,
      title: s.title,
      kind: s.kind,
      ...(s.size !== 'large' ? { size: s.size } : {}),
      file,
      replaces: source.kind === 'current' ? [s.id] : s.replaces,
      ...(s.navOverride != null ? { nav: s.navOverride } : {}),
      notes: '',
    };
  });
  const t = source.theme;
  const proposal = {
    schema: 'redesign/proposal@1',
    id: newId,
    name: '',
    tagline: '',
    strategy: '',
    concept: '',
    addresses: [],
    tradeoffs: [],
    theme: { scheme: t.scheme, colors: t.colors, font: t.font, radius: t.radius, density: t.density },
    navigation: source.navigation,
    entry: source.entry,
    screens,
    transitions: source.edges.filter((e) => e.origin === 'declared').map((e) => ({ from: e.from, to: e.to, type: e.type, trigger: e.label })),
    features: { dropped: [], added: [], notes: {} },
  };
  writeJson(path.join(dir, 'proposal.json'), proposal);
  return ok(
    [
      `Created ${relDir}/ from ${fromId === 'current' ? 'the current app' : `proposal ${fromId}`}: ${plural(screens.length, 'screen')}, ${copied} fragment${copied === 1 ? '' : 's'} copied.`,
      'This is a starting point, not a proposal yet. Now:',
      '  1. Fill in name, tagline, strategy, concept, addresses, tradeoffs and theme in proposal.json.',
      '  2. Restructure: delete, merge, add and rewrite screens; keep "screens" in proposal.json in sync with the files.',
      `  3. Run \`${TOOL} check ${newId}\` until it passes.`,
    ].join('\n'),
  );
}

/**
 * The skill file as installed for one agent. The source (`agent/skill/SKILL.md`)
 * carries only the fields every agent understands; Claude Code gets its own
 * extras, and a user-level install records where this CLI lives in case the
 * agent's shell has a different PATH.
 * @param {'claude' | 'codex'} agent
 * @param {{project?: boolean}} [opts]
 * @returns {string | null}
 */
export function renderSkill(agent, opts = {}) {
  let text = readText(path.join(PKG_ROOT, 'agent', 'skill', 'SKILL.md'));
  if (text == null) return null;
  if (agent === 'claude') {
    text = text.replace(/^(description: .*\n)/m, `$1argument-hint: "[what you want | iterate | apply <id>]"\nallowed-tools: Bash(${TOOL} *)\n`);
  }
  if (!opts.project) {
    // the agent's shell may have a different PATH than the one this was installed from
    const fallback = `${JSON.stringify(process.execPath)} ${JSON.stringify(path.join(PKG_ROOT, 'bin', TOOL))}`;
    const marker = `If the \`${TOOL}\` command is not found, stop and tell the user`;
    if (!text.includes(marker)) return null;
    text = text.replace(marker, `If the \`${TOOL}\` command is not found, run it as \`${fallback} <command>\` instead (that is where it is installed on this machine). If that fails too, stop and tell the user`);
  }
  return text;
}

/**
 * Install the bootstrap skill for an agent.
 * @param {string} root
 * @param {string | undefined} agent
 * @param {{project?: boolean, force?: boolean, uninstall?: boolean, home?: string}} [opts]
 * @returns {Result}
 */
export function cmdInstall(root, agent, opts = {}) {
  const targets = /** @type {Record<string, {dir: string, label: string, invoke: string}>} */ ({
    claude: { dir: path.join('.claude', 'skills'), label: 'Claude Code', invoke: '/redesign' },
    codex: { dir: path.join('.agents', 'skills'), label: 'Codex', invoke: '$redesign' },
  });
  const key = /** @type {'claude' | 'codex'} */ ((agent ?? '').toLowerCase().replace(/^claude-code$/, 'claude'));
  const t = targets[key];
  const verb = opts.uninstall ? 'uninstall' : 'install';
  if (!t) return fail(`${TOOL} ${verb}: choose an agent — \`${TOOL} ${verb} claude\` or \`${TOOL} ${verb} codex\` (add --project for this repository only)`);
  const home = opts.home ?? os.homedir();
  const dest = path.join(opts.project ? root : home, t.dir, 'redesign');
  const shown = opts.project ? path.relative(root, dest) : dest.replace(home, '~');
  const file = path.join(dest, 'SKILL.md');
  const current = readText(file);
  const isOurs = current != null && /^name:\s*redesign\s*$/m.test(current);

  if (opts.uninstall) {
    if (!exists(dest)) return ok(`Nothing to remove at ${shown}.`);
    if (!isOurs) return fail(`${TOOL} uninstall: ${shown} does not look like the redesign skill; not touching it.`);
    fs.rmSync(dest, { recursive: true, force: true });
    return ok(`Removed ${shown}.`);
  }

  const next = renderSkill(key, { project: opts.project });
  if (next == null) return fail(`${TOOL} install: agent/skill/SKILL.md is missing from the installation`);
  if (current === next) return ok(`Already installed and up to date: ${shown}`);
  if (exists(dest) && !isOurs && !opts.force) return fail(`${TOOL} install: ${shown} exists but is not the redesign skill. Move it away or pass --force.`);
  const updated = isOurs;
  fs.mkdirSync(dest, { recursive: true });
  writeFileAtomic(file, next);
  const lines = [`${updated ? 'Updated' : 'Installed'} the redesign skill for ${t.label}: ${shown}`, ''];
  lines.push(`Start a new ${t.label} session in your app's directory and run:  ${t.invoke}`);
  lines.push(`The skill runs the \`${TOOL}\` command (this install: ${pkg().name}@${pkg().version}), so keep it installed.`);
  if (key === 'codex') lines.push(`Optional, tools instead of shell commands:  codex mcp add redesign -- ${TOOL} mcp`);
  return ok(lines.join('\n'));
}

/** Copy the bundled example to a temp directory so the demo never writes into the package. */
export function prepareDemo() {
  const src = path.join(PKG_ROOT, 'examples', 'tsundoku-ios');
  const dest = path.join(os.tmpdir(), `redesign-demo-${pkg().version}`);
  fs.rmSync(dest, { recursive: true, force: true });
  fs.cpSync(src, dest, { recursive: true });
  return dest;
}
