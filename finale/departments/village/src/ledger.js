/**
 * Money handling for the village budget. All amounts are integer cents.
 */

function roundDiv(numerator, denominator) {
  const magnitude = numerator < 0n ? -numerator : numerator;
  const rounded = (2n * magnitude + denominator) / (2n * denominator);
  return numerator < 0n ? -rounded : rounded;
}

/**
 * Splits `totalCents` between parties in proportion to `weights` so that the
 * shares are whole cents and add up to exactly `totalCents`.
 *
 * Each party first gets the whole cents of its exact proportional share. The
 * cents still unassigned go one each to the parties with the largest
 * fractional remainders; equal remainders go to the lower index first. A
 * party with weight 0 always gets 0. A negative total is the mirror image of
 * the positive one: every share is negated (and no share is `-0`).
 *
 * @param {number} totalCents safe integer, may be negative or 0
 * @param {number[]} weights non-empty, non-negative safe integers, at least one positive
 * @returns {number[]} one share per weight, same order
 * @throws {RangeError} for any argument that breaks the rules above
 */
export function allocate(totalCents, weights) {
  if (!Number.isSafeInteger(totalCents)) {
    throw new RangeError(`totalCents must be a safe integer, got ${totalCents}`);
  }
  if (!Array.isArray(weights) || weights.length === 0) {
    throw new RangeError('weights must be a non-empty array');
  }
  if (!weights.every((weight) => Number.isSafeInteger(weight) && weight >= 0)) {
    throw new RangeError('weights must be non-negative safe integers');
  }
  const weightSum = weights.reduce((sum, weight) => sum + BigInt(weight), 0n);
  if (weightSum === 0n) {
    throw new RangeError('at least one weight must be positive');
  }

  const total = BigInt(Math.abs(totalCents));
  const parts = weights.map((weight, index) => {
    const exact = total * BigInt(weight);
    return { index, share: exact / weightSum, remainder: exact % weightSum };
  });
  const leftover = Number(total - parts.reduce((sum, part) => sum + part.share, 0n));
  const byRemainder = [...parts].sort((a, b) =>
    a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1,
  );
  for (const part of byRemainder.slice(0, leftover)) part.share += 1n;

  const sign = totalCents < 0 ? -1 : 1;
  return parts.map((part) => sign * Number(part.share) + 0);
}

/**
 * Prices a list of raw-material quantities.
 *
 * A price is `{ cents, per? }`: `cents` for every `per` units (default 1). Each
 * line costs `quantity * cents / per` rounded to whole cents with halves
 * rounding up, and the bill total is the sum of the rounded lines.
 *
 * @param {{ item: string, quantity: number }[]} rawLines for example `explode(...).raw`
 * @param {Record<string, { cents: number, per?: number }>} prices
 * @returns {{ lines: { item: string, quantity: number, totalCents: number }[], totalCents: number }}
 *   lines keep the input order
 * @throws {RangeError} when an item has no price, or a price has a negative or
 *   non-integer `cents`, or a `per` that is not a positive integer
 */
export function costBill(rawLines, prices) {
  const lines = rawLines.map(({ item, quantity }) => {
    if (!Object.hasOwn(prices, item)) {
      throw new RangeError(`no price for "${item}"`);
    }
    const { cents, per = 1 } = prices[item];
    if (!Number.isSafeInteger(cents) || cents < 0 || !Number.isSafeInteger(per) || per < 1) {
      throw new RangeError(`invalid price for "${item}"`);
    }
    if (!Number.isSafeInteger(quantity) || quantity < 0) {
      throw new RangeError(`invalid quantity for "${item}": ${quantity}`);
    }
    return { item, quantity, totalCents: Number(roundDiv(BigInt(quantity) * BigInt(cents), BigInt(per))) };
  });
  return { lines, totalCents: lines.reduce((sum, line) => sum + line.totalCents, 0) };
}

function assertCents(value, what) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${what} must be a non-negative safe integer, got ${value}`);
  }
}

/**
 * Earned-value report for a set of budgeted work items.
 *
 * Each item is `{ id, budgetCents, start, finish, percentComplete, actualCents }`
 * where `start`/`finish` are the planned days (integers, `start <= finish`; a
 * milestone has `start === finish`) and `percentComplete` is an integer 0..100.
 *
 * Per item, planned value is the whole budget once `asOfDay >= finish`, zero
 * once `asOfDay <= start`, and in between the budget pro rata to the days
 * elapsed. Earned value is `budget * percentComplete / 100`. Both are rounded
 * to whole cents per item (halves away from zero) and then summed.
 *
 * Indices are rounded to two decimals, halves away from zero, from exact
 * ratios: `cpi = ev / ac`, `spi = ev / pv`. `eacCents = round(bac * ac / ev)` and
 * `etcCents = eacCents - acCents`. An index or estimate whose divisor is zero
 * is `null` (`eacCents`/`etcCents` need both `ev` and `ac` to be positive).
 *
 * @param {{ id: string, budgetCents: number, start: number, finish: number, percentComplete: number, actualCents: number }[]} items
 * @param {number} asOfDay integer
 * @returns {{
 *   bacCents: number, pvCents: number, evCents: number, acCents: number,
 *   cvCents: number, svCents: number, cpi: number | null, spi: number | null,
 *   eacCents: number | null, etcCents: number | null,
 * }}
 * @throws {RangeError} for an invalid `asOfDay` or item field
 */
export function earnedValue(items, asOfDay) {
  if (!Number.isSafeInteger(asOfDay)) throw new RangeError(`asOfDay must be an integer, got ${asOfDay}`);
  if (!Array.isArray(items)) throw new RangeError('items must be an array');
  let bac = 0n;
  let pv = 0n;
  let ev = 0n;
  let ac = 0n;
  for (const item of items) {
    const { id, budgetCents, start, finish, percentComplete, actualCents } = item;
    assertCents(budgetCents, `budgetCents of "${id}"`);
    assertCents(actualCents, `actualCents of "${id}"`);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(finish) || start > finish) {
      throw new RangeError(`invalid start/finish for "${id}": ${start}..${finish}`);
    }
    if (!Number.isInteger(percentComplete) || percentComplete < 0 || percentComplete > 100) {
      throw new RangeError(`percentComplete of "${id}" must be an integer 0..100, got ${percentComplete}`);
    }
    const budget = BigInt(budgetCents);
    bac += budget;
    ac += BigInt(actualCents);
    ev += roundDiv(budget * BigInt(percentComplete), 100n);
    if (asOfDay >= finish) pv += budget;
    else if (asOfDay > start) pv += roundDiv(budget * BigInt(asOfDay - start), BigInt(finish - start));
  }
  const index = (numerator, denominator) =>
    denominator === 0n ? null : Number(roundDiv(100n * numerator, denominator)) / 100;
  const eac = ev > 0n && ac > 0n ? roundDiv(bac * ac, ev) : null;
  return {
    bacCents: Number(bac),
    pvCents: Number(pv),
    evCents: Number(ev),
    acCents: Number(ac),
    cvCents: Number(ev - ac),
    svCents: Number(ev - pv),
    cpi: index(ev, ac),
    spi: index(ev, pv),
    eacCents: eac === null ? null : Number(eac),
    etcCents: eac === null ? null : Number(eac - ac),
  };
}
