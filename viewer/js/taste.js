import { h, mount } from './dom.js';
import { t, tv } from './i18n.js';
import { bullet, designLabel, copyBlock } from './panels.js';

const PLATFORMS = ['any', 'ios', 'android', 'mobile', 'web', 'desktop', 'image'];
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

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
  const screenLink = (id) => h('button', { class: 'link', onClick: () => actions.openScreen(design.id, id) }, titleOf(id));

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

// ---- the dictionary manager ---------------------------------------------------------
//
// The page and the editor panel are built once and then updated in place: the
// viewer re-renders whenever a file changes, and someone typing a description
// (possibly through an input method) must not lose the field under their cursor.

const ui = {
  /** @type {any} */ view: null,
  /** @type {any} */ editor: null,
  query: '',
  platform: 'all',
  todo: false,
  /** @type {string | null} */ confirm: null,
  /** @type {any} */ pairing: null,
  connectOpen: false,
};
const keyOf = (e) => `${e.scope}/${e.id}`;

/** Forget everything built so far (the language changed). */
export function resetTaste() {
  ui.view = null;
  ui.editor = null;
  ui.confirm = null;
}

/** The open add / edit panel, for the viewer's right-hand slot. */
export function tasteEditor() {
  return ui.editor?.el ?? null;
}

const imageFiles = (list) => [...(list ?? [])].filter((f) => f && /^image\/(png|jpeg|webp|gif)$/.test(f.type));

/** The dictionary page. Returns the same element every time. */
export function renderTaste(app, actions) {
  if (!ui.view) ui.view = buildView(app, actions);
  refresh(app, actions);
  return ui.view.el;
}

function buildView(app, actions) {
  const lists = h('div', { class: 'taste-lists' });
  const limitValue = h('b', { class: 'taste-limit-value' });
  const limitScope = () => (app.data.taste.limitFrom === 'project' && !app.data.studio ? 'project' : 'personal');
  const step = (delta) => () => {
    const next = app.data.taste.limit + delta;
    if (next >= 1 && next <= 100) actions.taste({ action: 'limit', limit: next, scope: limitScope() });
  };
  const limit = h(
    'p',
    { class: 'taste-limit' },
    t('tasteLimitBefore'),
    h('span', { class: 'taste-stepper' }, h('button', { attrs: { 'aria-label': t('zoomOut') }, onClick: step(-1) }, '−'), limitValue, h('button', { attrs: { 'aria-label': t('zoomIn') }, onClick: step(1) }, '+')),
    t('tasteLimitAfter'),
  );

  const connect = h('div', { class: 'taste-connect', hidden: true });
  const toggleConnect = async () => {
    ui.connectOpen = !ui.connectOpen;
    if (ui.connectOpen && !ui.pairing) ui.pairing = await actions.tastePairing();
    refresh(app, actions);
  };

  const search = h('input', { class: 'field taste-search', type: 'search', placeholder: t('tasteSearch'), attrs: { 'aria-label': t('tasteSearch') } });
  search.addEventListener('input', () => {
    ui.query = search.value;
    refresh(app, actions);
  });
  const platform = h('select', { class: 'field taste-filter', attrs: { 'aria-label': t('tasteFieldPlatforms') } }, h('option', { value: 'all' }, t('tasteAllPlatforms')), PLATFORMS.filter((p) => p !== 'any').map((p) => h('option', { value: p }, tv('tastePlatform', p))));
  platform.addEventListener('change', () => {
    ui.platform = platform.value;
    refresh(app, actions);
  });
  const todo = h('button', { class: 'chip taste-todo', onClick: () => ((ui.todo = !ui.todo), refresh(app, actions)) });

  const starter = h('div', { class: 'taste-starter', hidden: true }, copyBlock(t('promptTasteInit')));
  const intro = h(
    'header',
    { class: 'taste-intro' },
    h('h1', {}, t('tasteTitle')),
    h('p', {}, t('tasteIntro')),
    limit,
    h('div', { class: 'taste-actions' }, h('button', { class: 'btn taste-add', onClick: () => openEditor(app, actions, null) }, t('tasteAdd')), h('button', { class: 'link', onClick: toggleConnect }, t('tasteConnect'))),
    connect,
    starter,
  );
  const tools = h('div', { class: 'taste-tools' }, search, platform, todo);
  const el = h('div', { class: 'taste-view' }, h('div', { class: 'taste-inner' }, intro, tools, lists));

  // a screenshot dropped anywhere on the page, or pasted, starts (or joins) an entry
  el.addEventListener('dragover', (ev) => {
    if (![...(ev.dataTransfer?.types ?? [])].includes('Files')) return;
    ev.preventDefault();
    el.classList.add('is-dropping');
  });
  el.addEventListener('dragleave', (ev) => {
    if (ev.target === el || !el.contains(ev.relatedTarget)) el.classList.remove('is-dropping');
  });
  el.addEventListener('drop', (ev) => {
    el.classList.remove('is-dropping');
    const files = imageFiles(ev.dataTransfer?.files);
    if (!files.length) return;
    ev.preventDefault();
    if (!ui.editor) openEditor(app, actions, null);
    ui.editor.addFiles(files);
  });
  document.addEventListener('paste', (ev) => {
    if (app.view !== 'taste') return;
    const files = imageFiles(ev.clipboardData?.files);
    if (!files.length) return;
    ev.preventDefault();
    if (!ui.editor) openEditor(app, actions, null);
    ui.editor.addFiles(files);
  });

  return { el, lists, limitValue, connect, starter, todo };
}

function refresh(app, actions) {
  const { data } = app;
  const taste = data.taste;
  const view = ui.view;
  const proposals = data.designs.filter((d) => d.kind === 'proposal' && d.taste);
  view.limitValue.textContent = String(taste.limit);
  view.starter.hidden = taste.active;

  // the "connect the extension" panel
  view.connect.hidden = !ui.connectOpen;
  if (ui.connectOpen && ui.pairing) {
    mount(
      view.connect,
      h('ol', {}, h('li', {}, t('tasteConnectLoad'), h('code', {}, ui.pairing.extension)), h('li', {}, t('tasteConnectCode'), h('code', { class: 'taste-code' }, ui.pairing.code)), h('li', {}, t('tasteConnectNote', ui.pairing.address))),
    );
  } else if (ui.connectOpen) mount(view.connect, h('p', { class: 'muted' }, t('tasteSaveFailed')));

  const missing = taste.entries.filter((e) => !e.note).length;
  view.todo.hidden = missing === 0 && !ui.todo;
  view.todo.classList.toggle('is-active', ui.todo);
  view.todo.textContent = `${t('tasteNoNote')} ${missing}`;

  const q = ui.query.trim().toLowerCase();
  const shown = taste.entries.filter((e) => {
    if (ui.todo && e.note) return false;
    if (ui.platform !== 'all' && !e.platforms.includes(ui.platform) && !e.platforms.includes('any')) return false;
    return !q || [e.title, e.note, e.id, e.source, ...e.tags].some((x) => String(x ?? '').toLowerCase().includes(q));
  });
  const filtered = shown.length !== taste.entries.length;

  const entry = (e) => {
    const key = keyOf(e);
    const hits = proposals.filter((d) => (e.list === 'avoid' ? d.taste.matches.some((m) => m.id === e.id) : d.taste.inspiredBy.some((x) => x.id === e.id)));
    const facts = [e.platforms.map((p) => tv('tastePlatform', p)).join(' · '), ...e.tags.map((x) => `#${x}`)];
    if (e.list === 'avoid') facts.push(e.auto ? t('tasteAuto') : t('tasteJudged'));
    if (!data.studio) facts.push(e.scope === 'project' ? t('tasteProject') : t('tastePersonal'));
    const actionsRow =
      ui.confirm === key
        ? h(
            'p',
            { class: 'te-actions is-confirm' },
            h('span', {}, t('tasteDeleteAsk')),
            h('button', { class: 'link is-danger', onClick: () => ((ui.confirm = null), actions.taste({ action: 'remove', id: e.id, scope: e.scope })) }, t('tasteDeleteYes')),
            h('button', { class: 'link', onClick: () => ((ui.confirm = null), refresh(app, actions)) }, t('tasteCancel')),
          )
        : h(
            'p',
            { class: 'te-actions' },
            h('button', { class: 'link', onClick: () => openEditor(app, actions, e) }, t('tasteEdit')),
            h('button', { class: 'link', onClick: () => ((ui.confirm = key), refresh(app, actions)) }, t('tasteDelete')),
          );
    return h(
      'li',
      { class: ['te', !e.applies && 'is-off', ui.editor?.key === key && 'is-editing'] },
      e.list === 'avoid' ? h('span', { class: 'te-weight', title: t('tasteWeight') }, `+${e.weight}`) : h('span', { class: 'te-weight is-like', attrs: { 'aria-hidden': 'true' } }),
      h(
        'div',
        { class: 'te-main' },
        h('h3', {}, e.title),
        e.note ? h('p', { class: 'te-note' }, e.note) : h('p', { class: 'te-note is-missing' }, h('span', { class: 'tag' }, t('tasteNoNote'))),
        h('p', { class: 'te-facts' }, facts.join('  ·  '), !e.applies ? h('span', { class: 'tag' }, t('tasteNotHere')) : null),
        e.source ? h('p', { class: 'te-facts te-source' }, `${t('tasteFieldSource')}: ${e.source}`) : null,
        hits.length
          ? h(
              'p',
              { class: 'te-hits' },
              h('span', {}, e.list === 'avoid' ? t('tasteMatchedBy') : t('tasteUsedBy')),
              hits.map((d) => h('button', { class: 'te-hit', title: designLabel(d), onClick: () => actions.goto(d.id, null) }, bullet(d), h('span', {}, designLabel(d)))),
            )
          : null,
        actionsRow,
      ),
      e.images.length
        ? h(
            'div',
            { class: 'te-shots' },
            e.images.slice(0, 3).map((img) => h('a', { class: 'te-shot', href: img.url, target: '_blank', rel: 'noopener', title: t('open') }, h('img', { src: img.url, alt: '', loading: 'lazy' }))),
          )
        : null,
    );
  };

  const section = (title, hint, list, all) =>
    h(
      'section',
      { class: 'taste-section' },
      h('h2', {}, title, h('span', { class: 'count' }, filtered ? `${list.length} / ${all}` : list.length)),
      h('p', { class: 'taste-hint' }, hint),
      list.length ? h('ul', { class: 'te-list' }, list.map(entry)) : h('p', { class: 'muted taste-none' }, all ? t('tasteNoMatch') : t('tasteNone')),
    );
  const count = (list) => taste.entries.filter((e) => e.list === list).length;
  mount(
    view.lists,
    section(t('tasteAvoid'), t('tasteAvoidHint'), shown.filter((e) => e.list === 'avoid'), count('avoid')),
    section(t('tasteLike'), t('tasteLikeHint'), shown.filter((e) => e.list === 'like'), count('like')),
  );
}

/** Open the panel for a new entry (`entry` null) or an existing one. */
function openEditor(app, actions, entry) {
  const { data } = app;
  const state = {
    list: entry?.list ?? 'avoid',
    platforms: new Set(entry?.platforms ?? ['any']),
    weight: entry?.weight ?? 2,
    scope: entry?.scope ?? 'personal',
    keep: (entry?.images ?? []).map((i) => ({ ...i })),
    /** @type {string[]} */ remove: [],
    /** @type {{name: string, data: string}[]} */ added: [],
  };

  const title = h('input', { class: 'field', type: 'text', value: entry?.title ?? '', placeholder: t('tasteTitleHint'), attrs: { id: 'taste-title', maxlength: '120' } });
  const note = h('textarea', { class: 'field', rows: 5, placeholder: t('tasteNoteHint'), attrs: { id: 'taste-note' } });
  note.value = entry?.note ?? '';
  const tags = h('input', { class: 'field', type: 'text', value: (entry?.tags ?? []).join(', '), placeholder: 'layout, color', attrs: { id: 'taste-tags' } });
  const source = h('input', { class: 'field', type: 'text', value: entry?.source ?? '', placeholder: t('tasteSourceHint'), attrs: { id: 'taste-source' } });
  const error = h('p', { class: 'taste-error', hidden: true, attrs: { role: 'alert' } });
  const saveBtn = h('button', { class: 'btn is-primary' }, t('tasteSave'));
  const listSlot = h('div', { class: 'seg' });
  const platformSlot = h('div', { class: 'chips' });
  const weightSlot = h('div', { class: 'seg' });
  const weightField = h('div', { class: 'tf' }, h('span', { class: 'tf-label' }, t('tasteFieldWeight')), weightSlot, h('span', { class: 'hint' }, t('tasteWeightHint')));
  const scopeSlot = h('div', { class: 'seg' });
  const thumbs = h('div', { class: 'taste-thumbs' });
  const picker = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', multiple: true, hidden: true });

  const fail = (message) => {
    error.textContent = message;
    error.hidden = !message;
  };
  const seg = (slot, options, current, pick) => mount(slot, options.map(([value, label]) => h('button', { class: value === current ? 'is-active' : '', attrs: { 'aria-pressed': String(value === current) }, onClick: () => pick(value) }, label)));
  const draw = () => {
    seg(listSlot, [['avoid', t('tasteListAvoid')], ['like', t('tasteListLike')]], state.list, (v) => ((state.list = v), draw()));
    seg(weightSlot, [1, 2, 3, 4, 5].map((n) => [n, String(n)]), state.weight, (v) => ((state.weight = v), draw()));
    seg(scopeSlot, [['personal', t('tastePersonal')], ['project', t('tasteProject')]], state.scope, (v) => ((state.scope = v), draw()));
    weightField.hidden = state.list !== 'avoid';
    mount(
      platformSlot,
      PLATFORMS.map((p) =>
        h(
          'button',
          {
            class: ['chip', state.platforms.has(p) && 'is-active'],
            attrs: { 'aria-pressed': String(state.platforms.has(p)) },
            onClick: () => {
              // "any" stands alone; picking a platform takes it off, and an empty choice falls back to it
              if (p === 'any') state.platforms = new Set(['any']);
              else {
                state.platforms.delete('any');
                if (state.platforms.has(p)) state.platforms.delete(p);
                else state.platforms.add(p);
                if (!state.platforms.size) state.platforms.add('any');
              }
              draw();
            },
          },
          tv('tastePlatform', p),
        ),
      ),
    );
    mount(
      thumbs,
      state.keep.map((img) => h('span', { class: 'taste-thumb' }, h('img', { src: img.url, alt: '' }), h('button', { title: t('tasteDelete'), attrs: { 'aria-label': t('tasteDelete') }, onClick: () => ((state.keep = state.keep.filter((x) => x !== img)), state.remove.push(img.name), draw()) }, '×'))),
      state.added.map((img) => h('span', { class: 'taste-thumb' }, h('img', { src: img.data, alt: '' }), h('button', { title: t('tasteDelete'), attrs: { 'aria-label': t('tasteDelete') }, onClick: () => ((state.added = state.added.filter((x) => x !== img)), draw()) }, '×'))),
    );
    // the button that was just pressed may be gone; keep the keyboard inside the panel
    if (ui.editor?.el && document.activeElement === document.body) ui.editor.el.focus({ preventScroll: true });
  };

  const addFiles = (files) => {
    for (const file of files) {
      if (file.size > MAX_IMAGE_BYTES) {
        fail(t('tasteTooBig'));
        continue;
      }
      const reader = new FileReader();
      reader.addEventListener('load', () => {
        state.added.push({ name: file.name || 'pasted', data: String(reader.result) });
        draw();
      });
      reader.readAsDataURL(file);
    }
  };
  picker.addEventListener('change', () => {
    addFiles(imageFiles(picker.files));
    picker.value = '';
  });

  const close = () => {
    ui.editor = null;
    actions.refreshTaste();
  };
  const save = async () => {
    const name = title.value.trim();
    if (!name) {
      fail(t('tasteNeedTitle'));
      title.focus();
      return;
    }
    fail('');
    saveBtn.disabled = true;
    saveBtn.textContent = t('tasteSaving');
    const fields = {
      list: state.list,
      title: name,
      note: note.value.trim(),
      platforms: [...state.platforms],
      tags: tags.value.split(/[,\s、#]+/).map((x) => x.trim()).filter(Boolean),
      source: source.value.trim(),
      ...(state.list === 'avoid' ? { weight: state.weight } : {}),
    };
    const res = entry
      ? await actions.taste({ action: 'update', id: entry.id, scope: entry.scope, ...fields, addImages: state.added, removeImages: state.remove })
      : await actions.taste({ action: 'add', scope: state.scope, ...fields, images: state.added });
    if (res.ok) return close();
    saveBtn.disabled = false;
    saveBtn.textContent = t('tasteSave');
    fail(res.error || t('tasteSaveFailed'));
  };
  saveBtn.addEventListener('click', save);

  const field = (label, control, hint, forId) => h('div', { class: 'tf' }, h(forId ? 'label' : 'span', { class: 'tf-label', attrs: forId ? { for: forId } : {} }, label), control, hint ? h('span', { class: 'hint' }, hint) : null);
  const head = h(
    'header',
    { class: 'detail-head' },
    h('div', {}, h('h2', {}, entry ? t('tasteEditing') : t('tasteNew')), entry && !data.studio ? h('p', { class: 'detail-sub' }, entry.scope === 'project' ? t('tasteProject') : t('tastePersonal')) : null),
    h('button', { class: 'ctl', title: t('close'), attrs: { 'aria-label': t('close') }, onClick: close }, '×'),
  );
  const body = h(
    'div',
    { class: 'detail-scroll taste-form' },
    field(t('tasteFieldList'), listSlot),
    field(t('tasteFieldTitle'), title, null, 'taste-title'),
    field(t('tasteFieldNote'), note, null, 'taste-note'),
    field(
      t('tasteFieldImages'),
      h('div', { class: 'taste-drop' }, thumbs, h('p', {}, t('tasteDrop'), h('button', { class: 'link', onClick: () => picker.click() }, t('tasteChoose')), picker)),
    ),
    field(t('tasteFieldPlatforms'), platformSlot),
    weightField,
    field(t('tasteFieldTags'), tags, null, 'taste-tags'),
    field(t('tasteFieldSource'), source, null, 'taste-source'),
    // a new entry may go into the project's own dictionary, when there is a project
    !entry && !data.studio && data.exists ? field(t('tasteFieldScope'), scopeSlot) : null,
    entry?.detect?.length ? h('p', { class: 'hint' }, `${t('tasteAuto')}: ${entry.detect.join(' · ')}`) : null,
    error,
    h('div', { class: 'taste-form-actions' }, saveBtn, h('button', { class: 'btn', onClick: close }, t('tasteCancel'))),
  );
  const el = h('aside', { class: 'detail taste-editor', tabIndex: -1 }, head, body);
  // ⌘/Ctrl+Enter saves from any field
  el.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey)) save();
  });

  ui.editor = { key: entry ? keyOf(entry) : null, el, addFiles };
  ui.confirm = null;
  draw();
  actions.refreshTaste();
  title.focus();
}
