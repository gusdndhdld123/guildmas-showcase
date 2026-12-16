import { schedule } from './schedule.js';

/**
 * Working-day calendars for the village build.
 *
 * Dates are ISO calendar dates, `'YYYY-MM-DD'` (proleptic Gregorian). A
 * calendar is `{ weekend?: number[], holidays?: string[] }`: `weekend` lists
 * weekday numbers (0 = Sunday ... 6 = Saturday, default `[0, 6]`) and
 * `holidays` lists ISO dates that are not worked (any order, duplicates and
 * weekend dates allowed). A day is a working day when it is neither.
 */

const MS_PER_DAY = 86_400_000;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Converts an ISO date to a day number (days since 1970-01-01).
 *
 * @param {string} iso
 * @returns {number}
 * @throws {RangeError} when `iso` is not a real calendar date written as `YYYY-MM-DD`
 */
export function parseDate(iso) {
  const match = typeof iso === 'string' ? ISO_DATE.exec(iso) : null;
  if (!match) throw new RangeError(`not an ISO date (YYYY-MM-DD): ${String(iso)}`);
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw new RangeError(`no such date: ${iso}`);
  }
  return date.getTime() / MS_PER_DAY;
}

/**
 * Converts a day number (days since 1970-01-01) to an ISO date.
 *
 * @param {number} day integer whose year is within 0000..9999
 * @returns {string}
 * @throws {RangeError} otherwise
 */
export function formatDate(day) {
  const date = new Date(day * MS_PER_DAY);
  if (!Number.isInteger(day) || date.getUTCFullYear() < 0 || date.getUTCFullYear() > 9999) {
    throw new RangeError(`day number out of range: ${day}`);
  }
  return date.toISOString().slice(0, 10);
}

const weekdayOf = (day) => (((day + 4) % 7) + 7) % 7;

function compile(calendar = {}) {
  const weekend = new Set(calendar.weekend ?? [0, 6]);
  for (const weekday of weekend) {
    if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) {
      throw new RangeError(`weekend days must be integers 0..6, got ${weekday}`);
    }
  }
  if (weekend.size === 7) throw new RangeError('the calendar has no working days');
  return { weekend, holidays: new Set((calendar.holidays ?? []).map(parseDate)) };
}

const isWorking = (rules, day) => !rules.weekend.has(weekdayOf(day)) && !rules.holidays.has(day);

function firstWorkingOnOrAfter(rules, day) {
  let current = day;
  while (!isWorking(rules, current)) current += 1;
  return current;
}

/**
 * @param {string} date
 * @param {{ weekend?: number[], holidays?: string[] }} [calendar]
 * @returns {boolean} whether `date` is a working day
 */
export function isWorkingDay(date, calendar) {
  return isWorking(compile(calendar), parseDate(date));
}

/**
 * Moves forward by whole working days. The result is the first working day on
 * or after `date` when `n` is 0, and each further unit moves to the next working
 * day (so a Saturday plus 0 is the following Monday and a Friday plus 1 is the
 * following Monday, with no holidays).
 *
 * @param {string} date
 * @param {number} n non-negative integer
 * @param {{ weekend?: number[], holidays?: string[] }} [calendar]
 * @returns {string}
 * @throws {RangeError} when `n` is not a non-negative integer
 */
export function addWorkDays(date, n, calendar) {
  if (!Number.isInteger(n) || n < 0) throw new RangeError(`n must be a non-negative integer, got ${n}`);
  const rules = compile(calendar);
  let day = firstWorkingOnOrAfter(rules, parseDate(date));
  for (let step = 0; step < n; step += 1) day = firstWorkingOnOrAfter(rules, day + 1);
  return formatDate(day);
}

/**
 * Counts the working days `d` with `from <= d < to` (0 when `to <= from`).
 *
 * @param {string} from
 * @param {string} to
 * @param {{ weekend?: number[], holidays?: string[] }} [calendar]
 * @returns {number}
 */
export function workDaysBetween(from, to, calendar) {
  const rules = compile(calendar);
  const end = parseDate(to);
  let count = 0;
  for (let day = parseDate(from); day < end; day += 1) {
    if (isWorking(rules, day)) count += 1;
  }
  return count;
}

/**
 * Lists the working days `d` with `from <= d < to` as ISO dates, ascending.
 *
 * @param {string} from
 * @param {string} to
 * @param {{ weekend?: number[], holidays?: string[] }} [calendar]
 * @returns {string[]}
 */
export function workingDaysIn(from, to, calendar) {
  const rules = compile(calendar);
  const end = parseDate(to);
  const days = [];
  for (let day = parseDate(from); day < end; day += 1) {
    if (isWorking(rules, day)) days.push(formatDate(day));
  }
  return days;
}

/**
 * Puts the unlimited-crew `schedule` on the calendar.
 *
 * Working day number 0 is the first working day on or after `startDate`;
 * schedule time `t` is the start of working day number `t`. A task with
 * `start`/`finish` gets `startDate` = the date of working day `start` and, when
 * its duration is positive, `finishDate` = the date of working day `finish - 1`
 * (the last day it works). A milestone has `finishDate === startDate`. The
 * project's `finishDate` is the date of working day `max(makespan - 1, 0)`.
 *
 * @param {{ id: string, duration: number, deps?: string[] }[]} tasks
 * @param {string} startDate
 * @param {{ weekend?: number[], holidays?: string[] }} [calendar]
 * @returns {{
 *   makespan: number,
 *   finishDate: string,
 *   tasks: { id: string, start: number, finish: number, startDate: string, finishDate: string }[],
 * }} tasks in the order `schedule` returns them
 * @throws {GraphError} / {RangeError} as for `schedule`
 */
export function scheduleOnCalendar(tasks, startDate, calendar) {
  const plan = schedule(tasks);
  const dateOf = (workingDay) => addWorkDays(startDate, workingDay, calendar);
  return {
    makespan: plan.makespan,
    finishDate: dateOf(Math.max(plan.makespan - 1, 0)),
    tasks: plan.tasks.map(({ id, start, finish }) => ({
      id,
      start,
      finish,
      startDate: dateOf(start),
      finishDate: finish > start ? dateOf(finish - 1) : dateOf(start),
    })),
  };
}
