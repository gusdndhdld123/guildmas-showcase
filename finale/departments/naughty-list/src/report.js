import { mergeRecords } from './dedupe.js';
import { compareNames } from './names.js';
import { getField, compile } from './query.js';
import { niceness, roundHalfUp } from './scoring.js';

function compareText(a, b) {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * Buckets a score. Scores in the review band around `cutoff` need a human.
 *
 * @param {number} score
 * @param {{ cutoff?: number, band?: number }} [options]
 * @returns {'nice' | 'naughty' | 'review'}
 */
export function classify(score, { cutoff = 60, band = 5 } = {}) {
  if (score >= cutoff + band) return 'nice';
  if (score < cutoff - band) return 'naughty';
  return 'review';
}

/**
 * Orders entries by score (highest first) then id (ascending, plain text
 * order) and assigns each a competition `rank`: tied scores share a rank and
 * the next rank skips ahead (1, 2, 2, 4). Returns new objects.
 *
 * @param {Array<{ id: string, score: number }>} entries
 * @returns {Array<{ id: string, score: number, rank: number }>}
 */
export function rankEntries(entries) {
  const sorted = [...entries].sort((x, y) => y.score - x.score || compareText(x.id, y.id));
  let rank = 0;
  return sorted.map((entry, index) => {
    if (index === 0 || sorted[index - 1].score !== entry.score) {
      rank = index + 1;
    }
    return { ...entry, rank };
  });
}

function cursorFor(entry) {
  return `${entry.score}:${entry.id}`;
}

function parseCursor(cursor) {
  const separator = typeof cursor === 'string' ? cursor.indexOf(':') : -1;
  const score = separator > 0 ? Number(cursor.slice(0, separator)) : Number.NaN;
  if (!Number.isFinite(score)) {
    throw new RangeError(`invalid cursor: ${cursor}`);
  }
  return { score, id: cursor.slice(separator + 1) };
}

/**
 * Returns one page of already ranked entries.
 *
 * @param {Array<{ id: string, score: number }>} entries sorted by score desc, id asc
 * @param {{ limit?: number, cursor?: string | null }} [options]
 * @returns {{ entries: Array<object>, nextCursor: string | null }}
 * @throws {RangeError} on a limit that is not a positive integer or a malformed cursor
 */
export function paginate(entries, { limit = 10, cursor = null } = {}) {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new RangeError('limit must be a positive integer');
  }
  let remaining = entries;
  if (cursor !== null) {
    const after = parseCursor(cursor);
    remaining = entries.filter(
      (entry) => entry.score < after.score || (entry.score === after.score && entry.id > after.id),
    );
  }
  const page = remaining.slice(0, limit);
  return {
    entries: page,
    nextCursor: remaining.length > limit ? cursorFor(page[page.length - 1]) : null,
  };
}

const TYPE_ORDER = { number: 0, string: 1, boolean: 2 };

function compareGroupKeys(a, b) {
  if (a === null || b === null) return (a === null) - (b === null);
  if (typeof a !== typeof b) return TYPE_ORDER[typeof a] - TYPE_ORDER[typeof b];
  if (typeof a === 'string') return compareText(a, b);
  return Number(a) - Number(b);
}

function percentileOf(sorted, p) {
  const position = (p / 100) * (sorted.length - 1);
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sorted[lower];
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
}

function compareValues(a, b) {
  if (typeof a !== typeof b) return TYPE_ORDER[typeof a] - TYPE_ORDER[typeof b];
  if (typeof a === 'string') return compareNames(a, b);
  return Number(a) - Number(b);
}

/**
 * Sorts entries by several keys at once, without modifying the input. Each key
 * is `{ field, order }` (`field` is a dotted path, `order` is `'asc'` by
 * default or `'desc'`). Missing values (`null`/`undefined`) sort last in both
 * directions; values of different types sort numbers, then strings, then
 * booleans; strings compare with `compareNames`. The sort is stable.
 *
 * @param {Array<object>} entries
 * @param {Array<{ field: string, order?: 'asc' | 'desc' }>} keys
 * @returns {Array<object>}
 * @throws {RangeError} when a key has no `field` or an unknown `order`
 */
export function sortEntries(entries, keys) {
  for (const { field, order = 'asc' } of keys) {
    if (typeof field !== 'string' || field === '' || (order !== 'asc' && order !== 'desc')) {
      throw new RangeError('each sort key needs a field and an order of asc or desc');
    }
  }
  const compare = (x, y) => {
    for (const { field, order = 'asc' } of keys) {
      const a = getField(x.entry, field);
      const b = getField(y.entry, field);
      if (a == null || b == null) {
        if (a == null && b == null) continue;
        return a == null ? 1 : -1;
      }
      const difference = compareValues(a, b);
      if (difference !== 0) return order === 'asc' ? difference : -difference;
    }
    return x.index - y.index;
  };
  return entries
    .map((entry, index) => ({ entry, index }))
    .sort(compare)
    .map(({ entry }) => entry);
}

/**
 * Groups entries by the value of a field and describes a numeric field per group.
 *
 * Groups are ordered by key: numbers ascending, then strings (compare text),
 * then booleans, then the `null` group (entries whose `groupBy` value is
 * missing; also the only group when `groupBy` is omitted). Each group is
 * `{ key, count, mean, min, max, percentiles }`: `count` is the number of
 * entries, the other statistics use only the entries whose `field` is a
 * finite number and are `null` when there is none. `mean` and the
 * percentiles are rounded half up to 2 decimals; `percentiles` maps `p<N>`
 * to the N-th percentile by linear interpolation between closest ranks
 * (the "inclusive" definition: the 0th is the minimum, the 100th the maximum).
 *
 * @param {Array<object>} entries
 * @param {{ groupBy?: string, field?: string, percentiles?: number[] }} [options]
 *   `field` defaults to `'score'`, `percentiles` to `[50, 90]`
 * @returns {Array<{ key: unknown, count: number, mean: number | null, min: number | null,
 *   max: number | null, percentiles: Record<string, number | null> }>}
 * @throws {RangeError} when a percentile is not a number from 0 to 100
 */
export function summarize(entries, { groupBy, field = 'score', percentiles = [50, 90] } = {}) {
  for (const p of percentiles) {
    if (typeof p !== 'number' || !(p >= 0 && p <= 100)) {
      throw new RangeError(`invalid percentile: ${p}`);
    }
  }
  const groups = new Map();
  for (const entry of entries) {
    let key = groupBy === undefined ? null : getField(entry, groupBy);
    if (!['number', 'string', 'boolean'].includes(typeof key)) {
      key = null;
    }
    const group = groups.get(key);
    if (group) group.push(entry);
    else groups.set(key, [entry]);
  }
  return [...groups.keys()].sort(compareGroupKeys).map((key) => {
    const members = groups.get(key);
    const values = members
      .map((entry) => getField(entry, field))
      .filter((value) => typeof value === 'number' && Number.isFinite(value))
      .sort((a, b) => a - b);
    const empty = values.length === 0;
    return {
      key,
      count: members.length,
      mean: empty ? null : roundHalfUp(values.reduce((sum, value) => sum + value, 0) / values.length),
      min: empty ? null : values[0],
      max: empty ? null : values[values.length - 1],
      percentiles: Object.fromEntries(
        percentiles.map((p) => [`p${p}`, empty ? null : roundHalfUp(percentileOf(values, p))]),
      ),
    };
  });
}

/**
 * Merges duplicate records, scores and classifies every child, optionally
 * filters, and returns one page of the ranked result.
 *
 * @param {Array<object>} records raw child records
 * @param {string} asOf ISO-8601 timestamp the books are closed at
 * @param {object} [options]
 * @param {number} [options.cutoff]
 * @param {number} [options.band]
 * @param {number} [options.limit]
 * @param {string | null} [options.cursor]
 * @param {string} [options.where] filter expression, see `compile`
 * @param {number} [options.similarity] name-match threshold for merging
 * @param {number} [options.halfLifeDays]
 * @param {Record<string, number>} [options.caps]
 * @param {string} [options.groupBy] adds `groups` (see `summarize`) over every selected entry
 * @param {number[]} [options.percentiles] percentiles for `groups`
 * @returns {{ entries: Array<object>, nextCursor: string | null, total: number,
 *   counts: { nice: number, naughty: number, review: number }, groups?: Array<object> }}
 */
export function closeTheBooks(records, asOf, options = {}) {
  const { cutoff, band, limit, cursor, where, similarity, halfLifeDays, caps, groupBy, percentiles } = options;
  const matches = where === undefined ? () => true : compile(where);
  const scored = mergeRecords(records, { threshold: similarity }).map((record) => {
    const score = niceness(record.deeds, asOf, { halfLifeDays, caps });
    return {
      id: record.id,
      name: record.name,
      region: record.region ?? null,
      birthdate: record.birthdate ?? null,
      score,
      status: classify(score, { cutoff, band }),
      deeds: {
        count: (record.deeds ?? []).length,
        categories: [...new Set((record.deeds ?? []).map((deed) => deed.category))].sort(compareText),
      },
      mergedIds: record.mergedIds,
    };
  });
  const selected = rankEntries(scored).filter(matches);
  const counts = { nice: 0, naughty: 0, review: 0 };
  for (const entry of selected) {
    counts[entry.status] += 1;
  }
  const { entries, nextCursor } = paginate(selected, { limit, cursor });
  const result = { entries, nextCursor, total: selected.length, counts };
  if (groupBy !== undefined) {
    result.groups = summarize(selected, { groupBy, percentiles });
  }
  return result;
}
