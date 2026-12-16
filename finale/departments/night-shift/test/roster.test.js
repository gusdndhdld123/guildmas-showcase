import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { dayLengthMinutes, localDateOf, localMinutesOf, weekdayOf } from '../src/midnight.js';
import { parseShift } from '../src/intervals.js';
import { expandRoster, findOverlaps, minutesPerDate } from '../src/roster.js';

const at = (text) => Date.parse(text);
const iso = (ms) => new Date(ms).toISOString();
const rows = (shifts) => shifts.map(({ who, date, start, end }) => [who, date, iso(start), iso(end)]);
const fixture = (name) => JSON.parse(readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8'));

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

test('expandRoster: five entries over 2024-12-23 to 2024-12-29 in UTC', () => {
  const entries = [
    { who: 'Pip', days: [1, 2, 3, 4, 5], shift: '08:00-16:00' },
    { who: 'Ada', days: [1], shift: '08:00-12:00' },
    { who: 'Pip', days: [1], shift: '08:00-10:00' },
    { who: 'abe', days: [1], shift: '08:00-09:00' },
    { who: 'Zed', days: [1], shift: '08:00-09:00' },
  ];
  const shifts = expandRoster(entries, { zone: 'UTC', from: '2024-12-23', to: '2024-12-29' });
  assert.deepEqual(rows(shifts), [
    ['Ada', '2024-12-23', '2024-12-23T08:00:00.000Z', '2024-12-23T12:00:00.000Z'],
    ['Pip', '2024-12-23', '2024-12-23T08:00:00.000Z', '2024-12-23T10:00:00.000Z'],
    ['Pip', '2024-12-23', '2024-12-23T08:00:00.000Z', '2024-12-23T16:00:00.000Z'],
    ['Zed', '2024-12-23', '2024-12-23T08:00:00.000Z', '2024-12-23T09:00:00.000Z'],
    ['abe', '2024-12-23', '2024-12-23T08:00:00.000Z', '2024-12-23T09:00:00.000Z'],
    ['Pip', '2024-12-24', '2024-12-24T08:00:00.000Z', '2024-12-24T16:00:00.000Z'],
    ['Pip', '2024-12-25', '2024-12-25T08:00:00.000Z', '2024-12-25T16:00:00.000Z'],
    ['Pip', '2024-12-26', '2024-12-26T08:00:00.000Z', '2024-12-26T16:00:00.000Z'],
    ['Pip', '2024-12-27', '2024-12-27T08:00:00.000Z', '2024-12-27T16:00:00.000Z'],
  ]);
});

test('expandRoster: Sunday and Saturday night shifts in Asia/Kolkata from 2024-12-21 to 2024-12-29', () => {
  const entries = [{ who: 'Owl', days: [0, 6], shift: '22:00-06:00' }];
  const shifts = expandRoster(entries, { zone: 'Asia/Kolkata', from: '2024-12-21', to: '2024-12-29' });
  assert.deepEqual(rows(shifts), [
    ['Owl', '2024-12-21', '2024-12-21T16:30:00.000Z', '2024-12-22T00:30:00.000Z'],
    ['Owl', '2024-12-22', '2024-12-22T16:30:00.000Z', '2024-12-23T00:30:00.000Z'],
    ['Owl', '2024-12-28', '2024-12-28T16:30:00.000Z', '2024-12-29T00:30:00.000Z'],
    ['Owl', '2024-12-29', '2024-12-29T16:30:00.000Z', '2024-12-30T00:30:00.000Z'],
  ]);
  const single = expandRoster([{ who: 'Owl', days: [3], shift: '09:00-10:00' }], { zone: 'UTC', from: '2024-12-25', to: '2024-12-25' });
  assert.equal(single.length, 1);
  assert.deepEqual(expandRoster([], { zone: 'UTC', from: '2024-12-25', to: '2024-12-26' }), []);
});

test('expandRoster: a Saturday 22:00-06:00 shift on the nights of the clock changes in Los Angeles', () => {
  const night = [{ who: 'Owl', days: [6], shift: '22:00-06:00' }];
  const la = { zone: 'America/Los_Angeles' };
  const spring = expandRoster(night, { ...la, from: '2024-03-09', to: '2024-03-09' });
  assert.deepEqual(rows(spring), [['Owl', '2024-03-09', '2024-03-10T06:00:00.000Z', '2024-03-10T13:00:00.000Z']]);
  const autumn = expandRoster(night, { ...la, from: '2024-11-02', to: '2024-11-02' });
  assert.deepEqual(rows(autumn), [['Owl', '2024-11-02', '2024-11-03T05:00:00.000Z', '2024-11-03T14:00:00.000Z']]);
});

test('expandRoster: shifts starting at 02:30 on 2024-03-10 and 01:30 on 2024-11-03 in Los Angeles', () => {
  const la = { zone: 'America/Los_Angeles' };
  const skipped = expandRoster([{ who: 'Elf', days: [0], shift: '02:30-10:30' }], { ...la, from: '2024-03-10', to: '2024-03-10' });
  assert.deepEqual(rows(skipped), [['Elf', '2024-03-10', '2024-03-10T10:30:00.000Z', '2024-03-10T17:30:00.000Z']]);
  const repeated = expandRoster([{ who: 'Elf', days: [0], shift: '01:30-05:30' }], { ...la, from: '2024-11-03', to: '2024-11-03' });
  assert.deepEqual(rows(repeated), [['Elf', '2024-11-03', '2024-11-03T08:30:00.000Z', '2024-11-03T13:30:00.000Z']]);
});

test('expandRoster: invalid input throws RangeError and frozen input is accepted', () => {
  const entries = Object.freeze([Object.freeze({ who: 'Elf', days: Object.freeze([1]), shift: '08:00-16:00' })]);
  const range = { zone: 'UTC', from: '2024-12-23', to: '2024-12-24' };
  assert.throws(() => expandRoster(entries, { ...range, zone: 'Mars/Olympus_Mons' }), RangeError);
  assert.throws(() => expandRoster(entries, { ...range, from: '2024-12-25' }), RangeError, 'from 2024-12-25 to 2024-12-24');
  assert.throws(() => expandRoster(entries, { ...range, to: '2024-12-32' }), RangeError);
  assert.throws(() => expandRoster([{ who: 'Elf', days: [7], shift: '08:00-16:00' }], range), RangeError);
  assert.throws(() => expandRoster([{ who: 'Elf', days: [1.5], shift: '08:00-16:00' }], range), RangeError);
  assert.throws(() => expandRoster([{ who: 'Elf', days: [1], shift: '8:00-16:00' }], range), RangeError);
  assert.equal(expandRoster(entries, range).length, 1);
});

test('minutesPerDate: overnight, overlapping, empty and multi-day shifts in UTC and Asia/Kolkata', () => {
  const shifts = [
    { start: at('2024-12-24T22:00:00Z'), end: at('2024-12-25T06:00:00Z') },
    { start: at('2024-12-25T05:00:00Z'), end: at('2024-12-25T07:30:00Z') },
    { start: at('2024-12-27T12:00:00Z'), end: at('2024-12-27T12:00:00Z') },
  ];
  assert.deepEqual(minutesPerDate(shifts, 'UTC'), [
    { date: '2024-12-24', minutes: 120 },
    { date: '2024-12-25', minutes: 360 + 150 },
  ]);
  assert.deepEqual(minutesPerDate(shifts, 'Asia/Kolkata'), [
    { date: '2024-12-25', minutes: 480 + 150 },
  ]);
  assert.deepEqual(minutesPerDate([], 'UTC'), []);

  const long = [
    { start: at('2024-12-24T12:00:00Z'), end: at('2024-12-26T12:00:00Z') },
    { start: at('2024-12-30T23:59:00Z'), end: at('2025-01-01T00:01:00Z') },
  ];
  assert.deepEqual(minutesPerDate(long, 'UTC'), [
    { date: '2024-12-24', minutes: 720 },
    { date: '2024-12-25', minutes: 1440 },
    { date: '2024-12-26', minutes: 720 },
    { date: '2024-12-30', minutes: 1 },
    { date: '2024-12-31', minutes: 1440 },
    { date: '2025-01-01', minutes: 1 },
  ]);
  assert.throws(() => minutesPerDate([{ start: 10 * 60_000, end: 5 * 60_000 }], 'UTC'), RangeError);
  assert.throws(() => minutesPerDate(long, 'Mars/Olympus_Mons'), RangeError);
});

test('minutesPerDate: shifts over the clock changes in Los Angeles', () => {
  const la = 'America/Los_Angeles';
  assert.deepEqual(minutesPerDate([{ start: at('2024-03-10T06:00:00Z'), end: at('2024-03-10T13:00:00Z') }], la), [
    { date: '2024-03-09', minutes: 120 },
    { date: '2024-03-10', minutes: 300 },
  ]);
  assert.deepEqual(minutesPerDate([{ start: at('2024-11-03T05:00:00Z'), end: at('2024-11-03T14:00:00Z') }], la), [
    { date: '2024-11-02', minutes: 120 },
    { date: '2024-11-03', minutes: 420 },
  ]);
  assert.deepEqual(minutesPerDate([{ start: at('2024-03-10T08:00:00Z'), end: at('2024-03-11T07:00:00Z') }], la), [
    { date: '2024-03-10', minutes: 1380 },
  ]);
  assert.deepEqual(minutesPerDate([{ start: at('2024-11-03T07:00:00Z'), end: at('2024-11-04T08:00:00Z') }], la), [
    { date: '2024-11-03', minutes: 1500 },
  ]);
});

test('findOverlaps: shifts of Pip and Ada, adjacent and empty ranges, and an invalid range', () => {
  const shifts = [
    { who: 'Pip', start: 100, end: 200 },
    { who: 'Ada', start: 150, end: 250 },
    { who: 'Pip', start: 180, end: 300 },
    { who: 'Ada', start: 260, end: 270 },
    { who: 'Pip', start: 190, end: 195 },
    { who: 'Ada', start: 249, end: 261 },
  ];
  assert.deepEqual(findOverlaps(shifts), [
    [0, 2],
    [0, 4],
    [1, 5],
    [2, 4],
    [3, 5],
  ]);
  const edge = Object.freeze([
    Object.freeze({ who: 'Pip', start: 100, end: 200 }),
    Object.freeze({ who: 'Pip', start: 200, end: 300 }),
    Object.freeze({ who: 'Pip', start: 150, end: 150 }),
    Object.freeze({ who: 'Ada', start: 100, end: 300 }),
    Object.freeze({ who: 'Pip', start: 300, end: 300 }),
  ]);
  assert.deepEqual(findOverlaps(edge), [], 'adjacent, empty and other-person ranges');
  assert.deepEqual(findOverlaps([]), []);
  assert.throws(() => findOverlaps([{ who: 'Pip', start: 5, end: 4 }]), RangeError);
});

test('findOverlaps: 25 random rosters of 60 shifts', () => {
  const rng = createRng(31337);
  const names = ['Pip', 'Ada', 'Zed', 'abe'];
  let pairsSeen = 0;
  for (let round = 0; round < 25; round += 1) {
    const shifts = Array.from({ length: 60 }, () => {
      const start = Math.floor(rng() * 1000);
      return { who: names[Math.floor(rng() * names.length)], start, end: start + Math.floor(rng() * 80) };
    });
    const expected = [];
    for (let i = 0; i < shifts.length; i += 1) {
      for (let j = i + 1; j < shifts.length; j += 1) {
        const a = shifts[i];
        const b = shifts[j];
        if (a.who === b.who && Math.max(a.start, b.start) < Math.min(a.end, b.end)) expected.push([i, j]);
      }
    }
    pairsSeen += expected.length;
    assert.deepEqual(findOverlaps(shifts), expected, 'round ' + round);
  }
  assert.ok(pairsSeen > 100, 'overlapping pairs generated: ' + pairsSeen);
});

test('expandRoster: 12 random rosters in 5 zones from 2024-10-20 to 2024-11-12', () => {
  const rng = createRng(2024);
  const zones = ['America/Los_Angeles', 'Europe/Berlin', 'Asia/Kolkata', 'Pacific/Auckland', 'America/St_Johns'];
  const shiftTexts = ['08:00-16:00', '22:00-06:00', '16:00-24:00', '00:00-08:00', '23:30-00:30', '06:15-14:45', '12:00-11:59'];
  let checked = 0;
  for (let round = 0; round < 12; round += 1) {
    const zone = zones[round % zones.length];
    const entries = Array.from({ length: 4 }, (_, i) => ({
      who: 'elf' + i,
      days: [0, 1, 2, 3, 4, 5, 6].filter(() => rng() < 0.5),
      shift: shiftTexts[Math.floor(rng() * shiftTexts.length)],
    }));
    const shifts = expandRoster(entries, { zone, from: '2024-10-20', to: '2024-11-12' });
    for (const { who, date, start, end } of shifts) {
      const entry = entries.find((candidate) => candidate.who === who);
      const label = zone + ' ' + who + ' ' + date;
      assert.ok(end > start, 'start and end, ' + label);
      assert.ok(entry.days.includes(weekdayOf(date)), 'weekday of the date, ' + label);
      assert.equal(localDateOf(zone, start), date, 'local date of the start, ' + label);
      const { start: from, end: to } = parseShift(entry.shift);
      const endDate = localDateOf(zone, end - 1);
      const quiet = [date, endDate].every((day) => dayLengthMinutes(zone, day) === 1440);
      if (quiet) {
        assert.equal(localMinutesOf(zone, start), from, 'local minutes of the start, ' + label);
        assert.equal((end - start) / 60_000, to - from, 'duration in minutes, ' + label);
        checked += 1;
      }
    }
    for (let i = 1; i < shifts.length; i += 1) {
      assert.ok(shifts[i - 1].start <= shifts[i].start, 'order at index ' + i + ', ' + zone);
    }
    const days = Math.round((at('2024-11-12T12:00:00Z') - at('2024-10-20T12:00:00Z')) / 86_400_000) + 1;
    let wanted = 0;
    for (let k = 0; k < days; k += 1) {
      const weekday = (weekdayOf('2024-10-20') + k) % 7;
      wanted += entries.filter((entry) => entry.days.includes(weekday)).length;
    }
    assert.equal(shifts.length, wanted, 'number of shifts in ' + zone);
  }
  assert.ok(checked > 100, 'shifts compared with the wall clock: ' + checked);
});

test('minutesPerDate: 200 back-to-back random shifts in 4 zones', () => {
  const rng = createRng(555);
  const zones = ['America/Los_Angeles', 'Australia/Lord_Howe', 'Asia/Kathmandu', 'Europe/London'];
  for (const zone of zones) {
    const shifts = [];
    let cursor = at('2024-03-01T00:00:00Z');
    let total = 0;
    for (let i = 0; i < 200; i += 1) {
      cursor += Math.floor(rng() * 3 * 60) * 60_000;
      const length = (1 + Math.floor(rng() * 20 * 60)) * 60_000;
      shifts.push({ start: cursor, end: cursor + length });
      cursor += length;
      total += length / 60_000;
    }
    const perDate = minutesPerDate(shifts, zone);
    assert.equal(perDate.reduce((sum, day) => sum + day.minutes, 0), total, 'total minutes in ' + zone);
    for (const { date, minutes } of perDate) {
      assert.ok(minutes > 0 && minutes <= dayLengthMinutes(zone, date), zone + ' ' + date + ' minutes: ' + minutes);
    }
    for (let i = 1; i < perDate.length; i += 1) assert.ok(perDate[i - 1].date < perDate[i].date, 'date order in ' + zone);
  }
});

test('expandRoster: the Los Angeles roster fixture (golden)', () => {
  const { entries, zone, from, to, shifts } = fixture('roster-la.json');
  const result = expandRoster(entries, { zone, from, to });
  assert.equal(result.length, shifts.length);
  assert.deepEqual(rows(result), shifts);
});

test('minutesPerDate: the roster minutes fixture (golden)', () => {
  const { zone, shifts, daily } = fixture('roster-minutes.json');
  const input = shifts.map(({ start, end }) => ({ start: at(start), end: at(end) }));
  assert.deepEqual(minutesPerDate(input, zone), daily);
});
