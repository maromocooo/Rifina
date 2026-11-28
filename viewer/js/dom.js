/** Tiny DOM helpers — the viewer has no framework and no build step. */

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Create an element. `props` keys: class, dataset, style (object), on<Event>, attrs (object), text.
 * Children may be nodes, strings, null/false (skipped) or arrays of those.
 * @param {string} tag
 * @param {Record<string, any>} [props]
 * @param {...any} children
 * @returns {HTMLElement}
 */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  apply(el, props);
  append(el, children);
  return el;
}

/** Same as `h`, for SVG elements. */
export function s(tag, props = {}, ...children) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.setAttribute('class', v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else el.setAttribute(k, String(v));
  }
  append(el, children);
  return el;
}

function apply(el, props) {
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = Array.isArray(v) ? v.filter(Boolean).join(' ') : v;
    else if (k === 'text') el.textContent = v;
    else if (k === 'style' && typeof v === 'object') setStyle(el, v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'attrs') {
      for (const [a, av] of Object.entries(v)) {
        if (av != null && av !== false) el.setAttribute(a, av === true ? '' : String(av));
      }
    } else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k in el) el[k] = v;
    else el.setAttribute(k, String(v));
  }
}

/** Like Object.assign(el.style, …) but also accepts custom properties (`--name`). */
function setStyle(el, style) {
  for (const [k, v] of Object.entries(style)) {
    if (v == null) continue;
    if (k.startsWith('--')) el.style.setProperty(k, String(v));
    else el.style[k] = v;
  }
}

function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false || c === '') continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

/** Append children, skipping null/false (native `append` would print "null"). */
export function add(el, ...children) {
  append(el, children);
  return el;
}

/** Replace all children of `el`. */
export function mount(el, ...children) {
  el.replaceChildren();
  append(el, children);
  return el;
}

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** localStorage that never throws (private windows, blocked storage). */
export const store = {
  get(key, fallback = null) {
    try {
      // before 0.5.0 the tool was called redesign: a setting saved under that name still counts
      const v = localStorage.getItem(`rifina:${key}`) ?? localStorage.getItem(`redesign:${key}`);
      return v == null ? fallback : JSON.parse(v);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(`rifina:${key}`, JSON.stringify(value));
    } catch {
      /* storage unavailable: the preference just does not persist */
    }
  },
};
