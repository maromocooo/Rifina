import { h, mount, store } from './dom.js';
import { t, toggleLang } from './i18n.js';
import { FlowView } from './flow.js';
import { renderSide, detailParts, bullet, designLabel, markFeature } from './panels.js';
import { renderCompare } from './compare.js';
import { renderTaste, tasteEditor, resetTaste } from './taste.js';

const SPECIAL_BACK = new Set(['back', 'close', 'dismiss']);

const app = {
  /** @type {any} */ data: null,
  view: 'current',
  /** @type {Record<string, string | null>} */ selected: {},
  /** @type {Record<string, string[]>} */ trail: {},
  /** @type {string | null} */ feature: null,
  /** @type {string | null} */ hoverFeature: null,
  /** @type {string | null} */ pain: null,
  /** @type {Map<string, FlowView>} */ flows: new Map(),
  connected: true,
  // on a phone-width window the side panel covers the canvas, so it starts closed
  sideOpen: store.get('side', !window.matchMedia('(max-width: 900px)').matches),
};

const els = {
  header: h('header', { class: 'top' }),
  side: h('div', { class: 'side-slot' }),
  stage: h('div', { class: 'stage' }),
  detail: h('div', { class: 'detail-slot' }),
};
const main = h('main', { class: 'main' }, els.side, els.stage, els.detail);
document.getElementById('app').append(els.header, main);

const design = (id = app.view) => app.data?.designs.find((d) => d.id === id) ?? null;

// ---- data -----------------------------------------------------------------------

async function load() {
  try {
    const res = await fetch('/api/state', { cache: 'no-store' });
    if (!res.ok) throw new Error(String(res.status));
    app.data = await res.json();
    app.connected = true;
  } catch {
    app.connected = false;
  }
  render();
}

async function post(body) {
  const res = await fetch('/api/feedback', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Redesign': '1' }, body: JSON.stringify(body) });
  if (res.ok) await load();
}

function listen() {
  const es = new EventSource('/api/events');
  const onVersion = (ev) => {
    app.connected = true;
    try {
      if (JSON.parse(ev.data).version !== app.data?.version) load();
      else renderHeader();
    } catch {
      load();
    }
  };
  es.addEventListener('hello', onVersion);
  es.addEventListener('change', onVersion);
  es.onerror = () => {
    if (app.connected) {
      app.connected = false;
      renderHeader();
    }
  };
}

// ---- actions ----------------------------------------------------------------------

const actions = {
  setView(id) {
    app.view = id;
    app.pain = null;
    writeHash();
    render();
  },
  select(id) {
    const cur = app.selected[app.view] ?? null;
    if (id && cur && id !== cur) (app.trail[app.view] ??= []).push(cur);
    if (!id) app.trail[app.view] = [];
    app.selected[app.view] = id;
    writeHash();
    app.flows.get(app.view)?.select(id, { reveal: true });
    renderDetailSlot();
  },
  /** A tap inside the big preview: behave like the prototype would. */
  followHotspot(target) {
    const d = design();
    if (!d || !target) return;
    if (SPECIAL_BACK.has(target)) {
      const prev = (app.trail[app.view] ?? []).pop();
      if (prev) {
        app.selected[app.view] = prev;
        writeHash();
        app.flows.get(app.view)?.select(prev, { reveal: true });
        renderDetailSlot();
      }
      return;
    }
    if (d.screens.some((s) => s.id === target)) actions.select(target);
  },
  goto(viewId, screenId, featureId) {
    app.view = viewId;
    app.pain = null;
    if (screenId !== undefined) app.selected[viewId] = screenId;
    if (featureId !== undefined) app.feature = featureId;
    writeHash();
    render();
    if (screenId) app.flows.get(viewId)?.select(screenId, { reveal: true });
  },
  toggleFeature(id) {
    app.feature = app.feature === id ? null : id;
    app.pain = null;
    renderSideSlot();
    renderDetailSlot();
    applyHighlight();
    const d = design();
    const first = app.feature && d ? (d.featureMap[app.feature] ?? [])[0] : null;
    if (first) app.flows.get(app.view)?.reveal(first);
  },
  hoverFeature(id) {
    if (app.hoverFeature === id) return;
    app.hoverFeature = id;
    applyHighlight();
  },
  togglePain(id) {
    app.pain = app.pain === id ? null : id;
    app.feature = null;
    renderSideSlot();
    applyHighlight();
  },
  /** Change the taste dictionary; resolves to {ok, error?}. */
  async taste(body) {
    try {
      const res = await fetch('/api/taste', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Redesign': '1' }, body: JSON.stringify(body) });
      const out = await res.json().catch(() => ({}));
      if (res.ok) await load();
      return { ok: res.ok, error: out.error };
    } catch {
      return { ok: false };
    }
  },
  /** What the browser extension needs to connect: its folder and the pairing code. */
  async tastePairing() {
    try {
      const res = await fetch('/api/taste/pairing', { headers: { 'X-Redesign': '1' } });
      return res.ok ? await res.json() : null;
    } catch {
      return null;
    }
  },
  refreshTaste() {
    renderStage();
    renderDetailSlot();
  },
  addComment: (designId, screen, text) => post({ action: 'add', design: designId, screen, text }),
  updateComment: (id, action) => post({ action, id }),
  selectProposal: (id) => post({ action: 'select', design: id }),
};

function applyHighlight() {
  const d = design();
  const flow = app.flows.get(app.view);
  const feature = app.hoverFeature ?? app.feature;
  if (d && flow) {
    if (feature) flow.setHighlight(feature, d.featureMap[feature] ?? []);
    else if (app.pain) flow.setHighlight(null, app.data.painPoints.find((p) => p.id === app.pain)?.screens ?? []);
    else flow.setHighlight(null, null);
  }
  const frame = els.detail.querySelector('.preview-frame');
  try {
    if (frame?.contentDocument) markFeature(frame.contentDocument, feature);
  } catch {
    /* preview not ready */
  }
}

// ---- location hash: #/<view>[/<screen>] ------------------------------------------

function writeHash() {
  const s = app.selected[app.view];
  const next = `#/${app.view}${s ? `/${s}` : ''}`;
  if (location.hash !== next) history.replaceState(null, '', next);
}

function readHash() {
  const m = /^#\/([a-z0-9-]+)(?:\/([a-z0-9-]+))?$/.exec(location.hash);
  if (!m) return;
  app.view = m[1];
  if (m[2]) app.selected[m[1]] = m[2];
}

// ---- rendering --------------------------------------------------------------------

function render() {
  const data = app.data;
  if (data) {
    // the dictionary manager (`redesign taste open`) has no project to show
    if (data.studio) app.view = 'taste';
    const ids = new Set(data.designs.map((d) => d.id));
    if (app.view !== 'compare' && app.view !== 'taste' && !ids.has(app.view)) app.view = ids.has('current') ? 'current' : (data.designs[0]?.id ?? 'current');
    if (app.view === 'compare' && data.designs.length < 2) app.view = 'current';
    for (const [id, flow] of app.flows) {
      if (!ids.has(id)) {
        flow.destroy();
        app.flows.delete(id);
      }
    }
    if (app.feature && !data.features.some((f) => f.id === app.feature)) app.feature = null;
  }
  renderHeader();
  renderStage();
  renderSideSlot();
  renderDetailSlot();
  applyHighlight();
}

function renderHeader() {
  const data = app.data;
  const designs = data?.designs ?? [];
  const errors = data?.diagnostics.filter((d) => d.level === 'error').length ?? 0;
  const tab = (id, label, lead, extra) =>
    h('button', { class: ['tab', app.view === id && 'is-active'], attrs: { 'aria-pressed': String(app.view === id) }, onClick: () => actions.setView(id) }, lead, h('span', { class: 'tab-label' }, label), extra);

  mount(
    els.header,
    h(
      'div',
      { class: 'brand' },
      data?.studio ? null : h('button', { class: ['ctl', 'side-toggle', app.sideOpen && 'is-on'], title: t('showPanel'), attrs: { 'aria-label': t('showPanel'), 'aria-pressed': String(app.sideOpen) }, onClick: toggleSide }, h('i', { class: 'icon-panel' })),
      h('span', { class: 'wordmark' }, 'redesign'),
      data?.app?.name ? h('span', { class: 'app-name' }, data.app.name) : null,
    ),
    h(
      'nav',
      { class: 'tabs', attrs: { 'aria-label': 'Designs' } },
      designs.map((d) => {
        const errs = data.diagnostics.filter((x) => x.level === 'error' && (d.kind === 'current' ? ['inventory', 'current', 'project'].includes(x.scope) : x.scope === `proposal:${d.id}`)).length;
        return tab(d.id, designLabel(d), bullet(d), [data.feedback.selected === d.id ? h('span', { class: 'dot is-good', title: t('chosen') }) : null, errs ? h('span', { class: 'dot is-bad', title: t('errors', errs) }) : null]);
      }),
      designs.length > 1 ? tab('compare', t('compare'), h('i', { class: 'icon-compare' })) : null,
      data ? tab('taste', t('taste'), h('i', { class: 'icon-taste' })) : null,
    ),
    h(
      'div',
      { class: 'top-right' },
      errors ? h('span', { class: 'pill is-bad' }, t('errors', errors)) : null,
      h('span', { class: ['live', !app.connected && 'is-off'], title: app.connected ? t('live') : t('offline') }, h('i'), app.connected ? t('live') : t('offline')),
      h('button', { class: 'ctl ctl-text', onClick: () => { toggleLang(); for (const f of app.flows.values()) f.destroy(); app.flows.clear(); els.stage.querySelector('.taste-view')?.remove(); resetTaste(); render(); } }, t('language')),
    ),
  );
  document.title = data?.app?.name ? `${data.app.name} — redesign` : 'redesign';
}

function toggleSide() {
  app.sideOpen = !app.sideOpen;
  store.set('side', app.sideOpen);
  main.classList.toggle('side-closed', !app.sideOpen);
  renderHeader();
}

function renderStage() {
  const data = app.data;
  main.classList.toggle('side-closed', !app.sideOpen);
  // the taste dictionary belongs to the user, not to this project: it shows even before there is an inventory
  if (data && app.view === 'taste') {
    for (const f of app.flows.values()) f.el.hidden = true;
    els.stage.querySelector('.compare, .empty')?.remove();
    main.classList.remove('is-empty');
    main.classList.add('is-compare');
    // the page is one element that updates in place, so typing and scrolling survive a refresh
    const page = renderTaste(app, actions);
    if (page.parentNode !== els.stage) els.stage.append(page);
    return;
  }
  if (!data || !data.hasInventory || data.designs.length === 0) {
    for (const f of app.flows.values()) f.el.remove();
    mount(els.stage, emptyState());
    main.classList.add('is-empty');
    return;
  }
  main.classList.remove('is-empty');
  main.classList.toggle('is-compare', app.view === 'compare');

  if (app.view === 'compare') {
    for (const f of app.flows.values()) f.el.hidden = true;
    els.stage.querySelector('.compare, .empty, .taste-view')?.remove();
    els.stage.append(renderCompare(app, actions));
    return;
  }
  els.stage.querySelector('.compare, .empty, .taste-view')?.remove();
  const d = design();
  let flow = app.flows.get(d.id);
  if (!flow) {
    flow = new FlowView({ onSelect: (id) => actions.select(id) });
    app.flows.set(d.id, flow);
    els.stage.append(flow.el);
  }
  for (const [id, f] of app.flows) f.el.hidden = id !== d.id;
  flow.update(d, data.device);
  // other designs update lazily when shown, but keep already-built ones fresh
  for (const [id, f] of app.flows) {
    if (id === d.id) continue;
    const other = design(id);
    if (other) f.update(other, data.device);
  }
  const sel = app.selected[d.id];
  if (sel && !d.screens.some((s) => s.id === sel)) app.selected[d.id] = null;
  flow.select(app.selected[d.id] ?? null);
}

function emptyState() {
  const data = app.data;
  const next = data?.status?.next ?? [];
  const errors = data?.diagnostics.filter((d) => d.level === 'error') ?? [];
  return h(
    'div',
    { class: 'empty' },
    h('h1', {}, t('emptyTitle')),
    h('p', {}, t('emptyBody')),
    errors.length ? h('ul', { class: 'empty-errors' }, errors.slice(0, 5).map((e) => h('li', {}, e.message))) : null,
    next.length ? h('div', { class: 'empty-next' }, h('h2', {}, t('emptyNext')), h('ol', {}, next.map((n) => h('li', {}, codeSpans(n))))) : null,
  );
}

/** Render `backticked` parts as <code>. */
function codeSpans(text) {
  return text.split(/(`[^`]+`)/).map((part) => (part.startsWith('`') ? h('code', {}, part.slice(1, -1)) : part));
}

function renderSideSlot() {
  if (!app.data?.hasInventory || app.view === 'compare' || app.view === 'taste') return mount(els.side);
  const prev = els.side.querySelector('.side-scroll');
  const scroll = prev?.scrollTop ?? 0;
  const key = els.side.dataset.view;
  mount(els.side, renderSide(app, actions));
  els.side.dataset.view = app.view;
  if (key === app.view) els.side.querySelector('.side-scroll').scrollTop = scroll;
}

/**
 * The preview iframe stays mounted while the screen is unchanged; only the
 * header and the info column are re-rendered. (Moving an iframe in the DOM
 * would reload it, so the preview element is never re-inserted.)
 */
let detailKey = '';
function renderDetailSlot() {
  if (app.data && app.view === 'taste') {
    // the add / edit panel of the dictionary; the same element stays mounted while it is open
    const editor = tasteEditor();
    main.classList.toggle('has-detail', Boolean(editor));
    detailKey = '';
    if (!editor) return mount(els.detail);
    if (els.detail.firstChild !== editor) mount(els.detail, editor);
    return;
  }
  const d = design();
  const id = d ? app.selected[d.id] : null;
  const screen = d?.screens.find((s) => s.id === id);
  main.classList.toggle('has-detail', Boolean(screen) && app.view !== 'compare');
  if (!screen || app.view === 'compare') {
    detailKey = '';
    return mount(els.detail);
  }
  const key = `${d.id}/${screen.id}/${screen.rev}`;
  const parts = detailParts(app, actions);
  const aside = els.detail.querySelector('.detail');
  if (key === detailKey && aside) {
    aside.querySelector('.detail-head').replaceWith(parts.head);
    aside.querySelector('.detail-info').replaceWith(parts.info);
    return;
  }
  mount(els.detail, h('aside', { class: 'detail' }, parts.head, h('div', { class: 'detail-scroll' }, parts.preview, parts.info)));
  detailKey = key;
}

window.addEventListener('hashchange', () => {
  readHash();
  render();
});
window.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && app.selected[app.view] && !/^(TEXTAREA|INPUT)$/.test(document.activeElement?.tagName ?? '')) actions.select(null);
});

// handy when poking at the viewer from the browser console
window.redesign = app;

readHash();
load().then(listen);
