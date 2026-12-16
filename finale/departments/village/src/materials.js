import { topoSort } from './graph.js';

/**
 * Bill-of-materials explosion for the village workshops.
 *
 * A recipe book maps an item name to `{ makes?: number, needs?: Record<string, number> }`.
 * One batch of the recipe consumes `needs` and yields `makes` units (default 1).
 * An item without a recipe is a raw material.
 */

const byItem = (a, b) => (a.item < b.item ? -1 : a.item > b.item ? 1 : 0);
const compareNames = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function ceilDiv(numerator, denominator) {
  return Math.ceil(numerator / denominator);
}

function assertPositiveInteger(value, what) {
  if (!Number.isInteger(value) || value < 1) {
    throw new RangeError(`${what} must be a positive integer, got ${value}`);
  }
}

function ingredientsOf(recipes, item) {
  return Object.hasOwn(recipes, item) ? Object.keys(recipes[item].needs ?? {}).sort(compareNames) : [];
}

function reachableItems(recipes, orders) {
  const seen = new Set();
  const pending = Object.keys(orders);
  while (pending.length > 0) {
    const item = pending.pop();
    if (seen.has(item)) continue;
    seen.add(item);
    pending.push(...ingredientsOf(recipes, item));
  }
  return [...seen].sort(compareNames);
}

/**
 * Works out how much of everything the workshops must make and buy to fill
 * the orders.
 *
 * The demand for an item is its total over the whole recipe tree; it is made in
 * `ceil(demand / makes)` batches. Ingredients are consumed per whole batch and
 * a surplus is reported but not reused. Neither argument is modified.
 *
 * @param {Record<string, { makes?: number, needs?: Record<string, number> }>} recipes
 * @param {Record<string, number>} orders item name to positive integer quantity
 * @returns {{
 *   items: { item: string, demand: number, batches: number, produced: number, surplus: number }[],
 *   raw: { item: string, quantity: number }[],
 * }} `items` are the crafted items and `raw` the raw materials, both sorted by
 *   item name in code-unit order
 * @throws {RangeError} for a non-positive-integer order, `makes` or ingredient quantity
 * @throws {GraphError} CYCLE when reachable recipes depend on each other
 */
export function explode(recipes, orders) {
  const demand = new Map();
  for (const [item, quantity] of Object.entries(orders)) {
    assertPositiveInteger(quantity, `order for "${item}"`);
    demand.set(item, quantity);
  }

  const nodes = reachableItems(recipes, orders);
  for (const item of nodes) {
    if (!Object.hasOwn(recipes, item)) continue;
    assertPositiveInteger(recipes[item].makes ?? 1, `makes of "${item}"`);
    for (const [need, quantity] of Object.entries(recipes[item].needs ?? {})) {
      assertPositiveInteger(quantity, `quantity of "${need}" in "${item}"`);
    }
  }

  const parentsFirst = topoSort(nodes.map((item) => ({ id: item, deps: ingredientsOf(recipes, item) }))).reverse();
  const items = [];
  const raw = [];
  for (const item of parentsFirst) {
    const needed = demand.get(item);
    if (!Object.hasOwn(recipes, item)) {
      raw.push({ item, quantity: needed });
      continue;
    }
    const makes = recipes[item].makes ?? 1;
    const batches = ceilDiv(needed, makes);
    items.push({ item, demand: needed, batches, produced: batches * makes, surplus: batches * makes - needed });
    for (const [need, quantity] of Object.entries(recipes[item].needs ?? {})) {
      demand.set(need, (demand.get(need) ?? 0) + quantity * batches);
    }
  }

  return { items: items.sort(byItem), raw: raw.sort(byItem) };
}

/**
 * Turns a raw-material bill into a shopping list, using what is already in
 * the warehouse and buying in whole packs.
 *
 * Per line: `fromStock = min(quantity, stock)`, `toBuy = quantity - fromStock`,
 * `packs = ceil(toBuy / packSize)`, `ordered = packs * packSize` and
 * `leftover = ordered - toBuy`. Items without a pack size are bought singly
 * (pack size 1); items missing from `stock` have none in stock.
 *
 * @param {{ item: string, quantity: number }[]} raw for example `explode(...).raw`
 * @param {Record<string, number>} stock non-negative integers
 * @param {Record<string, number>} [packs] item name to positive integer pack size
 * @returns {{ item: string, needed: number, fromStock: number, toBuy: number, packs: number, ordered: number, leftover: number }[]}
 *   one line per input line, same order
 * @throws {RangeError} for a stock quantity that is not a non-negative integer or a pack size that is not a positive integer
 */
export function buyList(raw, stock, packs = {}) {
  for (const [item, quantity] of Object.entries(stock)) {
    if (!Number.isInteger(quantity) || quantity < 0) {
      throw new RangeError(`stock of "${item}" must be a non-negative integer, got ${quantity}`);
    }
  }
  for (const [item, size] of Object.entries(packs)) assertPositiveInteger(size, `pack size of "${item}"`);

  return raw.map(({ item, quantity: needed }) => {
    const fromStock = Math.min(needed, Object.hasOwn(stock, item) ? stock[item] : 0);
    const toBuy = needed - fromStock;
    const size = Object.hasOwn(packs, item) ? packs[item] : 1;
    const count = ceilDiv(toBuy, size);
    return { item, needed, fromStock, toBuy, packs: count, ordered: count * size, leftover: count * size - toBuy };
  });
}
