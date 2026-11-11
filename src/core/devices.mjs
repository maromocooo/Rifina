// @ts-check

/**
 * @typedef {object} Device
 * @property {string} id
 * @property {string} label
 * @property {number} width
 * @property {number} height
 * @property {'phone'|'tablet'|'browser'|'window'} frame
 * @property {'ios'|'android'|'web'|'desktop'} os
 */

/** @type {Record<string, Device>} */
export const DEVICES = {
  ios: { id: 'ios', label: 'iPhone', width: 390, height: 844, frame: 'phone', os: 'ios' },
  android: { id: 'android', label: 'Android', width: 412, height: 892, frame: 'phone', os: 'android' },
  ipad: { id: 'ipad', label: 'iPad', width: 820, height: 1180, frame: 'tablet', os: 'ios' },
  'android-tablet': { id: 'android-tablet', label: 'Android tablet', width: 800, height: 1280, frame: 'tablet', os: 'android' },
  web: { id: 'web', label: 'Web', width: 1280, height: 800, frame: 'browser', os: 'web' },
  'web-mobile': { id: 'web-mobile', label: 'Mobile web', width: 390, height: 844, frame: 'phone', os: 'web' },
  desktop: { id: 'desktop', label: 'Desktop app', width: 1200, height: 780, frame: 'window', os: 'desktop' },
};

/**
 * Accepts a preset name or `{width, height, frame?, os?}`.
 * @param {unknown} raw
 * @returns {{device: Device, problem: string | null}}
 */
export function normalizeDevice(raw) {
  if (raw == null) return { device: DEVICES.ios, problem: null };
  if (typeof raw === 'string') {
    const d = DEVICES[raw.toLowerCase()];
    if (d) return { device: d, problem: null };
    return { device: DEVICES.ios, problem: `unknown device "${raw}" (use one of: ${Object.keys(DEVICES).join(', ')}, or {"width","height"})` };
  }
  if (typeof raw === 'object') {
    const r = /** @type {any} */ (raw);
    const width = Number(r.width);
    const height = Number(r.height);
    if (!(width >= 160 && width <= 3840 && height >= 160 && height <= 3840)) {
      return { device: DEVICES.ios, problem: 'custom device needs width and height between 160 and 3840' };
    }
    const frame = ['phone', 'tablet', 'browser', 'window'].includes(r.frame) ? r.frame : width > 700 ? (width > height ? 'browser' : 'tablet') : 'phone';
    const os = ['ios', 'android', 'web', 'desktop'].includes(r.os) ? r.os : frame === 'browser' ? 'web' : 'ios';
    return { device: { id: 'custom', label: typeof r.label === 'string' ? r.label : `${width}×${height}`, width, height, frame, os }, problem: null };
  }
  return { device: DEVICES.ios, problem: 'device must be a preset name or {width, height}' };
}
