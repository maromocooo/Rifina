// @ts-check
import { pkg } from '../util.mjs';
import { computeStatus } from './status.mjs';
import { navOwner } from './compose.mjs';
import { applies, describeRule, projectPlatforms } from './taste.mjs';
import { i18nState } from './i18n.mjs';

/** @typedef {import('./project.mjs').Project} Project */
/** @typedef {import('./project.mjs').Design} Design */

/**
 * JSON snapshot the viewer renders from. Paths are relative to the project
 * root; nothing absolute leaves the machine-local server.
 * Pass a project from `localize` for the snapshot in another language.
 * @param {Project} project
 */
export function buildState(project) {
  const designs = [project.current, ...project.proposals].filter((d) => d != null);
  return {
    version: project.version,
    tool: { name: 'redesign', version: pkg().version },
    exists: project.exists,
    hasInventory: project.hasInventory,
    app: project.app,
    brief: project.brief,
    device: project.device,
    features: project.features,
    painPoints: project.painPoints,
    designs: designs.map((d) => designState(/** @type {Design} */ (d))),
    diagnostics: project.diagnostics,
    status: computeStatus(project),
    feedback: project.feedback,
    taste: tasteState(project),
    i18n: i18nState(project),
  };
}

/** The dictionary as the viewer shows it. Images are addressed by scope, list and file name, never by path. */
function tasteState(/** @type {Project} */ project) {
  const t = project.taste;
  const platforms = projectPlatforms(project);
  return {
    active: t.active,
    limit: t.limit,
    limitFrom: t.limitFrom,
    usesPersonal: t.usesPersonal,
    platforms: [...platforms],
    entries: t.entries.map((e) => ({
      id: e.id,
      list: e.list,
      scope: e.scope,
      title: e.title,
      note: e.note,
      platforms: e.platforms,
      tags: e.tags,
      weight: e.weight,
      auto: e.detect.length > 0,
      detect: e.detect.map(describeRule),
      applies: applies(e, platforms),
      source: e.source,
      added: e.added,
      images: e.images.map((i) => ({ name: i.name, url: `/taste/${e.scope}/${e.list}/${encodeURIComponent(i.name)}` })),
    })),
  };
}

/** @param {Design} d */
function designState(d) {
  return {
    id: d.id,
    kind: d.kind,
    name: d.name,
    tagline: d.tagline,
    strategy: d.strategy,
    concept: d.concept,
    addresses: d.addresses,
    tradeoffs: d.tradeoffs,
    theme: { scheme: d.theme.scheme, colors: d.theme.colors, font: d.theme.font, radius: d.theme.radius },
    navigation: d.navigation,
    entry: d.entry,
    loaded: d.loaded,
    screens: d.screens.map((s) => ({
      id: s.id,
      title: s.title,
      kind: s.kind,
      nav: s.nav,
      navOwner: navOwner(d, s.id),
      hasVisual: s.hasVisual,
      summary: s.summary,
      notes: s.notes,
      replaces: s.replaces,
      source: s.source,
      features: s.features,
      hotspots: s.hotspots,
      depth: s.depth,
      rev: s.rev,
    })),
    edges: d.edges,
    featureMap: d.featureMap,
    dropped: d.dropped,
    added: d.added,
    featureNotes: d.featureNotes,
    metrics: d.metrics,
    taste: d.taste,
  };
}
