import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { handleMessage } from '../src/mcp/server.mjs';
import { BIN, copyExample, tmp, write, minimalProject, readJsonFile, ROOT } from './helpers.mjs';

const pkg = readJsonFile(path.join(ROOT, 'package.json'));
const call = (root, name, args = {}, id = 1) => handleMessage({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } }, { root });
const text = (res) => res.result.content[0].text;

/** Talk to `rifina mcp` over stdio, one JSON-RPC message per line. */
function session(t, root) {
  const child = spawn(process.execPath, [BIN, 'mcp', '--root', root], { stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, RIFINA_NO_BROWSER: '1' } });
  t.after(() => child.kill());
  let buffer = '';
  const lines = [];
  const waiters = [];
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    let nl;
    while ((nl = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, nl);
      buffer = buffer.slice(nl + 1);
      const waiter = waiters.shift();
      if (waiter) waiter(line);
      else lines.push(line);
    }
  });
  const next = () => new Promise((resolve, reject) => {
    if (lines.length) return resolve(lines.shift());
    const timer = setTimeout(() => reject(new Error('no response from the MCP server')), 10000);
    waiters.push((line) => {
      clearTimeout(timer);
      resolve(line);
    });
  });
  return {
    child,
    send: (msg) => child.stdin.write((typeof msg === 'string' ? msg : JSON.stringify(msg)) + '\n'),
    read: async () => JSON.parse(await next()),
    close: () => new Promise((resolve) => {
      child.on('exit', (code) => resolve(code));
      child.stdin.end();
    }),
  };
}

test('initialize negotiates the protocol version and returns instructions', async () => {
  const init = (v) => handleMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: v, capabilities: {}, clientInfo: { name: 't', version: '0' } } }, { root: '/' });
  const res = await init('2025-03-26');
  assert.equal(res.result.protocolVersion, '2025-03-26', 'a supported version is echoed');
  assert.deepEqual(res.result.serverInfo, { name: 'rifina', title: 'rifina', version: pkg.version });
  assert.deepEqual(res.result.capabilities, { tools: { listChanged: false } });
  assert.match(res.result.instructions, /rifina_status/);
  assert.equal((await init('1999-01-01')).result.protocolVersion, '2025-06-18', 'an unknown version gets the newest one this server speaks');
});

test('tools/list describes every tool with a JSON schema', async () => {
  const res = await handleMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, { root: '/' });
  const names = res.result.tools.map((x) => x.name);
  assert.deepEqual(names, ['rifina_status', 'rifina_guide', 'rifina_scan', 'rifina_check', 'rifina_kit', 'rifina_scaffold', 'rifina_open', 'rifina_feedback', 'rifina_handoff', 'rifina_taste', 'rifina_translate', 'rifina_shot']);
  for (const tool of res.result.tools) {
    assert.equal(tool.inputSchema.type, 'object', tool.name);
    assert.ok(tool.description.length > 40, tool.name);
    assert.equal(typeof tool.annotations.readOnlyHint, 'boolean');
    assert.match(tool.name, /^[a-z_]{1,64}$/);
  }
  const readOnly = res.result.tools.filter((x) => x.annotations.readOnlyHint).map((x) => x.name);
  assert.deepEqual(readOnly, ['rifina_status', 'rifina_guide', 'rifina_check', 'rifina_kit', 'rifina_handoff']);
});

test('tools mirror the CLI commands', async (t) => {
  const root = copyExample(t);
  assert.match(text(await call(root, 'rifina_status')), /^rifina status — Tsundoku/);
  assert.ok(!text(await call(root, 'rifina_status')).includes('\x1b['), 'no terminal colors in tool output');

  const check = await call(root, 'rifina_check', { only: 'b' });
  assert.equal(check.result.isError, false);
  assert.match(text(check), /✔ proposal b/);

  assert.match(text(await call(root, 'rifina_guide', { topic: 'format' })), /## inventory\.json/);
  assert.match(text(await call(root, 'rifina_guide')), /^# rifina — workflow/);
  assert.match(text(await call(root, 'rifina_kit')), /## Icons/);
  assert.match(text(await call(root, 'rifina_handoff', { id: 'a' })), /^# Handoff — proposal A/);
  assert.match(text(await call(root, 'rifina_feedback')), /No open comments/);

  const scan = await call(root, 'rifina_scan', { ignore: ['TsundokuWidget'] });
  assert.match(text(scan), /^rifina scan — Tsundoku/);
  assert.ok(fs.existsSync(path.join(root, '.rifina/scan.json')));

  const scaffold = await call(root, 'rifina_scaffold', { id: 'd', from: 'b' });
  assert.match(text(scaffold), /Created \.rifina\/proposals\/d\//);
});

test('the taste dictionary through tools: read, add, review, remove', async (t) => {
  const root = copyExample(t);
  const brief = text(await call(root, 'rifina_taste'));
  assert.match(brief, /^# Taste dictionary — for Tsundoku \(ios \+ mobile\)/);
  assert.match(brief, /`home-stat-tiles` ホームに数字のタイルを並べる/);
  assert.match(text(await call(root, 'rifina_guide', { topic: 'taste' })), /^# rifina — the taste dictionary/);

  const added = await call(root, 'rifina_taste', { action: 'add', list: 'avoid', title: 'Glass cards', note: 'Blurred translucent panels.', platforms: ['ios'], weight: 5, project: true, detect: [{ type: 'css', pattern: 'backdrop-filter' }] });
  assert.equal(added.result.isError, false, text(added));
  assert.match(text(added), /Added to the blacklist \(avoid\): `glass-cards`/);
  assert.match(text(await call(root, 'rifina_taste', { action: 'show', id: 'glass-cards' })), /weight 5, project dictionary/);
  assert.match(text(await call(root, 'rifina_taste', { action: 'list' })), /\[5\] glass-cards/);

  // one screen now uses it: the proposal is over the limit, and the tool result is an error
  fs.appendFileSync(path.join(root, '.rifina/proposals/a/screens/library.html'), '<div style="backdrop-filter: blur(12px)">x</div>\n');
  const check = await call(root, 'rifina_check', { only: 'a' });
  assert.equal(check.result.isError, true);
  assert.match(text(check), /E_TASTE {2}too close to the user's blacklist — score 5, limit 5: "Glass cards" \[5\]/);
  assert.match(text(await call(root, 'rifina_taste', { action: 'review', id: 'a' })), /`glass-cards` Glass cards — MATCH: library:\d+ backdrop-filter/);

  const missing = await call(root, 'rifina_taste', { action: 'add', title: 'No list given' });
  assert.equal(missing.result.isError, true);
  assert.equal((await call(root, 'rifina_taste', { action: 'remove', id: 'glass-cards' })).result.isError, false);
  assert.equal((await call(root, 'rifina_check', { only: 'a' })).result.isError, false);

  const shot = await call(root, 'rifina_shot', { design: 'zz' });
  assert.equal(shot.result.isError, true);
  assert.match(text(shot), /no design "zz"/);
});

test('a failing command is a tool result with isError, not a protocol error', async (t) => {
  const root = write(tmp(t), minimalProject());
  fs.writeFileSync(path.join(root, '.rifina/proposals/a/screens/add.html'), '<main></main>');
  const check = await call(root, 'rifina_check');
  assert.equal(check.error, undefined);
  assert.equal(check.result.isError, true);
  assert.match(text(check), /E_COVERAGE/);

  const guide = await call(root, 'rifina_guide', { topic: 'nope' });
  assert.equal(guide.result.isError, true);
  const done = await call(root, 'rifina_feedback', { action: 'done' });
  assert.equal(done.result.isError, true);
});

test('the root argument overrides the server directory', async (t) => {
  const example = copyExample(t);
  const empty = tmp(t);
  assert.match(text(await call(empty, 'rifina_status')), /inventory {2}— not written/);
  assert.match(text(await call(empty, 'rifina_status', { root: example })), /Tsundoku/);
  assert.match(text(await call(example, 'rifina_status', { root: '   ' })), /Tsundoku/, 'a blank root is ignored');
});

test('protocol edge cases', async () => {
  const ctx = { root: '/' };
  assert.deepEqual(await handleMessage({ jsonrpc: '2.0', id: 7, method: 'ping' }, ctx), { jsonrpc: '2.0', id: 7, result: {} });
  assert.equal(await handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, ctx), null);
  assert.equal(await handleMessage({ jsonrpc: '2.0', method: 'notifications/cancelled', params: {} }, ctx), null);
  assert.equal(await handleMessage({ jsonrpc: '2.0', id: 3, result: {} }, ctx), null, 'responses to requests we never sent are ignored');
  assert.equal(await handleMessage({ jsonrpc: '2.0', method: 'tools/call', params: { name: 'rifina_kit' } }, ctx), null, 'a notification never gets a reply');

  assert.equal((await handleMessage({ jsonrpc: '2.0', id: 4, method: 'resources/list' }, ctx)).error.code, -32601);
  assert.equal((await handleMessage({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'rm_rf' } }, ctx)).error.code, -32602);
  assert.equal((await handleMessage({ jsonrpc: '1.0', id: 6, method: 'ping' }, ctx)).error.code, -32600);
  assert.equal((await handleMessage('nonsense', ctx)).error.code, -32600);
  assert.equal((await handleMessage({ jsonrpc: '2.0', id: 'str-id', method: 'ping' }, ctx)).id, 'str-id');
  // arguments of the wrong type must not crash a tool
  const odd = await handleMessage({ jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'rifina_guide', arguments: 'not an object' } }, ctx);
  assert.equal(odd.result.isError, false);
});

test('stdio transport: one JSON message per line, in order, nothing else on stdout', async (t) => {
  const s = session(t, copyExample(t));
  s.send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } } });
  const init = await s.read();
  assert.equal(init.id, 1);
  assert.equal(init.result.serverInfo.name, 'rifina');

  s.send({ jsonrpc: '2.0', method: 'notifications/initialized' });
  s.send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'rifina_check', arguments: {} } });
  s.send({ jsonrpc: '2.0', id: 3, method: 'ping' });
  const second = await s.read();
  const third = await s.read();
  assert.deepEqual([second.id, third.id], [2, 3], 'replies keep the order of the requests');
  assert.match(second.result.content[0].text, /No errors/);

  s.send('{ this is not json');
  const parseError = await s.read();
  assert.deepEqual([parseError.id, parseError.error.code], [null, -32700]);

  s.send('');
  s.send([{ jsonrpc: '2.0', id: 4, method: 'ping' }, { jsonrpc: '2.0', id: 5, method: 'tools/list' }]);
  assert.equal((await s.read()).id, 4);
  assert.equal((await s.read()).result.tools.length, 12);

  assert.equal(await s.close(), 0, 'exits cleanly when stdin closes');
});

test('works with the official MCP client', async (t) => {
  let Client;
  let StdioClientTransport;
  try {
    ({ Client } = await import('@modelcontextprotocol/sdk/client/index.js'));
    ({ StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js'));
  } catch {
    t.skip('@modelcontextprotocol/sdk is not installed (dev dependency)');
    return;
  }
  const root = copyExample(t);
  const transport = new StdioClientTransport({ command: process.execPath, args: [BIN, 'mcp', '--root', root] });
  const client = new Client({ name: 'rifina-test', version: '0.0.0' });
  await client.connect(transport);
  t.after(() => client.close());

  assert.equal(client.getServerVersion().name, 'rifina');
  assert.match(client.getInstructions(), /Never change the app's source code/);
  const { tools } = await client.listTools();
  assert.equal(tools.length, 12);
  const status = await client.callTool({ name: 'rifina_status', arguments: {} });
  assert.match(status.content[0].text, /proposals {2}3 of 3/);
  await assert.rejects(client.callTool({ name: 'nope', arguments: {} }), /Unknown tool/);
  await client.ping();
});
