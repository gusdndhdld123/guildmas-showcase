const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const formatters = new Map();

function offsetFormatter(zone) {
  let formatter = formatters.get(zone);
  if (!formatter) {
    try {
      formatter = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' });
    } catch (cause) {
      throw new RangeError(`unknown time zone: ${zone}`, { cause });
    }
    formatters.set(zone, formatter);
  }
  return formatter;
}

/** Midnight of `date` read as if it were UTC; the "wall clock" value that a zone's local time must match. */
function wallClockMs(date) {
  const match = DATE_PATTERN.exec(date);
  if (match) {
    const wall = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    if (new Date(wall).toISOString().slice(0, 10) === date) return wall;
  }
  throw new RangeError(`invalid date: ${date}`);
}

/**
 * UTC offset of a zone at an instant.
 *
 * @param {string} zone IANA zone name, e.g. `Asia/Kolkata`.
 * @param {number} instantMs Milliseconds since the Unix epoch.
 * @returns {number} Minutes east of UTC (negative to the west), e.g. 330 for Kolkata.
 * @throws {RangeError} For an unknown zone or a non-finite instant.
 */
export function zoneOffsetMinutes(zone, instantMs) {
  const label = offsetFormatter(zone)
    .formatToParts(instantMs)
    .find((part) => part.type === 'timeZoneName').value;
  if (label === 'GMT') return 0;
  const match = /^GMT([+-])(\d{2}):(\d{2})(?::\d{2})?$/.exec(label);
  if (!match) throw new RangeError(`unsupported offset ${label} in ${zone}`);
  const total = Number(match[2]) * 60 + Number(match[3]);
  return match[1] === '-' ? -total : total;
}

/**
 * Calendar arithmetic on `YYYY-MM-DD` dates.
 *
 * @param {string} date Calendar date.
 * @param {number} days Integer number of days to add; negative goes back.
 * @returns {string} The resulting date.
 * @throws {RangeError} For an invalid date or a non-integer `days`.
 */
export function addDays(date, days) {
  if (!Number.isInteger(days)) throw new RangeError(`days must be an integer: ${days}`);
  return new Date(wallClockMs(date) + days * DAY).toISOString().slice(0, 10);
}

/**
 * Day of the week of a calendar date.
 *
 * @param {string} date Calendar date.
 * @returns {number} 0 for Sunday, 1 for Monday ... 6 for Saturday.
 * @throws {RangeError} For an invalid date.
 */
export function weekdayOf(date) {
  return new Date(wallClockMs(date)).getUTCDay();
}

/**
 * The instant at which a zone's clocks show a given wall-clock time.
 *
 * A wall-clock time that does not exist because DST skipped it is moved forward by the length
 * of the gap (02:30 in a zone that jumps from 02:00 to 03:00 becomes 03:30). A wall-clock time
 * that happens twice because the clocks went back refers to the earlier occurrence.
 *
 * @param {string} zone IANA zone name.
 * @param {string} date Calendar date, `YYYY-MM-DD`.
 * @param {number} minutes Integer minutes since 00:00 on that date, 0 to 1439.
 * @returns {number} Milliseconds since the Unix epoch.
 * @throws {RangeError} For an unknown zone, an invalid date or minutes out of range.
 */
export function zonedTimeToInstant(zone, date, minutes) {
  if (!Number.isInteger(minutes) || minutes < 0 || minutes >= 24 * 60) {
    throw new RangeError(`minutes must be an integer from 0 to 1439: ${minutes}`);
  }
  const wall = wallClockMs(date) + minutes * MINUTE;
  const offsets = [zoneOffsetMinutes(zone, wall - DAY), zoneOffsetMinutes(zone, wall + DAY)];
  const candidates = offsets
    .map((offset) => wall - offset * MINUTE)
    .filter((instant, index) => zoneOffsetMinutes(zone, instant) === offsets[index]);
  if (candidates.length > 0) return Math.min(...candidates);
  return wall - offsets[0] * MINUTE;
}

/**
 * The instant at which a calendar day begins in a zone, that is the first instant at which the
 * zone's clocks show that date (when DST skips midnight, the instant of the clock change).
 *
 * @param {string} zone IANA zone name.
 * @param {string} date Calendar date, `YYYY-MM-DD`.
 * @returns {number} Milliseconds since the Unix epoch.
 * @throws {RangeError} For an unknown zone or a date that does not exist.
 */
export function utcInstantOfLocalMidnight(zone, date) {
  const instant = zonedTimeToInstant(zone, date, 0);
  if (localMinutesOf(zone, instant) === 0) return instant;
  // Midnight fell in a gap: the day starts at the clock change, the first instant showing `date`.
  let low = instant - DAY;
  let high = instant;
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (localDateOf(zone, middle) >= date) high = middle;
    else low = middle;
  }
  return high;
}

/**
 * The calendar date that a zone's clocks show at an instant.
 *
 * @param {string} zone IANA zone name.
 * @param {number} instantMs Milliseconds since the Unix epoch.
 * @returns {string} Date as `YYYY-MM-DD`.
 * @throws {RangeError} For an unknown zone or a non-finite instant.
 */
export function localDateOf(zone, instantMs) {
  const shifted = instantMs + zoneOffsetMinutes(zone, instantMs) * MINUTE;
  return new Date(shifted).toISOString().slice(0, 10);
}

/**
 * The wall-clock time of day that a zone's clocks show at an instant.
 *
 * @param {string} zone IANA zone name.
 * @param {number} instantMs Milliseconds since the Unix epoch.
 * @returns {number} Whole minutes since 00:00 local time, 0 to 1439. Seconds are dropped.
 * @throws {RangeError} For an unknown zone or a non-finite instant.
 */
export function localMinutesOf(zone, instantMs) {
  const wall = instantMs + zoneOffsetMinutes(zone, instantMs) * MINUTE;
  return Math.floor((((wall % DAY) + DAY) % DAY) / MINUTE);
}

/**
 * Length of a local calendar day, which is not always 24 hours.
 *
 * @param {string} zone IANA zone name.
 * @param {string} date Calendar date, `YYYY-MM-DD`.
 * @returns {number} Minutes from the start of `date` to the start of the next date.
 * @throws {RangeError} For an unknown zone or a date that does not exist.
 */
export function dayLengthMinutes(zone, date) {
  return (utcInstantOfLocalMidnight(zone, addDays(date, 1)) - utcInstantOfLocalMidnight(zone, date)) / MINUTE;
}
