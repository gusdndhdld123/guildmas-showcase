const DAY_MINUTES = 24 * 60;
const SHIFT_PATTERN = /^(\d{2}):(\d{2})-(\d{2}):(\d{2})$/;

function toMinutes(hours, minutes, text, lastValid) {
  const total = hours * 60 + minutes;
  if (minutes > 59 || total > lastValid) throw new RangeError(`invalid shift: ${text}`);
  return total;
}

/**
 * Whether two half-open intervals share at least one minute (or instant).
 *
 * @param {Interval} a
 * @param {Interval} b
 * @returns {boolean}
 */
export function overlaps(a, b) {
  return a.start < a.end && b.start < b.end && a.start < b.end && b.start < a.end;
}

function checkShiftInterval({ start, end }) {
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start >= DAY_MINUTES || end <= start || end - start > DAY_MINUTES) {
    throw new RangeError(`invalid interval: ${start}-${end}`);
  }
}

function clock(minutes) {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/**
 * @typedef {object} Interval
 * @property {number} start Minute of the day (0-1440) at which the interval begins (included).
 * @property {number} end Minute at which it ends (excluded).
 */

/**
 * Parses a shift such as `22:00-06:00`.
 *
 * The end is on the day after the start when it is at or before the start
 * (`22:00-06:00`, `22:00-00:00`), so `end` is then increased by 1440. `24:00` is
 * accepted as an end, never as a start.
 *
 * @param {string} text Shift as `HH:MM-HH:MM`, two digits each, no spaces.
 * @returns {Interval} `start` in [0, 1440) and `end` in (start, start + 1440].
 * @throws {RangeError} If the text is malformed, a time is out of range, or start and end are equal.
 */
export function parseShift(text) {
  const match = SHIFT_PATTERN.exec(text);
  if (!match) throw new RangeError(`invalid shift: ${text}`);
  const [startHours, startMinutes, endHours, endMinutes] = match.slice(1).map(Number);
  const start = toMinutes(startHours, startMinutes, text, DAY_MINUTES - 1);
  const end = toMinutes(endHours, endMinutes, text, DAY_MINUTES);
  if (end === start) throw new RangeError(`empty shift: ${text}`);
  return { start, end: end > start ? end : end + DAY_MINUTES };
}

/**
 * The inverse of `parseShift`: `{ start: 1320, end: 1800 }` becomes `'22:00-06:00'`.
 *
 * An end at exactly midnight is written `24:00` (`{ start: 1320, end: 1440 }` is `'22:00-24:00'`).
 *
 * @param {Interval} interval As returned by `parseShift`.
 * @returns {string} Shift text such that `parseShift` gives back the same interval.
 * @throws {RangeError} If the interval is not a valid shift interval (see `splitAtMidnight`).
 */
export function formatShift(interval) {
  checkShiftInterval(interval);
  const { start, end } = interval;
  return `${clock(start)}-${end === DAY_MINUTES ? '24:00' : clock(end % DAY_MINUTES)}`;
}

/**
 * Cuts an interval that runs past midnight into pieces that lie within one day.
 *
 * @param {Interval} interval Integer minutes with `start` in [0, 1440) and `start < end <= start + 1440`.
 * @returns {Interval[]} One piece when `end <= 1440`, otherwise `[start, 1440)` followed by `[0, end - 1440)`.
 * @throws {RangeError} If the interval does not satisfy the constraints above.
 */
export function splitAtMidnight(interval) {
  checkShiftInterval(interval);
  const { start, end } = interval;
  if (end <= DAY_MINUTES) return [{ start, end }];
  return [
    { start, end: DAY_MINUTES },
    { start: 0, end: end - DAY_MINUTES },
  ];
}

/**
 * Merges intervals that overlap or touch ([0, 10) and [10, 20) become [0, 20)).
 *
 * @param {Interval[]} intervals In any order. Neither the array nor its objects are modified.
 * @returns {Interval[]} New objects sorted by `start`, pairwise disjoint and not touching. Empty
 *   intervals (`start === end`) are dropped.
 * @throws {RangeError} If an interval has `start > end`.
 */
export function mergeIntervals(intervals) {
  const sorted = intervals
    .map(({ start, end }) => {
      if (!(start <= end)) throw new RangeError(`invalid interval: ${start}-${end}`);
      return { start, end };
    })
    .filter(({ start, end }) => end > start)
    .sort((a, b) => a.start - b.start);
  const merged = [];
  for (const interval of sorted) {
    const last = merged.at(-1);
    if (last && interval.start <= last.end) last.end = Math.max(last.end, interval.end);
    else merged.push(interval);
  }
  return merged;
}

function dayPieces(shifts) {
  return shifts.flatMap((shift) => splitAtMidnight(parseShift(shift)));
}

/**
 * The minutes of the day (0-1440) that at least one shift covers.
 *
 * @param {string[]} shifts Shifts as accepted by `parseShift`.
 * @returns {Interval[]} Merged intervals within [0, 1440), sorted: `22:00-06:00` yields `[0, 360)` and
 *   `[1320, 1440)`.
 * @throws {RangeError} If a shift is invalid.
 */
export function coverage(shifts) {
  return mergeIntervals(dayPieces(shifts));
}

/**
 * The minutes of a window of the day that no shift covers.
 *
 * @param {string[]} shifts Shifts as accepted by `parseShift`.
 * @param {{ from?: number, to?: number }} [window] Integer minutes with `0 <= from < to <= 1440`;
 *   defaults to the whole day.
 * @returns {Interval[]} Sorted, disjoint, non-touching intervals inside the window that no shift
 *   covers. With no shifts, the whole window is one gap.
 * @throws {RangeError} If the window is invalid or a shift is invalid.
 */
export function findGaps(shifts, { from = 0, to = DAY_MINUTES } = {}) {
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to > DAY_MINUTES || from >= to) {
    throw new RangeError(`invalid window: ${from}-${to}`);
  }
  const gaps = [];
  let cursor = from;
  for (const { start, end } of coverage(shifts)) {
    if (end <= cursor) continue;
    if (start >= to) break;
    if (start > cursor) gaps.push({ start: cursor, end: start });
    cursor = end;
  }
  if (cursor < to) gaps.push({ start: cursor, end: to });
  return gaps;
}

/**
 * How many shifts are on duty over the day.
 *
 * @param {string[]} shifts Shifts as accepted by `parseShift`. Identical shifts count separately.
 * @returns {Array<{ start: number, end: number, count: number }>} A partition of [0, 1440) into
 *   consecutive segments, with `count` the number of shifts on duty throughout the segment
 *   (0 when nobody is). Neighbouring segments with the same count are merged into one.
 * @throws {RangeError} If a shift is invalid.
 */
export function staffingLevels(shifts) {
  const deltas = new Map([
    [0, 0],
    [DAY_MINUTES, 0],
  ]);
  for (const { start, end } of dayPieces(shifts)) {
    deltas.set(start, (deltas.get(start) ?? 0) + 1);
    deltas.set(end, (deltas.get(end) ?? 0) - 1);
  }
  const points = [...deltas.keys()].sort((a, b) => a - b);
  const levels = [];
  let count = 0;
  for (let i = 0; i < points.length - 1; i += 1) {
    count += deltas.get(points[i]);
    const last = levels.at(-1);
    if (last && last.count === count) last.end = points[i + 1];
    else levels.push({ start: points[i], end: points[i + 1], count });
  }
  return levels;
}

/**
 * The minutes that are in both lists.
 *
 * @param {Interval[]} a Any order, may overlap. Not modified.
 * @param {Interval[]} b Same.
 * @returns {Interval[]} Merged, sorted, new objects.
 * @throws {RangeError} If an interval has `start > end`.
 */
export function intersectIntervals(a, b) {
  const left = mergeIntervals(a);
  const right = mergeIntervals(b);
  const result = [];
  let i = 0;
  let j = 0;
  while (i < left.length && j < right.length) {
    if (overlaps(left[i], right[j])) {
      result.push({ start: Math.max(left[i].start, right[j].start), end: Math.min(left[i].end, right[j].end) });
    }
    if (left[i].end < right[j].end) i += 1;
    else j += 1;
  }
  return result;
}

/**
 * The minutes that are in `a` but not in `b`.
 *
 * @param {Interval[]} a Any order, may overlap. Not modified.
 * @param {Interval[]} b Same.
 * @returns {Interval[]} Merged, sorted, new objects.
 * @throws {RangeError} If an interval has `start > end`.
 */
export function subtractIntervals(a, b) {
  const keep = mergeIntervals(a);
  const cut = mergeIntervals(b);
  const result = [];
  let first = 0;
  for (const { start, end } of keep) {
    let cursor = start;
    while (first < cut.length && cut[first].end <= cursor) first += 1;
    for (let k = first; k < cut.length && cut[k].start < end; k += 1) {
      if (cut[k].start > cursor) result.push({ start: cursor, end: cut[k].start });
      cursor = Math.max(cursor, cut[k].end);
    }
    if (cursor < end) result.push({ start: cursor, end });
  }
  return result;
}

/**
 * The parts of the day with fewer than `minimum` shifts on duty.
 *
 * @param {string[]} shifts Shifts as accepted by `parseShift`.
 * @param {number} minimum Non-negative integer.
 * @returns {Interval[]} Merged intervals within [0, 1440), sorted.
 * @throws {RangeError} For an invalid shift or minimum.
 */
export function understaffed(shifts, minimum) {
  if (!Number.isInteger(minimum) || minimum < 0) throw new RangeError(`invalid minimum: ${minimum}`);
  const short = staffingLevels(shifts).filter((level) => level.count < minimum);
  return mergeIntervals(short.map(({ start, end }) => ({ start, end })));
}
