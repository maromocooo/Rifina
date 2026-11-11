// @ts-check
import path from 'node:path';
import { stripJsComments, pushUnique } from './text.mjs';

/** @typedef {import('./index.mjs').ScanContext} ScanContext */
/** @typedef {import('./index.mjs').Candidate} Candidate */
/** @typedef {import('./index.mjs').Link} Link */
/** @typedef {import('./index.mjs').DetectorResult} DetectorResult */
/** @typedef {import('./index.mjs').Hint} Hint */
/** @typedef {import('./walk.mjs').FileEntry} FileEntry */

const CODE_EXT = new Set(['.tsx', '.ts', '.jsx', '.js', '.mjs', '.vue', '.svelte', '.astro', '.mdx']);
const RESOLVE_EXT = ['', '.tsx', '.ts', '.jsx', '.js', '.vue', '.svelte', '.astro', '/index.tsx', '/index.ts', '/index.jsx', '/index.js', '/index.vue'];

const SIGNALS = /** @type {[string, RegExp][]} */ ([
  ['form', /<form\b|<Form\b|useForm\s*\(|handleSubmit\b/],
  ['input', /<(input|textarea|select|Input|Textarea|Select|TextInput)\b/],
  ['table', /<(table|Table|DataTable|DataGrid)\b/],
  ['list', /<(FlatList|SectionList|FlashList|ul|ol)\b|\.map\s*\(\s*\(?\w+/],
  ['dialog', /<(dialog|Dialog|Modal|AlertDialog|Drawer|Sheet|Popover)\b/],
  ['tabs', /<(Tabs|TabList|TabPanel|Tab\.Navigator)\b/],
  ['search', /type=["']search["']|<Search\w*\b|placeholder=["'][^"']*(search|検索)/i],
  ['upload', /type=["']file["']|<Dropzone\b|useDropzone\b|ImagePicker\b/],
  ['chart', /<(\w*Chart|ResponsiveContainer|Sparkline)\b|from ['"](recharts|chart\.js|d3|victory[\w-]*|@nivo\/\w+)['"]/],
  ['map', /<(MapView|GoogleMap|Map|MapContainer)\b|from ['"](react-native-maps|mapbox-gl|leaflet|@react-google-maps\/api)['"]/],
  ['auth', /\b(signIn|signOut|useSession|useAuth|useUser|getServerSession|supabase\.auth|onAuthStateChanged)\b/],
  ['payment', /\b(loadStripe|Stripe|PaymentElement|CardElement|EmbeddedCheckout|RevenueCat|Purchases\.)\b|from ['"]@?stripe\b/],
  ['editor', /<(Editor|RichText\w*|CodeMirror|MonacoEditor)\b|contentEditable/],
  ['data-fetching', /\b(useQuery|useSWR|useMutation|getServerSideProps|getStaticProps|useLoaderData|useAsyncData|useFetch)\b|\bfetch\s*\(/],
  ['pagination', /<Pagination\b|onEndReached|IntersectionObserver|useInfiniteQuery/],
  ['camera', /\b(CameraView|expo-camera|getUserMedia|BarCodeScanner)\b/],
  ['notifications', /\b(expo-notifications|Notification\.requestPermission|messaging\(\))\b/],
]);

/**
 * Web + React Native detector: file-based routers (Next, Expo Router, Nuxt,
 * SvelteKit, Astro, Remix), config-based routers (React Router, Vue Router,
 * Angular, React Navigation) and plain HTML sites.
 * @param {ScanContext} ctx
 * @returns {DetectorResult | null}
 */
export function detectWeb(ctx) {
  const pkgFiles = ctx.files.filter((f) => f.name === 'package.json');
  /** @type {Set<string>} */
  const deps = new Set();
  /** @type {string[]} */
  const pkgDirs = [];
  /** @type {import('./index.mjs').AppInfo} */
  const app = {};
  for (const f of pkgFiles.sort((a, b) => a.rel.length - b.rel.length)) {
    try {
      const json = JSON.parse(ctx.read(f) ?? '{}');
      for (const k of Object.keys({ ...json.dependencies, ...json.devDependencies, ...json.peerDependencies })) deps.add(k);
      pkgDirs.push(path.posix.dirname(f.rel) === '.' ? '' : path.posix.dirname(f.rel));
      if (typeof json.name === 'string' && !app.name) app.name = json.name;
    } catch {
      /* unreadable package.json: ignore */
    }
  }
  const has = (/** @type {string} */ d) => deps.has(d);
  const code = ctx.files.filter((f) => CODE_EXT.has(f.ext) && !f.test && !/\.d\.ts$/.test(f.name) && !/\.config\.[a-z]+$/.test(f.name));
  const htmlFiles = ctx.files.filter((f) => f.ext === '.html' && !f.test);
  if (code.length === 0 && htmlFiles.length === 0) return null;

  const fileSet = new Set(ctx.files.map((f) => f.rel));
  /** @type {Map<string, FileEntry>} */
  const fileByRel = new Map(ctx.files.map((f) => [f.rel, f]));
  const W = new Workspace(ctx, fileSet, fileByRel, pkgDirs);

  /** @type {Map<string, Candidate>} */
  const routes = new Map();
  /** @type {import('./index.mjs').StackInfo[]} */
  const stacks = [];
  /** @type {Hint[]} */
  const hints = [];
  /** @type {string | null} */
  let entry = null;

  const add = (/** @type {Candidate} */ cand) => {
    if (!routes.has(cand.key)) routes.set(cand.key, cand);
    return /** @type {Candidate} */ (routes.get(cand.key));
  };

  // ---- file-based routers -------------------------------------------------
  /** @type {{id: string, platform: string, root: RegExp, toRoute: (rel: string, f: FileEntry) => string | null, layout?: RegExp}[]} */
  const fileRouters = [];
  if (has('expo-router')) {
    fileRouters.push({ id: 'expo-router', platform: 'cross-platform', root: /^(.*\/)?(src\/)?app\//, toRoute: expoRoute, layout: /(^|\/)_layout\.[jt]sx?$/ });
  } else if (has('next')) {
    fileRouters.push({ id: 'nextjs-app', platform: 'web', root: /^(.*\/)?(src\/)?app\//, toRoute: nextAppRoute, layout: /(^|\/)(layout|template)\.[jt]sx?$/ });
    fileRouters.push({ id: 'nextjs-pages', platform: 'web', root: /^(.*\/)?(src\/)?pages\//, toRoute: nextPagesRoute, layout: /(^|\/)_app\.[jt]sx?$/ });
  }
  if (has('nuxt') || has('nuxt3')) {
    fileRouters.push({ id: 'nuxt', platform: 'web', root: /^(.*\/)?(app\/)?pages\//, toRoute: (r) => (/\.vue$/.test(r) ? genericFileRoute(r) : null), layout: /(^|\/)(layouts\/[^/]+|app)\.vue$/ });
  }
  if (has('@sveltejs/kit')) {
    fileRouters.push({ id: 'sveltekit', platform: 'web', root: /^(.*\/)?src\/routes\//, toRoute: svelteRoute, layout: /(^|\/)\+layout\.svelte$/ });
  }
  if (has('astro')) {
    fileRouters.push({ id: 'astro', platform: 'web', root: /^(.*\/)?src\/pages\//, toRoute: (r) => (/\.(astro|mdx?|html)$/.test(r) ? genericFileRoute(r) : null), layout: /(^|\/)layouts\/[^/]+\.astro$/ });
  }
  if (has('@remix-run/react') || has('@remix-run/node') || has('@react-router/dev')) {
    fileRouters.push({ id: 'remix', platform: 'web', root: /^(.*\/)?app\/routes\//, toRoute: remixRoute, layout: /(^|\/)app\/root\.[jt]sx?$/ });
  }

  /** @type {{file: FileEntry, router: string}[]} */
  const layouts = [];
  /** @type {string[]} */
  const contentPages = [];
  const pageFiles = fileRouters.length ? [...code, ...ctx.files.filter((f) => f.ext === '.md' && !f.test)] : [];
  for (const fr of fileRouters) {
    let count = 0;
    for (const f of pageFiles) {
      const m = fr.root.exec(f.rel);
      if (fr.layout && fr.layout.test(f.rel)) layouts.push({ file: f, router: fr.id });
      if (!m) continue;
      const inner = f.rel.slice(m[0].length);
      const route = fr.toRoute(inner, f);
      if (route == null) continue;
      // Markdown pages are content poured into a shared template, not screens to design one by one.
      if (f.ext === '.md' || f.ext === '.mdx') {
        pushUnique(contentPages, route);
        continue;
      }
      count++;
      const cand = add(newCandidate(route, fr.id, f.rel));
      cand.route = route;
      cand.role = 'screen';
      cand.likelihood = 'high';
      cand.reasons.push('file-based route');
      W.describe(f, cand);
    }
    if (count) stacks.push({ id: fr.id, platform: fr.platform, evidence: [`${count} route files`] });
  }
  if (fileRouters.some((r) => r.id === 'expo-router')) expoLayouts(W, layouts, routes, hints);
  if (contentPages.length) {
    const shown = contentPages.slice(0, 8).join(', ');
    hints.push({ kind: 'note', label: `Markdown content pages (${contentPages.length}): ${shown}${contentPages.length > 8 ? ', …' : ''} — they share page templates; inventory each template once` });
  }

  // ---- config-based routers ------------------------------------------------
  if (has('react-router') || has('react-router-dom') || has('wouter') || has('@tanstack/react-router')) {
    let count = 0;
    for (const f of code) {
      const raw = ctx.read(f);
      if (!raw || !/<Route\b|createBrowserRouter|createHashRouter|createMemoryRouter|useRoutes\s*\(|RouteObject/.test(raw)) continue;
      const text = stripJsComments(raw);
      const imports = W.importMap(f, text);
      const found = [...jsxRoutes(text), ...(/createBrowserRouter|createHashRouter|createMemoryRouter|useRoutes\s*\(|RouteObject/.test(text) ? objectRoutes(text) : [])];
      for (const r of found) {
        const key = routeKey(r);
        const target = r.importPath ? W.resolve(f.rel, r.importPath) : r.component ? imports.get(r.component) ?? null : null;
        const cand = add(newCandidate(key, 'react-router', target ?? f.rel, target ? 1 : r.line));
        cand.route = canonicalPath(r.path);
        classifyRoute(cand, r);
        if (r.component) pushUnique(cand.signals, `component:${r.component}`);
        const tf = target ? fileByRel.get(target) : null;
        if (tf) W.describe(tf, cand);
        count++;
      }
    }
    if (count) stacks.push({ id: 'react-router', platform: 'web', evidence: [`${count} routes`] });
  }

  if (has('vue-router') && !has('nuxt') && !has('nuxt3')) {
    let count = 0;
    /** @type {Map<string, string>} */
    const byRouteName = new Map();
    for (const f of code) {
      const raw = ctx.read(f);
      if (!raw || !/createRouter\s*\(|new\s+VueRouter\s*\(|RouteRecordRaw/.test(raw)) continue;
      const text = stripJsComments(raw);
      const imports = W.importMap(f, text);
      for (const r of objectRoutes(text)) {
        const key = routeKey(r);
        const target = r.importPath ? W.resolve(f.rel, r.importPath) : r.component ? imports.get(r.component) ?? null : null;
        const cand = add(newCandidate(key, 'vue-router', target ?? f.rel, target ? 1 : r.line));
        cand.route = canonicalPath(r.path);
        classifyRoute(cand, r);
        if (r.name) byRouteName.set(r.name, key);
        const tf = target ? fileByRel.get(target) : null;
        if (tf) W.describe(tf, cand);
        count++;
      }
    }
    W.routeNames = byRouteName;
    if (count) stacks.push({ id: 'vue-router', platform: 'web', evidence: [`${count} routes`] });
  }

  if (has('@angular/router')) {
    let count = 0;
    for (const f of code) {
      if (!/(routes|routing)(\.module)?\.ts$/.test(f.name)) continue;
      const raw = ctx.read(f);
      if (!raw) continue;
      const text = stripJsComments(raw);
      const imports = W.importMap(f, text);
      for (const r of objectRoutes(text)) {
        const key = routeKey(r);
        const target = r.importPath ? W.resolve(f.rel, r.importPath) : r.component ? imports.get(r.component) ?? null : null;
        const cand = add(newCandidate(key, 'angular', target ?? f.rel, target ? 1 : r.line));
        cand.route = canonicalPath(r.path);
        classifyRoute(cand, r);
        const tf = target ? fileByRel.get(target) : null;
        if (tf) {
          W.describe(tf, cand);
          const tpl = fileByRel.get(tf.rel.replace(/\.ts$/, '.html'));
          if (tpl) W.describe(tpl, cand);
        }
        count++;
      }
    }
    if (count) stacks.push({ id: 'angular', platform: 'web', evidence: [`${count} routes`] });
  }

  if (has('@react-navigation/native') && !has('expo-router')) {
    const res = reactNavigation(W, code, add);
    if (res.count) {
      stacks.push({ id: 'react-navigation', platform: 'cross-platform', evidence: [`${res.count} screens`] });
      entry ??= res.entry;
    }
  }

  // ---- plain HTML ------------------------------------------------------------
  if (routes.size === 0 && htmlFiles.length > 0 && htmlFiles.length <= 200) {
    for (const f of htmlFiles) {
      const cand = add(newCandidate('/' + f.rel, 'html', f.rel));
      cand.route = '/' + f.rel;
      cand.role = 'screen';
      cand.likelihood = 'high';
      cand.reasons.push('HTML page');
      W.describe(f, cand, { followImports: false });
    }
    stacks.push({ id: 'html', platform: 'web', evidence: [`${htmlFiles.length} HTML files`] });
    const home = routes.get('/index.html');
    if (!app.name && home?.title) app.name = home.title;
  }

  if (routes.size === 0) return null;

  // ---- links -----------------------------------------------------------------
  const keys = [...routes.keys()];
  /** @type {Map<string, {target: string, through: string, count: Set<string>}>} */
  const shared = new Map();
  for (const cand of routes.values()) {
    for (const raw of W.rawLinks.get(cand.key) ?? []) {
      const to = W.matchTarget(raw.target, keys, cand);
      if (!to || to === cand.key) continue;
      const link = /** @type {Link} */ ({ to, via: raw.via, line: raw.line, ...(raw.label ? { label: raw.label } : {}), ...(raw.through ? { through: raw.through } : {}) });
      if (!cand.links.some((l) => l.to === to && l.via === link.via)) cand.links.push(link);
      if (raw.through) {
        const k = `${raw.through}→${to}`;
        if (!shared.has(k)) shared.set(k, { target: to, through: raw.through, count: new Set() });
        /** @type {{count: Set<string>}} */ (shared.get(k)).count.add(cand.key);
      }
    }
  }

  // Links contributed by the same shared component on most pages are global navigation, not per-page transitions.
  const screenCount = [...routes.values()].filter((r) => r.role === 'screen').length;
  /** @type {Map<string, Set<string>>} */
  const globalNav = new Map();
  for (const s of shared.values()) {
    if (screenCount >= 4 && s.count.size >= Math.max(3, Math.ceil(screenCount * 0.6))) {
      if (!globalNav.has(s.through)) globalNav.set(s.through, new Set());
      /** @type {Set<string>} */ (globalNav.get(s.through)).add(s.target);
      for (const cand of routes.values()) cand.links = cand.links.filter((l) => !(l.through === s.through && l.to === s.target));
    }
  }

  // Layout files: their links apply to every page beneath them.
  for (const l of layouts) {
    const links = W.linksOf(l.file, { followImports: true });
    const targets = new Set();
    for (const raw of links) {
      const to = W.matchTarget(raw.target, keys, null);
      if (to) targets.add(to);
    }
    if (targets.size) {
      if (!globalNav.has(l.file.rel)) globalNav.set(l.file.rel, new Set());
      for (const t of targets) /** @type {Set<string>} */ (globalNav.get(l.file.rel)).add(t);
    }
  }
  for (const [file, targets] of globalNav) {
    hints.push({ kind: 'navigation', label: `Global navigation in ${file}: ${[...targets].sort().join(', ')}`, file });
    for (const cand of routes.values()) cand.links = cand.links.filter((l) => !(targets.has(l.to) && l.via === 'link' && l.through));
  }

  if (!entry) entry = routes.has('/') ? '/' : routes.has('/index.html') ? '/index.html' : null;

  const notable = [...deps].filter((d) => /^(tailwindcss|@mui\/material|@chakra-ui\/react|@radix-ui\/themes|antd|bootstrap|@mantine\/core|daisyui|react-native-paper|nativewind|tamagui|@shopify\/restyle|styled-components|@emotion\/react|next-auth|@clerk\/\w+|@supabase\/supabase-js|firebase|stripe|@stripe\/\w+|expo-notifications|expo-camera|expo-location|react-native-maps|@tanstack\/react-query|swr|zustand|@reduxjs\/toolkit|pinia|i18next|next-intl|vue-i18n)$/.test(d) || /^@shadcn/.test(d));
  if (notable.length) hints.push({ kind: 'system', label: `Notable packages: ${notable.sort().join(', ')}` });
  if (fileSet.has('components.json') || [...fileSet].some((f) => /(^|\/)components\/ui\/button\.[jt]sx$/.test(f))) {
    hints.push({ kind: 'system', label: 'UI kit: shadcn/ui components present' });
  }

  return { stacks, candidates: [...routes.values()], hints, entry, app };
}

/** @returns {Candidate} */
function newCandidate(/** @type {string} */ key, /** @type {string} */ stack, /** @type {string} */ file, line = 1) {
  return { key, stack, file, line, role: 'screen', likelihood: 'high', signals: [], texts: [], links: [], reasons: [] };
}

/**
 * @typedef {object} RawLink
 * @property {string} target
 * @property {Link['via']} via
 * @property {number} line
 * @property {string} [label]
 * @property {string} [through]
 */

/** Per-scan cache of parsed source files. */
class Workspace {
  /**
   * @param {ScanContext} ctx
   * @param {Set<string>} fileSet
   * @param {Map<string, FileEntry>} fileByRel
   * @param {string[]} pkgDirs
   */
  constructor(ctx, fileSet, fileByRel, pkgDirs) {
    this.ctx = ctx;
    this.fileSet = fileSet;
    this.fileByRel = fileByRel;
    this.pkgDirs = pkgDirs;
    /** @type {Map<string, {links: RawLink[], imports: string[]}>} */
    this.cache = new Map();
    /** @type {Map<string, RawLink[]>} */
    this.rawLinks = new Map();
    /** @type {Map<string, string>} */
    this.routeNames = new Map();
  }

  /** Nearest package root for a file ('' = scan root). */
  pkgRoot(/** @type {string} */ rel) {
    let best = '';
    for (const d of this.pkgDirs) if (d && (rel === d || rel.startsWith(d + '/')) && d.length > best.length) best = d;
    return best;
  }

  /** Resolve an import specifier to a file in the tree, or null. */
  resolve(/** @type {string} */ fromRel, /** @type {string} */ spec) {
    /** @type {string[]} */
    const bases = [];
    if (spec.startsWith('.')) bases.push(path.posix.normalize(path.posix.join(path.posix.dirname(fromRel), spec)));
    else if (/^[@~]\//.test(spec)) {
      const root = this.pkgRoot(fromRel);
      const tail = spec.slice(2);
      bases.push(path.posix.join(root, 'src', tail), path.posix.join(root, tail), path.posix.join(root, 'app', tail));
    } else if (/^(src|app|components|lib|features|screens|pages|views)\//.test(spec)) {
      bases.push(path.posix.join(this.pkgRoot(fromRel), spec));
    } else return null;
    for (const b of bases) for (const ext of RESOLVE_EXT) if (this.fileSet.has(b + ext)) return b + ext;
    return null;
  }

  /** identifier → resolved file, for static and lazy imports. */
  importMap(/** @type {FileEntry} */ f, /** @type {string} */ text) {
    /** @type {Map<string, string>} */
    const map = new Map();
    for (const m of text.matchAll(/\bimport\s+(?:type\s+)?([^'";]+?)\s+from\s*['"]([^'"]+)['"]/g)) {
      const file = this.resolve(f.rel, m[2]);
      if (!file) continue;
      for (const id of m[1].replace(/[{}*]/g, ' ').split(/[\s,]+/)) {
        if (/^[A-Za-z_$][\w$]*$/.test(id) && id !== 'as' && id !== 'type') map.set(id, file);
      }
    }
    for (const m of text.matchAll(/\b(?:const|let|var)\s+(\w+)\s*=\s*(?:React\.)?(?:lazy|loadable|dynamic|defineAsyncComponent)\s*\(\s*(?:async\s*)?\(\s*\)\s*=>\s*import\s*\(\s*['"]([^'"]+)['"]/g)) {
      const file = this.resolve(f.rel, m[2]);
      if (file) map.set(m[1], file);
    }
    return map;
  }

  /** Parse one file once: its own navigation links and its local imports. */
  parse(/** @type {FileEntry} */ f) {
    const hit = this.cache.get(f.rel);
    if (hit) return hit;
    const raw = this.ctx.read(f);
    /** @type {{links: RawLink[], imports: string[]}} */
    const out = { links: [], imports: [] };
    this.cache.set(f.rel, out);
    if (!raw) return out;
    const text = f.ext === '.html' ? raw : stripJsComments(raw);
    out.links = extractLinks(text);
    if (f.ext !== '.html') {
      for (const m of text.matchAll(/\b(?:import|from)\s*\(?\s*['"]([^'"]+)['"]/g)) {
        const file = this.resolve(f.rel, m[1]);
        if (file && file !== f.rel && CODE_EXT.has(path.posix.extname(file))) pushUnique(out.imports, file);
      }
    }
    return out;
  }

  /**
   * Links of a file plus those of the local modules it imports (depth-limited).
   * @param {FileEntry} f
   * @param {{followImports?: boolean}} [opts]
   * @returns {RawLink[]}
   */
  linksOf(f, opts = {}) {
    const own = this.parse(f);
    /** @type {RawLink[]} */
    const all = own.links.map((l) => ({ ...l }));
    if (opts.followImports === false) return all;
    const seen = new Set([f.rel]);
    let frontier = own.imports;
    for (let depth = 0; depth < 3 && frontier.length && seen.size < 80; depth++) {
      /** @type {string[]} */
      const next = [];
      for (const rel of frontier) {
        if (seen.has(rel)) continue;
        seen.add(rel);
        const entry = this.fileByRel.get(rel);
        if (!entry) continue;
        const parsed = this.parse(entry);
        for (const l of parsed.links) all.push({ ...l, through: rel });
        next.push(...parsed.imports);
      }
      frontier = next;
    }
    return all;
  }

  /**
   * Fill title / signals / texts from a route's own file and queue its links.
   * @param {FileEntry} f
   * @param {Candidate} cand
   * @param {{followImports?: boolean}} [opts]
   */
  describe(f, cand, opts = {}) {
    const raw = this.ctx.read(f);
    if (!raw) return;
    const text = f.ext === '.html' ? raw : stripJsComments(raw);
    if (!cand.title) {
      const t = extractTitle(text);
      if (t) cand.title = t;
    }
    for (const [name, re] of SIGNALS) if (re.test(text)) pushUnique(cand.signals, name);
    for (const t of extractTexts(text)) pushUnique(cand.texts, t, 16);
    const list = this.rawLinks.get(cand.key) ?? [];
    list.push(...this.linksOf(f, opts));
    this.rawLinks.set(cand.key, list);
  }

  /**
   * Map a link target to a known route key.
   * @param {string} target
   * @param {string[]} keys
   * @param {Candidate | null} from
   */
  matchTarget(target, keys, from) {
    if (target.startsWith('name:')) {
      const byName = this.routeNames.get(target.slice(5));
      if (byName) return byName;
      return keys.find((k) => k === target.slice(5)) ?? null; // React Navigation screen names
    }
    let t = target.split(/[?#]/)[0];
    if (!t.startsWith('/')) {
      if (/\.html?$/.test(t) && from) t = '/' + path.posix.normalize(path.posix.join(path.posix.dirname(from.file), t));
      else return keys.find((k) => k === t) ?? null;
    }
    if (t.length > 1) t = t.replace(/\/+$/, '');
    if (keys.includes(t)) return t;
    const segs = t.split('/');
    let best = null;
    let bestScore = -1;
    for (const k of keys) {
      const ks = k.split('/');
      let score = 0;
      let ok = true;
      for (let i = 0; i < ks.length; i++) {
        const ksg = ks[i];
        if (/^\[\[?\.\.\./.test(ksg)) {
          score += 0.1;
          break;
        }
        if (i >= segs.length) {
          ok = false;
          break;
        }
        if (ksg === segs[i]) score += 2;
        else if (/^\[.+\]$/.test(ksg) && segs[i] !== '') score += 1;
        else {
          ok = false;
          break;
        }
        if (i === ks.length - 1 && segs.length !== ks.length) ok = false;
      }
      if (ok && score > bestScore) {
        best = k;
        bestScore = score;
      }
    }
    return best;
  }
}

/**
 * Navigation targets in JSX / Vue / Svelte / HTML source.
 * @param {string} text
 * @returns {RawLink[]}
 */
export function extractLinks(text) {
  /** @type {RawLink[]} */
  const out = [];
  const lineAt = (/** @type {number} */ i) => text.slice(0, i).split('\n').length;
  const push = (/** @type {string} */ target, /** @type {Link['via']} */ via, /** @type {number} */ index) => {
    const t = normalizeTarget(target);
    if (t && !out.some((l) => l.target === t && l.via === via)) out.push({ target: t, via, line: lineAt(index) });
  };

  // href / to / routerLink attributes
  for (const m of text.matchAll(/(?<![\w.-])(?:href|to|routerLink|:to|\[routerLink\])\s*=\s*(?:\{\s*)?(?:"\s*)?(?:\[\s*)?(['"`])((?:(?!\1).)*)\1/g)) push(m[2], 'link', /** @type {number} */ (m.index));
  // to={{ pathname: '/x' }} · :to="{ name: 'x' }" · :to="{ path: '/x' }"
  for (const m of text.matchAll(/(?<![\w-]):?to\s*=\s*["{]\s*\{\s*(pathname|path|name)\s*:\s*(['"`])((?:(?!\2).)*)\2/g)) {
    push(m[1] === 'name' ? `name:${m[3]}` : m[3], 'link', /** @type {number} */ (m.index));
  }
  // imperative navigation
  const callRe = /(?:\b(?:router|history|navigation|nav|navigator|\$router|this\.router|this\.\$router)\s*\.\s*(push|replace|navigate|navigateByUrl|reset|jumpTo|dismissTo)|(?<![\w.])(navigate|navigateTo|goto|redirect|permanentRedirect|useNavigate\(\)))\s*\(\s*(?:\[\s*)?(?:\{\s*(?:pathname|path|name)\s*:\s*)?(['"`])((?:(?!\3).)*)\3/g;
  for (const m of text.matchAll(callRe)) {
    const fn = m[1] ?? m[2];
    /** @type {Link['via']} */
    const via = /replace|redirect|reset|dismissTo/i.test(fn) ? 'replace' : 'link';
    const isNamed = /\{\s*name\s*:\s*['"`][^'"`]*$/.test(m[0].slice(0, -1)) || (!m[4].startsWith('/') && !/\.html?$/.test(m[4]));
    push(isNamed ? `name:${m[4]}` : m[4], via, /** @type {number} */ (m.index));
  }
  return out;
}

/** Keep internal targets only; collapse interpolations to `[*]`. */
function normalizeTarget(/** @type {string} */ raw) {
  let t = raw.trim();
  if (!t || t.startsWith('#') || /^(https?:|mailto:|tel:|sms:|javascript:|data:|\/\/)/i.test(t)) return null;
  if (t.startsWith('name:')) return /^name:[\w.-]+$/.test(t) ? t : null;
  t = t.replace(/\$\{[^}]*\}/g, '[*]').replace(/\{[^}]*\}/g, '[*]');
  if (t.startsWith('/')) return t.replace(/\/:\w+/g, '/[*]');
  if (/^\.{0,2}\/?[\w./-]+\.html?(#.*)?$/.test(t)) return t;
  if (/^\.\//.test(t)) return null;
  return /^[A-Za-z][\w.-]*$/.test(t) ? `name:${t}` : null;
}

function extractTitle(/** @type {string} */ text) {
  const patterns = [
    /\bmetadata\b[^=]*=\s*\{[^}]*?\btitle\s*:\s*(['"`])((?:(?!\1).)+)\1/s,
    /\b(?:useHead|definePageMeta|useSeoMeta)\s*\(\s*\{[^}]*?\btitle\s*:\s*(['"`])((?:(?!\1).)+)\1/s,
    /<title[^>]*>()([^<{]+)<\/title>/,
    /<h1\b[^>]*>()\s*([^<{]+?)\s*<\/h1>/,
    /\boptions\s*=\s*\{\{[^}]*?\btitle\s*:\s*(['"`])((?:(?!\1).)+)\1/s,
  ];
  for (const re of patterns) {
    const m = re.exec(text);
    if (m && m[2].trim() && !m[2].includes('${')) return m[2].trim().slice(0, 60);
  }
  return null;
}

function extractTexts(/** @type {string} */ text) {
  /** @type {string[]} */
  const out = [];
  for (const m of text.matchAll(/<(?:button|Button|h1|h2|h3|label|Label|Link|a|Text|Heading|Tab|MenuItem|Pressable|TouchableOpacity)\b[^>]*>\s*([^<>{}\n]{2,40}?)\s*</g)) pushUnique(out, m[1].trim(), 24);
  for (const m of text.matchAll(/\b(?:placeholder|aria-label|label|title|alt)\s*=\s*"([^"{}]{2,40})"/g)) pushUnique(out, m[1].trim(), 24);
  return out.filter((s) => !/^[\W\d]+$/.test(s));
}

// ---- file → route helpers -----------------------------------------------------

/** `[id]`-style canonical path from any router's syntax. */
export function canonicalPath(/** @type {string} */ p) {
  let s = p.trim();
  if (s === '' || s === '/') return '/';
  if (!s.startsWith('/')) s = '/' + s;
  const segs = s
    .split('/')
    .filter((x, i) => i === 0 || x !== '')
    .map((seg) => {
      if (seg === '*' || seg === '**') return '[...]';
      if (/^:\w+\*$/.test(seg) || /^:\w+\(\.\*\)\*?$/.test(seg)) return `[...${seg.replace(/^:(\w+).*$/, '$1')}]`;
      if (seg.startsWith(':')) return `[${seg.slice(1).replace(/[?+*]$|\(.*\)$/g, '')}]`;
      if (/^\$\w+$/.test(seg)) return `[${seg.slice(1)}]`;
      if (seg === '$') return '[...]';
      return seg;
    });
  const out = segs.join('/').replace(/\/+$/, '');
  return out === '' ? '/' : out;
}

function stripExt(/** @type {string} */ rel) {
  return rel.replace(/\.[a-z]+$/i, '');
}

/** pages/-style router: file path is the route, `index` collapses. */
function genericFileRoute(/** @type {string} */ inner) {
  const segs = stripExt(inner).split('/');
  if (segs.some((s) => s.startsWith('_') || s.startsWith('.'))) return null;
  if (segs[segs.length - 1] === 'index') segs.pop();
  return canonicalPath('/' + segs.join('/'));
}

function nextAppRoute(/** @type {string} */ inner) {
  const m = /^(.*\/)?page\.(tsx?|jsx?|mdx?)$/.exec(inner);
  if (!m) return null;
  const segs = (m[1] ?? '').split('/').filter(Boolean);
  /** @type {string[]} */
  const out = [];
  for (const raw of segs) {
    if (raw.startsWith('_')) return null; // private folder
    if (raw.startsWith('@')) continue; // parallel-route slot
    const seg = raw.replace(/^\((?:\.{1,3})\)+/, ''); // intercepting-route marker
    if (/^\(.*\)$/.test(seg)) continue; // route group
    out.push(seg);
  }
  return canonicalPath('/' + out.join('/'));
}

function nextPagesRoute(/** @type {string} */ inner) {
  if (!/\.(tsx?|jsx?|mdx?)$/.test(inner) || /^api\//.test(inner)) return null;
  if (/(^|\/)_(app|document|error)\.[a-z]+$/.test(inner)) return null;
  return genericFileRoute(inner);
}

function expoRoute(/** @type {string} */ inner) {
  if (!/\.(tsx?|jsx?)$/.test(inner)) return null;
  const base = stripExt(inner);
  const segs = base.split('/');
  const last = segs[segs.length - 1];
  if (last === '_layout' || last.startsWith('+') || segs.some((s) => s.startsWith('_') && s !== '_layout')) return null;
  const out = segs.filter((s) => !/^\(.*\)$/.test(s));
  if (out[out.length - 1] === 'index') out.pop();
  return canonicalPath('/' + out.join('/'));
}

function svelteRoute(/** @type {string} */ inner) {
  const m = /^(.*\/)?\+page(@[\w-]*)?\.(svelte|md|svx)$/.exec(inner);
  if (!m) return null;
  const segs = (m[1] ?? '').split('/').filter(Boolean).filter((s) => !/^\(.*\)$/.test(s));
  return canonicalPath('/' + segs.map((s) => s.replace(/^\[\[(.+)\]\]$/, '[$1]').replace(/=[\w-]+\]$/, ']')).join('/'));
}

function remixRoute(/** @type {string} */ inner) {
  let base = inner;
  const folder = /^([^/]+)\/(route|index)\.[jt]sx?$/.exec(inner);
  if (folder) base = folder[1];
  else if (inner.includes('/') || !/\.[jt]sx?$/.test(inner)) return null;
  else base = stripExt(inner);
  const segs = base.split('.').map((s) => s.replace(/_$/, ''));
  /** @type {string[]} */
  const out = [];
  for (const seg of segs) {
    if (seg === '_index' || seg === 'index') continue;
    if (seg.startsWith('_')) continue; // pathless layout
    out.push(seg.replace(/^\((.+)\)$/, '$1'));
  }
  return canonicalPath('/' + out.join('/'));
}

/**
 * Expo Router `_layout` files tell us which directories are tab bars and which
 * screens are modals.
 * @param {Workspace} W
 * @param {{file: FileEntry, router: string}[]} layouts
 * @param {Map<string, Candidate>} routes
 * @param {Hint[]} hints
 */
function expoLayouts(W, layouts, routes, hints) {
  for (const l of layouts.filter((x) => x.router === 'expo-router')) {
    const raw = W.ctx.read(l.file);
    if (!raw) continue;
    const text = stripJsComments(raw);
    const dir = path.posix.dirname(l.file.rel);
    const kind = /<Tabs\b|<NativeTabs\b/.test(text) ? 'tabs' : /<Drawer\b/.test(text) ? 'drawer' : /<Stack\b/.test(text) ? 'stack' : null;
    if (!kind) continue;
    /** @type {string[]} */
    const tabNames = [];
    for (const m of text.matchAll(/<(?:Tabs|Stack|Drawer)\.Screen\b/g)) {
      const tag = scanJsxTag(text, /** @type {number} */ (m.index));
      const name = /\bname\s*=\s*["']([^"']+)["']/.exec(tag.attrs)?.[1];
      if (!name) continue;
      const title = /\btitle\s*:\s*(['"`])((?:(?!\1).)+)\1/.exec(tag.attrs)?.[2];
      const modal = /\bpresentation\s*:\s*['"](modal|formSheet|transparentModal|fullScreenModal|containedModal)['"]/.exec(tag.attrs)?.[1];
      // name is a path relative to the layout's directory: "index", "add-plant", "plant/[id]", "(tabs)"
      const full = path.posix.join(dir, name);
      const cand = [...routes.values()].find((c) => stripExt(c.file) === full || stripExt(c.file) === `${full}/index` || c.file.startsWith(`${full}/`));
      if (!cand) continue;
      if (title && !cand.title) cand.title = title;
      if (modal) pushUnique(cand.signals, modal === 'fullScreenModal' ? 'presented:cover' : 'presented:sheet');
      if (kind === 'tabs') {
        tabNames.push(cand.key);
        pushUnique(cand.signals, 'tab');
      }
    }
    if (kind === 'tabs') {
      // without explicit <Tabs.Screen>, every direct child route is a tab
      if (tabNames.length === 0) {
        for (const c of routes.values()) if (path.posix.dirname(c.file) === dir) { tabNames.push(c.key); pushUnique(c.signals, 'tab'); }
      }
      hints.push({ kind: 'navigation', label: `Tab bar (${l.file.rel}): ${tabNames.join(', ')}`, file: l.file.rel });
    } else {
      hints.push({ kind: 'navigation', label: `${kind === 'drawer' ? 'Drawer' : 'Stack'} layout: ${l.file.rel}`, file: l.file.rel });
    }
  }
}

/**
 * React Navigation: `<Stack.Screen name="X" component={Y} />`.
 * @param {Workspace} W
 * @param {FileEntry[]} code
 * @param {(c: Candidate) => Candidate} add
 */
function reactNavigation(W, code, add) {
  let count = 0;
  /** @type {string | null} */
  let entry = null;
  for (const f of code) {
    const raw = W.ctx.read(f);
    if (!raw || !/\.Screen\b/.test(raw) || !/create\w*Navigator\s*\(/.test(raw)) continue;
    const text = stripJsComments(raw);
    const imports = W.importMap(f, text);
    /** @type {Map<string, string>} */
    const navKind = new Map();
    for (const m of text.matchAll(/\b(?:const|let|var)\s+(\w+)\s*=\s*create(\w*)Navigator\s*(?:<[^>]*>)?\s*\(/g)) navKind.set(m[1], m[2]);
    for (const m of text.matchAll(/<(\w+)\.Screen\b/g)) {
      const kind = navKind.get(m[1]);
      if (kind == null) continue;
      const tag = scanJsxTag(text, /** @type {number} */ (m.index));
      const name = /\bname\s*=\s*(?:\{\s*)?["']([^"']+)["']/.exec(tag.attrs)?.[1];
      if (!name) continue;
      const comp = /\b(?:component|getComponent)\s*=\s*\{\s*(?:\(\)\s*=>\s*)?(\w+)/.exec(tag.attrs)?.[1];
      const target = comp ? imports.get(comp) ?? null : null;
      const cand = add(newCandidate(name, 'react-navigation', target ?? f.rel, target ? 1 : text.slice(0, m.index).split('\n').length));
      cand.reasons.push(`${kind || 'Stack'} navigator screen`);
      if (comp && !target && isLocalNavigator(text, comp)) {
        cand.role = 'container';
        cand.likelihood = 'medium';
        cand.reasons.push('nested navigator, not a screen of its own');
      }
      if (/Tab/i.test(kind)) pushUnique(cand.signals, 'tab');
      if (/Drawer/i.test(kind)) pushUnique(cand.signals, 'drawer-item');
      const title = /\btitle\s*:\s*(['"`])((?:(?!\1).)+)\1/.exec(tag.attrs)?.[2];
      if (title) cand.title ??= title;
      if (/\bpresentation\s*:\s*['"](modal|formSheet|transparentModal|containedModal)['"]/.test(tag.attrs)) pushUnique(cand.signals, 'presented:sheet');
      if (/\bpresentation\s*:\s*['"]fullScreenModal['"]/.test(tag.attrs)) pushUnique(cand.signals, 'presented:cover');
      const tf = target ? W.fileByRel.get(target) : null;
      if (tf) W.describe(tf, cand);
      count++;
    }
    const init = /\binitialRouteName\s*=\s*(?:\{\s*)?["']([^"']+)["']/.exec(text)?.[1];
    if (init) entry ??= init;
  }
  return { count, entry };
}

/** True when `name` is a component declared in this file that renders a `<X.Navigator>`. */
function isLocalNavigator(/** @type {string} */ text, /** @type {string} */ name) {
  const decl = new RegExp(`\\b(?:function\\s+${name}\\s*\\(|(?:const|let|var)\\s+${name}\\s*=)`).exec(text);
  if (!decl) return false;
  const rest = text.slice(decl.index + decl[0].length);
  const next = /\n(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function\s+\w|const\s+\w+\s*=|class\s+\w)/.exec(rest);
  return /<\w+\.Navigator\b/.test(next ? rest.slice(0, next.index) : rest);
}

/**
 * Read one JSX opening tag starting at `start` (pointing at `<`), respecting
 * nested `{…}` expressions and quoted strings.
 * @param {string} text
 * @param {number} start
 */
export function scanJsxTag(text, start) {
  let depth = 0;
  /** @type {string | null} */
  let quote = null;
  let i = start + 1;
  for (; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') quote = ch;
    else if (ch === '{') depth++;
    else if (ch === '}') depth--;
    else if (ch === '>' && depth <= 0 && text[i - 1] !== '=') break;
  }
  const selfClosing = text[i - 1] === '/';
  return { attrs: text.slice(start, i), selfClosing, end: i + 1 };
}

/**
 * @typedef {object} RouteDecl
 * @property {string} path       full path, parents included
 * @property {string | null} name
 * @property {string | null} component
 * @property {string | null} importPath
 * @property {boolean} hasChildren
 * @property {boolean} layoutOnly  has children and one of them renders at the same path (index route)
 * @property {number} line
 */

/**
 * `<Route path element>` trees.
 * @param {string} text
 * @returns {RouteDecl[]}
 */
export function jsxRoutes(text) {
  /** @type {RouteDecl[]} */
  const out = [];
  /** @type {{path: string, decl: RouteDecl | null}[]} */
  const stack = [];
  const tokenRe = /<Route\b(?!s)|<\/Route\s*>/g;
  for (const m of text.matchAll(tokenRe)) {
    if (m[0].startsWith('</')) {
      stack.pop();
      continue;
    }
    const tag = scanJsxTag(text, /** @type {number} */ (m.index));
    const a = tag.attrs;
    const p = /\bpath\s*=\s*(?:\{\s*)?(['"`])((?:(?!\1).)*)\1/.exec(a)?.[2];
    const isIndex = /\bindex\b(?!\s*=\s*\{\s*false)/.test(a.replace(/(['"`]).*?\1/g, ''));
    const comp = /\belement\s*=\s*\{\s*<\s*([A-Z][\w.]*)/.exec(a)?.[1] ?? /\b[Cc]omponent\s*=\s*\{\s*([A-Z]\w*)/.exec(a)?.[1] ?? null;
    const parent = stack.length ? stack[stack.length - 1].path : '';
    const full = p == null ? parent || '/' : p.startsWith('/') ? p : joinPath(parent, p);
    /** @type {RouteDecl | null} */
    let decl = null;
    // `<Route path="*" element={<Navigate to="/" />} />` is a redirect, not a screen
    if ((p != null || isIndex || !tag.selfClosing) && comp && !REDIRECT_COMPONENTS.test(comp)) {
      decl = { path: full, name: null, component: comp, importPath: null, hasChildren: false, layoutOnly: false, line: text.slice(0, m.index).split('\n').length };
      out.push(decl);
    }
    // A route that wraps other routes is a pure layout when a child renders at
    // its own path (index route); otherwise it is a page with nested routes.
    const parentDecl = stack.length ? stack[stack.length - 1].decl : null;
    if (parentDecl) {
      parentDecl.hasChildren = true;
      if (decl && (isIndex || p === '' || p === '/')) parentDecl.layoutOnly = true;
    }
    if (!tag.selfClosing) stack.push({ path: full, decl });
  }
  return out;
}

/**
 * `{ path, element | component, children }` route tables (React Router data
 * routers, Vue Router, Angular).
 * @param {string} text
 * @returns {RouteDecl[]}
 */
export function objectRoutes(text) {
  /** @type {{start: number, end: number, own: string}[]} */
  const frames = [];
  /** @type {number[]} */
  const stack = [];
  /** @type {string | null} */
  let quote = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') quote = ch;
    else if (ch === '{') stack.push(i);
    else if (ch === '}') {
      const start = stack.pop();
      if (start != null) frames.push({ start, end: i, own: '' });
    }
  }
  frames.sort((a, b) => a.start - b.start);

  /** @type {(RouteDecl & {start: number, end: number, own: string | null, rel: string})[]} */
  const routes = [];
  for (const fr of frames) {
    // blank nested object literals so only this object's own keys remain
    let own = text.slice(fr.start + 1, fr.end);
    const nested = frames.filter((o) => o.start > fr.start && o.end < fr.end);
    for (const o of nested) {
      const s = o.start - fr.start - 1;
      const e = o.end - fr.start;
      own = own.slice(0, s) + ' '.repeat(e - s) + own.slice(e);
    }
    const p = /(?:^|[,\s])path\s*:\s*(['"`])((?:(?!\1).)*)\1/.exec(own);
    const isIndex = /(?:^|[,\s])index\s*:\s*true\b/.test(own);
    if (!p && !isIndex) continue;
    const raw = text.slice(fr.start, fr.end);
    const comp = /\belement\s*:\s*<\s*([A-Z][\w.]*)/.exec(raw.slice(0, 2000))?.[1] ?? /(?:^|[,\s])[Cc]omponent\s*:\s*([A-Z]\w*)/.exec(own)?.[1] ?? null;
    const imp = /(?:^|[,\s])(?:component|lazy|loadComponent)\s*:\s*(?:async\s*)?\(\s*\)\s*=>\s*import\s*\(\s*(['"`])((?:(?!\1).)+)\1/.exec(own)?.[2] ?? null;
    const hasChildren = /(?:^|[,\s])children\s*:/.test(own);
    const redirect = /(?:^|[,\s])redirect(?:To)?\s*:/.test(own);
    if (!comp && !imp && !hasChildren) continue;
    if (redirect && !comp && !imp) continue;
    if (comp && REDIRECT_COMPONENTS.test(comp)) continue;
    routes.push({
      path: p ? p[2] : '',
      rel: p ? p[2] : '',
      name: /(?:^|[,\s])name\s*:\s*(['"`])((?:(?!\1).)+)\1/.exec(own)?.[2] ?? null,
      component: comp,
      importPath: imp,
      hasChildren,
      layoutOnly: false,
      line: text.slice(0, fr.start).split('\n').length,
      start: fr.start,
      end: fr.end,
      own: null,
    });
  }
  for (const r of routes) {
    const parent = routes.filter((o) => o.start < r.start && o.end > r.end).pop();
    r.path = r.rel.startsWith('/') || !parent ? r.rel || '/' : joinPath(parent.path, r.rel);
    // a child at the parent's own path (index route / empty path) makes the parent a pure layout
    if (parent && (r.component || r.importPath) && (r.rel === '' || r.rel === '/' || r.path === parent.path)) parent.layoutOnly = true;
  }
  return routes
    .filter((r) => r.component || r.importPath)
    .map(({ path: p, name, component, importPath, hasChildren, layoutOnly, line }) => ({ path: p, name, component, importPath, hasChildren, layoutOnly: hasChildren && layoutOnly, line }));
}

const REDIRECT_COMPONENTS = /^(Navigate|Redirect)$/;

/** Layout routes share a path with their index child, so they get a distinct key. */
function routeKey(/** @type {RouteDecl} */ r) {
  const p = canonicalPath(r.path);
  return r.layoutOnly ? `${p} (layout)` : p;
}

/** Role, likelihood and reason for a declared route. */
function classifyRoute(/** @type {Candidate} */ cand, /** @type {RouteDecl} */ r) {
  cand.role = r.layoutOnly ? 'container' : 'screen';
  cand.likelihood = r.layoutOnly ? 'medium' : 'high';
  pushUnique(cand.reasons, r.layoutOnly ? 'layout route' : r.hasChildren ? 'declared route with nested routes' : 'declared route');
}

function joinPath(/** @type {string} */ parent, /** @type {string} */ child) {
  if (!child) return parent || '/';
  return ((parent === '/' ? '' : parent) + '/' + child).replace(/\/+/g, '/');
}
