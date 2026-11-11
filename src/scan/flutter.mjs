// @ts-check
import { maskSource, matchClose, skipWs, lineIndex, stringLiteralAt, pushUnique } from './text.mjs';

/** @typedef {import('./index.mjs').ScanContext} ScanContext */
/** @typedef {import('./index.mjs').Candidate} Candidate */
/** @typedef {import('./index.mjs').Link} Link */
/** @typedef {import('./index.mjs').DetectorResult} DetectorResult */
/** @typedef {import('./index.mjs').Hint} Hint */

const WIDGET_BASES = /\b(StatelessWidget|StatefulWidget|ConsumerWidget|ConsumerStatefulWidget|HookWidget|HookConsumerWidget|StatefulHookConsumerWidget)\b/;

const SIGNALS = /** @type {[string, RegExp][]} */ ([
  ['Scaffold', /\b(Scaffold|CupertinoPageScaffold)\s*\(/],
  ['AppBar', /\b(AppBar|SliverAppBar|CupertinoNavigationBar)\s*\(/],
  ['BottomNavigationBar', /\b(BottomNavigationBar|NavigationBar|CupertinoTabBar|NavigationRail)\s*\(/],
  ['Drawer', /\b(Drawer|NavigationDrawer)\s*\(/],
  ['TabBar', /\b(TabBar|TabBarView|DefaultTabController)\s*\(/],
  ['ListView', /\b(ListView|GridView|CustomScrollView|SliverList)\b/],
  ['FloatingActionButton', /\bFloatingActionButton\b/],
  ['Form', /\b(Form|TextFormField|TextField|CupertinoTextField)\s*\(/],
  ['SearchBar', /\b(SearchBar|SearchAnchor|showSearch)\b/],
  ['RefreshIndicator', /\bRefreshIndicator\s*\(/],
  ['Dismissible', /\b(Dismissible|Slidable)\s*\(/],
  ['PopupMenu', /\b(PopupMenuButton|DropdownButton|MenuAnchor)\b/],
  ['dialog', /\bshow(Dialog|CupertinoDialog|GeneralDialog|AdaptiveDialog)\s*\(/],
  ['bottomSheet', /\bshow(Modal)?BottomSheet\s*\(|\bshowCupertinoModalPopup\s*\(/],
  ['datePicker', /\bshow(Date|Time|DateRange)Picker\s*\(/],
  ['Switch', /\b(Switch|SwitchListTile|Checkbox|CheckboxListTile|Radio)\b/],
  ['Map', /\b(GoogleMap|FlutterMap|MapboxMap)\s*\(/],
  ['camera', /\b(CameraPreview|MobileScanner|ImagePicker)\b/],
  ['chart', /\b(LineChart|BarChart|PieChart|SfCartesianChart)\s*\(/],
  ['web', /\b(WebViewWidget|InAppWebView)\b/],
  ['share', /\bShare\.share\w*\s*\(/],
]);

/** Calls whose builder argument presents another widget. */
const ZONES = /** @type {[RegExp, Link['via']][]} */ ([
  [/\bshow(?:Modal)?BottomSheet\s*(?:<[^>]*>\s*)?(?=\()/g, 'sheet'],
  [/\bshowCupertinoModalPopup\s*(?:<[^>]*>\s*)?(?=\()/g, 'sheet'],
  [/\bshow(?:Dialog|CupertinoDialog|GeneralDialog|AdaptiveDialog)\s*(?:<[^>]*>\s*)?(?=\()/g, 'dialog'],
  [/\.\s*push(?:Replacement|AndRemoveUntil)\s*(?:<[^>]*>\s*)?(?=\()/g, 'replace'],
  [/\b(?:MaterialPageRoute|CupertinoPageRoute|PageRouteBuilder|MaterialWithModalsPageRoute)\s*(?:<[^>]*>\s*)?(?=\()/g, 'push'],
  [/\b(?:IndexedStack|TabBarView|PageView)\s*(?=\()/g, 'tab'],
]);

/**
 * Flutter widgets, Navigator / named routes / go_router.
 * @param {ScanContext} ctx
 * @returns {DetectorResult | null}
 */
export function detectFlutter(ctx) {
  const pubspec = ctx.files.find((f) => f.rel === 'pubspec.yaml' || /(^|\/)pubspec\.yaml$/.test(f.rel));
  const sources = ctx.files.filter((f) => f.ext === '.dart' && !f.test && !/\.(g|freezed|gr|mocks)\.dart$/.test(f.name));
  if (!pubspec || sources.length === 0) return null;
  const pub = ctx.read(pubspec) ?? '';
  if (!/\bflutter\s*:/.test(pub)) return null;

  /** @type {Map<string, Candidate>} */
  const byName = new Map();
  /** @type {{owner: string, file: string, text: string, masked: string, open: number, close: number}[]} */
  const bodies = [];
  /** @type {Set<string>} */
  const privates = new Set();

  for (const f of sources) {
    const text = ctx.read(f);
    if (text == null) continue;
    const masked = maskSource(text, 'dart');
    const lineOf = lineIndex(text);
    for (const m of masked.matchAll(/\bclass\s+(\w+)\s*(?:<[^>{]*>)?\s+extends\s+([^{]*?)\{/g)) {
      const open = /** @type {number} */ (m.index) + m[0].length - 1;
      const close = matchClose(masked, open);
      if (close === -1) continue;
      const supers = m[2];
      const stateOf = /\b(?:Consumer)?State\s*<\s*(\w+)\s*>/.exec(supers);
      if (stateOf) {
        bodies.push({ owner: stateOf[1], file: f.rel, text, masked, open, close });
        continue;
      }
      if (!WIDGET_BASES.test(supers)) continue;
      const name = m[1];
      bodies.push({ owner: name, file: f.rel, text, masked, open, close });
      if (name.startsWith('_')) privates.add(name);
      if (!byName.has(name)) {
        byName.set(name, { key: name, stack: 'flutter', file: f.rel, line: lineOf(/** @type {number} */ (m.index)), role: 'component', likelihood: 'low', signals: [], texts: [], links: [], reasons: [] });
      }
    }
  }
  if (byName.size === 0) return null;

  const names = [...byName.keys()];
  const refRe = new RegExp(`(?<![\\w.])(?:const\\s+)?(${names.map(escapeRe).join('|')})\\s*(?=\\()`, 'g');

  // Route tables: named routes + go_router. path/name -> widget
  /** @type {Map<string, string>} */
  const routes = new Map();
  /** @type {Set<string>} */
  const roots = new Set();
  /** @type {string | null} */
  let initialRoute = null;
  /** @type {string | null} */
  let appTitle = null;

  for (const f of sources) {
    const text = ctx.read(f);
    if (text == null) continue;
    const masked = maskSource(text, 'dart');

    // '/path': (context) => Widget()
    for (const m of masked.matchAll(/(['"])\s*:\s*\([^)]*\)\s*(?:=>|\{\s*return)\s*(?:const\s+)?(\w+)\s*\(/g)) {
      if (!byName.has(m[2])) continue;
      const q = /** @type {number} */ (m.index);
      const startQ = masked.lastIndexOf(m[1], q - 1);
      if (startQ !== -1) routes.set(normPath(text.slice(startQ + 1, q)), m[2]);
    }
    // GoRoute(path: '/x', name: 'x', builder: (c, s) => Widget())
    for (const m of masked.matchAll(/\b(GoRoute|ShellRoute|StatefulShellBranch)\s*(?=\()/g)) {
      const open = /** @type {number} */ (m.index) + m[0].length;
      const close = matchClose(masked, open);
      if (close === -1 || m[1] !== 'GoRoute') continue;
      // only this route's own arguments, not nested `routes: [...]`
      const nested = /\broutes\s*:\s*(?:<[^>]*>\s*)?\[/.exec(masked.slice(open, close));
      const ownEnd = nested ? open + nested.index : close;
      const own = masked.slice(open, ownEnd);
      const pm = /\bpath\s*:\s*/.exec(own);
      const nm = /\bname\s*:\s*/.exec(own);
      refRe.lastIndex = 0;
      const w = refRe.exec(own);
      if (!w) continue;
      const p = pm ? stringLiteralAt(text, masked, open + pm.index + pm[0].length) : null;
      const n = nm ? stringLiteralAt(text, masked, open + nm.index + nm[0].length) : null;
      if (p) routes.set(normPath(p), w[1]);
      if (n) routes.set(`name:${n}`, w[1]);
    }
    // case '/x': return MaterialPageRoute(builder: (_) => Widget());
    for (const m of masked.matchAll(/\bcase\s+(['"])/g)) {
      const q = /** @type {number} */ (m.index) + m[0].length - 1;
      const endQ = masked.indexOf(m[1], q + 1);
      if (endQ === -1) continue;
      refRe.lastIndex = 0;
      const tail = masked.slice(endQ, endQ + 300);
      const w = refRe.exec(tail);
      const nextCase = tail.search(/\bcase\s+['"]|\bdefault\s*:/);
      if (w && (nextCase === -1 || w.index < nextCase)) routes.set(normPath(text.slice(q + 1, endQ)), w[1]);
    }
    // MaterialApp(home: Widget()) / initialRoute
    for (const m of masked.matchAll(/\b(?:Material|Cupertino|Widgets)App(?:\.router)?\s*(?=\()/g)) {
      const open = /** @type {number} */ (m.index) + m[0].length;
      const close = matchClose(masked, open);
      if (close === -1) continue;
      const args = masked.slice(open, close);
      const hm = /\bhome\s*:\s*(?:const\s+)?(\w+)\s*\(/.exec(args);
      if (hm && byName.has(hm[1])) roots.add(hm[1]);
      const im = /\binitialRoute\s*:\s*/.exec(args);
      if (im) initialRoute = stringLiteralAt(text, masked, open + im.index + im[0].length);
      const tm = /\btitle\s*:\s*/.exec(args);
      if (tm) appTitle ??= stringLiteralAt(text, masked, open + tm.index + tm[0].length);
    }
    const il = /\binitialLocation\s*:\s*/.exec(masked);
    if (il) initialRoute ??= stringLiteralAt(text, masked, il.index + il[0].length);
  }
  if (initialRoute && routes.has(normPath(initialRoute))) roots.add(/** @type {string} */ (routes.get(normPath(initialRoute))));
  if (roots.size === 0 && routes.has('/')) roots.add(/** @type {string} */ (routes.get('/')));

  for (const b of bodies) {
    const cand = byName.get(b.owner);
    if (!cand) continue;
    const { text, masked } = b;
    const body = masked.slice(b.open, b.close + 1);
    const base = b.open;
    const lineOf = lineIndex(text);

    for (const [name, re] of SIGNALS) if (re.test(body)) pushUnique(cand.signals, name);

    // Title: AppBar(title: Text('…'))
    const bar = /\b(?:AppBar|SliverAppBar|CupertinoNavigationBar)\s*(?=\()/.exec(body);
    if (bar && !cand.title) {
      const open = base + bar.index + bar[0].length;
      const close = matchClose(masked, open);
      if (close !== -1) {
        const tm = /\b(?:title|middle)\s*:\s*(?:const\s+)?Text\s*\(\s*/.exec(masked.slice(open, close));
        const lit = tm ? stringLiteralAt(text, masked, open + tm.index + tm[0].length) : null;
        if (lit) cand.title = lit;
      }
    }

    for (const m of body.matchAll(/\b(?:Text|Tab|Tooltip)\s*\(\s*|\b(?:label|labelText|hintText|tooltip|title)\s*:\s*(?:const\s+)?(?:Text\s*\(\s*)?/g)) {
      const lit = stringLiteralAt(text, masked, base + /** @type {number} */ (m.index) + m[0].length);
      if (lit && lit.length <= 40) pushUnique(cand.texts, lit, 16);
    }

    /** @type {{start: number, end: number, via: Link['via']}[]} */
    const zones = [];
    const hasTabs = /\b(BottomNavigationBar|NavigationBar|CupertinoTabBar|NavigationRail|TabBar)\s*\(/.test(body);
    for (const [re, via] of ZONES) {
      re.lastIndex = 0;
      for (const m of body.matchAll(re)) {
        if (via === 'tab' && !hasTabs) continue;
        const at = base + /** @type {number} */ (m.index);
        const close = matchClose(masked, at + m[0].length);
        if (close !== -1) zones.push({ start: at, end: close, via });
      }
    }
    if (hasTabs) {
      // final _pages = [HomePage(), SearchPage()];
      for (const m of body.matchAll(/\b_?(?:pages|screens|tabs|views|children|destinations|widgetOptions)\b[^=;\n]*=\s*(?:const\s+)?(?:<[^>]*>\s*)?(?=\[)/gi)) {
        const open = base + /** @type {number} */ (m.index) + m[0].length;
        const close = matchClose(masked, open);
        if (close !== -1) zones.push({ start: open, end: close, via: 'tab' });
      }
    }

    refRe.lastIndex = 0;
    for (const m of body.matchAll(refRe)) {
      if (m[1] === b.owner) continue;
      const at = base + /** @type {number} */ (m.index);
      const around = zones.filter((z) => at >= z.start && at < z.end);
      let via = /** @type {Link['via']} */ ('embed');
      if (around.length) {
        via = around.reduce((a, z) => (z.end - z.start < a.end - a.start ? z : a)).via;
        // a page route built inside pushReplacement(...) replaces the current screen
        if (via === 'push' && around.some((z) => z.via === 'replace')) via = 'replace';
      }
      if (!cand.links.some((l) => l.to === m[1] && l.via === via)) cand.links.push({ to: m[1], via, line: lineOf(at) });
    }

    // Named navigation: pushNamed / context.go / context.push / goNamed
    for (const m of body.matchAll(/\b(pushNamed|pushReplacementNamed|popAndPushNamed|pushNamedAndRemoveUntil|goNamed|pushReplacement|go|push)\s*(?:<[^>]*>\s*)?\(\s*(?:context\s*,\s*)?/g)) {
      const from = base + /** @type {number} */ (m.index) + m[0].length;
      const lit = stringLiteralAt(text, masked, from);
      if (!lit) continue;
      const key = /^goNamed$/.test(m[1]) || (!lit.startsWith('/') && routes.has(`name:${lit}`)) ? `name:${lit}` : normPath(lit);
      const to = routes.get(key) ?? matchDynamic(routes, key);
      if (!to || to === b.owner) continue;
      /** @type {Link['via']} */
      const via = /Replacement|RemoveUntil|^go/.test(m[1]) ? 'replace' : 'push';
      if (!cand.links.some((l) => l.to === to)) cand.links.push({ to, via, line: lineOf(from) });
    }
  }

  // Classify
  /** @type {Map<string, Set<string>>} */
  const incoming = new Map();
  for (const cand of byName.values()) {
    for (const l of cand.links) {
      if (!incoming.has(l.to)) incoming.set(l.to, new Set());
      /** @type {Set<string>} */ (incoming.get(l.to)).add(l.via);
    }
  }
  const routed = new Set(routes.values());
  for (const cand of byName.values()) {
    const inc = incoming.get(cand.key) ?? new Set();
    const presented = [...inc].filter((v) => v !== 'embed');
    const tabLinks = cand.links.filter((l) => l.via === 'tab').length;
    if (/App$/.test(cand.key) && cand.links.every((l) => l.via === 'embed') && !cand.signals.includes('Scaffold')) {
      cand.role = 'container';
      cand.likelihood = 'low';
      cand.reasons.push('application widget');
      continue;
    }
    if (tabLinks >= 2) {
      cand.role = 'container';
      cand.likelihood = 'medium';
      cand.reasons.push(`hosts ${tabLinks} tabs`);
      continue;
    }
    if (routed.has(cand.key)) cand.reasons.push('registered route');
    if (roots.has(cand.key)) cand.reasons.push('app home');
    if (presented.length) cand.reasons.push(`presented via ${presented.sort().join(', ')}`);
    if (cand.reasons.length) {
      cand.role = 'screen';
      cand.likelihood = 'high';
      continue;
    }
    const screeny = /(Screen|Page|View)$/.test(cand.key) && !privates.has(cand.key);
    if (screeny && cand.signals.includes('Scaffold')) {
      cand.role = 'screen';
      cand.likelihood = inc.has('embed') ? 'medium' : 'high';
      cand.reasons.push('Scaffold + screen-like name');
    } else if (cand.signals.includes('Scaffold') && !inc.has('embed') && !privates.has(cand.key)) {
      cand.role = 'screen';
      cand.likelihood = 'medium';
      cand.reasons.push('has a Scaffold and is not embedded anywhere');
    } else if (inc.has('embed')) {
      cand.reasons.push('only built inside other widgets');
    }
  }

  /** @type {Hint[]} */
  const hints = [];
  const deps = [...pub.matchAll(/^\s{2}([a-z_0-9]+)\s*:/gm)].map((m) => m[1]);
  const notable = deps.filter((d) => /^(go_router|auto_route|flutter_riverpod|riverpod|flutter_bloc|provider|get|firebase_\w+|flutter_local_notifications|in_app_purchase|purchases_flutter|google_maps_flutter|geolocator|camera|image_picker|mobile_scanner|home_widget|share_plus|url_launcher|webview_flutter|sqflite|drift|isar|hive|supabase_flutter|google_mobile_ads|health|local_auth|fl_chart)$/.test(d));
  if (notable.length) hints.push({ kind: 'system', label: `Notable packages: ${notable.join(', ')}` });
  if (routes.size) hints.push({ kind: 'navigation', label: `Routes: ${[...routes.entries()].slice(0, 30).map(([k, v]) => `${k}→${v}`).join(', ')}` });

  /** @type {import('./index.mjs').AppInfo} */
  const app = {};
  const nm = /^name\s*:\s*([\w-]+)/m.exec(pub);
  if (appTitle) app.name = appTitle;
  else if (nm) app.name = nm[1];

  return {
    stacks: [{ id: 'flutter', platform: 'cross-platform', evidence: [`${byName.size} widgets`, ...(routes.size ? [`${routes.size} routes`] : [])] }],
    candidates: [...byName.values()],
    hints,
    entry: [...roots][0] ?? null,
    app,
  };
}

/** '/detail/:id?x=1' → '/detail/:' (dynamic segments collapsed). */
function normPath(/** @type {string} */ p) {
  const clean = p.split(/[?#]/)[0].replace(/\$\{[^}]*\}|\$\w+/g, ':x');
  const segs = clean.split('/').map((s) => (s.startsWith(':') || s.startsWith('{') ? ':' : s));
  const out = segs.join('/').replace(/\/+$/, '');
  return out === '' ? '/' : out;
}

/** Match '/detail/42' against a registered '/detail/:'. */
function matchDynamic(/** @type {Map<string, string>} */ routes, /** @type {string} */ key) {
  const segs = key.split('/');
  for (const [pattern, widget] of routes) {
    const ps = pattern.split('/');
    if (ps.length === segs.length && ps.every((s, i) => s === ':' || s === segs[i])) return widget;
  }
  return null;
}

function escapeRe(/** @type {string} */ s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export const _test = { normPath, skipWs };
