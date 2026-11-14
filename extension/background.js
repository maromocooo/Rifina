// Service worker: finishes an area selection, and retries entries that are waiting.
import { flush, waiting } from './shared.js';

chrome.runtime.onMessage.addListener((message, sender) => {
  if (message?.type !== 'region-done' || !sender.tab) return;
  (async () => {
    // the selection overlay is gone by now; picture the tab and let the form window crop it
    const image = await chrome.tabs.captureVisibleTab(sender.tab.windowId, { format: 'jpeg', quality: 92 });
    await chrome.storage.session.set({ pending: { image, rect: message.rect, viewport: message.viewport, title: message.title ?? '', url: message.url ?? '' } });
    await chrome.windows.create({ url: chrome.runtime.getURL('popup.html?pending=1'), type: 'popup', width: 420, height: 740 });
  })().catch((e) => console.warn('redesign taste: area capture failed', e));
});

const retry = async () => {
  if ((await waiting()).length) await flush();
};
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'flush') retry();
});
const schedule = () => chrome.alarms.create('flush', { periodInMinutes: 5 });
chrome.runtime.onInstalled.addListener(schedule);
chrome.runtime.onStartup.addListener(() => {
  schedule();
  retry();
});
