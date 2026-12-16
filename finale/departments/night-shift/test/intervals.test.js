import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  coverage,
  findGaps,
  formatShift,
  intersectIntervals,
  mergeIntervals,
  overlaps,
  parseShift,
  splitAtMidnight,
  staffingLevels,
  subtractIntervals,
  understaffed,
} from '../src/intervals.js';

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

// Minute-by-minute view of a list of intervals, and back: a deliberately naive way to compute the same sets.
const SPAN = 200;
function toMinutes(intervals) {
  const minutes = new Array(SPAN).fill(false);
  for (const { start, end } of intervals) for (let m = start; m < end; m += 1) minutes[m] = true;
  return minutes;
}
function toIntervals(minutes) {
  const result = [];
  for (let m = 0; m < minutes.length; m += 1) {
    if (!minutes[m]) continue;
    if (result.length > 0 && result.at(-1).end === m) result.at(-1).end = m + 1;
    else result.push({ start: m, end: m + 1 });
  }
  return result;
}
function randomIntervals(rng) {
  return Array.from({ length: Math.floor(rng() * 7) }, () => {
    const start = Math.floor(rng() * SPAN);
    return { start, end: Math.min(SPAN, start + Math.floor(rng() * 60)) };
  });
}

test('parseShift: day shifts, overnight shifts and 24:00 ends', () => {
  assert.deepEqual(parseShift('08:00-16:30'), { start: 480, end: 990 });
  assert.deepEqual(parseShift('22:00-06:00'), { start: 1320, end: 1800 });
  assert.deepEqual(parseShift('00:00-24:00'), { start: 0, end: 1440 });
  assert.deepEqual(parseShift('22:00-24:00'), { start: 1320, end: 1440 });
  assert.deepEqual(parseShift('22:00-00:00'), { start: 1320, end: 1440 });
  assert.deepEqual(parseShift('23:59-00:01'), { start: 1439, end: 1441 });
  assert.deepEqual(parseShift('12:00-11:59'), { start: 720, end: 2159 });
});

test('parseShift: malformed texts, out-of-range times and equal start and end throw RangeError', () => {
  const bad = [
    '8:00-16:00',
    '08:00-16:00 ',
    '08:00 - 16:00',
    '08:00\u201316:00',
    '08:60-12:00',
    '25:00-26:00',
    '24:00-06:00',
    '08:00-24:30',
    '08:00-08:00',
    '00:00-00:00',
    '',
    null,
  ];
  for (const text of bad) {
    assert.throws(() => parseShift(text), RangeError, String(text));
  }
});

test('splitAtMidnight: shifts inside one day, overnight shifts and invalid intervals', () => {
  assert.deepEqual(splitAtMidnight({ start: 480, end: 990 }), [{ start: 480, end: 990 }]);
  assert.deepEqual(splitAtMidnight({ start: 1320, end: 1440 }), [{ start: 1320, end: 1440 }]);
  assert.deepEqual(splitAtMidnight({ start: 0, end: 1440 }), [{ start: 0, end: 1440 }]);
  assert.deepEqual(splitAtMidnight({ start: 1320, end: 1800 }), [
    { start: 1320, end: 1440 },
    { start: 0, end: 360 },
  ]);
  assert.deepEqual(splitAtMidnight({ start: 600, end: 2040 }), [
    { start: 600, end: 1440 },
    { start: 0, end: 600 },
  ]);
  const invalid = [
    { start: 1440, end: 1500 },
    { start: -5, end: 10 },
    { start: 100, end: 100 },
    { start: 0, end: 1441 },
    { start: 10.5, end: 20 },
  ];
  for (const interval of invalid) {
    assert.throws(() => splitAtMidnight(interval), RangeError, JSON.stringify(interval));
  }
});

test('mergeIntervals: unsorted, overlapping and adjacent intervals', () => {
  const merged = mergeIntervals([
    { start: 300, end: 400 },
    { start: 0, end: 100 },
    { start: 90, end: 120 },
    { start: 120, end: 150 },
    { start: 200, end: 250 },
  ]);
  assert.deepEqual(merged, [
    { start: 0, end: 150 },
    { start: 200, end: 250 },
    { start: 300, end: 400 },
  ]);
  assert.deepEqual(mergeIntervals([]), []);
});

test('mergeIntervals: [0,100) with [10,20) and [30,40), and [40,60) with [0,50) and [10,20)', () => {
  assert.deepEqual(
    mergeIntervals([
      { start: 0, end: 100 },
      { start: 10, end: 20 },
      { start: 30, end: 40 },
    ]),
    [{ start: 0, end: 100 }],
  );
  assert.deepEqual(
    mergeIntervals([
      { start: 40, end: 60 },
      { start: 0, end: 50 },
      { start: 10, end: 20 },
    ]),
    [{ start: 0, end: 60 }],
  );
});

test('mergeIntervals: frozen input, empty intervals and a reversed interval', () => {
  const input = Object.freeze([
    Object.freeze({ start: 50, end: 60 }),
    Object.freeze({ start: 0, end: 10 }),
    Object.freeze({ start: 5, end: 5 }),
  ]);
  const merged = mergeIntervals(input);
  assert.deepEqual(merged, [
    { start: 0, end: 10 },
    { start: 50, end: 60 },
  ]);
  assert.ok(!input.includes(merged[0]) && !input.includes(merged[1]));
  assert.deepEqual(mergeIntervals([{ start: 5, end: 5 }]), []);
  assert.throws(() => mergeIntervals([{ start: 10, end: 5 }]), RangeError);
});

test('coverage: overnight and day shifts', () => {
  assert.deepEqual(coverage(['22:00-06:00', '06:00-14:00']), [
    { start: 0, end: 840 },
    { start: 1320, end: 1440 },
  ]);
  assert.deepEqual(coverage(['20:00-04:00', '23:00-01:00', '01:00-02:00']), [
    { start: 0, end: 240 },
    { start: 1200, end: 1440 },
  ]);
  assert.deepEqual(coverage([]), []);
  assert.throws(() => coverage(['22:00-06:00', 'late']), RangeError);
});

test('staffingLevels: two overlapping overnight shifts over the whole day', () => {
  assert.deepEqual(staffingLevels(['22:00-06:00', '04:00-12:00']), [
    { start: 0, end: 240, count: 1 },
    { start: 240, end: 360, count: 2 },
    { start: 360, end: 720, count: 1 },
    { start: 720, end: 1320, count: 0 },
    { start: 1320, end: 1440, count: 1 },
  ]);
});

test('staffingLevels: no shifts, a full day, adjacent shifts and identical shifts', () => {
  assert.deepEqual(staffingLevels([]), [{ start: 0, end: 1440, count: 0 }]);
  assert.deepEqual(staffingLevels(['00:00-24:00']), [{ start: 0, end: 1440, count: 1 }]);
  assert.deepEqual(staffingLevels(['00:00-06:00', '06:00-12:00']), [
    { start: 0, end: 720, count: 1 },
    { start: 720, end: 1440, count: 0 },
  ]);
  assert.deepEqual(staffingLevels(['22:00-06:00', '22:00-06:00']), [
    { start: 0, end: 360, count: 2 },
    { start: 360, end: 1320, count: 0 },
    { start: 1320, end: 1440, count: 2 },
  ]);
});

test('findGaps: whole-day gaps of four rosters', () => {
  assert.deepEqual(findGaps(['22:00-06:00', '08:00-16:00']), [
    { start: 360, end: 480 },
    { start: 960, end: 1320 },
  ]);
  assert.deepEqual(findGaps([]), [{ start: 0, end: 1440 }]);
  assert.deepEqual(findGaps(['00:00-24:00']), []);
  assert.deepEqual(findGaps(['06:00-18:00', '18:00-24:00']), [{ start: 0, end: 360 }]);
});

test('findGaps: seven windows of the day', () => {
  const shifts = ['22:00-06:00', '08:00-16:00'];
  assert.deepEqual(findGaps(shifts, { from: 300, to: 400 }), [{ start: 360, end: 400 }]);
  assert.deepEqual(findGaps(shifts, { from: 420, to: 500 }), [{ start: 420, end: 480 }]);
  assert.deepEqual(findGaps(shifts, { from: 950, to: 1330 }), [{ start: 960, end: 1320 }]);
  assert.deepEqual(findGaps(shifts, { from: 1000, to: 1100 }), [{ start: 1000, end: 1100 }]);
  assert.deepEqual(findGaps(shifts, { from: 100, to: 200 }), []);
  assert.deepEqual(findGaps(shifts, { from: 1380 }), []);
  assert.deepEqual(findGaps(shifts, { to: 400 }), [{ start: 360, end: 400 }]);
});

test('findGaps: invalid windows throw RangeError', () => {
  const windows = [
    { from: -1, to: 100 },
    { from: 100, to: 100 },
    { from: 200, to: 100 },
    { from: 0, to: 1441 },
    { from: 0.5, to: 10 },
  ];
  for (const window of windows) {
    assert.throws(() => findGaps(['08:00-16:00'], window), RangeError, JSON.stringify(window));
  }
});

test('formatShift: valid intervals, invalid intervals and round trips through parseShift', () => {
  assert.equal(formatShift({ start: 480, end: 990 }), '08:00-16:30');
  assert.equal(formatShift({ start: 1320, end: 1800 }), '22:00-06:00');
  assert.equal(formatShift({ start: 1320, end: 1440 }), '22:00-24:00');
  assert.equal(formatShift({ start: 0, end: 1440 }), '00:00-24:00');
  assert.equal(formatShift({ start: 1439, end: 1441 }), '23:59-00:01');
  assert.equal(formatShift({ start: 5, end: 65 }), '00:05-01:05');
  for (const interval of [{ start: 100, end: 100 }, { start: 1440, end: 1500 }, { start: 0, end: 1441 }, { start: 0.5, end: 9 }]) {
    assert.throws(() => formatShift(interval), RangeError, JSON.stringify(interval));
  }
  const rng = createRng(99);
  for (let i = 0; i < 300; i += 1) {
    const start = Math.floor(rng() * 1440);
    const interval = { start, end: start + 1 + Math.floor(rng() * 1440) };
    assert.deepEqual(parseShift(formatShift(interval)), interval, formatShift(interval));
  }
});

test('overlaps and intersectIntervals: overlapping, adjacent and nested intervals', () => {
  assert.equal(overlaps({ start: 0, end: 10 }, { start: 5, end: 15 }), true);
  assert.equal(overlaps({ start: 0, end: 10 }, { start: 10, end: 20 }), false, '[0,10) and [10,20)');
  assert.equal(overlaps({ start: 10, end: 20 }, { start: 0, end: 10 }), false, '[10,20) and [0,10)');
  assert.equal(overlaps({ start: 0, end: 100 }, { start: 40, end: 50 }), true, '[0,100) and [40,50)');
  assert.deepEqual(intersectIntervals([{ start: 0, end: 10 }, { start: 20, end: 30 }], [{ start: 5, end: 25 }]), [
    { start: 5, end: 10 },
    { start: 20, end: 25 },
  ]);
  assert.deepEqual(intersectIntervals([{ start: 0, end: 10 }], [{ start: 10, end: 20 }]), [], 'intersection of [0,10) and [10,20)');
  assert.deepEqual(intersectIntervals([{ start: 50, end: 60 }, { start: 0, end: 20 }, { start: 15, end: 30 }], [{ start: 10, end: 55 }]), [
    { start: 10, end: 30 },
    { start: 50, end: 55 },
  ]);
  assert.deepEqual(intersectIntervals([], [{ start: 0, end: 5 }]), []);
  assert.throws(() => intersectIntervals([{ start: 9, end: 3 }], []), RangeError);
});

test('subtractIntervals: unsorted, overlapping, empty and frozen lists', () => {
  const cut = (a, b) => subtractIntervals(a, b);
  assert.deepEqual(cut([{ start: 0, end: 100 }], [{ start: 10, end: 20 }, { start: 30, end: 40 }]), [
    { start: 0, end: 10 },
    { start: 20, end: 30 },
    { start: 40, end: 100 },
  ]);
  assert.deepEqual(cut([{ start: 0, end: 100 }], [{ start: 0, end: 100 }]), []);
  assert.deepEqual(cut([{ start: 10, end: 20 }], [{ start: 0, end: 100 }]), []);
  assert.deepEqual(cut([{ start: 10, end: 20 }], [{ start: 20, end: 30 }, { start: 0, end: 10 }]), [{ start: 10, end: 20 }]);
  assert.deepEqual(cut([{ start: 10, end: 20 }], []), [{ start: 10, end: 20 }]);
  assert.deepEqual(cut([], [{ start: 10, end: 20 }]), []);
  assert.deepEqual(cut([{ start: 0, end: 50 }, { start: 40, end: 90 }], [{ start: 45, end: 60 }, { start: 10, end: 20 }, { start: 15, end: 25 }]), [
    { start: 0, end: 10 },
    { start: 25, end: 45 },
    { start: 60, end: 90 },
  ]);
  assert.deepEqual(cut([{ start: 0, end: 10 }, { start: 20, end: 30 }, { start: 40, end: 50 }], [{ start: 5, end: 45 }]), [
    { start: 0, end: 5 },
    { start: 45, end: 50 },
  ]);
  const a = Object.freeze([Object.freeze({ start: 0, end: 10 })]);
  const b = Object.freeze([Object.freeze({ start: 5, end: 7 })]);
  assert.deepEqual(cut(a, b), [{ start: 0, end: 5 }, { start: 7, end: 10 }]);
  assert.throws(() => cut([{ start: 5, end: 1 }], []), RangeError);
});

test('understaffed: minimums 0 to 3 for two overnight shifts', () => {
  const shifts = ['22:00-06:00', '04:00-12:00'];
  assert.deepEqual(understaffed(shifts, 2), [
    { start: 0, end: 240 },
    { start: 360, end: 1440 },
  ]);
  assert.deepEqual(understaffed(shifts, 1), [{ start: 720, end: 1320 }]);
  assert.deepEqual(understaffed(shifts, 0), []);
  assert.deepEqual(understaffed(shifts, 3), [{ start: 0, end: 1440 }]);
  assert.deepEqual(understaffed([], 1), [{ start: 0, end: 1440 }]);
  for (const minimum of [-1, 1.5, Number.NaN]) assert.throws(() => understaffed(shifts, minimum), RangeError, 'minimum ' + minimum);
});

test('mergeIntervals, intersectIntervals and subtractIntervals: 150 random interval pairs against a minute-by-minute computation', () => {
  const rng = createRng(8675309);
  let nonTrivial = 0;
  for (let round = 0; round < 150; round += 1) {
    const a = randomIntervals(rng);
    const b = randomIntervals(rng);
    const frozen = JSON.stringify([a, b]);
    const inA = toMinutes(a);
    const inB = toMinutes(b);
    const label = 'round ' + round + ': ' + frozen;
    assert.deepEqual(mergeIntervals(a), toIntervals(inA), 'mergeIntervals, ' + label);
    const both = intersectIntervals(a, b);
    const only = subtractIntervals(a, b);
    assert.deepEqual(both, toIntervals(inA.map((x, m) => x && inB[m])), 'intersectIntervals, ' + label);
    assert.deepEqual(only, toIntervals(inA.map((x, m) => x && !inB[m])), 'subtractIntervals, ' + label);
    assert.equal(JSON.stringify([a, b]), frozen, 'inputs after the calls, ' + label);
    if (both.length > 1 && only.length > 1) nonTrivial += 1;
  }
  assert.ok(nonTrivial > 10, 'rounds with several pieces: ' + nonTrivial);
});

test('coverage, findGaps and staffingLevels: 60 random rosters against a per-minute count', () => {
  const rng = createRng(1225);
  for (let round = 0; round < 60; round += 1) {
    const shifts = Array.from({ length: Math.floor(rng() * 6) }, () => {
      const start = Math.floor(rng() * 1440);
      return formatShift({ start, end: start + 1 + Math.floor(rng() * 1440) });
    });
    const perMinute = new Array(1440).fill(0);
    for (const text of shifts) {
      for (const piece of splitAtMidnight(parseShift(text))) for (let m = piece.start; m < piece.end; m += 1) perMinute[m] += 1;
    }
    const label = 'round ' + round + ': ' + shifts.join(' ');
    const levels = staffingLevels(shifts);
    assert.equal(levels[0].start, 0, label);
    assert.equal(levels.at(-1).end, 1440, label);
    for (let i = 0; i < levels.length; i += 1) {
      if (i > 0) {
        assert.equal(levels[i].start, levels[i - 1].end, 'start of segment ' + i + ', ' + label);
        assert.notEqual(levels[i].count, levels[i - 1].count, 'count of segment ' + i + ', ' + label);
      }
      for (let m = levels[i].start; m < levels[i].end; m += 1) assert.equal(perMinute[m], levels[i].count, 'minute ' + m + ', ' + label);
    }
    const covered = coverage(shifts);
    const gaps = findGaps(shifts);
    const from = Math.floor(rng() * 1000);
    const window = { from, to: from + 1 + Math.floor(rng() * (1439 - from)) };
    const expectedGaps = [];
    for (let m = window.from; m < window.to; m += 1) {
      if (perMinute[m] > 0) continue;
      if (expectedGaps.length > 0 && expectedGaps.at(-1).end === m) expectedGaps.at(-1).end += 1;
      else expectedGaps.push({ start: m, end: m + 1 });
    }
    assert.deepEqual(findGaps(shifts, window), expectedGaps, 'window ' + JSON.stringify(window) + ', ' + label);
    const coveredMinutes = covered.reduce((sum, { start, end }) => sum + end - start, 0);
    const gapMinutes = gaps.reduce((sum, { start, end }) => sum + end - start, 0);
    assert.equal(coveredMinutes + gapMinutes, 1440, 'covered plus gap minutes, ' + label);
  }
});
