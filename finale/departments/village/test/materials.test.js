import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GraphError } from '../src/graph.js';
import { buyList, explode } from '../src/materials.js';

const RECIPES = {
  'toy-train': { needs: { wheel: 4, 'train-body': 1 } },
  'toy-car': { needs: { wheel: 4, 'car-body': 1 } },
  wheel: { makes: 6, needs: { rubber: 1, 'axle-pin': 2 } },
  'train-body': { needs: { plank: 3, paint: 1 } },
  'car-body': { makes: 2, needs: { plank: 2, paint: 1 } },
};

function deepFreeze(value) {
  for (const inner of Object.values(value)) {
    if (typeof inner === 'object' && inner !== null) deepFreeze(inner);
  }
  return Object.freeze(value);
}

const line = (item, demand, batches, produced, surplus) => ({ item, demand, batches, produced, surplus });

test('explode: 13 wheels', () => {
  assert.deepEqual(explode(RECIPES, { wheel: 13 }), {
    items: [line('wheel', 13, 3, 18, 5)],
    raw: [
      { item: 'axle-pin', quantity: 6 },
      { item: 'rubber', quantity: 3 },
    ],
  });
});

test('explode: toy trains and cars sharing wheels', () => {
  assert.deepEqual(explode(RECIPES, { 'toy-train': 5, 'toy-car': 2 }), {
    items: [
      line('car-body', 2, 1, 2, 0),
      line('toy-car', 2, 2, 2, 0),
      line('toy-train', 5, 5, 5, 0),
      line('train-body', 5, 5, 5, 0),
      line('wheel', 28, 5, 30, 2),
    ],
    raw: [
      { item: 'axle-pin', quantity: 10 },
      { item: 'paint', quantity: 6 },
      { item: 'plank', quantity: 17 },
      { item: 'rubber', quantity: 5 },
    ],
  });
});

test('explode: item ordered directly and used by another product', () => {
  assert.deepEqual(explode(RECIPES, { 'toy-car': 1, wheel: 3 }), {
    items: [line('car-body', 1, 1, 2, 1), line('toy-car', 1, 1, 1, 0), line('wheel', 7, 2, 12, 5)],
    raw: [
      { item: 'axle-pin', quantity: 4 },
      { item: 'paint', quantity: 1 },
      { item: 'plank', quantity: 2 },
      { item: 'rubber', quantity: 2 },
    ],
  });
});

test('explode: frozen recipes and orders', () => {
  const recipes = deepFreeze(structuredClone(RECIPES));
  const orders = deepFreeze({ 'toy-train': 5, wheel: 1 });
  const first = explode(recipes, orders);
  assert.deepEqual(explode(recipes, orders), first);
  assert.deepEqual(recipes, RECIPES);
});

test('explode: item names with capital letters', () => {
  const recipes = { bell: { needs: { brass: 2, 'Zinc-alloy': 1 } } };
  assert.deepEqual(explode(recipes, { bell: 3 }), {
    items: [line('bell', 3, 3, 3, 0)],
    raw: [
      { item: 'Zinc-alloy', quantity: 3 },
      { item: 'brass', quantity: 6 },
    ],
  });
});

test('explode: recipe cycles reachable and unreachable from the orders', () => {
  const recipes = { gingerbread: { needs: { icing: 1 } }, icing: { needs: { gingerbread: 1 } } };
  assert.throws(
    () => explode(recipes, { gingerbread: 1 }),
    (error) => {
      assert.ok(error instanceof GraphError);
      assert.equal(error.code, 'CYCLE');
      assert.deepEqual(error.cycle, ['gingerbread', 'icing', 'gingerbread']);
      return true;
    },
  );
  assert.deepEqual(explode(recipes, { sugar: 2 }), { items: [], raw: [{ item: 'sugar', quantity: 2 }] });
});

test('explode: invalid orders, batch sizes and ingredient quantities', () => {
  const bad = [0, -1, 2.5, '3', Number.NaN];
  for (const quantity of bad) {
    assert.throws(() => explode(RECIPES, { wheel: quantity }), RangeError, `order ${String(quantity)}`);
    assert.throws(
      () => explode({ box: { needs: { nail: quantity } } }, { box: 1 }),
      RangeError,
      `need ${String(quantity)}`,
    );
    assert.throws(
      () => explode({ box: { makes: quantity, needs: { nail: 1 } } }, { box: 1 }),
      RangeError,
      `makes ${String(quantity)}`,
    );
  }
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

test('explode: demand equal to a multiple of the batch size', () => {
  assert.deepEqual(explode(RECIPES, { wheel: 12 }), {
    items: [line('wheel', 12, 2, 12, 0)],
    raw: [
      { item: 'axle-pin', quantity: 4 },
      { item: 'rubber', quantity: 2 },
    ],
  });
});

test('explode: multi-level chain', () => {
  const recipes = {
    sleigh: { needs: { runner: 2, seat: 1 } },
    runner: { makes: 3, needs: { 'steel-bar': 2 } },
    'steel-bar': { makes: 4, needs: { ore: 5 } },
    seat: { needs: { plank: 4 } },
  };
  assert.deepEqual(explode(recipes, { sleigh: 4 }), {
    items: [line('runner', 8, 3, 9, 1), line('seat', 4, 4, 4, 0), line('sleigh', 4, 4, 4, 0), line('steel-bar', 6, 2, 8, 2)],
    raw: [
      { item: 'ore', quantity: 10 },
      { item: 'plank', quantity: 16 },
    ],
  });
});

/** Random acyclic recipe book: item k only needs items with a higher number or raw materials. */
function randomBook(random) {
  const recipes = {};
  const crafted = 14;
  for (let k = 0; k < crafted; k += 1) {
    const needs = {};
    for (let n = pick(random, 1, 3); n > 0; n -= 1) {
      const ingredient = random() < 0.35 || k === crafted - 1 ? `raw-${pick(random, 0, 5)}` : `item-${pick(random, k + 1, crafted - 1)}`;
      needs[ingredient] = pick(random, 1, 6);
    }
    recipes[`item-${k}`] = { makes: pick(random, 1, 7), needs };
  }
  const orders = {};
  for (let n = pick(random, 1, 4); n > 0; n -= 1) orders[`item-${pick(random, 0, crafted - 1)}`] = pick(random, 1, 40);
  if (random() < 0.5) orders['raw-1'] = pick(random, 1, 9);
  return { recipes, orders };
}

test('explode: generated recipe books', () => {
  const random = seeded(8675309);
  for (let round = 0; round < 60; round += 1) {
    const { recipes, orders } = randomBook(random);
    const result = explode(deepFreeze(structuredClone(recipes)), deepFreeze({ ...orders }));
    const batchesOf = new Map(result.items.map((entry) => [entry.item, entry.batches]));
    const consumed = (item) =>
      Object.entries(recipes).reduce(
        (sum, [parent, recipe]) => sum + (recipe.needs[item] ?? 0) * (batchesOf.get(parent) ?? 0),
        orders[item] ?? 0,
      );
    for (const entry of result.items) {
      const makes = recipes[entry.item].makes;
      assert.equal(entry.demand, consumed(entry.item), `round ${round}: demand for ${entry.item}`);
      assert.equal(entry.produced, entry.batches * makes, `round ${round}: produced ${entry.item}`);
      assert.ok(entry.produced >= entry.demand && (entry.batches - 1) * makes < entry.demand, `round ${round}: batches of ${entry.item} for demand ${entry.demand}`);
      assert.equal(entry.surplus, entry.produced - entry.demand);
    }
    for (const entry of result.raw) {
      assert.equal(entry.quantity, consumed(entry.item), `round ${round}: raw ${entry.item}`);
    }
    const names = [...result.items, ...result.raw].map(({ item }) => item);
    assert.equal(new Set(names).size, names.length, `round ${round}: item names in the result`);

    const reorderedRecipes = Object.fromEntries(Object.entries(recipes).reverse().map(([name, recipe]) => [name, { ...recipe, needs: Object.fromEntries(Object.entries(recipe.needs).reverse()) }]));
    const reorderedOrders = Object.fromEntries(Object.entries(orders).reverse());
    assert.deepEqual(explode(reorderedRecipes, reorderedOrders), result, `round ${round}: same recipes and orders with keys reordered`);
  }
});

test('buyList: no stock, no pack sizes', () => {
  const raw = [
    { item: 'plank', quantity: 17 },
    { item: 'rubber', quantity: 5 },
  ];
  assert.deepEqual(buyList(raw, {}), [
    { item: 'plank', needed: 17, fromStock: 0, toBuy: 17, packs: 17, ordered: 17, leftover: 0 },
    { item: 'rubber', needed: 5, fromStock: 0, toBuy: 5, packs: 5, ordered: 5, leftover: 0 },
  ]);
});

test('buyList: stock below, equal to and above the need', () => {
  const raw = [
    { item: 'plank', quantity: 17 },
    { item: 'nail', quantity: 5 },
    { item: 'glue', quantity: 9 },
  ];
  assert.deepEqual(buyList(raw, { plank: 20, nail: 2 }), [
    { item: 'plank', needed: 17, fromStock: 17, toBuy: 0, packs: 0, ordered: 0, leftover: 0 },
    { item: 'nail', needed: 5, fromStock: 2, toBuy: 3, packs: 3, ordered: 3, leftover: 0 },
    { item: 'glue', needed: 9, fromStock: 0, toBuy: 9, packs: 9, ordered: 9, leftover: 0 },
  ]);
});

test('buyList: stock and pack sizes together', () => {
  const raw = [{ item: 'bolt', quantity: 10 }];
  const packs = { bolt: 6 };
  assert.deepEqual(buyList(raw, { bolt: 4 }, packs), [
    { item: 'bolt', needed: 10, fromStock: 4, toBuy: 6, packs: 1, ordered: 6, leftover: 0 },
  ]);
  assert.deepEqual(buyList(raw, { bolt: 3 }, packs), [
    { item: 'bolt', needed: 10, fromStock: 3, toBuy: 7, packs: 2, ordered: 12, leftover: 5 },
  ]);
  assert.deepEqual(buyList(raw, {}, packs), [
    { item: 'bolt', needed: 10, fromStock: 0, toBuy: 10, packs: 2, ordered: 12, leftover: 2 },
  ]);
});

test('buyList: invalid stock and pack sizes', () => {
  const raw = [{ item: 'bolt', quantity: 10 }];
  for (const stock of [-1, 1.5, '3', Number.NaN]) {
    assert.throws(() => buyList(raw, { bolt: stock }), RangeError, `stock ${String(stock)}`);
  }
  assert.throws(() => buyList(raw, { ghost: -2 }), RangeError, 'stock entry for an item that is not on the list');
  for (const size of [0, -4, 2.5, '6']) {
    assert.throws(() => buyList(raw, {}, { bolt: size }), RangeError, `pack size ${String(size)}`);
  }
});

test('buyList: generated shopping lists', () => {
  const random = seeded(1999);
  for (let round = 0; round < 50; round += 1) {
    const raw = Array.from({ length: 12 }, (_, k) => ({ item: `part-${k}`, quantity: pick(random, 1, 400) }));
    const stock = {};
    const packs = {};
    for (const { item } of raw) {
      if (random() < 0.6) stock[item] = pick(random, 0, 450);
      if (random() < 0.6) packs[item] = pick(random, 1, 24);
    }
    const lines = buyList(deepFreeze(raw), deepFreeze(stock), deepFreeze(packs));
    assert.deepEqual(lines.map(({ item }) => item), raw.map(({ item }) => item));
    for (const entry of lines) {
      const have = stock[entry.item] ?? 0;
      const size = packs[entry.item] ?? 1;
      assert.equal(entry.fromStock + entry.toBuy, entry.needed, `round ${round}: ${entry.item} need split`);
      assert.equal(entry.fromStock, Math.min(have, entry.needed), `round ${round}: ${entry.item} stock used`);
      assert.equal(entry.ordered, entry.packs * size, `round ${round}: ${entry.item} ordered`);
      assert.ok(entry.leftover >= 0 && entry.leftover < size, `round ${round}: ${entry.item} leftover ${entry.leftover} for packs of ${size}`);
      assert.equal(entry.ordered - entry.toBuy, entry.leftover);
    }
  }
});

const workshop = JSON.parse(readFileSync(new URL('./fixtures/workshop.json', import.meta.url), 'utf8'));

test('explode and buyList: million-toy workshop order (golden)', () => {
  const result = explode(workshop.recipes, workshop.orders);
  assert.deepEqual(result, workshop.expected.explode, 'explode of the million-toy order');
  for (const entry of result.items) {
    assert.equal(entry.produced - entry.demand, entry.surplus, `surplus of ${entry.item}`);
    assert.ok(entry.surplus >= 0 && entry.surplus < (workshop.recipes[entry.item].makes ?? 1), `surplus of ${entry.item} against its batch size`);
  }
  const list = buyList(result.raw, workshop.stock, workshop.packs);
  assert.deepEqual(list, workshop.expected.buyList, 'buyList of the million-toy order');
  for (const line of list) {
    assert.ok(line.ordered >= line.toBuy && line.leftover >= 0, `${line.item}: ordered against toBuy and leftover`);
    assert.equal(line.fromStock + line.toBuy, line.needed, `${line.item}: fromStock + toBuy against needed`);
  }
});
