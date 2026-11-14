import { h, mount, store } from './dom.js';
import { t, getLang, setLang, langName, langNameHere, sentence, sameLang, uiLocale, LOCALES } from './i18n.js';
import { FlowView } from './flow.js';
import { renderSide, detailParts, bullet, designLabel, markFeature, fitStats } from './panels.js';
import { renderCompare, comparePane, cellIsOpen } from './compare.js';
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
  // the comparison's pane: what it shows, the cell it was opened from, and the way back
  /** @type {any} */ cmp: null,
  /** @type {string | null} */ cmpRoot: null,
  /** @type {any[]} */ cmpTrail: [],
  langOpen: false,
  /** @type {string | null} the language whose translation bar the user closed */ barClosed: null,
};

const els = {
  header: h('header', { class: 'top' }),
  bar: h('div', { class: 'trbar', hidden: true }),
  side: h('div', { class: 'side-slot' }),
  stage: h('div', { class: 'stage' }),
  detail: h('div', { class: 'detail-slot' }),
  menu: h('div', { class: 'menu', hidden: true, attrs: { role: 'menu' } }),
};
const main = h('main', { class: 'main' }, els.side, els.stage, els.detail);
document.getElementById('app').append(els.header, els.bar, main, els.menu);

const design = (id = app.view) => app.data?.designs.find((d) => d.id === id) ?? null;

/** The language the project's content is shown in: a translation, or the language it was written in. */
const contentLang = () => app.data?.i18n?.lang ?? app.data?.i18n?.source ?? uiLocale();

// ---- data -----------------------------------------------------------------------

async function load() {
  try {
    const res = await fetch(`/api/state?lang=${encodeURIComponent(getLang())}`, { cache: 'no-store' });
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
  /** Show one screen of one design, wherever the user is: in the flow, or in the comparison's pane. */
  openScreen(designId, screenId) {
    if (app.view === 'compare') actions.cmpOpen({ kind: 'screen', design: designId, screen: screenId });
    else if (app.view === designId) actions.select(screenId);
    else actions.goto(designId, screenId);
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
  /**
   * Open something in the pane beside the comparison. `root` is the key of the
   * table cell it was opened from: a fresh start, with no way back. `replace`
   * swaps what is shown without adding a step back.
   */
  cmpOpen(target, opts = {}) {
    if (opts.root) {
      app.cmpRoot = opts.root;
      app.cmpTrail = [];
    } else if (app.cmp && !opts.replace) app.cmpTrail.push(app.cmp);
    app.cmp = target;
    markCompareCell();
    renderDetailSlot();
    applyHighlight();
  },
  cmpBack() {
    app.cmp = app.cmpTrail.pop() ?? null;
    if (!app.cmp) app.cmpRoot = null;
    markCompareCell();
    renderDetailSlot();
    applyHighlight();
  },
  cmpClose() {
    const key = app.cmpRoot;
    const wasBoard = main.classList.contains('is-board');
    app.cmp = null;
    app.cmpRoot = null;
    app.cmpTrail = [];
    markCompareCell();
    renderDetailSlot();
    // give the keyboard back to the cell the pane was opened from
    const cell = key ? els.stage.querySelector(`[data-key="${CSS.escape(key)}"]`) : null;
    cell?.focus({ preventScroll: true });
    // the table is back where it was before the board; the feature looked at last may be elsewhere in it
    if (wasBoard) cell?.scrollIntoView({ block: 'nearest' });
  },
  /** Address of a rendered screen, in the language the content is shown in. */
  screenUrl(d, screen) {
    const lang = app.data?.i18n?.lang;
    return `/screen/${encodeURIComponent(d.id)}/${encodeURIComponent(screen.id)}?v=${screen.rev}${lang ? `&lang=${encodeURIComponent(lang)}` : ''}`;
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
  /** Ask for the content in a language ('request'), or take that back ('cancel'). The agent does the translating. */
  async translate(action, lang) {
    try {
      const res = await fetch('/api/translate', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Redesign': '1' }, body: JSON.stringify({ action, lang }) });
      if (res.ok) await load();
      return res.ok;
    } catch {
      return false;
    }
  },
  addComment: (designId, screen, text) => post({ action: 'add', design: designId, screen, text }),
  updateComment: (id, action) => post({ action, id }),
  selectProposal: (id) => post({ action: 'select', design: id }),
};

/** The feature to outline in the previews right now. */
const highlighted = () => app.hoverFeature ?? (app.view === 'compare' ? (app.cmp?.feature ?? null) : app.feature);

function applyHighlight() {
  const d = design();
  const flow = app.flows.get(app.view);
  const feature = highlighted();
  if (d && flow) {
    if (feature) flow.setHighlight(feature, d.featureMap[feature] ?? []);
    else if (app.pain) flow.setHighlight(null, app.data.painPoints.find((p) => p.id === app.pain)?.screens ?? []);
    else flow.setHighlight(null, null);
  }
  // one preview beside the flow or the table, or one per design when a feature is laid out across them
  for (const frame of els.detail.querySelectorAll('.preview-frame')) {
    try {
      if (frame.contentDocument) markFeature(frame.contentDocument, feature);
    } catch {
      /* preview not ready */
    }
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

// ---- languages ------------------------------------------------------------------------

/**
 * Where the content stands in the language the user picked: nothing to say
 * (it is written in that language, or fully translated), not translated at
 * all, asked for but not started, or partly done.
 */
function translation() {
  const d = app.data;
  if (!d || d.studio || !d.hasInventory || !d.i18n) return null;
  const { source, catalogs, total } = d.i18n;
  const lang = getLang();
  if (sameLang(lang, source)) return null;
  const cat = catalogs.find((c) => c.lang === lang) ?? catalogs.find((c) => sameLang(c.lang, lang));
  // without knowing what the content is written in, there is nothing sensible to offer
  if (!cat) return source ? { kind: 'none', lang } : null;
  if (cat.done >= total) return null;
  return { kind: cat.done ? 'partial' : 'waiting', lang: cat.lang, done: cat.done, total };
}

/** Languages for the menu: the viewer's own, then any other the project is written in or translated into. */
function menuLanguages() {
  const codes = LOCALES.map((l) => l.code);
  const add = (code) => {
    if (code && !codes.some((c) => sameLang(c, code))) codes.push(code);
  };
  const i18n = app.data?.i18n;
  add(i18n?.source);
  for (const c of i18n?.catalogs ?? []) add(c.lang);
  if (!codes.includes(getLang())) add(getLang());
  return codes;
}

/** "Original", "Translated" or how far along, for one language of the menu. */
function contentStatus(code) {
  const d = app.data;
  if (!d || d.studio || !d.hasInventory || !d.i18n) return null;
  const { source, catalogs, total } = d.i18n;
  if (sameLang(code, source)) return t('langOriginal');
  const cat = catalogs.find((c) => c.lang === code) ?? catalogs.find((c) => sameLang(c.lang, code));
  if (!cat || !total) return null;
  return cat.done >= total ? t('langTranslated') : `${Math.floor((cat.done / total) * 100)}%`;
}

function chooseLanguage(code) {
  closeMenu(true);
  if (code === getLang()) return;
  setLang(code);
  app.barClosed = null;
  // every label is rebuilt in the new language, and the screens are fetched again in it
  for (const f of app.flows.values()) f.destroy();
  app.flows.clear();
  els.stage.querySelector('.taste-view')?.remove();
  resetTaste();
  detailKey = '';
  mount(els.side);
  mount(els.detail);
  main.classList.remove('has-detail');
  renderHeader();
  renderBar();
  load();
}

function renderMenu() {
  els.menu.hidden = !app.langOpen;
  if (!app.langOpen) return;
  const current = getLang();
  const focused = els.menu.contains(document.activeElement) ? document.activeElement.dataset.code : null;
  els.menu.setAttribute('aria-label', t('language'));
  mount(
    els.menu,
    menuLanguages().map((code) => {
      const on = code === current;
      const status = contentStatus(code);
      return h(
        'button',
        { class: ['menu-item', on && 'is-current'], dataset: { code }, attrs: { role: 'menuitemradio', 'aria-checked': String(on), lang: code }, onClick: () => chooseLanguage(code) },
        h('span', { class: 'menu-check', attrs: { 'aria-hidden': 'true' } }),
        h('span', { class: 'menu-label' }, langName(code)),
        status ? h('span', { class: 'menu-status', attrs: { lang: getLang() } }, status) : null,
      );
    }),
    app.data && !app.data.studio ? h('p', { class: 'menu-note' }, codeSpans(t('langMore'))) : null,
  );
  if (focused) els.menu.querySelector(`[data-code="${CSS.escape(focused)}"]`)?.focus();
}

function openMenu() {
  app.langOpen = true;
  renderHeader();
  renderMenu();
  (els.menu.querySelector('.is-current') ?? els.menu.querySelector('.menu-item'))?.focus();
}

function closeMenu(refocus) {
  if (!app.langOpen) return;
  app.langOpen = false;
  renderMenu();
  renderHeader();
  if (refocus) els.header.querySelector('.lang-btn')?.focus();
}

els.menu.addEventListener('keydown', (ev) => {
  const items = [...els.menu.querySelectorAll('.menu-item')];
  const at = items.indexOf(document.activeElement);
  const go = (i) => items[(i + items.length) % items.length]?.focus();
  if (ev.key === 'ArrowDown') go(at + 1);
  else if (ev.key === 'ArrowUp') go(at - 1);
  else if (ev.key === 'Home') go(0);
  else if (ev.key === 'End') go(items.length - 1);
  else if (ev.key === 'Escape') closeMenu(true);
  else if (ev.key === 'Tab') return closeMenu(false);
  else return;
  ev.preventDefault();
  ev.stopPropagation();
});
document.addEventListener('pointerdown', (ev) => {
  if (app.langOpen && !els.menu.contains(ev.target) && !ev.target.closest?.('.lang-btn')) closeMenu(false);
});

/** The strip under the header that says where a translation stands, and how to get one. */
function renderBar() {
  const st = translation();
  if (!st || app.barClosed === st.lang) {
    els.bar.hidden = true;
    return mount(els.bar);
  }
  const name = langNameHere(st.lang);
  const copy = h('button', { class: 'btn' }, t('trCopy'));
  const prompt = t('promptTranslate', name, st.lang);
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(prompt);
      copy.textContent = t('copied');
      setTimeout(() => (copy.textContent = t('trCopy')), 1600);
    } catch {
      // no clipboard access: show the words, selected, so they can be copied by hand
      const code = h('code', { class: 'trbar-prompt' }, prompt);
      copy.replaceWith(code);
      const range = document.createRange();
      range.selectNodeContents(code);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
    }
  });
  const close = h('button', { class: 'ctl', title: t('close'), attrs: { 'aria-label': t('close') }, onClick: () => ((app.barClosed = st.lang), renderBar()) }, '×');
  let text;
  let controls;
  if (st.kind === 'none') {
    text = t('trNone', name);
    const ask = h('button', { class: 'btn is-accent' }, t('trRequest'));
    ask.addEventListener('click', async () => {
      ask.disabled = true;
      if (!(await actions.translate('request', st.lang))) ask.disabled = false;
    });
    controls = [ask];
  } else if (st.kind === 'waiting') {
    text = t('trWaiting', name);
    controls = [copy, h('button', { class: 'link', onClick: () => actions.translate('cancel', st.lang) }, t('trCancel'))];
  } else {
    text = t('trPartial', name, st.done, st.total);
    controls = [copy];
  }
  els.bar.hidden = false;
  mount(
    els.bar,
    st.kind === 'partial' ? h('span', { class: 'trbar-meter', attrs: { 'aria-hidden': 'true' } }, h('i', { style: { width: `${Math.max(3, Math.round((st.done / st.total) * 100))}%` } })) : null,
    h('p', { class: 'trbar-text', attrs: { role: 'status' } }, sentence(text)),
    h('div', { class: 'trbar-actions' }, controls),
    close,
  );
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
  // the panels mostly hold the project's words; the dictionary page and the empty state hold the viewer's
  const lang = data?.hasInventory && app.view !== 'taste' ? contentLang() : uiLocale();
  for (const el of [els.side, els.stage, els.detail]) el.lang = lang;
  renderHeader();
  renderBar();
  renderMenu();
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
      data?.app?.name ? h('span', { class: 'app-name', attrs: { lang: contentLang() } }, data.app.name) : null,
    ),
    h(
      'nav',
      { class: 'tabs', attrs: { 'aria-label': 'Designs', lang: contentLang() } },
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
      // the language in use, by its own name; the list of the others opens from it
      h(
        'button',
        { class: ['ctl', 'ctl-text', 'lang-btn', app.langOpen && 'is-on'], attrs: { 'aria-haspopup': 'menu', 'aria-expanded': String(app.langOpen), 'aria-label': `${t('language')}: ${langName(getLang())}` }, onClick: () => (app.langOpen ? closeMenu(false) : openMenu()) },
        h('i', { class: 'icon-globe' }),
        h('span', { class: 'lang-name' }, langName(getLang())),
        h('i', { class: 'icon-caret' }),
      ),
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
    els.stage.querySelector('.empty, .taste-view')?.remove();
    // the table is rebuilt, but it stays scrolled to where the reader was
    const old = els.stage.querySelector('.compare');
    const next = renderCompare(app, actions);
    if (old) {
      const { scrollLeft, scrollTop } = old;
      old.replaceWith(next);
      next.scrollLeft = scrollLeft;
      next.scrollTop = scrollTop;
    } else els.stage.append(next);
    return;
  }
  els.stage.querySelector('.compare, .empty, .taste-view')?.remove();
  const d = design();
  let flow = app.flows.get(d.id);
  if (!flow) {
    flow = new FlowView({ onSelect: (id) => actions.select(id), src: actions.screenUrl });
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

/** Mark the comparison cell the pane was opened from, without rebuilding the table. */
function markCompareCell() {
  for (const el of els.stage.querySelectorAll('.compare [data-key]')) {
    const on = cellIsOpen(app, el.dataset.key);
    el.classList.toggle('is-active', on);
    el.setAttribute('aria-pressed', String(on));
  }
}

/**
 * While one feature is laid out across the designs (the board), the table
 * beside it is only its list of features, with the one on show kept in
 * sight. Afterwards the table is scrolled to where it was.
 */
let tableScroll = null;
let boardFeature = null;
function setBoardMode(on) {
  const table = els.stage.querySelector('.compare');
  const changed = main.classList.contains('is-board') !== on;
  if (changed) {
    if (on && table) tableScroll = { left: table.scrollLeft, top: table.scrollTop };
    main.classList.toggle('is-board', on);
    if (!on && table && tableScroll) {
      table.scrollLeft = tableScroll.left;
      table.scrollTop = tableScroll.top;
    }
    if (!on) tableScroll = null;
  }
  // The row that is open is brought into sight when the list takes the table's place or gives it back, and
  // in the list each time another feature is shown. Not otherwise: the reader may have scrolled away from it.
  const feature = on ? (app.cmp?.feature ?? null) : null;
  if (changed || feature !== boardFeature) {
    const cell = on ? table?.querySelector(`[data-key="${CSS.escape(`f:${feature}`)}"]`) : table?.querySelector('.cmp-cell.is-active');
    cell?.scrollIntoView({ block: 'nearest' });
  }
  boardFeature = feature;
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
  fitStats(els.side);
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

  /** @type {{key: string, parts?: any, el?: HTMLElement} | null} */
  let pane = null;
  if (app.data?.hasInventory && app.view === 'compare') {
    pane = comparePane(app, actions);
    if (app.cmp && !pane) {
      // what the pane showed is gone (a screen was removed, a proposal deleted)
      app.cmp = null;
      app.cmpRoot = null;
      app.cmpTrail = [];
      markCompareCell();
    }
  } else {
    const d = design();
    const id = d ? app.selected[d.id] : null;
    const screen = d?.screens.find((s) => s.id === id);
    if (d && screen) {
      pane = {
        key: `flow/${d.id}/${screen.id}/${screen.rev}`,
        parts: detailParts(app, actions, {
          design: d,
          screen,
          feature: app.feature,
          highlight: highlighted,
          src: actions.screenUrl,
          onSelect: actions.select,
          onGoto: (designId, screenId) => actions.goto(designId, screenId),
          onFeature: actions.toggleFeature,
          onHover: actions.hoverFeature,
          onFollow: actions.followHotspot,
          onClose: () => actions.select(null),
        }),
      };
    }
  }

  main.classList.toggle('has-detail', Boolean(pane));
  setBoardMode(Boolean(pane?.wide));
  if (!pane) {
    detailKey = '';
    return mount(els.detail);
  }
  const aside = els.detail.querySelector('.detail');
  const same = pane.key === detailKey && aside;
  if (pane.parts) {
    if (same) {
      aside.querySelector('.detail-head').replaceWith(pane.parts.head);
      aside.querySelector('.detail-info').replaceWith(pane.parts.info);
    } else mount(els.detail, h('aside', { class: 'detail' }, pane.parts.head, h('div', { class: 'detail-scroll' }, pane.parts.preview, pane.parts.info)));
  } else if (pane.el.parentNode !== els.detail) {
    // (the board is one element that updates itself in place: once it is here there is nothing to do)
    // a pane without a preview is rebuilt whole; it stays scrolled where it was
    const scroll = same ? (aside.querySelector('.detail-scroll')?.scrollTop ?? 0) : 0;
    mount(els.detail, pane.el);
    fitStats(els.detail);
    const body = els.detail.querySelector('.detail-scroll');
    if (body) body.scrollTop = scroll;
  }
  detailKey = pane.key;
}

window.addEventListener('hashchange', () => {
  readHash();
  render();
});
window.addEventListener('keydown', (ev) => {
  if (ev.key !== 'Escape' || /^(TEXTAREA|INPUT|SELECT)$/.test(document.activeElement?.tagName ?? '')) return;
  if (app.langOpen) closeMenu(true);
  else if (app.view === 'compare') {
    if (app.cmp) actions.cmpClose();
  } else if (app.selected[app.view]) actions.select(null);
});

// handy when poking at the viewer from the browser console
window.redesign = app;

readHash();
load().then(listen);
