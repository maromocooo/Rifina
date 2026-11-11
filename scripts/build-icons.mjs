// Generates kit/icons.css from lucide-static (ISC). Run: npm run build:icons  (--check only compares)
// Each icon becomes a CSS mask, so it takes the current text color and needs no network.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'node_modules', 'lucide-static', 'icons');

/** Stable kit name → Lucide names to try (Lucide renames icons between releases). */
const ICONS = {
  home: ['house', 'home'], search: ['search'], plus: ['plus'], minus: ['minus'], close: ['x'], check: ['check'],
  'chevron-right': ['chevron-right'], 'chevron-left': ['chevron-left'], 'chevron-down': ['chevron-down'], 'chevron-up': ['chevron-up'],
  'arrow-left': ['arrow-left'], 'arrow-right': ['arrow-right'], 'arrow-up': ['arrow-up'], 'arrow-down': ['arrow-down'],
  more: ['ellipsis', 'more-horizontal'], 'more-vertical': ['ellipsis-vertical', 'more-vertical'], menu: ['menu'],
  settings: ['settings'], sliders: ['sliders-horizontal'], filter: ['funnel', 'filter'], sort: ['arrow-up-down'],
  user: ['user'], users: ['users'], heart: ['heart'], star: ['star'], bookmark: ['bookmark'], bell: ['bell'],
  calendar: ['calendar'], clock: ['clock'], timer: ['timer'], camera: ['camera'], image: ['image'],
  map: ['map'], pin: ['map-pin'], navigation: ['navigation'], compass: ['compass'],
  list: ['list'], grid: ['layout-grid'], table: ['table'], layers: ['layers'], dashboard: ['layout-dashboard'],
  'chart-bar': ['chart-column', 'bar-chart-3'], 'chart-line': ['chart-line', 'line-chart'], 'chart-pie': ['chart-pie', 'pie-chart'], activity: ['activity'],
  cart: ['shopping-cart'], bag: ['shopping-bag'], card: ['credit-card'], wallet: ['wallet'], receipt: ['receipt'],
  package: ['package'], truck: ['truck'], store: ['store'], percent: ['percent'], yen: ['japanese-yen'], dollar: ['dollar-sign'],
  edit: ['pencil'], trash: ['trash-2'], share: ['share'], upload: ['upload'], download: ['download'], copy: ['copy'],
  link: ['link'], external: ['external-link'], paperclip: ['paperclip'],
  info: ['info'], alert: ['circle-alert', 'alert-circle'], help: ['circle-help', 'help-circle'],
  'check-circle': ['circle-check', 'check-circle'], 'plus-circle': ['circle-plus', 'plus-circle'], circle: ['circle'], 'check-square': ['square-check', 'check-square'],
  play: ['play'], pause: ['pause'], stop: ['square'], skip: ['skip-forward'], shuffle: ['shuffle'], repeat: ['repeat'],
  mic: ['mic'], volume: ['volume-2'], music: ['music'], video: ['video'],
  message: ['message-circle'], chat: ['message-square'], mail: ['mail'], phone: ['phone'], send: ['send'],
  lock: ['lock'], unlock: ['lock-open', 'unlock'], key: ['key-round', 'key'], eye: ['eye'], 'eye-off': ['eye-off'], shield: ['shield-check'],
  login: ['log-in'], logout: ['log-out'], refresh: ['refresh-cw'], undo: ['undo-2'], history: ['history'],
  cloud: ['cloud'], sun: ['sun'], moon: ['moon'], rain: ['cloud-rain'], thermometer: ['thermometer'], droplet: ['droplet'], wind: ['wind'], zap: ['zap'], flame: ['flame'],
  book: ['book'], 'book-open': ['book-open'], library: ['library'], note: ['notebook-pen'], file: ['file-text'], folder: ['folder'], archive: ['archive'], inbox: ['inbox'],
  tag: ['tag'], flag: ['flag'], trophy: ['trophy'], award: ['award'], target: ['target'], gift: ['gift'], sparkles: ['sparkles'], crown: ['crown'], badge: ['badge-check'],
  barcode: ['scan-barcode'], qr: ['qr-code'], scan: ['scan-line'], flashlight: ['flashlight'], keyboard: ['keyboard'],
  dog: ['dog'], cat: ['cat'], paw: ['paw-print'], footprints: ['footprints'], bone: ['bone'],
  weight: ['weight'], scale: ['scale'], 'heart-pulse': ['heart-pulse'], dumbbell: ['dumbbell'],
  bike: ['bike'], car: ['car'], plane: ['plane'], bus: ['bus'], train: ['train-front'], utensils: ['utensils'], coffee: ['coffee'],
  grip: ['grip-vertical'], move: ['move'], expand: ['maximize-2'], collapse: ['minimize-2'],
  globe: ['globe'], languages: ['languages'], palette: ['palette'], smartphone: ['smartphone'], monitor: ['monitor'],
  wifi: ['wifi'], bluetooth: ['bluetooth'], battery: ['battery-medium', 'battery'],
  database: ['database'], code: ['code'], terminal: ['terminal'], bug: ['bug'],
  smile: ['smile'], 'thumbs-up': ['thumbs-up'], 'thumbs-down': ['thumbs-down'],
};

const encode = (svg) =>
  svg.replace(/"/g, "'").replace(/%/g, '%25').replace(/#/g, '%23').replace(/</g, '%3C').replace(/>/g, '%3E').replace(/\{/g, '%7B').replace(/\}/g, '%7D');

const rules = [];
const missing = [];
for (const [name, candidates] of Object.entries(ICONS)) {
  const file = candidates.map((c) => path.join(src, `${c}.svg`)).find((f) => fs.existsSync(f));
  if (!file) {
    missing.push(name);
    continue;
  }
  const raw = fs.readFileSync(file, 'utf8');
  const inner = raw
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<svg[^>]*>/, '')
    .replace(/<\/svg>/, '')
    .replace(/\s*\n\s*/g, '')
    .replace(/\s+\/>/g, '/>')
    .trim();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
  rules.push(`.rd-i-${name}{--rd-icon:url("data:image/svg+xml,${encode(svg)}")}`);
}
if (missing.length) {
  console.error(`Missing Lucide icons for: ${missing.join(', ')}`);
  process.exit(1);
}

const version = JSON.parse(fs.readFileSync(path.join(root, 'node_modules', 'lucide-static', 'package.json'), 'utf8')).version;
const header = `/*
 * redesign kit icons — generated by scripts/build-icons.mjs, do not edit by hand.
 * Icon shapes: Lucide ${version} (https://lucide.dev), ISC License,
 * Copyright (c) Lucide Icons and Contributors. Portions derived from Feather (MIT),
 * Copyright (c) 2013-present Cole Bemis. See THIRD_PARTY_NOTICES.md.
 *
 * Usage: <i class="rd-i rd-i-home"></i>  — inherits the text color; size with font-size or .is-lg / .is-xl
 */
.rd-i{display:inline-block;flex:none;width:1.25em;height:1.25em;vertical-align:-0.25em;background:currentColor;-webkit-mask:var(--rd-icon) center/contain no-repeat;mask:var(--rd-icon) center/contain no-repeat}
.rd-i.is-sm{width:1em;height:1em;vertical-align:-0.15em}
.rd-i.is-lg{width:1.75em;height:1.75em}
.rd-i.is-xl{width:3em;height:3em}
`;
const out = path.join(root, 'kit', 'icons.css');
const css = header + rules.join('\n') + '\n';
if (process.argv.includes('--check')) {
  // used by the tests: fail when the committed file is not what this script would write
  const current = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '';
  if (current !== css) {
    console.error('kit/icons.css is out of date. Run: npm run build:icons');
    process.exit(1);
  }
  console.log(`kit/icons.css is up to date (${rules.length} icons)`);
} else {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, css);
  console.log(`kit/icons.css: ${rules.length} icons, ${(Buffer.byteLength(css) / 1024).toFixed(1)} KB`);
}
