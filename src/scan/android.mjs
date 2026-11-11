// @ts-check
import { maskSource, matchClose, skipWs, lineIndex, stringLiteralAt, pushUnique } from './text.mjs';
import { callExtent } from './swift.mjs';

/** @typedef {import('./index.mjs').ScanContext} ScanContext */
/** @typedef {import('./index.mjs').Candidate} Candidate */
/** @typedef {import('./index.mjs').Link} Link */
/** @typedef {import('./index.mjs').DetectorResult} DetectorResult */
/** @typedef {import('./index.mjs').Hint} Hint */

const COMPOSE_SIGNALS = /** @type {[string, RegExp][]} */ ([
  ['Scaffold', /\bScaffold\s*\(/],
  ['TopAppBar', /\b\w*TopAppBar\s*\(/],
  ['NavigationBar', /\b(NavigationBar|BottomNavigation|NavigationRail|BottomAppBar)\s*[({]/],
  ['NavigationDrawer', /\b(ModalNavigationDrawer|PermanentNavigationDrawer|ModalDrawer)\s*\(/],
  ['LazyColumn', /\bLazy(Column|Row|VerticalGrid|VerticalStaggeredGrid)\s*[({]/],
  ['FloatingActionButton', /\b\w*FloatingActionButton\s*\(/],
  ['TextField', /\b(Outlined|Basic)?TextField\s*\(/],
  ['SearchBar', /\b(Docked)?SearchBar\s*\(/],
  ['Dialog', /\b(AlertDialog|Dialog|BasicAlertDialog)\s*\(/],
  ['BottomSheet', /\b(ModalBottomSheet|BottomSheetScaffold)\s*\(/],
  ['DropdownMenu', /\b(DropdownMenu|ExposedDropdownMenuBox)\s*\(/],
  ['PullToRefresh', /\bPullToRefresh\w*\s*\(|\bpullRefresh\s*\(/],
  ['SwipeToDismiss', /\bSwipeToDismiss\w*\s*\(/],
  ['Tabs', /\b(TabRow|ScrollableTabRow|PrimaryTabRow|SecondaryTabRow)\s*\(/],
  ['Pager', /\b(HorizontalPager|VerticalPager)\s*\(/],
  ['Switch', /\b(Switch|Checkbox|RadioButton)\s*\(/],
  ['Slider', /\b(Slider|RangeSlider)\s*\(/],
  ['DatePicker', /\b(DatePicker|TimePicker|DateRangePicker)\w*\s*\(/],
  ['Map', /\bGoogleMap\s*\(|\bMapView\b/],
  ['camera', /\b(CameraX|PreviewView|ProcessCameraProvider|BarcodeScanning)\b/],
  ['web', /\bWebView\b/],
  ['share', /\bIntent\.ACTION_SEND\b/],
  ['permission', /\brememberPermissionState\b|\bRequestPermission\b/],
]);

const PERMISSIONS = /** @type {Record<string, string>} */ ({
  CAMERA: 'camera',
  ACCESS_FINE_LOCATION: 'precise location',
  ACCESS_COARSE_LOCATION: 'approximate location',
  ACCESS_BACKGROUND_LOCATION: 'background location',
  POST_NOTIFICATIONS: 'notifications',
  RECORD_AUDIO: 'microphone',
  READ_MEDIA_IMAGES: 'photo library',
  READ_CONTACTS: 'contacts',
  READ_CALENDAR: 'calendar',
  BLUETOOTH_CONNECT: 'Bluetooth',
  NFC: 'NFC',
  ACTIVITY_RECOGNITION: 'activity recognition',
  USE_BIOMETRIC: 'biometrics',
  FOREGROUND_SERVICE: 'foreground service',
  SCHEDULE_EXACT_ALARM: 'exact alarms',
  BILLING: 'in-app billing',
});

/**
 * Jetpack Compose + Activities / Fragments / navigation graphs.
 * @param {ScanContext} ctx
 * @returns {DetectorResult | null}
 */
export function detectAndroid(ctx) {
  const sources = ctx.files.filter((f) => (f.ext === '.kt' || f.ext === '.java') && !f.test);
  const manifest = ctx.files.filter((f) => f.name === 'AndroidManifest.xml' && !f.test);
  if (manifest.length === 0 && !sources.some((f) => /@Composable\b/.test(ctx.read(f) ?? ''))) return null;
  if (sources.length === 0) return null;

  const strings = loadStrings(ctx);
  /** @type {Map<string, Candidate>} */
  const byName = new Map();
  /** @type {{name: string, file: string, text: string, masked: string, open: number, close: number, kind: 'composable'|'activity'|'fragment', isPrivate: boolean}[]} */
  const decls = [];
  let composeCount = 0;

  for (const f of sources) {
    const text = ctx.read(f);
    if (text == null) continue;
    const lang = f.ext === '.kt' ? 'kotlin' : 'java';
    const masked = maskSource(text, lang);
    const lineOf = lineIndex(text);

    if (lang === 'kotlin') {
      const fnRe = /((?:@\w+(?:\s*\([^)]*\))?\s*)+)((?:(?:private|internal|public|override|inline)\s+)*)fun\s+(?:<[^>]*>\s*)?(?:\w+\.)?([A-Z]\w*)\s*(?=\()/g;
      for (const m of masked.matchAll(fnRe)) {
        if (!/@Composable\b/.test(m[1]) || /@Preview\b|@PreviewParameter\b/.test(m[1])) continue;
        const paren = /** @type {number} */ (m.index) + m[0].length;
        const parenClose = matchClose(masked, paren);
        if (parenClose === -1) continue;
        // skip an optional return type and find the body
        let i = skipWs(masked, parenClose + 1);
        if (masked[i] === ':') {
          const brace = masked.indexOf('{', i);
          const eq = masked.indexOf('=', i);
          if (brace === -1 || (eq !== -1 && eq < brace)) continue;
          i = brace;
        }
        if (masked[i] !== '{') continue;
        const close = matchClose(masked, i);
        if (close === -1) continue;
        composeCount++;
        decls.push({ name: m[3], file: f.rel, text, masked, open: i, close, kind: 'composable', isPrivate: /\bprivate\b/.test(m[2]) });
        if (!byName.has(m[3])) {
          byName.set(m[3], blankCandidate(m[3], 'compose', f.rel, lineOf(/** @type {number} */ (m.index) + m[1].length)));
        }
      }
    }

    for (const m of masked.matchAll(/\bclass\s+([A-Z]\w*)/g)) {
      const head = classHead(masked, /** @type {number} */ (m.index) + m[0].length);
      if (!head) continue;
      /** @type {'activity'|'fragment'|null} */
      let kind = null;
      if (/\b\w*Fragment\b/.test(head.supers)) kind = 'fragment';
      else if (/\b\w*Activity\b/.test(head.supers)) kind = 'activity';
      if (!kind) continue;
      // a class without a body (`class ListFragment : Fragment(R.layout.list)`) still is a screen
      const open = head.bodyOpen === -1 ? head.end : head.bodyOpen;
      const close = head.bodyOpen === -1 ? head.end : matchClose(masked, head.bodyOpen);
      if (close === -1) continue;
      decls.push({ name: m[1], file: f.rel, text, masked, open, close, kind, isPrivate: false });
      if (!byName.has(m[1])) {
        const cand = blankCandidate(m[1], 'android-views', f.rel, lineOf(/** @type {number} */ (m.index)));
        if (/\b(BottomSheetDialogFragment|DialogFragment)\b/.test(head.supers)) cand.signals.push('dialog');
        byName.set(m[1], cand);
      }
    }
  }

  if (byName.size === 0) return null;

  const names = [...byName.keys()];
  const refRe = new RegExp(`(?<![\\w.@])(${names.map(escapeRe).join('|')})\\s*(?=[({])`, 'g');

  // Navigation-Compose route table: routeKey -> composable name
  /** @type {Map<string, {screen: string, via: Link['via']}>} */
  const routes = new Map();
  /** @type {{routeKey: string, start: number, end: number, file: string}[]} */
  const routeBlocks = [];
  /** @type {Set<string>} */
  const setContentRoots = new Set();
  /** @type {string | null} */
  let startRoute = null;

  for (const d of decls) {
    const body = d.masked.slice(d.open, d.close + 1);
    const base = d.open;
    const destRe = /(?<![\w.])(composable|dialog|bottomSheet|navigation)\s*(?:<\s*([\w.]+)\s*>)?\s*(?=[({])/g;
    for (const m of body.matchAll(destRe)) {
      if (m[1] === 'navigation') continue;
      const at = base + /** @type {number} */ (m.index);
      const ext = callExtent(d.masked, at + m[0].length);
      if (!ext) continue;
      const args = ext.parts.find((p) => p.kind === 'args');
      const block = ext.parts.find((p) => p.kind === 'closure');
      if (!block) continue;
      // `composable("route") { … }`, `composable(Routes.X) { … }` or type-safe `composable<Route> { … }`
      const key = m[2] ? normalizeRoute(m[2]) : args ? routeKeyFromArgs(d.text, d.masked, args.start, args.end) : null;
      if (!key) continue;
      refRe.lastIndex = 0;
      const inner = d.masked.slice(block.start, block.end);
      const r = refRe.exec(inner);
      /** @type {Link['via']} */
      const via = m[1] === 'dialog' ? 'dialog' : m[1] === 'bottomSheet' ? 'sheet' : 'push';
      if (r) routes.set(key, { screen: r[1], via });
      routeBlocks.push({ routeKey: key, start: block.start, end: block.end, file: d.file });
    }
    const nh = /\bNavHost\s*\(/.exec(body);
    if (nh) {
      const open = base + nh.index + nh[0].length - 1;
      const close = matchClose(d.masked, open);
      if (close !== -1) {
        const sd = /\bstartDestination\s*=\s*/.exec(d.masked.slice(open, close));
        if (sd) startRoute = routeKeyFromArgs(d.text, d.masked, open + sd.index + sd[0].length, close);
      }
    }
    if (d.kind === 'activity') {
      const sc = /\bsetContent\s*(?=\{)/.exec(body);
      if (sc) {
        const ext = callExtent(d.masked, base + sc.index + sc[0].length);
        if (ext) {
          refRe.lastIndex = 0;
          for (const r of d.masked.slice(base + sc.index, ext.end).matchAll(refRe)) {
            if (r[1] !== d.name && !/Theme$/.test(r[1])) {
              setContentRoots.add(r[1]);
              break;
            }
          }
        }
      }
    }
  }

  for (const d of decls) {
    const cand = /** @type {Candidate} */ (byName.get(d.name));
    if (cand.file !== d.file) continue;
    const body = d.masked.slice(d.open, d.close + 1);
    const base = d.open;
    const lineOf = lineIndex(d.text);

    for (const [name, re] of COMPOSE_SIGNALS) if (re.test(body)) pushUnique(cand.signals, name);

    // Title: first Text inside a TopAppBar, or `title = "…"`.
    const bar = /\b\w*TopAppBar\s*(?=\()/.exec(body);
    if (bar) {
      const ext = callExtent(d.masked, base + bar.index + bar[0].length);
      if (ext) cand.title ??= firstText(d.text, d.masked, base + bar.index, ext.end, strings) ?? undefined;
    }

    // Visible strings
    for (const m of body.matchAll(/\b(Text|Button|TextButton|OutlinedButton|ListItem|NavigationBarItem|Tab|FilterChip|AssistChip)\s*\(|\b(label|title|text|placeholder|contentDescription)\s*=\s*(?:\{\s*)?(?:Text\s*\(\s*)?/g)) {
      const from = base + /** @type {number} */ (m.index) + m[0].length;
      const lit = stringLiteralAt(d.text, d.masked, from) ?? resourceAt(d.masked, from, strings);
      if (lit && lit.length <= 40) pushUnique(cand.texts, lit, 16);
    }

    /** @type {{start: number, end: number, via: Link['via']}[]} */
    const zones = [];
    for (const [re, via] of /** @type {[RegExp, Link['via']][]} */ ([
      [/\b(ModalBottomSheet|BottomSheetScaffold)\s*(?=\()/g, 'sheet'],
      [/\b(Dialog|AlertDialog|BasicAlertDialog|Popup)\s*(?=\()/g, 'dialog'],
    ])) {
      for (const m of body.matchAll(re)) {
        const at = base + /** @type {number} */ (m.index);
        const ext = callExtent(d.masked, at + m[0].length);
        if (ext) zones.push({ start: at, end: ext.end, via });
      }
    }

    /** @type {{start: number, end: number}[]} */
    const tabZones = [];
    for (const m of body.matchAll(/\b(NavigationBarItem|NavigationRailItem|BottomNavigationItem|NavigationDrawerItem)\s*(?=\()/g)) {
      const at = base + /** @type {number} */ (m.index);
      const ext = callExtent(d.masked, at + m[0].length);
      if (ext) tabZones.push({ start: at, end: ext.end });
    }

    refRe.lastIndex = 0;
    for (const m of body.matchAll(refRe)) {
      if (m[1] === d.name) continue;
      const at = base + /** @type {number} */ (m.index);
      // A screen referenced inside its own `composable("route") { … }` block is a registration, not composition.
      if (routeBlocks.some((b) => b.file === d.file && at >= b.start && at < b.end)) continue;
      let via = /** @type {Link['via']} */ ('embed');
      for (const z of zones) if (at >= z.start && at < z.end) via = z.via;
      if (!cand.links.some((l) => l.to === m[1] && l.via === via)) cand.links.push({ to: m[1], via, line: lineOf(at) });
    }

    // navController.navigate(...)
    for (const m of body.matchAll(/\.\s*(navigate|popUpTo)\s*(?=\()/g)) {
      if (m[1] !== 'navigate') continue;
      const at = base + /** @type {number} */ (m.index);
      const open = at + m[0].length;
      const close = matchClose(d.masked, open);
      if (close === -1) continue;
      const key = routeKeyFromArgs(d.text, d.masked, open + 1, close);
      const dest = key ? routes.get(key) : null;
      if (!dest) continue;
      const block = routeBlocks.find((b) => b.file === d.file && at >= b.start && at < b.end);
      const fromName = block ? routes.get(block.routeKey)?.screen ?? d.name : d.name;
      const fromCand = byName.get(fromName);
      if (!fromCand || fromName === dest.screen) continue;
      const via = dest.via === 'push' && tabZones.some((z) => at >= z.start && at < z.end) ? 'tab' : dest.via;
      if (!fromCand.links.some((l) => l.to === dest.screen && l.via === via)) {
        fromCand.links.push({ to: dest.screen, via, line: lineOf(at) });
      }
    }

    // startActivity(Intent(this, X::class.java))
    for (const m of body.matchAll(/\bIntent\s*\(\s*[\w.@]+\s*,\s*([A-Z]\w*)\s*(?:::class\.java|\.class)/g)) {
      if (byName.has(m[1]) && m[1] !== d.name && !cand.links.some((l) => l.to === m[1])) {
        cand.links.push({ to: m[1], via: 'push', line: lineOf(base + /** @type {number} */ (m.index)) });
      }
    }
  }

  const navGraph = detectNavGraphs(ctx, byName, strings);
  const manifestInfo = readManifest(ctx, byName, strings);

  // Classify
  /** @type {Map<string, Set<string>>} */
  const incoming = new Map();
  for (const cand of byName.values()) {
    for (const l of cand.links) {
      if (!incoming.has(l.to)) incoming.set(l.to, new Set());
      /** @type {Set<string>} */ (incoming.get(l.to)).add(l.via);
    }
  }
  const routed = new Set([...routes.values()].map((r) => r.screen));
  const startScreen = startRoute ? routes.get(startRoute)?.screen ?? null : null;
  const privates = new Set(decls.filter((d) => d.isPrivate).map((d) => d.name));

  for (const cand of byName.values()) {
    const inc = incoming.get(cand.key) ?? new Set();
    const presented = [...inc].filter((v) => v !== 'embed');
    const reasons = cand.reasons;
    const d = decls.find((x) => x.name === cand.key);
    if (d?.kind === 'activity') {
      const hostsCompose = /\bsetContent\s*\{/.test(d.masked.slice(d.open, d.close));
      if (hostsCompose) {
        cand.role = 'container';
        cand.likelihood = 'low';
        reasons.push('Activity hosting Compose content');
      } else {
        cand.role = 'screen';
        cand.likelihood = 'high';
        reasons.push('Activity');
      }
      continue;
    }
    if (d?.kind === 'fragment') {
      cand.role = 'screen';
      cand.likelihood = 'high';
      reasons.push('Fragment');
      continue;
    }
    if (cand.signals.includes('NavHost') || (d && /\bNavHost\s*\(/.test(d.masked.slice(d.open, d.close)))) {
      cand.role = 'container';
      cand.likelihood = 'medium';
      reasons.push('hosts the navigation graph');
      continue;
    }
    if (routed.has(cand.key)) reasons.push('registered as a navigation destination');
    if (setContentRoots.has(cand.key)) reasons.push('root content of an Activity');
    if (presented.length) reasons.push(`presented via ${presented.sort().join(', ')}`);
    if (reasons.length) {
      cand.role = 'screen';
      cand.likelihood = 'high';
      continue;
    }
    const screeny = /(Screen|Page|Route|Destination)$/.test(cand.key);
    if (screeny && !privates.has(cand.key)) {
      cand.role = 'screen';
      cand.likelihood = inc.has('embed') ? 'medium' : 'high';
      reasons.push('name looks like a screen');
    } else if (cand.signals.includes('Scaffold') && !inc.has('embed') && !privates.has(cand.key)) {
      cand.role = 'screen';
      cand.likelihood = 'medium';
      reasons.push('has a Scaffold and is not embedded anywhere');
    } else if (inc.has('embed')) {
      reasons.push('only composed inside other composables');
    }
  }

  /** @type {Hint[]} */
  const hints = [...manifestInfo.hints];
  if (routes.size) hints.push({ kind: 'navigation', label: `Navigation-Compose routes: ${[...routes.entries()].map(([k, v]) => `${k}→${v.screen}`).join(', ')}` });

  /** @type {import('./index.mjs').StackInfo[]} */
  const stacks = [];
  if (composeCount) stacks.push({ id: 'compose', platform: 'android', evidence: [`${composeCount} @Composable functions`, ...(routes.size ? [`${routes.size} navigation routes`] : [])] });
  const viewCount = decls.filter((d) => d.kind !== 'composable').length;
  if (viewCount || navGraph.count) stacks.push({ id: 'android-views', platform: 'android', evidence: [`${viewCount} Activities/Fragments`, ...(navGraph.count ? [`${navGraph.count} nav-graph destinations`] : [])] });

  return {
    stacks,
    candidates: [...byName.values()],
    hints,
    entry: startScreen ?? navGraph.start ?? [...setContentRoots][0] ?? manifestInfo.launcher ?? null,
    app: manifestInfo.app,
  };
}

/**
 * Parse what follows `class Name`: type parameters, primary constructor and
 * supertypes. Returns the supertype text and where the body starts (-1 when
 * the class has none).
 * @param {string} masked
 * @param {number} i
 * @returns {{supers: string, bodyOpen: number, end: number} | null}
 */
function classHead(masked, i) {
  i = skipWs(masked, i);
  if (masked[i] === '<') {
    const e = matchClose(masked, i);
    if (e === -1) return null;
    i = skipWs(masked, e + 1);
  }
  const ctor = /^(?:(?:@\w+(?:\([^)]*\))?|private|internal|protected|public)\s+)*constructor\b/.exec(masked.slice(i, i + 200));
  if (ctor) i = skipWs(masked, i + ctor[0].length);
  if (masked[i] === '(') {
    const e = matchClose(masked, i);
    if (e === -1) return null;
    i = skipWs(masked, e + 1);
  }
  const kw = /^(?::|extends\b|implements\b)/.exec(masked.slice(i, i + 12));
  if (!kw) return null;
  const start = i;
  let depth = 0;
  for (let j = i + kw[0].length; j < masked.length; j++) {
    const ch = masked[j];
    if (ch === '(' || ch === '<' || ch === '[') depth++;
    else if (ch === ')' || ch === '>' || ch === ']') depth = Math.max(0, depth - 1);
    else if (ch === '{' && depth === 0) return { supers: masked.slice(start, j), bodyOpen: j, end: j };
    else if ((ch === '}' || ch === ';') && depth === 0) return { supers: masked.slice(start, j), bodyOpen: -1, end: j };
    else if (ch === '\n' && depth === 0) {
      // a supertype list may continue on the next line after a comma or the colon
      const before = masked.slice(start, j).trimEnd();
      const next = masked[skipWs(masked, j)];
      if (/[,:]$/.test(before) || /\b(?:extends|implements)$/.test(before) || next === ',' || next === '{') continue;
      return { supers: before, bodyOpen: -1, end: j };
    }
  }
  return { supers: masked.slice(start), bodyOpen: -1, end: masked.length };
}

/** @returns {Candidate} */
function blankCandidate(/** @type {string} */ key, /** @type {string} */ stack, /** @type {string} */ file, /** @type {number} */ line) {
  return { key, stack, file, line, role: 'component', likelihood: 'low', signals: [], texts: [], links: [], reasons: [] };
}

/**
 * Normalize any route expression to a comparable key:
 *   "detail/{id}" · "detail/$id" · Screen.Detail.route · Routes.DETAIL · Detail(id)  →  "detail"
 * @param {string} expr
 */
export function normalizeRoute(expr) {
  let s = expr.trim();
  const lit = /^["']([^"']*)/.exec(s);
  if (lit) {
    s = lit[1].split(/[/?{$]/)[0];
  } else {
    s = s.replace(/\(.*$/s, '').replace(/\.(route|path|name|createRoute|destination)\b.*$/s, '');
    s = s.split('.').pop() ?? s;
  }
  return s.replace(/[^A-Za-z0-9]/g, '').toLowerCase();
}

/** Route key from the first argument in masked[start, end). */
function routeKeyFromArgs(/** @type {string} */ text, /** @type {string} */ masked, /** @type {number} */ start, /** @type {number} */ end) {
  let i = skipWs(masked, start);
  const named = /^(route|startDestination)\s*=\s*/.exec(masked.slice(i, i + 40));
  if (named) i += named[0].length;
  if (masked[i] === '"') {
    const close = masked.indexOf('"', i + 1);
    if (close === -1 || close > end) return null;
    const raw = text.slice(i + 1, close);
    // "${Screen.Detail.route}/$id" or "$DETAIL/$id": the route is the leading expression
    const interp = /^\$\{\s*([\w.]+)[^}]*\}/.exec(raw) ?? /^\$([A-Za-z_]\w*)/.exec(raw);
    if (interp) return normalizeRoute(interp[1]) || null;
    return normalizeRoute(`"${raw}"`) || null;
  }
  const m = /^[A-Za-z_][\w.]*(?:\s*\()?/.exec(masked.slice(i, Math.min(end, i + 120)));
  return m ? normalizeRoute(m[0]) || null : null;
}

/** First literal / string-resource Text inside masked[start, end). */
function firstText(/** @type {string} */ text, /** @type {string} */ masked, /** @type {number} */ start, /** @type {number} */ end, /** @type {Map<string, string>} */ strings) {
  const slice = masked.slice(start, end);
  for (const m of slice.matchAll(/\bText\s*\(\s*(?:text\s*=\s*)?/g)) {
    const from = start + /** @type {number} */ (m.index) + m[0].length;
    const lit = stringLiteralAt(text, masked, from) ?? resourceAt(masked, from, strings);
    if (lit) return lit;
  }
  return null;
}

/** Resolve `stringResource(R.string.x)` / `getString(R.string.x)` at `from`. */
function resourceAt(/** @type {string} */ masked, /** @type {number} */ from, /** @type {Map<string, string>} */ strings) {
  const m = /^\s*(?:stringResource|getString|context\.getString)\s*\(\s*(?:id\s*=\s*)?R\.string\.(\w+)/.exec(masked.slice(from, from + 120));
  return m ? strings.get(m[1]) ?? null : null;
}

/** @param {ScanContext} ctx */
function loadStrings(ctx) {
  /** @type {Map<string, string>} */
  const map = new Map();
  for (const f of ctx.files.filter((x) => x.name === 'strings.xml' && /(^|\/)res\/values\/strings\.xml$/.test(x.rel))) {
    const t = ctx.read(f);
    if (!t) continue;
    for (const m of t.matchAll(/<string\s+name="([^"]+)"[^>]*>([\s\S]*?)<\/string>/g)) {
      if (!map.has(m[1])) map.set(m[1], m[2].replace(/<[^>]+>/g, '').replace(/\\'/g, "'").replace(/&amp;/g, '&').trim());
    }
  }
  return map;
}

function resolveRef(/** @type {string | null} */ value, /** @type {Map<string, string>} */ strings) {
  if (!value) return null;
  const m = /^@string\/(\w+)$/.exec(value);
  return m ? strings.get(m[1]) ?? null : value;
}

/**
 * `res/navigation/*.xml` destinations and actions.
 * @param {ScanContext} ctx
 * @param {Map<string, Candidate>} byName
 * @param {Map<string, string>} strings
 */
function detectNavGraphs(ctx, byName, strings) {
  let count = 0;
  /** @type {string | null} */
  let start = null;
  for (const f of ctx.files.filter((x) => x.ext === '.xml' && /(^|\/)res\/navigation\/[^/]+\.xml$/.test(x.rel))) {
    const xml = ctx.read(f);
    if (!xml) continue;
    /** @type {Map<string, string>} */
    const idToKey = new Map();
    /** @type {{key: string, body: string}[]} */
    const dests = [];
    for (const m of xml.matchAll(/<(fragment|dialog|activity)\b([^>]*?)(\/>|>([\s\S]*?)<\/\1>)/g)) {
      const id = /android:id="@\+?id\/(\w+)"/.exec(m[2])?.[1];
      const cls = /android:name="([^"]+)"/.exec(m[2])?.[1];
      if (!id) continue;
      const key = cls ? cls.split('.').pop() ?? id : id;
      idToKey.set(id, key);
      dests.push({ key, body: m[4] ?? '' });
      count++;
      const label = resolveRef(/android:label="([^"]+)"/.exec(m[2])?.[1] ?? null, strings);
      let cand = byName.get(key);
      if (!cand) {
        cand = blankCandidate(key, 'android-views', f.rel, xml.slice(0, m.index).split('\n').length);
        byName.set(key, cand);
      }
      pushUnique(cand.signals, 'nav-graph');
      if (m[1] === 'dialog') pushUnique(cand.signals, 'dialog');
      if (label && !cand.title) cand.title = label;
    }
    const sd = /app:startDestination="@\+?id\/(\w+)"/.exec(xml)?.[1];
    if (sd && idToKey.has(sd)) start ??= idToKey.get(sd) ?? null;
    for (const d of dests) {
      const cand = byName.get(d.key);
      if (!cand) continue;
      for (const a of d.body.matchAll(/<action\b[^>]*app:destination="@\+?id\/(\w+)"/g)) {
        const to = idToKey.get(a[1]);
        if (to && to !== d.key && !cand.links.some((l) => l.to === to)) {
          cand.links.push({ to, via: byName.get(to)?.signals.includes('dialog') ? 'dialog' : 'push', line: cand.line });
        }
      }
    }
  }
  return { count, start };
}

/**
 * @param {ScanContext} ctx
 * @param {Map<string, Candidate>} byName
 * @param {Map<string, string>} strings
 */
function readManifest(ctx, byName, strings) {
  /** @type {import('./index.mjs').AppInfo} */
  const app = {};
  /** @type {Hint[]} */
  const hints = [];
  /** @type {string | null} */
  let launcher = null;
  /** @type {Set<string>} */
  const caps = new Set();

  for (const f of ctx.files.filter((x) => x.name === 'AndroidManifest.xml' && !x.test)) {
    const xml = ctx.read(f);
    if (!xml) continue;
    const label = resolveRef(/<application\b[^>]*android:label="([^"]+)"/.exec(xml)?.[1] ?? null, strings);
    if (label) app.name ??= label;
    for (const p of xml.matchAll(/<uses-permission[^>]*android:name="(?:android|com\.android\.vending)\.permission\.(\w+)"/g)) {
      if (PERMISSIONS[p[1]]) caps.add(PERMISSIONS[p[1]]);
    }
    if (/android\.appwidget\.action\.APPWIDGET_UPDATE/.test(xml)) caps.add('home-screen widget');
    if (/com\.google\.firebase\.MESSAGING_EVENT/.test(xml)) caps.add('push notifications (FCM)');
    if (/<data\b[^>]*android:scheme=/.test(xml)) caps.add('deep links');
    for (const a of xml.matchAll(/<activity\b([^>]*)>([\s\S]*?)<\/activity>/g)) {
      const name = /android:name="([^"]+)"/.exec(a[1])?.[1]?.split('.').pop();
      if (name && /android\.intent\.category\.LAUNCHER/.test(a[2]) && byName.has(name)) launcher ??= name;
    }
  }
  app.name ??= strings.get('app_name');

  for (const f of ctx.files.filter((x) => /^build\.gradle(\.kts)?$/.test(x.name))) {
    const t = ctx.read(f);
    const id = t ? /\bapplicationId\s*=?\s*["']([^"']+)["']/.exec(t)?.[1] : null;
    if (id) app.bundleId ??= id;
  }

  /** @type {Record<string, string>} */
  const colors = {};
  for (const f of ctx.files.filter((x) => x.name === 'colors.xml' && /(^|\/)res\/values\/colors\.xml$/.test(x.rel))) {
    const t = ctx.read(f);
    if (!t) continue;
    for (const m of t.matchAll(/<color\s+name="([^"]+)">\s*#([0-9a-fA-F]{6,8})\s*<\/color>/g)) {
      if (Object.keys(colors).length < 24) colors[m[1]] = '#' + m[2].slice(-6).toLowerCase();
    }
  }
  for (const f of ctx.files.filter((x) => x.ext === '.kt' && /(^|\/)(Color|Colors|Theme)\.kt$/.test(x.rel))) {
    const t = ctx.read(f);
    if (!t) continue;
    for (const m of t.matchAll(/\bval\s+(\w+)\s*=\s*Color\s*\(\s*0x[0-9a-fA-F]{2}([0-9a-fA-F]{6})\s*\)/g)) {
      if (Object.keys(colors).length < 24) colors[m[1]] = '#' + m[2].toLowerCase();
    }
  }
  if (Object.keys(colors).length) {
    app.colors = colors;
    const primary = Object.keys(colors).find((k) => /^(colorPrimary|primary|md_theme_light_primary|brand|accent|colorAccent)$/i.test(k));
    if (primary) app.accent = colors[primary];
  }

  if (caps.size) hints.push({ kind: 'system', label: `Declared capabilities: ${[...caps].sort().join(', ')}` });
  return { app, hints, launcher };
}

function escapeRe(/** @type {string} */ s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
