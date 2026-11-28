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
import { findBrowser, capture } from './shot.mjs';
import { PLATFORMS, addEntry, applies, describeRule, displayPath, formatBrief, initDictionary, personalDir, projectPlatforms, removeEntry, startReview, updateEntry } from './core/taste.mjs';
import { studioRoot } from './core/home.mjs';
import { catalogFor, emptyCatalog, glossary, ingestTodo, languageDoubt, languageName, localize, nextBatch, normalizeLang, progress, pruneCatalog, removeCatalog, sameLanguage, saveCatalog, todoFile, writeTodo } from './core/i18n.mjs';
import { STUDIO_PORT } from './server/server.mjs';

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
  taste: 'The taste dictionary: looks the user avoids and likes, and how proposals are scored against it',
  translate: 'Other languages: translate the content so the viewer can show it in the language the user picks',
});

/** Create `.rifina/` with a .gitignore for runtime files. */
function ensureDir(/** @type {string} */ root) {
  const dir = path.join(root, DIR_NAME);
  fs.mkdirSync(dir, { recursive: true });
  const gi = path.join(dir, '.gitignore');
  if (!exists(gi)) fs.writeFileSync(gi, '# rifina runtime files\n.server.json\n.server.log\n.shots/\nscan.json\n');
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
    if (project.taste.active) {
      const mine = project.taste.entries.filter((e) => applies(e, projectPlatforms(project)));
      const n = `${mine.filter((e) => e.list === 'avoid').length} looks to avoid, ${mine.filter((e) => e.list === 'like').length} liked`;
      if (topic === 'apply') out.push(`- Taste dictionary: ${n}. It holds for the real code as much as for the mockups: read it with \`${TOOL} taste\`.`);
      else out.push(`- Taste dictionary: ${n}. Read it with \`${TOOL} taste\` before designing; \`${TOOL} guide taste\` explains the review each proposal needs.`);
    }
    return out.join('\n');
  }
  if (topic === 'translate') {
    if (!project.hasInventory) return `---\nNo inventory yet, so there is nothing to translate — run \`${TOOL} guide inventory\` first.`;
    const tr = project.translations;
    out.push(`- The content is written in ${tr.source ? `${languageName(tr.source)} (\`${tr.source}\`, from "app.language" in the inventory)` : 'a language the inventory does not name: set "app.language"'}.`);
    if (!tr.catalogs.length) out.push('- No translations yet.');
    for (const cat of tr.catalogs) {
      const p = progress(project, cat);
      out.push(`- ${languageName(cat.lang)} (\`${cat.lang}\`): ${p.missing ? `${p.done} of ${p.total} strings translated — continue with \`${TOOL} translate ${cat.lang}\`` : `complete (${plural(p.total, 'string')})`}${cat.requested && !p.done ? '. The user asked for it in the viewer' : ''}.`);
    }
    return out.join('\n');
  }
  if (topic === 'taste') {
    const t = project.taste;
    const count = (/** @type {'personal'|'project'} */ scope) => t.entries.filter((e) => e.scope === scope).length;
    out.push(`- Personal dictionary: ${displayPath(t.dirs.personal, root)}${t.usesPersonal ? ` (${entries(count('personal'))})` : ' — not used: this project sets "personal": false'}.`);
    out.push(`- Project dictionary: ${displayPath(t.dirs.project, root)} (${entries(count('project'))}).`);
    if (!t.active) out.push(`- There are no entries yet, so nothing is scored. \`${TOOL} taste init\` adds a starter blacklist; \`${TOOL} taste add\` records the user's own.`);
    else {
      out.push(`- Limit: a proposal scoring ${t.limit} or more fails \`${TOOL} check\`.`);
      if (project.hasInventory) out.push(`- This project is ${[...projectPlatforms(project)].filter((x) => x !== 'any').join(' + ')}; entries tagged for other platforms do not apply.`);
      for (const d of project.proposals) {
        if (!d.taste) continue;
        out.push(`- Proposal ${d.id}: score ${d.taste.score}/${d.taste.limit}${d.taste.pending.length ? `, ${d.taste.pending.length} to judge (\`${TOOL} taste review ${d.id}\`)` : ''}${d.taste.stale.length ? `, ${d.taste.stale.length} screens changed since the review` : ''}.`);
      }
    }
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
    // the brief is the only thing this tool writes outside .rifina/; keep it inside the project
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
    schema: 'rifina/proposal@1',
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
 * Render mockups to PNG files, so a design can be judged by eye.
 * @param {string} root
 * @param {string} [target]   'current' or a proposal id
 * @param {{screens?: string[], scale?: number, lang?: string}} [opts]
 * @returns {Promise<Result>}
 */
export async function cmdShot(root, target, opts = {}) {
  const project = loadProject(root);
  if (!project.hasInventory) return fail(`${TOOL} shot: there is nothing to picture yet (no inventory). Run \`${TOOL} status\`.`);
  const ids = ['current', ...project.proposals.map((p) => p.id)];
  if (!target) return fail(`${TOOL} shot: which design? e.g. \`${TOOL} shot ${ids[1] ?? 'current'}\` (designs: ${ids.join(', ')})`);
  const design = target === 'current' ? project.current : project.proposals.find((p) => p.id === target);
  if (!design || !design.loaded) return fail(`${TOOL} shot: no design "${target}" (designs: ${ids.join(', ')})`);
  const wanted = (opts.screens ?? []).flatMap((x) => x.split(',')).map((x) => x.trim()).filter(Boolean);
  const unknown = wanted.filter((id) => !design.screens.some((x) => x.id === id));
  if (unknown.length) return fail(`${TOOL} shot: ${target} has no screen "${unknown[0]}" (screens: ${design.screens.map((x) => x.id).join(', ')})`);
  const screens = design.screens.filter((x) => !wanted.length || wanted.includes(x.id));
  if (!screens.length) return fail(`${TOOL} shot: ${target} has no screens`);
  const scale = opts.scale ?? 1;
  if (!(Number.isFinite(scale) && scale >= 1 && scale <= 3)) return fail(`${TOOL} shot: --scale must be 1, 2 or 3`);

  /** @type {string | null} */
  let lang = null;
  if (opts.lang) {
    const cat = normalizeLang(opts.lang) ? catalogFor(project.translations, opts.lang) : null;
    if (!cat && !sameLanguage(opts.lang, project.translations.source)) return fail(`${TOOL} shot: there is no translation into "${opts.lang}" (${project.translations.catalogs.map((x) => x.lang).join(', ') || 'none yet'}; start one with \`${TOOL} translate ${normalizeLang(opts.lang) ?? '<code>'}\`)`);
    lang = cat?.lang ?? null;
  }

  const browser = findBrowser();
  if (!browser.path) return fail(`${TOOL} shot: ${browser.error}. Without pictures, review the design by reading its fragments in ${design.relDir}/screens/.`);

  const outDir = path.join(ensureDir(root), '.shots', design.id, ...(lang ? [lang] : []));
  fs.mkdirSync(outDir, { recursive: true });
  // pictures are regenerated on demand; keep them out of version control even in older projects
  const ignore = path.join(root, DIR_NAME, '.shots', '.gitignore');
  if (!exists(ignore)) fs.writeFileSync(ignore, '*\n');

  const { startServer } = await import('./server/server.mjs');
  let handle;
  try {
    handle = await startServer({ root, port: 0, quiet: true });
  } catch (e) {
    return fail(`${TOOL} shot: could not start a local server to render from (${/** @type {Error} */ (e).message}). If this environment does not allow local servers, ask the user to run \`${TOOL} shot ${target}\` in their own terminal.`);
  }
  let results;
  try {
    const jobs = screens.map((x) => ({ url: `${handle.url}screen/${design.id}/${x.id}${lang ? `?lang=${lang}` : ''}`, out: path.join(outDir, `${x.id}.png`) }));
    results = await capture(browser.path, jobs, { width: project.device.width, height: project.device.height, scale });
  } finally {
    await handle.close();
  }

  const good = results.filter((r) => r.ok);
  const bad = results.filter((r) => !r.ok);
  const what = design.kind === 'current' ? 'the current app' : `proposal ${design.id}`;
  /** @type {string[]} */
  const lines = [];
  if (good.length) {
    lines.push(`${plural(good.length, 'picture')} of ${what}${lang ? ` in ${languageName(lang)}` : ''} (${project.device.width * scale}×${project.device.height * scale} px), one per screen:`);
    // name each picture the way the screen is titled in it
    const view = lang ? localize(project, lang) : project;
    const shown = design.kind === 'current' ? view.current : view.proposals.find((p) => p.id === design.id);
    const titleOf = (/** @type {string} */ id) => shown?.screens.find((x) => x.id === id)?.title || id;
    for (const [i, r] of results.entries()) if (r.ok) lines.push(`  ${r.out}  — ${titleOf(screens[i].id)}`);
  }
  if (bad.length) {
    lines.push(`${good.length ? '\n' : ''}${plural(bad.length, 'screen')} could not be pictured (browser: ${browser.path}):`);
    for (const [i, r] of results.entries()) if (!r.ok) lines.push(`  ${screens[i].id}: ${r.error}`);
  }
  if (good.length) lines.push('', 'Each picture shows the first screenful, as in the viewer. Open the ones you need with your image or file-reading tool.');
  return { text: lines.join('\n'), code: good.length ? 0 : 1 };
}

/**
 * Other languages for the content. Without a language: what there is. With
 * one: save what the agent filled in, then hand it the next batch.
 * @param {string} root
 * @param {string} [lang]
 * @param {{status?: boolean, remove?: boolean, prune?: boolean, batch?: number, json?: boolean}} [opts]
 * @returns {Result}
 */
export function cmdTranslate(root, lang, opts = {}) {
  const project = loadProject(root);
  const tr = project.translations;
  const name = (/** @type {string} */ tag) => `${languageName(tag)} (${tag})`;
  const relFile = (/** @type {string} */ file) => path.relative(root, file).split(path.sep).join('/');
  const examples = 'en, ja, ko, zh-Hans, zh-Hant, es, fr, de, it, pt-BR, ru, id';

  if (!lang) {
    if (!project.hasInventory) return ok(`Nothing to translate yet: ${DIR_NAME}/inventory.json does not exist. Run \`${TOOL} status\`.`);
    const rows = tr.catalogs.map((cat) => ({ cat, p: progress(project, cat) }));
    if (opts.json) return ok(JSON.stringify({ source: tr.source, languages: rows.map(({ cat, p }) => ({ lang: cat.lang, total: p.total, done: p.done, missing: p.missing, requested: cat.requested })) }, null, 2));
    const lines = [`Languages of ${project.app.name}`, ''];
    lines.push(`  ${(tr.source ?? '?').padEnd(8)} ${tr.source ? languageName(tr.source) : 'not named: set "app.language" in the inventory'} — the language the content is written in`);
    for (const { cat, p } of rows) {
      lines.push(`  ${cat.lang.padEnd(8)} ${languageName(cat.lang)} — ${p.missing ? `${p.done} of ${plural(p.total, 'string')} translated, ${p.missing} to go: \`${TOOL} translate ${cat.lang}\`` : `complete (${plural(p.total, 'string')})`}${cat.requested && !p.done ? ' · the user asked for it in the viewer' : ''}`);
    }
    lines.push('', `Translate into a language: \`${TOOL} translate <code>\` (${examples}, or any other language code).`);
    lines.push(`The viewer shows a translation when the user picks that language. How to translate: \`${TOOL} guide translate\`.`);
    return ok(lines.join('\n'));
  }

  const want = normalizeLang(lang);
  if (!want) return fail(`${TOOL} translate: "${lang}" is not a language code. Use one such as ${examples}.`);
  if (!project.hasInventory) return fail(`${TOOL} translate: there is nothing to translate yet (no inventory). Run \`${TOOL} status\`.`);
  if (tr.source && sameLanguage(want, tr.source)) {
    const doubt = languageDoubt(project);
    if (!doubt) return ok(`The content is already written in ${name(tr.source)}; there is nothing to translate into it.`);
    // the inventory names this language as the original, and the text says otherwise
    return fail(
      [
        `${TOOL} translate: the inventory says the content is written in ${name(tr.source)} ("app.language"), but ${doubt.off} of ${doubt.total} descriptions are written in another script${doubt.looks ? ` (they look like ${name(doubt.looks)})` : ''}.`,
        `If that is the language they are written in, set "app.language" in ${DIR_NAME}/inventory.json to ${doubt.looks ? `"${doubt.looks}"` : 'its code'} and run \`${TOOL} translate ${want}\` again.`,
      ].join(' '),
    );
  }

  const existing = catalogFor(tr, want);
  const cat = existing ?? emptyCatalog(root, want, tr.source);
  const todo = todoFile(root, cat.lang);

  if (opts.remove) {
    const removed = removeCatalog(root, cat.lang);
    return ok(removed.length ? `Removed ${name(cat.lang)}: ${removed.map(relFile).join(', ')}` : `There was no translation into ${name(cat.lang)}.`);
  }
  if (opts.prune) {
    if (!existing) return ok(`There is no translation into ${name(cat.lang)} yet.`);
    const n = pruneCatalog(project, cat);
    return ok(n ? `Dropped ${plural(n, 'translation')} of strings the project no longer contains.` : 'Nothing to drop: every translation belongs to a string the project still contains.');
  }
  if (opts.status) {
    const p = progress(project, cat);
    if (opts.json) return ok(JSON.stringify({ lang: cat.lang, from: tr.source, total: p.total, done: p.done, missing: p.missing }, null, 2));
    return ok(p.missing ? `${name(cat.lang)}: ${p.done} of ${plural(p.total, 'string')} translated, ${p.missing} to go. Continue with \`${TOOL} translate ${cat.lang}\`.` : `${name(cat.lang)}: complete (${plural(p.total, 'string')}).`);
  }
  if (opts.batch != null && !(Number.isInteger(opts.batch) && opts.batch >= 1 && opts.batch <= 1000)) return fail(`${TOOL} translate: --batch must be a number from 1 to 1000`);

  /** @type {string[]} */
  const lines = [`# ${name(cat.lang)}${tr.source ? ` — translated from ${name(tr.source)}` : ''}`, ''];
  const taken = ingestTodo(root, project, cat);
  if (taken.found && taken.error !== undefined) {
    return fail(`${TOOL} translate: ${relFile(todo)} is not valid JSON: ${taken.error}\nFix it and run \`${TOOL} translate ${cat.lang}\` again. Nothing was saved, and nothing is lost.`);
  }
  if (taken.found) {
    lines.push(`Saved ${plural(taken.saved, 'translation')}.`);
    if (taken.empty) lines.push(`  ${plural(taken.empty, 'value')} ${taken.empty === 1 ? 'was' : 'were'} left empty; ${taken.empty === 1 ? 'it comes' : 'they come'} back in the next batch.`);
    if (taken.unknown.length) lines.push(`  ${plural(taken.unknown.length, 'key')} did not match a string of the project and ${taken.unknown.length === 1 ? 'was' : 'were'} skipped (keys must stay exactly as written): ${taken.unknown.slice(0, 3).map((k) => JSON.stringify(k.length > 40 ? `${k.slice(0, 40)}…` : k)).join(', ')}${taken.unknown.length > 3 ? ', …' : ''}`);
  }
  if (!fs.existsSync(cat.file)) saveCatalog(cat); // the language exists from the first run on

  const p = progress(project, cat);
  if (p.missing === 0) {
    fs.rmSync(todo, { force: true });
    lines.push(`All ${plural(p.total, 'string')} are translated. The viewer shows them when the user picks ${languageName(cat.lang)}.`);
    if (opts.json) return ok(JSON.stringify({ lang: cat.lang, from: tr.source, total: p.total, done: p.done, missing: 0, todo: null }, null, 2));
    return ok(lines.join('\n'));
  }

  const batch = nextBatch(project, cat, { size: opts.batch });
  writeTodo(root, cat, batch, glossary(project, cat));
  if (opts.json) return ok(JSON.stringify({ lang: cat.lang, from: tr.source, total: p.total, done: p.done, missing: p.missing, todo: relFile(todo), batch: batch.count }, null, 2));
  lines.push(`${p.missing} of ${plural(p.total, 'string')} to go.`, '');
  lines.push(`${relFile(todo)} now holds the next ${batch.count}, grouped by where they appear:`);
  lines.push('  "todo": { "<where>": { "<source text>": "<your translation>" } }');
  lines.push(`Fill in every empty value, then run \`${TOOL} translate ${cat.lang}\` again: it saves them and writes the next batch.${batch.later ? ` Repeat until it says everything is translated (about ${Math.ceil(batch.later / batch.count)} more after this one).` : ' This is the last batch.'}`);
  if (!taken.found) {
    lines.push('');
    lines.push('- Write what a UI writer of that language would put there, not word for word. A label stays short: it has to fit the same button, tab or title.');
    lines.push('- Plain text: no HTML, no Markdown. Leave the keys exactly as they are.');
    lines.push('- The same thing gets the same word everywhere. "glossary" in the file lists the terms translated so far.');
    lines.push('- Sample data (names of people, titles, places) may be localized so the screens read naturally.');
    lines.push('- A string that should stay as it is (a product name, a unit) gets itself as its value.');
    lines.push(`- Only that file changes. The inventory, the proposals and the mockups stay as they are.`);
    lines.push(`More: \`${TOOL} guide translate\`.`);
  }
  return ok(lines.join('\n'));
}

/**
 * @typedef {object} TasteOpts
 * @property {string[]} [args]             positionals after the subcommand
 * @property {'avoid'|'like'} [list]
 * @property {string} [title]
 * @property {string} [note]
 * @property {string[]} [platforms]
 * @property {string[]} [tags]
 * @property {number} [weight]
 * @property {string[]} [images]
 * @property {string[]} [removeImages]     edit: pictures to take off the entry, by file name
 * @property {string} [source]
 * @property {string} [id]
 * @property {unknown} [detect]            rules, as parsed JSON or as a JSON string
 * @property {'personal'|'project'} [scope]
 * @property {boolean} [force]
 * @property {boolean} [empty]
 * @property {string} [lang]
 * @property {boolean} [all]
 * @property {boolean} [json]
 */

const TASTE_USAGE = [
  `  ${TOOL} taste                      read the dictionary as it applies to this project (--all, --platform ios|web|image…)`,
  `  ${TOOL} taste init                 start with a blacklist of common signs of generated design (--empty for none, --lang ja)`,
  `  ${TOOL} taste add --avoid "Title" --note "What exactly to avoid" [--image FILE] [--platform ios] [--weight 1-5]`,
  `  ${TOOL} taste add --like "Title" --note "What you like about it" [--image FILE] [--source "where it is from"]`,
  `  ${TOOL} taste open                 manage it in the browser (add, edit, delete, drop screenshots)`,
  `  ${TOOL} taste edit <id> --note "…"  change an entry (--title, --weight, --platform, --tag, --image, --avoid|--like)`,
  `  ${TOOL} taste list · show <id> · remove <id> · path`,
  `  ${TOOL} taste review <proposal>    judge a proposal against the blacklist`,
].join('\n');

/** The user's language, for the starter entries. */
function userLang() {
  const env = process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || '';
  if (env && !/^(C|POSIX)(\.|$)/.test(env)) return env;
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale;
  } catch {
    return 'en';
  }
}

/** `--platform` values as the set an entry is matched against, or an error message. */
function platformSet(/** @type {string[]} */ names) {
  const list = names.flatMap((n) => n.split(',')).map((n) => n.trim().toLowerCase()).filter(Boolean);
  const bad = list.filter((n) => !PLATFORMS.includes(n));
  if (bad.length) return { error: `unknown platform "${bad[0]}" (use: ${PLATFORMS.join(', ')})` };
  const set = new Set(['any', ...list]);
  if (set.has('mobile')) for (const x of ['ios', 'android']) set.add(x);
  if (set.has('ios') || set.has('android')) set.add('mobile');
  return { set, list };
}

const entries = (/** @type {number} */ n) => `${n} ${n === 1 ? 'entry' : 'entries'}`;

/**
 * Run a step that writes to a dictionary. A refused write (a sandboxed agent,
 * a read-only home directory) becomes advice instead of a stack trace.
 * @template T
 * @param {string} what
 * @param {() => T} step
 * @returns {T | Result}
 */
function writing(what, step) {
  try {
    return step();
  } catch (e) {
    const err = /** @type {NodeJS.ErrnoException} */ (e);
    if (!['EACCES', 'EPERM', 'EROFS', 'ENOSPC'].includes(err.code ?? '')) throw e;
    return fail(`${TOOL} taste ${what}: could not write the dictionary (${err.message}). If this runs in a sandbox that may not write outside the project, add --project to keep it in this repository, or run the command in your own terminal.`);
  }
}

/**
 * The taste dictionary: read it, add to it, review a proposal against it.
 * @param {string} root
 * @param {string} [sub]
 * @param {TasteOpts} [opts]
 * @returns {Result}
 */
export function cmdTaste(root, sub, opts = {}) {
  const args = opts.args ?? [];
  switch ((sub ?? 'brief').toLowerCase()) {
    case 'brief':
    case 'read':
      return tasteBrief(root, opts);
    case 'list':
    case 'ls':
      return tasteList(root, opts);
    case 'show':
      return tasteShow(root, args[0] ?? opts.id);
    case 'path':
    case 'where': {
      const t = loadProject(root).taste;
      const n = (/** @type {'personal'|'project'} */ scope) => entries(t.entries.filter((e) => e.scope === scope).length);
      return ok([`personal  ${t.dirs.personal}  (${t.usesPersonal ? n('personal') : 'not used by this project'})`, `project   ${t.dirs.project}  (${n('project')})`].join('\n'));
    }
    case 'init': {
      if (opts.scope === 'project' && !isDir(root)) return fail(`${TOOL} taste init: ${root} is not a directory`);
      const res = writing('init', () => {
        if (opts.scope === 'project') ensureDir(root);
        return initDictionary(root, { scope: opts.scope, empty: opts.empty, lang: opts.lang ?? userLang() });
      });
      if ('code' in res) return res;
      const lines = [`Taste dictionary ready: ${displayPath(res.dir, root)}${opts.scope === 'project' ? ' (this project only)' : ' (personal, used in every project)'}`];
      if (res.added.length) lines.push(`Added ${entries(res.added.length)} to the blacklist: ${res.added.join(', ')}`);
      if (res.skipped.length) lines.push(`Left ${entries(res.skipped.length)} you already had untouched: ${res.skipped.join(', ')}`);
      if (res.added.length) {
        lines.push('', 'These are common signs of a generated design, not your own taste yet:');
        lines.push(`  ${TOOL} taste list            read them`, `  ${TOOL} taste remove <id>     drop the ones you disagree with`);
      } else lines.push('');
      lines.push(`  ${TOOL} taste add --avoid "Title" --note "What exactly to avoid" --image shot.png --platform ios`);
      lines.push(`  ${TOOL} taste add --like "Title" --note "What you like about it" --image shot.png`);
      return ok(lines.join('\n'));
    }
    case 'add': {
      const title = (opts.title ?? args.join(' ')).trim();
      if (!title) return fail(`${TOOL} taste add: give the entry a title, e.g. \`${TOOL} taste add --avoid "Purple gradients" --note "What exactly to avoid"\``);
      if (!opts.list) return fail(`${TOOL} taste add: say which list — --avoid (your blacklist) or --like (your whitelist).`);
      let detect = opts.detect;
      if (typeof detect === 'string') {
        try {
          detect = JSON.parse(detect);
        } catch (e) {
          return fail(`${TOOL} taste add: --detect is not valid JSON (${/** @type {Error} */ (e).message}). Example: --detect '[{"type":"css","pattern":"backdrop-filter"}]'`);
        }
      }
      if (detect != null && !Array.isArray(detect)) detect = [detect];
      /** @type {string[] | undefined} */
      let platforms;
      if (opts.platforms?.length) {
        const ps = platformSet(opts.platforms);
        if (ps.error) return fail(`${TOOL} taste add: ${ps.error}`);
        platforms = ps.list;
      }
      if (opts.weight != null && !Number.isFinite(opts.weight)) return fail(`${TOOL} taste add: --weight must be a number from 1 to 5`);
      const list = opts.list;
      const res = writing('add', () => {
        if (opts.scope === 'project') ensureDir(root);
        return addEntry(root, {
          scope: opts.scope,
          list,
          id: opts.id,
          title,
          note: opts.note,
          platforms,
          tags: opts.tags?.flatMap((t) => t.split(',')).map((t) => t.trim()).filter(Boolean),
          weight: opts.weight,
          detect,
          images: opts.images,
          source: opts.source,
          force: opts.force,
        });
      });
      if ('code' in res) return res;
      if (!res.ok) return fail(`${TOOL} taste add: ${res.error}`);
      const e = res.entry;
      const lines = [`Added to the ${e.list === 'avoid' ? 'blacklist (avoid)' : 'whitelist (like)'}: \`${e.id}\` — ${e.title}`];
      lines.push(`  ${displayPath(res.file, root)}`);
      const facts = [`platforms: ${e.platforms.join(', ')}`];
      if (e.tags.length) facts.push(`tags: ${e.tags.join(', ')}`);
      if (e.list === 'avoid') facts.push(`weight ${e.weight}`, e.detect.length ? `checked automatically (${e.detect.map(describeRule).join(' · ')})` : 'judged by the agent on every proposal');
      if (e.images.length) facts.push(plural(e.images.length, 'image'));
      lines.push(`  ${facts.join(' · ')}`);
      for (const w of res.warnings) lines.push(`  note: ${w}`);
      return ok(lines.join('\n'));
    }
    case 'edit':
    case 'update': {
      const id = args[0] ?? opts.id;
      if (!id) return fail(`${TOOL} taste edit: which entry? (\`${TOOL} taste list\` shows the ids)`);
      let detect = opts.detect;
      if (typeof detect === 'string') {
        try {
          detect = JSON.parse(detect);
        } catch (e) {
          return fail(`${TOOL} taste edit: --detect is not valid JSON (${/** @type {Error} */ (e).message})`);
        }
      }
      if (detect != null && !Array.isArray(detect)) detect = [detect];
      /** @type {string[] | undefined} */
      let platforms;
      if (opts.platforms?.length) {
        const ps = platformSet(opts.platforms);
        if (ps.error) return fail(`${TOOL} taste edit: ${ps.error}`);
        platforms = ps.list;
      }
      if (opts.weight != null && !Number.isFinite(opts.weight)) return fail(`${TOOL} taste edit: --weight must be a number from 1 to 5`);
      const res = writing('edit', () =>
        updateEntry(root, id, {
          scope: opts.scope,
          title: opts.title,
          note: opts.note,
          platforms,
          tags: opts.tags?.flatMap((t) => t.split(',')).map((t) => t.trim()).filter(Boolean),
          weight: opts.weight,
          source: opts.source,
          list: opts.list,
          ...(detect !== undefined ? { detect } : {}),
          addImages: opts.images,
          removeImages: opts.removeImages,
        }),
      );
      if ('code' in res) return res;
      if (!res.ok) return fail(`${TOOL} taste edit: ${res.error}`);
      const e = res.entry;
      const facts = [e.list === 'avoid' ? `avoid (blacklist), weight ${e.weight}` : 'like (whitelist)', `platforms: ${e.platforms.join(', ')}`];
      if (e.tags.length) facts.push(`tags: ${e.tags.join(', ')}`);
      if (e.images.length) facts.push(plural(e.images.length, 'image'));
      return ok([`Updated \`${e.id}\` — ${e.title}`, `  ${displayPath(res.file, root)}`, `  ${facts.join(' · ')}`].join('\n'));
    }
    case 'remove':
    case 'rm':
    case 'delete': {
      const id = args[0] ?? opts.id;
      if (!id) return fail(`${TOOL} taste remove: which entry? (\`${TOOL} taste list\` shows the ids)`);
      const res = writing('remove', () => removeEntry(root, id, { scope: opts.scope }));
      if ('code' in res) return res;
      if (!res.ok) return fail(`${TOOL} taste remove: ${res.error}`);
      return ok(`Removed \`${id}\` (${plural(res.removed.length, 'file')}).`);
    }
    case 'review':
      return tasteReview(root, args[0] ?? opts.id);
    default:
      return fail(`${TOOL} taste: unknown subcommand "${sub}".\n${TASTE_USAGE}`);
  }
}

/**
 * The dictionary manager: a viewer of its own for the personal dictionary, not tied to a project.
 * @param {{port?: number, browser?: boolean}} [opts]
 * @returns {Promise<Result>}
 */
export async function cmdTasteOpen(opts = {}) {
  const root = studioRoot();
  let running;
  let reused = false;
  try {
    fs.mkdirSync(root, { recursive: true });
    running = await findRunning(root);
    reused = Boolean(running);
    if (!running) running = await startDetached(root, { port: opts.port, studio: true });
  } catch (e) {
    return fail(`${TOOL} taste open: ${/** @type {Error} */ (e).message}\nIf this environment does not allow local servers (a sandbox), ask the user to run \`${TOOL} taste open\` in their own terminal.`);
  }
  const url = `${running.url}#/taste`;
  const opened = opts.browser === false ? false : openBrowser(url);
  const lines = [`Taste dictionary ${reused ? 'already open' : 'opened'}: ${url}`];
  lines.push(opened ? 'Opened it in the default browser.' : 'Open that URL in a browser.');
  lines.push(`It manages the personal dictionary (${displayPath(personalDir(), root)}): add, edit and delete entries, drop or paste screenshots.`);
  lines.push(`Chrome extension: load ${path.join(PKG_ROOT, 'extension')} as an unpacked extension, then pair it under "Connect the Chrome extension" on that page.${running.port !== STUDIO_PORT ? ` This runs on port ${running.port}, not ${STUDIO_PORT}: set the port in the extension's options.` : ''}`);
  lines.push(`Stop it with \`${TOOL} taste stop\`. It also exits on its own after 8 hours without a viewer.`);
  return ok(lines.join('\n'));
}

/** @returns {Promise<Result>} */
export async function cmdTasteStop() {
  return ok((await stopServer(studioRoot())) ? 'Taste dictionary manager stopped.' : 'The taste dictionary manager was not running.');
}

/** @param {string} root @param {TasteOpts} opts @returns {Result} */
function tasteBrief(root, opts) {
  const project = loadProject(root);
  const t = project.taste;
  /** @type {Set<string> | null} */
  let platforms = null;
  let label = 'all platforms';
  if (opts.platforms?.length) {
    const ps = platformSet(opts.platforms);
    if (ps.error) return fail(`${TOOL} taste: ${ps.error}`);
    platforms = /** @type {Set<string>} */ (ps.set);
    label = `for ${/** @type {string[]} */ (ps.list).join(' + ')}`;
  } else if (!opts.all && project.hasInventory) {
    platforms = projectPlatforms(project);
    label = `for ${project.app.name || 'this project'} (${[...platforms].filter((x) => x !== 'any').join(' + ')})`;
  }
  const shown = t.entries.filter((e) => !platforms || applies(e, platforms));
  if (opts.json) {
    return ok(
      JSON.stringify(
        {
          limit: t.limit,
          dirs: t.dirs,
          usesPersonal: t.usesPersonal,
          platforms: platforms ? [...platforms] : null,
          entries: shown.map((e) => ({ id: e.id, list: e.list, scope: e.scope, title: e.title, note: e.note, platforms: e.platforms, tags: e.tags, ...(e.list === 'avoid' ? { weight: e.weight, auto: e.detect.length > 0, detect: e.detect.map(describeRule) } : {}), images: e.images.map((i) => i.file), source: e.source, added: e.added, file: e.file })),
          problems: t.problems.map((p) => ({ message: p.message, file: p.file })),
        },
        null,
        2,
      ),
    );
  }
  if (!t.active) {
    const lines = ['No taste dictionary yet.', ''];
    lines.push('It records the looks you want your designs to avoid (a blacklist) and the looks you like (a whitelist), in your own words and with screenshots. Agents read it before designing, and `rifina check` scores every proposal against the blacklist.', '');
    lines.push(TASTE_USAGE, '');
    lines.push(`Personal dictionary: ${displayPath(t.dirs.personal, root)} · add --project to keep an entry in this repository (${displayPath(t.dirs.project, root)}).`);
    for (const p of t.problems) lines.push(`Problem: ${p.message} (${displayPath(p.file, root)})`);
    return ok(lines.join('\n'));
  }
  const lines = [formatBrief(t, { platforms, root, label }), '', '---'];
  const hidden = t.entries.length - shown.length;
  if (hidden) lines.push(`- ${entries(hidden)} for other platforms ${hidden === 1 ? 'is' : 'are'} not shown (\`${TOOL} taste --all\`).`);
  lines.push(`- Dictionaries: ${t.usesPersonal ? `personal ${displayPath(t.dirs.personal, root)}, ` : ''}project ${displayPath(t.dirs.project, root)}.`);
  for (const p of t.problems) lines.push(`- Problem: ${p.message} (${displayPath(p.file, root)})`);
  lines.push(`- How to use it, and how to review a proposal against it: \`${TOOL} guide taste\`.`);
  return ok(lines.join('\n'));
}

/** @param {string} root @param {TasteOpts} opts @returns {Result} */
function tasteList(root, opts) {
  if (opts.json) return tasteBrief(root, { ...opts, all: true });
  const project = loadProject(root);
  const t = project.taste;
  if (!t.active) return tasteBrief(root, opts);
  const platforms = project.hasInventory ? projectPlatforms(project) : null;
  const avoid = t.entries.filter((e) => e.list === 'avoid');
  const like = t.entries.filter((e) => e.list === 'like');
  const width = Math.min(28, Math.max(...t.entries.map((e) => e.id.length)));
  const row = (/** @type {import('./core/taste.mjs').TasteEntry} */ e) => {
    const facts = [e.platforms.join('+')];
    if (e.list === 'avoid') facts.push(e.detect.length ? 'automatic' : 'judged');
    if (e.images.length) facts.push(plural(e.images.length, 'image'));
    if (!e.note) facts.push('no description');
    facts.push(e.scope);
    if (platforms && !applies(e, platforms)) facts.push('not for this project');
    return `  ${e.list === 'avoid' ? `[${e.weight}] ` : ''}${e.id.padEnd(width + (e.list === 'avoid' ? 0 : 4))}  ${e.title}  (${facts.join(' · ')})`;
  };
  const lines = [`Taste dictionary: ${avoid.length} to avoid, ${like.length} liked. A proposal scoring ${t.limit} or more against the blacklist is reworked.`];
  if (avoid.length) lines.push('', 'avoid (blacklist) — [weight]', ...avoid.map(row));
  if (like.length) lines.push('', 'like (whitelist)', ...like.map(row));
  for (const p of t.problems) lines.push('', `Problem: ${p.message} (${displayPath(p.file, root)})`);
  lines.push('', `Details: \`${TOOL} taste show <id>\` · the full text agents read: \`${TOOL} taste\``);
  return ok(lines.join('\n'));
}

/** @param {string} root @param {string} [id] @returns {Result} */
function tasteShow(root, id) {
  const t = loadProject(root).taste;
  if (!id) return fail(`${TOOL} taste show: which entry? (\`${TOOL} taste list\` shows the ids)`);
  const e = t.entries.find((x) => x.id === id);
  if (!e) return fail(`${TOOL} taste show: no entry "${id}"${t.entries.length ? ` (entries: ${t.entries.map((x) => x.id).join(', ')})` : ''}`);
  const lines = [`${e.id} — ${e.list === 'avoid' ? `avoid (blacklist), weight ${e.weight}` : 'like (whitelist)'}, ${e.scope} dictionary`, e.title];
  if (e.note) lines.push('', e.note);
  lines.push('', `platforms: ${e.platforms.join(', ')}`);
  if (e.tags.length) lines.push(`tags: ${e.tags.join(', ')}`);
  if (e.list === 'avoid') lines.push(e.detect.length ? `checked automatically: ${e.detect.map(describeRule).join(' · ')}` : 'judged by the agent on every proposal (no detect rule)');
  for (const img of e.images) lines.push(`image: ${img.file}`);
  if (e.source) lines.push(`source: ${e.source}`);
  if (e.added) lines.push(`added: ${e.added}`);
  lines.push(`file: ${displayPath(e.file, root)}`);
  return ok(lines.join('\n'));
}

/** @param {string} root @param {string} [id] @returns {Result} */
function tasteReview(root, id) {
  const project = loadProject(root);
  const ids = project.proposals.map((p) => p.id);
  if (!id) return fail(`${TOOL} taste review: which proposal? e.g. \`${TOOL} taste review ${ids[0] ?? 'a'}\``);
  const design = project.proposals.find((p) => p.id === id);
  if (!design || !design.loaded) return fail(`${TOOL} taste review: no proposal "${id}" (found: ${ids.join(', ') || 'none'})`);
  if (!project.taste.active) return ok(`There is no taste dictionary, so there is nothing to review. \`${TOOL} taste\` explains how to start one.`);

  const res = startReview(project, design, project.taste);
  const fresh = loadProject(root);
  const t = fresh.proposals.find((p) => p.id === id)?.taste;
  if (!t) return fail(`${TOOL} taste review: proposal "${id}" could not be evaluated; run \`${TOOL} check ${id}\``);
  const platforms = projectPlatforms(fresh);
  const avoid = fresh.taste.entries.filter((e) => e.list === 'avoid' && applies(e, platforms));
  const auto = avoid.filter((e) => e.detect.length);
  const matched = new Map(t.matches.map((m) => [m.id, m]));
  const review = `${design.relDir}/taste-review.json`;

  const lines = [`# Taste review — proposal ${id}${design.name ? ` "${design.name}"` : ''}`, ''];
  lines.push(`Score so far: ${t.score} (a proposal at ${t.limit} or more has to be reworked).`);
  if (res.changed.length) lines.push(`Changed since the last review: ${res.changed.join(', ')} — look at ${res.changed.length === 1 ? 'this screen' : 'these screens'} again.`);

  if (auto.length) {
    lines.push('', `## Checked automatically (${auto.length})`, '');
    for (const e of auto) {
      const m = matched.get(e.id);
      const where = m?.where.map((w) => `${w.screen ? `${w.screen}${w.line ? `:${w.line}` : ''} ` : ''}${w.detail}`).join('; ');
      lines.push(`- [${e.weight}] \`${e.id}\` ${e.title} — ${m ? `MATCH${where ? `: ${where}` : ''}` : 'no match'}`);
    }
    lines.push('', 'A verdict cannot overrule a match here; change the design. If you see one of these traits and the check missed it, add a verdict with "match": true for that id.');
  }

  if (res.toJudge.length) {
    lines.push('', `## For you to judge (${res.toJudge.length})`, '');
    lines.push(`Write your verdicts in ${review}: for each id set "match" to true or false and give the reason in "why". When it matches, list the "screens".`, '');
    const verdicts = res.toJudge.map((e) => ({ e, m: matched.get(e.id), open: t.pending.includes(e.id) }));
    for (const { e, m, open } of verdicts) {
      lines.push(`- [${e.weight}] \`${e.id}\` ${e.title} — ${open ? 'not judged yet' : m ? `you said: MATCH — ${m.why}` : 'you said: no match'}`);
      for (const l of e.note.split('\n').filter(Boolean)) lines.push(`    ${l}`);
      for (const img of e.images) lines.push(`    image: ${img.file}`);
    }
    lines.push('', '## How', '');
    lines.push(`1. Look at the proposal the way the user will: \`${TOOL} shot ${id}\` writes a picture of every screen; without a browser, read the fragments in ${design.relDir}/screens/.`);
    lines.push('2. Compare with each entry: its words say what to look for, its images show it.');
    lines.push('3. Judge what is on the screens, not what you intended. When in doubt, it matches.');
    lines.push(`4. \`${TOOL} check ${id}\``);
  } else {
    lines.push('', `Nothing to judge by hand: every entry that applies is checked automatically. \`${TOOL} check ${id}\` has the result.`);
  }
  return ok(lines.join('\n'));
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
    claude: { dir: path.join('.claude', 'skills'), label: 'Claude Code', invoke: `/${TOOL}` },
    codex: { dir: path.join('.agents', 'skills'), label: 'Codex', invoke: `$${TOOL}` },
  });
  const key = /** @type {'claude' | 'codex'} */ ((agent ?? '').toLowerCase().replace(/^claude-code$/, 'claude'));
  const t = targets[key];
  const verb = opts.uninstall ? 'uninstall' : 'install';
  if (!t) return fail(`${TOOL} ${verb}: choose an agent — \`${TOOL} ${verb} claude\` or \`${TOOL} ${verb} codex\` (add --project for this repository only)`);
  const home = opts.home ?? os.homedir();
  const base = path.join(opts.project ? root : home, t.dir);
  const show = (/** @type {string} */ dir) => (opts.project ? path.relative(root, dir) : dir.replace(home, '~'));
  const dest = path.join(base, TOOL);
  const shown = show(dest);
  const file = path.join(dest, 'SKILL.md');
  const current = readText(file);
  const isOurs = current != null && new RegExp(`^name:\\s*${TOOL}\\s*$`, 'm').test(current);

  // The skill of the versions before 0.5.0, when this tool was called redesign: it runs a command that is gone.
  const legacy = path.join(base, 'redesign');
  const legacyText = readText(path.join(legacy, 'SKILL.md'));
  const legacyOurs = legacyText != null && /^name:\s*redesign\s*$/m.test(legacyText) && /redesign (status|guide)/.test(legacyText);
  const dropLegacy = () => {
    if (!legacyOurs) return [];
    fs.rmSync(legacy, { recursive: true, force: true });
    return [`Removed the skill of the earlier name: ${show(legacy)}`];
  };

  if (opts.uninstall) {
    const gone = dropLegacy();
    if (!exists(dest)) return ok([...gone, `Nothing to remove at ${shown}.`].join('\n'));
    if (!isOurs) return fail(`${TOOL} uninstall: ${shown} does not look like the ${TOOL} skill; not touching it.`);
    fs.rmSync(dest, { recursive: true, force: true });
    return ok([...gone, `Removed ${shown}.`].join('\n'));
  }

  const next = renderSkill(key, { project: opts.project });
  if (next == null) return fail(`${TOOL} install: agent/skill/SKILL.md is missing from the installation`);
  if (exists(dest) && !isOurs && !opts.force) return fail(`${TOOL} install: ${shown} exists but is not the ${TOOL} skill. Move it away or pass --force.`);
  const gone = dropLegacy();
  if (current === next) return ok([...gone, `Already installed and up to date: ${shown}`].join('\n'));
  const updated = isOurs;
  fs.mkdirSync(dest, { recursive: true });
  writeFileAtomic(file, next);
  const lines = [...gone, `${updated ? 'Updated' : 'Installed'} the ${TOOL} skill for ${t.label}: ${shown}`, ''];
  lines.push(`Start a new ${t.label} session in your app's directory and run:  ${t.invoke}`);
  lines.push(`The skill runs the \`${TOOL}\` command (this install: ${pkg().name}@${pkg().version}), so keep it installed.`);
  if (key === 'codex') lines.push(`Optional, tools instead of shell commands:  codex mcp add ${TOOL} -- ${TOOL} mcp`);
  return ok(lines.join('\n'));
}

/** Copy the bundled example to a temp directory so the demo never writes into the package. */
export function prepareDemo() {
  const src = path.join(PKG_ROOT, 'examples', 'tsundoku-ios');
  const dest = path.join(os.tmpdir(), `rifina-demo-${pkg().version}`);
  fs.rmSync(dest, { recursive: true, force: true });
  fs.cpSync(src, dest, { recursive: true });
  return dest;
}
