import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareBoxes, fitsInBox, isHeavy, packGifts, paddedVolume } from '../src/packer.js';
import { createRng } from './support.js';

const box = (name, length, width, height, reinforced = false) => ({ name, length, width, height, reinforced });
const gift = (id, length, width, height, weight = 100, fragile = false) => ({
  id,
  length,
  width,
  height,
  weight,
  fragile,
});

test('fitsInBox: 50x100x200 gift in boxes of 50x100x200 and 49x100x200', () => {
  assert.equal(fitsInBox(gift('g', 50, 100, 200), box('b', 50, 100, 200)), true);
  assert.equal(fitsInBox(gift('g', 50, 100, 200), box('b', 49, 100, 200)), false);
});

test('fitsInBox: 100x200x50 gift in rotated boxes, and a 10x10x100 gift in a 90 mm cube', () => {
  assert.equal(fitsInBox(gift('g', 100, 200, 50), box('b', 210, 110, 60)), true);
  assert.equal(fitsInBox(gift('g', 100, 200, 50), box('b', 60, 110, 210)), true);
  assert.equal(fitsInBox(gift('g', 10, 10, 100), box('b', 90, 90, 90)), false);
});

test('fitsInBox: fragile 100 mm cube in boxes of 140 and 139 mm', () => {
  const fragile = gift('g', 100, 100, 100, 100, true);
  assert.equal(fitsInBox(fragile, box('b', 140, 140, 140)), true);
  assert.equal(fitsInBox(fragile, box('b', 139, 140, 140)), false);
  assert.equal(fitsInBox(gift('g', 100, 100, 100), box('b', 100, 100, 100)), true);
});

test('isHeavy: gifts of 5000 and 5001 g', () => {
  assert.equal(isHeavy(gift('g', 1, 1, 1, 5000)), false);
  assert.equal(isHeavy(gift('g', 1, 1, 1, 5001)), true);
});

test('paddedVolume: plain and fragile gifts', () => {
  assert.equal(paddedVolume(gift('g', 100, 100, 100)), 1_000_000);
  assert.equal(paddedVolume(gift('g', 100, 100, 100, 100, true)), 140 * 140 * 140);
  assert.equal(paddedVolume(gift('g', 10, 20, 30, 100, true)), 50 * 60 * 70);
});

test('compareBoxes: boxes of different and equal volume with names b, a, Zeta, alpha and same', () => {
  const small = box('b', 100, 100, 100);
  const big = box('a', 100, 100, 101);
  assert.ok(compareBoxes(small, big) < 0, 'compareBoxes(100x100x100 "b", 100x100x101 "a")');
  assert.ok(compareBoxes(big, small) > 0);
  assert.ok(compareBoxes(box('Zeta', 10, 10, 20), box('alpha', 20, 10, 10)) < 0, 'compareBoxes("Zeta", "alpha") with equal volumes');
  assert.equal(compareBoxes(box('same', 10, 10, 20), box('same', 20, 10, 10)), 0);
});

test('packGifts: 100 mm cube against four box types', () => {
  const boxTypes = [box('big', 400, 400, 400), box('flat', 500, 100, 100), box('snug', 110, 110, 110), box('tiny', 90, 90, 90)];
  const { packed, unpackable } = packGifts([gift('g1', 100, 100, 100)], boxTypes);
  assert.deepEqual(unpackable, []);
  assert.equal(packed[0].box.name, 'snug');
});

test('packGifts: 50 mm cube against two boxes of equal volume, in both list orders', () => {
  const alpha = box('alpha', 200, 100, 100);
  const zeta = box('Zeta', 100, 100, 200);
  const small = gift('g1', 50, 50, 50);
  assert.equal(packGifts([small], [alpha, zeta]).packed[0].box.name, 'Zeta');
  assert.equal(packGifts([small], [zeta, alpha]).packed[0].box.name, 'Zeta');
});

test('packGifts: 100 mm cube of 6000 g and of 5000 g against a plain and a reinforced box', () => {
  const boxTypes = [box('snug', 110, 110, 110), box('sturdy', 200, 200, 200, true)];
  assert.equal(packGifts([gift('g1', 100, 100, 100, 6000)], boxTypes).packed[0].box.name, 'sturdy');
  assert.equal(packGifts([gift('g1', 100, 100, 100, 5000)], boxTypes).packed[0].box.name, 'snug');
});

test('packGifts: five gifts of varying size and weight against two box types', () => {
  const boxTypes = [box('small', 120, 120, 120), box('sturdy', 100, 100, 300, true)];
  const gifts = [
    gift('a', 100, 100, 100),
    gift('b', 400, 400, 400),
    gift('c', 110, 110, 110, 9000),
    gift('d', 90, 90, 90, 100, true),
    gift('e', 100, 100, 250, 6000),
  ];
  const { packed, unpackable } = packGifts(gifts, boxTypes);
  assert.deepEqual(
    packed.map((entry) => [entry.id, entry.box.name, entry.padding]),
    [
      ['a', 'small', 0],
      ['e', 'sturdy', 0],
    ],
  );
  assert.deepEqual(unpackable, [
    { id: 'b', reason: 'too-large' },
    { id: 'c', reason: 'needs-reinforced' },
    { id: 'd', reason: 'too-large' },
  ]);
});

test('packGifts: fragile 100 mm cube in a 200 mm cube box', () => {
  const boxTypes = [box('cube', 200, 200, 200)];
  const { packed } = packGifts([gift('g1', 100, 100, 100, 100, true)], boxTypes);
  assert.equal(packed[0].padding, 20);
  assert.deepEqual(packed[0].box, boxTypes[0]);
  packed[0].box.name = 'changed';
  assert.equal(boxTypes[0].name, 'cube');
});

test('packGifts: three box types and two gifts, inputs inspected afterwards', () => {
  const boxTypes = [box('big', 300, 300, 300), box('small', 120, 120, 120), box('mid', 200, 200, 200)];
  const gifts = [gift('g2', 100, 100, 100), gift('g1', 150, 150, 150)];
  const boxesBefore = structuredClone(boxTypes);
  const giftsBefore = structuredClone(gifts);
  packGifts(gifts, boxTypes);
  assert.deepEqual(boxTypes, boxesBefore);
  assert.deepEqual(gifts, giftsBefore);
});

test('packGifts: 400 generated gifts against a nine-box catalog (generated)', () => {
  const rng = createRng(97531);
  const catalog = [
    box('Tiny', 60, 40, 30),
    box('tiny-b', 40, 60, 30),
    box('Postcard', 160, 110, 12),
    box('Shoe', 350, 200, 120),
    box('shoe', 120, 350, 200),
    box('Medium', 450, 350, 250),
    box('Large', 800, 600, 400),
    box('Crate', 1000, 700, 700, true),
    box('Long', 1500, 120, 120, true),
  ];
  const catalogBefore = structuredClone(catalog);
  const permutations = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  const fitsAnyway = (g, b) => {
    const margin = g.fragile ? 40 : 0;
    const need = [g.length, g.width, g.height];
    const have = [b.length, b.width, b.height];
    return permutations.some((order) => order.every((from, to) => need[from] + margin <= have[to]));
  };
  const size = () => rng.pick([rng.int(5, 9), rng.int(10, 99), rng.int(100, 999), rng.int(1000, 1200)]);
  const gifts = Array.from({ length: 400 }, (_, i) => gift(`g${i}`, size(), size(), size(), rng.int(20, 9000), rng.chance(0.25)));

  const { packed, unpackable } = packGifts(gifts, catalog);
  assert.deepEqual(catalog, catalogBefore, 'box type catalog after packGifts');
  assert.equal(packed.length + unpackable.length, gifts.length);
  const byId = new Map([...packed.map((p) => [p.id, p]), ...unpackable.map((u) => [u.id, u])]);
  for (const g of gifts) {
    const fitting = catalog.filter((b) => fitsAnyway(g, b));
    const usable = g.weight > 5000 ? fitting.filter((b) => b.reinforced) : fitting;
    const result = byId.get(g.id);
    if (usable.length === 0) {
      const reason = fitting.length === 0 ? 'too-large' : 'needs-reinforced';
      assert.deepEqual(result, { id: g.id, reason }, `expected a rejection for ${JSON.stringify(g)}`);
      continue;
    }
    const smallest = usable.reduce((best, b) => {
      const volume = (x) => x.length * x.width * x.height;
      if (volume(b) !== volume(best)) return volume(b) < volume(best) ? b : best;
      return b.name < best.name ? b : best;
    });
    assert.equal(result.box?.name, smallest.name, `expected box ${smallest.name} for ${JSON.stringify(g)}`);
    assert.equal(result.padding, g.fragile ? 20 : 0);
  }
});
