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
2. Call redesign_guide with the topic it names (start, inventory, proposal, iterate, apply, format) and follow that guide. Guides mention shell commands such as \`${TOOL} check\`; each one is available here as the tool ${TOOL}_<command> with the same behavior.
3. Write the files under .redesign/ with your own file tools, then call redesign_check and fix every error it reports.
4. When status says the proposals are ready, call redesign_open and give the user the URL.

Never change the app's source code unless the user explicitly asks you to apply a proposal. No feature may silently disappear: every feature is placed in every proposal or listed as dropped with a reason.`;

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
    description: 'Step-by-step instructions for one phase, plus live facts about this project. Topics: start (overview and rules), inventory, proposal, iterate, apply, format (file formats and HTML annotations).',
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
    description: 'Validates .redesign/: schema, references, scan coverage, feature coverage of every proposal, reachability of every screen, theme contrast. Each problem comes with a fix. Call after writing or changing files.',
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
