import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { allocate, costBill, earnedValue } from '../src/ledger.js';

test('allocate: totals 90 and 1000', () => {
  assert.deepEqual(allocate(90, [1, 1, 1]), [30, 30, 30]);
  assert.deepEqual(allocate(1000, [50, 30, 20]), [500, 300, 200]);
});

test('allocate: totals 100, 10 and 7 with uneven weights', () => {
  assert.deepEqual(allocate(100, [1, 1, 1]), [34, 33, 33]);
  assert.deepEqual(allocate(10, [1, 2, 3]), [2, 3, 5]);
  assert.deepEqual(allocate(7, [1, 1, 3]), [2, 1, 4]);
});

test('allocate: zero weights', () => {
  assert.deepEqual(allocate(10, [0, 1, 0, 1]), [0, 5, 0, 5]);
  assert.deepEqual(allocate(1, [0, 1, 1]), [0, 1, 0]);
  assert.deepEqual(allocate(0, [3, 4]), [0, 0]);
});

test('allocate: totals around 10^12 and Number.MAX_SAFE_INTEGER', () => {
  assert.deepEqual(allocate(1_000_000_000_001, [1_000_000_007, 2_000_000_014, 3_000_000_021]), [
    166_666_666_667, 333_333_333_334, 500_000_000_000,
  ]);
  assert.deepEqual(allocate(Number.MAX_SAFE_INTEGER, [1, 1]), [4_503_599_627_370_496, 4_503_599_627_370_495]);
  assert.deepEqual(allocate(Number.MAX_SAFE_INTEGER, [1, 2, 3]), [
    1_501_199_875_790_165, 3_002_399_751_580_330, 4_503_599_627_370_496,
  ]);
});

test('allocate: negative totals', () => {
  assert.deepEqual(allocate(-100, [1, 1, 1]), [-34, -33, -33]);
  assert.deepEqual(allocate(-1, [1, 1]), [-1, 0]);
  assert.deepEqual(allocate(-10, [0, 1, 0, 1]), [0, -5, 0, -5]);
});

function deepFreeze(value) {
  for (const inner of Object.values(value)) {
    if (typeof inner === 'object' && inner !== null) deepFreeze(inner);
  }
  return Object.freeze(value);
}

test('allocate: invalid totals and weights', () => {
  for (const total of [1.5, Number.NaN, '10', Infinity, Number.MAX_SAFE_INTEGER + 1, undefined]) {
    assert.throws(() => allocate(total, [1, 1]), RangeError, `total ${String(total)}`);
  }
  for (const weights of [[], [0, 0], [-1, 2], [1.5, 1], [1, Number.NaN], '11', undefined]) {
    assert.throws(() => allocate(100, weights), RangeError, `weights ${String(weights)}`);
  }
});

test('costBill: priced lines and bill total', () => {
  const rawLines = [
    { item: 'plank', quantity: 17 },
    { item: 'rubber', quantity: 5 },
    { item: 'axle-pin', quantity: 10 },
    { item: 'tag', quantity: 3 },
  ];
  const prices = {
    plank: { cents: 125 },
    rubber: { cents: 399, per: 4 },
    'axle-pin': { cents: 250, per: 100 },
    tag: { cents: 5, per: 6 },
  };
  assert.deepEqual(costBill(rawLines, prices), {
    lines: [
      { item: 'plank', quantity: 17, totalCents: 2125 },
      { item: 'rubber', quantity: 5, totalCents: 499 },
      { item: 'axle-pin', quantity: 10, totalCents: 25 },
      { item: 'tag', quantity: 3, totalCents: 3 },
    ],
    totalCents: 2652,
  });
});

test('costBill: missing and invalid prices, empty bill', () => {
  assert.deepEqual(costBill([], {}), { lines: [], totalCents: 0 });
  const line = [{ item: 'plank', quantity: 2 }];
  assert.throws(() => costBill(line, {}), RangeError);
  assert.throws(() => costBill(line, { plank: { cents: 10, per: 0 } }), RangeError);
  assert.throws(() => costBill(line, { plank: { cents: -10 } }), RangeError);
  assert.throws(() => costBill(line, { plank: { cents: 1.5 } }), RangeError);
  assert.throws(() => costBill([{ item: 'toString', quantity: 1 }], {}), RangeError);
});

function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = (random, low, high) => low + Math.floor(random() * (high - low + 1));

test('allocate: generated totals and weights', () => {
  const random = seeded(606);
  for (let round = 0; round < 200; round += 1) {
    const total = pick(random, -2_000_000_000_000, 2_000_000_000_000);
    const weights = Array.from({ length: pick(random, 1, 12) }, () => (random() < 0.2 ? 0 : pick(random, 0, 100_000)));
    if (weights.every((weight) => weight === 0)) weights[0] = 1;
    const shares = allocate(total, weights);
    const sum = weights.reduce((acc, weight) => acc + BigInt(weight), 0n);
    assert.equal(shares.reduce((acc, share) => acc + share, 0), total, `round ${round}: shares of ${total} over ${weights}`);
    shares.forEach((share, index) => {
      const exactTimesSum = BigInt(total) * BigInt(weights[index]);
      const gap = BigInt(share) * sum - exactTimesSum;
      assert.ok(gap > -sum && gap < sum, `round ${round}: share ${index} (${share}) against its exact quota`);
      if (weights[index] === 0) assert.ok(Object.is(share, 0), `round ${round}: share of a zero weight (${share})`);
    });
  }
});

test('allocate: generated totals with scaled weights and negated totals', () => {
  const random = seeded(31);
  for (let round = 0; round < 100; round += 1) {
    const total = pick(random, 1, 5_000_000_000);
    const weights = Array.from({ length: pick(random, 2, 8) }, () => pick(random, 1, 9000));
    const scaled = weights.map((weight) => weight * 997);
    const positive = allocate(total, weights);
    assert.deepEqual(allocate(total, scaled), positive, `round ${round}: split with every weight scaled`);
    assert.deepEqual(allocate(-total, weights), positive.map((share) => -share), `round ${round}: split of the negated total`);
  }
});

const item = (overrides) => ({
  id: 'work',
  budgetCents: 10_000,
  start: 10,
  finish: 20,
  percentComplete: 40,
  actualCents: 5_000,
  ...overrides,
});

test('earnedValue: one item on the middle day of its window', () => {
  assert.deepEqual(earnedValue([item({})], 15), {
    bacCents: 10_000,
    pvCents: 5_000,
    evCents: 4_000,
    acCents: 5_000,
    cvCents: -1_000,
    svCents: -1_000,
    cpi: 0.8,
    spi: 0.8,
    eacCents: 12_500,
    etcCents: 7_500,
  });
});

test('earnedValue: days before the start and from the finish day', () => {
  const before = earnedValue([item({})], 10);
  assert.equal(before.pvCents, 0);
  assert.equal(before.spi, null, 'spi on day 0 with nothing planned');
  assert.equal(earnedValue([item({})], 3).pvCents, 0);
  const atFinish = earnedValue([item({})], 20);
  assert.equal(atFinish.pvCents, 10_000);
  assert.equal(atFinish.svCents, -6_000);
  assert.equal(atFinish.spi, 0.4);
  assert.equal(earnedValue([item({})], 99).pvCents, 10_000);
});

test('earnedValue: cent amounts at half-cent boundaries', () => {
  assert.equal(earnedValue([item({ budgetCents: 3, percentComplete: 50 })], 0).evCents, 2);
  assert.equal(earnedValue([item({ budgetCents: 1, percentComplete: 50 })], 0).evCents, 1);
  assert.equal(earnedValue([item({ budgetCents: 1, percentComplete: 49 })], 0).evCents, 0);
  assert.equal(earnedValue([item({ budgetCents: 10, start: 0, finish: 4 })], 1).pvCents, 3, 'pv of 10 cents, window 0 to 4, day 1');
  assert.equal(earnedValue([item({ budgetCents: 10, start: 0, finish: 3 })], 1).pvCents, 3, 'pv of 10 cents, window 0 to 3, day 1');
});

test('earnedValue: cpi, spi and eac at rounding boundaries', () => {
  const tie = earnedValue([item({ budgetCents: 1005, percentComplete: 20, actualCents: 200 })], 99);
  assert.equal(tie.evCents, 201);
  assert.equal(tie.cpi, 1.01, 'cpi with ev 201 and ac 200');
  const third = earnedValue([item({ budgetCents: 1000, percentComplete: 20, actualCents: 300 })], 99);
  assert.equal(third.cpi, 0.67);
  assert.equal(third.eacCents, 1500);
  assert.equal(third.etcCents, 1200);
  const half = earnedValue([item({ budgetCents: 11, percentComplete: 20, actualCents: 1 })], 99);
  assert.equal(half.evCents, 2);
  assert.equal(half.eacCents, 6, 'eac with bac 11, ev 2 and ac 1');
  assert.equal(half.etcCents, 5);
});

test('earnedValue: zero earned value, zero actual cost, empty project', () => {
  const noProgress = earnedValue([item({ percentComplete: 0 })], 15);
  assert.equal(noProgress.cpi, 0);
  assert.equal(noProgress.eacCents, null);
  assert.equal(noProgress.etcCents, null);
  const noSpend = earnedValue([item({ actualCents: 0 })], 15);
  assert.equal(noSpend.cpi, null);
  assert.equal(noSpend.eacCents, null);
  assert.deepEqual(earnedValue([], 7), {
    bacCents: 0, pvCents: 0, evCents: 0, acCents: 0, cvCents: 0, svCents: 0,
    cpi: null, spi: null, eacCents: null, etcCents: null,
  });
});

test('earnedValue: three-item project', () => {
  const items = [
    item({ id: 'a', budgetCents: 20_000, start: 0, finish: 10, percentComplete: 100, actualCents: 21_000 }),
    item({ id: 'b', budgetCents: 30_000, start: 5, finish: 25, percentComplete: 50, actualCents: 10_000 }),
    item({ id: 'c', budgetCents: 5_000, start: 20, finish: 30, percentComplete: 0, actualCents: 0 }),
  ];
  assert.deepEqual(earnedValue(deepFreeze(items), 15), {
    bacCents: 55_000,
    pvCents: 35_000,
    evCents: 35_000,
    acCents: 31_000,
    cvCents: 4_000,
    svCents: 0,
    cpi: 1.13,
    spi: 1,
    eacCents: 48_714,
    etcCents: 17_714,
  });
});

test('earnedValue: invalid items and days', () => {
  assert.throws(() => earnedValue([item({})], 1.5), RangeError, 'fractional day');
  assert.throws(() => earnedValue([item({})], Number.NaN), RangeError, 'NaN day');
  for (const bad of [
    { percentComplete: 101 },
    { percentComplete: -1 },
    { percentComplete: 12.5 },
    { budgetCents: -5 },
    { budgetCents: 1.5 },
    { actualCents: -1 },
    { start: 9, finish: 8 },
    { start: 1.5 },
  ]) {
    assert.throws(() => earnedValue([item(bad)], 15), RangeError, JSON.stringify(bad));
  }
});

test('earnedValue: generated projects', () => {
  const random = seeded(4711);
  for (let round = 0; round < 80; round += 1) {
    const items = Array.from({ length: pick(random, 1, 14) }, (_, k) => {
      const start = pick(random, 0, 40);
      return item({
        id: `w${k}`,
        budgetCents: pick(random, 0, 900_000),
        start,
        finish: start + pick(random, 0, 30),
        percentComplete: pick(random, 0, 100),
        actualCents: pick(random, 0, 900_000),
      });
    });
    const asOf = pick(random, 0, 70);
    const total = earnedValue(items, asOf);
    const parts = items.map((entry) => earnedValue([entry], asOf));
    for (const key of ['bacCents', 'pvCents', 'evCents', 'acCents']) {
      assert.equal(total[key], parts.reduce((sum, part) => sum + part[key], 0), `round ${round}: ${key} of the whole project`);
    }
    assert.equal(total.cvCents, total.evCents - total.acCents);
    assert.equal(total.svCents, total.evCents - total.pvCents);
    if (total.cpi !== null) assert.ok(Math.abs(total.cpi * total.acCents - total.evCents) <= 0.005 * total.acCents + 1e-6, `round ${round}: cpi ${total.cpi}`);
    if (total.spi !== null) assert.ok(Math.abs(total.spi * total.pvCents - total.evCents) <= 0.005 * total.pvCents + 1e-6, `round ${round}: spi ${total.spi}`);
    if (total.eacCents !== null) assert.ok(Math.abs(total.eacCents * total.evCents - total.bacCents * total.acCents) * 2 <= total.evCents, `round ${round}: eac ${total.eacCents}`);
    let previous = -1;
    for (let day = 0; day <= 75; day += 1) {
      const { pvCents } = earnedValue(items, day);
      assert.ok(pvCents >= previous && pvCents <= total.bacCents, `round ${round}: planned value on day ${day}`);
      previous = pvCents;
    }
  }
});

const workshop = JSON.parse(readFileSync(new URL('./fixtures/workshop.json', import.meta.url), 'utf8'));
const budget = JSON.parse(readFileSync(new URL('./fixtures/budget.json', import.meta.url), 'utf8'));

test('costBill: workshop shopping list (golden)', () => {
  const lines = workshop.expected.buyList.map(({ item, ordered }) => ({ item, quantity: ordered }));
  const bill = costBill(lines, workshop.prices);
  assert.deepEqual(bill, workshop.expected.bill, 'bill for the workshop shopping list');
  for (const [i, line] of bill.lines.entries()) {
    const { cents, per = 1 } = workshop.prices[line.item];
    const exact = (2n * BigInt(line.quantity) * BigInt(cents) + BigInt(per)) / (2n * BigInt(per));
    assert.equal(BigInt(line.totalCents), exact, `line ${i} (${line.item}): ${line.quantity} x ${cents}/${per} in cents`);
  }
  assert.equal(bill.totalCents, bill.lines.reduce((sum, line) => sum + line.totalCents, 0), 'bill total against its lines');
});

test('earnedValue: 36-item budget on five dates (golden)', () => {
  let previousPlanned = -1;
  for (const { day, report } of budget.expected) {
    assert.deepEqual(earnedValue(budget.items, day), report, `earned-value report for day ${day}`);
    assert.equal(report.cvCents, report.evCents - report.acCents, `day ${day}: cost variance`);
    assert.equal(report.svCents, report.evCents - report.pvCents, `day ${day}: schedule variance`);
    assert.ok(report.pvCents >= previousPlanned, `day ${day}: planned value against the previous date`);
    previousPlanned = report.pvCents;
  }
});
