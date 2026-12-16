import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { nextRun, nextRuns, parseCron } from '../src/cron.js';

const at = (text) => Date.parse(text);
const iso = (ms) => (ms === null ? null : new Date(ms).toISOString());
const runs = (expr, after, zone, count) => nextRuns(expr, at(after), zone, count).map(iso);

function createRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('parseCron: field values for lists, ranges, steps and extra whitespace', () => {
  const schedule = parseCron('*/15 0-6/2 1,15 * *');
  assert.deepEqual(schedule.minutes, [0, 15, 30, 45]);
  assert.deepEqual(schedule.hours, [0, 2, 4, 6]);
  assert.deepEqual(schedule.daysOfMonth, [1, 15]);
  assert.deepEqual(schedule.months, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  assert.deepEqual(schedule.daysOfWeek, [0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(parseCron('5,1,3-4,3 22-23 * 12 *').minutes, [1, 3, 4, 5]);
  assert.deepEqual(parseCron('  5   4 *  * *  ').hours, [4]);
});

test('parseCron: */20 */8 */10 */4 */3', () => {
  const schedule = parseCron('*/20 */8 */10 */4 */3');
  assert.deepEqual(schedule.minutes, [0, 20, 40]);
  assert.deepEqual(schedule.hours, [0, 8, 16]);
  assert.deepEqual(schedule.daysOfMonth, [1, 11, 21, 31], 'daysOfMonth');
  assert.deepEqual(schedule.months, [1, 5, 9], 'months');
  assert.deepEqual(schedule.daysOfWeek, [0, 3, 6]);
});

test('parseCron: day of week values 7, 5-7 and 0,7, and the domStar and dowStar fields', () => {
  assert.deepEqual(parseCron('0 0 * * 7').daysOfWeek, [0]);
  assert.deepEqual(parseCron('0 0 * * 5-7').daysOfWeek, [0, 5, 6]);
  assert.deepEqual(parseCron('0 0 * * 0,7').daysOfWeek, [0]);
  assert.deepEqual(parseCron('0 0 * * 1-5').daysOfWeek, [1, 2, 3, 4, 5]);

  const flags = (expr) => {
    const { domStar, dowStar } = parseCron(expr);
    return [domStar, dowStar];
  };
  assert.deepEqual(flags('0 0 * * *'), [true, true]);
  assert.deepEqual(flags('0 0 */2 * 1'), [true, false], '0 0 */2 * 1');
  assert.deepEqual(flags('0 0 1 * */2'), [false, true]);
  assert.deepEqual(flags('0 0 1,2 * 1-5'), [false, false]);
});

test('parseCron: malformed expressions throw RangeError', () => {
  const bad = [
    '',
    '* * * *',
    '* * * * * *',
    '60 * * * *',
    '* 24 * * *',
    '* * 0 * *',
    '* * 32 * *',
    '* * * 0 *',
    '* * * 13 *',
    '* * * * 8',
    '5-1 * * * *',
    '*/0 * * * *',
    '5/2 * * * *',
    '1,,2 * * * *',
    '1-2-3 * * * *',
    'a * * * *',
    '*/-1 * * * *',
    '1.5 * * * *',
    '*/2/3 * * * *',
  ];
  for (const expr of bad) assert.throws(() => parseCron(expr), RangeError, JSON.stringify(expr));
  assert.throws(() => parseCron(null), RangeError);
});

test('nextRun: daily times in UTC, Asia/Kolkata, Pacific/Kiritimati and America/St_Johns around the given instant', () => {
  assert.equal(iso(nextRun('30 8 * * *', at('2024-12-24T08:29:59.999Z'), 'UTC')), '2024-12-24T08:30:00.000Z');
  assert.equal(iso(nextRun('30 8 * * *', at('2024-12-24T08:30:00.000Z'), 'UTC')), '2024-12-25T08:30:00.000Z');
  assert.equal(iso(nextRun('0 9 * * *', at('2024-12-24T00:00:00Z'), 'Asia/Kolkata')), '2024-12-24T03:30:00.000Z');
  assert.equal(iso(nextRun('0 9 * * *', at('2024-12-24T03:30:00Z'), 'Asia/Kolkata')), '2024-12-25T03:30:00.000Z');
  assert.equal(iso(nextRun('0 0 * * *', at('2024-12-24T12:00:00Z'), 'Pacific/Kiritimati')), '2024-12-25T10:00:00.000Z');
  assert.equal(iso(nextRun('45 23 * * *', at('2024-12-24T12:00:00Z'), 'America/St_Johns')), '2024-12-25T03:15:00.000Z');
});

test('nextRun: expressions that cross hour, day, month and year ends, day 31 and 29 February', () => {
  assert.deepEqual(runs('*/20 22-23 * * *', '2024-12-24T23:41:00Z', 'UTC', 4), [
    '2024-12-25T22:00:00.000Z',
    '2024-12-25T22:20:00.000Z',
    '2024-12-25T22:40:00.000Z',
    '2024-12-25T23:00:00.000Z',
  ]);
  assert.equal(iso(nextRun('0 0 1 1 *', at('2024-06-01T00:00:00Z'), 'UTC')), '2025-01-01T00:00:00.000Z');
  assert.equal(iso(nextRun('59 23 31 12 *', at('2024-12-31T23:59:00Z'), 'UTC')), '2025-12-31T23:59:00.000Z');
  assert.equal(iso(nextRun('0 0 1 * *', at('2024-12-31T23:59:59Z'), 'UTC')), '2025-01-01T00:00:00.000Z');

  assert.deepEqual(runs('0 0 31 * *', '2024-04-01T00:00:00Z', 'UTC', 4), [
    '2024-05-31T00:00:00.000Z',
    '2024-07-31T00:00:00.000Z',
    '2024-08-31T00:00:00.000Z',
    '2024-10-31T00:00:00.000Z',
  ]);
  assert.equal(iso(nextRun('0 12 29 2 *', at('2024-03-01T00:00:00Z'), 'UTC')), '2028-02-29T12:00:00.000Z');
  assert.equal(iso(nextRun('0 0 29 2 *', at('2096-03-01T00:00:00Z'), 'UTC')), '2104-02-29T00:00:00.000Z', '0 0 29 2 * after 2096-03-01');
});

test('nextRun: expressions with both a day of month and a day of week', () => {
  assert.deepEqual(runs('0 0 15 * 1', '2024-12-01T00:00:00Z', 'UTC', 4), [
    '2024-12-02T00:00:00.000Z',
    '2024-12-09T00:00:00.000Z',
    '2024-12-15T00:00:00.000Z',
    '2024-12-16T00:00:00.000Z',
  ]);
  assert.deepEqual(runs('0 0 1,2 * 5', '2024-12-01T12:00:00Z', 'UTC', 3), [
    '2024-12-02T00:00:00.000Z',
    '2024-12-06T00:00:00.000Z',
    '2024-12-13T00:00:00.000Z',
  ]);
});

test('nextRun: 0 0 */2 * 1, 0 0 * * 7 and 0 6 * 12 5', () => {
  assert.deepEqual(runs('0 0 */2 * 1', '2024-12-01T00:00:00Z', 'UTC', 3), [
    '2024-12-09T00:00:00.000Z',
    '2024-12-23T00:00:00.000Z',
    '2025-01-13T00:00:00.000Z',
  ]);
  assert.equal(iso(nextRun('0 0 * * 7', at('2024-12-24T00:00:00Z'), 'UTC')), '2024-12-29T00:00:00.000Z');
  assert.deepEqual(runs('0 6 * 12 5', '2024-12-20T00:00:00Z', 'Asia/Tokyo', 2), [
    '2024-12-26T21:00:00.000Z',
    '2025-12-04T21:00:00.000Z',
  ]);
});

test('nextRun: times between 02:00 and 03:00 on the spring clock changes of Los Angeles and Berlin', () => {
  assert.deepEqual(runs('30 2 * * *', '2024-03-08T12:00:00Z', 'America/Los_Angeles', 3), [
    '2024-03-09T10:30:00.000Z',
    '2024-03-10T10:30:00.000Z',
    '2024-03-11T09:30:00.000Z',
  ]);
  assert.deepEqual(runs('30 2,3 * * *', '2024-03-10T00:00:00Z', 'America/Los_Angeles', 3), [
    '2024-03-10T10:30:00.000Z',
    '2024-03-11T09:30:00.000Z',
    '2024-03-11T10:30:00.000Z',
  ]);
  assert.deepEqual(runs('0 2 * * *', '2024-03-30T00:00:00Z', 'Europe/Berlin', 3), [
    '2024-03-30T01:00:00.000Z',
    '2024-03-31T01:00:00.000Z',
    '2024-04-01T00:00:00.000Z',
  ]);
});

test('nextRun: 01:30 daily in Los Angeles around 2024-11-03, and */30 in Asia/Kolkata', () => {
  assert.deepEqual(runs('30 1 * * *', '2024-11-02T12:00:00Z', 'America/Los_Angeles', 3), [
    '2024-11-03T08:30:00.000Z',
    '2024-11-04T09:30:00.000Z',
    '2024-11-05T09:30:00.000Z',
  ]);
  assert.equal(
    iso(nextRun('30 1 * * *', at('2024-11-03T09:00:00Z'), 'America/Los_Angeles')),
    '2024-11-04T09:30:00.000Z',
    '01:30 after 09:00Z on 2024-11-03',
  );
  assert.deepEqual(runs('*/30 * * * *', '2024-11-03T07:45:00Z', 'Asia/Kolkata', 2), [
    '2024-11-03T08:00:00.000Z',
    '2024-11-03T08:30:00.000Z',
  ]);
});

test('nextRun: 30 February, 31 April and 29 February starting 2024-02-29', () => {
  assert.equal(nextRun('0 0 30 2 *', at('2024-01-01T00:00:00Z'), 'UTC'), null, '0 0 30 2 *');
  assert.equal(nextRun('0 0 31 4 *', at('2024-01-01T00:00:00Z'), 'UTC'), null, '0 0 31 4 *');
  assert.deepEqual(nextRuns('0 0 30 2 *', at('2024-01-01T00:00:00Z'), 'UTC', 3), []);
  assert.equal(iso(nextRun('0 0 29 2 *', at('2024-02-29T00:00:00Z'), 'UTC')), '2028-02-29T00:00:00.000Z');
});

test('nextRuns: counts 0 to 5, a leap-day schedule from 2096 and invalid counts', () => {
  assert.deepEqual(runs('0 */6 * * *', '2024-12-24T05:00:00Z', 'UTC', 5), [
    '2024-12-24T06:00:00.000Z',
    '2024-12-24T12:00:00.000Z',
    '2024-12-24T18:00:00.000Z',
    '2024-12-25T00:00:00.000Z',
    '2024-12-25T06:00:00.000Z',
  ]);
  assert.deepEqual(nextRuns('0 0 * * *', 0, 'UTC', 0), []);
  assert.deepEqual(runs('0 0 29 2 *', '2096-03-01T00:00:00Z', 'UTC', 3), [
    '2104-02-29T00:00:00.000Z',
    '2108-02-29T00:00:00.000Z',
    '2112-02-29T00:00:00.000Z',
  ]);
  for (const count of [-1, 1.5, Number.NaN]) {
    assert.throws(() => nextRuns('0 0 * * *', 0, 'UTC', count), RangeError, 'count ' + count);
  }
});

test('nextRun: invalid expression, unknown zone and non-finite instant throw RangeError', () => {
  assert.throws(() => nextRun('61 * * * *', 0, 'UTC'), RangeError);
  assert.throws(() => nextRun('* * * * *', 0, 'Mars/Olympus_Mons'), RangeError);
  assert.throws(() => nextRun('* * * * *', Number.NaN, 'UTC'), RangeError);
});

test('nextRun: 40 random schedules in Asia/Kolkata, Asia/Kathmandu, Asia/Tokyo and Pacific/Kiritimati', () => {
  const rng = createRng(1224);
  const pick = (items) => items[Math.floor(rng() * items.length)];
  const zones = [
    ['Asia/Kolkata', 330],
    ['Asia/Kathmandu', 345],
    ['Asia/Tokyo', 540],
    ['Pacific/Kiritimati', 840],
  ];
  const minuteField = () => pick(['*', '*/7', '0', '15,45', '5-25/10', '59']);
  const hourField = () => pick(['*', '*/5', '3', '0-2,22', '9-17', '23']);
  const dayField = () => pick(['*', '*', '1', '28-31', '*/9', '13,14']);
  const weekField = () => pick(['*', '*', '1-5', '0,6', '7', '3']);
  let checked = 0;
  for (let i = 0; i < 40; i += 1) {
    const [zone, offset] = pick(zones);
    const expr = [minuteField(), hourField(), dayField(), pick(['*', '*', '2-4', '12']), weekField()].join(' ');
    const schedule = parseCron(expr);
    const matches = (instant) => {
      const wall = new Date(instant + offset * 60_000);
      const dom = schedule.daysOfMonth.includes(wall.getUTCDate());
      const dow = schedule.daysOfWeek.includes(wall.getUTCDay());
      return (
        schedule.minutes.includes(wall.getUTCMinutes()) &&
        schedule.hours.includes(wall.getUTCHours()) &&
        schedule.months.includes(wall.getUTCMonth() + 1) &&
        (schedule.domStar || schedule.dowStar ? dom && dow : dom || dow)
      );
    };
    const after = at('2024-01-01T00:00:00Z') + Math.floor(rng() * 360 * 86_400_000);
    const run = nextRun(expr, after, zone);
    if (run === null) continue;
    const label = expr + ' in ' + zone + ' after ' + iso(after);
    assert.equal(run % 60_000, 0, 'run for ' + label);
    assert.ok(run > after, 'run ' + iso(run) + ' for ' + label);
    assert.ok(matches(run), 'clock at ' + iso(run) + ' for ' + label);
    if (run - after <= 3 * 86_400_000) {
      for (let t = Math.floor(after / 60_000) * 60_000 + 60_000; t < run; t += 60_000) {
        assert.ok(!matches(t), 'clock at ' + iso(t) + ' for ' + label + ', run ' + iso(run));
      }
      checked += 1;
    }
  }
  assert.ok(checked >= 10, 'schedules compared minute by minute: ' + checked);
});

test('nextRuns: 20 random schedules in America/Los_Angeles from March to September 2024', () => {
  const rng = createRng(77);
  const pick = (items) => items[Math.floor(rng() * items.length)];
  let checked = 0;
  for (let i = 0; i < 20; i += 1) {
    const expr = [pick(['0', '30', '*/20']), pick(['1', '2', '3', '1-3', '*']), '*', '*', '*'].join(' ');
    const after = at('2024-03-08T00:00:00Z') + Math.floor(rng() * 200 * 86_400_000);
    const found = nextRuns(expr, after, 'America/Los_Angeles', 6);
    assert.equal(found.length, 6, expr);
    let previous = after;
    for (const run of found) {
      assert.ok(run > previous, 'run ' + iso(run) + ' for ' + expr);
      assert.equal(nextRun(expr, run - 1, 'America/Los_Angeles'), run, 'nextRun one millisecond before ' + iso(run) + ' for ' + expr);
      previous = run;
      checked += 1;
    }
  }
  assert.equal(checked, 120);
});

test('nextRuns: Christmas Eve schedules across zones and clock changes (golden)', () => {
  const fixture = JSON.parse(readFileSync(new URL('./fixtures/cron-schedules.json', import.meta.url), 'utf8'));
  assert.ok(fixture.length >= 10);
  for (const { expr, zone, after, runs: expected } of fixture) {
    assert.deepEqual(runs(expr, after, zone, expected.length), expected, expr + ' in ' + zone + ' after ' + after);
  }
});
