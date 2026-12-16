/** Ribbon, in mm, set aside for the bow. */
export const BOW_MM = 250;

function assertPositiveInteger(name, value) {
  if (!Number.isInteger(value) || value <= 0) {
    throw new RangeError(`${name} must be a positive integer, got ${value}`);
  }
}

function assertSpool(spool) {
  assertPositiveInteger('spool.length', spool.length);
  if (!Number.isInteger(spool.cutWaste) || spool.cutWaste < 0) {
    throw new RangeError(`spool.cutWaste must be a non-negative integer, got ${spool.cutWaste}`);
  }
}

/**
 * Ribbon needed to cross-wrap a box: one band around length and height,
 * one around width and height, plus the bow.
 *
 * @param {{ length: number, width: number, height: number }} box Millimetres.
 * @param {{ bow?: boolean }} [options] `bow` defaults to true.
 * @returns {number} Millimetres.
 * @throws {RangeError} If a dimension is not a positive integer.
 */
export function ribbonLength(box, { bow = true } = {}) {
  for (const name of ['length', 'width', 'height']) assertPositiveInteger(name, box[name]);
  return 2 * box.length + 2 * box.width + 4 * box.height + (bow ? BOW_MM : 0);
}

function spoolWithRoom(spools, cost, spoolLength) {
  let target = spools.find((candidate) => candidate.remaining >= cost);
  if (!target) {
    target = { remaining: spoolLength };
    spools.push(target);
  }
  return target;
}

/**
 * @typedef {object} SpoolPlan
 * @property {number} count Number of spools used.
 * @property {{ pieces: number[], remaining: number }[]} spools
 *   `pieces` are indices into the input, in cutting order; `remaining` is the mm left on the spool.
 */

/**
 * Cuts ribbon pieces from spools with first-fit decreasing.
 * Every piece uses up its own length plus `cutWaste` of ribbon.
 *
 * @param {number[]} lengths Piece lengths in mm.
 * @param {{ length: number, cutWaste: number }} spool Spool length and waste per cut, in mm.
 * @returns {SpoolPlan}
 * @throws {RangeError} On invalid numbers, or when a piece cannot be cut from an empty spool.
 */
export function spoolsNeeded(lengths, spool) {
  assertSpool(spool);
  lengths.forEach((length, index) => assertPositiveInteger(`lengths[${index}]`, length));

  const order = lengths
    .map((_, index) => index)
    .sort((a, b) => lengths[b] - lengths[a] || a - b);

  const spools = [];
  for (const index of order) {
    const cost = lengths[index] + spool.cutWaste;
    if (cost > spool.length) {
      throw new RangeError(`piece ${index} needs ${cost} mm including waste but a spool holds ${spool.length} mm`);
    }
    const target = spoolWithRoom(spools, cost, spool.length);
    (target.pieces ??= []).push(index);
    target.remaining -= cost;
  }
  return { count: spools.length, spools };
}

/**
 * @typedef {object} OrderRibbon
 * @property {string} id
 * @property {number[]} pieces Piece lengths in mm.
 */

/**
 * Plans ribbon spools for several orders so that an order's pieces stay together on one spool
 * whenever its total (pieces plus cut waste) fits on a spool.
 *
 * Whole orders are placed first, largest total first (ties: input order), each on the first spool
 * with room. Orders whose total exceeds a spool are split afterwards, in input order: their pieces
 * go longest first (ties: lower index first) onto the first spool with room, including spools
 * opened for other orders.
 *
 * @param {OrderRibbon[]} orders Orders without pieces are ignored.
 * @param {{ length: number, cutWaste: number }} spool Millimetres.
 * @returns {{ count: number, spools: { remaining: number, cuts: { order: string, piece: number }[] }[] }}
 *   `cuts` list the order id and the piece index within that order, in cutting order.
 * @throws {RangeError} On invalid numbers, or when a piece cannot be cut from an empty spool.
 */
export function planOrderSpools(orders, spool) {
  assertSpool(spool);
  const entries = orders
    .map((order, index) => {
      order.pieces.forEach((length, piece) => assertPositiveInteger(`orders[${index}].pieces[${piece}]`, length));
      const costs = order.pieces.map((length) => length + spool.cutWaste);
      if (costs.some((cost) => cost > spool.length)) {
        throw new RangeError(`order ${order.id} has a piece longer than a spool`);
      }
      return { order, index, costs, total: costs.reduce((sum, cost) => sum + cost, 0) };
    })
    .filter((entry) => entry.costs.length > 0);

  const whole = entries
    .filter((entry) => entry.total <= spool.length)
    .sort((a, b) => b.total - a.total || a.index - b.index);
  const split = entries.filter((entry) => entry.total > spool.length);

  const spools = [];
  const cut = (target, entry, piece) => {
    (target.cuts ??= []).push({ order: entry.order.id, piece });
    target.remaining -= entry.costs[piece];
  };
  for (const entry of whole) {
    const target = spoolWithRoom(spools, entry.total, spool.length);
    entry.costs.forEach((_, piece) => cut(target, entry, piece));
  }
  for (const entry of split) {
    const pieces = entry.costs
      .map((_, piece) => piece)
      .sort((a, b) => entry.order.pieces[b] - entry.order.pieces[a] || a - b);
    for (const piece of pieces) cut(spoolWithRoom(spools, entry.costs[piece], spool.length), entry, piece);
  }
  return { count: spools.length, spools };
}
