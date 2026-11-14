// @ts-check
import fs from 'node:fs';
import path from 'node:path';
import { readText } from '../util.mjs';
import { bodyOf, sanitizeFragment, escapeHtml, mapText } from './html.mjs';
import { themeCss } from './theme.mjs';

/** @typedef {import('./project.mjs').Project} Project */
/** @typedef {import('./project.mjs').Design} Design */
/** @typedef {import('./project.mjs').Screen} Screen */

/**
 * Content-Security-Policy for rendered screens: static markup and styles only.
 * No scripts, no network, no forms — whatever a fragment contains.
 */
export const SCREEN_CSP = [
  "default-src 'none'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "base-uri 'self'",
  "form-action 'none'",
  "frame-ancestors 'self'",
].join('; ');

/**
 * The nav item a screen belongs to: itself, or the nearest item that leads to it.
 * @param {Design} design
 * @param {string} screenId
 */
export function navOwner(design, screenId) {
  const items = design.navigation.items.map((i) => i.screen);
  if (items.includes(screenId)) return screenId;
  let best = null;
  let bestDepth = Infinity;
  for (const start of items) {
    const depth = new Map([[start, 0]]);
    const queue = [start];
    while (queue.length) {
      const cur = /** @type {string} */ (queue.shift());
      for (const e of design.edges) {
        if (e.from !== cur || depth.has(e.to) || items.includes(e.to)) continue;
        depth.set(e.to, /** @type {number} */ (depth.get(cur)) + 1);
        queue.push(e.to);
      }
    }
    const d = depth.get(screenId);
    if (d != null && d < bestDepth) {
      bestDepth = d;
      best = start;
    }
  }
  return best;
}

/**
 * Full HTML document for one screen: device chrome + global navigation +
 * the agent-written fragment, styled by the kit and the design's theme.
 * Pass a project from `localize` to get the screen in another language.
 * @param {Project} project
 * @param {Design} design
 * @param {Screen} screen
 * @param {{kitBase?: string, fileBase?: string, inlineCss?: string | null}} [opts]
 */
export function composeScreen(project, design, screen, opts = {}) {
  const kitBase = opts.kitBase ?? '/_kit';
  const fileBase = opts.fileBase ?? '/file';
  const device = project.device;
  const phone = device.frame === 'phone';

  let inner;
  const fragment = screen.file ? readText(path.join(project.root, screen.file), 512 * 1024) : null;
  if (fragment != null && fragment.trim() !== '') {
    inner = sanitizeFragment(bodyOf(fragment));
    // a translated view of the project: the words change, the markup does not
    const i18n = project.i18n;
    if (i18n) inner = mapText(inner, (text) => i18n.tr(text, `${design.id}/${screen.id}`));
    if (!/class\s*=\s*["'][^"']*\brd-body\b/.test(inner)) inner = `<main class="rd-body">${inner}</main>`;
  } else if (screen.image) {
    inner = `<img class="rd-shot" alt="" src="${escapeHtml(`${fileBase}/${screen.image}`)}">`;
  } else {
    const names = screen.features.map((id) => project.features.find((f) => f.id === id)?.name ?? id);
    inner = `<div class="rd-missing"><div><b>${escapeHtml(screen.title)}</b>${names.length ? escapeHtml(names.join(' / ')) : 'No mockup yet'}</div></div>`;
  }

  const classes = ['rd-doc', `rd-os-${device.os}`, `rd-frame-${device.frame}`, `rd-kind-${screen.kind}`, `rd-scheme-${design.theme.scheme}`];
  const size = screen.size;
  /** @type {string[]} */
  const parts = [];
  if (phone) {
    parts.push('<div class="rd-statusbar"><span>9:41</span><span class="rd-statusbar-icons"><i class="rd-sb-signal"></i><i class="rd-sb-battery"></i></span></div>');
  }

  const nav = design.navigation;
  const active = screen.nav ? navOwner(design, screen.id) : null;
  const item = (/** @type {string} */ cls, /** @type {{screen: string, label: string, icon: string}} */ it) =>
    `<a class="${cls}${it.screen === active ? ' is-active' : ''}" data-goto="${escapeHtml(it.screen)}">${it.icon ? `<i class="rd-i rd-i-${escapeHtml(it.icon)}"></i>` : ''}<span>${escapeHtml(it.label)}</span></a>`;

  if (screen.kind === 'sheet') {
    const sizeCls = size === 'medium' ? ' is-medium' : size === 'small' ? ' is-small' : '';
    parts.push('<div class="rd-underlay"></div>', `<div class="rd-sheet-panel${sizeCls}"><div class="rd-grabber"></div><div class="rd-screen">${inner}</div></div>`);
  } else if (screen.kind === 'dialog') {
    parts.push('<div class="rd-underlay"></div>', `<div class="rd-dialog-panel"><div class="rd-screen">${inner}</div></div>`);
  } else if (screen.nav && nav.type === 'sidebar') {
    classes.push('rd-nav-sidebar');
    parts.push(`<aside class="rd-sidenav"><b class="rd-brand">${escapeHtml(project.app.name ?? '')}</b>${nav.items.map((it) => item('rd-sidenav-item', it)).join('')}</aside>`, `<div class="rd-screen">${inner}</div>`);
  } else if (screen.nav && nav.type === 'topbar') {
    classes.push('rd-nav-topbar');
    parts.push(`<header class="rd-topnav"><b class="rd-brand">${escapeHtml(project.app.name ?? '')}</b>${nav.items.map((it) => item('rd-topnav-item', it)).join('')}</header>`, `<div class="rd-screen">${inner}</div>`);
  } else {
    parts.push(`<div class="rd-screen">${inner}</div>`);
    if (screen.nav && nav.type === 'tabs') {
      classes.push('rd-nav-tabs');
      parts.push(`<nav class="rd-tabs">${nav.items.map((it) => item('rd-tab', it)).join('')}</nav>`);
    }
  }
  if (phone) parts.push('<div class="rd-homebar"></div>');

  // optional extra stylesheet next to the design
  let extra = '';
  if (design.theme.css) {
    const abs = path.resolve(design.dir, design.theme.css);
    const relToProject = path.relative(project.dir, abs);
    if (!relToProject.startsWith('..') && !path.isAbsolute(relToProject) && fs.existsSync(abs)) {
      extra = opts.inlineCss != null ? `<style>${readText(abs) ?? ''}</style>` : `<link rel="stylesheet" href="${fileBase}/${escapeHtml(path.relative(project.root, abs).split(path.sep).join('/'))}?v=${screen.rev}">`;
    }
  }
  const kit = opts.inlineCss != null ? `<style>${opts.inlineCss}</style>` : `<link rel="stylesheet" href="${kitBase}/kit.css"><link rel="stylesheet" href="${kitBase}/icons.css">`;
  const lang = project.i18n?.lang ?? (project.app.language || 'en');

  return `<!doctype html>
<html lang="${escapeHtml(lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=${device.width}">
<title>${escapeHtml(screen.title)}</title>
<base href="${fileBase}/${escapeHtml(design.relDir)}/">
${kit}
<style>${themeCss(design.theme)}</style>
${extra}
</head>
<body class="${classes.join(' ')}" data-screen="${escapeHtml(screen.id)}" data-design="${escapeHtml(design.id)}">
${parts.join('\n')}
</body>
</html>
`;
}
