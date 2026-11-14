// @ts-check
import path from 'node:path';
import { c, DIR_NAME, TOOL, plural } from '../util.mjs';
import { languageName, progress } from './i18n.mjs';

/** @typedef {import('./project.mjs').Project} Project */
/** @typedef {import('./project.mjs').Design} Design */
/** @typedef {import('./project.mjs').Diagnostic} Diagnostic */

/**
 * @typedef {object} Status
 * @property {'start'|'inventory'|'inventory-fix'|'proposals'|'proposals-fix'|'feedback'|'selected'|'review'} phase
 * @property {string[]} next        ordered instructions for the agent
 * @property {{errors: number, warnings: number}} counts
 * @property {{done: number, target: number, broken: string[]}} proposals
 * @property {number} openFeedback
 * @property {{lang: string, done: number, total: number, missing: number}[]} translations   languages with strings left to translate
 */

const isInventoryScope = (/** @type {string} */ s) => s === 'inventory' || s === 'current' || s === 'project';

/** @param {Project} project @param {string} scope */
export function errorsIn(project, scope) {
  return project.diagnostics.filter((d) => d.level === 'error' && d.scope === scope);
}

/** First unused proposal id: a, b, c, … */
export function nextProposalId(/** @type {Project} */ project) {
  const used = new Set(project.proposals.map((p) => p.id));
  for (const ch of 'abcdefghijklmnopqrstuvwxyz') if (!used.has(ch)) return ch;
  return `p${used.size + 1}`;
}

/**
 * Where the project stands and what the agent should do next.
 * @param {Project} project
 * @returns {Status}
 */
export function computeStatus(project) {
  const st = mainStatus(project);
  if (!project.hasInventory) return st;
  st.translations = project.translations.catalogs.map((cat) => ({ lang: cat.lang, ...progress(project, cat) })).filter((x) => x.missing > 0);
  if (st.translations.length) {
    const say = (/** @type {typeof st.translations} */ some) => some.map((x) => `${languageName(x.lang)} — \`${TOOL} translate ${x.lang}\` (${x.missing} of ${plural(x.total, 'string')} to go)`).join('; ');
    const list = say(st.translations);
    // translating text that is about to change is wasted work: it waits for the design, and for open comments
    if (st.phase === 'review' || st.phase === 'selected') {
      // a language nobody has started on was asked for; one that is partly there has fallen behind the content
      const asked = st.translations.filter((x) => x.done === 0);
      const behind = st.translations.filter((x) => x.done > 0);
      if (behind.length) st.next.unshift(`The content changed after it was translated. Bring the translation up to date: ${say(behind)}.`);
      if (asked.length) st.next.unshift(`The user wants the content in another language: ${say(asked)}. \`${TOOL} guide translate\` says how.`);
    } else if (st.phase === 'feedback') st.next.push(`Afterwards, bring the translations up to date: ${list}.`);
    else st.next.push(`Once the proposals are complete, translate the content: ${list}.`);
  }
  return st;
}

/** @param {Project} project @returns {Status} */
function mainStatus(project) {
  const errors = project.diagnostics.filter((d) => d.level === 'error').length;
  const warnings = project.diagnostics.filter((d) => d.level === 'warning').length;
  const target = project.brief.proposalCount;
  const broken = project.proposals.filter((p) => errorsIn(project, p.scope).length > 0).map((p) => p.id);
  const done = project.proposals.length - broken.length;
  const open = project.feedback.items.filter((/** @type {any} */ i) => i && i.status !== 'done').length;
  /** @type {Status} */
  const st = { phase: 'start', next: [], counts: { errors, warnings }, proposals: { done, target, broken }, openFeedback: open, translations: [] };

  if (!project.hasInventory) {
    const invBroken = project.diagnostics.some((d) => d.scope === 'inventory' && d.level === 'error');
    if (invBroken) {
      st.phase = 'inventory-fix';
      st.next.push(`Fix ${DIR_NAME}/inventory.json (see the error above), then run \`${TOOL} check\`.`);
    } else if (!project.scan) {
      st.phase = 'start';
      st.next.push(`Run \`${TOOL} scan\` to list screen candidates and navigation hints.`);
      st.next.push(`Then run \`${TOOL} guide inventory\` and follow it to write ${DIR_NAME}/inventory.json.`);
    } else {
      st.phase = 'inventory';
      st.next.push(`Run \`${TOOL} guide inventory\` and follow it to write ${DIR_NAME}/inventory.json and the current-screen wireframes.`);
    }
    return st;
  }

  const invErrors = project.diagnostics.filter((d) => d.level === 'error' && isInventoryScope(d.scope)).length;
  if (invErrors) {
    st.phase = 'inventory-fix';
    st.next.push(`Fix the ${plural(invErrors, 'inventory error')} listed by \`${TOOL} check inventory\`, then check again.`);
    st.next.push(`Format reference: \`${TOOL} guide format\`.`);
    return st;
  }

  if (broken.length) {
    st.phase = 'proposals-fix';
    for (const id of broken) {
      const errs = errorsIn(project, `proposal:${id}`);
      // taste comes last: there is no point judging the look of a proposal that is still incomplete
      if (errs.every((e) => e.code === 'E_TASTE_REVIEW')) {
        st.next.push(`Review proposal "${id}" against the user's taste dictionary: \`${TOOL} taste review ${id}\` (how: \`${TOOL} guide taste\`).`);
      } else if (errs.every((e) => e.code === 'E_TASTE' || e.code === 'E_TASTE_REVIEW')) {
        st.next.push(`Rework proposal "${id}": it is too close to the user's blacklist. \`${TOOL} check ${id}\` names what matches, \`${TOOL} guide taste\` says how to rework and review again.`);
      } else st.next.push(`Fix proposal "${id}": \`${TOOL} check ${id}\` lists ${plural(errs.length, 'error')}.`);
    }
    return st;
  }

  if (open > 0) {
    st.phase = 'feedback';
    st.next.push(`The user left ${plural(open, 'comment')} in the viewer. Run \`${TOOL} feedback\` and \`${TOOL} guide iterate\`.`);
    return st;
  }

  if (done < target) {
    st.phase = 'proposals';
    const id = nextProposalId(project);
    st.next.push(`${done} of ${target} proposals are complete. Run \`${TOOL} guide proposal\` and create proposal "${id}" in ${DIR_NAME}/proposals/${id}/.`);
    if (project.taste.active) st.next.push(`The user keeps a taste dictionary. Read it with \`${TOOL} taste\` before you design.`);
    if (done === 0) st.next.push(`Tip: \`${TOOL} open\` now, so the user can watch proposals appear.`);
    return st;
  }

  if (project.feedback.selected && project.proposals.some((p) => p.id === project.feedback.selected)) {
    st.phase = 'selected';
    st.next.push(`The user chose proposal "${project.feedback.selected}". When they ask you to build it: \`${TOOL} guide apply\`, then \`${TOOL} handoff ${project.feedback.selected}\`.`);
    return st;
  }

  st.phase = 'review';
  st.next.push(`All ${target} proposals are valid. Run \`${TOOL} open\` and tell the user the URL.`);
  st.next.push('Then summarize each proposal in two lines and ask which direction to take or what to change.');
  return st;
}

const mark = (/** @type {boolean} */ ok) => (ok ? c.green('✔') : c.red('✖'));

/** @param {Project} project */
export function formatStatus(project) {
  const st = computeStatus(project);
  /** @type {string[]} */
  const out = [];
  out.push(c.bold(`${TOOL} status — ${project.app.name || project.scan?.app?.name || path.basename(project.root)}`));
  const scan = project.scan;
  out.push(`  scan       ${scan ? `${mark(true)} ${scan.stacks.map((s) => s.id).join(', ') || 'no stack detected'} · ${scan.candidates.filter((x) => x.likelihood === 'high').length} screen candidates` : c.dim('— not run')}`);
  if (project.hasInventory && project.current) {
    const invErrors = project.diagnostics.filter((d) => d.level === 'error' && isInventoryScope(d.scope)).length;
    const core = project.features.filter((f) => f.importance === 'core').length;
    out.push(`  inventory  ${mark(invErrors === 0)} ${plural(project.features.length, 'feature')} (${core} core) · ${plural(project.current.screens.length, 'screen')} · ${plural(project.painPoints.length, 'pain point')}${invErrors ? c.red(` · ${plural(invErrors, 'error')}`) : ''}`);
  } else out.push(`  inventory  ${c.dim('— not written')}`);
  const props = project.proposals.map((p) => {
    const errs = errorsIn(project, p.scope).length;
    return `${p.id} ${mark(errs === 0)}${p.name ? ` ${p.name}` : ''}${errs ? c.red(` (${plural(errs, 'error')})`) : ''}`;
  });
  out.push(`  proposals  ${st.proposals.done} of ${st.proposals.target}${props.length ? `   ${props.join(' · ')}` : ''}`);
  if (project.taste.active) {
    const avoid = project.taste.entries.filter((e) => e.list === 'avoid').length;
    out.push(`  taste      ${avoid} to avoid · ${project.taste.entries.length - avoid} liked · a proposal scoring ${project.taste.limit}+ against the blacklist is reworked`);
  }
  if (st.openFeedback || project.feedback.selected) {
    out.push(`  feedback   ${st.openFeedback ? `${plural(st.openFeedback, 'open comment')}` : 'no open comments'}${project.feedback.selected ? ` · selected: ${project.feedback.selected}` : ''}`);
  }
  const langs = project.translations;
  if (project.hasInventory && langs.catalogs.length) {
    const parts = langs.catalogs.map((cat) => {
      const p = progress(project, cat);
      return `${cat.lang} ${p.missing ? `${p.done}/${p.total}` : mark(true)}${cat.requested && p.done === 0 ? ' (asked for in the viewer)' : ''}`;
    });
    out.push(`  languages  ${langs.source ? `${langs.source} (as written) · ` : ''}${parts.join(' · ')}`);
  }
  out.push('', c.bold('NEXT'));
  st.next.forEach((n, i) => out.push(`  ${i + 1}. ${n}`));
  return out.join('\n');
}

/**
 * Diagnostics grouped by scope, with fixes. `only` narrows to "inventory" or a proposal id.
 * @param {Project} project
 * @param {{only?: string | null, quiet?: boolean}} [opts]
 * @returns {{text: string, errors: number, warnings: number}}
 */
export function formatCheck(project, opts = {}) {
  /** @type {string[]} */
  const out = [];
  const want = (/** @type {string} */ scope) => {
    if (!opts.only) return true;
    if (opts.only === 'inventory' || opts.only === 'current') return isInventoryScope(scope);
    return scope === `proposal:${opts.only}`;
  };

  if (!project.hasInventory && !project.diagnostics.length) {
    return { text: `${TOOL} check: nothing to check yet — ${DIR_NAME}/inventory.json does not exist.\n\n${formatStatus(project)}`, errors: 0, warnings: 0 };
  }
  if (opts.only && opts.only !== 'inventory' && opts.only !== 'current' && !project.proposals.some((p) => p.id === opts.only)) {
    return { text: `${TOOL} check: no proposal "${opts.only}" (found: ${project.proposals.map((p) => p.id).join(', ') || 'none'})`, errors: 1, warnings: 0 };
  }

  /** @type {{scope: string, title: string, summary: string}[]} */
  const groups = [];
  if (project.current) {
    const cur = project.current;
    const wire = cur.screens.filter((s) => s.hasVisual).length;
    groups.push({
      scope: 'inventory',
      title: 'inventory',
      summary: `${plural(project.features.length, 'feature')} · ${plural(cur.screens.length, 'screen')} (${wire} with visuals) · ${plural(cur.edges.length, 'transition')} · ${plural(project.painPoints.length, 'pain point')}`,
    });
  } else groups.push({ scope: 'inventory', title: 'inventory', summary: 'not loaded' });
  for (const p of project.proposals) {
    const m = p.metrics;
    groups.push({
      scope: p.scope,
      title: `proposal ${p.id}`,
      summary: p.loaded ? `${p.name || '(unnamed)'} — ${plural(m.screens, 'screen')} · ${plural(m.transitions, 'transition')} · features ${m.placed}/${m.total} placed${p.dropped.length ? `, ${p.dropped.length} dropped` : ''}${m.coreAvgTaps != null ? ` · core features in ${m.coreAvgTaps} taps avg` : ''}${p.taste?.considered ? ` · blacklist ${p.taste.score}/${p.taste.limit}` : ''}` : 'could not be loaded',
    });
  }

  let errors = 0;
  let warnings = 0;
  for (const g of groups) {
    if (!want(g.scope)) continue;
    const items = project.diagnostics.filter((d) => (g.scope === 'inventory' ? isInventoryScope(d.scope) : d.scope === g.scope));
    const errs = items.filter((d) => d.level === 'error');
    const warns = items.filter((d) => d.level === 'warning');
    errors += errs.length;
    warnings += warns.length;
    out.push(`${mark(errs.length === 0)} ${c.bold(g.title)}  ${g.summary}`);
    for (const d of opts.quiet ? errs : items) out.push(...formatDiagnostic(d));
  }

  out.push('');
  if (errors === 0) {
    out.push(c.green(`No errors${warnings ? ` (${plural(warnings, 'warning')})` : ''}.`));
  } else {
    out.push(c.red(`${plural(errors, 'error')}${warnings ? `, ${plural(warnings, 'warning')}` : ''}. Fix the errors and run \`${TOOL} check${opts.only ? ` ${opts.only}` : ''}\` again.`));
  }
  if (!opts.only) {
    const st = computeStatus(project);
    out.push('', c.bold('NEXT'));
    st.next.forEach((n, i) => out.push(`  ${i + 1}. ${n}`));
  }
  return { text: out.join('\n'), errors, warnings };
}

/** @param {Diagnostic} d */
function formatDiagnostic(d) {
  const sym = d.level === 'error' ? c.red('✖') : d.level === 'warning' ? c.yellow('!') : c.dim('·');
  const where = d.file ? c.dim(`  ${d.file}${d.line ? `:${d.line}` : ''}`) : '';
  const lines = [`    ${sym} ${c.dim(d.code)}  ${d.message}${where}`];
  if (d.fix) lines.push(`        ${c.cyan('fix:')} ${d.fix}`);
  return lines;
}
