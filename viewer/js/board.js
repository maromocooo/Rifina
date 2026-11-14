import { h, mount } from './dom.js';
import { t } from './i18n.js';
import { bullet, designLabel, markFeature, revealMarked } from './panels.js';
import { featureRows, loaded, tapsTo } from './features.js';

/** Below this the words in a phone mockup stop being readable; the board scrolls instead. */
const MIN_SCALE = 0.42;

/**
 * The board that is on the page. It is one element that is updated in place:
 * a mockup that is already loaded stays loaded when the state refreshes, and
 * when the next feature lives on the same screen.
 * @type {any}
 */
let board = null;
/** The screen a column shows when a design has the feature in several places: "feature/design" → screen id. */
const picked = new Map();

function build(designs, device, key) {
  const head = h('header', { class: 'detail-head board-head' });
  const top = h('div', { class: 'board-top' });
  const cols = h('div', { class: ['board-cols', `is-${device.frame}`], style: { '--dw': device.width, '--dh': device.height, '--col-min': `${Math.max(150, Math.round(device.width * 0.42))}px` } });
  const foot = h('div', { class: 'board-foot' });
  const body = h('div', { class: 'detail-scroll board-body' }, top, cols, foot);
  const slots = new Map();
  for (const d of designs) {
    const slot = { head: h('div', { class: 'board-col-head' }), tabs: h('div', { class: 'board-tabs' }), stage: h('div', { class: 'board-stage' }), note: h('div', { class: 'board-note' }), shot: null, frame: null, button: null, src: '' };
    slot.el = h('section', { class: 'board-col' }, slot.head, slot.tabs, slot.stage, slot.note);
    slots.set(d.id, slot);
    cols.append(slot.el);
  }
  const b = { key, el: h('aside', { class: 'detail board' }, head, body), head, top, cols, foot, body, slots, device, feature: null };
  new ResizeObserver(() => fit(b)).observe(body);
  return b;
}

/**
 * Size the mockups to their columns. When every design is in one row they
 * also fit the height that is left, so they can be compared without scrolling.
 */
function fit(b) {
  const stages = [...b.slots.values()].map((slot) => slot.stage);
  const width = stages[0]?.clientWidth;
  if (!width) return;
  const { width: dw, height: dh, frame } = b.device;
  const bezel = frame === 'phone' || frame === 'tablet' ? 14 : 4;
  let scale = Math.min(1, (width - bezel) / dw);
  if (stages.every((el) => el.offsetTop === stages[0].offsetTop)) {
    const room = b.body.clientHeight - stages[0].offsetTop - bezel - 22;
    scale = Math.min(scale, Math.max(MIN_SCALE, room / dh));
  }
  b.cols.style.setProperty('--s', String(Math.round(scale * 1000) / 1000));
}

/** A design that has the feature on many screens scrolls its chips: when the board comes up, the screen that is shown is in sight. */
function showPicked(b) {
  for (const slot of b.slots.values()) {
    const box = slot.tabs.querySelector('.board-chips');
    const on = box?.querySelector('.is-active');
    if (!on || box.scrollHeight <= box.clientHeight) continue;
    if (on.offsetTop < box.scrollTop) box.scrollTop = on.offsetTop;
    else if (on.offsetTop + on.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = on.offsetTop + on.offsetHeight - box.clientHeight;
  }
}

/** Outline the feature in a mockup that has loaded, and bring it into view inside the mockup. */
function mark(frame, feature) {
  let doc;
  try {
    doc = frame.contentDocument;
  } catch {
    return;
  }
  if (!doc?.body) return;
  markFeature(doc, feature);
  revealMarked(doc);
}

/**
 * One feature across the designs, side by side: for the current app and for
 * every proposal, the screen that has it, with the feature outlined. A design
 * that does not have it says so, and why when that is known.
 * @returns {{key: string, el: HTMLElement, wide: true} | null}
 */
export function featureBoard(app, actions, c) {
  const { data } = app;
  const designs = loaded(data);
  const rows = featureRows(data);
  const at = rows.findIndex((r) => r.id === c.feature);
  if (at < 0 || !designs.length) return null;
  const row = rows[at];
  const current = designs.find((d) => d.kind === 'current');
  const device = data.device;
  const key = `${designs.map((d) => d.id).join(' ')} ${device.width}x${device.height} ${device.frame}`;
  if (board?.key !== key) board = build(designs, device, key);
  const b = board;
  const fresh = b.feature !== row.id;
  // closed, or behind a screen that was opened from it, the board is off the page and has lost its scroll positions
  const back = !b.el.isConnected;
  b.feature = row.id;

  // ---- header: the feature, and the way to the ones before and after it in the list
  const step = (dir) => {
    const next = rows[at + dir];
    if (!next) return;
    actions.cmpOpen({ kind: 'feature', feature: next.id }, { root: `f:${next.id}` });
    // the button that was pressed has been rebuilt with the header: the keyboard goes back to it
    (board?.head.querySelector(`[data-step="${dir}"]:not(:disabled)`) ?? board?.head.querySelector('[data-step]:not(:disabled)'))?.focus();
  };
  const tags = [
    row.importance === 'core' ? h('span', { class: 'tag is-core' }, t('core')) : row.importance === 'rare' ? h('span', { class: 'tag' }, t('rare')) : null,
    row.kind === 'system' ? h('span', { class: 'tag' }, t('system')) : null,
    row.added ? h('span', { class: 'tag is-new' }, t('added')) : null,
    row.group ? h('span', {}, row.group) : null,
  ].filter(Boolean);
  mount(
    b.head,
    app.cmpTrail.length ? h('button', { class: 'ctl', title: t('back'), attrs: { 'aria-label': t('back') }, onClick: actions.cmpBack }, '‹') : null,
    h('div', { class: 'detail-title' }, h('h2', {}, row.name), tags.length ? h('p', { class: 'detail-sub' }, tags) : null),
    h(
      'div',
      { class: 'board-step' },
      h('button', { class: 'ctl', title: t('prevFeature'), disabled: at === 0, dataset: { step: '-1' }, attrs: { 'aria-label': t('prevFeature') }, onClick: () => step(-1) }, '↑'),
      h('button', { class: 'ctl', title: t('nextFeature'), disabled: at === rows.length - 1, dataset: { step: '1' }, attrs: { 'aria-label': t('nextFeature') }, onClick: () => step(1) }, '↓'),
    ),
    h('button', { class: 'ctl', title: t('close'), attrs: { 'aria-label': t('close') }, onClick: actions.cmpClose }, '×'),
  );
  mount(b.top, row.description ? h('p', { class: 'detail-text' }, row.description) : null, row.notes ? h('p', { class: 'board-remark' }, row.notes) : null);
  b.top.hidden = !row.description && !row.notes;

  // ---- one column per design
  const adders = row.added?.map((id) => id.toUpperCase()).join(', ');
  for (const d of designs) {
    const slot = b.slots.get(d.id);
    const screens = d.featureMap[row.id] ?? [];
    const pickKey = `${row.id}/${d.id}`;
    // the first screen is the one nearest to launch
    const shown = screens.includes(picked.get(pickKey)) ? picked.get(pickKey) : screens[0];
    const screen = shown ? d.screens.find((s) => s.id === shown) : null;
    const dropped = d.dropped.find((x) => x.id === row.id);
    slot.el.classList.toggle('is-focus', c.design === d.id);
    slot.el.classList.toggle('is-none', !screen);

    let right = null;
    if (screen) {
      const taps = tapsTo(d, row.id);
      const base = current && d !== current ? tapsTo(current, row.id) : null;
      const cls = taps == null || base == null || taps === base ? '' : taps < base ? 'is-better' : 'is-worse';
      // in words here ("on launch", "2 taps"): a bare number has no column heading to explain it
      right = h('span', { class: `taps ${cls}` }, taps == null ? t('unreachable') : t('taps', taps));
    }
    mount(slot.head, h('div', { class: 'board-design' }, bullet(d), h('span', { class: 'board-design-name', title: designLabel(d) }, designLabel(d))), right);

    // the screen it is on: a name, or a choice when the design has the feature in several places
    const open = screen ? () => actions.cmpOpen({ kind: 'screen', design: d.id, screen: screen.id, feature: row.id }) : null;
    // the chips are rebuilt: a long row of them keeps the place it was scrolled to
    const chipsAt = fresh || back ? 0 : (slot.tabs.querySelector('.board-chips')?.scrollTop ?? 0);
    mount(
      slot.tabs,
      screens.length > 1
        ? h(
            'div',
            { class: 'board-chips' },
            screens.map((id) =>
              h(
                'button',
                {
                  class: ['chip', id === shown && 'is-active'],
                  attrs: { 'aria-pressed': String(id === shown) },
                  onClick: () => {
                    picked.set(pickKey, id);
                    actions.cmpOpen(c, { replace: true });
                  },
                },
                d.screens.find((s) => s.id === id)?.title ?? id,
              ),
            ),
          )
        : screen
          ? h('span', { class: 'board-screen' }, screen.title)
          : null,
      open ? h('button', { class: 'link board-link', onClick: open }, t('open')) : null,
    );
    if (chipsAt) slot.tabs.querySelector('.board-chips')?.scrollTo(0, chipsAt);

    if (screen && open) {
      if (!slot.shot) {
        const frame = h('iframe', { class: 'preview-frame', tabIndex: -1, attrs: { 'aria-hidden': 'true' } });
        frame.addEventListener('load', () => mark(frame, board?.feature ?? null));
        slot.frame = frame;
        // the mockup is looked at here and used in the pane: a click anywhere on it opens it there
        slot.button = h('button', { class: 'board-open' });
        slot.shot = h('div', { class: 'board-shot' }, h('div', { class: `preview frame-${device.frame}` }, frame), slot.button);
        slot.src = '';
        mount(slot.stage, slot.shot);
      }
      slot.button.onclick = open;
      slot.button.setAttribute('aria-label', `${t('open')}: ${designLabel(d)}, ${screen.title}`);
      slot.button.title = `${t('open')}: ${screen.title}`;
      const src = `${actions.screenUrl(d, screen)}&p=1`;
      if (slot.src !== src) {
        slot.src = src;
        slot.frame.src = src;
      } else if (fresh) mark(slot.frame, row.id); // the same screen has the next feature too: the outline moves
    } else {
      slot.shot = slot.frame = slot.button = null;
      slot.src = '';
      const why = dropped
        ? [h('span', { class: 'tag is-bad' }, t('dropped')), dropped.reason ? h('p', {}, dropped.reason) : null]
        : row.added
          ? h('p', {}, t('boardAddedBy', adders))
          : row.kind === 'system'
            ? h('span', { class: 'tag' }, t('system'))
            : h('span', { class: 'tag is-bad' }, t('notPlaced'));
      mount(slot.stage, h('div', { class: 'board-none' }, h('strong', {}, t('boardNone')), why));
    }
    const note = d.featureNotes?.[row.id];
    mount(slot.note, note ? h('p', {}, note) : null);
  }

  mount(b.foot, row.sources?.length ? h('div', { class: 'brief' }, h('h3', {}, t('source')), row.sources.map((s) => h('p', { class: 'path' }, [`${s.file}${s.line ? `:${s.line}` : ''}`, s.symbol].filter(Boolean).join('  ')))) : null);
  if (fresh) b.body.scrollTop = 0;
  requestAnimationFrame(() => {
    fit(b);
    if (fresh || back) showPicked(b);
  });
  return { key: `board/${row.id}`, el: b.el, wide: true };
}
