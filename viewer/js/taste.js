import { h } from './dom.js';
import { t, tv } from './i18n.js';
import { bullet, designLabel, copyBlock } from './panels.js';

/** How a proposal stands against the blacklist: clear, close, or over the limit. */
export function tasteLevel(taste) {
  if (!taste) return '';
  if (taste.score >= taste.limit) return 'is-bad';
  if (taste.score > 0 || taste.pending.length) return 'is-warn';
  return 'is-good';
}

/** A row of cells, one per point of the limit, filled up to the score. */
function meter(taste) {
  const cells = Math.min(taste.limit, 12);
  const filled = Math.min(cells, Math.round((taste.score / taste.limit) * cells));
  return h(
    'span',
    { class: `taste-meter ${tasteLevel(taste)}`, attrs: { role: 'img', 'aria-label': t('tasteScoreOf', taste.score, taste.limit) } },
    Array.from({ length: cells }, (_, i) => h('i', { class: i < filled ? 'is-on' : '' })),
  );
}

/**
 * Side panel block for one proposal: its score against the blacklist, what
 * matched and why, and the liked looks it draws on.
 */
export function tasteBlock(app, actions, design) {
  const taste = design.taste;
  // nothing to say when no blacklist entry applies here and no liked look was followed
  if (!taste || (!taste.considered && !taste.inspiredBy.length)) return null;
  const titleOf = (id) => design.screens.find((x) => x.id === id)?.title ?? id;
  const screenLink = (id) => h('button', { class: 'link', onClick: () => actions.select(id) }, titleOf(id));

  const match = (m) => {
    const screens = [...new Set([...m.screens, ...m.where.map((w) => w.screen).filter(Boolean)])];
    const found = m.where.map((w) => w.detail).filter(Boolean);
    return h(
      'li',
      { class: 'taste-match' },
      h('p', { class: 'taste-match-head' }, h('b', {}, m.title), h('span', { class: 'taste-weight' }, `+${m.weight}`)),
      m.why ? h('p', {}, m.why) : null,
      found.length ? h('p', { class: 'taste-found' }, found.slice(0, 2).join(' · ')) : null,
      h('p', { class: 'taste-where' }, h('span', { class: 'muted' }, m.by === 'review' ? t('tasteByReview') : t('tasteByDetect')), screens.slice(0, 4).map(screenLink)),
    );
  };

  const states = [];
  if (taste.score >= taste.limit) states.push(t('tasteOver'));
  if (taste.pending.length) states.push(t('tastePending', taste.pending.length));
  if (!states.length && !taste.matches.length) states.push(t('tasteClear'));

  return h(
    'div',
    { class: 'brief taste' },
    h('h2', {}, taste.considered ? t('tasteCloseness') : t('tasteTitle')),
    !taste.considered ? null : h('div', { class: 'taste-score' }, meter(taste), h('span', { class: `taste-number ${tasteLevel(taste)}` }, `${taste.score} / ${taste.limit}`), states.map((x) => h('span', { class: 'taste-state' }, x))),
    taste.matches.length ? h('ul', { class: 'taste-matches' }, taste.matches.map(match)) : null,
    taste.stale.length ? h('p', { class: 'muted' }, t('tasteStale', taste.stale.length)) : null,
    taste.inspiredBy.length ? h('p', { class: 'taste-inspired' }, h('span', { class: 'muted' }, `${t('tasteInspired')} `), taste.inspiredBy.map((x) => x.title).join(' / ')) : null,
    h('button', { class: 'link taste-open', onClick: () => actions.setView('taste') }, t('tasteOpen')),
  );
}

/** Cell of the comparison table. */
export function tasteCell(design) {
  const taste = design.taste;
  if (!taste || !taste.considered) return '–';
  return h('span', { class: `taste-number ${tasteLevel(taste)}`, title: taste.matches.map((m) => `${m.title} +${m.weight}`).join('\n') }, `${taste.score} / ${taste.limit}`);
}

/**
 * The dictionary itself: what the user asked not to see, what they like, and
 * which proposals touch each entry. Read-only; entries are added through the agent.
 */
export function renderTaste(app, actions) {
  const { data } = app;
  const taste = data.taste;
  const proposals = data.designs.filter((d) => d.kind === 'proposal' && d.taste);
  const avoid = taste.entries.filter((e) => e.list === 'avoid');
  const like = taste.entries.filter((e) => e.list === 'like');

  const entry = (e) => {
    const hits = proposals.filter((d) => (e.list === 'avoid' ? d.taste.matches.some((m) => m.id === e.id) : d.taste.inspiredBy.some((x) => x.id === e.id)));
    const facts = [e.platforms.map((p) => tv('tastePlatform', p)).join(' · '), ...e.tags.map((x) => `#${x}`)];
    if (e.list === 'avoid') facts.push(e.auto ? t('tasteAuto') : t('tasteJudged'));
    facts.push(e.scope === 'project' ? t('tasteProject') : t('tastePersonal'));
    return h(
      'li',
      { class: ['te', !e.applies && 'is-off'] },
      e.list === 'avoid' ? h('span', { class: 'te-weight', title: t('tasteWeight') }, `+${e.weight}`) : h('span', { class: 'te-weight is-like', attrs: { 'aria-hidden': 'true' } }),
      h(
        'div',
        { class: 'te-main' },
        h('h3', {}, e.title),
        e.note ? h('p', { class: 'te-note' }, e.note) : null,
        h('p', { class: 'te-facts' }, facts.join('  ·  '), !e.applies ? h('span', { class: 'tag' }, t('tasteNotHere')) : null),
        e.source ? h('p', { class: 'te-facts' }, `${t('source')}: ${e.source}`) : null,
        hits.length
          ? h(
              'p',
              { class: 'te-hits' },
              h('span', {}, e.list === 'avoid' ? t('tasteMatchedBy') : t('tasteUsedBy')),
              hits.map((d) => h('button', { class: 'te-hit', title: designLabel(d), onClick: () => actions.goto(d.id, null) }, bullet(d), h('span', {}, designLabel(d)))),
            )
          : null,
      ),
      e.images.length
        ? h(
            'div',
            { class: 'te-shots' },
            e.images.slice(0, 3).map((src) => h('a', { class: 'te-shot', href: src, target: '_blank', rel: 'noopener', title: t('open') }, h('img', { src, alt: '', loading: 'lazy' }))),
          )
        : null,
    );
  };

  const section = (title, hint, list) =>
    h('section', { class: 'taste-section' }, h('h2', {}, title, h('span', { class: 'count' }, list.length)), h('p', { class: 'taste-hint' }, hint), list.length ? h('ul', { class: 'te-list' }, list.map(entry)) : h('p', { class: 'muted taste-none' }, t('tasteNone')));

  const intro = h(
    'header',
    { class: 'taste-intro' },
    h('h1', {}, t('tasteTitle')),
    h('p', {}, t('tasteIntro')),
    taste.active ? h('p', { class: 'taste-limit' }, t('tasteLimit', taste.limit)) : null,
    copyBlock(taste.active ? t('promptTasteAdd') : t('promptTasteInit')),
  );

  return h('div', { class: 'taste-view' }, h('div', { class: 'taste-inner' }, intro, section(t('tasteAvoid'), t('tasteAvoidHint'), avoid), section(t('tasteLike'), t('tasteLikeHint'), like)));
}
