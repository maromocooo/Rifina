// @ts-check
import fs from 'node:fs';
import path from 'node:path';
import { walk } from './walk.mjs';
import { detectSwift } from './swift.mjs';
import { appleProjectInfo } from './apple.mjs';
import { detectAndroid } from './android.mjs';
import { detectFlutter } from './flutter.mjs';
import { detectWeb } from './web.mjs';
import { pkg, truncate } from '../util.mjs';

/** @typedef {import('./walk.mjs').FileEntry} FileEntry */

/**
 * @typedef {object} ScanContext
 * @property {string} root
 * @property {FileEntry[]} files
 * @property {(f: FileEntry) => string | null} read  cached; null when unreadable or too large
 */

/**
 * @typedef {object} Link
 * @property {string} to    key of the target candidate
 * @property {'push'|'sheet'|'cover'|'popover'|'dialog'|'tab'|'replace'|'link'|'embed'} via
 * @property {number} line
 * @property {string} [label]
 * @property {string} [declaredIn]  symbol that declares the link when it is not the source itself
 * @property {string} [through]     shared component file that contributed the link
 */

/**
 * @typedef {object} Candidate
 * @property {string} key     symbol name or route path
 * @property {string} stack
 * @property {string} file
 * @property {number} line
 * @property {'screen'|'component'|'container'|'entry'} role
 * @property {'high'|'medium'|'low'} likelihood
 * @property {string} [title]
 * @property {string} [route]
 * @property {string[]} signals  UI/API usage worth knowing about
 * @property {string[]} texts    literal labels found in the source
 * @property {Link[]} links
 * @property {string[]} reasons  why it was classified this way
 */

/** @typedef {{id: string, platform: string, evidence: string[]}} StackInfo */
/** @typedef {{kind: 'system'|'navigation'|'entry'|'note', label: string, file?: string, line?: number}} Hint */
/** @typedef {{name?: string, bundleId?: string, devices?: string[], device?: string, accent?: string, colors?: Record<string, string>, locale?: string, locales?: string[]}} AppInfo */

/**
 * @typedef {object} DetectorResult
 * @property {StackInfo[]} stacks
 * @property {Candidate[]} candidates
 * @property {Hint[]} hints
 * @property {string | null} entry
 * @property {AppInfo} [app]
 * @property {Record<string, number>} [imports]
 * @property {string | null} [nameHint]  app name to fall back on when no manifest names the app
 */

/**
 * @typedef {object} ScanResult
 * @property {string} schema
 * @property {{name: string, version: string}} tool
 * @property {string} generatedAt
 * @property {StackInfo[]} stacks
 * @property {AppInfo} app
 * @property {string | null} entry
 * @property {Candidate[]} candidates
 * @property {Hint[]} hints
 * @property {{files: number, truncated: boolean, skippedDirs: string[]}} stats
 */

const RANK = { high: 0, medium: 1, low: 2 };

/**
 * Deterministic pre-scan of a codebase.
 * @param {string} root
 * @param {{ignore?: string[]}} [opts]
 * @returns {ScanResult}
 */
export function scan(root, opts = {}) {
  const { files, truncated, skippedDirs } = walk(root, { extraIgnore: opts.ignore });
  /** @type {Map<string, string | null>} */
  const cache = new Map();
  /** @type {ScanContext} */
  const ctx = {
    root,
    files,
    read(f) {
      if (cache.has(f.rel)) return /** @type {string | null} */ (cache.get(f.rel));
      /** @type {string | null} */
      let text = null;
      if (f.size <= 768 * 1024) {
        try {
          text = fs.readFileSync(f.abs, 'utf8');
          if (text.includes('\u0000')) text = null; // binary
        } catch {
          text = null;
        }
      }
      cache.set(f.rel, text);
      return text;
    },
  };

  /** @type {StackInfo[]} */
  const stacks = [];
  /** @type {Candidate[]} */
  const candidates = [];
  /** @type {Hint[]} */
  const hints = [];
  /** @type {AppInfo} */
  const app = {};
  /** @type {string | null} */
  let entry = null;

  const merge = (/** @type {DetectorResult | null} */ r) => {
    if (!r) return;
    stacks.push(...r.stacks);
    candidates.push(...r.candidates);
    hints.push(...r.hints);
    entry ??= r.entry;
    for (const [k, v] of Object.entries(r.app ?? {})) {
      if (v != null && /** @type {any} */ (app)[k] == null) /** @type {any} */ (app)[k] = v;
    }
  };

  const swift = detectSwift(ctx);
  merge(swift);
  if (swift) {
    const apple = appleProjectInfo(ctx, swift.imports ?? {});
    merge({ stacks: [], candidates: [], hints: apple.hints, entry: null, app: apple.app });
  }
  merge(detectAndroid(ctx));
  merge(detectFlutter(ctx));
  merge(detectWeb(ctx));

  if (!app.name && swift) {
    // modern Xcode projects have no Info.plist: fall back to the project or the App type's name
    const proj = files.map((f) => /(?:^|\/)([^/]+)\.xcodeproj\//.exec(f.rel)?.[1]).find(Boolean);
    app.name = proj ?? swift.nameHint ?? undefined;
  }
  app.device ??= suggestDevice(stacks, app);

  candidates.sort((a, b) => RANK[a.likelihood] - RANK[b.likelihood] || (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line));

  return {
    schema: 'redesign/scan@1',
    tool: { name: pkg().name, version: pkg().version },
    generatedAt: new Date().toISOString(),
    stacks,
    app,
    entry,
    candidates,
    hints,
    stats: { files: files.length, truncated, skippedDirs: skippedDirs.slice(0, 20) },
  };
}

/** Device preset the mockups should target by default. */
function suggestDevice(/** @type {StackInfo[]} */ stacks, /** @type {AppInfo} */ app) {
  const ids = new Set(stacks.map((s) => s.id));
  const platforms = new Set(stacks.map((s) => s.platform));
  if (platforms.has('apple')) {
    const d = app.devices ?? [];
    if (d.includes('iphone') || d.length === 0) return 'ios';
    if (d.includes('ipad')) return 'ipad';
    if (d.includes('mac')) return 'desktop';
    return 'ios';
  }
  if (platforms.has('android')) return 'android';
  if (platforms.has('cross-platform')) return ids.has('flutter') ? 'android' : 'ios';
  return 'web';
}

/**
 * Compact, token-frugal summary for the agent's terminal.
 * @param {ScanResult} result
 * @param {{outFile?: string}} [opts]
 */
export function formatScan(result, opts = {}) {
  /** @type {string[]} */
  const out = [];
  const { app } = result;
  out.push(`redesign scan — ${app.name ?? '(app name not found)'}${app.device ? ` [${app.device}]` : ''}`);
  if (result.stacks.length === 0) {
    out.push('', 'No supported UI stack was detected (SwiftUI, UIKit, Jetpack Compose, Android views, Flutter,');
    out.push('React Native, Next.js, React Router, Vue/Nuxt, SvelteKit, Astro, Remix, Angular, plain HTML).');
    out.push('You can still build the inventory by reading the code directly — the scan is only a checklist.');
  }
  for (const s of result.stacks) out.push(`Stack:  ${s.id} (${s.evidence.join(', ')})`);
  if (result.entry) out.push(`Entry:  ${result.entry}`);
  const facts = [
    app.bundleId ? `id ${app.bundleId}` : null,
    app.accent ? `accent ${app.accent}` : null,
    app.locale ? `locale ${app.locale}` : null,
    app.locales?.length ? `localizations ${app.locales.join('/')}` : null,
    app.devices?.length ? `devices ${app.devices.join('/')}` : null,
  ].filter(Boolean);
  if (facts.length) out.push(`App:    ${facts.join(' · ')}`);
  if (app.colors && Object.keys(app.colors).length) {
    out.push(`Colors: ${Object.entries(app.colors).slice(0, 10).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  }

  const high = result.candidates.filter((c) => c.likelihood === 'high');
  const medium = result.candidates.filter((c) => c.likelihood === 'medium');
  const low = result.candidates.filter((c) => c.likelihood === 'low');

  if (high.length + medium.length) {
    out.push('', `SCREEN CANDIDATES (${high.length} high, ${medium.length} medium)`);
    out.push('Each [high] entry must be accounted for in inventory.json: as a screen (source.symbol / source.route),');
    out.push('in "components", or in "ignored" with a reason. [medium] entries are worth a look.');
    for (const c of [...high, ...medium]) {
      const tag = c.likelihood === 'high' ? '[high]  ' : '[medium]';
      const role = c.role === 'screen' ? '' : ` (${c.role})`;
      out.push(`${tag} ${c.key}${role}  ${c.file}:${c.line}${c.title ? `  "${c.title}"` : ''}`);
      const trans = c.links.filter((l) => l.via !== 'embed');
      if (trans.length) {
        out.push(`           → ${trans.map((l) => `${l.via} ${l.to}${l.label ? ` "${l.label}"` : ''}`).join(' · ')}`);
      }
      const notes = [c.signals.length ? `uses ${c.signals.join(', ')}` : null, c.reasons.length ? c.reasons.join('; ') : null].filter(Boolean);
      if (notes.length) out.push(`           ${truncate(notes.join(' — '), 200)}`);
    }
  }
  if (low.length) {
    out.push('', `LIKELY COMPONENTS (${low.length}): ${truncate(low.map((c) => c.key).join(', '), 600)}`);
  }
  if (result.hints.length) {
    out.push('', 'HINTS (often features with little or no UI — do not lose them)');
    for (const h of result.hints) out.push(`- ${h.label}${h.file ? `  (${h.file}${h.line ? `:${h.line}` : ''})` : ''}`);
  }
  if (result.stats.truncated) out.push('', `Note: the scan stopped at ${result.stats.files} files; narrow it with --root or --ignore.`);
  if (opts.outFile) out.push('', `Full details (labels found in code, component links): ${opts.outFile}`);
  return out.join('\n');
}

/** @param {string} root */
export function projectDir(root) {
  return path.join(root, '.redesign');
}
