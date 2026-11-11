// @ts-check
import fs from 'node:fs';
import path from 'node:path';

/** Directories that never contain first-party UI source. */
export const IGNORED_DIRS = new Set([
  'node_modules',
  'bower_components',
  'vendor',
  'Pods',
  'Carthage',
  'DerivedData',
  'venv',
  '__pycache__',
  'fastlane',
  'xcuserdata',
  'SourcePackages',
  'checkouts',
]);

/**
 * Build-output names that are *usually* noise but are also plausible route
 * names in a web app (`app/build/page.tsx`). These are skipped unless the
 * directory directly contains a route/page file.
 */
const BUILD_DIRS = new Set(['build', 'Build', 'dist', 'out', 'output', 'target', 'coverage', 'generated', 'Generated']);
const ROUTE_FILE = /^(\+?(page|layout|route)|index)\.(tsx?|jsx?|mdx?|vue|svelte|astro)$/;

/** A path segment that marks test-only code. */
const TEST_SEGMENT_CI = /(^|\/)(tests?|__tests__|__mocks__|e2e|androidTest|test_driver|integration_test)(\/|$)/i;
const TEST_SEGMENT = /(^|\/)[^/]*(Tests|UITests|Specs)(\/|$)/;
const TEST_FILE = /\.(test|spec|stories)\.[a-z]+$|_test\.(dart|go)$|Tests?\.(swift|kt|java)$/;

/**
 * @typedef {object} FileEntry
 * @property {string} abs
 * @property {string} rel   POSIX-style path relative to the scan root
 * @property {string} ext   lower-case extension including the dot ('' when none)
 * @property {string} name  base name
 * @property {number} size
 * @property {boolean} test true for test / story files
 */

/**
 * Walk a source tree, skipping dependency, build and hidden directories.
 * Symlinks are not followed.
 * @param {string} root
 * @param {{maxFiles?: number, extraIgnore?: string[]}} [opts]
 * @returns {{files: FileEntry[], truncated: boolean, skippedDirs: string[]}}
 */
export function walk(root, opts = {}) {
  const maxFiles = opts.maxFiles ?? 30000;
  const extra = new Set(opts.extraIgnore ?? []);
  /** @type {FileEntry[]} */
  const files = [];
  /** @type {string[]} */
  const skippedDirs = [];
  let truncated = false;

  /** @param {string} dir @param {string} relDir */
  const visit = (dir, relDir) => {
    if (truncated) return;
    /** @type {fs.Dirent[]} */
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of entries) {
      const relPath = relDir ? `${relDir}/${e.name}` : e.name;
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) {
        const sub = path.join(dir, e.name);
        if (
          e.name.startsWith('.') ||
          IGNORED_DIRS.has(e.name) ||
          extra.has(e.name) ||
          extra.has(relPath) ||
          (BUILD_DIRS.has(e.name) && !hasRouteFile(sub))
        ) {
          if (!e.name.startsWith('.')) skippedDirs.push(relPath);
          continue;
        }
        visit(sub, relPath);
      } else if (e.isFile()) {
        if (files.length >= maxFiles) {
          truncated = true;
          return;
        }
        let size = 0;
        try {
          size = fs.statSync(path.join(dir, e.name)).size;
        } catch {
          continue;
        }
        files.push({
          abs: path.join(dir, e.name),
          rel: relPath,
          ext: path.extname(e.name).toLowerCase(),
          name: e.name,
          size,
          test: TEST_SEGMENT_CI.test(relPath) || TEST_SEGMENT.test(relPath) || TEST_FILE.test(e.name),
        });
      }
    }
  };
  visit(root, '');
  return { files, truncated, skippedDirs };
}

function hasRouteFile(/** @type {string} */ dir) {
  try {
    return fs.readdirSync(dir).some((name) => ROUTE_FILE.test(name));
  } catch {
    return false;
  }
}
