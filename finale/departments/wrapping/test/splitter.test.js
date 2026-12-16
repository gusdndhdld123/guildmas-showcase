import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FILL_PERCENT, canHold, splitOrder } from '../src/splitter.js';
import { assertSameList, createRng, readJsonFixture } from './support.js';

const gift = (id, length, width, height, weight = 100, fragile = false) => ({ id, length, width, height, weight, fragile });
const plain = (name, length, width, height) => ({ name, length, width, height, reinforced: false });
const strong = (name, length, width, height) => ({ name, length, width, height, reinforced: true });

test('canHold: gifts of 90x10x10, 300x10x10 and 10x101x10 mm in a 100 mm cube', () => {
  const cube = plain('cube', 100, 100, 100);
  assert.equal(canHold([gift('a', 90, 10, 10)], cube), true);
  assert.equal(canHold([gift('a', 300, 10, 10)], cube), false, 'gift 300x10x10 in a 100 mm cube');
  assert.equal(canHold([gift('a', 10, 10, 10), gift('b', 10, 101, 10)], cube), false, 'gifts 10x10x10 and 10x101x10 in a 100 mm cube');
});

test('canHold: gift sets around 75 percent of a 100 mm cube, plain and fragile', () => {
  assert.equal(FILL_PERCENT, 75);
  const cube = plain('cube', 100, 100, 100);
  const half = gift('half', 100, 100, 50);
  const quarter = gift('quarter', 100, 50, 50);
  assert.equal(canHold([half, quarter], cube), true, 'gifts of 500000 and 250000 mm3 in a 100 mm cube');
  assert.equal(canHold([half, quarter, gift('speck', 1, 1, 1)], cube), false, 'the same gifts plus a 1x1x1 gift');
  const fragile = gift('f', 50, 50, 50, 100, true);
  assert.equal(canHold([fragile], cube), true, 'fragile 50 mm cube in a 100 mm cube');
  assert.equal(canHold([fragile, gift('g', 10, 10, 10, 100, true)], cube), false, 'fragile gifts of 50 mm and 10 mm in a 100 mm cube');
});

test('canHold: loads of 5000 and 5001 g and a heavy gift in plain and reinforced boxes', () => {
  const box = plain('box', 100, 100, 100);
  const reinforced = strong('box', 100, 100, 100);
  const light = [gift('a', 10, 10, 10, 3000), gift('b', 10, 10, 10, 2000)];
  assert.equal(canHold(light, box), true, 'gifts of 3000 g and 2000 g in a plain box');
  assert.equal(canHold([...light, gift('c', 10, 10, 10, 1)], box), false, 'the same gifts plus a 1 g gift in a plain box');
  assert.equal(canHold([...light, gift('c', 10, 10, 10, 1)], reinforced), true);
  assert.equal(canHold([gift('heavy', 10, 10, 10, 5001)], box), false);
  assert.equal(canHold([gift('heavy', 10, 10, 10, 5001)], reinforced), true);
});

test('splitOrder: gifts of 100x100x50 (twice), 100x50x50 and 50 mm cube in one 100 mm cube box type', () => {
  const crate = plain('crate', 100, 100, 100);
  const gifts = [gift('d', 50, 50, 50), gift('b', 100, 100, 50), gift('a', 100, 100, 50), gift('c', 100, 50, 50)];
  const { boxes, unpackable } = splitOrder(gifts, [crate]);
  assert.deepEqual(unpackable, []);
  assert.deepEqual(
    boxes.map(({ box, gifts: ids }) => ({ box: box.name, ids })),
    [
      { box: 'crate', ids: ['b', 'c'] },
      { box: 'crate', ids: ['a', 'd'] },
    ],
  );
});

test('splitOrder: 90 mm cubes with 100 mm and 200 mm box types', () => {
  const small = plain('small', 100, 100, 100);
  const big = plain('big', 200, 200, 200);
  const single = splitOrder([gift('a', 90, 90, 90)], [big, small]);
  assert.deepEqual(single.boxes, [{ box: small, gifts: ['a'] }]);
  const pair = splitOrder([gift('a', 90, 90, 90), gift('b', 90, 90, 90)], [small, big]);
  assert.deepEqual(pair.boxes, [{ box: big, gifts: ['a', 'b'] }], 'two 90 mm cubes with 100 mm and 200 mm box types');
  const twins = splitOrder([gift('a', 10, 10, 10)], [plain('b', 100, 100, 100), plain('B', 100, 100, 100)]);
  assert.equal(twins.boxes[0].box.name, 'B', 'one 10 mm cube with boxes b and B of equal volume');
});

test('splitOrder: heavy, oversized and fragile gifts with two plain box types', () => {
  const types = [plain('small', 100, 100, 100), plain('big', 200, 200, 200)];
  const gifts = [gift('heavy', 50, 50, 50, 6000), gift('normal', 30, 30, 30), gift('huge', 500, 500, 500), gift('wide', 155, 10, 10, 100, true)];
  const { boxes, unpackable } = splitOrder(gifts, types);
  assert.deepEqual(unpackable, [
    { id: 'heavy', reason: 'needs-reinforced' },
    { id: 'huge', reason: 'too-large' },
  ]);
  assert.deepEqual(
    boxes.map(({ box, gifts: ids }) => ({ box: box.name, ids })),
    [{ box: 'big', ids: ['wide', 'normal'] }],
  );
});

test('splitOrder: no gifts, and one 500 mm cube', () => {
  const types = [plain('small', 100, 100, 100)];
  assert.deepEqual(splitOrder([], types), { boxes: [], unpackable: [] });
  assert.deepEqual(splitOrder([gift('huge', 500, 500, 500)], types), { boxes: [], unpackable: [{ id: 'huge', reason: 'too-large' }] });
});

test('splitOrder: 6000 g gift and a light gift with a plain and a reinforced box', () => {
  const types = [plain('plain', 100, 100, 100), strong('strong', 150, 150, 150)];
  const { boxes } = splitOrder([gift('light', 30, 30, 30), gift('heavy', 40, 40, 40, 6000)], types);
  assert.deepEqual(
    boxes.map(({ box, gifts: ids }) => ({ box: box.name, ids })),
    [{ box: 'strong', ids: ['heavy', 'light'] }],
  );
});

test('splitOrder: frozen inputs and a result box that is then renamed', () => {
  const types = Object.freeze([Object.freeze(plain('small', 100, 100, 100))]);
  const gifts = Object.freeze([Object.freeze(gift('a', 10, 10, 10)), Object.freeze(gift('b', 20, 20, 20))]);
  const { boxes } = splitOrder(gifts, types);
  assert.notEqual(boxes[0].box, types[0], 'result box compared with the input box type');
  boxes[0].box.name = 'changed';
  assert.equal(types[0].name, 'small');
});

test('splitOrder: 60 generated orders against a four-box catalog (generated)', () => {
  const rng = createRng(31);
  const types = [plain('s', 120, 80, 60), plain('m', 250, 150, 100), strong('l', 400, 300, 200), strong('L', 300, 400, 200)];
  const fits = (g, box) => {
    const margin = g.fragile ? 40 : 0;
    const need = [g.length, g.width, g.height].sort((x, y) => x - y);
    const have = [box.length, box.width, box.height].sort((x, y) => x - y);
    return need.every((size, i) => size + margin <= have[i]);
  };
  const holds = (group, box) => {
    const volume = group.reduce((sum, g) => sum + (g.length + (g.fragile ? 40 : 0)) * (g.width + (g.fragile ? 40 : 0)) * (g.height + (g.fragile ? 40 : 0)), 0);
    const weight = group.reduce((sum, g) => sum + g.weight, 0);
    return (
      group.every((g) => fits(g, box)) &&
      volume * 4 <= box.length * box.width * box.height * 3 &&
      (box.reinforced || (weight <= 5000 && group.every((g) => g.weight <= 5000)))
    );
  };
  for (let round = 0; round < 60; round += 1) {
    const gifts = Array.from({ length: rng.int(1, 25) }, (_, i) =>
      gift(`g${i}`, rng.int(10, 450), rng.int(10, 250), rng.int(10, 150), rng.chance(0.1) ? rng.int(5001, 8000) : rng.int(20, 1800), rng.chance(0.3)),
    );
    const byId = new Map(gifts.map((g) => [g.id, g]));
    const { boxes, unpackable } = splitOrder(gifts, types);
    const seen = [...boxes.flatMap((b) => b.gifts), ...unpackable.map((u) => u.id)];
    assert.deepEqual([...seen].sort(), gifts.map((g) => g.id).sort(), `round ${round}: gift ids in boxes and unpackable`);
    for (const { box, gifts: ids } of boxes) {
      const group = ids.map((id) => byId.get(id));
      assert.ok(holds(group, box), `round ${round}: box ${box.name} with gifts ${ids.join(',')}`);
      const smaller = types.filter((t) => t.length * t.width * t.height < box.length * box.width * box.height && holds(group, t));
      assert.deepEqual(smaller, [], `round ${round}: smaller box types than ${box.name} that also hold ${ids.join(',')}`);
    }
    for (const { id } of unpackable) {
      assert.ok(!types.some((t) => holds([byId.get(id)], t)), `round ${round}: ${id} listed as unpackable`);
    }
    assert.deepEqual(
      unpackable.map((u) => u.id),
      gifts.filter((g) => unpackable.some((u) => u.id === g.id)).map((g) => g.id),
      'order of unpackable ids',
    );
  }
});

test('splitOrder: nine generated orders (golden)', () => {
  const { boxTypes, orders, expected } = readJsonFixture('split.golden.json');
  assert.equal(orders.length, expected.length);
  orders.forEach((order, i) => {
    const result = splitOrder(order.gifts, boxTypes);
    assertSameList(result.boxes, expected[i].boxes, `${order.recipient} boxes`);
    assertSameList(result.unpackable, expected[i].unpackable, `${order.recipient} unpackable`);
  });
});
