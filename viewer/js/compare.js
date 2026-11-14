import { h } from './dom.js';
import { t, tv, num } from './i18n.js';
import { bullet, designLabel, designFacts, chooser, detailParts } from './panels.js';
import { tasteCell } from './taste.js';

const loaded = (data) => data.designs.filter((d) => d.loaded !== false);

/**
 * Side-by-side comparison: headline numbers, which problems each proposal
 * solves, and — per feature — where it lives and how many taps away it is.
 * Clicking a cell opens it in the pane on the right (`comparePane`); the table stays where it is.
 */
export function renderCompare(app, actions) {
  const { data } = app;
  const designs = loaded(data);
  const current = designs.find((d) => d.kind === 'current');
  if (!designs.length) return h('div', { class: 'compare' });
  const cols = `minmax(190px, 1.3fr) repeat(${designs.length}, minmax(170px, 1fr))`;

  const cmp = (value, base, smallerIsBetter = true) => (value == null || base == null || value === base ? '' : value < base === smallerIsBetter ? 'is-better' : 'is-worse');
  /** A cell that opens something in the pane. `key` marks it as the open one. */
  const opener = (key, cls, target, ...children) =>
    h('button', { class: [...cls, app.cmpRoot === key && 'is-active'], dataset: { key }, attrs: { 'aria-pressed': String(app.cmpRoot === key) }, onClick: () => actions.cmpOpen(target, { root: key }) }, ...children);

  const head = h(
    'div',
    { class: 'cmp-row cmp-head', style: { gridTemplateColumns: cols } },
    h('div', { class: 'cmp-cell' }),
    designs.map((d) =>
      opener(
        `d:${d.id}`,
        ['cmp-cell', 'cmp-design'],
        { kind: 'design', design: d.id },
        bullet(d),
        h('span', { class: 'cmp-design-name' }, designLabel(d)),
        d.strategy ? h('span', { class: 'cmp-design-sub' }, tv('strategy', d.strategy)) : d.kind === 'current' ? h('span', { class: 'cmp-design-sub' }, data.app.name ?? '') : null,
        data.feedback.selected === d.id ? h('span', { class: 'pill is-good' }, t('chosen')) : null,
      ),
    ),
  );

  const metricRow = (label, pick, opts = {}) =>
    h(
      'div',
      { class: 'cmp-row', style: { gridTemplateColumns: cols } },
      h('div', { class: 'cmp-cell cmp-label' }, label),
      designs.map((d) => {
        const v = pick(d);
        const base = current && d !== current && !opts.neutral ? pick(current) : null;
        return h('div', { class: `cmp-cell cmp-metric ${typeof v === 'number' ? cmp(v, base, opts.smallerIsBetter ?? true) : ''}` }, opts.format ? opts.format(v, d) : num(v));
      }),
    );

  const summary = h(
    'section',
    { class: 'cmp-section' },
    h('h2', {}, t('summary')),
    metricRow(t('screens'), (d) => d.metrics.screens),
    metricRow(t('coreTaps'), (d) => d.metrics.coreAvgTaps),
    metricRow(t('maxDepth'), (d) => d.metrics.maxDepth),
    metricRow(t('navigation'), (d) => d.navigation.items.length, {
      neutral: true,
      format: (_, d) => h('span', { class: 'cmp-nav' }, d.navigation.items.length ? d.navigation.items.map((i) => i.label).join(' / ') : t('noNavigation')),
    }),
    metricRow(t('droppedCount'), (d) => d.dropped.length, { format: (v, d) => (d.kind === 'current' ? '–' : String(v)) }),
    designs.some((d) => d.taste?.considered) ? metricRow(t('tasteCloseness'), () => null, { neutral: true, format: (_, d) => tasteCell(d) }) : null,
  );

  const pains = data.painPoints.length
    ? h(
        'section',
        { class: 'cmp-section' },
        h('h2', {}, t('painPoints')),
        data.painPoints.map((p) =>
          h(
            'div',
            { class: 'cmp-row', style: { gridTemplateColumns: cols } },
            opener(`p:${p.id}`, ['cmp-cell', 'cmp-label'], { kind: 'pain', pain: p.id }, h('span', { class: `sev sev-${p.severity}` }), h('span', {}, p.title)),
            designs.map((d) => h('div', { class: 'cmp-cell cmp-tick' }, d.kind === 'current' ? '' : d.addresses.includes(p.id) ? h('span', { class: 'tick', attrs: { role: 'img', 'aria-label': t('addresses') } }) : h('span', { class: 'dash' }))),
          ),
        ),
      )
    : null;

  const groups = new Map();
  for (const f of data.features) {
    const g = f.group || '';
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(f);
  }
  const cell = (d, f) => {
    const key = `c:${d.id}:${f.id}`;
    const ids = d.featureMap[f.id] ?? [];
    const dropped = d.dropped.find((x) => x.id === f.id);
    // a feature that is not on a screen of this design opens the feature itself: why it is gone, and where the others put it
    if (dropped) return opener(key, ['cmp-cell', 'cmp-where', 'is-dropped'], { kind: 'feature', feature: f.id, design: d.id }, h('span', { class: 'tag is-bad' }, t('dropped')), h('small', {}, dropped.reason));
    if (!ids.length) return opener(key, ['cmp-cell', 'cmp-where'], { kind: 'feature', feature: f.id, design: d.id }, f.kind === 'system' ? h('span', { class: 'tag' }, t('system')) : h('span', { class: 'tag is-bad' }, t('notPlaced')));
    const taps = d.metrics.taps[f.id];
    const base = current && d !== current ? current.metrics.taps[f.id] : null;
    const names = ids.slice(0, 2).map((id) => d.screens.find((s) => s.id === id)?.title ?? id);
    return opener(
      key,
      ['cmp-cell', 'cmp-where'],
      { kind: 'screen', design: d.id, screen: ids[0], feature: f.id },
      h('span', { class: `taps ${cmp(taps, base)}` }, taps == null ? '?' : t('tapsShort', taps)),
      h('span', { class: 'cmp-screens' }, names.join(' / '), ids.length > 2 ? ` +${ids.length - 2}` : ''),
    );
  };
  const features = h(
    'section',
    { class: 'cmp-section' },
    h('h2', {}, t('features'), h('span', { class: 'section-note' }, t('tapsColumn'))),
    [...groups.entries()].map(([g, list]) => [
      g ? h('h3', { class: 'cmp-group' }, g) : null,
      list.map((f) =>
        h(
          'div',
          { class: ['cmp-row', f.importance === 'core' && 'is-core'], style: { gridTemplateColumns: cols } },
          opener(`f:${f.id}`, ['cmp-cell', 'cmp-label'], { kind: 'feature', feature: f.id }, h('span', {}, f.name), f.importance === 'core' ? h('span', { class: 'tag is-core' }, t('core')) : null),
          designs.map((d) => cell(d, f)),
        ),
      ),
    ]),
  );

  return h('div', { class: 'compare' }, h('div', { class: 'compare-inner' }, head, summary, pains, features));
}

/** Header shared by the panes that are not a screen. */
function paneHead(app, actions, title, sub, lead) {
  return h(
    'header',
    { class: 'detail-head' },
    app.cmpTrail.length ? h('button', { class: 'ctl', title: t('back'), attrs: { 'aria-label': t('back') }, onClick: actions.cmpBack }, '‹') : null,
    h('div', { class: 'detail-title' }, lead ?? null, h('h2', {}, title), sub ? h('p', { class: 'detail-sub' }, sub) : null),
    h('button', { class: 'ctl', title: t('close'), attrs: { 'aria-label': t('close') }, onClick: actions.cmpClose }, '×'),
  );
}

const leadOf = (design) => h('p', { class: 'detail-lead' }, bullet(design), h('span', {}, designLabel(design)));
const flowButton = (actions, designId, screenId, featureId) => h('button', { class: 'btn pane-flow', onClick: () => actions.goto(designId, screenId, featureId) }, t('openInFlow'));

/**
 * What the pane beside the comparison shows for `app.cmp`: one screen of one
 * design, one design, one feature across the designs, or one problem.
 * @returns {{key: string, parts?: {head: HTMLElement, preview: HTMLElement, info: HTMLElement}, el?: HTMLElement} | null}
 */
export function comparePane(app, actions) {
  const c = app.cmp;
  const { data } = app;
  if (!c || !data) return null;
  const designs = loaded(data);
  const design = c.design ? designs.find((d) => d.id === c.design) : null;

  if (c.kind === 'screen') {
    const screen = design?.screens.find((s) => s.id === c.screen);
    if (!design || !screen) return null;
    const open = (designId, screenId) => actions.cmpOpen({ kind: 'screen', design: designId, screen: screenId, feature: c.feature ?? null });
    return {
      key: `screen/${design.id}/${screen.id}/${screen.rev}`,
      parts: detailParts(app, actions, {
        design,
        screen,
        feature: c.feature ?? null,
        highlight: () => app.hoverFeature ?? app.cmp?.feature ?? null,
        src: actions.screenUrl,
        onSelect: (id) => open(design.id, id),
        onGoto: open,
        onFeature: (id) => actions.cmpOpen({ ...c, feature: c.feature === id ? null : id }, { replace: true }),
        onHover: actions.hoverFeature,
        onFollow: (target) => {
          if (target === 'back' || target === 'close' || target === 'dismiss') {
            if (app.cmpTrail.length) actions.cmpBack();
          } else if (design.screens.some((s) => s.id === target)) open(design.id, target);
        },
        onClose: actions.cmpClose,
        onBack: app.cmpTrail.length ? actions.cmpBack : null,
        lead: leadOf(design),
        footer: flowButton(actions, design.id, screen.id, c.feature ?? undefined),
      }),
    };
  }

  if (c.kind === 'design') {
    if (!design) return null;
    const isProposal = design.kind === 'proposal';
    const title = isProposal ? designLabel(design) : (data.app.name ?? t('current'));
    const sub = isProposal ? design.tagline : data.app.summary;
    const body = h('div', { class: 'detail-scroll pane-design' }, designFacts(app, actions, design), isProposal ? chooser(app, actions, design) : null, flowButton(actions, design.id, null, undefined));
    return { key: `design/${design.id}`, el: h('aside', { class: 'detail' }, paneHead(app, actions, title, sub, h('p', { class: 'detail-lead' }, bullet(design), h('span', {}, isProposal ? `${t('proposal')} ${design.id.toUpperCase()}` : t('current')))), body) };
  }

  if (c.kind === 'feature') {
    const f = data.features.find((x) => x.id === c.feature);
    if (!f) return null;
    const current = designs.find((d) => d.kind === 'current');
    const tags = [f.importance === 'core' ? h('span', { class: 'tag is-core' }, t('core')) : f.importance === 'rare' ? h('span', { class: 'tag' }, t('rare')) : null, f.kind === 'system' ? h('span', { class: 'tag' }, t('system')) : null, f.group ? h('span', {}, f.group) : null];
    const where = designs.map((d) => {
      const ids = d.featureMap[f.id] ?? [];
      const dropped = d.dropped.find((x) => x.id === f.id);
      const note = d.featureNotes?.[f.id];
      const taps = d.metrics.taps[f.id];
      const base = current && d !== current ? current.metrics.taps[f.id] : null;
      const better = taps == null || base == null || taps === base ? '' : taps < base ? 'is-better' : 'is-worse';
      const name = [bullet(d), h('span', { class: 'where-name' }, designLabel(d))];
      const cls = ['where-row', c.design === d.id && 'is-focus'];
      if (dropped) return h('li', {}, h('div', { class: cls }, name, h('span', { class: 'tag is-bad' }, t('dropped'))), dropped.reason ? h('p', { class: 'where-note' }, dropped.reason) : null);
      if (!ids.length) return h('li', {}, h('div', { class: cls }, name, f.kind === 'system' ? h('span', { class: 'tag' }, t('system')) : h('span', { class: 'tag is-bad' }, t('notPlaced'))), note ? h('p', { class: 'where-note' }, note) : null);
      return h(
        'li',
        {},
        h('div', { class: cls }, name, h('span', { class: `taps ${better}`, title: taps == null ? t('unreachable') : t('taps', taps) }, taps == null ? '?' : t('tapsShort', taps))),
        note ? h('p', { class: 'where-note' }, note) : null,
        h(
          'ul',
          { class: 'links where-screens' },
          ids.map((id) => h('li', {}, h('button', { class: 'link-row', onClick: () => actions.cmpOpen({ kind: 'screen', design: d.id, screen: id, feature: f.id }) }, h('span', {}, d.screens.find((s) => s.id === id)?.title ?? id)))),
        ),
      );
    });
    const body = h(
      'div',
      { class: 'detail-scroll' },
      f.description ? h('p', { class: 'detail-text' }, f.description) : null,
      f.notes ? h('div', { class: 'brief' }, h('h3', {}, t('notes')), h('p', {}, f.notes)) : null,
      h('div', { class: 'brief' }, h('h3', {}, t('whereItIs')), h('ul', { class: 'where' }, where)),
      f.sources?.length ? h('div', { class: 'brief' }, h('h3', {}, t('source')), f.sources.map((s) => h('p', { class: 'path' }, [`${s.file}${s.line ? `:${s.line}` : ''}`, s.symbol].filter(Boolean).join('  ')))) : null,
    );
    return { key: `feature/${f.id}`, el: h('aside', { class: 'detail' }, paneHead(app, actions, f.name, tags), body) };
  }

  if (c.kind === 'pain') {
    const p = data.painPoints.find((x) => x.id === c.pain);
    if (!p) return null;
    const current = designs.find((d) => d.kind === 'current');
    const solvers = designs.filter((d) => d.kind === 'proposal' && d.addresses.includes(p.id));
    const screens = p.screens.map((id) => current?.screens.find((s) => s.id === id)).filter(Boolean);
    const feats = p.features.map((id) => data.features.find((f) => f.id === id)).filter(Boolean);
    const body = h(
      'div',
      { class: 'detail-scroll' },
      p.detail ? h('p', { class: 'detail-text' }, p.detail) : null,
      h(
        'div',
        { class: 'brief' },
        h('h3', {}, t('solvedBy')),
        solvers.length
          ? h('ul', { class: 'links' }, solvers.map((d) => h('li', {}, h('button', { class: 'link-row', onClick: () => actions.cmpOpen({ kind: 'design', design: d.id }) }, bullet(d), h('span', {}, designLabel(d))))))
          : h('p', { class: 'muted' }, t('unsolved')),
      ),
      screens.length
        ? h('div', { class: 'brief' }, h('h3', {}, t('screensInvolved')), h('ul', { class: 'links' }, screens.map((s) => h('li', {}, h('button', { class: 'link-row', onClick: () => actions.cmpOpen({ kind: 'screen', design: 'current', screen: s.id }) }, h('span', {}, s.title))))))
        : null,
      feats.length ? h('div', { class: 'brief' }, h('h3', {}, t('featuresInvolved')), h('div', { class: 'chips' }, feats.map((f) => h('button', { class: ['chip', f.importance === 'core' && 'is-core'], onClick: () => actions.cmpOpen({ kind: 'feature', feature: f.id }) }, f.name)))) : null,
    );
    const sub = [h('span', { class: `sev sev-${p.severity}` }), h('span', {}, tv('severity', p.severity))];
    return { key: `pain/${p.id}`, el: h('aside', { class: 'detail' }, paneHead(app, actions, p.title, sub, h('p', { class: 'detail-lead' }, h('span', {}, t('painPoints')))), body) };
  }
  return null;
}
