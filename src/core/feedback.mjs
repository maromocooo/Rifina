// @ts-check
import path from 'node:path';
import crypto from 'node:crypto';
import { DIR_NAME, readJson, writeJson } from '../util.mjs';

/**
 * @typedef {object} FeedbackItem
 * @property {string} id
 * @property {string} at          ISO timestamp
 * @property {string} design      'current' or a proposal id
 * @property {string | null} screen
 * @property {string} text
 * @property {'open'|'done'} status
 * @property {string} [resolvedAt]
 * @property {string} [resolution]
 */

/** @typedef {{selected: string | null, items: FeedbackItem[]}} Feedback */

const fileOf = (/** @type {string} */ root) => path.join(root, DIR_NAME, 'feedback.json');

/** @returns {Feedback} */
export function readFeedback(/** @type {string} */ root) {
  const res = readJson(fileOf(root));
  if (!res.ok || !res.value || typeof res.value !== 'object') return { selected: null, items: [] };
  const items = Array.isArray(res.value.items)
    ? res.value.items.filter((/** @type {any} */ i) => i && typeof i.id === 'string' && typeof i.text === 'string')
    : [];
  return { selected: typeof res.value.selected === 'string' ? res.value.selected : null, items };
}

function save(/** @type {string} */ root, /** @type {Feedback} */ fb) {
  writeJson(fileOf(root), fb);
  return fb;
}

/**
 * @param {string} root
 * @param {{design: string, screen?: string | null, text: string}} input
 */
export function addFeedback(root, input) {
  const text = String(input.text ?? '').trim().slice(0, 4000);
  if (!text) throw new Error('comment text is empty');
  const fb = readFeedback(root);
  /** @type {FeedbackItem} */
  const item = {
    id: 'c' + crypto.randomBytes(3).toString('hex'),
    at: new Date().toISOString(),
    design: String(input.design ?? '').slice(0, 64),
    screen: input.screen ? String(input.screen).slice(0, 64) : null,
    text,
    status: 'open',
  };
  fb.items.push(item);
  save(root, fb);
  return item;
}

/** Mark the user's chosen proposal (null clears it). */
export function selectProposal(/** @type {string} */ root, /** @type {string | null} */ id) {
  const fb = readFeedback(root);
  fb.selected = id ? String(id).slice(0, 64) : null;
  return save(root, fb);
}

/**
 * Mark comments as handled. `ids` may contain "all".
 * @param {string} root
 * @param {string[]} ids
 * @param {string} [resolution]
 * @returns {FeedbackItem[]} the items that changed
 */
export function resolveFeedback(root, ids, resolution) {
  const fb = readFeedback(root);
  const all = ids.includes('all');
  /** @type {FeedbackItem[]} */
  const changed = [];
  for (const it of fb.items) {
    if (it.status === 'done' || !(all || ids.includes(it.id))) continue;
    it.status = 'done';
    it.resolvedAt = new Date().toISOString();
    if (resolution) it.resolution = resolution.slice(0, 1000);
    changed.push(it);
  }
  if (changed.length) save(root, fb);
  return changed;
}

/** Delete or reopen one comment (used by the viewer). */
export function updateFeedback(/** @type {string} */ root, /** @type {string} */ id, /** @type {'remove'|'reopen'} */ action) {
  const fb = readFeedback(root);
  const idx = fb.items.findIndex((i) => i.id === id);
  if (idx === -1) return fb;
  if (action === 'remove') fb.items.splice(idx, 1);
  else {
    fb.items[idx].status = 'open';
    delete fb.items[idx].resolvedAt;
    delete fb.items[idx].resolution;
  }
  return save(root, fb);
}
