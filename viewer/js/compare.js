import { h } from './dom.js';
import { t, tv } from './i18n.js';
import { bullet, designLabel } from './panels.js';
import { tasteCell } from './taste.js';

const fmt = (n) => (n == null ? '–' : String(Math.round(n * 100) / 100)); // same two decimals `redesign check` prints

/**
 * Side-by-side comparison: headline numbers, which problems each proposal
 * solves, and — per feature — where it lives and how many taps away it is.
 */
export function renderCompare(app, actions) {
  const { data } = app;
  const designs = data.designs.filter((d) => d.loaded !== false);
  const current = designs.find((d) => d.kind === 'current');
  if (!designs.length) return h('div', { class: 'compare' });
  const cols = `minmax(190px, 1.3fr) repeat(${designs.length}, minmax(170px, 1fr))`;

  const cmp = (value, base, smallerIsBetter = true) => (value == null || base == null || value === base ? '' : value < base === smallerIsBetter ? 'is-better' : 'is-worse');

  const head = h(
    'div',
    { class: 'cmp-row cmp-head', style: { gridTemplateColumns: cols } },
    h('div', { class: 'cmp-cell' }),
    designs.map((d) =>
      h(
        'button',
        { class: 'cmp-cell cmp-design', onClick: () => actions.goto(d.id, null) },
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
        return h('div', { class: `cmp-cell cmp-metric ${typeof v === 'number' ? cmp(v, base, opts.smallerIsBetter ?? true) : ''}` }, opts.format ? opts.format(v, d) : fmt(v));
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
            h('div', { class: 'cmp-cell cmp-label', title: p.detail }, h('span', { class: `sev sev-${p.severity}` }), p.title),
            designs.map((d) => h('div', { class: 'cmp-cell cmp-tick' }, d.kind === 'current' ? '' : d.addresses.includes(p.id) ? h('span', { class: 'tick', attrs: { 'aria-label': t('addresses') } }) : h('span', { class: 'dash' }))),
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
    const ids = d.featureMap[f.id] ?? [];
    const dropped = d.dropped.find((x) => x.id === f.id);
    if (dropped) return h('div', { class: 'cmp-cell cmp-where is-dropped', title: dropped.reason }, h('span', { class: 'tag is-bad' }, t('dropped')), h('small', {}, dropped.reason));
    if (!ids.length) return h('div', { class: 'cmp-cell cmp-where' }, f.kind === 'system' ? h('span', { class: 'tag' }, t('system')) : h('span', { class: 'tag is-bad' }, t('notPlaced')));
    const taps = d.metrics.taps[f.id];
    const base = current && d !== current ? current.metrics.taps[f.id] : null;
    const names = ids.slice(0, 2).map((id) => d.screens.find((s) => s.id === id)?.title ?? id);
    return h(
      'button',
      { class: 'cmp-cell cmp-where', onClick: () => actions.goto(d.id, ids[0], f.id) },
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
          h('div', { class: 'cmp-cell cmp-label', title: f.description }, f.name, f.importance === 'core' ? h('span', { class: 'tag is-core' }, t('core')) : null),
          designs.map((d) => cell(d, f)),
        ),
      ),
    ]),
  );

  return h('div', { class: 'compare' }, h('div', { class: 'compare-inner' }, head, summary, pains, features));
}
