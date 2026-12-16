import { addDays, localDateOf, utcInstantOfLocalMidnight, weekdayOf, zonedTimeToInstant } from './midnight.js';

const FIELDS = [
  { name: 'minute', min: 0, max: 59 },
  { name: 'hour', min: 0, max: 23 },
  { name: 'day of month', min: 1, max: 31 },
  { name: 'month', min: 1, max: 12 },
  { name: 'day of week', min: 0, max: 7 },
];

function parseNumber(text, field, expr) {
  const value = /^\d+$/.test(text) ? Number(text) : Number.NaN;
  if (!(value >= field.min && value <= field.max)) {
    throw new RangeError(`invalid ${field.name} "${text}" in "${expr}"`);
  }
  return value;
}

function expandField(text, field, expr) {
  const values = new Set();
  for (const item of text.split(',')) {
    const [range, step, extra] = item.split('/');
    if (extra !== undefined) throw new RangeError(`invalid ${field.name} "${item}" in "${expr}"`);
    let low = field.min;
    let high = field.max;
    if (range !== '*') {
      const [first, last, more] = range.split('-');
      if (more !== undefined) throw new RangeError(`invalid ${field.name} "${item}" in "${expr}"`);
      low = parseNumber(first, field, expr);
      high = last === undefined ? low : parseNumber(last, field, expr);
      if (low > high) throw new RangeError(`descending range "${item}" in "${expr}"`);
      if (step !== undefined && last === undefined) {
        throw new RangeError(`a step needs "*" or a range: "${item}" in "${expr}"`);
      }
    }
    const stride = step === undefined ? 1 : parseNumber(step, { ...field, min: 1 }, expr);
    for (let value = low; value <= high; value += stride) values.add(value);
  }
  return [...values].sort((a, b) => a - b);
}

/**
 * @typedef {object} CronSchedule
 * @property {number[]} minutes Ascending, unique values 0-59.
 * @property {number[]} hours 0-23.
 * @property {number[]} daysOfMonth 1-31.
 * @property {number[]} months 1-12.
 * @property {number[]} daysOfWeek 0-6, 0 being Sunday (a written 7 is folded into 0).
 * @property {boolean} domStar Whether the day-of-month field starts with `*`.
 * @property {boolean} dowStar Whether the day-of-week field starts with `*`.
 */

/**
 * Parses a five-field cron expression: minute hour day-of-month month day-of-week.
 *
 * Each field is a comma-separated list of `*`, a number, a range `a-b`, or `*` or a range followed
 * by `/step`. Whitespace around and between fields is ignored.
 *
 * @param {string} expr Cron expression.
 * @returns {CronSchedule} Every field expanded to its sorted, unique values.
 * @throws {RangeError} For anything malformed or out of range.
 */
export function parseCron(expr) {
  const parts = typeof expr === 'string' ? expr.trim().split(/\s+/) : [];
  if (parts.length !== FIELDS.length) throw new RangeError(`a cron expression has 5 fields: "${expr}"`);
  const [minutes, hours, daysOfMonth, months, weekdays] = parts.map((part, index) =>
    expandField(part, FIELDS[index], expr),
  );
  const daysOfWeek = [...new Set(weekdays.map((day) => day % 7))].sort((a, b) => a - b);
  return {
    minutes,
    hours,
    daysOfMonth,
    months,
    daysOfWeek,
    domStar: parts[2].startsWith('*'),
    dowStar: parts[4].startsWith('*'),
  };
}

/**
 * The next time a cron expression fires, in a time zone.
 *
 * @param {string} expr Cron expression as accepted by `parseCron`.
 * @param {number} afterMs Instant (ms since the epoch); the result is strictly later.
 * @param {string} zone IANA zone whose wall clock the expression refers to.
 * @returns {number | null} The earliest instant after `afterMs` whose local date and time match, or
 *   `null` if none occurs within the next 8 years.
 * @throws {RangeError} For an invalid expression or an unknown zone.
 */
export function nextRun(expr, afterMs, zone) {
  const schedule = parseCron(expr);
  if (!Number.isFinite(afterMs)) throw new RangeError(`afterMs must be a finite instant: ${afterMs}`);
  const months = new Set(schedule.months);
  const daysOfMonth = new Set(schedule.daysOfMonth);
  const daysOfWeek = new Set(schedule.daysOfWeek);
  const dayMatches = (date) => {
    const domOk = daysOfMonth.has(Number(date.slice(8, 10)));
    const dowOk = daysOfWeek.has(weekdayOf(date));
    return schedule.domStar || schedule.dowStar ? domOk && dowOk : domOk || dowOk;
  };
  const times = [];
  for (const hour of schedule.hours) for (const minute of schedule.minutes) times.push(hour * 60 + minute);
  const firstDate = localDateOf(zone, afterMs);
  // Times on the previous local date can only be later than afterMs around a clock change.
  let date = addDays(firstDate, -1);
  const lastDate = addDays(firstDate, 8 * 366);
  let best = null;
  for (; date <= lastDate; date = addDays(date, 1)) {
    // No wall time on this or a later date maps to an instant before the first instant of
    // this date, so once that is past the best candidate found so far, it cannot be beaten.
    if (best !== null && utcInstantOfLocalMidnight(zone, date) > best) return best;
    if (!months.has(Number(date.slice(5, 7))) || !dayMatches(date)) continue;
    for (const minutes of times) {
      const instant = zonedTimeToInstant(zone, date, minutes);
      if (instant > afterMs && (best === null || instant < best)) best = instant;
    }
  }
  return best;
}

/**
 * The next `count` times a cron expression fires, each strictly after the previous one.
 *
 * @param {string} expr Cron expression.
 * @param {number} afterMs Instant (ms since the epoch); the first result is strictly later.
 * @param {string} zone IANA zone.
 * @param {number} count Non-negative integer.
 * @returns {number[]} Ascending instants; shorter than `count` if the schedule runs out.
 * @throws {RangeError} For an invalid expression, an unknown zone or an invalid count.
 */
export function nextRuns(expr, afterMs, zone, count) {
  if (!Number.isInteger(count) || count < 0) throw new RangeError(`count must be a non-negative integer: ${count}`);
  const runs = [];
  let cursor = afterMs;
  while (runs.length < count) {
    const next = nextRun(expr, cursor, zone);
    if (next === null) break;
    runs.push(next);
    cursor = next;
  }
  return runs;
}
