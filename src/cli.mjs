// @ts-check
import path from 'node:path';
import { parseArgs, pkg, c, TOOL, DIR_NAME, isDir, adoptLegacyDir } from './util.mjs';
import * as cmd from './commands.mjs';

const HELP = `${c.bold(TOOL)} — feature-first app redesign for coding agents

Usage: ${TOOL} <command> [options]        (run inside your app's repository)

Workflow
  status                 Where the project stands and what to do next
  scan                   List screen candidates and navigation hints from the code
  guide [topic]          Instructions for the agent (${Object.keys(cmd.GUIDE_TOPICS).join(' | ')})
  kit                    Mockup kit reference: classes and icon names
  scaffold [id]          Start a proposal by copying an existing design (--from current|<id>)
  check [inventory|<id>] Validate the inventory and proposals; exits 1 on errors
  open                   Start the localhost viewer in the background and print its URL
  feedback               Comments left in the viewer (feedback done <id…|all> --note "…")
  handoff [id]           Implementation brief for a proposal (--out FILE)
  translate [lang]       Other languages for the viewer: hands you the strings to translate, saves
                         what you filled in (--status, --batch N, --prune, --remove)

Taste
  taste                  Your taste dictionary as agents read it: looks to avoid, looks you like
  taste init             Start one with a blacklist of common signs of generated design (--empty)
  taste open             Manage the dictionary in the browser: add, edit, delete, drop screenshots
                         (the Chrome extension in extension/ saves pages into it)
  taste add --avoid|--like "Title" --note "…" [--image FILE] [--platform ios] [--weight 1-5]
  taste edit <id> [--title … --note … --weight N --avoid|--like --image FILE]
  taste list | show <id> | remove <id> | path | stop
  taste review <id>      Judge a proposal against the blacklist
  shot <design>          Write a PNG of every screen for review by eye (--screen ID, --scale 2,
                         --lang CODE; needs Chrome, Edge, Brave or Chromium)

Setup
  install <claude|codex> Install the agent skill (--project for this repository only)
  uninstall <claude|codex>
  mcp                    Run as an MCP server over stdio
  demo                   Open the viewer on the bundled example

Viewer
  serve                  Run the viewer in the foreground (--port N)
  stop                   Stop the background viewer

Options
  --root DIR             Project directory (default: current directory)
  --json                 Machine-readable output (scan, status, check, feedback, taste, translate)
  --project              install, taste: this repository instead of your home directory
  --port N               Viewer port (default 4747, next free port if taken)
  --no-browser           Do not open a browser window
  -h, --help · -v, --version

Files are written to ${DIR_NAME}/ in your project. Docs: ${pkg().homepage ?? ''}`;

/**
 * @param {string[]} argv
 * @returns {Promise<number | void>}
 */
export async function main(argv) {
  const { flags, positionals, lists } = parseArgs(argv, {
    booleans: ['json', 'help', 'version', 'quiet', 'force', 'project', 'personal', 'no-browser', 'no-write', 'all', 'daemon', 'studio', 'avoid', 'like', 'blacklist', 'whitelist', 'empty', 'status', 'remove', 'prune'],
    aliases: { h: 'help', v: 'version', q: 'quiet', f: 'force' },
    multi: ['image', 'tag', 'platform', 'screen', 'remove-image'],
  });
  const text = (/** @type {string} */ key) => (typeof flags[key] === 'string' ? /** @type {string} */ (flags[key]) : undefined);
  const [command, ...rest] = positionals;
  if (flags.version) return print({ text: pkg().version, code: 0 });
  if (!command || flags.help || command === 'help') return print({ text: HELP, code: 0 });

  const root = path.resolve(typeof flags.root === 'string' ? flags.root : process.cwd());
  const moved = adoptLegacyDir(root);
  if (moved) process.stderr.write(`${moved}\n`);
  const json = flags.json === true;
  const port = flags.port != null ? Number(flags.port) : undefined;
  if (port !== undefined && !(Number.isInteger(port) && port >= 0 && port < 65536)) return print({ text: `${TOOL}: --port must be a number between 0 and 65535`, code: 1 });

  switch (command) {
    case 'scan':
      return print(cmd.cmdScan(root, { json, write: flags['no-write'] !== true, ignore: typeof flags.ignore === 'string' ? flags.ignore.split(',').map((s) => s.trim()).filter(Boolean) : undefined }));
    case 'status':
      return print(cmd.cmdStatus(root, { json }));
    case 'check':
    case 'validate':
      return print(cmd.cmdCheck(root, { only: rest[0] ?? null, json, quiet: flags.quiet === true }));
    case 'guide':
      return print(cmd.cmdGuide(root, rest[0]));
    case 'kit':
      return print(cmd.cmdKit());
    case 'scaffold':
      return print(cmd.cmdScaffold(root, rest[0], { from: typeof flags.from === 'string' ? flags.from : undefined, force: flags.force === true }));
    case 'open':
      return print(await cmd.cmdOpen(root, { port, browser: flags['no-browser'] !== true }));
    case 'stop':
      return print(await cmd.cmdStop(root));
    case 'feedback':
      if (rest[0] === 'done') return print(cmd.cmdFeedback(root, { action: 'done', ids: rest.slice(1), note: typeof flags.note === 'string' ? flags.note : undefined }));
      return print(cmd.cmdFeedback(root, { action: 'list', all: flags.all === true, json }));
    case 'handoff':
      return print(cmd.cmdHandoff(root, rest[0], { out: typeof flags.out === 'string' ? flags.out : undefined }));
    case 'translate':
      return print(cmd.cmdTranslate(root, rest[0], { status: flags.status === true, remove: flags.remove === true, prune: flags.prune === true, batch: flags.batch != null ? Number(flags.batch) : undefined, json }));
    case 'taste': {
      const avoid = flags.avoid === true || flags.blacklist === true;
      const like = flags.like === true || flags.whitelist === true;
      if (avoid && like) return print({ text: `${TOOL} taste: --avoid and --like are two different lists; pick one`, code: 1 });
      if (flags.project === true && flags.personal === true) return print({ text: `${TOOL} taste: --project and --personal are two different dictionaries; pick one`, code: 1 });
      if (rest[0] === 'open') return print(await cmd.cmdTasteOpen({ port, browser: flags['no-browser'] !== true }));
      if (rest[0] === 'stop') return print(await cmd.cmdTasteStop());
      return print(
        cmd.cmdTaste(root, rest[0], {
          args: rest.slice(1),
          list: avoid ? 'avoid' : like ? 'like' : undefined,
          title: text('title'),
          note: text('note'),
          platforms: lists.platform,
          tags: lists.tag,
          weight: flags.weight != null ? Number(flags.weight) : undefined,
          images: lists.image,
          removeImages: lists['remove-image'],
          source: text('source'),
          id: text('id'),
          detect: text('detect'),
          scope: flags.project === true ? 'project' : flags.personal === true ? 'personal' : undefined,
          force: flags.force === true,
          empty: flags.empty === true,
          lang: text('lang'),
          all: flags.all === true,
          json,
        }),
      );
    }
    case 'shot':
      return print(await cmd.cmdShot(root, rest[0], { screens: lists.screen, scale: flags.scale != null ? Number(flags.scale) : undefined, lang: text('lang') }));
    case 'install':
      return print(cmd.cmdInstall(root, rest[0], { project: flags.project === true, force: flags.force === true }));
    case 'uninstall':
      return print(cmd.cmdInstall(root, rest[0], { project: flags.project === true, uninstall: true }));
    case 'serve':
      return serve(root, { port, daemon: flags.daemon === true, browser: false, studio: flags.studio === true });
    case 'demo':
      return serve(cmd.prepareDemo(), { port, daemon: false, browser: flags['no-browser'] !== true, studio: false });
    case 'mcp': {
      const { runMcpServer } = await import('./mcp/server.mjs');
      return runMcpServer({ root });
    }
    default:
      return print({ text: `${TOOL}: unknown command "${command}". Run \`${TOOL} --help\`.`, code: 1 });
  }
}

/** @param {{text: string, code: number}} result */
function print(result) {
  const stream = result.code === 0 ? process.stdout : process.stderr;
  // check/status failures still belong on stdout so agents capture them with the rest of the output
  (result.code !== 0 && result.text.includes('\n') ? process.stdout : stream).write(result.text + '\n');
  return result.code;
}

/**
 * Foreground viewer. With --daemon it records itself for `open`/`stop` and
 * exits after eight idle hours.
 * @param {string} root
 * @param {{port?: number, daemon: boolean, browser: boolean, studio: boolean}} opts
 * @returns {Promise<void>}
 */
async function serve(root, opts) {
  if (!isDir(root)) {
    process.stderr.write(`${TOOL} serve: ${root} is not a directory\n`);
    process.exitCode = 1;
    return;
  }
  const { startServer } = await import('./server/server.mjs');
  const daemon = await import('./server/daemon.mjs');
  const shutdown = async () => {
    daemon.forgetServer(root);
    await handle.close();
    process.exit(0);
  };
  const handle = await startServer({ root, port: opts.port, studio: opts.studio, idleMs: opts.daemon ? 8 * 60 * 60 * 1000 : undefined, onIdle: () => void shutdown() });
  if (opts.daemon) daemon.recordServer(root, handle.port);
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
  process.stdout.write(`${TOOL} viewer: ${handle.url}\n`);
  if (!opts.daemon) process.stdout.write('Press Ctrl+C to stop.\n');
  if (opts.browser) daemon.openBrowser(handle.url);
  await new Promise(() => {}); // keep running until a signal arrives
}
