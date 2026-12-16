import { utcInstantOfLocalMidnight } from './midnight.js';

/**
 * @typedef {object} Stop
 * @property {number} at Instant (ms since the epoch) at which local midnight arrives.
 * @property {string[]} zones Zones whose midnight arrives at exactly that instant, sorted by name.
 */

/**
 * Plans Santa's run around the globe: zones in the order their local midnight arrives.
 *
 * @param {string[]} zones IANA zone names. Repeated names are collapsed. Not modified.
 * @param {string} date Calendar date (`YYYY-MM-DD`) whose first instant Santa must reach.
 * @returns {Stop[]} Stops by ascending `at`; zones with the same instant share one stop.
 * @throws {RangeError} For an unknown zone or an invalid date.
 */
export function deliveryOrder(zones, date) {
  const stops = new Map();
  for (const zone of new Set(zones)) {
    const at = utcInstantOfLocalMidnight(zone, date);
    const stop = stops.get(at);
    if (stop) stop.zones.push(zone);
    else stops.set(at, { at, zones: [zone] });
  }
  return [...stops.values()]
    .sort((a, b) => a.at - b.at)
    .map((stop) => ({ at: stop.at, zones: stop.zones.sort() }));
}

/**
 * The next stop still ahead of Santa.
 *
 * @param {Stop[]} order Stops in any order. Not modified.
 * @param {number} nowMs Current instant, ms since the epoch.
 * @returns {{ at: number, zones: string[], waitMs: number } | null} The stop with the smallest
 *   `at` strictly greater than `nowMs` (a stop at exactly `nowMs` has been reached already),
 *   with `waitMs` the time left until it; `null` if no stop is left.
 */
export function nextStop(order, nowMs) {
  let next = null;
  for (const stop of order) {
    if (stop.at > nowMs && (next === null || stop.at < next.at)) next = stop;
  }
  return next && { at: next.at, zones: [...next.zones], waitMs: next.at - nowMs };
}
