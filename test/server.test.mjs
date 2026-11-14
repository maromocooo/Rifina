import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { startServer } from '../src/server/server.mjs';
import { copyExample, personalTaste, tmp, write } from './helpers.mjs';

/**
 * Raw HTTP request so tests control every header (fetch refuses to set Host).
 * @returns {Promise<{status: number, headers: http.IncomingHttpHeaders, body: string}>}
 */
function request(port, { method = 'GET', path: p = '/', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: p, headers: { Host: `127.0.0.1:${port}`, ...headers } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    if (body != null) req.write(typeof body === 'string' ? body : JSON.stringify(body));
    req.end();
  });
}

async function serve(t, root) {
  const handle = await startServer({ root, port: 0, quiet: true });
  t.after(() => handle.close());
  return handle;
}

const post = (port, body, headers = {}) => request(port, { method: 'POST', path: '/api/feedback', headers: { 'Content-Type': 'application/json', 'X-Redesign': '1', ...headers }, body });

test('serves the viewer shell, its assets and the kit with strict headers', async (t) => {
  const { port, url } = await serve(t, copyExample(t));
  assert.equal(url, `http://127.0.0.1:${port}/`);

  const shell = await request(port);
  assert.equal(shell.status, 200);
  assert.match(shell.headers['content-type'], /text\/html/);
  const csp = shell.headers['content-security-policy'];
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /script-src 'self'(;|$)/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.equal(shell.headers['x-content-type-options'], 'nosniff');
  assert.ok(!/<script(?![^>]*\bsrc=)/.test(shell.body), 'the shell has no inline script');

  // every asset the shell refers to exists
  const refs = [...shell.body.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
  assert.ok(refs.length >= 3);
  for (const ref of refs) assert.equal((await request(port, { path: ref })).status, 200, ref);

  const kit = await request(port, { path: '/_kit/kit.css' });
  assert.equal(kit.status, 200);
  assert.match(kit.headers['content-type'], /text\/css/);
  assert.equal((await request(port, { path: '/_kit/icons.css' })).status, 200);
});

test('state API describes the project; ping identifies the server', async (t) => {
  const root = copyExample(t);
  const { port } = await serve(t, root);
  const ping = JSON.parse((await request(port, { path: '/api/ping' })).body);
  assert.equal(ping.tool, 'redesign');
  assert.equal(ping.pid, process.pid);

  const res = await request(port, { path: '/api/state' });
  assert.match(res.headers['content-type'], /application\/json/);
  const state = JSON.parse(res.body);
  assert.equal(state.app.name, 'Tsundoku');
  assert.deepEqual(state.designs.map((d) => d.id), ['current', 'a', 'b', 'c']);
  assert.equal(state.features.length, 32);
  assert.ok(state.version);
  assert.ok(!res.body.includes(root) && !ping.root.includes(path.sep), 'absolute paths stay on the server');
});

test('screen documents are sandboxed by CSP and reject unknown ids', async (t) => {
  const { port } = await serve(t, copyExample(t));
  const res = await request(port, { path: '/screen/b/home' });
  assert.equal(res.status, 200);
  const csp = res.headers['content-security-policy'];
  assert.match(csp, /default-src 'none'/);
  assert.ok(!csp.includes('script-src'), 'no script source is ever allowed');
  assert.match(csp, /frame-ancestors 'self'/);
  assert.match(res.body, /<nav class="rd-tabs">/);

  assert.equal((await request(port, { path: '/screen/current/library' })).status, 200);
  assert.equal((await request(port, { path: '/screen/b/nope' })).status, 404);
  assert.equal((await request(port, { path: '/screen/zz/home' })).status, 404);
  assert.equal((await request(port, { path: '/screen/b/home/extra' })).status, 404);
  assert.equal((await request(port, { path: '/screen/B/home' })).status, 404);
});

test('refuses requests for another host (DNS rebinding)', async (t) => {
  const { port } = await serve(t, copyExample(t));
  for (const host of ['evil.example', `evil.example:${port}`, '127.0.0.1', `127.0.0.1:${port + 1}`]) {
    const res = await request(port, { path: '/api/state', headers: { Host: host } });
    assert.equal(res.status, 403, `Host: ${host}`);
  }
  assert.equal((await request(port, { path: '/api/ping', headers: { Host: `localhost:${port}` } })).status, 200);

  // no Host header at all (HTTP/1.0), written by hand because http.request always adds one
  const raw = await new Promise((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1', () => socket.write('GET /api/state HTTP/1.0\r\n\r\n'));
    let data = '';
    socket.setEncoding('utf8');
    socket.on('data', (c) => (data += c));
    socket.on('end', () => resolve(data));
    socket.on('error', reject);
  });
  assert.match(raw, /^HTTP\/1\.[01] 403 /);
});

test('files are confined to their directories', async (t) => {
  const root = copyExample(t);
  write(root, {
    'secret.txt': 'top secret',
    '.redesign/notes.txt': 'not a design asset',
    '.redesign/proposals/a/logo.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>',
    '.redesign/.server.log': 'runtime file',
  });
  fs.symlinkSync(path.join(root, 'secret.txt'), path.join(root, '.redesign/proposals/a/leak.svg'));
  const { port } = await serve(t, root);
  const get = async (p) => (await request(port, { path: p })).status;

  assert.equal(await get('/file/.redesign/proposals/a/logo.svg'), 200);
  assert.equal(await get('/file/.redesign/proposals/a/leak.svg'), 403, 'symlinks out of .redesign are not followed');
  assert.equal(await get('/file/.redesign/notes.txt'), 415, 'only images, fonts and CSS are served');
  assert.equal(await get('/file/.redesign/inventory.json'), 415);
  assert.equal(await get('/file/.redesign/.server.log'), 403);
  for (const p of ['/file/.redesign/../secret.txt', '/file/.redesign/%2e%2e/secret.txt', '/file/.redesign/..%2fsecret.txt', '/assets/../package.json', '/assets/%2e%2e%2fpackage.json', '/_kit/..%2f..%2fpackage.json', '/secret.txt']) {
    const status = await get(p);
    assert.ok(status === 403 || status === 404 || status === 415, `${p} → ${status}`);
  }
  assert.equal(await get('/%E0%A4%A'), 400, 'malformed escapes are a bad request, not a crash');
  assert.equal((await request(port, { method: 'DELETE', path: '/api/state' })).status, 405);
});

test('taste: state carries the dictionary and scores; entry screenshots are served, nothing else is', async (t) => {
  const root = copyExample(t);
  const personal = personalTaste(t);
  write(personal, { 'avoid/mine.json': { title: 'Mine', images: ['mine.png'] }, 'avoid/stray.png': 'not listed by any entry', 'secret.png': 'x' });
  fs.writeFileSync(path.join(personal, 'avoid/mine.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'));
  // a picture that is really a link to something else is never followed out of the dictionary
  write(root, { 'secret.txt': 'top secret' });
  fs.symlinkSync(path.join(root, 'secret.txt'), path.join(root, '.redesign/taste/avoid/leak.png'));
  write(root, { '.redesign/taste/avoid/leaky.json': { title: 'Leaky', images: ['leak.png'], detect: [{ type: 'class', name: 'never-used' }] } });
  const { port } = await serve(t, root);
  const state = async () => JSON.parse((await request(port, { path: '/api/state' })).body);

  let s = await state();
  assert.equal(s.taste.active, true);
  assert.equal(s.taste.limit, 5);
  assert.ok(!s.taste.entries.some((e) => e.id === 'mine'), 'the example ignores the personal dictionary');
  assert.deepEqual(s.designs.map((d) => [d.id, d.taste?.score ?? null]), [['current', null], ['a', 0], ['b', 3], ['c', 0]]);
  const shot = s.taste.entries.find((e) => e.id === 'purple-gradient').images[0];
  assert.equal(shot, '/taste/project/avoid/generated-home.png');

  const img = await request(port, { path: shot });
  assert.equal(img.status, 200);
  assert.equal(img.headers['content-type'], 'image/png');
  assert.equal(img.headers['content-security-policy'], "default-src 'none'");
  assert.equal(img.headers['x-content-type-options'], 'nosniff');
  const get = async (p) => (await request(port, { path: p })).status;
  assert.equal(await get('/taste/project/avoid/leak.png'), 403, 'symlinks out of the dictionary are not followed');
  for (const p of ['/taste/project/avoid/purple-gradient.json', '/taste/project/avoid/nope.png', '/taste/project/like/generated-home.png', '/taste/personal/avoid/mine.png', '/taste/personal/avoid/stray.png', '/taste/project/avoid/..%2f..%2fsecret.png', '/taste/project/avoid/%2e%2e/taste.json', '/taste/other/avoid/generated-home.png', '/taste/project/avoid/', '/taste/']) {
    assert.equal(await get(p), 404, p);
  }

  // once the project stops ignoring it, the personal dictionary shows up — and changes to it are noticed
  fs.writeFileSync(path.join(root, '.redesign/taste/taste.json'), JSON.stringify({ limit: 5 }));
  s = await state();
  assert.deepEqual(s.taste.entries.find((e) => e.id === 'mine').images, ['/taste/personal/avoid/mine.png']);
  assert.equal(await get('/taste/personal/avoid/mine.png'), 200);
  assert.equal(await get('/taste/personal/avoid/stray.png'), 404, 'only pictures an entry lists');
  assert.equal(await get('/taste/personal/secret.png'), 404);
  const before = s.version;
  await new Promise((r) => setTimeout(r, 20));
  write(personal, { 'like/later.json': { title: 'Added while the viewer runs' } });
  s = await state();
  assert.notEqual(s.version, before);
  assert.ok(s.taste.entries.some((e) => e.id === 'later'));
  assert.equal(s.designs.find((d) => d.id === 'a').taste.pending.length, 1, 'the new personal entry "mine" has no detect rule and awaits a verdict');
});

test('feedback needs the custom header and a same-origin Origin', async (t) => {
  const root = copyExample(t);
  const { port } = await serve(t, root);
  const add = { action: 'add', design: 'b', screen: 'home', text: 'ボタンを大きく' };

  assert.equal((await post(port, add, { 'X-Redesign': '' })).status, 403, 'a plain cross-site form post has no custom header');
  assert.equal((await post(port, add, { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await post(port, add, { Origin: `http://127.0.0.1:${port}` })).status, 200);
  assert.equal((await request(port, { method: 'POST', path: '/api/other', headers: { 'X-Redesign': '1' }, body: '{}' })).status, 404);
  assert.equal((await post(port, '{ not json')).status, 400);
  assert.equal((await post(port, 'x'.repeat(70 * 1024))).status, 413);

  const file = path.join(root, '.redesign/feedback.json');
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).items.length, 1, 'only the accepted request wrote a comment');
});

test('feedback: add, select, reopen and remove update the state', async (t) => {
  const root = copyExample(t);
  const { port } = await serve(t, root);

  for (const bad of [{ action: 'add', design: 'zz', text: 'x' }, { action: 'add', design: 'b', text: '   ' }, { action: 'select', design: 'zz' }, { action: 'explode' }]) {
    assert.equal((await post(port, bad)).status, 400, JSON.stringify(bad));
  }

  const added = JSON.parse((await post(port, { action: 'add', design: 'b', screen: 'home', text: 'More contrast' })).body);
  assert.equal(added.ok, true);
  const [item] = added.feedback.items;
  assert.deepEqual([item.design, item.screen, item.text, item.status], ['b', 'home', 'More contrast', 'open']);

  const selected = JSON.parse((await post(port, { action: 'select', design: 'b' })).body);
  assert.equal(selected.feedback.selected, 'b');
  assert.notEqual(selected.version, added.version, 'every change bumps the version the viewer watches');

  let state = JSON.parse((await request(port, { path: '/api/state' })).body);
  assert.equal(state.status.phase, 'feedback');
  assert.equal(state.status.openFeedback, 1);

  assert.equal(JSON.parse((await post(port, { action: 'remove', id: item.id })).body).feedback.items.length, 0);
  assert.equal(JSON.parse((await post(port, { action: 'select', design: null })).body).feedback.selected, null);
  state = JSON.parse((await request(port, { path: '/api/state' })).body);
  assert.equal(state.status.phase, 'review');
});

test('event stream announces changes made on disk', async (t) => {
  const root = copyExample(t);
  const { port } = await serve(t, root);
  const events = [];
  const res = await new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/api/events', headers: { Host: `127.0.0.1:${port}` } }, resolve);
    req.on('error', reject);
    t.after(() => req.destroy());
  });
  assert.match(res.headers['content-type'], /text\/event-stream/);
  res.setEncoding('utf8');
  res.on('data', (chunk) => {
    for (const m of chunk.matchAll(/event: (\w+)\ndata: (.*)\n/g)) events.push({ type: m[1], data: JSON.parse(m[2]) });
  });
  const until = async (pred) => {
    for (let i = 0; i < 80 && !pred(); i++) await new Promise((r) => setTimeout(r, 50));
    assert.ok(pred(), `events so far: ${JSON.stringify(events)}`);
  };

  await until(() => events.some((e) => e.type === 'hello'));
  // let the watcher record its baseline, then change a mockup
  await new Promise((r) => setTimeout(r, 900));
  fs.appendFileSync(path.join(root, '.redesign/proposals/a/screens/library.html'), '\n<!-- edited -->\n');
  await until(() => events.some((e) => e.type === 'change'));
  const hello = events.find((e) => e.type === 'hello');
  const change = events.find((e) => e.type === 'change');
  assert.notEqual(change.data.version, hello.data.version);
});

test('an empty directory serves an empty state instead of failing', async (t) => {
  const { port } = await serve(t, tmp(t));
  const state = JSON.parse((await request(port, { path: '/api/state' })).body);
  assert.equal(state.exists, false);
  assert.equal(state.hasInventory, false);
  assert.deepEqual(state.designs, []);
  assert.equal(state.status.phase, 'start');
  assert.equal((await post(port, { action: 'add', design: 'current', text: 'x' })).status, 409);
});

test('picks the next free port when the requested one is taken', async (t) => {
  const first = await serve(t, tmp(t));
  const second = await startServer({ root: tmp(t), port: first.port, quiet: true });
  t.after(() => second.close());
  assert.notEqual(second.port, first.port);
  assert.ok(second.port > 0);
});
