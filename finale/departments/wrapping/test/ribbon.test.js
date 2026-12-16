import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planOrderSpools, ribbonLength, spoolsNeeded } from '../src/ribbon.js';
import { assertSameList, createRng, readJsonFixture } from './support.js';

const cut = (order, piece) => ({ order, piece });

test('ribbonLength: 300x200x100 and 100x50x30 boxes with and without bow', () => {
  assert.equal(ribbonLength({ length: 300, width: 200, height: 100 }), 1650);
  assert.equal(ribbonLength({ length: 100, width: 50, height: 30 }), 670);
  assert.equal(ribbonLength({ length: 300, width: 200, height: 100 }, { bow: false }), 1400);
});

test('ribbonLength, spoolsNeeded and planOrderSpools: zero, fractional and negative numbers', () => {
  assert.throws(() => ribbonLength({ length: 0, width: 10, height: 10 }), RangeError);
  assert.throws(() => ribbonLength({ length: 10, width: 10.5, height: 10 }), RangeError);
  const spool = { length: 1000, cutWaste: 0 };
  assert.throws(() => spoolsNeeded([100, 0], spool), RangeError);
  assert.throws(() => spoolsNeeded([10.5], spool), RangeError);
  assert.throws(() => spoolsNeeded([100], { length: 0, cutWaste: 0 }), RangeError);
  assert.throws(() => spoolsNeeded([100], { length: 1000, cutWaste: -1 }), RangeError);
  assert.throws(() => planOrderSpools([{ id: 'a', pieces: [100, 0] }], spool), RangeError);
  assert.throws(() => planOrderSpools([{ id: 'a', pieces: [100] }], { length: 1000, cutWaste: 0.5 }), RangeError);
  assert.deepEqual(planOrderSpools([{ id: 'empty', pieces: [] }], spool), { count: 0, spools: [] });
});

test('spoolsNeeded: pieces 400, 300, 500 and 200 on a 1000 mm spool with 10 mm waste', () => {
  const plan = spoolsNeeded([400, 300, 500, 200], { length: 1000, cutWaste: 10 });
  assert.deepEqual(plan, {
    count: 2,
    spools: [
      { pieces: [2, 0], remaining: 80 },
      { pieces: [1, 3], remaining: 480 },
    ],
  });
});

test('spoolsNeeded: piece sets [500, 450], [950] and [500, 400] on a 1000 mm spool with 50 mm waste', () => {
  const spool = { length: 1000, cutWaste: 50 };
  assert.deepEqual(spoolsNeeded([500, 450], spool), {
    count: 2,
    spools: [
      { pieces: [0], remaining: 450 },
      { pieces: [1], remaining: 500 },
    ],
  });
  assert.deepEqual(spoolsNeeded([950], spool), { count: 1, spools: [{ pieces: [0], remaining: 0 }] });
  assert.deepEqual(
    spoolsNeeded([500, 400], spool),
    { count: 1, spools: [{ pieces: [0, 1], remaining: 0 }] },
    'pieces 500 and 400 with 50 mm waste on a 1000 mm spool',
  );
});

test('spoolsNeeded: pieces of 951 and 960 mm on a 1000 mm spool with 50 mm waste', () => {
  const spool = { length: 1000, cutWaste: 50 };
  assert.throws(() => spoolsNeeded([951], spool), RangeError);
  assert.throws(() => spoolsNeeded([200, 960], spool), RangeError);
});

test('spoolsNeeded: three equal pieces, no pieces and a frozen input', () => {
  assert.deepEqual(spoolsNeeded([300, 300, 300], { length: 1000, cutWaste: 0 }), {
    count: 1,
    spools: [{ pieces: [0, 1, 2], remaining: 100 }],
  });
  assert.deepEqual(spoolsNeeded([], { length: 1000, cutWaste: 5 }), { count: 0, spools: [] });
  const lengths = Object.freeze([300, 100, 200]);
  assert.doesNotThrow(() => spoolsNeeded(lengths, { length: 1000, cutWaste: 0 }));
  assert.deepEqual([...lengths], [300, 100, 200]);
});

test('planOrderSpools: orders A, B and C on a 1000 mm spool with 10 mm waste', () => {
  const orders = [
    { id: 'A', pieces: [100, 100] },
    { id: 'B', pieces: [300] },
    { id: 'C', pieces: [500, 100] },
  ];
  assert.deepEqual(planOrderSpools(orders, { length: 1000, cutWaste: 10 }), {
    count: 2,
    spools: [
      { remaining: 70, cuts: [cut('C', 0), cut('C', 1), cut('B', 0)] },
      { remaining: 780, cuts: [cut('A', 0), cut('A', 1)] },
    ],
  });
});

test('planOrderSpools: orders Q and P, and orders A and B, with 50 mm waste', () => {
  const orders = [
    { id: 'Q', pieces: [30] },
    { id: 'P', pieces: [400, 400] },
  ];
  assert.deepEqual(planOrderSpools(orders, { length: 1000, cutWaste: 50 }), {
    count: 1,
    spools: [{ remaining: 20, cuts: [cut('P', 0), cut('P', 1), cut('Q', 0)] }],
  });
  assert.deepEqual(
    planOrderSpools([{ id: 'A', pieces: [900] }, { id: 'B', pieces: [1] }], { length: 1000, cutWaste: 50 }),
    { count: 2, spools: [{ remaining: 50, cuts: [cut('A', 0)] }, { remaining: 949, cuts: [cut('B', 0)] }] },
    'orders A (900) and B (1) with 50 mm waste on a 1000 mm spool',
  );
});

test('planOrderSpools: orders S and W, and orders W and S, on a 1000 mm spool', () => {
  const orders = [
    { id: 'S', pieces: [500, 400, 300] },
    { id: 'W', pieces: [300, 300] },
  ];
  assert.deepEqual(planOrderSpools(orders, { length: 1000, cutWaste: 0 }), {
    count: 2,
    spools: [
      { remaining: 0, cuts: [cut('W', 0), cut('W', 1), cut('S', 1)] },
      { remaining: 200, cuts: [cut('S', 0), cut('S', 2)] },
    ],
  });
  assert.deepEqual(
    planOrderSpools([{ id: 'W', pieces: [400] }, { id: 'S', pieces: [500, 601] }], { length: 1000, cutWaste: 0 }),
    {
      count: 2,
      spools: [
        { remaining: 100, cuts: [cut('W', 0), cut('S', 0)] },
        { remaining: 399, cuts: [cut('S', 1)] },
      ],
    },
    'orders W (400) and S (500, 601) on a 1000 mm spool',
  );
});

test('spoolsNeeded: 40 generated piece lists on a 1000 mm spool (generated)', () => {
  const rng = createRng(31337);
  for (let round = 0; round < 40; round += 1) {
    const spool = { length: 1000, cutWaste: rng.int(0, 40) };
    const lengths = Array.from({ length: rng.int(1, 60) }, () => rng.int(20, 900));
    const { count, spools } = spoolsNeeded(lengths, spool);
    const seen = spools.flatMap((s) => s.pieces).sort((a, b) => a - b);
    assert.deepEqual(seen, lengths.map((_, i) => i), `round ${round}: piece indices in the plan`);
    let total = 0;
    for (const s of spools) {
      const cost = s.pieces.reduce((sum, i) => sum + lengths[i] + spool.cutWaste, 0);
      assert.equal(cost + s.remaining, spool.length, `round ${round}: used ribbon plus remaining on a ${spool.length} mm spool`);
      assert.ok(s.remaining >= 0, `round ${round}: remaining ${s.remaining}`);
      const sizes = s.pieces.map((i) => lengths[i]);
      assert.deepEqual(sizes, [...sizes].sort((a, b) => b - a), `round ${round}: piece lengths ${sizes.join(',')}`);
      total += cost;
    }
    assert.equal(count, spools.length);
    assert.ok(count >= Math.ceil(total / spool.length), `round ${round}: ${count} spools for ${total} mm of ribbon`);
  }
});

test('planOrderSpools: 40 generated order lists on a 1000 mm spool (generated)', () => {
  const rng = createRng(2718);
  for (let round = 0; round < 40; round += 1) {
    const spool = { length: 1000, cutWaste: rng.int(0, 30) };
    const orders = Array.from({ length: rng.int(1, 25) }, (_, i) => ({
      id: `o${i}`,
      pieces: Array.from({ length: rng.int(0, 6) }, () => rng.int(30, 600)),
    }));
    const before = structuredClone(orders);
    const { count, spools } = planOrderSpools(orders, spool);
    assert.deepEqual(orders, before, 'orders after planOrderSpools');
    assert.equal(count, spools.length);
    const placed = new Map();
    let total = 0;
    spools.forEach((s, spoolIndex) => {
      let used = 0;
      for (const { order, piece } of s.cuts) {
        const key = `${order}:${piece}`;
        assert.ok(!placed.has(key), `round ${round}: ${key} listed more than once`);
        placed.set(key, spoolIndex);
        used += orders.find((o) => o.id === order).pieces[piece] + spool.cutWaste;
      }
      assert.equal(used + s.remaining, spool.length, `round ${round}: spool ${spoolIndex} used ${used}, remaining ${s.remaining}`);
      assert.ok(s.remaining >= 0);
      total += used;
    });
    for (const order of orders) {
      const wanted = order.pieces.map((_, piece) => `${order.id}:${piece}`);
      assert.ok(wanted.every((key) => placed.has(key)), `round ${round}: pieces of ${order.id} in the plan`);
      const orderTotal = order.pieces.reduce((sum, length) => sum + length + spool.cutWaste, 0);
      if (orderTotal <= spool.length) {
        assert.equal(new Set(wanted.map((key) => placed.get(key))).size <= 1, true, `round ${round}: spools holding ${order.id}, total ${orderTotal}`);
      }
    }
    assert.ok(count >= Math.ceil(total / spool.length));
  }
});

test('planOrderSpools: 70 generated orders on a 6000 mm spool (golden)', () => {
  const rng = createRng(11);
  const lengths = [1200, 1450, 1650, 2200, 2450];
  const orders = Array.from({ length: 70 }, (_, i) => ({
    id: `o${i}`,
    pieces: Array.from({ length: rng.int(1, 5) }, () => rng.pick(lengths)),
  }));
  const plan = planOrderSpools(orders, { length: 6000, cutWaste: 25 });
  const expected = readJsonFixture('spools.golden.json');
  assert.equal(plan.count, expected.count);
  assertSameList(
    plan.spools.map((s) => [s.remaining, s.cuts.map((c) => `${c.order}:${c.piece}`).join(' ')]),
    expected.spools,
    'spools',
  );
});
