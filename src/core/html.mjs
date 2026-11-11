// @ts-check
/**
 * Tolerant scanner for the screen fragments agents write. It does not build a
 * DOM; it walks tags to collect the annotations redesign cares about
 * (`data-feature`, `data-goto`, …) plus a few lint facts.
 */

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const TAG_RE = /<!--[\s\S]*?-->|<(\/?)([A-Za-z][\w:-]*)((?:\s+[^\s"'=<>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>/g;
const ATTR_RE = /([^\s"'=<>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

/**
 * @typedef {object} Annotated
 * @property {string} tag
 * @property {number} line
 * @property {string[]} features   ids from data-feature
 * @property {string | null} goto  value of data-goto
 * @property {string | null} transition  value of data-transition
 * @property {string} label        best human label for the element
 */

/**
 * @typedef {object} HtmlScan
 * @property {Annotated[]} annotated
 * @property {string[]} classes        every class token used
 * @property {{kind: 'script'|'handler'|'external'|'iframe'|'document', detail: string, line: number}[]} issues
 * @property {number} elements
 * @property {boolean} empty
 */

/**
 * @param {string} html
 * @returns {HtmlScan}
 */
export function scanHtml(html) {
  /** @type {Annotated[]} */
  const annotated = [];
  /** @type {Set<string>} */
  const classes = new Set();
  /** @type {HtmlScan['issues']} */
  const issues = [];
  /** @type {{tag: string, entry: (Annotated & {text: string[], explicit: string | null}) | null}[]} */
  const stack = [];
  let elements = 0;
  let last = 0;

  const lineAt = (/** @type {number} */ i) => {
    let n = 1;
    for (let k = 0; k < i; k++) if (html.charCodeAt(k) === 10) n++;
    return n;
  };
  const addText = (/** @type {string} */ t) => {
    const clean = decodeEntities(t).replace(/\s+/g, ' ').trim();
    if (!clean) return;
    for (const s of stack) if (s.entry && s.entry.text.join(' ').length < 80) s.entry.text.push(clean);
  };
  const finish = (/** @type {(Annotated & {text: string[], explicit: string | null})} */ e) => {
    e.label = (e.explicit ?? e.text.join(' ')).replace(/\s+/g, ' ').trim();
  };

  if (/<!doctype|<html[\s>]/i.test(html)) issues.push({ kind: 'document', detail: 'full HTML document', line: 1 });

  TAG_RE.lastIndex = 0;
  for (let m = TAG_RE.exec(html); m; m = TAG_RE.exec(html)) {
    addText(html.slice(last, m.index));
    last = TAG_RE.lastIndex;
    if (m[0].startsWith('<!--')) continue;
    const closing = m[1] === '/';
    const tag = m[2].toLowerCase();

    if (closing) {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].tag === tag) {
          for (const dropped of stack.splice(i)) if (dropped.entry) finish(dropped.entry);
          break;
        }
      }
      continue;
    }

    elements++;
    /** @type {Record<string, string>} */
    const attrs = {};
    ATTR_RE.lastIndex = 0;
    for (let a = ATTR_RE.exec(m[3]); a; a = ATTR_RE.exec(m[3])) {
      attrs[a[1].toLowerCase()] = decodeEntities(a[2] ?? a[3] ?? a[4] ?? '');
    }
    for (const cls of (attrs.class ?? '').split(/\s+/)) if (cls) classes.add(cls);

    const line = () => lineAt(/** @type {number} */ (m.index));
    if (tag === 'script') issues.push({ kind: 'script', detail: '<script>', line: line() });
    if (tag === 'iframe' || tag === 'object' || tag === 'embed') issues.push({ kind: 'iframe', detail: `<${tag}>`, line: line() });
    for (const [name, value] of Object.entries(attrs)) {
      if (/^on[a-z]+$/.test(name)) issues.push({ kind: 'handler', detail: name, line: line() });
      if ((name === 'src' || name === 'href' || name === 'srcset' || name === 'poster') && /^(https?:)?\/\//i.test(value.trim())) {
        issues.push({ kind: 'external', detail: value.trim().slice(0, 80), line: line() });
      }
      if (name === 'style' && /url\(\s*['"]?(https?:)?\/\//i.test(value)) issues.push({ kind: 'external', detail: 'url() in style', line: line() });
    }

    const hasFeature = 'data-feature' in attrs;
    const hasGoto = 'data-goto' in attrs;
    /** @type {(Annotated & {text: string[], explicit: string | null}) | null} */
    let entry = null;
    if (hasFeature || hasGoto) {
      entry = {
        tag,
        line: line(),
        features: (attrs['data-feature'] ?? '').split(/[\s,]+/).filter(Boolean),
        goto: hasGoto ? attrs['data-goto'].trim() : null,
        transition: attrs['data-transition']?.trim() || null,
        label: '',
        text: [],
        explicit: attrs['data-label'] ?? attrs['aria-label'] ?? attrs.title ?? attrs.alt ?? attrs.placeholder ?? attrs.value ?? null,
      };
      annotated.push(entry);
    }

    const selfClosed = m[4] === '/' || VOID.has(tag);
    if (tag === 'script' || tag === 'style') {
      // raw-text elements: jump to the closing tag so their content is not parsed as markup
      const close = new RegExp(`</${tag}\\s*>`, 'i');
      const rest = html.slice(TAG_RE.lastIndex);
      const cm = close.exec(rest);
      if (tag === 'style' && cm && /url\(\s*['"]?(https?:)?\/\//i.test(rest.slice(0, cm.index))) {
        issues.push({ kind: 'external', detail: 'url() in <style>', line: line() });
      }
      const skip = cm ? cm.index + cm[0].length : rest.length;
      TAG_RE.lastIndex += skip;
      last = TAG_RE.lastIndex;
      if (entry) finish(entry);
      continue;
    }
    if (selfClosed) {
      if (entry) finish(entry);
    } else {
      stack.push({ tag, entry });
    }
  }
  addText(html.slice(last));
  for (const s of stack) if (s.entry) finish(s.entry);

  return {
    annotated: annotated.map(({ tag, line, features, goto, transition, label }) => ({ tag, line, features, goto, transition, label })),
    classes: [...classes],
    issues,
    elements,
    empty: elements === 0 && html.trim() === '',
  };
}

const ENTITIES = /** @type {Record<string, string>} */ ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' });

export function decodeEntities(/** @type {string} */ s) {
  return s.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (whole, body) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[body] ?? whole;
  });
}

export function escapeHtml(/** @type {unknown} */ s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * Defense in depth for fragments rendered in the viewer. The real guarantee is
 * the Content-Security-Policy on screen documents (no scripts, no network);
 * this removes the markup that would be blocked anyway, plus meta refreshes,
 * which CSP cannot stop.
 * @param {string} html
 */
export function sanitizeFragment(html) {
  return html
    .replace(/<script\b[\s\S]*?(?:<\/script\s*>|$)/gi, '')
    .replace(/<\/?(?:iframe|object|embed|base|meta|link)\b[^>]*>/gi, '')
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(\s(?:href|src|action|formaction|xlink:href)\s*=\s*)(["']?)\s*javascript:[^"'\s>]*\2/gi, '$1$2#$2');
}

/** Extract the <body> contents (and inline <style>) from a full document. */
export function bodyOf(/** @type {string} */ html) {
  if (!/<html[\s>]|<!doctype/i.test(html)) return html;
  const styles = [...html.matchAll(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi)].map((m) => m[0]).join('\n');
  const body = /<body\b[^>]*>([\s\S]*?)<\/body\s*>/i.exec(html);
  const inner = body ? body[1] : html.replace(/<head\b[\s\S]*?<\/head\s*>/i, '').replace(/<\/?(?:html|body|!doctype)[^>]*>/gi, '');
  return `${styles}\n${inner.replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, '')}`;
}
