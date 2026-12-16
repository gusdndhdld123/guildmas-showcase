import { Worker } from 'node:worker_threads';

/**
 * Small deterministic random source (mulberry32). The same seed always gives
 * the same sequence on every machine.
 */
export function makeRandom(seed) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (maxExclusive) => Math.floor(next() * maxExclusive);
  const pick = (items) => items[int(items.length)];
  const chance = (probability) => next() < probability;
  const shuffle = (items) => {
    const copy = [...items];
    for (let index = copy.length - 1; index > 0; index--) {
      const other = int(index + 1);
      [copy[index], copy[other]] = [copy[other], copy[index]];
    }
    return copy;
  };
  return { next, int, pick, chance, shuffle };
}

const WORKER_SOURCE = `
const { parentPort, workerData } = require('node:worker_threads');
import(workerData.url)
  .then((mod) => {
    const started = performance.now();
    const result = mod[workerData.name](...workerData.args);
    parentPort.postMessage({ ok: true, elapsedMs: performance.now() - started, result });
  })
  .catch((error) => parentPort.postMessage({ ok: false, message: String((error && error.message) || error) }));
`;

/**
 * Calls `module[name](...args)` in a worker thread and gives up after
 * `budgetMs`, so an algorithm that is far too slow fails the test quickly
 * fails quickly.
 *
 * @returns {Promise<{ timedOut: boolean, elapsedMs?: number, result?: unknown, error?: string }>}
 */
export function callWithinBudget({ budgetMs, url, name, args }) {
  return new Promise((resolve) => {
    const worker = new Worker(WORKER_SOURCE, { eval: true, workerData: { url, name, args } });
    const timer = setTimeout(() => {
      worker.terminate();
      resolve({ timedOut: true });
    }, budgetMs);
    worker.once('message', (message) => {
      clearTimeout(timer);
      worker.terminate();
      resolve(message.ok ? { timedOut: false, ...message } : { timedOut: false, error: message.message });
    });
    worker.once('error', (error) => {
      clearTimeout(timer);
      resolve({ timedOut: false, error: String(error.message) });
    });
  });
}

/**
 * Describes the first place two JSON-like values differ, for readable
 * assertion messages on large fixtures. Returns `null` when they are equal.
 */
export function firstDifference(actual, expected, path = '$') {
  if (Object.is(actual, expected)) return null;
  const bothObjects =
    actual !== null && expected !== null && typeof actual === 'object' && typeof expected === 'object';
  if (!bothObjects || Array.isArray(actual) !== Array.isArray(expected)) {
    return `${path}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`;
  }
  if (Array.isArray(actual) && actual.length !== expected.length) {
    return `${path}: expected ${expected.length} items, got ${actual.length}`;
  }
  const keys = [...new Set([...Object.keys(actual), ...Object.keys(expected)])].sort();
  for (const key of keys) {
    const difference = firstDifference(actual[key], expected[key], `${path}.${key}`);
    if (difference) return difference;
  }
  return null;
}
