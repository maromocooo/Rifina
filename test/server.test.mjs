import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { startServer } from '../src/server/server.mjs';
import { copyExample, personalHome, personalTaste, readJsonFile, tmp, write } from './helpers.mjs';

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
  const shot = s.taste.entries.find((e) => e.id === 'purple-gradient').images[0].url;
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
  assert.deepEqual(s.taste.entries.find((e) => e.id === 'mine').images, [{ name: 'mine.png', url: '/taste/personal/avoid/mine.png' }]);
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

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

test('taste API: the viewer page edits the dictionary', async (t) => {
  const root = copyExample(t);
  const personal = personalTaste(t);
  const { port } = await serve(t, root);
  const api = async (body, headers = { 'X-Redesign': '1' }) => {
    const res = await request(port, { method: 'POST', path: '/api/taste', headers: { 'Content-Type': 'application/json', ...headers }, body });
    return { status: res.status, headers: res.headers, body: res.body.startsWith('{') ? JSON.parse(res.body) : res.body };
  };
  const state = async () => JSON.parse((await request(port, { path: '/api/state' })).body);

  // the same guard as for comments: the custom header, and no foreign origin
  assert.equal((await api({ action: 'hello' }, {})).status, 403);
  assert.equal((await api({ action: 'hello' }, { 'X-Redesign': '1', Origin: 'https://evil.example' })).status, 403);
  assert.equal((await api({ action: 'hello' }, { 'X-Redesign': '1', Origin: `http://127.0.0.1:${port}` })).status, 200);

  // add, with a picture sent as bytes; the personal dictionary unless the page says otherwise
  let res = await api({ action: 'add', list: 'avoid', title: 'Glass cards', note: 'Blurred panels.', platforms: ['ios'], tags: ['surface'], weight: 3, source: 'somewhere', images: [{ name: 'shot.png', data: PNG.toString('base64') }] });
  assert.deepEqual([res.status, res.body.ok, res.body.id], [200, true, 'glass-cards']);
  assert.deepEqual(fs.readdirSync(path.join(personal, 'avoid')).sort(), ['glass-cards.json', 'glass-cards.png']);
  assert.deepEqual(fs.readFileSync(path.join(personal, 'avoid/glass-cards.png')), PNG);
  res = await api({ action: 'add', scope: 'project', list: 'like', title: 'Calm lists' });
  assert.equal(res.status, 200);
  assert.ok(fs.existsSync(path.join(root, '.redesign/taste/like/calm-lists.json')));
  let s = await state();
  assert.ok(s.taste.entries.some((e) => e.id === 'calm-lists' && e.scope === 'project'));
  assert.equal(res.body.version, s.version, 'the reply carries the new version, so the page reloads once');

  // update: other words, the other list, one picture out and one in (a data URL works too)
  res = await api({ action: 'update', id: 'glass-cards', scope: 'personal', list: 'like', title: 'Glass', addImages: [{ data: `data:image/png;base64,${PNG.toString('base64')}` }], removeImages: ['glass-cards.png', '../taste.json'] });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(fs.readdirSync(path.join(personal, 'like')).sort(), ['glass-cards-2.png', 'glass-cards.json']);
  assert.deepEqual(fs.readdirSync(path.join(personal, 'avoid')), []);
  assert.equal(readJsonFile(path.join(personal, 'like/glass-cards.json')).title, 'Glass');

  // what is not valid is refused with the reason, and changes nothing
  for (const [body, why] of [
    [{ action: 'add', list: 'avoid', title: '' }, /needs a title/],
    [{ action: 'add', list: 'both', title: 'x y z' }, /say which list/],
    [{ action: 'add', list: 'avoid', title: 'x y z', platforms: ['watch'] }, /unknown platform/],
    [{ action: 'add', list: 'avoid', title: 'x y z', images: [{ name: 'x.png', data: Buffer.from('<svg/>').toString('base64') }] }, /x\.png: not a png, jpg, webp or gif picture/],
    [{ action: 'add', list: 'avoid', title: 'x y z', images: Array.from({ length: 9 }, () => ({ data: PNG.toString('base64') })) }, /at most 8 pictures/],
    [{ action: 'update', id: 'no-such', title: 'x' }, /no entry "no-such"/],
    [{ action: 'remove', id: '../../x' }, /is not an entry id/],
    [{ action: 'limit', limit: 0 }, /from 1 to 100/],
    [{ action: 'explode' }, /unknown action/],
  ]) {
    res = await api(body);
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.match(res.body.error, why);
  }
  assert.ok(!fs.existsSync(path.join(personal, 'avoid/x-y-z.json')));

  // the limit: the project's own setting is the one in force here
  assert.equal((await api({ action: 'limit', limit: 7 })).status, 200);
  assert.equal(readJsonFile(path.join(personal, 'taste.json')).limit, 7);
  assert.deepEqual([(await state()).taste.limit, (await state()).taste.limitFrom], [5, 'project']);
  assert.equal((await api({ action: 'limit', limit: 3, scope: 'project' })).status, 200);
  s = await state();
  assert.equal(s.taste.limit, 3);
  assert.equal(readJsonFile(path.join(root, '.redesign/taste/taste.json')).personal, false, 'other settings stay');
  assert.equal(s.designs.find((d) => d.id === 'b').taste.score, 3);
  assert.ok(s.diagnostics.some((d) => d.code === 'E_TASTE' && d.scope === 'proposal:b'), 'a lower limit is felt at once');

  assert.equal((await api({ action: 'remove', id: 'glass-cards', scope: 'personal' })).status, 200);
  assert.deepEqual(fs.readdirSync(path.join(personal, 'like')), []);
});

test('taste API: the browser extension needs the pairing code and may only add', async (t) => {
  const root = copyExample(t);
  const personal = personalTaste(t);
  const home = personalHome(t);
  const { port } = await serve(t, root);
  const api = async (body, headers) => {
    const res = await request(port, { method: 'POST', path: '/api/taste', headers: { 'Content-Type': 'application/json', ...headers }, body });
    return { status: res.status, headers: res.headers, body: res.body.startsWith('{') ? JSON.parse(res.body) : res.body };
  };
  const ext = `chrome-extension://${'abcdefghijklmnop'.repeat(2)}`;

  // nothing is paired until the page asks for the code; only the viewer's own pages may ask
  assert.equal((await api({ action: 'hello' }, { Origin: ext, 'X-Redesign-Token': '' })).status, 403);
  assert.ok(!fs.existsSync(path.join(home, 'extension-code')), 'checking a request never creates a code');
  assert.equal((await request(port, { path: '/api/taste/pairing' })).status, 403);
  assert.equal((await request(port, { path: '/api/taste/pairing', headers: { 'X-Redesign': '1', Origin: 'https://evil.example' } })).status, 403);
  const pairing = JSON.parse((await request(port, { path: '/api/taste/pairing', headers: { 'X-Redesign': '1' } })).body);
  assert.match(pairing.code, /^[0-9a-f]{32}$/);
  assert.equal(pairing.address, `http://127.0.0.1:${port}`);
  assert.ok(fs.existsSync(path.join(pairing.extension, 'manifest.json')));
  assert.equal(fs.readFileSync(path.join(home, 'extension-code'), 'utf8').trim(), pairing.code);
  assert.equal(JSON.parse((await request(port, { path: '/api/taste/pairing', headers: { 'X-Redesign': '1' } })).body).code, pairing.code, 'the code is stable');

  // preflight: granted to an extension for this one path, never to a web page
  const pre = (origin, p = '/api/taste') => request(port, { method: 'OPTIONS', path: p, headers: { Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type,x-redesign-token', 'Access-Control-Request-Private-Network': 'true' } });
  const granted = await pre(ext);
  assert.equal(granted.status, 204);
  assert.equal(granted.headers['access-control-allow-origin'], ext);
  assert.match(granted.headers['access-control-allow-headers'], /x-redesign-token/);
  assert.equal(granted.headers['access-control-allow-private-network'], 'true');
  for (const res of [await pre('https://evil.example'), await pre(ext, '/api/feedback'), await pre('chrome-extension://short')]) {
    assert.equal(res.status, 403);
    assert.equal(res.headers['access-control-allow-origin'], undefined);
  }

  // without the code, or with a wrong one: refused, in a way the extension can read
  let res = await api({ action: 'hello' }, { Origin: ext });
  assert.deepEqual([res.status, res.body, res.headers['access-control-allow-origin']], [403, { error: 'pairing' }, ext]);
  assert.equal((await api({ action: 'hello' }, { Origin: ext, 'X-Redesign-Token': 'f'.repeat(32) })).status, 403);
  assert.equal((await api({ action: 'hello' }, { Origin: ext, 'X-Redesign-Token': pairing.code.toUpperCase() })).status, 403);
  // a web page that somehow learned the code still cannot use it
  assert.equal((await api({ action: 'hello' }, { Origin: 'https://evil.example', 'X-Redesign-Token': pairing.code })).status, 403);

  const paired = { Origin: ext, 'X-Redesign-Token': pairing.code };
  res = await api({ action: 'hello' }, paired);
  assert.deepEqual([res.status, res.body.ok, res.body.tool], [200, true, 'redesign']);

  // it adds, always to the personal dictionary, whatever it asks for
  res = await api({ action: 'add', scope: 'project', list: 'avoid', title: 'From the extension', source: 'https://example.com/pricing', images: [{ name: 'capture.png', data: `data:image/png;base64,${PNG.toString('base64')}` }] }, paired);
  assert.deepEqual([res.status, res.body.id, res.headers['access-control-allow-origin']], [200, 'from-the-extension', ext]);
  assert.deepEqual(fs.readdirSync(path.join(personal, 'avoid')).sort(), ['from-the-extension.json', 'from-the-extension.png']);
  assert.ok(!fs.existsSync(path.join(root, '.redesign/taste/avoid/from-the-extension.json')));
  assert.equal(readJsonFile(path.join(personal, 'avoid/from-the-extension.json')).source, 'https://example.com/pricing');
  // …and nothing else
  for (const body of [{ action: 'remove', id: 'from-the-extension' }, { action: 'update', id: 'from-the-extension', title: 'x' }, { action: 'limit', limit: 99 }]) {
    res = await api(body, paired);
    assert.equal(res.status, 403, JSON.stringify(body));
  }
  assert.ok(fs.existsSync(path.join(personal, 'avoid/from-the-extension.json')));
  // comments are not the extension's business either
  assert.equal((await request(port, { method: 'POST', path: '/api/feedback', headers: { 'Content-Type': 'application/json', ...paired }, body: { action: 'select', design: 'a' } })).status, 403);
});

test('the dictionary manager serves the personal dictionary only', async (t) => {
  const personal = personalTaste(t);
  const root = tmp(t);
  const handle = await startServer({ root, port: 0, quiet: true, studio: true });
  t.after(() => handle.close());
  const api = (body) => request(handle.port, { method: 'POST', path: '/api/taste', headers: { 'Content-Type': 'application/json', 'X-Redesign': '1' }, body });
  assert.equal((await api({ action: 'add', scope: 'project', list: 'like', title: 'Calm lists' })).status, 200);
  assert.ok(fs.existsSync(path.join(personal, 'like/calm-lists.json')));
  assert.deepEqual(fs.readdirSync(root), [], 'nothing is written where it runs');
  const s = JSON.parse((await request(handle.port, { path: '/api/state' })).body);
  assert.deepEqual([s.studio, s.hasInventory, s.taste.entries.map((e) => [e.id, e.scope])], [true, false, [['calm-lists', 'personal']]]);
  assert.equal(JSON.parse((await request(handle.port, { path: '/api/ping' })).body).studio, true);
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

test('languages: state and screens come in the language asked for', async (t) => {
  const root = copyExample(t);
  const { port } = await serve(t, root);
  const state = async (lang) => JSON.parse((await request(port, { path: `/api/state${lang ? `?lang=${lang}` : ''}` })).body);

  const ja = await state();
  assert.equal(ja.designs[2].name, '今日・本・ふりかえり');
  assert.deepEqual({ source: ja.i18n.source, lang: ja.i18n.lang }, { source: 'ja', lang: null });
  assert.deepEqual(ja.i18n.catalogs, [{ lang: 'en', done: ja.i18n.total, requested: null }]);
  assert.ok(ja.i18n.total > 250);
  assert.deepEqual(await state('ja-JP'), ja, 'its own language: as written');

  const en = await state('en');
  assert.equal(en.i18n.lang, 'en');
  assert.equal(en.designs[2].name, 'Today · Books · Review');
  assert.equal(en.features[0].name, 'Library list');
  assert.equal(en.version, ja.version, 'the same files, the same version');
  assert.deepEqual((await state('en-GB')).designs[2].name, 'Today · Books · Review', 'a region does not need a translation of its own');
  // a language nobody translated into, and nonsense, get the content as written
  assert.equal((await state('ko')).designs[2].name, '今日・本・ふりかえり');
  assert.equal((await state('%00../../etc')).designs[2].name, '今日・本・ふりかえり');

  // the screen follows, and its revision tells the two pictures apart
  const rev = (st) => st.designs[2].screens.find((x) => x.id === 'home').rev;
  assert.notEqual(rev(en), rev(ja));
  const page = async (q) => (await request(port, { path: `/screen/b/home${q}` })).body;
  assert.match(await page(''), /<html lang="ja">/);
  assert.match(await page(''), /続きを読む/);
  const home = await page(`?v=${rev(en)}&lang=en&p=1`);
  assert.match(home, /<html lang="en">/);
  assert.match(home, /Continue reading/);
  assert.ok(!home.includes('続きを読む'));
  assert.match(home, /<nav class="rd-tabs">[\s\S]*<span>Today<\/span>/);
  assert.equal((await request(port, { path: '/screen/b/home?lang=en' })).headers['content-security-policy'].includes('script-src'), false);
  assert.match(await page('?lang=ko'), /続きを読む/, 'no translation: the screen as written');
});

test('languages: the viewer page asks for a translation, and only the viewer page', async (t) => {
  const root = copyExample(t);
  const { port } = await serve(t, root);
  const file = path.join(root, '.redesign/i18n/ko.json');
  const ask = (body, headers = {}) => request(port, { method: 'POST', path: '/api/translate', headers: { 'Content-Type': 'application/json', 'X-Redesign': '1', ...headers }, body });
  const catalogs = async () => JSON.parse((await request(port, { path: '/api/state?lang=ko' })).body).i18n.catalogs.map((x) => x.lang);

  // a page of another site cannot ask, with or without the header
  assert.equal((await ask({ action: 'request', lang: 'ko' }, { 'X-Redesign': '0' })).status, 403);
  assert.equal((await ask({ action: 'request', lang: 'ko' }, { Origin: 'https://evil.example' })).status, 403);
  assert.ok(!fs.existsSync(file));

  const before = JSON.parse((await request(port, { path: '/api/state' })).body).version;
  const res = await ask({ action: 'request', lang: 'ko-KR' });
  assert.equal(res.status, 200);
  assert.notEqual(JSON.parse(res.body).version, before, 'the viewers are told');
  // the wish is an empty catalog, which `redesign status` turns into the agent's next step
  const saved = readJsonFile(path.join(root, '.redesign/i18n/ko-KR.json'));
  assert.deepEqual({ schema: saved.schema, lang: saved.lang, from: saved.from, strings: saved.strings }, { schema: 'redesign/translation@1', lang: 'ko-KR', from: 'ja', strings: {} });
  assert.match(saved.requested, /^\d{4}-\d\d-\d\dT/);
  assert.deepEqual(await catalogs(), ['en', 'ko-KR']);
  assert.equal((await ask({ action: 'request', lang: 'ko' })).status, 200, 'asking twice is fine');
  assert.deepEqual(await catalogs(), ['en', 'ko-KR'], 'and adds nothing');

  // what cannot be asked for
  for (const [body, why] of [[{ action: 'request', lang: 'ja' }, /already written in that language/], [{ action: 'request', lang: '../../x' }, /not a language/], [{ action: 'request' }, /not a language/], [{ action: 'nope', lang: 'ko' }, /unknown action/]]) {
    const bad = await ask(body);
    assert.equal(bad.status, 400, JSON.stringify(body));
    assert.match(JSON.parse(bad.body).error, why);
  }
  assert.deepEqual(fs.readdirSync(path.join(root, '.redesign/i18n')).sort(), ['en.json', 'ko-KR.json'], 'nothing was written outside the catalogs');

  // taking it back: only while nothing has been translated
  assert.equal((await ask({ action: 'cancel', lang: 'ko-KR' })).status, 200);
  assert.deepEqual(await catalogs(), ['en']);
  assert.equal((await ask({ action: 'cancel', lang: 'ko-KR' })).status, 200, 'nothing to take back is not an error');
  const kept = await ask({ action: 'cancel', lang: 'en' });
  assert.equal(kept.status, 400);
  assert.match(JSON.parse(kept.body).error, /already has translations/);
  assert.ok(fs.existsSync(path.join(root, '.redesign/i18n/en.json')));

  // nothing to translate: a directory without an inventory, and the dictionary manager
  const empty = await serve(t, tmp(t));
  assert.equal((await request(empty.port, { method: 'POST', path: '/api/translate', headers: { 'Content-Type': 'application/json', 'X-Redesign': '1' }, body: { action: 'request', lang: 'ko' } })).status, 409);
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
