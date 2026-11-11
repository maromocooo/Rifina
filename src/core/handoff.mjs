// @ts-check
import { DIR_NAME } from '../util.mjs';

/** @typedef {import('./project.mjs').Project} Project */
/** @typedef {import('./project.mjs').Design} Design */

/**
 * Implementation brief for a chosen proposal: what each new screen must host,
 * where that code lives today, and what must not be lost.
 * @param {Project} project
 * @param {Design} design
 */
export function buildHandoff(project, design) {
  const current = project.current;
  /** @type {string[]} */
  const out = [];
  const feature = (/** @type {string} */ id) => project.features.find((f) => f.id === id);
  const curScreen = (/** @type {string} */ id) => current?.screens.find((s) => s.id === id);
  const src = (/** @type {{file?: string, symbol?: string, route?: string, line?: number} | null | undefined} */ s) =>
    s?.file ? `\`${s.file}${s.line ? `:${s.line}` : ''}\`${s.symbol ? ` › \`${s.symbol}\`` : ''}${s.route ? ` (${s.route})` : ''}` : s?.route ? `route \`${s.route}\`` : 'source unknown';
  const fsrc = (/** @type {import('./project.mjs').Feature} */ f) =>
    f.sources.length ? f.sources.map((s) => `\`${s.file}${s.line ? `:${s.line}` : ''}\``).join(', ') : 'source unknown';

  out.push(`# Handoff — proposal ${design.id.toUpperCase()}: ${design.name}`, '');
  if (design.tagline) out.push(`> ${design.tagline}`, '');
  if (design.concept) out.push(design.concept, '');
  out.push(`App: **${project.app.name}** (${[project.app.platform, project.app.stack].filter(Boolean).join(', ') || 'platform not recorded'}), device preset \`${project.device.id}\`.`, '');

  // ---- summary of structural change
  out.push('## What changes', '');
  if (current) {
    const navLine = (/** @type {Design} */ d) => (d.navigation.items.length ? `${d.navigation.type}: ${d.navigation.items.map((i) => i.label).join(' / ')}` : 'no global navigation');
    out.push(`- Navigation: ${navLine(current)} → **${navLine(design)}**`);
    out.push(`- Screens: ${current.metrics.screens} → **${design.metrics.screens}**`);
    if (current.metrics.coreAvgTaps != null && design.metrics.coreAvgTaps != null) {
      out.push(`- Average taps to reach a core feature: ${current.metrics.coreAvgTaps} → **${design.metrics.coreAvgTaps}**`);
    }
  }
  if (design.addresses.length) {
    out.push('- Problems this addresses:');
    for (const id of design.addresses) {
      const p = project.painPoints.find((x) => x.id === id);
      out.push(`  - ${p ? `${p.title}${p.detail ? ` — ${p.detail}` : ''}` : id}`);
    }
  }
  if (design.tradeoffs.length) {
    out.push('- Accepted trade-offs:');
    for (const t of design.tradeoffs) out.push(`  - ${t}`);
  }
  out.push('');

  // ---- tokens
  out.push('## Design tokens', '', '| token | value |', '| --- | --- |');
  for (const [k, v] of Object.entries(design.theme.colors)) out.push(`| color.${k} | \`${v}\` |`);
  out.push(`| font | ${design.theme.font} |`, `| corner radius | ${design.theme.radius}px |`, `| density | ${design.theme.density} |`, `| scheme | ${design.theme.scheme} |`, '');
  out.push('Map these to the platform\'s own mechanism (asset-catalog colors / a theme object / CSS variables). The mockups are reference renderings, not code to port.', '');

  // ---- screens
  out.push('## Screens to build', '');
  const ordered = [...design.screens].sort((a, b) => (a.depth ?? 99) - (b.depth ?? 99));
  for (const s of ordered) {
    const tags = [s.kind !== 'screen' ? s.kind : null, design.navigation.items.some((i) => i.screen === s.id) ? 'navigation item' : null, s.id === design.entry ? 'entry' : null].filter(Boolean);
    out.push(`### ${s.title} \`${s.id}\`${tags.length ? ` — ${tags.join(', ')}` : ''}`, '');
    if (s.file) out.push(`- Mockup: \`${s.file}\``);
    if (s.replaces.length) {
      out.push(`- Takes over from: ${s.replaces.map((r) => { const c = curScreen(r); return c ? `${c.title} (${src(c.source)})` : r; }).join('; ')}`);
    } else out.push('- New screen (does not replace an existing one)');
    if (s.features.length) {
      out.push('- Must host:');
      for (const fid of s.features) {
        const f = feature(fid);
        const added = design.added.find((a) => a.id === fid);
        if (f) {
          const was = (current?.featureMap[fid] ?? []).map((id) => curScreen(id)?.title ?? id);
          out.push(`  - **${f.name}** \`${fid}\` — today: ${was.length ? was.join(', ') : 'n/a'}; code: ${fsrc(f)}${design.featureNotes[fid] ? `; note: ${design.featureNotes[fid]}` : ''}`);
        } else if (added) out.push(`  - **${added.name}** \`${fid}\` — NEW: ${added.description || 'see proposal'}`);
      }
    }
    const outgoing = design.edges.filter((e) => e.from === s.id);
    if (outgoing.length) {
      out.push(`- Leads to: ${outgoing.map((e) => `${design.screens.find((x) => x.id === e.to)?.title ?? e.to} (${e.type}${e.label ? `, "${e.label}"` : ''})`).join('; ')}`);
    }
    if (s.notes) out.push(`- Notes: ${s.notes}`);
    out.push('');
  }

  // ---- current screens that disappear
  if (current) {
    const replaced = new Set(design.screens.flatMap((s) => s.replaces));
    const gone = current.screens.filter((s) => !replaced.has(s.id));
    if (gone.length) {
      out.push('## Current screens with no direct successor', '');
      out.push('Their features have been re-homed (see "Must host" above). Remove these only after the new homes work.', '');
      for (const s of gone) {
        const moved = s.features.map((fid) => {
          const to = (design.featureMap[fid] ?? []).map((id) => design.screens.find((x) => x.id === id)?.title ?? id);
          return `${feature(fid)?.name ?? fid} → ${to.length ? to.join(', ') : design.dropped.some((d) => d.id === fid) ? 'dropped' : 'NOT PLACED'}`;
        });
        out.push(`- **${s.title}** (${src(s.source)})${moved.length ? `: ${moved.join('; ')}` : ''}`);
      }
      out.push('');
    }
  }

  if (design.dropped.length) {
    out.push('## Features removed by this proposal — confirm with the user before deleting code', '');
    for (const d of design.dropped) out.push(`- **${feature(d.id)?.name ?? d.id}** \`${d.id}\` — ${d.reason || 'no reason given'}`);
    out.push('');
  }
  if (design.added.length) {
    out.push('## New features introduced', '');
    for (const a of design.added) out.push(`- **${a.name}** \`${a.id}\` — ${a.description}`);
    out.push('');
  }
  const system = project.features.filter((f) => f.kind === 'system');
  if (system.length) {
    out.push('## System-level features that must keep working', '');
    for (const f of system) out.push(`- **${f.name}** \`${f.id}\` — ${f.description || ''} (code: ${fsrc(f)})`);
    out.push('');
  }

  out.push('## Suggested order', '');
  out.push('1. Create a branch. Do not delete existing screens until their replacement is reachable.');
  out.push('2. Theme tokens first, then the navigation shell, then screens from the entry outward (the order above).');
  out.push('3. Re-home logic by moving or reusing the existing views and view models listed under "code:" — do not rewrite working behavior.');
  out.push('4. After each screen, build and run; check off its "Must host" list against the running app.');
  out.push(`5. When done, every feature in ${DIR_NAME}/inventory.json must be reachable, or listed above as removed and confirmed.`, '');
  return out.join('\n');
}
