// @ts-check

/**
 * @typedef {object} Theme
 * @property {'light'|'dark'} scheme
 * @property {Record<string, string>} colors
 * @property {'system'|'rounded'|'serif'|'mono'} font
 * @property {number} radius
 * @property {'compact'|'comfortable'|'spacious'} density
 * @property {string | null} css   extra stylesheet, relative to the design directory
 */

export const COLOR_KEYS = ['bg', 'surface', 'text', 'muted', 'accent', 'onAccent', 'border', 'success', 'warning', 'danger'];

const LIGHT = { bg: '#f2f2f7', surface: '#ffffff', text: '#111114', muted: '#6b6b76', accent: '#0a6cf5', onAccent: '#ffffff', border: '#d9d9e0', success: '#1f8a4c', warning: '#b76e00', danger: '#d12f2f' };
const DARK = { bg: '#0d0d10', surface: '#1b1b20', text: '#f4f4f6', muted: '#9a9aa6', accent: '#4c9bff', onAccent: '#04121f', border: '#2e2e36', success: '#4cc27f', warning: '#e0a43a', danger: '#ff6b6b' };

export const FONTS = {
  system: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Noto Sans CJK JP", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  rounded: 'ui-rounded, "SF Pro Rounded", "Hiragino Maru Gothic ProN", "Zen Maru Gothic", "Nunito", -apple-system, BlinkMacSystemFont, "Hiragino Sans", "Noto Sans JP", sans-serif',
  serif: 'ui-serif, "New York", "Hiragino Mincho ProN", "Yu Mincho", "Noto Serif JP", "Noto Serif CJK JP", Georgia, "Times New Roman", serif',
  mono: 'ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, "Hiragino Sans", "Noto Sans JP", monospace',
};

const DENSITY = { compact: 0.85, comfortable: 1, spacious: 1.15 };

/**
 * Fill in defaults. Unknown keys are kept in `colors` so custom tokens
 * (e.g. `accent2`) become `--rd-accent2`.
 * @param {any} raw
 * @returns {Theme}
 */
export function normalizeTheme(raw) {
  const t = raw && typeof raw === 'object' ? raw : {};
  const scheme = t.scheme === 'dark' ? 'dark' : 'light';
  const base = scheme === 'dark' ? DARK : LIGHT;
  /** @type {Record<string, string>} */
  const colors = { ...base };
  if (t.colors && typeof t.colors === 'object') {
    for (const [k, v] of Object.entries(t.colors)) {
      if (typeof v === 'string' && /^[A-Za-z][\w-]*$/.test(k) && isColor(v)) colors[k] = v.trim();
    }
  }
  return {
    scheme,
    colors,
    font: t.font in FONTS ? t.font : 'system',
    radius: Number.isFinite(t.radius) ? Math.max(0, Math.min(40, Number(t.radius))) : 12,
    density: t.density in DENSITY ? t.density : 'comfortable',
    css: typeof t.css === 'string' && t.css.trim() ? t.css.trim() : null,
  };
}

/** Only plain color values are allowed into the generated stylesheet. */
export function isColor(/** @type {string} */ v) {
  const s = v.trim();
  return /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(s) || /^(?:rgb|rgba|hsl|hsla|oklch|oklab|color)\([^;{}<>"']{1,80}\)$/.test(s);
}

/** CSS custom properties for a theme. */
export function themeCss(/** @type {Theme} */ theme) {
  const kebab = (/** @type {string} */ k) => k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
  const lines = Object.entries(theme.colors).map(([k, v]) => `  --rd-${kebab(k)}: ${v};`);
  const d = DENSITY[theme.density];
  lines.push(`  --rd-font: ${FONTS[theme.font]};`);
  lines.push(`  --rd-radius: ${theme.radius}px;`);
  lines.push(`  --rd-density: ${d};`);
  lines.push(`  color-scheme: ${theme.scheme};`);
  return `:root {\n${lines.join('\n')}\n}\n`;
}

/** @returns {[number, number, number] | null} */
export function parseHex(/** @type {string} */ hex) {
  const m = /^#([0-9a-fA-F]{3,8})$/.exec(hex.trim());
  if (!m) return null;
  let h = m[1];
  if (h.length === 3 || h.length === 4) h = h.split('').map((ch) => ch + ch).join('');
  if (h.length !== 6 && h.length !== 8) return null;
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

const NAMED = /** @type {Record<string, string>} */ ({
  black: '#000000', white: '#ffffff', gray: '#808080', grey: '#808080', silver: '#c0c0c0',
  red: '#ff0000', crimson: '#dc143c', orange: '#ffa500', gold: '#ffd700', yellow: '#ffff00',
  lime: '#00ff00', green: '#008000', teal: '#008080', cyan: '#00ffff', aqua: '#00ffff', turquoise: '#40e0d0',
  skyblue: '#87ceeb', blue: '#0000ff', navy: '#000080', indigo: '#4b0082', violet: '#ee82ee', purple: '#800080',
  rebeccapurple: '#663399', magenta: '#ff00ff', fuchsia: '#ff00ff', orchid: '#da70d6', pink: '#ffc0cb', hotpink: '#ff69b4', deeppink: '#ff1493',
});

/**
 * Hue (0–360), saturation and lightness (0–1) of a CSS color written as hex,
 * rgb(), hsl() or one of the common names. Null for anything else.
 * @param {string} color
 * @returns {{h: number, s: number, l: number} | null}
 */
export function toHsl(color) {
  const v = color.trim().toLowerCase();
  const hsl = /^hsla?\(\s*(-?[\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%/.exec(v);
  if (hsl) return { h: ((Number(hsl[1]) % 360) + 360) % 360, s: Math.min(1, Number(hsl[2]) / 100), l: Math.min(1, Number(hsl[3]) / 100) };
  /** @type {[number, number, number] | null} */
  let rgb = parseHex(NAMED[v] ?? v);
  if (!rgb) {
    const m = /^rgba?\(\s*([\d.]+%?)[\s,]+([\d.]+%?)[\s,]+([\d.]+%?)/.exec(v);
    if (!m) return null;
    const ch = (/** @type {string} */ x) => Math.max(0, Math.min(255, x.endsWith('%') ? (parseFloat(x) / 100) * 255 : parseFloat(x)));
    rgb = [ch(m[1]), ch(m[2]), ch(m[3])];
  }
  const [r, g, b] = rgb.map((x) => x / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? ((g - b) / d + (g < b ? 6 : 0)) * 60 : max === g ? ((b - r) / d + 2) * 60 : ((r - g) / d + 4) * 60;
  return { h, s, l };
}

function luminance(/** @type {[number, number, number]} */ rgb) {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio, or null when either color is not a hex value. */
export function contrast(/** @type {string} */ a, /** @type {string} */ b) {
  const ra = parseHex(a);
  const rb = parseHex(b);
  if (!ra || !rb) return null;
  const la = luminance(ra);
  const lb = luminance(rb);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * Contrast problems in a theme's text/background pairs.
 * @param {Theme} theme
 * @returns {{pair: string, ratio: number, min: number}[]}
 */
export function contrastIssues(theme) {
  const c = theme.colors;
  /** @type {[string, string, string, number][]} */
  const pairs = [
    ['text on bg', c.text, c.bg, 4.5],
    ['text on surface', c.text, c.surface, 4.5],
    ['muted on bg', c.muted, c.bg, 3],
    ['muted on surface', c.muted, c.surface, 3],
    ['onAccent on accent', c.onAccent, c.accent, 4.5],
    ['accent on bg', c.accent, c.bg, 3],
    ['accent on surface', c.accent, c.surface, 3],
  ];
  /** @type {{pair: string, ratio: number, min: number}[]} */
  const out = [];
  for (const [pair, fg, bg, min] of pairs) {
    const ratio = contrast(fg, bg);
    if (ratio != null && ratio < min) out.push({ pair, ratio: Math.round(ratio * 100) / 100, min });
  }
  return out;
}
