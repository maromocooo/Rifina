// @ts-check
import { maskSource, matchClose, skipWs, lineIndex, stringLiteralAt, pushUnique } from './text.mjs';

/** @typedef {import('./index.mjs').ScanContext} ScanContext */
/** @typedef {import('./index.mjs').Candidate} Candidate */
/** @typedef {import('./index.mjs').Link} Link */
/** @typedef {import('./index.mjs').DetectorResult} DetectorResult */

const UIKIT_BASES = /^(UI|NS)?(Table|Collection|Page|TabBar|Navigation|Split|Hosting)?ViewController$/;
const BRIDGES = new Set(['UIViewRepresentable', 'UIViewControllerRepresentable', 'NSViewRepresentable', 'NSViewControllerRepresentable']);

/** Modifiers / containers that present another view, and how. */
const PRESENTERS = /** @type {{re: RegExp, via: Link['via']}[]} */ ([
  { re: /\.sheet\s*(?=\()/g, via: 'sheet' },
  { re: /\.inspector\s*(?=\()/g, via: 'sheet' },
  { re: /\.fullScreenCover\s*(?=\()/g, via: 'cover' },
  { re: /\.popover\s*(?=\()/g, via: 'popover' },
  { re: /\.navigationDestination\s*(?=\()/g, via: 'push' },
  { re: /\bTabView\s*(?=[({])/g, via: 'tab' },
  { re: /\bNavigationSplitView\s*(?=[({])/g, via: 'push' },
]);

/** API usage worth surfacing as a feature hint: [signal name, pattern]. */
const SIGNALS = /** @type {[string, RegExp][]} */ ([
  ['NavigationStack', /\bNavigation(Stack|View)\b/],
  ['NavigationSplitView', /\bNavigationSplitView\b/],
  ['TabView', /\bTabView\b/],
  ['List', /\bList\s*[({]/],
  ['Form', /\bForm\s*[({]/],
  ['toolbar', /\.toolbar\s*[({]/],
  ['searchable', /\.searchable\s*\(/],
  ['refreshable', /\.refreshable\s*[({]/],
  ['swipeActions', /\.swipeActions\s*[({]/],
  ['onDelete', /\.onDelete\s*[({]/],
  ['onMove', /\.onMove\s*[({]/],
  ['contextMenu', /\.contextMenu\s*[({]/],
  ['alert', /\.alert\s*\(/],
  ['confirmationDialog', /\.confirmationDialog\s*\(/],
  ['Menu', /\bMenu\s*[({]/],
  ['Map', /\bMap\s*[({]/],
  ['Chart', /\bChart\s*[({]/],
  ['PhotosPicker', /\bPhotosPicker\b/],
  ['camera', /\b(AVCaptureSession|CameraPreview|DataScannerViewController|VNDetectBarcodesRequest)\b/],
  ['ShareLink', /\bShareLink\b/],
  ['fileExporter', /\.file(Exporter|Importer)\s*\(/],
  ['DatePicker', /\bDatePicker\b/],
  ['TextField', /\b(TextField|SecureField|TextEditor)\b/],
  ['Toggle', /\bToggle\s*\(/],
  ['Picker', /\bPicker\s*\(/],
  ['Stepper', /\b(Stepper|Slider)\s*\(/],
  ['video', /\b(VideoPlayer|AVPlayer)\b/],
  ['web', /\b(WKWebView|WebView|SFSafariViewController)\b/],
  ['purchase', /\b(StoreView|SubscriptionStoreView|ProductView|Product\.purchase|StoreKit)\b/],
  ['signIn', /\b(SignInWithAppleButton|ASAuthorization)\b/],
  ['onOpenURL', /\.onOpenURL\s*[({]/],
  ['AppStorage', /@AppStorage\b/],
  ['programmaticNavigation', /\b(path|navigationPath|router|coordinator)\s*\.\s*(append|push|navigate)\s*\(/],
]);

const TEXT_CALLS =
  /\b(Button|Label|Text|Toggle|Picker|Section|TextField|SecureField|Stepper|DatePicker|NavigationLink|LabeledContent|Menu|ShareLink|Link|Tab)\s*\(|\.(alert|confirmationDialog|navigationTitle|badge)\s*\(|\bprompt\s*:/g;

/**
 * @typedef {object} Decl
 * @property {string} name
 * @property {'view'|'app'|'vc'|'bridge'|'widget'} kind
 * @property {string} file
 * @property {number} line
 * @property {number} open    offset of the body's opening brace
 * @property {number} close   offset of the matching closing brace
 * @property {string} text    original source
 * @property {string} masked  comments/strings/previews blanked
 * @property {boolean} isPrivate
 */

/**
 * SwiftUI + UIKit detector.
 * @param {ScanContext} ctx
 * @returns {DetectorResult | null}
 */
export function detectSwift(ctx) {
  const files = ctx.files.filter((f) => f.ext === '.swift' && !f.test);
  if (files.length === 0) return null;

  /** @type {Decl[]} */
  const decls = [];
  /** @type {Map<string, number>} */
  const imports = new Map();
  let swiftuiFiles = 0;
  let uikitFiles = 0;
  /** @type {{name: string, file: string, line: number, open: number, close: number, text: string, masked: string}[]} */
  const extensions = [];
  /** @type {string[]} */
  const rootAssignments = [];

  for (const f of files) {
    const text = ctx.read(f);
    if (text == null) continue;
    let masked = maskSource(text, 'swift');
    masked = blankPreviews(masked);
    const lineOf = lineIndex(text);

    for (const m of masked.matchAll(/^[ \t]*(?:@\w+[ \t]+)*import[ \t]+(?:(?:struct|class|enum|protocol|typealias|func|let|var)[ \t]+)?(\w+)/gm)) {
      imports.set(m[1], (imports.get(m[1]) ?? 0) + 1);
    }
    if (/^\s*import\s+SwiftUI\b/m.test(masked)) swiftuiFiles++;
    if (/^\s*import\s+UIKit\b/m.test(masked)) uikitFiles++;

    const declRe =
      /((?:\b(?:private|fileprivate|public|internal|final|open)\s+)*)\b(struct|class|extension)\s+([A-Za-z_]\w*)\s*(?:<[^>{}]*>)?\s*:\s*([^{]*?)\{/g;
    for (const m of masked.matchAll(declRe)) {
      const conformances = m[4]
        .replace(/\bwhere\b[\s\S]*$/, '')
        .split(',')
        .map((s) => s.replace(/<[\s\S]*$/, '').replace(/\b(any|some)\s+/, '').trim())
        .filter(Boolean);
      /** @type {Decl['kind'] | null} */
      let kind = null;
      if (conformances.some((cf) => BRIDGES.has(cf))) kind = 'bridge';
      else if (conformances.includes('View')) kind = 'view';
      else if (conformances.includes('App')) kind = 'app';
      else if (conformances.includes('Widget') || conformances.includes('WidgetBundle')) kind = 'widget';
      else if (m[2] === 'class' && conformances.some((cf) => UIKIT_BASES.test(cf) || /ViewController$/.test(cf))) kind = 'vc';
      if (!kind) continue;
      const open = /** @type {number} */ (m.index) + m[0].length - 1;
      const close = matchClose(masked, open);
      if (close === -1) continue;
      decls.push({
        name: m[3],
        kind,
        file: f.rel,
        line: lineOf(/** @type {number} */ (m.index) + m[1].length),
        open,
        close,
        text,
        masked,
        isPrivate: /\b(private|fileprivate)\b/.test(m[1]),
      });
    }

    for (const m of masked.matchAll(/\bextension\s+([A-Za-z_]\w*)\s*(?:where\b[^{]*)?\{/g)) {
      const open = /** @type {number} */ (m.index) + m[0].length - 1;
      const close = matchClose(masked, open);
      if (close !== -1) extensions.push({ name: m[1], file: f.rel, line: lineOf(/** @type {number} */ (m.index)), open, close, text, masked });
    }

    for (const m of masked.matchAll(/\brootViewController\s*=\s*([^\n;]*)/g)) rootAssignments.push(m[1]);
  }

  const views = decls.filter((d) => d.kind === 'view' || d.kind === 'bridge');
  const vcs = decls.filter((d) => d.kind === 'vc');
  if (views.length === 0 && vcs.length === 0) return null;

  const symbolNames = [...new Set([...views, ...vcs].map((d) => d.name))];
  const refRe = symbolNames.length
    ? new RegExp(`(?<![\\w.])(${symbolNames.map(escapeRe).join('|')})\\s*(?:<[^>(){}]*>)?\\s*(?=[({])`, 'g')
    : null;

  /** @type {Map<string, Candidate>} */
  const byName = new Map();
  for (const d of [...views, ...vcs]) {
    if (byName.has(d.name)) continue; // first declaration wins (extensions / duplicates)
    byName.set(d.name, {
      key: d.name,
      stack: d.kind === 'vc' ? 'uikit' : 'swiftui',
      file: d.file,
      line: d.line,
      role: 'component',
      likelihood: 'low',
      signals: [],
      texts: [],
      links: [],
      reasons: [],
    });
  }

  /** @type {Set<string>} */
  const bridges = new Set(decls.filter((d) => d.kind === 'bridge').map((d) => d.name));
  /** @type {Set<string>} */
  const privateViews = new Set(views.filter((d) => d.isPrivate).map((d) => d.name));

  // App entry points: `WindowGroup { RootView() }`. When the scene switches between
  // views (`if signedIn { Main() } else { SignIn() }`) every branch is a root.
  /** @type {{app: string, root: string | null, file: string, line: number}[]} */
  const entries = [];
  /** @type {Set<string>} */
  const sceneRoots = new Set();
  /** @type {{root: string, links: Link[], app: string}[]} */
  const sceneLinks = [];
  for (const d of decls.filter((x) => x.kind === 'app')) {
    /** @type {Candidate} */
    const pseudo = { key: d.name, stack: 'swiftui', file: d.file, line: d.line, role: 'entry', likelihood: 'low', signals: [], texts: [], links: [], reasons: [] };
    analyzeBody(d, pseudo, refRe);
    const body = d.masked.slice(d.open, d.close);
    const wg = /\b(WindowGroup|DocumentGroup|MenuBarExtra|Window)\s*(?=[({])/.exec(body);
    let root = null;
    if (wg && refRe) {
      const from = d.open + wg.index;
      const ext = callExtent(d.masked, from + wg[0].length);
      if (ext) {
        const zones = conditionalZones(d.masked, from, ext.end);
        refRe.lastIndex = 0;
        for (const r of d.masked.slice(from, ext.end).matchAll(refRe)) {
          const at = from + /** @type {number} */ (r.index);
          if (root == null) root = r[1];
          if (r[1] === root || inBranch(d.masked, zones, at)) sceneRoots.add(r[1]);
        }
      }
    }
    entries.push({ app: d.name, root, file: d.file, line: d.line });
    // Presentations declared on the App scene (e.g. onboarding covers) belong to the root view.
    if (root) sceneLinks.push({ root, links: pseudo.links.filter((l) => l.to !== root && l.via !== 'embed'), app: d.name });
  }

  for (const d of [...views, ...vcs]) {
    const cand = /** @type {Candidate} */ (byName.get(d.name));
    if (cand.file !== d.file || cand.line !== d.line) continue;
    analyzeBody(d, cand, refRe, { swapsContent: sceneRoots.has(d.name) });
    if (d.kind === 'vc') analyzeViewController(d, cand, symbolNames);
  }

  // `extension HomeView { var header: some View { … } }` — parts of a view declared in plain extensions
  for (const ext of extensions) {
    const cand = byName.get(ext.name);
    if (!cand) continue;
    const kind = cand.stack === 'uikit' ? 'vc' : 'view';
    /** @type {Decl} */
    const d = { ...ext, kind, isPrivate: false };
    analyzeBody(d, cand, refRe, { swapsContent: sceneRoots.has(ext.name) });
    if (kind === 'vc') analyzeViewController(d, cand, symbolNames);
  }

  for (const sl of sceneLinks) {
    const rootCand = byName.get(sl.root);
    if (rootCand) for (const l of sl.links) rootCand.links.push({ ...l, declaredIn: sl.app });
  }

  // Classify.
  /** @type {Map<string, Set<string>>} */
  const incoming = new Map();
  for (const cand of byName.values()) {
    for (const l of cand.links) {
      if (l.to === cand.key) continue;
      if (!incoming.has(l.to)) incoming.set(l.to, new Set());
      /** @type {Set<string>} */ (incoming.get(l.to)).add(l.via);
    }
  }
  // UIKit: `window.rootViewController = UINavigationController(rootViewController: ListViewController())`
  /** @type {string | null} */
  let uikitRoot = null;
  if (refRe) {
    for (const rhs of rootAssignments) {
      refRe.lastIndex = 0;
      const r = refRe.exec(rhs);
      if (r) {
        uikitRoot = r[1];
        break;
      }
    }
  }
  const roots = new Set([...sceneRoots, uikitRoot].filter(Boolean));

  for (const cand of byName.values()) {
    const inc = incoming.get(cand.key) ?? new Set();
    const presented = [...inc].filter((v) => v !== 'embed');
    const tabLinks = cand.links.filter((l) => l.via === 'tab').length;
    const reasons = cand.reasons;

    if (bridges.has(cand.key)) {
      cand.role = 'component';
      cand.likelihood = 'low';
      reasons.push('UIKit bridge (Representable)');
      continue;
    }
    if (tabLinks >= 2) {
      cand.role = 'container';
      cand.likelihood = 'medium';
      reasons.push(`hosts ${tabLinks} tabs`);
      if (roots.has(cand.key)) reasons.push('app root');
      continue;
    }
    if (roots.has(cand.key)) reasons.push('app root');
    if (presented.length) reasons.push(`presented via ${presented.sort().join(', ')}`);
    if (cand.title) reasons.push('has navigationTitle');
    if (cand.stack === 'uikit') reasons.push('UIViewController subclass');

    if (reasons.length) {
      cand.role = 'screen';
      cand.likelihood = 'high';
      continue;
    }
    const screenyName = /(Screen|Page|Scene)$/.test(cand.key);
    const screenyBody = cand.signals.some((s) => s === 'toolbar' || s === 'Form' || s === 'NavigationStack');
    if (!inc.has('embed') && !privateViews.has(cand.key) && (screenyName || screenyBody)) {
      cand.role = 'screen';
      cand.likelihood = 'medium';
      reasons.push(screenyName ? 'name looks like a screen' : 'has screen-level chrome and is not embedded anywhere');
    } else {
      cand.role = 'component';
      cand.likelihood = 'low';
      if (inc.has('embed')) reasons.push('only embedded inside other views');
    }
  }

  const storyboard = detectStoryboards(ctx, byName);

  /** @type {import('./index.mjs').Hint[]} */
  const hints = [];
  for (const d of decls.filter((x) => x.kind === 'widget')) {
    hints.push({ kind: 'system', label: `Widget: ${d.name}`, file: d.file, line: d.line });
  }
  for (const e of entries) {
    hints.push({ kind: 'entry', label: `App entry: ${e.app}${e.root ? ` → ${e.root}` : ''}`, file: e.file, line: e.line });
  }

  const candidates = [...byName.values()];
  const hasSwiftUI = views.some((d) => d.kind === 'view');
  /** @type {import('./index.mjs').StackInfo[]} */
  const stacks = [];
  if (hasSwiftUI) {
    stacks.push({ id: 'swiftui', platform: 'apple', evidence: [`${swiftuiFiles} files import SwiftUI`, `${views.filter((d) => d.kind === 'view').length} View types`] });
  }
  if (vcs.length || storyboard.count) {
    stacks.push({ id: 'uikit', platform: 'apple', evidence: [`${vcs.length} view controllers`, ...(storyboard.count ? [`${storyboard.count} storyboard scenes`] : [])] });
  }

  return {
    stacks,
    candidates,
    hints,
    entry: entries.map((e) => e.root).find(Boolean) ?? uikitRoot ?? storyboard.initial ?? null,
    imports: Object.fromEntries([...imports.entries()].sort((a, b) => b[1] - a[1])),
    nameHint: entries.map((e) => e.app.replace(/App$/, '')).find(Boolean) ?? null,
  };
}

/**
 * Collect title, texts, signals and outgoing links from one declaration body.
 * @param {Decl} d
 * @param {Candidate} cand
 * @param {RegExp | null} refRe
 * @param {{swapsContent?: boolean}} [opts]  the view is an app root: views it shows in `if` / `switch` branches replace each other
 */
function analyzeBody(d, cand, refRe, opts = {}) {
  const { masked, text } = d;
  const lineOf = lineIndex(text);
  const body = masked.slice(d.open, d.close + 1);
  const base = d.open;

  for (const [name, re] of SIGNALS) if (re.test(body)) pushUnique(cand.signals, name);

  // Title
  const t = /\.navigation(?:Bar)?Title\s*\(\s*(?:(?:Text|LocalizedStringKey|LocalizedStringResource|NSLocalizedString|String)\s*\(\s*(?:localized\s*:\s*)?)?/.exec(body);
  if (t && !cand.title) {
    const lit = stringLiteralAt(text, masked, base + t.index + t[0].length);
    if (lit) cand.title = lit;
  }
  if (!cand.title && d.kind === 'vc') {
    const vt = /\b(?:self\.)?(?:navigationItem\.)?title\s*=\s*/.exec(body);
    if (vt) {
      const lit = stringLiteralAt(text, masked, base + vt.index + vt[0].length);
      if (lit) cand.title = lit;
    }
  }

  // Visible strings (helps the agent name features in the app's own words).
  for (const m of body.matchAll(TEXT_CALLS)) {
    const lit = stringLiteralAt(text, masked, base + /** @type {number} */ (m.index) + m[0].length);
    if (lit && lit.length <= 40) pushUnique(cand.texts, lit, 16);
  }

  if (!refRe) return;

  /** @type {{start: number, end: number, via: Link['via']}[]} */
  const zones = [];
  /** @type {{start: number, end: number}[]} */
  const tabViews = [];

  for (const p of PRESENTERS) {
    p.re.lastIndex = 0;
    for (const m of body.matchAll(p.re)) {
      const at = base + /** @type {number} */ (m.index);
      const ext = callExtent(masked, at + m[0].length);
      if (!ext) continue;
      let via = p.via;
      if (via === 'tab') {
        // `TabView { … }.tabViewStyle(.page)` is a pager, not a tab bar.
        if (/\.tabViewStyle\s*\(\s*(?:\.page|PageTabViewStyle)/.test(masked.slice(ext.end, ext.end + 400))) via = 'embed';
        else tabViews.push({ start: at, end: ext.end });
      }
      zones.push({ start: at, end: ext.end, via });
    }
  }

  // NavigationLink: only the destination is a push; the label is ordinary content.
  for (const m of body.matchAll(/\bNavigationLink\s*(?=[({])/g)) {
    const at = base + /** @type {number} */ (m.index);
    const ext = callExtent(masked, at + m[0].length);
    if (!ext) continue;
    zones.push({ start: at, end: ext.end, via: 'embed' });
    const args = ext.parts.find((p) => p.kind === 'args');
    const closures = ext.parts.filter((p) => p.kind === 'closure');
    const argText = args ? masked.slice(args.start, args.end) : '';
    const dm = /\bdestination\s*:/.exec(argText);
    if (args && dm) {
      zones.push({ start: args.start + dm.index, end: args.end, via: 'push' });
    } else if (!/\bvalue\s*:/.test(argText)) {
      const dest = closures.find((cl) => cl.label === 'destination') ?? closures.find((cl) => cl.label === null);
      if (dest) zones.push({ start: dest.start, end: dest.end, via: 'push' });
    }
  }

  // Tab titles: `.tabItem { Label("本棚", systemImage: "…") }` / `Tab("本棚", systemImage: "…") { … }`
  /** @type {{at: number, label: string}[]} */
  const tabLabels = [];
  for (const m of body.matchAll(/\.tabItem\s*(?=[({])/g)) {
    const at = base + /** @type {number} */ (m.index);
    const ext = callExtent(masked, at + m[0].length);
    if (!ext) continue;
    const inner = masked.slice(at, ext.end);
    const lm = /\b(?:Label|Text)\s*\(/.exec(inner);
    const lit = lm ? stringLiteralAt(text, masked, at + lm.index + lm[0].length) : null;
    if (lit) tabLabels.push({ at, label: lit });
  }
  /** @type {{start: number, end: number, label: string}[]} */
  const tabBlocks = [];
  for (const m of body.matchAll(/(?<![\w.])Tab\s*(?=\()/g)) {
    const at = base + /** @type {number} */ (m.index);
    const ext = callExtent(masked, at + m[0].length);
    if (!ext) continue;
    const lit = stringLiteralAt(text, masked, at + m[0].length + 1);
    if (lit) tabBlocks.push({ start: at, end: ext.end, label: lit });
  }

  const branches = opts.swapsContent ? conditionalZones(masked, d.open, d.close) : [];

  refRe.lastIndex = 0;
  /** @type {{name: string, at: number, via: Link['via']}[]} */
  const refs = [];
  for (const m of body.matchAll(refRe)) {
    const name = m[1];
    if (name === d.name) continue;
    const at = base + /** @type {number} */ (m.index);
    let via = /** @type {Link['via']} */ ('embed');
    let best = Infinity;
    for (const z of zones) {
      if (at >= z.start && at < z.end && z.end - z.start < best) {
        best = z.end - z.start;
        via = z.via;
      }
    }
    // `switch tab { case .home: HomeView() … }` in a root view: a hand-rolled tab bar or a sign-in gate
    if (via === 'embed' && inBranch(masked, branches, at)) via = 'replace';
    refs.push({ name, at, via });
  }

  for (const r of refs) {
    /** @type {Link} */
    const link = { to: r.name, via: r.via, line: lineOf(r.at) };
    if (r.via === 'tab') {
      const block = tabBlocks.find((b) => r.at >= b.start && r.at < b.end);
      if (block) link.label = block.label;
      else {
        // the first `.tabItem` after this reference, before the next tab's content
        const nextRef = refs.find((o) => o.via === 'tab' && o.at > r.at);
        const lab = tabLabels.find((tl) => tl.at > r.at && (!nextRef || tl.at < nextRef.at));
        if (lab) link.label = lab.label;
      }
    }
    if (!cand.links.some((l) => l.to === link.to && l.via === link.via)) cand.links.push(link);
  }
}

/**
 * `if … { }`, `else { }` and `switch … { }` blocks inside masked[start, end).
 * @param {string} masked
 * @param {number} start
 * @param {number} end
 * @returns {{start: number, end: number}[]}
 */
function conditionalZones(masked, start, end) {
  /** @type {{start: number, end: number}[]} */
  const zones = [];
  const text = masked.slice(start, end);
  for (const m of text.matchAll(/\b(?:if|switch)\b[^{}]*\{|\belse\s*\{/g)) {
    const open = start + /** @type {number} */ (m.index) + m[0].length - 1;
    const close = matchClose(masked, open);
    if (close !== -1 && close <= end) zones.push({ start: open, end: close });
  }
  return zones;
}

/**
 * Whether the view referenced at `at` is the content of a conditional branch,
 * as opposed to decoration added by a modifier closure inside that branch
 * (`.overlay { Toast() }`, `.toolbar { … }`).
 * @param {string} masked
 * @param {{start: number, end: number}[]} zones
 * @param {number} at
 */
function inBranch(masked, zones, at) {
  for (const z of zones) {
    if (at < z.start || at >= z.end) continue;
    /** @type {number[]} */
    const open = [];
    for (let i = z.start + 1; i < at; i++) {
      if (masked[i] === '{') open.push(i);
      else if (masked[i] === '}') open.pop();
    }
    const decorated = open.some((b) => !zones.some((o) => o.start === b) && isModifierClosure(masked, b));
    if (!decorated) return true;
  }
  return false;
}

/** True when the `{` at `brace` opens the closure of a `.modifier(…) { … }` call. */
function isModifierClosure(/** @type {string} */ masked, /** @type {number} */ brace) {
  let i = brace - 1;
  while (i >= 0 && /\s/.test(masked[i])) i--;
  if (masked[i] === ')') {
    let depth = 0;
    for (; i >= 0; i--) {
      if (masked[i] === ')') depth++;
      else if (masked[i] === '(' && --depth === 0) break;
    }
    i--;
    while (i >= 0 && /\s/.test(masked[i])) i--;
  }
  return /\.[a-z_]\w*$/.test(masked.slice(Math.max(0, i - 60), i + 1));
}

/**
 * UIKit navigation calls: push / present / show, including the common
 * "instantiate into a local, then present" pattern.
 * @param {Decl} d
 * @param {Candidate} cand
 * @param {string[]} symbolNames
 */
function analyzeViewController(d, cand, symbolNames) {
  const body = d.masked.slice(d.open, d.close + 1);
  const lineOf = lineIndex(d.text);
  const known = new Set(symbolNames);
  /** @type {Map<string, string>} */
  const locals = new Map();
  for (const m of body.matchAll(/\b(?:let|var)\s+(\w+)\s*(?::\s*\w+\s*)?=\s*(?:UIHostingController\s*\(\s*rootView\s*:\s*)?([A-Z]\w*)\s*\(/g)) {
    if (known.has(m[2])) locals.set(m[1], m[2]);
  }
  const navRe = /\b(pushViewController|present|show|showDetailViewController|setViewControllers)\s*\(\s*(?:\[\s*)?(?:UINavigationController\s*\(\s*rootViewController\s*:\s*)?(?:UIHostingController\s*\(\s*rootView\s*:\s*)?([A-Za-z_]\w*)/g;
  for (const m of body.matchAll(navRe)) {
    const target = known.has(m[2]) ? m[2] : locals.get(m[2]);
    if (!target || target === d.name) continue;
    /** @type {Link['via']} */
    const via = m[1] === 'present' ? 'sheet' : m[1] === 'setViewControllers' ? 'replace' : 'push';
    // A reference that analyzeBody recorded as a plain "embed" is really this navigation.
    const existing = cand.links.find((l) => l.to === target);
    if (existing && existing.via === 'embed') existing.via = via;
    else if (!existing) cand.links.push({ to: target, via, line: lineOf(d.open + /** @type {number} */ (m.index)) });
  }
}

/**
 * Extent of a call that starts at `i` (pointing at `(` or `{`, whitespace allowed),
 * including trailing closures: `(args) { … } label: { … }`.
 * @param {string} masked
 * @param {number} i
 * @returns {{end: number, parts: {kind: 'args'|'closure', label: string | null, start: number, end: number}[]} | null}
 */
export function callExtent(masked, i) {
  /** @type {{kind: 'args'|'closure', label: string | null, start: number, end: number}[]} */
  const parts = [];
  i = skipWs(masked, i);
  if (masked[i] === '(') {
    const e = matchClose(masked, i);
    if (e === -1) return null;
    parts.push({ kind: 'args', label: null, start: i + 1, end: e });
    i = e + 1;
  }
  const j = skipWs(masked, i);
  if (masked[j] === '{') {
    const e = matchClose(masked, j);
    if (e === -1) return parts.length ? { end: i, parts } : null;
    parts.push({ kind: 'closure', label: null, start: j + 1, end: e });
    i = e + 1;
    for (;;) {
      const m = /^\s*([A-Za-z_]\w*)\s*:\s*\{/.exec(masked.slice(i, i + 120));
      if (!m) break;
      const open = i + m[0].length - 1;
      const e2 = matchClose(masked, open);
      if (e2 === -1) break;
      parts.push({ kind: 'closure', label: m[1], start: open + 1, end: e2 });
      i = e2 + 1;
    }
  }
  return parts.length ? { end: i, parts } : null;
}

/** Blank `#Preview { … }` blocks and `PreviewProvider` types so previews don't count as usage. */
function blankPreviews(/** @type {string} */ masked) {
  let out = masked;
  const patterns = [/#Preview\b[^{\n]*\{/g, /\bstruct\s+\w+\s*:\s*[^{]*\bPreviewProvider\b[^{]*\{/g];
  for (const re of patterns) {
    for (const m of [...out.matchAll(re)]) {
      const open = /** @type {number} */ (m.index) + m[0].length - 1;
      const close = matchClose(out, open);
      if (close === -1) continue;
      out = out.slice(0, m.index) + out.slice(m.index, close + 1).replace(/[^\n]/g, ' ') + out.slice(close + 1);
    }
  }
  return out;
}

/**
 * Storyboard scenes and segues.
 * @param {ScanContext} ctx
 * @param {Map<string, Candidate>} byName
 */
function detectStoryboards(ctx, byName) {
  let count = 0;
  /** @type {string | null} */
  let initial = null;
  for (const f of ctx.files.filter((x) => x.ext === '.storyboard')) {
    const xml = ctx.read(f);
    if (!xml) continue;
    // the launch screen is a static splash, not a screen of the app
    if (/<document\b[^>]*\blaunchScreen="YES"/.test(xml) || /^launch ?screen\.storyboard$/i.test(f.name)) continue;
    /** @type {Map<string, string>} */
    const idToKey = new Map();
    /** @type {{key: string, body: string, title: string | null}[]} */
    const scenes = [];
    const sceneRe = /<(viewController|tableViewController|collectionViewController|navigationController|tabBarController|pageViewController|splitViewController|hostingController)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/g;
    for (const m of xml.matchAll(sceneRe)) {
      const attrs = m[2];
      m[3] ??= ''; // self-closing scene: no navigation item, no segues
      const id = attr(attrs, 'id');
      if (!id) continue;
      const custom = attr(attrs, 'customClass');
      const sbId = attr(attrs, 'storyboardIdentifier');
      const isContainer = /navigationController|tabBarController|splitViewController/.test(m[1]);
      const key = custom ?? sbId ?? `${f.name.replace(/\.storyboard$/, '')}:${id}`;
      idToKey.set(id, key);
      const title = attr(attrs, 'title') ?? (/<navigationItem\b[^>]*\btitle="([^"]*)"/.exec(m[3])?.[1] ?? null);
      scenes.push({ key, body: m[3], title });
      count++;
      if (!byName.has(key)) {
        byName.set(key, {
          key,
          stack: 'uikit',
          file: f.rel,
          line: xml.slice(0, m.index).split('\n').length,
          role: isContainer ? 'container' : 'screen',
          likelihood: isContainer ? 'low' : 'high',
          signals: ['storyboard'],
          texts: [],
          links: [],
          reasons: ['storyboard scene'],
          ...(title ? { title } : {}),
        });
      } else {
        const existing = /** @type {Candidate} */ (byName.get(key));
        pushUnique(existing.signals, 'storyboard');
        if (title && !existing.title) existing.title = title;
      }
    }
    for (const s of scenes) {
      const cand = byName.get(s.key);
      if (!cand) continue;
      for (const sg of s.body.matchAll(/<segue\b([^>]*)\/?>/g)) {
        const dest = idToKey.get(attr(sg[1], 'destination') ?? '');
        if (!dest || dest === s.key) continue;
        const kind = attr(sg[1], 'kind') ?? 'show';
        /** @type {Link['via']} */
        const via = kind === 'presentation' || kind === 'modal' ? 'sheet' : kind === 'relationship' ? (/viewControllers/.test(sg[1]) ? 'tab' : 'embed') : kind === 'popoverPresentation' ? 'popover' : 'push';
        if (!cand.links.some((l) => l.to === dest && l.via === via)) cand.links.push({ to: dest, via, line: cand.line });
      }
    }
    // entry: the initial view controller, looking through a navigation controller to its root
    const first = idToKey.get(/<document\b[^>]*\binitialViewController="([^"]+)"/.exec(xml)?.[1] ?? '');
    if (first && !initial) {
      const scene = scenes.find((x) => x.key === first);
      const rootId = scene ? /<segue\b[^>]*\brelationship="rootViewController"[^>]*>/.exec(scene.body)?.[0] : null;
      const root = rootId ? idToKey.get(attr(rootId, 'destination') ?? '') : null;
      initial = root ?? first;
    }
  }
  return { count, initial };
}

function attr(/** @type {string} */ attrs, /** @type {string} */ name) {
  const m = new RegExp(`\\b${name}="([^"]*)"`).exec(attrs);
  return m ? m[1] : null;
}

function escapeRe(/** @type {string} */ s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
