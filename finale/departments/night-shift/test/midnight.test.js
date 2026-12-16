import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addDays,
  dayLengthMinutes,
  localDateOf,
  localMinutesOf,
  utcInstantOfLocalMidnight,
  weekdayOf,
  zonedTimeToInstant,
  zoneOffsetMinutes,
} from '../src/midnight.js';

const at = (text) => Date.parse(text);
const iso = (ms) => new Date(ms).toISOString();
const midnight = (zone, date) => iso(utcInstantOfLocalMidnight(zone, date));
const zoned = (zone, date, minutes) => iso(zonedTimeToInstant(zone, date, minutes));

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

// An independent reading of a zone's clocks, through formatToParts with explicit fields.
const wallFormatters = new Map();
function wallClock(zone, instantMs) {
  let formatter = wallFormatters.get(zone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    wallFormatters.set(zone, formatter);
  }
  const parts = Object.fromEntries(
    formatter
      .formatToParts(instantMs)
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, Number(part.value)]),
  );
  const pad = (n) => String(n).padStart(2, '0');
  const wallMs = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return {
    date: `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`,
    minutes: parts.hour * 60 + parts.minute,
    offsetMinutes: (wallMs - Math.floor(instantMs / 1000) * 1000) / 60_000,
  };
}

const ZONES = [
  'UTC',
  'America/Los_Angeles',
  'America/New_York',
  'America/Sao_Paulo',
  'America/St_Johns',
  'America/Havana',
  'America/Santiago',
  'America/Asuncion',
  'Atlantic/Azores',
  'Europe/London',
  'Europe/Berlin',
  'Europe/Moscow',
  'Africa/Cairo',
  'Asia/Beirut',
  'Asia/Tehran',
  'Asia/Kolkata',
  'Asia/Kathmandu',
  'Asia/Tokyo',
  'Australia/Adelaide',
  'Australia/Lord_Howe',
  'Pacific/Auckland',
  'Pacific/Chatham',
  'Pacific/Kiritimati',
  'Pacific/Pago_Pago',
];

function datesOfYear(year) {
  const dates = [];
  for (let ms = Date.UTC(year, 0, 1); new Date(ms).getUTCFullYear() === year; ms += 86_400_000) {
    dates.push(new Date(ms).toISOString().slice(0, 10));
  }
  return dates;
}

test('zoneOffsetMinutes: 18 zone and instant pairs in winter and summer', () => {
  const christmas = at('2024-12-25T12:00:00Z');
  const expected = [
    ['UTC', christmas, 0],
    ['Asia/Tokyo', christmas, 540],
    ['America/Los_Angeles', christmas, -480],
    ['Pacific/Kiritimati', christmas, 840],
    ['Pacific/Pago_Pago', christmas, -660],
    ['America/Los_Angeles', at('2024-07-01T12:00:00Z'), -420],
    ['Europe/Berlin', at('2024-01-15T12:00:00Z'), 60],
    ['Europe/Berlin', at('2024-07-15T12:00:00Z'), 120],
    ['America/Los_Angeles', at('2024-03-10T09:59:59.999Z'), -480],
    ['America/Los_Angeles', at('2024-03-10T10:00:00.000Z'), -420],
    ['Asia/Kolkata', christmas, 330],
    ['Asia/Kathmandu', christmas, 345],
    ['America/St_Johns', christmas, -210],
    ['Pacific/Chatham', christmas, 825],
    ['Australia/Adelaide', christmas, 630],
    ['Australia/Adelaide', at('2024-07-01T12:00:00Z'), 570],
    ['Australia/Lord_Howe', christmas, 660],
    ['Australia/Lord_Howe', at('2024-07-01T12:00:00Z'), 630],
  ];
  for (const [zone, instant, minutes] of expected) {
    assert.equal(zoneOffsetMinutes(zone, instant), minutes, `${zone} at ${iso(instant)}`);
  }
});

test('zoneOffsetMinutes, utcInstantOfLocalMidnight and weekdayOf: unknown zones, non-finite instants and impossible dates throw RangeError', () => {
  assert.throws(() => zoneOffsetMinutes('Mars/Olympus_Mons', 0), RangeError);
  assert.throws(() => utcInstantOfLocalMidnight('Mars/Olympus_Mons', '2024-12-25'), RangeError);
  assert.throws(() => zoneOffsetMinutes('UTC', Number.NaN), RangeError);
  const badDates = ['2024-02-30', '2023-02-29', '2024-13-01', '2024-2-3', '2024-12-25T00:00', '', '25/12/2024'];
  for (const date of badDates) {
    assert.throws(() => utcInstantOfLocalMidnight('UTC', date), RangeError, `date ${JSON.stringify(date)}`);
    assert.throws(() => weekdayOf(date), RangeError, `weekday of ${JSON.stringify(date)}`);
  }
  assert.equal(midnight('UTC', '2024-02-29'), '2024-02-29T00:00:00.000Z');
});

test('addDays: cases around 2024-02-29, year ends and offsets of up to 400 days', () => {
  const cases = [
    ['2024-12-25', 0, '2024-12-25'],
    ['2024-02-28', 1, '2024-02-29'],
    ['2024-02-29', 1, '2024-03-01'],
    ['2023-02-28', 1, '2023-03-01'],
    ['2023-12-31', 1, '2024-01-01'],
    ['2024-03-01', -1, '2024-02-29'],
    ['2024-01-01', -365, '2023-01-01'],
    ['2024-01-01', -366, '2022-12-31'],
    ['2024-12-25', 7, '2025-01-01'],
    ['2024-12-25', 400, '2026-01-29'],
  ];
  for (const [date, days, expected] of cases) {
    assert.equal(addDays(date, days), expected, `${date} + ${days}`);
  }
  assert.throws(() => addDays('2024-12-25', 1.5), RangeError);
  assert.throws(() => addDays('2024-02-30', 1), RangeError);
});

test('weekdayOf: 2024-12-22, 2024-12-25, 2024-02-29, 2000-01-01, 1970-01-01, 1969-07-20 and 1900-01-01', () => {
  const cases = [
    ['2024-12-22', 0],
    ['2024-12-25', 3],
    ['2024-02-29', 4],
    ['2000-01-01', 6],
    ['1970-01-01', 4],
    ['1969-07-20', 0],
    ['1900-01-01', 1],
  ];
  for (const [date, weekday] of cases) {
    assert.equal(weekdayOf(date), weekday, date);
  }
});

test('zonedTimeToInstant: ordinary times in UTC, Los Angeles, Kolkata, Tokyo and Auckland', () => {
  assert.equal(zoned('UTC', '2024-12-25', 0), '2024-12-25T00:00:00.000Z');
  assert.equal(zoned('America/Los_Angeles', '2024-12-25', 570), '2024-12-25T17:30:00.000Z');
  assert.equal(zoned('Asia/Kolkata', '2024-12-25', 825), '2024-12-25T08:15:00.000Z');
  assert.equal(zoned('Asia/Tokyo', '2024-12-25', 1439), '2024-12-25T14:59:00.000Z');
  assert.equal(zoned('Pacific/Auckland', '2024-12-25', 30), '2024-12-24T11:30:00.000Z');
  assert.equal(zoned('America/Los_Angeles', '2024-03-10', 119), '2024-03-10T09:59:00.000Z');
  assert.equal(zoned('America/Los_Angeles', '2024-03-10', 180), '2024-03-10T10:00:00.000Z');
  for (const minutes of [-1, 1440, 1.5, Number.NaN]) {
    assert.throws(() => zonedTimeToInstant('UTC', '2024-12-25', minutes), RangeError, `minutes ${minutes}`);
  }
});

test('zonedTimeToInstant: wall times inside the spring clock change in Los Angeles, Berlin and Lord_Howe', () => {
  assert.equal(zoned('America/Los_Angeles', '2024-03-10', 120), '2024-03-10T10:00:00.000Z');
  assert.equal(zoned('America/Los_Angeles', '2024-03-10', 150), '2024-03-10T10:30:00.000Z');
  assert.equal(zoned('America/Los_Angeles', '2024-03-10', 179), '2024-03-10T10:59:00.000Z');
  assert.equal(zoned('Europe/Berlin', '2024-03-31', 150), '2024-03-31T01:30:00.000Z');
  assert.equal(zoned('Australia/Lord_Howe', '2024-10-06', 135), '2024-10-05T15:45:00.000Z');
});

test('zonedTimeToInstant: wall times inside the autumn clock change in Los Angeles, Berlin and Lord_Howe', () => {
  assert.equal(zoned('America/Los_Angeles', '2024-11-03', 90), '2024-11-03T08:30:00.000Z');
  assert.equal(zoned('Europe/Berlin', '2024-10-27', 150), '2024-10-27T00:30:00.000Z');
  assert.equal(zoned('Australia/Lord_Howe', '2024-04-07', 105), '2024-04-06T14:45:00.000Z');
  assert.equal(zoned('America/Los_Angeles', '2024-11-03', 120), '2024-11-03T10:00:00.000Z');
});

test('utcInstantOfLocalMidnight: UTC, Tokyo, Los Angeles, Kiritimati and Pago_Pago', () => {
  const cases = [
    ['UTC', '2024-12-25', '2024-12-25T00:00:00.000Z'],
    ['Asia/Tokyo', '2024-12-25', '2024-12-24T15:00:00.000Z'],
    ['America/Los_Angeles', '2024-12-25', '2024-12-25T08:00:00.000Z'],
    ['America/Los_Angeles', '2024-07-01', '2024-07-01T07:00:00.000Z'],
    ['Pacific/Kiritimati', '2024-12-25', '2024-12-24T10:00:00.000Z'],
    ['Pacific/Pago_Pago', '2024-12-25', '2024-12-25T11:00:00.000Z'],
  ];
  for (const [zone, date, expected] of cases) assert.equal(midnight(zone, date), expected, `${zone} ${date}`);
});

test('utcInstantOfLocalMidnight: Kolkata, Kathmandu, Adelaide, St_Johns, Chatham and Lord_Howe', () => {
  const cases = [
    ['Asia/Kolkata', '2024-12-25', '2024-12-24T18:30:00.000Z'],
    ['Asia/Kathmandu', '2024-12-25', '2024-12-24T18:15:00.000Z'],
    ['Australia/Adelaide', '2024-12-25', '2024-12-24T13:30:00.000Z'],
    ['America/St_Johns', '2024-12-25', '2024-12-25T03:30:00.000Z'],
    ['Pacific/Chatham', '2024-12-25', '2024-12-24T10:15:00.000Z'],
    ['Australia/Lord_Howe', '2024-12-25', '2024-12-24T13:00:00.000Z'],
  ];
  for (const [zone, date, expected] of cases) assert.equal(midnight(zone, date), expected, `${zone} ${date}`);
});

test('utcInstantOfLocalMidnight: Los Angeles and Berlin around their 2024 clock changes', () => {
  const cases = [
    ['America/Los_Angeles', '2024-03-10', '2024-03-10T08:00:00.000Z'],
    ['America/Los_Angeles', '2024-03-11', '2024-03-11T07:00:00.000Z'],
    ['America/Los_Angeles', '2024-11-03', '2024-11-03T07:00:00.000Z'],
    ['America/Los_Angeles', '2024-11-04', '2024-11-04T08:00:00.000Z'],
    ['Europe/Berlin', '2024-03-31', '2024-03-30T23:00:00.000Z'],
    ['Europe/Berlin', '2024-04-01', '2024-03-31T22:00:00.000Z'],
    ['Europe/Berlin', '2024-10-27', '2024-10-26T22:00:00.000Z'],
    ['Europe/Berlin', '2024-10-28', '2024-10-27T23:00:00.000Z'],
  ];
  for (const [zone, date, expected] of cases) assert.equal(midnight(zone, date), expected, `${zone} ${date}`);
});

test('utcInstantOfLocalMidnight: Auckland around its 2024 clock changes', () => {
  const cases = [
    ['Pacific/Auckland', '2024-04-07', '2024-04-06T11:00:00.000Z'],
    ['Pacific/Auckland', '2024-04-08', '2024-04-07T12:00:00.000Z'],
    ['Pacific/Auckland', '2024-09-29', '2024-09-28T12:00:00.000Z'],
    ['Pacific/Auckland', '2024-09-30', '2024-09-29T11:00:00.000Z'],
  ];
  for (const [zone, date, expected] of cases) assert.equal(midnight(zone, date), expected, `${zone} ${date}`);
});

test('utcInstantOfLocalMidnight: Havana and Beirut around their 2024 clock changes at midnight', () => {
  assert.equal(midnight('America/Havana', '2024-03-10'), '2024-03-10T05:00:00.000Z');
  assert.equal(midnight('America/Havana', '2024-03-11'), '2024-03-11T04:00:00.000Z');
  assert.equal(midnight('Asia/Beirut', '2024-03-31'), '2024-03-30T22:00:00.000Z');
  assert.equal(midnight('Asia/Beirut', '2024-04-01'), '2024-03-31T21:00:00.000Z');
  assert.equal(midnight('America/Havana', '2024-11-03'), '2024-11-03T04:00:00.000Z');
  assert.equal(midnight('America/Havana', '2024-11-04'), '2024-11-04T05:00:00.000Z');
});

test('dayLengthMinutes: ordinary days and clock change days in seven zones', () => {
  const cases = [
    ['America/Los_Angeles', '2024-06-15', 1440],
    ['Asia/Kolkata', '2024-12-25', 1440],
    ['America/Los_Angeles', '2024-03-10', 1380],
    ['America/Los_Angeles', '2024-11-03', 1500],
    ['Pacific/Auckland', '2024-04-07', 1500],
    ['Pacific/Auckland', '2024-09-29', 1380],
    ['Asia/Beirut', '2024-03-31', 1380],
    ['America/Havana', '2024-11-03', 1500],
    ['Australia/Lord_Howe', '2024-10-06', 1410],
    ['Australia/Lord_Howe', '2024-04-07', 1470],
  ];
  for (const [zone, date, minutes] of cases) assert.equal(dayLengthMinutes(zone, date), minutes, `${zone} ${date}`);
});

test('localDateOf: Tokyo, Los Angeles, Kiritimati, Pago_Pago and UTC', () => {
  assert.equal(localDateOf('Asia/Tokyo', at('2024-12-24T16:00:00Z')), '2024-12-25');
  assert.equal(localDateOf('America/Los_Angeles', at('2024-12-25T03:00:00Z')), '2024-12-24');
  assert.equal(localDateOf('Pacific/Kiritimati', at('2024-12-31T10:00:00Z')), '2025-01-01');
  assert.equal(localDateOf('Pacific/Pago_Pago', at('2024-12-25T00:00:00Z')), '2024-12-24');
  assert.equal(localDateOf('UTC', at('2024-02-29T23:59:59.999Z')), '2024-02-29');
});

test('localDateOf: the first instant of a day and the millisecond before it in five zones', () => {
  const days = [
    ['Asia/Kolkata', '2024-12-25', '2024-12-24'],
    ['Pacific/Chatham', '2024-12-25', '2024-12-24'],
    ['Asia/Beirut', '2024-03-31', '2024-03-30'],
    ['America/Los_Angeles', '2024-03-10', '2024-03-09'],
    ['America/Havana', '2024-11-03', '2024-11-02'],
  ];
  for (const [zone, date, previous] of days) {
    const start = utcInstantOfLocalMidnight(zone, date);
    assert.equal(localDateOf(zone, start), date, `${zone} at the start of ${date}`);
    assert.equal(localDateOf(zone, start - 1), previous, `${zone} one millisecond before ${date} starts`);
  }
});

test('localMinutesOf: Los Angeles, Kolkata, Kathmandu and Berlin around minute boundaries and clock changes', () => {
  const cases = [
    ['America/Los_Angeles', '2024-12-25T17:30:00Z', 570],
    ['Asia/Kolkata', '2024-12-24T18:30:00Z', 0],
    ['Asia/Kolkata', '2024-12-24T18:29:59.999Z', 1439],
    ['Asia/Kathmandu', '2024-12-25T00:00:00Z', 345],
    ['America/Los_Angeles', '2024-03-10T09:59:59.999Z', 119],
    ['America/Los_Angeles', '2024-03-10T10:00:00Z', 180],
    ['Europe/Berlin', '2024-10-27T00:30:00Z', 150],
    ['Europe/Berlin', '2024-10-27T01:30:00Z', 150],
  ];
  for (const [zone, instant, minutes] of cases) {
    assert.equal(localMinutesOf(zone, at(instant)), minutes, `${zone} at ${instant}`);
  }
});

test('utcInstantOfLocalMidnight: every day of 2024 in 24 zones, plus Sao_Paulo 2018 and 2019 and Tehran 2021 and 2022', () => {
  const days = datesOfYear(2024);
  const extra = [
    ['America/Sao_Paulo', datesOfYear(2018)],
    ['America/Sao_Paulo', datesOfYear(2019)],
    ['Asia/Tehran', datesOfYear(2021)],
    ['Asia/Tehran', datesOfYear(2022)],
  ];
  const cases = [...ZONES.map((zone) => [zone, days]), ...extra];
  for (const [zone, dates] of cases) {
    for (const date of dates) {
      const start = utcInstantOfLocalMidnight(zone, date);
      assert.equal(wallClock(zone, start).date, date, `${zone} ${date}: wall date at ${iso(start)}`);
      assert.notEqual(wallClock(zone, start - 1).date, date, `${zone} ${date}: wall date one millisecond before ${iso(start)}`);
    }
  }
});

test('localDateOf and localMinutesOf: 600 random instants in 24 zones', () => {
  const rng = createRng(20241224);
  const from = at('1955-01-01T00:00:00Z');
  const span = at('2045-01-01T00:00:00Z') - from;
  for (let i = 0; i < 600; i += 1) {
    const zone = ZONES[Math.floor(rng() * ZONES.length)];
    const instant = from + Math.floor(rng() * span);
    const clocks = wallClock(zone, instant);
    const label = `${zone} at ${iso(instant)}`;
    assert.equal(localDateOf(zone, instant), clocks.date, `date, ${label}`);
    assert.equal(localMinutesOf(zone, instant), clocks.minutes, `minutes, ${label}`);
  }
});

test('zonedTimeToInstant: every fifth minute of the days with an offset change in 24 zones', () => {
  let checked = 0;
  for (const zone of ZONES) {
    let previous = wallClock(zone, at('2023-12-31T00:00:00Z')).offsetMinutes;
    for (const date of datesOfYear(2024)) {
      const dayStart = utcInstantOfLocalMidnight(zone, date);
      const current = wallClock(zone, dayStart + 20 * 3_600_000).offsetMinutes;
      if (current === previous) continue;
      previous = current;
      for (let minutes = 0; minutes < 1440; minutes += 5) {
        const instant = zonedTimeToInstant(zone, date, minutes);
        const label = `${zone} ${date} minute ${minutes} gave ${iso(instant)}`;
        const shown = wallClock(zone, instant);
        const requested = { date, minutes };
        if (shown.date === requested.date && shown.minutes === requested.minutes) {
          for (const back of [30, 60, 120]) {
            const earlier = wallClock(zone, instant - back * 60_000);
            const same = earlier.date === date && earlier.minutes === minutes;
            assert.equal(same, false, `${back} minutes earlier, ${label}`);
          }
        } else {
          const jump = shown.offsetMinutes - wallClock(zone, instant - 6 * 3_600_000).offsetMinutes;
          assert.ok(jump > 0, `offset change, ${label}`);
          assert.equal(shown.date === date ? shown.minutes - minutes : NaN, jump, `minutes shown, ${label}`);
        }
        checked += 1;
      }
    }
  }
  assert.ok(checked > 1000, `wall times checked: ${checked}`);
});
