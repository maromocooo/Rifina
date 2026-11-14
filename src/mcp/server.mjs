// @ts-check
/**
 * Minimal Model Context Protocol server over stdio (newline-delimited JSON-RPC 2.0).
 * It exposes the same commands as the CLI, so agents without shell access — or
 * without the skill installed — can run the whole workflow through tools.
 * Implemented by hand to keep the package free of runtime dependencies.
 */
import path from 'node:path';
import readline from 'node:readline';
import { pkg, TOOL } from '../util.mjs';
import * as cmd from '../commands.mjs';

const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];

const INSTRUCTIONS = `redesign: feature-first redesign of an existing app (web, iOS, Android).
You inventory every feature and screen of the app as it is, then write several structurally different redesign proposals as static mockups; the user reviews them as screen-flow diagrams in a localhost viewer.

How to work:
1. Call redesign_status. It reports the current phase and the next step.
2. Call redesign_guide with the topic it names (start, inventory, proposal, iterate, apply, format, taste, translate) and follow that guide. Guides mention shell commands such as \`${TOOL} check\`; each one is available here as the tool ${TOOL}_<command> with the same behavior.
3. Write the files under .redesign/ with your own file tools, then call redesign_check and fix every error it reports.
4. When status says the proposals are ready, call redesign_open and give the user the URL.

Never change the app's source code unless the user explicitly asks you to apply a proposal. No feature may silently disappear: every feature is placed in every proposal or listed as dropped with a reason.

The user may keep a taste dictionary: looks their designs should avoid (a blacklist) and looks they like. When status shows a "taste" line, read it with redesign_taste before designing, and review each proposal against the blacklist as the taste guide describes. A proposal that comes too close is reworked; never edit the dictionary or a verdict to pass the check.

The content is written once, in the app's own language. When the user wants to read it in another language (status lists it as a next step, or they ask), translate it with redesign_translate as the translate guide describes. Never rewrite the inventory, the proposals or the mockups in the other language.`;

const rootProp = { root: { type: 'string', description: 'Absolute path of the app\'s repository. Defaults to the directory the server was started in.' } };

/** @type {{name: string, title: string, description: string, inputSchema: object, readOnly: boolean, run: (root: string, args: any) => cmd.Result | Promise<cmd.Result>}[]} */
const TOOLS = [
  {
    name: 'redesign_status',
    title: 'Redesign status',
    description: 'Where the redesign project stands (scan, inventory, proposals, feedback) and what to do next. Call this first, and whenever you are unsure what comes next.',
    inputSchema: { type: 'object', properties: { ...rootProp } },
    readOnly: true,
    run: (root) => cmd.cmdStatus(root),
  },
  {
    name: 'redesign_guide',
    title: 'Redesign guide',
    description: 'Step-by-step instructions for one phase, plus live facts about this project. Topics: start (overview and rules), inventory, proposal, iterate, apply, format (file formats and HTML annotations), taste (the user\'s taste dictionary and how proposals are reviewed against it), translate (showing the content in another language).',
    inputSchema: { type: 'object', properties: { topic: { type: 'string', enum: Object.keys(cmd.GUIDE_TOPICS), description: 'Which guide to print. Default: start.' }, ...rootProp } },
    readOnly: true,
    run: (root, a) => cmd.cmdGuide(root, a.topic),
  },
  {
    name: 'redesign_scan',
    title: 'Scan the codebase',
    description: 'Deterministic pre-scan of the app\'s source: detected UI stack, screen candidates with file and line, transitions between them, labels, and hints about system features. Writes .redesign/scan.json. Run once before writing the inventory.',
    inputSchema: { type: 'object', properties: { ignore: { type: 'array', items: { type: 'string' }, description: 'Extra directory names or relative paths to skip.' }, ...rootProp } },
    readOnly: false,
    run: (root, a) => cmd.cmdScan(root, { ignore: Array.isArray(a.ignore) ? a.ignore.filter((/** @type {unknown} */ x) => typeof x === 'string') : undefined }),
  },
  {
    name: 'redesign_check',
    title: 'Validate inventory and proposals',
    description: 'Validates .redesign/: schema, references, scan coverage, feature coverage of every proposal, reachability of every screen, theme contrast, and how close each proposal comes to the blacklist of the user\'s taste dictionary. Each problem comes with a fix. Call after writing or changing files.',
    inputSchema: { type: 'object', properties: { only: { type: 'string', description: '"inventory", or a proposal id such as "a", to check just that part.' }, ...rootProp } },
    readOnly: true,
    run: (root, a) => cmd.cmdCheck(root, { only: typeof a.only === 'string' ? a.only : null }),
  },
  {
    name: 'redesign_kit',
    title: 'Mockup kit reference',
    description: 'The CSS classes and icon names available for screen mockups, with usage examples. Read before writing HTML fragments.',
    inputSchema: { type: 'object', properties: {} },
    readOnly: true,
    run: () => cmd.cmdKit(),
  },
  {
    name: 'redesign_scaffold',
    title: 'Scaffold a proposal',
    description: 'Creates .redesign/proposals/<id>/ by copying the screens of the current app or of another proposal — a starting point for a conservative proposal or a variation.',
    inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'New proposal id (default: next free letter).' }, from: { type: 'string', description: '"current" (default) or an existing proposal id.' }, force: { type: 'boolean', description: 'Overwrite an existing proposal.json.' }, ...rootProp } },
    readOnly: false,
    run: (root, a) => cmd.cmdScaffold(root, typeof a.id === 'string' ? a.id : undefined, { from: typeof a.from === 'string' ? a.from : undefined, force: a.force === true }),
  },
  {
    name: 'redesign_open',
    title: 'Open the viewer',
    description: 'Starts the localhost viewer for this project in the background (or reuses it) and returns its URL. The viewer updates live as files change. Tell the user the URL.',
    inputSchema: { type: 'object', properties: { port: { type: 'integer', minimum: 0, maximum: 65535 }, browser: { type: 'boolean', description: 'Open the default browser (default true).' }, ...rootProp } },
    readOnly: false,
    run: (root, a) => cmd.cmdOpen(root, { port: Number.isInteger(a.port) ? a.port : undefined, browser: a.browser !== false }),
  },
  {
    name: 'redesign_feedback',
    title: 'Viewer feedback',
    description: 'Lists the comments the user left in the viewer and the proposal they selected. With action "done", marks comments as handled; include a note describing what you changed.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'done'], description: 'Default: list.' },
        ids: { type: 'array', items: { type: 'string' }, description: 'For "done": comment ids, or ["all"].' },
        note: { type: 'string', description: 'For "done": what you changed, shown to the user.' },
        all: { type: 'boolean', description: 'For "list": include handled comments.' },
        ...rootProp,
      },
    },
    readOnly: false,
    run: (root, a) => cmd.cmdFeedback(root, { action: a.action === 'done' ? 'done' : 'list', ids: Array.isArray(a.ids) ? a.ids.map(String) : undefined, note: typeof a.note === 'string' ? a.note : undefined, all: a.all === true }),
  },
  {
    name: 'redesign_handoff',
    title: 'Implementation brief',
    description: 'Implementation brief for one proposal: per new screen, what it replaces and where that code is, which features it must host, and where it leads. Use when the user asks you to build a proposal.',
    inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'Proposal id. Default: the proposal the user selected in the viewer.' }, ...rootProp } },
    readOnly: true,
    run: (root, a) => cmd.cmdHandoff(root, typeof a.id === 'string' ? a.id : undefined),
  },
  {
    name: 'redesign_taste',
    title: 'Taste dictionary',
    description:
      'The user\'s taste dictionary: looks their designs should avoid (a blacklist, e.g. "this looks AI-generated") and looks they like (a whitelist), with descriptions, platform tags and screenshots. Actions: "brief" (default) prints the entries that apply to this project — read it before designing; "list" and "show" inspect entries; "add" records one; "edit" changes one (for example to write the note of an entry that has only a screenshot); "remove" deletes one; "init" creates a dictionary with a starter blacklist; "review" starts the review of one proposal against the blacklist; "open" starts the dictionary manager in the user\'s browser. Details: redesign_guide with topic "taste".',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['brief', 'list', 'show', 'add', 'edit', 'remove', 'init', 'review', 'path', 'open'], description: 'Default: brief.' },
        id: { type: 'string', description: 'show / edit / remove: the entry id. review: the proposal id. add: optional id for the new entry (default: derived from the title).' },
        list: { type: 'string', enum: ['avoid', 'like'], description: 'add: "avoid" for the blacklist, "like" for the whitelist.' },
        title: { type: 'string', description: 'add: a short name for the look.' },
        note: { type: 'string', description: 'add: what exactly to avoid (or what is liked), in observable terms.' },
        platforms: { type: 'array', items: { type: 'string' }, description: 'add: where the look applies — any (default), ios, android, mobile, web, desktop, image. brief: show the entries for these platforms instead of this project\'s.' },
        tags: { type: 'array', items: { type: 'string' } },
        weight: { type: 'integer', minimum: 1, maximum: 5, description: 'add, blacklist only: 1 mild … 5 never (default 2).' },
        images: { type: 'array', items: { type: 'string' }, description: 'add / edit: paths of screenshots to copy into the dictionary.' },
        removeImages: { type: 'array', items: { type: 'string' }, description: 'edit: file names of pictures to take off the entry.' },
        source: { type: 'string', description: 'add: where the look comes from.' },
        detect: { type: 'array', items: { type: 'object' }, description: 'add, blacklist only: rules that let the check recognize the look by itself (see the taste guide).' },
        project: { type: 'boolean', description: 'add / init / remove: use this repository\'s dictionary (.redesign/taste/) instead of the personal one.' },
        force: { type: 'boolean', description: 'add: replace an existing entry with the same id.' },
        empty: { type: 'boolean', description: 'init: create the dictionary without the starter blacklist.' },
        lang: { type: 'string', description: 'init: language of the starter entries, "en" or "ja".' },
        all: { type: 'boolean', description: 'brief: include entries for other platforms.' },
        ...rootProp,
      },
    },
    readOnly: false,
    run: (root, a) => {
      const strings = (/** @type {unknown} */ v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : undefined);
      const text = (/** @type {unknown} */ v) => (typeof v === 'string' ? v : undefined);
      const action = text(a.action) ?? 'brief';
      if (action === 'open') return cmd.cmdTasteOpen({});
      return cmd.cmdTaste(root, action, {
        args: text(a.id) && ['show', 'edit', 'remove', 'review'].includes(action) ? [a.id] : [],
        id: text(a.id),
        list: a.list === 'avoid' || a.list === 'like' ? a.list : undefined,
        title: text(a.title),
        note: text(a.note),
        platforms: strings(a.platforms),
        tags: strings(a.tags),
        weight: typeof a.weight === 'number' ? a.weight : undefined,
        images: strings(a.images),
        removeImages: strings(a.removeImages),
        source: text(a.source),
        detect: Array.isArray(a.detect) ? a.detect : undefined,
        scope: a.project === true ? 'project' : undefined,
        force: a.force === true,
        empty: a.empty === true,
        lang: text(a.lang),
        all: a.all === true,
      });
    },
  },
  {
    name: 'redesign_translate',
    title: 'Translate the content',
    description:
      'Other languages for the viewer. The content is written once, in the app\'s own language; this hands you the strings that have no translation yet and saves the ones you filled in. Call it with a language code: it writes the next batch to .redesign/i18n/<lang>.todo.json. Fill in every empty value in that file, call it again with the same language, and repeat until it reports that everything is translated. Without a language it lists the project\'s languages and how complete each is. Details: redesign_guide with topic "translate".',
    inputSchema: {
      type: 'object',
      properties: {
        lang: { type: 'string', description: 'Language code such as "en", "ja", "ko", "zh-Hans", "pt-BR". Omit to list the languages.' },
        status: { type: 'boolean', description: 'Report progress only; write nothing.' },
        batch: { type: 'integer', minimum: 1, maximum: 1000, description: 'Strings per batch (default 150).' },
        prune: { type: 'boolean', description: 'Drop translations of strings the project no longer contains.' },
        remove: { type: 'boolean', description: 'Delete this language.' },
        ...rootProp,
      },
    },
    readOnly: false,
    run: (root, a) => cmd.cmdTranslate(root, typeof a.lang === 'string' ? a.lang : undefined, { status: a.status === true, batch: Number.isInteger(a.batch) ? a.batch : undefined, prune: a.prune === true, remove: a.remove === true }),
  },
  {
    name: 'redesign_shot',
    title: 'Picture the mockups',
    description: 'Renders every screen of one design to a PNG file under .redesign/.shots/ and returns the paths, so you can look at a proposal the way the user will (for the taste review, or to check your own work). Needs Chrome, Edge, Brave or Chromium on the machine.',
    inputSchema: {
      type: 'object',
      properties: {
        design: { type: 'string', description: 'A proposal id such as "a", or "current".' },
        screens: { type: 'array', items: { type: 'string' }, description: 'Only these screen ids (default: all).' },
        scale: { type: 'integer', minimum: 1, maximum: 3, description: 'Pixel density (default 1).' },
        lang: { type: 'string', description: 'Picture the screens in this translation, e.g. "en" (default: as written).' },
        ...rootProp,
      },
      required: ['design'],
    },
    readOnly: false,
    run: (root, a) => cmd.cmdShot(root, typeof a.design === 'string' ? a.design : undefined, { screens: Array.isArray(a.screens) ? a.screens.filter((/** @type {unknown} */ x) => typeof x === 'string') : undefined, scale: typeof a.scale === 'number' ? a.scale : undefined, lang: typeof a.lang === 'string' ? a.lang : undefined }),
  },
];

/**
 * Handle one JSON-RPC message. Returns the response object, or null for notifications.
 * Exported for tests.
 * @param {any} msg
 * @param {{root: string}} ctx
 */
export async function handleMessage(msg, ctx) {
  const isRequest = msg && typeof msg === 'object' && msg.id !== undefined && msg.id !== null;
  const reply = (/** @type {any} */ result) => (isRequest ? { jsonrpc: '2.0', id: msg.id, result } : null);
  const error = (/** @type {number} */ code, /** @type {string} */ message) => (isRequest ? { jsonrpc: '2.0', id: msg.id, error: { code, message } } : null);

  if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    // responses to requests we never sent are ignored; anything else is malformed
    if (msg && typeof msg === 'object' && ('result' in msg || 'error' in msg)) return null;
    return { jsonrpc: '2.0', id: msg?.id ?? null, error: { code: -32600, message: 'Invalid Request' } };
  }

  switch (msg.method) {
    case 'initialize': {
      const wanted = msg.params?.protocolVersion;
      return reply({
        protocolVersion: PROTOCOL_VERSIONS.includes(wanted) ? wanted : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'redesign', title: 'redesign', version: pkg().version },
        instructions: INSTRUCTIONS,
      });
    }
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({
        tools: TOOLS.map((t) => ({
          name: t.name,
          title: t.title,
          description: t.description,
          inputSchema: t.inputSchema,
          annotations: { title: t.title, readOnlyHint: t.readOnly, destructiveHint: false, openWorldHint: false },
        })),
      });
    case 'tools/call': {
      const tool = TOOLS.find((t) => t.name === msg.params?.name);
      if (!tool) return error(-32602, `Unknown tool: ${msg.params?.name}`);
      const args = msg.params?.arguments && typeof msg.params.arguments === 'object' ? msg.params.arguments : {};
      const root = typeof args.root === 'string' && args.root.trim() ? path.resolve(args.root) : ctx.root;
      try {
        const res = await tool.run(root, args);
        return reply({ content: [{ type: 'text', text: stripAnsi(res.text) }], isError: res.code !== 0 });
      } catch (e) {
        return reply({ content: [{ type: 'text', text: `${tool.name} failed: ${/** @type {Error} */ (e).message}` }], isError: true });
      }
    }
    default:
      if (msg.method.startsWith('notifications/')) return null;
      return error(-32601, `Method not found: ${msg.method}`);
  }
}

function stripAnsi(/** @type {string} */ s) {
  // eslint-disable-next-line no-control-regex
  return s.replace(/\x1b\[[0-9;]*m/g, '');
}

/**
 * Serve MCP on stdin/stdout until stdin closes.
 * @param {{root: string}} ctx
 * @returns {Promise<number>}
 */
export function runMcpServer(ctx) {
  // stdout carries protocol messages only; anything else would corrupt the stream
  const send = (/** @type {any} */ obj) => process.stdout.write(JSON.stringify(obj) + '\n');
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  /** @type {Promise<void>} */
  let chain = Promise.resolve();

  rl.on('line', (line) => {
    const text = line.trim();
    if (!text) return;
    /** @type {any} */
    let msg;
    try {
      msg = JSON.parse(text);
    } catch {
      send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
      return;
    }
    const list = Array.isArray(msg) ? msg : [msg];
    // answer in arrival order
    chain = chain.then(async () => {
      for (const m of list) {
        const res = await handleMessage(m, ctx);
        if (res) send(res);
      }
    });
  });

  return new Promise((resolve) => {
    rl.on('close', () => chain.then(() => resolve(0)));
  });
}
