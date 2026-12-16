import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';

/** Seeded pseudo random numbers (mulberry32) so generated inputs are the same on every machine. */
export function createRng(seed) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (low, high) => low + Math.floor(next() * (high - low + 1)),
    pick: (list) => list[Math.floor(next() * list.length)],
    chance: (probability) => next() < probability,
  };
}

export function readFixture(name) {
  return readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
}

export function readJsonFixture(name) {
  return JSON.parse(readFixture(name));
}

/** Compares two lists entry by entry and reports the first entry that differs. */
export function assertSameList(actual, expected, label) {
  assert.ok(Array.isArray(actual), `${label}: expected a list, got ${JSON.stringify(actual)}`);
  const shared = Math.min(actual.length, expected.length);
  for (let i = 0; i < shared; i += 1) {
    assert.deepEqual(
      actual[i],
      expected[i],
      `${label}: first difference at index ${i}\n  got      ${JSON.stringify(actual[i])}\n  expected ${JSON.stringify(expected[i])}`,
    );
  }
  assert.equal(actual.length, expected.length, `${label}: expected ${expected.length} entries but got ${actual.length}`);
}

/** Calls an exported function in a worker thread and gives up after `timeoutMs`. */
export function callInWorker(moduleUrl, exportName, args, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const source = `
      const { workerData, parentPort } = require('node:worker_threads');
      import(workerData.url)
        .then((module) => parentPort.postMessage({ ok: true, value: module[workerData.name](...workerData.args) }))
        .catch((error) => parentPort.postMessage({ ok: false, error: String(error) }));
    `;
    const worker = new Worker(source, { eval: true, workerData: { url: moduleUrl.href, name: exportName, args } });
    const timer = setTimeout(() => {
      worker.terminate();
      reject(new Error(`${exportName} did not finish within ${timeoutMs} ms`));
    }, timeoutMs);
    worker.on('message', (message) => {
      clearTimeout(timer);
      worker.terminate();
      if (message.ok) resolve(message.value);
      else reject(new Error(message.error));
    });
    worker.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}
