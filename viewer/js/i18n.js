import { store } from './dom.js';
import en from './locales/en.js';
import ja from './locales/ja.js';
import zhHans from './locales/zh-Hans.js';
import zhHant from './locales/zh-Hant.js';
import ko from './locales/ko.js';
import es from './locales/es.js';
import fr from './locales/fr.js';
import de from './locales/de.js';
import it from './locales/it.js';
import ptBR from './locales/pt-BR.js';
import ru from './locales/ru.js';
import id from './locales/id.js';

/**
 * The languages the viewer has its own words in, each under the name it calls
 * itself. The content of a project is a separate matter: an agent can
 * translate it into any language, and for one that is not listed here the
 * viewer's own labels stay in English.
 */
export const LOCALES = [
  { code: 'en', name: 'English', strings: en },
  { code: 'ja', name: '日本語', strings: ja },
  { code: 'zh-Hans', name: '简体中文', strings: zhHans },
  { code: 'zh-Hant', name: '繁體中文', strings: zhHant },
  { code: 'ko', name: '한국어', strings: ko },
  { code: 'es', name: 'Español', strings: es },
  { code: 'fr', name: 'Français', strings: fr },
  { code: 'de', name: 'Deutsch', strings: de },
  { code: 'it', name: 'Italiano', strings: it },
  { code: 'pt-BR', name: 'Português (Brasil)', strings: ptBR },
  { code: 'ru', name: 'Русский', strings: ru },
  { code: 'id', name: 'Bahasa Indonesia', strings: id },
];

/** Language and script of a tag: the part that decides whether text needs translating. */
function family(tag) {
  try {
    const m = new Intl.Locale(tag).maximize();
    return `${m.language}-${m.script ?? ''}`;
  } catch {
    return null;
  }
}

/** Whether two tags name the same written language (`en` and `en-GB`, `zh-CN` and `zh-Hans`). */
export function sameLang(a, b) {
  if (!a || !b) return false;
  const x = family(a);
  return x != null && x === family(b);
}

const localeFor = (tag) => LOCALES.find((l) => l.code === tag) ?? LOCALES.find((l) => sameLang(l.code, tag)) ?? LOCALES[0];

function detect() {
  for (const tag of navigator.languages?.length ? navigator.languages : [navigator.language || 'en']) {
    const hit = LOCALES.find((l) => sameLang(l.code, tag));
    if (hit) return hit.code;
  }
  return 'en';
}

const stored = store.get('lang');
let lang = typeof stored === 'string' && family(stored) ? stored : detect();
let locale = localeFor(lang);

/** Translate a key; functions in the table receive `args`. */
export function t(key, ...args) {
  const v = locale.strings[key] ?? en[key];
  if (typeof v === 'function') return v(...args);
  return v ?? key;
}

/** Label for a free-form value that may or may not be in a table (strategy, kind…). */
export function tv(table, value) {
  return locale.strings[table]?.[value] ?? en[table]?.[value] ?? value;
}

/** The language the user picked: any language tag, also one the viewer has no words of its own for. */
export function getLang() {
  return lang;
}

/** The locale the viewer's own words, numbers and language names are in. */
export function uiLocale() {
  return locale.code;
}

export function setLang(tag) {
  lang = tag;
  locale = localeFor(tag);
  store.set('lang', lang);
  document.documentElement.lang = lang;
}

const upperFirst = (s, loc) => (s ? s.charAt(0).toLocaleUpperCase(loc) + s.slice(1) : s);

/** A language under the name it calls itself: "日本語", "Français". */
export function langName(tag) {
  const own = LOCALES.find((l) => l.code === tag);
  if (own) return own.name;
  try {
    const name = new Intl.DisplayNames([tag], { type: 'language' }).of(tag);
    if (name && name !== tag) return upperFirst(name, tag);
  } catch {
    /* an unknown tag keeps its code */
  }
  return tag;
}

/** A language as the viewer's current language names it, for use inside a sentence. */
export function langNameHere(tag) {
  try {
    const name = new Intl.DisplayNames([locale.code], { type: 'language' }).of(tag);
    if (name && name !== tag) return name;
  } catch {
    /* fall through */
  }
  return langName(tag);
}

/** First letter upper case, for a sentence that starts with a name the language writes in lower case. */
export function sentence(text) {
  return upperFirst(text, locale.code);
}

/** A number the way the current language writes it, with at most two decimals (what `redesign check` prints). */
export function num(n) {
  if (n == null) return '–';
  try {
    return new Intl.NumberFormat(locale.code, { maximumFractionDigits: 2 }).format(n);
  } catch {
    return String(Math.round(n * 100) / 100);
  }
}

document.documentElement.lang = lang;
