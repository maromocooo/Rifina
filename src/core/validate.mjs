// @ts-check
import { DIR_NAME } from '../util.mjs';
import { SPECIAL_GOTO } from './project.mjs';
import { contrastIssues } from './theme.mjs';
import { kitClasses, kitIcons, closest } from './kit.mjs';
import { displayPath } from './taste.mjs';
import { languageDoubt } from './i18n.mjs';

/** @typedef {import('./project.mjs').Project} Project */
/** @typedef {import('./project.mjs').Design} Design */
/** @typedef {import('./project.mjs').Diag} Diag */

/**
 * Every rule that needs the whole project. Schema-level problems are reported
 * while loading (project.mjs); this is about consistency and coverage.
 * @param {Project} project
 * @param {Diag} diag
 */
export function validateProject(project, diag) {
  if (!project.hasInventory || !project.current) return;
  const current = project.current;
  const invFile = `${DIR_NAME}/inventory.json`;
  const featureIds = new Set(project.features.map((f) => f.id));
  const screenIds = new Set(current.screens.map((s) => s.id));

  // ---- inventory ---------------------------------------------------------------
  for (const s of current.screens) {
    for (const f of s.declaredFeatures) {
      if (!featureIds.has(f)) {
        const hint = closest(f, featureIds);
        diag.error('E_REF', 'inventory', `screen "${s.id}" lists unknown feature "${f}"`, { file: invFile, fix: hint ? `Did you mean "${hint}"?` : 'Add the feature to "features" or remove the reference.' });
      }
    }
    if (!s.source?.file && !s.source?.route) {
      diag.warn('W_SOURCE', 'inventory', `screen "${s.id}" has no "source" (file + symbol or route)`, { file: invFile, fix: 'Point it at the code that implements the screen; the handoff relies on this.' });
    }
    if (!s.hasVisual) {
      diag.warn('W_NO_VISUAL', 'current', `screen "${s.id}" has no wireframe or screenshot`, {
        file: invFile,
        fix: `Reconstruct it as a low-fidelity fragment at ${current.relDir}/screens/${s.id}.html, or set "image" to a screenshot.`,
      });
    }
  }

  for (const f of project.features) {
    if (f.kind === 'ui' && !(current.featureMap[f.id] ?? []).length) {
      diag.error('E_FEATURE_UNPLACED', 'inventory', `feature "${f.id}" (${f.name}) is not on any current screen`, {
        file: invFile,
        fix: `Mark the element that offers it with data-feature="${f.id}" in the screen's wireframe (or list it in that screen's "features"). If it has no UI at all, set its "kind" to "system".`,
      });
    }
    if (f.sources.length === 0) {
      diag.warn('W_SOURCE', 'inventory', `feature "${f.id}" has no "sources"`, { file: invFile, fix: 'Add at least one {"file", "line"} so the implementation can be found later.' });
    }
  }

  for (const p of project.painPoints) {
    for (const sid of p.screens) if (!screenIds.has(sid)) diag.warn('W_REF', 'inventory', `painPoint "${p.id}" refers to unknown screen "${sid}"`, { file: invFile });
    for (const fid of p.features) if (!featureIds.has(fid)) diag.warn('W_REF', 'inventory', `painPoint "${p.id}" refers to unknown feature "${fid}"`, { file: invFile });
  }
  if (project.painPoints.length === 0) {
    diag.warn('W_NO_PAINPOINTS', 'inventory', '"painPoints" is empty', { file: invFile, fix: 'Record the concrete UX problems you found (deep core actions, overloaded screens, inconsistencies). Proposals are judged against them.' });
  }
  for (const ig of project.ignored) {
    if (!ig.reason) diag.warn('W_SCHEMA', 'inventory', `ignored entry "${ig.key}" has no "reason"`, { file: invFile });
  }

  for (const p of project.taste.problems) {
    diag.warn('W_TASTE_ENTRY', 'project', `taste dictionary: ${p.message}`, { file: displayPath(p.file, project.root), fix: 'Fix the entry (format: `redesign guide taste`); until then it is ignored.' });
  }

  // the viewer calls app.language the original and translates from it: it has to be right
  if (!project.translations.source) {
    const named = project.app.language;
    diag.warn('W_LANGUAGE', 'inventory', named ? `app.language "${named}" is not a language code` : 'app.language is missing', {
      file: invFile,
      fix: 'Set "language" in "app" to the code of the language everything here is written in ("ja", "en", "pt-BR", …). The viewer needs it to tell the original from a translation.',
    });
  } else {
    const doubt = languageDoubt(project);
    if (doubt) {
      const other = doubt.looks ? `"${doubt.looks}"` : 'that language';
      diag.warn('W_LANGUAGE', 'inventory', `app.language is "${doubt.source}", but ${doubt.off} of ${doubt.total} descriptions are written in another script${doubt.looks ? ` (they look like "${doubt.looks}")` : ''}`, {
        file: invFile,
        fix: `The viewer treats "${doubt.source}" as the original and offers no translation into it. If the descriptions are to stay as they are, set "app.language" to ${other}; \`redesign translate ${doubt.source}\` then gives the rest. Otherwise rewrite them in "${doubt.source}".`,
      });
    }
  }

  for (const p of project.translations.problems) {
    diag.warn('W_I18N_FILE', 'project', `translations: ${displayPath(p.file, project.root)} — ${p.message}`, { file: displayPath(p.file, project.root), fix: 'Fix the file (format: `redesign guide translate`); until then that language is not shown.' });
  }

  reconcileScan(project, diag);
  checkHtml(current, project, diag);
  if (current.metrics.unreachable.length) {
    diag.warn('W_UNREACHABLE', 'current', `no transition leads to: ${current.metrics.unreachable.join(', ')}`, {
      file: invFile,
      fix: 'A transition was probably missed. Add data-goto on the element that opens each screen, or a "transitions" entry when it opens without a tap.',
    });
  }

  // ---- proposals ---------------------------------------------------------------
  const painIds = new Set(project.painPoints.map((p) => p.id));
  for (const d of project.proposals) {
    if (!d.loaded) continue;
    const scope = d.scope;
    const jsonFile = `${d.relDir}/proposal.json`;

    for (const s of d.screens) {
      if (!s.hasVisual) {
        diag.error('E_SCREEN_FILE', scope, `screen "${s.id}" has no mockup`, { file: jsonFile, fix: `Write ${d.relDir}/screens/${s.id}.html.` });
      }
      for (const r of s.replaces) {
        if (!screenIds.has(r)) {
          const hint = closest(r, screenIds);
          diag.warn('W_REF', scope, `screen "${s.id}": "replaces" names unknown current screen "${r}"`, { file: jsonFile, ...(hint ? { fix: `Did you mean "${hint}"?` } : {}) });
        }
      }
    }
    for (const a of d.added) {
      if (featureIds.has(a.id)) diag.error('E_ID', scope, `features.added: "${a.id}" already exists in the inventory`, { file: jsonFile, fix: 'Existing features need no entry in "added"; just place them.' });
    }
    for (const pid of d.addresses) {
      if (!painIds.has(pid)) diag.warn('W_REF', scope, `"addresses" names unknown painPoint "${pid}"`, { file: jsonFile });
    }

    checkHtml(d, project, diag);

    // coverage: every UI feature is placed or explicitly dropped
    const dropped = new Map(d.dropped.map((x) => [x.id, x.reason]));
    for (const [id, reason] of dropped) {
      const f = project.features.find((x) => x.id === id);
      if (!f) {
        diag.error('E_REF', scope, `features.dropped names unknown feature "${id}"`, { file: jsonFile });
        continue;
      }
      if (!reason) diag.error('E_DROP_REASON', scope, `feature "${id}" is dropped without a reason`, { file: jsonFile, fix: 'State why removing it is acceptable — the user must be able to veto it.' });
      if ((d.featureMap[id] ?? []).length) diag.warn('W_DROP_PLACED', scope, `feature "${id}" is listed as dropped but is still placed on ${d.featureMap[id].join(', ')}`, { file: jsonFile });
      if (f.importance === 'core') diag.warn('W_DROP_CORE', scope, `core feature "${id}" (${f.name}) is dropped`, { file: jsonFile, fix: 'Dropping a core feature needs explicit user approval. Call it out when you present the proposal.' });
    }
    const missing = project.features.filter((f) => f.kind === 'ui' && !(d.featureMap[f.id] ?? []).length && !dropped.has(f.id));
    for (const f of missing) {
      diag.error('E_COVERAGE', scope, `feature "${f.id}" (${f.name}) is not placed on any screen`, {
        file: jsonFile,
        fix: `Add data-feature="${f.id}" to the element that offers it in one of the mockups, or list it under features.dropped with a reason.`,
      });
    }

    if (d.metrics.unreachable.length) {
      diag.error('E_UNREACHABLE', scope, `no path from "${d.entry}" reaches: ${d.metrics.unreachable.join(', ')}`, {
        file: jsonFile,
        fix: 'Add data-goto="<screen id>" on the element that opens each screen (or a "transitions" entry if it opens without a tap), or delete screens that are not needed.',
      });
    }

    for (const c of contrastIssues(d.theme)) {
      diag.warn('W_CONTRAST', scope, `theme contrast is low: ${c.pair} is ${c.ratio}:1 (needs ${c.min}:1)`, { file: jsonFile, fix: 'Adjust the theme colors.' });
    }

    checkTaste(d, diag);

    const twin = [current, ...project.proposals].find((o) => o !== d && o.loaded && sameStructure(o, d));
    if (twin) {
      diag.warn('W_SAME_STRUCTURE', scope, `has the same screens, navigation and transitions as ${twin.kind === 'current' ? 'the current app' : `proposal "${twin.id}"`}`, {
        file: jsonFile,
        fix: 'A proposal should change structure (what lives where, how you get there), not only colors.',
      });
    }
  }
}

/**
 * How close a proposal is to what the user said they do not want to see
 * (the avoid list of their taste dictionary).
 */
function checkTaste(/** @type {Design} */ d, /** @type {Diag} */ diag) {
  const t = d.taste;
  if (!t) return;
  const jsonFile = `${d.relDir}/proposal.json`;
  const where = (/** @type {import('./taste.mjs').TasteMatch} */ m) => {
    const parts = [];
    if (m.where.length) parts.push(`${m.where[0].screen ? `${m.where[0].screen}${m.where[0].line ? `:${m.where[0].line}` : ''} ` : ''}${m.where[0].detail}${m.where.length > 1 ? `, +${m.where.length - 1} more` : ''}`);
    if (m.why) parts.push(`${m.screens.length ? `${m.screens.join(', ')}: ` : ''}${m.why}`);
    return parts.length ? ` (${parts.join(' — ')})` : '';
  };
  const list = t.matches.map((m) => `"${m.title}" [${m.weight}]${where(m)}`).join('; ');

  if (t.pending.length) {
    diag.error('E_TASTE_REVIEW', d.scope, `${t.pending.length} blacklist entr${t.pending.length === 1 ? 'y has' : 'ies have'} not been judged for this proposal: ${t.pending.join(', ')}`, {
      file: t.reviewFile,
      fix: `Run \`redesign taste review ${d.id}\`, compare each entry with the mockups, and set its "match" to true or false with a "why" in ${t.reviewFile}. \`redesign guide taste\` explains how.`,
    });
  }
  if (t.score >= t.limit) {
    diag.error('E_TASTE', d.scope, `too close to the user's blacklist — score ${t.score}, limit ${t.limit}: ${list}`, {
      file: jsonFile,
      fix: 'Rework the design until these no longer apply: change the screens named here, or rethink the direction if the idea itself is the problem. Do not edit the dictionary or flip a verdict to get past this.',
    });
  } else if (t.matches.length) {
    diag.warn('W_TASTE', d.scope, `resembles the user's blacklist — score ${t.score} of ${t.limit}: ${list}`, { file: jsonFile, fix: 'Remove these traits where you can; the user asked not to see them.' });
  }
  if (t.stale.length && !t.pending.length) {
    diag.warn('W_TASTE_STALE', d.scope, `screens changed since the taste review: ${t.stale.join(', ')}`, {
      file: t.reviewFile,
      fix: `Look at them again against the blacklist, update the verdicts if anything changed, then run \`redesign taste review ${d.id}\` to record the new revisions.`,
    });
  }
  for (const p of t.problems) diag.warn('W_TASTE_REVIEW', d.scope, p, { file: t.reviewFile });
  for (const id of t.unknownInspiredBy) {
    diag.warn('W_REF', d.scope, `"inspiredBy" names "${id}", which is not in the like list of the taste dictionary`, { file: jsonFile, fix: 'Use an id shown by `redesign taste`, or remove it.' });
  }
}

/** Every high-likelihood scan candidate must be a screen, a component, or ignored. */
function reconcileScan(/** @type {Project} */ project, /** @type {Diag} */ diag) {
  if (!project.scan || !project.current) return;
  const accounted = new Set([...project.components, ...project.ignored.map((i) => i.key)]);
  const sourceFiles = new Set();
  for (const s of project.current.screens) {
    const src = s.source;
    if (!src) continue;
    if (typeof src.symbol === 'string') accounted.add(src.symbol);
    if (Array.isArray(src.symbols)) for (const x of src.symbols) if (typeof x === 'string') accounted.add(x);
    if (typeof src.route === 'string') accounted.add(src.route);
    if (typeof src.file === 'string') sourceFiles.add(src.file);
  }
  const isAccounted = (/** @type {import('../scan/index.mjs').Candidate} */ c) => accounted.has(c.key) || (c.route != null && sourceFiles.has(c.file));
  const describe = (/** @type {import('../scan/index.mjs').Candidate[]} */ list) =>
    list.slice(0, 25).map((c) => `${c.key} (${c.file}:${c.line})`).join(', ') + (list.length > 25 ? `, … +${list.length - 25} more` : '');

  const high = project.scan.candidates.filter((c) => c.likelihood === 'high' && !isAccounted(c));
  const medium = project.scan.candidates.filter((c) => c.likelihood === 'medium' && !isAccounted(c));
  const file = `${DIR_NAME}/inventory.json`;
  if (high.length) {
    diag.error('E_SCAN_UNACCOUNTED', 'inventory', `${high.length} screen candidate${high.length === 1 ? '' : 's'} from the scan ${high.length === 1 ? 'is' : 'are'} missing from the inventory: ${describe(high)}`, {
      file,
      fix: 'Read each one. If it is a screen, add it to "screens" with source.symbol (or source.route). If it is a reusable part, add its name to "components". If it should be left out, add {"symbol", "reason"} to "ignored".',
    });
  }
  if (medium.length) {
    diag.warn('W_SCAN_UNACCOUNTED', 'inventory', `possible screens / navigation containers not accounted for: ${describe(medium)}`, {
      file,
      fix: 'Add each to "screens", "components" (navigation containers go here) or "ignored".',
    });
  }
}

/** Annotation and lint checks on a design's fragments. */
function checkHtml(/** @type {Design} */ design, /** @type {Project} */ project, /** @type {Diag} */ diag) {
  const ids = new Set(design.screens.map((s) => s.id));
  const featureIds = new Set([...project.features.map((f) => f.id), ...design.added.map((a) => a.id)]);
  const known = kitClasses();
  const icons = new Set(kitIcons());

  for (const s of design.screens) {
    if (!s.html || !s.file) continue;
    const file = s.file;
    for (const a of s.html.annotated) {
      if (a.goto != null && !SPECIAL_GOTO.has(a.goto) && !ids.has(a.goto)) {
        const hint = closest(a.goto, ids);
        diag.error('E_GOTO', design.scope, `screen "${s.id}": data-goto="${a.goto}" is not a screen id`, {
          file,
          line: a.line,
          fix: hint ? `Did you mean "${hint}"?` : `Use one of: ${[...ids].join(', ')} — or back / close / external.`,
        });
      }
      for (const f of a.features) {
        if (!featureIds.has(f)) {
          const hint = closest(f, featureIds);
          diag.error('E_FEATURE_ID', design.scope, `screen "${s.id}": data-feature="${f}" is not a feature id`, {
            file,
            line: a.line,
            fix: hint ? `Did you mean "${hint}"?` : design.kind === 'proposal' ? 'Use an id from inventory.json, or declare a new feature under features.added in proposal.json.' : 'Use an id from "features" in inventory.json.',
          });
        }
      }
    }

    const unsafe = s.html.issues.filter((i) => i.kind === 'script' || i.kind === 'handler' || i.kind === 'iframe');
    if (unsafe.length) {
      diag.warn('W_UNSAFE_MARKUP', design.scope, `screen "${s.id}": ${[...new Set(unsafe.map((i) => i.detail))].join(', ')} will not run — mockups are static`, {
        file,
        line: unsafe[0].line,
        fix: 'Remove scripts, event handlers and embedded frames. Use data-goto for navigation.',
      });
    }
    const external = s.html.issues.filter((i) => i.kind === 'external');
    if (external.length) {
      diag.warn('W_EXTERNAL', design.scope, `screen "${s.id}": remote resources are blocked (${external[0].detail})`, {
        file,
        line: external[0].line,
        fix: 'Use the kit placeholders (.rd-img, .rd-avatar, .rd-map, .rd-chart), inline SVG, or a file inside the design directory.',
      });
    }
    if (s.html.issues.some((i) => i.kind === 'document')) {
      diag.warn('W_DOCUMENT', design.scope, `screen "${s.id}" is a full HTML document; only its <body> and <style> are used`, { file, fix: 'Write a fragment: just the elements inside the screen.' });
    }

    if (known.size) {
      const unknown = s.html.classes.filter((c) => /^rd-/.test(c) && !known.has(c));
      if (unknown.length) {
        const parts = unknown.slice(0, 8).map((c) => {
          const hint = c.startsWith('rd-i-') ? closest(c.slice(5), icons) : closest(c, known);
          return hint ? `${c} (did you mean ${c.startsWith('rd-i-') ? 'rd-i-' : ''}${hint}?)` : c;
        });
        diag.warn('W_KIT_CLASS', design.scope, `screen "${s.id}": not in the kit: ${parts.join(', ')}${unknown.length > 8 ? ` … +${unknown.length - 8}` : ''}`, {
          file,
          fix: 'Run `redesign kit` for the available classes and icons. Custom classes are fine but must not use the rd- prefix.',
        });
      }
    }
  }
}

/** Same screen ids, same navigation, same edges → the "proposal" changed nothing structural. */
function sameStructure(/** @type {Design} */ a, /** @type {Design} */ b) {
  const sig = (/** @type {Design} */ d) =>
    JSON.stringify([
      d.screens.map((s) => `${s.id}:${s.kind}`).sort(),
      d.navigation.items.map((i) => i.screen),
      d.edges.map((e) => `${e.from}>${e.to}`).sort(),
    ]);
  return a.screens.length > 0 && sig(a) === sig(b);
}
