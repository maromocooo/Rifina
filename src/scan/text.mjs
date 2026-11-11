// @ts-check
/**
 * Source-text helpers shared by the stack detectors.
 *
 * The detectors are deliberately regex-based: they produce *hints* (screen
 * candidates and navigation links) for the agent, not a compiler-grade model.
 * To keep the regexes honest we first "mask" comments and string contents with
 * spaces — offsets and line numbers stay identical to the original text, so a
 * match in the masked text can be read back from the original.
 */

/**
 * @typedef {object} LangSpec
 * @property {boolean} nestedBlock   block comments nest
 * @property {string[]} quotes       string delimiters, longest first
 * @property {boolean} [rawHash]     Swift-style #"raw"# strings
 * @property {string} [rawPrefix]    Dart-style r'raw' strings
 * @property {boolean} [chars]       'c' character literals (Kotlin/Java)
 * @property {'swift'|'dollar'|null} interp  interpolation syntax
 */

/** @type {Record<string, LangSpec>} */
const LANGS = {
  swift: { nestedBlock: true, quotes: ['"""', '"'], rawHash: true, interp: 'swift' },
  kotlin: { nestedBlock: true, quotes: ['"""', '"'], chars: true, interp: 'dollar' },
  java: { nestedBlock: false, quotes: ['"""', '"'], chars: true, interp: null },
  dart: { nestedBlock: true, quotes: ["'''", '"""', "'", '"'], rawPrefix: 'r', interp: 'dollar' },
};

const blank = (/** @type {string} */ s) => s.replace(/[^\n]/g, ' ');

/**
 * Replace comments and string *contents* with spaces (delimiters are kept).
 * The result has exactly the same length and line breaks as the input.
 * @param {string} text
 * @param {keyof typeof LANGS} lang
 */
export function maskSource(text, lang) {
  const spec = LANGS[lang];
  const n = text.length;
  /** @type {string[]} */
  const out = [];
  let i = 0;
  let codeStart = 0;
  const flushCode = (/** @type {number} */ end) => {
    if (end > codeStart) out.push(text.slice(codeStart, end));
  };

  while (i < n) {
    const ch = text[i];

    // line comment
    if (ch === '/' && text[i + 1] === '/') {
      flushCode(i);
      let j = text.indexOf('\n', i);
      if (j === -1) j = n;
      out.push(blank(text.slice(i, j)));
      i = codeStart = j;
      continue;
    }

    // block comment
    if (ch === '/' && text[i + 1] === '*') {
      flushCode(i);
      let depth = 1;
      let j = i + 2;
      while (j < n && depth > 0) {
        if (spec.nestedBlock && text[j] === '/' && text[j + 1] === '*') {
          depth++;
          j += 2;
        } else if (text[j] === '*' && text[j + 1] === '/') {
          depth--;
          j += 2;
        } else j++;
      }
      out.push(blank(text.slice(i, j)));
      i = codeStart = j;
      continue;
    }

    // character literal: 'a', '\n', '\u0041'
    if (spec.chars && ch === "'") {
      const m = /^'(?:\\u[0-9a-fA-F]{4}|\\.|[^'\\\n])'/.exec(text.slice(i, i + 9));
      if (m) {
        flushCode(i);
        out.push("'" + blank(m[0].slice(1, -1)) + "'");
        i = codeStart = i + m[0].length;
        continue;
      }
    }

    // string literal
    let hashes = 0;
    let raw = false;
    let qi = i;
    if (spec.rawHash && ch === '#') {
      while (text[qi] === '#') qi++;
      hashes = qi - i;
    } else if (spec.rawPrefix && ch === spec.rawPrefix && !/[\w$]/.test(text[i - 1] ?? '')) {
      qi = i + 1;
      raw = true;
    }
    const quote = spec.quotes.find((q) => text.startsWith(q, qi));
    if (quote && (qi === i || hashes > 0 || raw)) {
      flushCode(i);
      const closer = quote + '#'.repeat(hashes);
      const escape = '\\' + '#'.repeat(hashes);
      const multiline = quote.length === 3;
      let j = qi + quote.length;
      const contentStart = j;
      let closed = false;
      while (j < n) {
        if (text.startsWith(closer, j)) {
          closed = true;
          break;
        }
        if (!multiline && text[j] === '\n') break; // unterminated single-line string
        if (!raw && text.startsWith(escape, j)) {
          const after = j + escape.length;
          if (spec.interp === 'swift' && text[after] === '(') {
            j = skipBalanced(text, after, '(', ')');
            continue;
          }
          j = after + 1;
          continue;
        }
        if (spec.interp === 'dollar' && !raw && text[j] === '$' && text[j + 1] === '{') {
          j = skipBalanced(text, j + 1, '{', '}');
          continue;
        }
        j++;
      }
      out.push(text.slice(i, contentStart));
      out.push(blank(text.slice(contentStart, j)));
      if (closed) {
        out.push(closer);
        j += closer.length;
      }
      i = codeStart = j;
      continue;
    }

    i++;
  }
  flushCode(n);
  return out.join('');
}

/** Index just past the bracket that closes the one at `open` (naive, used inside strings). */
function skipBalanced(/** @type {string} */ text, /** @type {number} */ open, /** @type {string} */ o, /** @type {string} */ cl) {
  let depth = 0;
  for (let j = open; j < text.length; j++) {
    if (text[j] === o) depth++;
    else if (text[j] === cl) {
      depth--;
      if (depth === 0) return j + 1;
    } else if (text[j] === '\n' && depth === 0) return j;
  }
  return text.length;
}

const CLOSERS = /** @type {Record<string, string>} */ ({ '{': '}', '(': ')', '[': ']', '<': '>' });

/**
 * Index of the bracket matching the one at `open` in masked text, or -1.
 * @param {string} masked
 * @param {number} open
 */
export function matchClose(masked, open) {
  const o = masked[open];
  const cl = CLOSERS[o];
  if (!cl) return -1;
  let depth = 0;
  for (let j = open; j < masked.length; j++) {
    const ch = masked[j];
    if (ch === o) depth++;
    else if (ch === cl) {
      depth--;
      if (depth === 0) return j;
    }
  }
  return -1;
}

/** Skip whitespace (including newlines) starting at `i`. */
export function skipWs(/** @type {string} */ text, /** @type {number} */ i) {
  while (i < text.length && /\s/.test(text[i])) i++;
  return i;
}

/**
 * Line-number lookup for offsets.
 * @param {string} text
 */
export function lineIndex(text) {
  /** @type {number[]} */
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) starts.push(i + 1);
  return (/** @type {number} */ offset) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
}

/**
 * Read the string literal that starts at or after `from` in the original text,
 * provided only whitespace separates it from `from`. Returns null for
 * non-literal arguments (variables, interpolated strings, …).
 * @param {string} original
 * @param {string} masked
 * @param {number} from
 */
export function stringLiteralAt(original, masked, from) {
  const i = skipWs(masked, from);
  if (masked[i] !== '"' && masked[i] !== "'") return null;
  const q = masked[i];
  if (masked.startsWith(q.repeat(3), i)) return null; // multi-line literal: not a label
  const end = masked.indexOf(q, i + 1);
  if (end === -1) return null;
  const value = original.slice(i + 1, end);
  if (/\\\(|\$\{|\$[A-Za-z_]/.test(value)) return null; // interpolated
  return value.replace(/\\(["'\\])/g, '$1').replace(/\\n/g, ' ').trim() || null;
}

/**
 * Strip JS/TS comments heuristically (strings are left intact because the web
 * detectors need route strings). `//` only counts as a comment at the start of
 * a line or after whitespace, which keeps `https://…` URLs alive.
 * @param {string} text
 */
export function stripJsComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/(^|[\s;{}(),])\/\/[^\n]*/g, (m, pre) => pre + blank(m.slice(pre.length)));
}

/** Push `value` once, preserving order, up to `max` entries. */
export function pushUnique(/** @type {string[]} */ arr, /** @type {string | null | undefined} */ value, max = Infinity) {
  if (value && !arr.includes(value) && arr.length < max) arr.push(value);
}
