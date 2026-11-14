// @ts-check
/**
 * Content in more than one language.
 *
 * An agent writes the inventory, the proposals and the mockups once, in the
 * app's own language. Every other language is a translation kept beside them:
 * `.redesign/i18n/<lang>.json` maps a source string to its translation. The
 * same string has the same translation wherever it appears, so a label that
 * sits on forty screens is translated once.
 *
 * Nothing here calls a model. `redesign translate <lang>` hands the agent the
 * strings that are still missing, a batch at a time, and saves what it filled in.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DIR_NAME, readJson, writeJson, isDir } from '../util.mjs';

/** @typedef {import('./project.mjs').Project} Project */
/** @typedef {import('./project.mjs').Design} Design */

export const CATALOG_SCHEMA = 'redesign/translation@1';
export const TODO_SCHEMA = 'redesign/translation-todo@1';
const TODO_SUFFIX = '.todo.json';
/** Strategy words the viewer has its own labels for; anything else is the agent's wording. */
const STRATEGIES = new Set(['conservative', 'structural', 'bold']);

/**
 * @typedef {object} Catalog
 * @property {string} lang                         canonical tag, e.g. `en`, `pt-BR`, `zh-Hans`
 * @property {string | null} from                  the language it was translated from
 * @property {string | null} requested             ISO time when the user asked for it in the viewer
 * @property {Map<string, string>} strings         source text → translation
 * @property {Map<string, Map<string, string>>} scoped   overrides for one design (`b`) or one screen (`b/home`)
 * @property {string} file                         absolute path of the catalog
 */

/**
 * @typedef {object} Translations
 * @property {string | null} source     the language the content was written in (`app.language`)
 * @property {Catalog[]} catalogs
 * @property {{file: string, message: string}[]} problems
 */

/**
 * @typedef {object} Section
 * @property {string} name      where the strings appear, as the agent reads it
 * @property {string} scope     'inventory', a design id, or '<design>/<screen>'
 * @property {string[]} strings
 */

// ---- language tags -------------------------------------------------------------------

/**
 * Canonical form of a language tag (`ja`, `pt-BR`, `zh-Hans`), or null when it
 * is not one. Chinese is named by its script, which is what decides the text.
 * @param {unknown} tag
 * @returns {string | null}
 */
export function normalizeLang(tag) {
  if (typeof tag !== 'string') return null;
  const raw = tag.trim().replace(/[.@].*$/, '').replace(/_/g, '-');
  if (!/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(raw)) return null;
  let loc;
  try {
    loc = new Intl.Locale(raw);
  } catch {
    return null;
  }
  if (!loc.language || loc.language === 'und') return null;
  if (loc.language === 'zh') return `zh-${loc.script ?? loc.maximize().script ?? 'Hans'}`;
  return loc.baseName;
}

/** Language and script, the part of a tag that decides whether text needs translating. */
function family(/** @type {unknown} */ tag) {
  const n = normalizeLang(tag);
  if (!n) return null;
  try {
    const m = new Intl.Locale(n).maximize();
    return `${m.language}-${m.script ?? ''}`;
  } catch {
    return n;
  }
}

/** Whether two tags name the same written language (`en` and `en-GB`, `zh-CN` and `zh-Hans`). */
export function sameLanguage(/** @type {unknown} */ a, /** @type {unknown} */ b) {
  const x = family(a);
  return x != null && x === family(b);
}

/**
 * A language's name, e.g. "Japanese" for `ja`.
 * @param {string} tag
 * @param {string} [inLang]  the language to name it in
 */
export function languageName(tag, inLang = 'en') {
  try {
    const name = new Intl.DisplayNames([inLang], { type: 'language' }).of(tag);
    if (name && name !== tag) return name;
  } catch {
    /* an unknown tag keeps its code */
  }
  return tag;
}

// ---- catalogs --------------------------------------------------------------------------

export const i18nDir = (/** @type {string} */ root) => path.join(root, DIR_NAME, 'i18n');
export const catalogFile = (/** @type {string} */ root, /** @type {string} */ lang) => path.join(i18nDir(root), `${lang}.json`);
export const todoFile = (/** @type {string} */ root, /** @type {string} */ lang) => path.join(i18nDir(root), `${lang}${TODO_SUFFIX}`);

/** `{source: translation}` from parsed JSON, keeping only real translations. */
function stringMap(/** @type {unknown} */ value) {
  /** @type {Map<string, string>} */
  const map = new Map();
  if (!value || typeof value !== 'object' || Array.isArray(value)) return map;
  for (const [k, v] of Object.entries(value)) {
    if (typeof v === 'string' && v.trim() && k.trim()) map.set(k.trim(), v.trim());
  }
  return map;
}

/**
 * Every catalog under `.redesign/i18n/`.
 * @param {string} root
 * @param {string | null} source
 * @returns {Translations}
 */
export function loadTranslations(root, source) {
  /** @type {Translations} */
  const out = { source: normalizeLang(source), catalogs: [], problems: [] };
  const dir = i18nDir(root);
  if (!isDir(dir)) return out;
  for (const name of fs.readdirSync(dir).sort()) {
    if (!name.endsWith('.json') || name.endsWith(TODO_SUFFIX) || name.startsWith('.')) continue;
    const file = path.join(dir, name);
    const lang = normalizeLang(name.slice(0, -'.json'.length));
    if (!lang) {
      out.problems.push({ file, message: `"${name}" is not named after a language (expected e.g. en.json, pt-BR.json, zh-Hans.json)` });
      continue;
    }
    const res = readJson(file);
    if (!res.ok) {
      out.problems.push({ file, message: `not valid JSON: ${res.error}` });
      continue;
    }
    const v = res.value;
    if (!v || typeof v !== 'object' || Array.isArray(v)) {
      out.problems.push({ file, message: 'must contain a JSON object with "strings"' });
      continue;
    }
    if (out.catalogs.some((c) => c.lang === lang)) {
      out.problems.push({ file, message: `a second catalog for "${lang}"; only the first is used` });
      continue;
    }
    /** @type {Map<string, Map<string, string>>} */
    const scoped = new Map();
    if (v.scoped && typeof v.scoped === 'object' && !Array.isArray(v.scoped)) {
      for (const [scope, map] of Object.entries(v.scoped)) {
        const m = stringMap(map);
        if (m.size) scoped.set(scope, m);
      }
    }
    out.catalogs.push({ lang, from: normalizeLang(v.from), requested: typeof v.requested === 'string' ? v.requested : null, strings: stringMap(v.strings), scoped, file });
  }
  return out;
}

/** @param {Catalog} cat */
export function saveCatalog(cat) {
  /** @type {Record<string, unknown>} */
  const value = { schema: CATALOG_SCHEMA, lang: cat.lang };
  if (cat.from) value.from = cat.from;
  if (cat.requested) value.requested = cat.requested;
  value.strings = Object.fromEntries(cat.strings);
  if (cat.scoped.size) value.scoped = Object.fromEntries([...cat.scoped].map(([scope, map]) => [scope, Object.fromEntries(map)]));
  writeJson(cat.file, value);
}

/** @param {string} root @param {string} lang @param {string | null} from @returns {Catalog} */
export function emptyCatalog(root, lang, from) {
  return { lang, from, requested: null, strings: new Map(), scoped: new Map(), file: catalogFile(root, lang) };
}

/**
 * The catalog that serves `lang`, or null when the content is already written
 * in that language or nobody has asked for it.
 * @param {Translations} tr
 * @param {unknown} lang
 * @returns {Catalog | null}
 */
export function catalogFor(tr, lang) {
  const want = normalizeLang(lang);
  if (!want || (tr.source && sameLanguage(want, tr.source))) return null;
  return tr.catalogs.find((c) => c.lang === want) ?? tr.catalogs.find((c) => sameLanguage(c.lang, want)) ?? null;
}

// ---- what there is to translate ----------------------------------------------------------------

const translatable = (/** @type {unknown} */ s) => typeof s === 'string' && /\p{L}/u.test(s);

/** @type {WeakMap<Project, Section[]>} */
const SECTIONS = new WeakMap();

/**
 * Every string of the project a person reads in the viewer, grouped by where
 * it appears: first what the designs share, then design by design, screen by screen.
 * @param {Project} project
 * @returns {Section[]}
 */
export function collect(project) {
  const base = project.i18n?.base ?? project;
  const cached = SECTIONS.get(base);
  if (cached) return cached;
  /** @type {Section[]} */
  const out = [];
  const section = (/** @type {string} */ name, /** @type {string} */ scope, /** @type {unknown[]} */ list) => {
    const strings = [...new Set(list.filter(translatable).map((s) => /** @type {string} */ (s).trim()))];
    if (strings.length) out.push({ name, scope, strings });
  };
  if (base.hasInventory) {
    section('app', 'inventory', [base.app.name, base.app.summary, base.brief.request, ...base.brief.goals, ...base.brief.constraints]);
    section('features: names and groups', 'inventory', base.features.flatMap((f) => [f.group, f.name]));
    section('features: descriptions', 'inventory', base.features.flatMap((f) => [f.description, f.notes]));
    section('problems found', 'inventory', base.painPoints.flatMap((p) => [p.title, p.detail]));
  }
  for (const d of [base.current, ...base.proposals]) {
    if (!d || !d.loaded) continue;
    const label = d.kind === 'current' ? 'current app' : `proposal ${d.id}`;
    if (d.kind === 'proposal') {
      section(label, d.id, [
        d.name,
        d.tagline,
        STRATEGIES.has(d.strategy) ? '' : d.strategy,
        d.concept,
        ...d.tradeoffs,
        ...d.dropped.map((x) => x.reason),
        ...d.added.flatMap((a) => [a.name, a.description]),
        ...Object.values(d.featureNotes),
        ...(d.taste?.matches.map((m) => m.why) ?? []),
      ]);
    }
    section(`${label}: screens and navigation`, d.id, [
      ...d.navigation.items.map((i) => i.label),
      ...d.screens.flatMap((s) => [s.title, s.summary, s.notes]),
      ...d.edges.filter((e) => e.origin === 'declared').flatMap((e) => e.parts),
    ]);
    for (const s of d.screens) section(`${label}: screen ${s.id}${s.title && s.title !== s.id ? ` (${s.title})` : ''}`, `${d.id}/${s.id}`, s.strings);
  }
  SECTIONS.set(base, out);
  return out;
}

/** Each string once, in the order `collect` meets it. */
export function sourceStrings(/** @type {Project} */ project) {
  /** @type {Set<string>} */
  const all = new Set();
  for (const sec of collect(project)) for (const s of sec.strings) all.add(s);
  return all;
}

// ---- is the content in the language the inventory names? ---------------------------------------

/** Unicode scripts behind the script subtags that name several, or one under another name. */
const SCRIPT_SETS = /** @type {Record<string, string[]>} */ ({ Jpan: ['Han', 'Hiragana', 'Katakana'], Kore: ['Hangul'], Hans: ['Han'], Hant: ['Han'] });

/** Languages a script gives away, the most telling first. */
const TELLING = /** @type {[RegExp, string][]} */ ([
  [/[\p{Script=Hiragana}\p{Script=Katakana}]/u, 'ja'],
  [/\p{Script=Hangul}/u, 'ko'],
  [/\p{Script=Han}/u, 'zh'],
  [/\p{Script=Cyrillic}/u, 'ru'],
  [/\p{Script=Thai}/u, 'th'],
]);

/**
 * Whether the sentences of the project are written in the language the
 * inventory names. Translation rests on that name: the viewer calls
 * `app.language` the original and offers no translation into it.
 *
 * Judged by script, and on the prose alone (descriptions, problems, concepts,
 * costs): UI copy may well show other languages, and a name can be a brand.
 * @param {Project} project
 * @returns {null | {source: string, off: number, total: number, looks: string | null}} null when nothing looks wrong
 */
export function languageDoubt(project) {
  const base = project.i18n?.base ?? project;
  const source = base.translations.source;
  if (!source || !base.hasInventory) return null;
  /** @type {RegExp} */
  let own;
  let latin = false;
  try {
    const script = new Intl.Locale(source).maximize().script;
    if (!script) return null;
    latin = script === 'Latn';
    own = new RegExp((SCRIPT_SETS[script] ?? [script]).map((n) => `\\p{Script=${n}}`).join('|'), 'u');
  } catch {
    return null; // a script this runtime does not know: no opinion
  }
  const prose = [
    ...new Set(
      [
        base.app.summary,
        ...base.features.flatMap((f) => [f.description, f.notes]),
        ...base.painPoints.flatMap((p) => [p.title, p.detail]),
        ...base.proposals.filter((d) => d.loaded).flatMap((d) => [d.tagline, d.concept, ...d.tradeoffs, ...d.dropped.map((x) => x.reason), ...Object.values(d.featureNotes)]),
      ]
        .filter(translatable)
        .map((x) => /** @type {string} */ (x).trim()),
    ),
  ];
  if (prose.length < 8) return null; // too little to judge
  // Latin letters turn up in every language (names, units); in a Latin-script language the others do not
  const off = prose.filter((x) => (latin ? /\p{L}/u.test(x.replace(/\p{Script=Latin}/gu, '')) : !own.test(x)));
  if (off.length * 2 <= prose.length) return null;
  const hit = TELLING.find(([re]) => off.filter((x) => re.test(x)).length * 2 > off.length);
  return { source, off: off.length, total: prose.length, looks: hit ? hit[1] : null };
}

/**
 * How far a catalog has come.
 * @param {Project} project
 * @param {Catalog} cat
 */
export function progress(project, cat) {
  const all = sourceStrings(project);
  let done = 0;
  for (const s of all) if (cat.strings.has(s)) done++;
  return { total: all.size, done, missing: all.size - done };
}

// ---- reading the project in another language ---------------------------------------------------

/**
 * @param {Catalog} cat
 * @returns {(text: string, scope?: string) => string}  the translation, or the text itself when there is none
 */
export function translator(cat) {
  return (text, scope) => {
    if (!text) return text;
    if (scope) {
      const exact = cat.scoped.get(scope)?.get(text);
      if (exact) return exact;
      const slash = scope.indexOf('/');
      const wider = slash === -1 ? undefined : cat.scoped.get(scope.slice(0, slash))?.get(text);
      if (wider) return wider;
    }
    return cat.strings.get(text) ?? text;
  };
}

/** @type {WeakMap<Project, Map<string, Project>>} */
const VIEWS = new WeakMap();

/**
 * The project as it reads in `lang`: the same structure, with every string that
 * has a translation replaced. Strings without one stay as they were written.
 * Returns the project itself when it is written in `lang`, or when there is no
 * translation into it.
 * @param {Project} project
 * @param {unknown} lang
 * @returns {Project}
 */
export function localize(project, lang) {
  if (project.i18n) project = project.i18n.base;
  const cat = project.hasInventory ? catalogFor(project.translations, lang) : null;
  if (!cat || cat.strings.size === 0) return project;
  let views = VIEWS.get(project);
  if (!views) VIEWS.set(project, (views = new Map()));
  const cached = views.get(cat.lang);
  if (cached) return cached;

  const tr = translator(cat);
  const inv = (/** @type {string} */ s) => tr(s, 'inventory');
  /** @param {Design} d @returns {Design} */
  const design = (d) => {
    const t = (/** @type {string} */ s) => tr(s, d.id);
    const navigation = { ...d.navigation, items: d.navigation.items.map((i) => ({ ...i, label: t(i.label) })) };
    return {
      ...d,
      name: d.kind === 'current' ? d.name : t(d.name),
      tagline: t(d.tagline),
      strategy: STRATEGIES.has(d.strategy) ? d.strategy : t(d.strategy),
      concept: t(d.concept),
      tradeoffs: d.tradeoffs.map(t),
      navigation,
      screens: d.screens.map((s) => {
        const scope = `${d.id}/${s.id}`;
        const ts = (/** @type {string} */ x) => tr(x, scope);
        const title = ts(s.title);
        // the picture changes when its words do: the revision covers the translated text
        const rev = crypto.createHash('sha1').update(s.rev).update(cat.lang).update(JSON.stringify([title, s.nav ? navigation.items.map((i) => i.label) : [], s.strings.map(ts)])).digest('hex').slice(0, 10);
        const hotspots = s.hotspots.map((h) => {
          const parts = h.parts.map(ts);
          return { ...h, parts, label: parts.join(' ') };
        });
        return { ...s, title, summary: ts(s.summary), notes: ts(s.notes), hotspots, rev };
      }),
      edges: d.edges.map((e) => {
        const parts = e.parts.map((p) => tr(p, `${d.id}/${e.from}`));
        return { ...e, parts, label: parts.join(' ') };
      }),
      dropped: d.dropped.map((x) => ({ ...x, reason: t(x.reason) })),
      added: d.added.map((a) => ({ ...a, name: t(a.name), description: t(a.description) })),
      featureNotes: Object.fromEntries(Object.entries(d.featureNotes).map(([k, v]) => [k, t(v)])),
      taste: d.taste ? { ...d.taste, matches: d.taste.matches.map((m) => ({ ...m, why: t(m.why) })) } : null,
    };
  };

  /** @type {Project} */
  const view = {
    ...project,
    app: { ...project.app, name: inv(project.app.name), summary: inv(project.app.summary) },
    brief: { ...project.brief, request: inv(project.brief.request), goals: project.brief.goals.map(inv), constraints: project.brief.constraints.map(inv) },
    features: project.features.map((f) => ({ ...f, name: inv(f.name), description: inv(f.description), group: inv(f.group), notes: inv(f.notes) })),
    painPoints: project.painPoints.map((p) => ({ ...p, title: inv(p.title), detail: inv(p.detail) })),
    current: project.current ? design(project.current) : null,
    proposals: project.proposals.map(design),
    i18n: { lang: cat.lang, tr, base: project },
  };
  views.set(cat.lang, view);
  return view;
}

/**
 * What the viewer needs to know about languages.
 * @param {Project} project
 */
export function i18nState(project) {
  const base = project.i18n?.base ?? project;
  const tr = base.translations;
  const total = base.hasInventory ? sourceStrings(base).size : 0;
  return {
    source: tr.source,
    lang: project.i18n?.lang ?? null,
    total,
    catalogs: tr.catalogs.map((c) => ({ lang: c.lang, done: base.hasInventory ? progress(base, c).done : 0, requested: c.requested })),
  };
}

// ---- the agent's side: batches -------------------------------------------------------------------

/**
 * The next strings to translate, grouped by where they appear.
 * @param {Project} project
 * @param {Catalog} cat
 * @param {{size?: number, chars?: number}} [opts]
 */
export function nextBatch(project, cat, opts = {}) {
  const size = Math.max(1, Math.min(1000, Math.floor(opts.size ?? 150)));
  const budget = opts.chars ?? size * 60;
  /** @type {Record<string, Record<string, string>>} */
  const todo = {};
  const seen = new Set();
  let count = 0;
  let used = 0;
  let later = 0;
  let full = false;
  for (const sec of collect(project)) {
    for (const s of sec.strings) {
      if (seen.has(s) || cat.strings.has(s)) continue;
      seen.add(s);
      if (!full && count > 0 && (count >= size || used + s.length > budget)) full = true;
      if (full) {
        later++;
        continue;
      }
      (todo[sec.name] ??= {})[s] = '';
      count++;
      used += s.length;
    }
  }
  return { todo, count, later };
}

/**
 * Terms that are already translated and that later strings will use again:
 * feature names and groups, navigation labels, screen titles.
 * @param {Project} project
 * @param {Catalog} cat
 * @param {number} [limit]
 */
export function glossary(project, cat, limit = 80) {
  const base = project.i18n?.base ?? project;
  /** @type {Record<string, string>} */
  const out = {};
  let n = 0;
  const add = (/** @type {string} */ s) => {
    const t = cat.strings.get(s);
    if (!t || s.length > 30 || s in out || n >= limit) return;
    out[s] = t;
    n++;
  };
  for (const f of base.features) add(f.name);
  for (const f of base.features) add(f.group);
  for (const d of [base.current, ...base.proposals]) {
    if (!d) continue;
    for (const i of d.navigation.items) add(i.label);
    for (const s of d.screens) add(s.title);
  }
  return out;
}

/**
 * Write the batch for the agent to fill in.
 * @param {string} root
 * @param {Catalog} cat
 * @param {{todo: Record<string, Record<string, string>>}} batch
 * @param {Record<string, string>} terms
 */
export function writeTodo(root, cat, batch, terms) {
  /** @type {Record<string, unknown>} */
  const value = { schema: TODO_SCHEMA, lang: cat.lang };
  if (cat.from) value.from = cat.from;
  if (Object.keys(terms).length) value.glossary = terms;
  value.todo = batch.todo;
  writeJson(todoFile(root, cat.lang), value);
  // a batch is a working file: it is gone once the language is complete, and it is not for the repository
  const ignore = path.join(i18nDir(root), '.gitignore');
  if (!fs.existsSync(ignore)) fs.writeFileSync(ignore, '# working files of `redesign translate`\n*.todo.json\n');
}

/**
 * Take the translations the agent wrote into the todo file.
 * @param {string} root
 * @param {Project} project
 * @param {Catalog} cat
 * @returns {{found: false} | {found: true, error: string} | {found: true, error?: undefined, saved: number, empty: number, unknown: string[]}}
 */
export function ingestTodo(root, project, cat) {
  const file = todoFile(root, cat.lang);
  const res = readJson(file);
  if (!res.ok) return res.missing ? { found: false } : { found: true, error: res.error };
  const v = res.value;
  if (!v || typeof v !== 'object' || Array.isArray(v)) return { found: true, error: 'the file must contain a JSON object with "todo"' };
  const wanted = sourceStrings(project);
  /** @type {string[]} */
  const unknown = [];
  let saved = 0;
  let empty = 0;
  const take = (/** @type {string} */ source, /** @type {unknown} */ text) => {
    const key = source.trim();
    if (typeof text !== 'string' || !text.trim()) {
      empty++;
      return;
    }
    if (!wanted.has(key)) {
      unknown.push(key);
      return;
    }
    if (cat.strings.get(key) !== text.trim()) saved++;
    cat.strings.set(key, text.trim());
  };
  // sections of {source: translation}; a flat {source: translation} is understood too
  for (const body of [v.todo, v.strings]) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) continue;
    for (const [key, value] of Object.entries(body)) {
      if (value && typeof value === 'object' && !Array.isArray(value)) for (const [source, text] of Object.entries(value)) take(source, text);
      else take(key, value);
    }
  }
  if (saved) saveCatalog(cat);
  return { found: true, saved, empty, unknown };
}

/** Drop translations of strings the project no longer contains. */
export function pruneCatalog(/** @type {Project} */ project, /** @type {Catalog} */ cat) {
  const wanted = sourceStrings(project);
  let removed = 0;
  for (const key of [...cat.strings.keys()]) {
    if (!wanted.has(key)) {
      cat.strings.delete(key);
      removed++;
    }
  }
  if (removed) saveCatalog(cat);
  return removed;
}

/** Delete a language: its catalog and any unfinished batch. Returns the files removed. */
export function removeCatalog(/** @type {string} */ root, /** @type {string} */ lang) {
  /** @type {string[]} */
  const removed = [];
  for (const file of [catalogFile(root, lang), todoFile(root, lang)]) {
    if (fs.existsSync(file)) {
      fs.rmSync(file, { force: true });
      removed.push(file);
    }
  }
  return removed;
}

/**
 * The user asked for a language in the viewer: an empty catalog that
 * `redesign status` turns into the agent's next step.
 * @param {string} root
 * @param {Translations} tr
 * @param {string} lang
 * @returns {{ok: true, lang: string} | {ok: false, error: string}}
 */
export function requestTranslation(root, tr, lang) {
  const want = normalizeLang(lang);
  if (!want) return { ok: false, error: 'not a language' };
  if (tr.source && sameLanguage(want, tr.source)) return { ok: false, error: 'the content is already written in that language' };
  const have = catalogFor(tr, want);
  if (have) return { ok: true, lang: have.lang };
  const cat = emptyCatalog(root, want, tr.source);
  cat.requested = new Date().toISOString();
  saveCatalog(cat);
  return { ok: true, lang: want };
}

/**
 * Take a request back. Only a language nothing has been translated into yet:
 * finished work is removed on purpose, with `redesign translate <lang> --remove`.
 * @param {string} root
 * @param {Translations} tr
 * @param {string} lang
 * @returns {{ok: true} | {ok: false, error: string}}
 */
export function cancelTranslation(root, tr, lang) {
  const cat = tr.catalogs.find((c) => c.lang === normalizeLang(lang));
  if (!cat) return { ok: true };
  if (cat.strings.size) return { ok: false, error: 'this language already has translations' };
  removeCatalog(root, cat.lang);
  return { ok: true };
}
