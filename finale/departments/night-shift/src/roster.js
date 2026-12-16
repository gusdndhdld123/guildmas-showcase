import { addDays, localDateOf, utcInstantOfLocalMidnight, weekdayOf, zonedTimeToInstant } from './midnight.js';
import { parseShift } from './intervals.js';

const DAY_MINUTES = 24 * 60;
const MINUTE_MS = 60_000;

/**
 * @typedef {object} PatternEntry
 * @property {string} who Name of the elf.
 * @property {number[]} days Weekdays the shift starts on, 0 (Sunday) to 6 (Saturday).
 * @property {string} shift Shift as accepted by `parseShift`, in the roster zone's wall-clock time.
 */

/**
 * @typedef {object} RosterShift
 * @property {string} who
 * @property {string} date Local date on which the shift starts.
 * @property {number} start Instant (ms since the epoch).
 * @property {number} end Instant (ms since the epoch); always after `start`.
 */

/**
 * Expands weekly shift patterns into concrete shifts, on the wall clock of a time zone.
 *
 * Every local date from `from` to `to` (both included) is visited; each entry whose `days` contain
 * the date's weekday yields a shift that starts that date. The shift's wall-clock start and end
 * are converted with `zonedTimeToInstant`, so a night shift that spans a clock change is an hour
 * shorter or longer than it looks. Shifts that end after `to` are kept.
 *
 * @param {PatternEntry[]} entries Weekly pattern.
 * @param {{ zone: string, from: string, to: string }} range Zone and first and last start date.
 * @returns {RosterShift[]} Sorted by `start`, then `who` (string order), then `end`.
 * @throws {RangeError} For an unknown zone, an invalid date, `from` after `to`, a weekday that is not
 *   an integer from 0 to 6, or an invalid shift.
 */
export function expandRoster(entries, { zone, from, to }) {
  const [first, last] = [addDays(from, 0), addDays(to, 0)];
  if (first > last) throw new RangeError(`from ${from} is after to ${to}`);
  const patterns = entries.map(({ who, days, shift }) => {
    if (!days.every((day) => Number.isInteger(day) && day >= 0 && day <= 6)) {
      throw new RangeError(`weekdays must be integers from 0 to 6: ${days}`);
    }
    return { who, days: new Set(days), ...parseShift(shift) };
  });
  const shifts = [];
  for (let date = first; date <= last; date = addDays(date, 1)) {
    const weekday = weekdayOf(date);
    for (const { who, days, start, end } of patterns) {
      if (!days.has(weekday)) continue;
      shifts.push({
        who,
        date,
        start: zonedTimeToInstant(zone, date, start),
        end: zonedTimeToInstant(zone, end >= DAY_MINUTES ? addDays(date, 1) : date, end % DAY_MINUTES),
      });
    }
  }
  return shifts.sort((a, b) => a.start - b.start || compareText(a.who, b.who) || a.end - b.end);
}

function compareText(a, b) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/**
 * Elapsed working time per local calendar date. A shift that crosses local midnight is split there,
 * and days that are 23 or 25 hours long are measured as they are.
 *
 * @param {Array<{ start: number, end: number }>} shifts Instants in ms; whole minutes. They may overlap.
 * @param {string} zone IANA zone that defines the dates.
 * @returns {Array<{ date: string, minutes: number }>} Ascending by date; dates without work are omitted.
 * @throws {RangeError} For an unknown zone or a shift that ends before it starts.
 */
export function minutesPerDate(shifts, zone) {
  const totals = new Map();
  shifts.forEach(({ start, end }, index) => {
    if (end < start) throw new RangeError(`shift ${index} ends before it starts`);
    let cursor = start;
    while (cursor < end) {
      const date = localDateOf(zone, cursor);
      const nextDay = utcInstantOfLocalMidnight(zone, addDays(date, 1));
      const pieceEnd = Math.min(end, nextDay);
      totals.set(date, (totals.get(date) ?? 0) + (pieceEnd - cursor));
      cursor = pieceEnd;
    }
  });
  return [...totals]
    .filter(([, ms]) => ms > 0)
    .sort(([a], [b]) => compareText(a, b))
    .map(([date, ms]) => ({ date, minutes: Math.round(ms / MINUTE_MS) }));
}

/**
 * Finds double-booked elves.
 *
 * @param {Array<{ who: string, start: number, end: number }>} shifts Instants in ms. Input order is
 *   the index that results refer to. Not modified.
 * @returns {Array<[number, number]>} Index pairs `[i, j]` with `i < j` of shifts of the same `who`
 *   whose time ranges overlap. Ranges are half-open, so a shift that starts when another ends does not
 *   overlap it, and an empty shift overlaps nothing. Sorted by `i`, then `j`.
 * @throws {RangeError} For a shift that ends before it starts.
 */
export function findOverlaps(shifts) {
  shifts.forEach((shift, index) => {
    if (shift.end < shift.start) throw new RangeError(`shift ${index} ends before it starts`);
  });
  const byWho = new Map();
  shifts.forEach((shift, index) => {
    if (shift.end <= shift.start) return;
    const list = byWho.get(shift.who);
    if (list) list.push(index);
    else byWho.set(shift.who, [index]);
  });
  const pairs = [];
  for (const indices of byWho.values()) {
    indices.sort((a, b) => shifts[a].start - shifts[b].start || a - b);
    let active = [];
    for (const index of indices) {
      const { start, end } = shifts[index];
      active = active.filter((other) => shifts[other].end > start);
      for (const other of active) pairs.push(other < index ? [other, index] : [index, other]);
      active.push(index);
    }
  }
  return pairs.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}
