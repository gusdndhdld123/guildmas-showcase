/**
 * Loading the toy sleds.
 */

const byCodeUnit = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function assertCount(value, what, minimum) {
  if (!Number.isSafeInteger(value) || value < minimum) {
    throw new RangeError(`${what} must be an integer >= ${minimum}, got ${value}`);
  }
}

/**
 * Packs items onto as few sleds as the first-fit-decreasing rule gives.
 *
 * An item is `{ id: string, weight: number, volume: number, fragile?: boolean }`
 * and a sled type is `{ maxWeight: number, maxVolume: number, maxFragile?: number }`
 * (`maxFragile` caps the number of fragile items per sled; absent means no cap).
 * Weights and volumes are non-negative integers, capacities positive integers.
 *
 * Items that can never fit on an empty sled (too heavy, too bulky, or fragile
 * while `maxFragile` is 0) are reported in `unplaceable`. The others are
 * taken in this order: weight descending, then volume descending, then id
 * ascending (code-unit order). Each goes on the first sled, in opening order,
 * where the weight total, the volume total and the fragile count all stay
 * within the limits; if none fits, a new sled is opened. Sled `items` list ids
 * in the order they were placed.
 *
 * @param {{ id: string, weight: number, volume: number, fragile?: boolean }[]} items
 * @param {{ maxWeight: number, maxVolume: number, maxFragile?: number }} sled
 * @returns {{
 *   sleds: { items: string[], weight: number, volume: number, fragile: number }[],
 *   unplaceable: string[],
 * }} `unplaceable` ids are sorted ascending (code-unit order)
 * @throws {RangeError} for invalid capacities, weights or volumes, or a duplicate item id
 */
export function packSleds(items, sled) {
  assertCount(sled.maxWeight, 'maxWeight', 1);
  assertCount(sled.maxVolume, 'maxVolume', 1);
  const maxFragile = sled.maxFragile ?? Infinity;
  if (sled.maxFragile !== undefined) assertCount(sled.maxFragile, 'maxFragile', 0);

  const seen = new Set();
  for (const item of items) {
    assertCount(item.weight, `weight of "${item.id}"`, 0);
    assertCount(item.volume, `volume of "${item.id}"`, 0);
    if (seen.has(item.id)) throw new RangeError(`duplicate item id "${item.id}"`);
    seen.add(item.id);
  }

  const fits = (item) =>
    item.weight <= sled.maxWeight && item.volume <= sled.maxVolume && !(item.fragile && maxFragile === 0);
  const unplaceable = items.filter((item) => !fits(item)).map((item) => item.id).sort(byCodeUnit);
  const queue = items
    .filter(fits)
    .sort((a, b) => b.weight - a.weight || b.volume - a.volume || byCodeUnit(a.id, b.id));

  const sleds = [];
  for (const item of queue) {
    const fragile = item.fragile ? 1 : 0;
    let target = sleds.find(
      (candidate) =>
        candidate.weight + item.weight <= sled.maxWeight &&
        candidate.volume + item.volume <= sled.maxVolume &&
        candidate.fragile + fragile <= maxFragile,
    );
    if (!target) {
      target = { items: [], weight: 0, volume: 0, fragile: 0 };
      sleds.push(target);
    }
    target.items.push(item.id);
    target.weight += item.weight;
    target.volume += item.volume;
    target.fragile += fragile;
  }
  return { sleds, unplaceable };
}
