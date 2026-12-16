const ISO_TIMESTAMP =
  /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|[+-]\d{2}:\d{2})?)?$/;

function daysInMonth(year, month) {
  const probe = new Date(0);
  probe.setUTCFullYear(year, month, 0);
  return probe.getUTCDate();
}

/**
 * Parses an ISO-8601 date or date-time (`2024-12-24`, `2024-12-24T18:30`,
 * `2024-12-24T18:30:15.250+05:30`) into milliseconds since the Unix epoch.
 * A date-time without a UTC offset is read as UTC.
 *
 * @param {unknown} text
 * @returns {number} the instant, or `NaN` when `text` is not a valid timestamp
 */
export function parseInstant(text) {
  const match = typeof text === 'string' ? ISO_TIMESTAMP.exec(text.trim()) : null;
  if (!match) {
    return Number.NaN;
  }
  const part = (index) => Number(match[index] ?? 0);
  const [year, month, day, hour, minute, second] = [1, 2, 3, 4, 5, 6].map(part);
  const millisecond = Number((match[7] ?? '').slice(0, 3).padEnd(3, '0'));
  const zone = match[8] ?? 'Z';
  const [offsetHours, offsetMinutes] = zone === 'Z' ? [0, 0] : zone.slice(1).split(':').map(Number);
  const valid =
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= daysInMonth(year, month) &&
    hour <= 23 &&
    minute <= 59 &&
    second <= 59 &&
    offsetHours <= 23 &&
    offsetMinutes <= 59;
  if (!valid) {
    return Number.NaN;
  }
  const instant = new Date(0);
  instant.setUTCFullYear(year, month - 1, day);
  instant.setUTCHours(hour, minute, second, millisecond);
  const sign = zone.startsWith('-') ? -1 : 1;
  return instant.getTime() - sign * (offsetHours * 60 + offsetMinutes) * 60_000;
}
