import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callInWorker } from './support.js';

function createRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('findOverlaps: 300000 shifts of 500 people', async () => {
  const rng = createRng(2024_12_24);
  const elves = 500;
  const perElf = 600;
  // Every elf works back-to-back 100-minute slots. Each 50th slot is stretched by 60 minutes into its
  // successor, which is the only overlap there is, so the expected answer follows from the construction.
  const made = [];
  for (let elf = 0; elf < elves; elf += 1) {
    for (let slot = 0; slot < perElf; slot += 1) {
      const stretched = slot % 50 === 49 && slot < perElf - 1;
      made.push({ who: 'elf-' + elf, slot, start: slot * 100, end: slot * 100 + (stretched ? 160 : 100), stretched });
    }
  }
  for (let i = made.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [made[i], made[j]] = [made[j], made[i]];
  }
  const position = new Map(made.map((shift, index) => [shift.who + '#' + shift.slot, index]));
  const expected = made
    .filter((shift) => shift.stretched)
    .map((shift) => {
      const a = position.get(shift.who + '#' + shift.slot);
      const b = position.get(shift.who + '#' + (shift.slot + 1));
      return [Math.min(a, b), Math.max(a, b)];
    })
    .sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  const shifts = made.map(({ who, start, end }) => ({ who, start, end }));
  assert.equal(shifts.length, 300_000);
  const found = await callInWorker(new URL('../src/roster.js', import.meta.url), 'findOverlaps', [shifts]);
  assert.equal(found.length, expected.length);
  assert.deepEqual(found, expected);
  assert.equal(expected.length, elves * 11);
});
