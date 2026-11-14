import { DEFAULT_PORT, discardWaiting, flush, localize, msg, settings, status, waiting } from './shared.js';

const $ = (id) => document.getElementById(id);

async function show() {
  const st = await status();
  $('status').className = `is-${st.state}`;
  $('status').textContent = msg(st.state === 'ready' ? 'statusReady' : st.state === 'offline' ? 'statusOffline' : 'statusUnpaired');
  const n = (await waiting()).length;
  $('queue').hidden = n === 0;
  $('count').textContent = msg('waiting', n);
  $('send').hidden = st.state !== 'ready';
  return st;
}

async function main() {
  localize();
  const s = await settings();
  $('code').value = s.code;
  $('port').value = String(s.port);
  $('port').placeholder = String(DEFAULT_PORT);

  $('check').addEventListener('click', async () => {
    const port = Number($('port').value) || DEFAULT_PORT;
    await chrome.storage.local.set({ code: $('code').value.trim(), port });
    const st = await show();
    $('message').hidden = st.state === 'ready';
    $('message').textContent = st.state === 'offline' ? msg('helpOffline') : st.state === 'unpaired' ? msg('helpUnpaired') : '';
    if (st.state === 'ready') {
      await flush();
      await show();
    }
  });
  $('send').addEventListener('click', async () => {
    await flush();
    await show();
  });
  $('discard').addEventListener('click', async () => {
    await discardWaiting();
    await show();
  });
  await show();
}

main();
