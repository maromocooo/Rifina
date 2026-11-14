import { h, add } from './dom.js';
import { t, tv, num, uiLocale } from './i18n.js';
import { tasteBlock } from './taste.js';

/** Round badge with a proposal's letter (or a ring for the current app). */
export function bullet(design, extra = '') {
  if (design.kind === 'current') return h('span', { class: `bullet is-current ${extra}`, attrs: { 'aria-hidden': 'true' } });
  return h('span', { class: `bullet ${extra}` }, design.id.slice(0, 2).toUpperCase());
}

export function designLabel(design) {
  return design.kind === 'current' ? t('current') : design.name || `${t('proposal')} ${design.id.toUpperCase()}`;
}

/** "better" when a smaller number is an improvement over the current app. */
function deltaClass(value, base, smallerIsBetter = true) {
  if (value == null || base == null || value === base) return '';
  return value < base === smallerIsBetter ? 'is-better' : 'is-worse';
}

function stat(label, value, base, opts = {}) {
  const cls = opts.neutral ? '' : deltaClass(value, base, opts.smallerIsBetter ?? true);
  return h(
    'div',
    { class: `stat ${cls}` },
    // "120/125": the count leads, the total follows it more quietly, so a long pair still fits its column
    h('span', { class: 'stat-value' }, num(value), opts.of != null ? h('small', {}, `/${num(opts.of)}`) : null),
    // the label is the viewer's word, in a panel that otherwise carries the content's language: say so, so it hyphenates right
    h('span', { class: 'stat-label', attrs: { lang: uiLocale() } }, label),
    base != null && value !== base ? h('span', { class: 'stat-base' }, `${t('was')} ${num(base)}`) : null,
  );
}

/** The four headline numbers of a design, compared with the current app when `base` is given. */
function statsBlock(design, base) {
  const m = design.metrics;
  return h(
    'div',
    { class: 'stats' },
    stat(t('screens'), m.screens, base?.screens),
    stat(t('coreTapsShort'), m.coreAvgTaps, base?.coreAvgTaps),
    stat(t('maxDepth'), m.maxDepth, base?.maxDepth),
    stat(t('coverage'), m.placed, null, { of: m.total, neutral: true }),
  );
}

/**
 * The numbers sit four in a row. When they cannot (very long numbers, a narrow
 * panel), they become two rows of two instead of being cut off.
 */
export function fitStats(root) {
  for (const el of root.querySelectorAll('.stats')) {
    el.classList.remove('is-2x2');
    if (el.scrollWidth > el.clientWidth + 1) el.classList.add('is-2x2');
  }
}

function commentList(app, actions, design, screenId) {
  const items = app.data.feedback.items.filter((i) => i.design === design.id && (screenId === undefined ? !i.screen : i.screen === screenId));
  if (!items.length) return null;
  return h(
    'ul',
    { class: 'comments' },
    items.map((i) =>
      h(
        'li',
        { class: ['comment', i.status === 'done' && 'is-done'] },
        h('p', { class: 'comment-text' }, i.text),
        i.status === 'done' ? h('p', { class: 'comment-resolution' }, h('b', {}, t('done')), i.resolution ? ` ${i.resolution}` : '') : null,
        h(
          'div',
          { class: 'comment-actions' },
          i.status === 'done' ? h('button', { class: 'link', onClick: () => actions.updateComment(i.id, 'reopen') }, t('reopen')) : null,
          h('button', { class: 'link', onClick: () => actions.updateComment(i.id, 'remove') }, t('remove')),
        ),
      ),
    ),
  );
}

function commentForm(actions, design, screenId, placeholder) {
  const area = h('textarea', { class: 'comment-input', rows: 2, placeholder, attrs: { 'aria-label': placeholder } });
  const btn = h('button', { class: 'btn', disabled: true }, t('addComment'));
  area.addEventListener('input', () => (btn.disabled = area.value.trim() === ''));
  const submit = async () => {
    const text = area.value.trim();
    if (!text) return;
    btn.disabled = true;
    await actions.addComment(design.id, screenId ?? null, text);
  };
  btn.addEventListener('click', submit);
  area.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey)) submit();
  });
  return h('div', { class: 'comment-form' }, area, h('div', { class: 'comment-form-row' }, h('span', { class: 'hint' }, t('commentHint')), btn));
}

export function copyBlock(text) {
  const btn = h('button', { class: 'link' }, t('copy'));
  btn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(text);
      btn.textContent = t('copied');
      setTimeout(() => (btn.textContent = t('copy')), 1600);
    } catch {
      const range = document.createRange();
      range.selectNodeContents(btn.previousSibling);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
    }
  });
  return h('div', { class: 'prompt' }, h('span', { class: 'prompt-label' }, t('tellAgent')), h('code', {}, text), btn);
}

function checks(app, design) {
  const scopes = design.kind === 'current' ? ['inventory', 'current', 'project'] : [`proposal:${design.id}`];
  const items = app.data.diagnostics.filter((d) => scopes.includes(d.scope) && d.level !== 'info');
  if (!items.length) return null;
  const errors = items.filter((d) => d.level === 'error').length;
  const warnings = items.length - errors;
  return h(
    'details',
    { class: 'checks', open: errors > 0 },
    h('summary', {}, t('checks'), errors ? h('span', { class: 'pill is-bad' }, t('errors', errors)) : null, warnings ? h('span', { class: 'pill is-warn' }, t('warnings', warnings)) : null),
    h(
      'ul',
      {},
      items.map((d) =>
        h('li', { class: `check is-${d.level}` }, h('p', {}, d.message), d.fix ? h('p', { class: 'check-fix' }, h('b', {}, `${t('fixHint')}: `), d.fix) : null, d.file ? h('p', { class: 'check-file' }, d.line ? `${d.file}:${d.line}` : d.file) : null),
      ),
    ),
  );
}

/**
 * What a design is and how it measures up: the idea, the headline numbers, the
 * navigation, what it solves and what it costs. The side panel and the compare
 * pane both show it.
 */
export function designFacts(app, actions, design) {
  const { data } = app;
  const current = data.designs.find((d) => d.kind === 'current');
  const isProposal = design.kind === 'proposal';
  const base = isProposal && current ? current.metrics : null;
  const pains = new Map(data.painPoints.map((p) => [p.id, p]));
  const nav = design.navigation;
  const out = [];
  if (isProposal) {
    out.push(design.strategy ? h('p', { class: 'strategy' }, tv('strategy', design.strategy)) : null, design.concept ? h('p', { class: 'concept' }, design.concept) : null);
  }
  out.push(
    statsBlock(design, base),
    h('div', { class: 'brief' }, h('h2', {}, t('navigation')), h('p', { class: 'navline' }, nav.items.length ? `${tv('navType', nav.type)}: ${nav.items.map((i) => i.label).join(' / ')}` : t('noNavigation'))),
  );
  if (isProposal) {
    if (design.addresses.length) out.push(h('div', { class: 'brief' }, h('h2', {}, t('addresses')), h('ul', { class: 'ticks' }, design.addresses.map((id) => h('li', {}, pains.get(id)?.title ?? id)))));
    if (design.tradeoffs.length) out.push(h('div', { class: 'brief' }, h('h2', {}, t('tradeoffs')), h('ul', { class: 'costs' }, design.tradeoffs.map((x) => h('li', {}, x)))));
    const c = design.theme.colors;
    out.push(
      h(
        'div',
        { class: 'swatches', attrs: { 'aria-label': t('theme') } },
        ['bg', 'surface', 'text', 'muted', 'accent'].map((k) => h('i', { style: { background: c[k] }, title: `${k} ${c[k]}` })),
        h('span', {}, `${design.theme.font}, ${design.theme.radius}px`),
      ),
      tasteBlock(app, actions, design),
    );
  }
  return out;
}

/** "Go with this proposal", and what to tell the agent once it is chosen. */
export function chooser(app, actions, design) {
  const chosen = app.data.feedback.selected === design.id;
  return [
    h(
      'div',
      { class: 'choose' },
      chosen
        ? [h('span', { class: 'pill is-good' }, t('chosen')), h('button', { class: 'link', onClick: () => actions.selectProposal(null) }, t('unchoose'))]
        : h('button', { class: 'btn is-primary', onClick: () => actions.selectProposal(design.id) }, t('choose')),
    ),
    chosen ? copyBlock(t('promptApply', design.id)) : null,
  ];
}

/** Left panel: what this design is, how it measures up, and where every feature lives. */
export function renderSide(app, actions) {
  const { data } = app;
  const design = data.designs.find((d) => d.id === app.view);
  const current = data.designs.find((d) => d.kind === 'current');
  if (!design) return h('aside', { class: 'side' });
  const isProposal = design.kind === 'proposal';
  const base = isProposal && current ? current.metrics : null;
  const m = design.metrics;

  // ---- about
  const about = h('section', { class: 'about' });
  if (isProposal) {
    add(about, h('div', { class: 'about-head' }, bullet(design, 'is-lg'), h('div', {}, h('h1', {}, designLabel(design)), design.tagline ? h('p', { class: 'tagline' }, design.tagline) : null)));
  } else {
    add(
      about,
      h('div', { class: 'about-head' }, bullet(design, 'is-lg'), h('div', {}, h('h1', {}, data.app.name ?? t('current')), data.app.summary ? h('p', { class: 'tagline' }, data.app.summary) : null)),
      data.brief.request ? h('div', { class: 'brief' }, h('h2', {}, t('request')), h('p', {}, data.brief.request)) : null,
      data.brief.goals.length ? h('div', { class: 'brief' }, h('h2', {}, t('goals')), h('ul', {}, data.brief.goals.map((g) => h('li', {}, g)))) : null,
      data.brief.constraints.length ? h('div', { class: 'brief' }, h('h2', {}, t('constraints')), h('ul', {}, data.brief.constraints.map((g) => h('li', {}, g)))) : null,
    );
  }
  add(about, designFacts(app, actions, design));
  if (isProposal) add(about, chooser(app, actions, design));

  // proposal- or app-level comments
  const open = data.feedback.items.filter((i) => i.status !== 'done').length;
  add(
    about,
    h('div', { class: 'brief' }, h('h2', {}, t('comments')), commentList(app, actions, design, undefined), commentForm(actions, design, null, t('commentProposalPlaceholder'))),
    open > 0 ? copyBlock(t('promptIterate')) : null,
  );

  // ---- pain points (current only)
  let painSection = null;
  if (!isProposal && data.painPoints.length) {
    painSection = h(
      'section',
      { class: 'pains' },
      h('h2', { class: 'section-title' }, t('painPoints')),
      data.painPoints.map((p) =>
        h(
          'button',
          {
            class: ['pain', `sev-${p.severity}`, app.pain === p.id && 'is-active'],
            onClick: () => actions.togglePain(p.id),
          },
          h('b', {}, p.title),
          h('span', {}, p.detail),
        ),
      ),
    );
  }

  // ---- features
  const dropped = new Map(design.dropped.map((d) => [d.id, d.reason]));
  const groups = new Map();
  for (const f of data.features) {
    const g = f.group || '';
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(f);
  }
  const row = (f) => {
    const taps = m.taps[f.id];
    const was = base ? base.taps[f.id] : null;
    const placed = (design.featureMap[f.id] ?? []).length > 0;
    let right;
    if (f.kind === 'system' && !placed) right = h('span', { class: 'tag' }, t('system'));
    else if (dropped.has(f.id)) right = h('span', { class: 'tag is-bad', title: dropped.get(f.id) }, t('dropped'));
    else if (!placed) right = h('span', { class: 'tag is-bad' }, t('notPlaced'));
    else {
      right = [
        was != null && taps != null && was !== taps ? h('span', { class: 'was' }, `${t('was')} ${was}`) : null,
        h('span', { class: `taps ${deltaClass(taps, was)}`, title: taps == null ? t('unreachable') : t('taps', taps) }, taps == null ? '?' : t('tapsShort', taps)),
      ];
    }
    return h(
      'button',
      {
        class: ['feat', f.importance === 'core' && 'is-core', f.importance === 'rare' && 'is-rare', app.feature === f.id && 'is-active', dropped.has(f.id) && 'is-dropped'],
        title: f.description,
        onClick: () => actions.toggleFeature(f.id),
        onMouseenter: () => actions.hoverFeature(f.id),
        onMouseleave: () => actions.hoverFeature(null),
        onFocus: () => actions.hoverFeature(f.id),
        onBlur: () => actions.hoverFeature(null),
      },
      h('span', { class: 'feat-name' }, f.name, design.featureNotes?.[f.id] ? h('small', {}, design.featureNotes[f.id]) : null),
      h('span', { class: 'feat-right' }, right),
    );
  };
  const featureSection = h(
    'section',
    { class: 'features' },
    h('h2', { class: 'section-title' }, t('features'), h('span', { class: 'count' }, data.features.length), h('span', { class: 'section-note' }, t('tapsColumn'))),
    [...groups.entries()].map(([g, list]) => h('div', { class: 'feat-group' }, g ? h('h3', {}, g) : null, list.map(row))),
    design.added.length
      ? h('div', { class: 'feat-group' }, h('h3', {}, t('added')), design.added.map((a) => h('div', { class: 'feat is-added', title: a.description }, h('span', { class: 'feat-name' }, a.name, a.description ? h('small', {}, a.description) : null))))
      : null,
  );

  return h('aside', { class: 'side' }, h('div', { class: 'side-scroll' }, about, painSection, featureSection, checks(app, design)));
}

/**
 * One screen up close: clickable preview, what it hosts, where it leads.
 * Returned in three parts so the preview iframe can stay mounted while the rest re-renders.
 *
 * The screen flow and the compare pane both use it; `ctx` says which screen,
 * and what a click on something inside does there:
 *   design, screen   what to show
 *   feature          the feature marked as active in the list, if any
 *   highlight()      the feature to outline in the preview right now
 *   src(design, screen)   address of the rendered screen
 *   onSelect(screenId), onGoto(designId, screenId), onFeature(id), onHover(id | null)
 *   onFollow(target) a tap inside the preview
 *   onClose(), onBack (optional)
 *   lead, footer     optional nodes above the title and below the details
 * @returns {{head: HTMLElement, preview: HTMLElement, info: HTMLElement}}
 */
export function detailParts(app, actions, ctx) {
  const { data } = app;
  const { design, screen } = ctx;
  const current = data.designs.find((d) => d.kind === 'current');
  const device = data.device;
  const feat = new Map(data.features.map((f) => [f.id, f]));
  const titleOf = (id) => design.screens.find((x) => x.id === id)?.title ?? id;

  const width = 330;
  const scale = Math.min(1, width / device.width);
  const iframe = h('iframe', {
    class: 'preview-frame',
    title: screen.title,
    style: { width: `${device.width}px`, height: `${device.height}px`, transform: `scale(${scale})` },
  });
  iframe.addEventListener('load', () => {
    let doc;
    try {
      doc = iframe.contentDocument;
    } catch {
      return;
    }
    if (!doc) return;
    // prototype behavior: follow data-goto, swallow every other click
    doc.addEventListener(
      'click',
      (ev) => {
        ev.preventDefault();
        const el = ev.target.closest?.('[data-goto]');
        if (el) ctx.onFollow(el.getAttribute('data-goto'));
      },
      true,
    );
    const marked = ctx.highlight();
    if (marked) {
      markFeature(doc, marked);
      revealMarked(doc);
    }
  });
  iframe.src = `${ctx.src(design, screen)}&p=1`;

  const outgoing = design.edges.filter((e) => e.from === screen.id);
  const incoming = design.edges.filter((e) => e.to === screen.id);
  const edgeItem = (e, id) =>
    h('li', {}, h('button', { class: 'link-row', onClick: () => ctx.onSelect(id) }, h('i', { class: `line-swatch type-${e.type}` }), h('span', {}, titleOf(id)), e.label ? h('small', {}, e.label) : null));

  const replaced = screen.replaces.map((id) => current?.screens.find((x) => x.id === id)).filter(Boolean);
  const src = screen.source;

  const head = h(
    'header',
    { class: 'detail-head' },
    ctx.onBack ? h('button', { class: 'ctl', title: t('back'), attrs: { 'aria-label': t('back') }, onClick: ctx.onBack }, '‹') : null,
    h(
      'div',
      { class: 'detail-title' },
      ctx.lead ?? null,
      h('h2', {}, screen.title),
      h(
        'p',
        { class: 'detail-sub' },
        screen.kind !== 'screen' ? h('span', { class: 'tag' }, tv('kind', screen.kind)) : null,
        h('span', {}, screen.depth == null ? t('unreachable') : screen.depth === 0 ? t('taps', 0) : t('fromLaunch', screen.depth)),
      ),
    ),
    h('button', { class: 'ctl', title: t('close'), attrs: { 'aria-label': t('close') }, onClick: ctx.onClose }, '×'),
  );
  const preview = h('div', { class: `preview frame-${device.frame}`, style: { width: `${device.width * scale}px`, height: `${device.height * scale}px` } }, iframe);
  const info = h(
    'div',
    { class: 'detail-info' },
    screen.summary ? h('p', { class: 'detail-text' }, screen.summary) : null,
    screen.notes ? h('div', { class: 'brief' }, h('h3', {}, t('notes')), h('p', {}, screen.notes)) : null,
    screen.features.length
      ? h(
          'div',
          { class: 'brief' },
          h('h3', {}, t('onThisScreen')),
          h(
            'div',
            { class: 'chips' },
            screen.features.map((id) =>
              h(
                'button',
                {
                  class: ['chip', ctx.feature === id && 'is-active', feat.get(id)?.importance === 'core' && 'is-core'],
                  onClick: () => ctx.onFeature(id),
                  onMouseenter: () => ctx.onHover(id),
                  onMouseleave: () => ctx.onHover(null),
                },
                feat.get(id)?.name ?? design.added.find((a) => a.id === id)?.name ?? id,
              ),
            ),
          ),
        )
      : null,
    outgoing.length ? h('div', { class: 'brief' }, h('h3', {}, t('leadsTo')), h('ul', { class: 'links' }, outgoing.map((e) => edgeItem(e, e.to)))) : null,
    incoming.length ? h('div', { class: 'brief' }, h('h3', {}, t('comesFrom')), h('ul', { class: 'links' }, incoming.map((e) => edgeItem(e, e.from)))) : null,
    design.kind === 'proposal'
      ? h(
          'div',
          { class: 'brief' },
          h('h3', {}, t('replaces')),
          replaced.length
            ? h('ul', { class: 'links' }, replaced.map((c) => h('li', {}, h('button', { class: 'link-row', onClick: () => ctx.onGoto('current', c.id) }, h('span', {}, c.title)))))
            : h('p', { class: 'muted' }, t('newScreen')),
        )
      : src?.file || src?.route
        ? h('div', { class: 'brief' }, h('h3', {}, t('source')), h('p', { class: 'path' }, [src.file ? `${src.file}${src.line ? `:${src.line}` : ''}` : null, src.symbol, src.route].filter(Boolean).join('  ')))
        : null,
    h('div', { class: 'brief' }, h('h3', {}, t('comments')), commentList(app, actions, design, screen.id), commentForm(actions, design, screen.id, t('commentPlaceholder'))),
    ctx.footer ?? null,
  );
  return { head, preview, info };
}

/** Outline the elements that carry a feature inside a mockup document. */
export function markFeature(doc, feature) {
  for (const el of doc.querySelectorAll('[data-rd-hl]')) el.removeAttribute('data-rd-hl');
  if (!feature) return;
  for (const el of doc.querySelectorAll('[data-feature]')) {
    if ((el.getAttribute('data-feature') ?? '').split(/[\s,]+/).includes(feature)) el.setAttribute('data-rd-hl', '');
  }
}

/**
 * Bring the first outlined element into view when it is below the fold of
 * its mockup. Only the mockup's own scrolling box moves: `scrollIntoView`
 * would also scroll the page around the frame.
 */
export function revealMarked(doc) {
  const el = doc.querySelector('[data-rd-hl]');
  const view = doc.defaultView;
  if (!el || !view) return;
  for (let box = el.parentElement; box && box !== doc.documentElement; box = box.parentElement) {
    if (box.scrollHeight <= box.clientHeight + 1 || !/auto|scroll/.test(view.getComputedStyle(box).overflowY)) continue;
    const r = el.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    if (r.top < b.top || r.bottom > b.bottom) box.scrollTop += r.top - b.top - Math.max(12, (b.height - r.height) / 2);
    return;
  }
}
