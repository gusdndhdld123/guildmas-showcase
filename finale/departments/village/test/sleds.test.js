import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { packSleds } from '../src/sleds.js';

const sledsFixture = JSON.parse(readFileSync(new URL('./fixtures/sleds.json', import.meta.url), 'utf8'));

const crate = (id, weight, volume, fragile) => (fragile ? { id, weight, volume, fragile } : { id, weight, volume });

function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Properties every packing must have, whatever the loading rule. */
function checkPacking(items, sled, result, label) {
  const byId = new Map(items.map((item) => [item.id, item]));
  const seen = [...result.sleds.flatMap((s) => s.items), ...result.unplaceable];
  assert.deepEqual([...seen].sort(), [...byId.keys()].sort(), `${label}: item ids on the sleds plus unplaceable`);
  const maxFragile = sled.maxFragile ?? Infinity;
  for (const [k, loaded] of result.sleds.entries()) {
    const list = loaded.items.map((id) => byId.get(id));
    assert.ok(list.length > 0, `${label}: item count of sled ${k}`);
    assert.equal(loaded.weight, list.reduce((sum, item) => sum + item.weight, 0), `${label}: weight total of sled ${k}`);
    assert.equal(loaded.volume, list.reduce((sum, item) => sum + item.volume, 0), `${label}: volume total of sled ${k}`);
    assert.equal(loaded.fragile, list.filter((item) => item.fragile).length, `${label}: fragile count of sled ${k}`);
    assert.ok(loaded.weight <= sled.maxWeight && loaded.volume <= sled.maxVolume && loaded.fragile <= maxFragile, `${label}: totals of sled ${k} against the limits`);
    for (let i = 1; i < list.length; i += 1) {
      assert.ok(list[i - 1].weight >= list[i].weight, `${label}: weight order within sled ${k} at ${list[i].id}`);
    }
    // Sleds only fill up, so an item that opened sled k fits on no earlier sled even in its final state.
    if (k > 0) {
      for (let earlier = 0; earlier < k; earlier += 1) {
        const other = result.sleds[earlier];
        const first = list[0];
        const fits =
          other.weight + first.weight <= sled.maxWeight &&
          other.volume + first.volume <= sled.maxVolume &&
          other.fragile + (first.fragile ? 1 : 0) <= maxFragile;
        assert.ok(!fits, `${label}: ${first.id} first on sled ${k}, load of sled ${earlier}`);
      }
    }
  }
}

test('packSleds: six crates, two fragile', () => {
  const items = [crate('f', 2, 1), crate('d', 3, 3, true), crate('a', 6, 2), crate('e', 1, 1, true), crate('c', 4, 4), crate('b', 5, 5)];
  const result = packSleds(items, { maxWeight: 10, maxVolume: 10, maxFragile: 1 });
  assert.deepEqual(result, {
    sleds: [
      { items: ['a', 'c'], weight: 10, volume: 6, fragile: 0 },
      { items: ['b', 'd', 'f'], weight: 10, volume: 9, fragile: 1 },
      { items: ['e'], weight: 1, volume: 1, fragile: 1 },
    ],
    unplaceable: [],
  });
});

test('packSleds: fragile crates with caps of 2, 0 and none', () => {
  const items = ['p', 'q', 'r', 's', 't'].map((id, i) => crate(id, 5 - i, 1, true));
  items.push(crate('plain', 1, 1));
  const capped = packSleds(items, { maxWeight: 100, maxVolume: 100, maxFragile: 2 });
  assert.deepEqual(capped.sleds.map((s) => s.items), [['p', 'q', 'plain'], ['r', 's'], ['t']]);
  const none = packSleds(items, { maxWeight: 100, maxVolume: 100, maxFragile: 0 });
  assert.deepEqual(none, { sleds: [{ items: ['plain'], weight: 1, volume: 1, fragile: 0 }], unplaceable: ['p', 'q', 'r', 's', 't'] });
  const uncapped = packSleds(items, { maxWeight: 100, maxVolume: 100 });
  assert.equal(uncapped.sleds.length, 1, 'sled count with maxFragile omitted');
});

test('packSleds: oversized crates among normal ones', () => {
  const items = [crate('b', 11, 1), crate('B', 1, 11), crate('a', 5, 5), crate('c', 10, 10), crate('A', 2, 2)];
  const result = packSleds(items, { maxWeight: 10, maxVolume: 10 });
  assert.deepEqual(result.unplaceable, ['B', 'b']);
  assert.deepEqual(result.sleds.map((s) => s.items), [['c'], ['a', 'A']]);
  assert.deepEqual(packSleds([], { maxWeight: 1, maxVolume: 1 }), { sleds: [], unplaceable: [] });
});

test('packSleds: invalid capacities, sizes and ids', () => {
  const ok = { maxWeight: 10, maxVolume: 10 };
  const bad = [
    [[crate('a', 1, 1)], { maxWeight: 0, maxVolume: 10 }],
    [[crate('a', 1, 1)], { maxWeight: 10, maxVolume: 1.5 }],
    [[crate('a', 1, 1)], { maxWeight: 10, maxVolume: 10, maxFragile: -1 }],
    [[crate('a', -1, 1)], ok],
    [[crate('a', 1, 0.5)], ok],
    [[crate('a', 1, 1), crate('a', 2, 2)], ok],
  ];
  for (const [items, sled] of bad) {
    assert.throws(() => packSleds(items, sled), RangeError, JSON.stringify({ items, sled }));
  }
  assert.doesNotThrow(() => packSleds([crate('z', 0, 0)], ok), 'crate of weight 0 and volume 0');
});

test('packSleds: generated crate piles', () => {
  const random = seeded(31337);
  for (let round = 0; round < 60; round += 1) {
    const items = Array.from({ length: 5 + Math.floor(random() * 40) }, (_, i) =>
      crate(`c${i}`, Math.floor(random() * 30), Math.floor(random() * 30), random() < 0.3),
    );
    const sled = { maxWeight: 20 + Math.floor(random() * 20), maxVolume: 20 + Math.floor(random() * 20), ...(round % 3 ? { maxFragile: Math.floor(random() * 4) } : {}) };
    const snapshot = JSON.stringify(items);
    checkPacking(items, sled, packSleds(items, sled), `round ${round}`);
    assert.equal(JSON.stringify(items), snapshot, `round ${round}: input after packing`);
  }
});

test('packSleds: 72 crates onto 100 kg / 150 l sleds, 2 fragile each (golden)', () => {
  const { items, sled, expected } = sledsFixture;
  const result = packSleds(items, sled);
  assert.deepEqual(result, expected, 'packing of the 72 crates');
  assert.deepEqual(result.unplaceable, ['anvil', 'wardrobe']);
  checkPacking(items, sled, result, 'village sleds');
});
