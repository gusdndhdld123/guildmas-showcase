import { parseInstant } from './instants.js';

/** Score of a child with no (remaining) deeds. */
export const BASE_SCORE = 50;
/** Days after which a deed counts for half as much. */
export const DEFAULT_HALF_LIFE_DAYS = 90;
/** Maximum total (after decay) a single category can add to the score. */
export const DEFAULT_CAPS = Object.freeze({ chores: 30, kindness: 25, homework: 20 });

const DAY_MS = 86_400_000;

function requireInstant(timestamp) {
  const instant = parseInstant(timestamp);
  if (Number.isNaN(instant)) {
    throw new RangeError(`invalid timestamp: ${timestamp}`);
  }
  return instant;
}

function assertHalfLife(halfLifeDays) {
  if (!Number.isFinite(halfLifeDays) || halfLifeDays <= 0) {
    throw new RangeError('halfLifeDays must be a positive finite number');
  }
}

/**
 * Rounds to 2 decimals; halves go toward positive infinity.
 * Never returns negative zero.
 *
 * @param {number} value
 * @returns {number}
 */
export function roundHalfUp(value) {
  return Math.round(value * 100) / 100 + 0;
}

/**
 * Fraction of a deed's points that remains after `days`: 1 at day 0, 0.5 after
 * one half-life, 0.25 after two, and so on.
 *
 * @param {number} days
 * @param {number} halfLifeDays
 * @returns {number}
 * @throws {RangeError} when `halfLifeDays` is not a positive finite number
 */
export function decayWeight(days, halfLifeDays) {
  assertHalfLife(halfLifeDays);
  return 0.5 ** (days / halfLifeDays);
}

/**
 * What each category contributes at `asOf`: `total` is the decayed sum of its
 * deeds, `contribution` is that total after the category cap. Sorted by
 * category name. Deeds after `asOf` are ignored.
 *
 * @param {Array<{ category: string, points: number, at: string }>} deeds
 * @param {string} asOf ISO-8601 timestamp
 * @param {{ halfLifeDays?: number, caps?: Record<string, number> }} [options]
 * @returns {Array<{ category: string, total: number, contribution: number }>}
 * @throws {RangeError} on an unparsable `asOf` or deed `at`, or an invalid `halfLifeDays`
 */
export function breakdown(deeds, asOf, { halfLifeDays = DEFAULT_HALF_LIFE_DAYS, caps = DEFAULT_CAPS } = {}) {
  const now = requireInstant(asOf);
  assertHalfLife(halfLifeDays);
  const byCategory = new Map();
  for (const deed of deeds ?? []) {
    const at = requireInstant(deed.at);
    if (at > now) continue;
    const value = deed.points * decayWeight((now - at) / DAY_MS, halfLifeDays);
    const values = byCategory.get(deed.category);
    if (values) values.push(value);
    else byCategory.set(deed.category, [value]);
  }
  return [...byCategory.keys()]
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((category) => {
      // Summing in a fixed order keeps the result independent of the input order of deeds.
      const total = byCategory
        .get(category)
        .sort((a, b) => a - b)
        .reduce((sum, value) => sum + value, 0);
      const hasCap = caps != null && Object.hasOwn(caps, category);
      return { category, total, contribution: hasCap ? Math.min(total, caps[category]) : total };
    });
}

/**
 * The score before clamping and rounding: `BASE_SCORE` plus every category
 * contribution. Can leave [0, 100].
 *
 * @param {Array<{ category: string, points: number, at: string }>} deeds
 * @param {string} asOf
 * @param {{ halfLifeDays?: number, caps?: Record<string, number> }} [options]
 * @returns {number}
 */
export function weightedScore(deeds, asOf, options) {
  return breakdown(deeds, asOf, options).reduce((score, { contribution }) => score + contribution, BASE_SCORE);
}

/**
 * Niceness score in [0, 100], rounded half up to 2 decimals.
 *
 * @param {Array<{ category: string, points: number, at: string }>} deeds
 * @param {string} asOf ISO-8601 timestamp the score is computed for
 * @param {{ halfLifeDays?: number, caps?: Record<string, number> }} [options]
 * @returns {number}
 * @throws {RangeError} on an unparsable `asOf` or deed `at`, or an invalid `halfLifeDays`
 */
export function niceness(deeds, asOf, options) {
  return roundHalfUp(Math.min(100, Math.max(0, weightedScore(deeds, asOf, options))));
}

/**
 * How much the (unclamped) score moved between two instants, rounded half up
 * to 2 decimals. Positive when the child got nicer.
 *
 * @param {Array<{ category: string, points: number, at: string }>} deeds
 * @param {string} from
 * @param {string} to
 * @param {{ halfLifeDays?: number, caps?: Record<string, number> }} [options]
 * @returns {number}
 * @throws {RangeError} when `to` is before `from`, or on invalid input as in `niceness`
 */
export function trend(deeds, from, to, options) {
  if (requireInstant(to) < requireInstant(from)) {
    throw new RangeError('to must not be before from');
  }
  return roundHalfUp(weightedScore(deeds, to, options) - weightedScore(deeds, from, options));
}
