import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GraphError } from '../src/graph.js';
import {
  addWorkDays,
  formatDate,
  isWorkingDay,
  parseDate,
  scheduleOnCalendar,
  workDaysBetween,
  workingDaysIn,
} from '../src/calendar.js';

const job = (id, duration, ...deps) => ({ id, duration, deps });

function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = (random, low, high) => low + Math.floor(random() * (high - low + 1));

// Independent of the code under test: calendar text straight from the platform.
const isoOf = (day) => new Date(day * 86_400_000).toISOString().slice(0, 10);

test('parseDate: day numbers around 1970-01-01', () => {
  assert.equal(parseDate('1970-01-01'), 0);
  assert.equal(parseDate('1970-01-02'), 1);
  assert.equal(parseDate('1969-12-31'), -1);
  assert.equal(parseDate('2000-03-01'), 11_017);
  assert.equal(parseDate('2026-12-25'), 20_812);
});

test('formatDate: round trip with parseDate', () => {
  assert.equal(formatDate(0), '1970-01-01');
  assert.equal(formatDate(-1), '1969-12-31');
  assert.equal(formatDate(11_016), '2000-02-29');
  assert.equal(formatDate(20_812), '2026-12-25');
  const random = seeded(12);
  for (let round = 0; round < 400; round += 1) {
    const day = pick(random, -150_000, 800_000);
    assert.equal(formatDate(day), isoOf(day), `day ${day}`);
    assert.equal(parseDate(isoOf(day)), day, `date ${isoOf(day)}`);
  }
});

test('parseDate: February 29 in 1900, 2000, 2028 and 2100', () => {
  const februaryLength = (year) => parseDate(`${year}-03-01`) - parseDate(`${year}-02-01`);
  assert.deepEqual([1900, 2000, 2026, 2028, 2100].map(februaryLength), [28, 29, 28, 29, 28]);
  assert.equal(parseDate('2028-02-29') + 1, parseDate('2028-03-01'));
  assert.throws(() => parseDate('1900-02-29'), RangeError);
  assert.throws(() => parseDate('2100-02-29'), RangeError);
});

test('parseDate and formatDate: invalid input', () => {
  for (const text of ['2027-02-29', '2026-13-01', '2026-00-10', '2026-04-31', '2026-1-5', '26-01-05', '2026-12-25T00:00', 'tomorrow', '', ' 2026-12-25']) {
    assert.throws(() => parseDate(text), RangeError, JSON.stringify(text));
  }
  for (const value of [20_260_101, null, undefined, new Date(0)]) {
    assert.throws(() => parseDate(value), RangeError, String(value));
  }
  for (const day of [1.5, Number.NaN, Infinity, 1e9, -1e9]) {
    assert.throws(() => formatDate(day), RangeError, String(day));
  }
});

test('isWorkingDay: weekdays, weekend days and a holiday', () => {
  assert.equal(isWorkingDay('2026-12-21'), true, 'Monday');
  assert.equal(isWorkingDay('2026-12-19'), false, 'Saturday');
  assert.equal(isWorkingDay('2026-12-20'), false, 'Sunday');
  assert.equal(isWorkingDay('1969-12-31'), true, 'a Wednesday before 1970');
  assert.equal(isWorkingDay('1969-12-28'), false, 'a Sunday before 1970');
  assert.equal(isWorkingDay('2026-12-25'), true, 'a Friday without a holiday');
  assert.equal(isWorkingDay('2026-12-25', { holidays: ['2026-12-25'] }), false);
  assert.equal(isWorkingDay('2026-12-25', { holidays: ['2026-12-24', '2026-12-26'] }), true);
});

test('isWorkingDay: custom weekend definitions', () => {
  const gulf = { weekend: [5, 6] };
  assert.equal(isWorkingDay('2026-12-25', gulf), false, 'Friday');
  assert.equal(isWorkingDay('2026-12-26', gulf), false, 'Saturday');
  assert.equal(isWorkingDay('2026-12-27', gulf), true, 'Sunday');
  assert.equal(isWorkingDay('2026-12-19', { weekend: [] }), true, 'seven-day week');
  assert.throws(() => isWorkingDay('2026-12-21', { weekend: [0, 1, 2, 3, 4, 5, 6] }), RangeError, 'no working day at all');
  assert.throws(() => isWorkingDay('2026-12-21', { weekend: [7] }), RangeError);
  assert.throws(() => isWorkingDay('2026-12-21', { holidays: ['2026-02-30'] }), RangeError);
});

test('addWorkDays: dates around weekends, holidays and year ends', () => {
  assert.equal(addWorkDays('2026-12-18', 1), '2026-12-21', 'Friday plus one');
  assert.equal(addWorkDays('2026-12-21', 5), '2026-12-28');
  assert.equal(addWorkDays('2026-12-21', 5, { holidays: ['2026-12-25'] }), '2026-12-29');
  assert.equal(addWorkDays('2026-12-24', 1, { weekend: [5, 6] }), '2026-12-27');
  assert.equal(addWorkDays('2028-02-28', 2), '2028-03-01', 'through a leap day');
  assert.equal(addWorkDays('2026-12-30', 3), '2027-01-04', 'across the new year');
});

test('addWorkDays: zero and two days from a Saturday and a holiday', () => {
  assert.equal(addWorkDays('2026-12-21', 0), '2026-12-21');
  assert.equal(addWorkDays('2026-12-19', 0), '2026-12-21', 'Saturday');
  assert.equal(addWorkDays('2026-12-25', 0, { holidays: ['2026-12-25'] }), '2026-12-28', 'holiday before the weekend');
  assert.equal(addWorkDays('2026-12-19', 2), '2026-12-23', 'Saturday plus two');
});

test('workDaysBetween: ranges around weekends and holidays', () => {
  assert.equal(workDaysBetween('2026-12-21', '2026-12-28'), 5);
  assert.equal(workDaysBetween('2026-12-21', '2026-12-28', { holidays: ['2026-12-25'] }), 4);
  assert.equal(workDaysBetween('2026-12-18', '2026-12-21'), 1, 'Friday to Monday');
  assert.equal(workDaysBetween('2026-12-19', '2026-12-21'), 0, 'a weekend');
  assert.equal(workDaysBetween('2026-12-21', '2026-12-21'), 0);
  assert.equal(workDaysBetween('2026-12-28', '2026-12-21'), 0, 'reversed range');
  assert.equal(workDaysBetween('2026-12-18', '2027-01-05'), 12);
  assert.equal(workDaysBetween('2026-12-18', '2027-01-05', { holidays: ['2026-12-25', '2027-01-01'] }), 10);
});

test('workDaysBetween, workingDaysIn and addWorkDays: generated calendars', () => {
  const random = seeded(2027);
  const origin = parseDate('2026-06-01');
  for (let round = 0; round < 60; round += 1) {
    const calendar = {
      weekend: random() < 0.5 ? undefined : [pick(random, 0, 6), pick(random, 0, 6)],
      holidays: Array.from({ length: pick(random, 0, 25) }, () => isoOf(origin + pick(random, 0, 400))),
    };
    const from = origin + pick(random, 0, 200);
    const to = from + pick(random, 0, 150);
    const working = [];
    for (let day = from; day < to; day += 1) if (isWorkingDay(isoOf(day), calendar)) working.push(isoOf(day));
    assert.equal(workDaysBetween(isoOf(from), isoOf(to), calendar), working.length, `round ${round}: count`);
    assert.deepEqual(workingDaysIn(isoOf(from), isoOf(to), calendar), working, `round ${round}: list`);

    const ahead = [];
    for (let day = from; ahead.length < 40; day += 1) if (isWorkingDay(isoOf(day), calendar)) ahead.push(isoOf(day));
    for (const n of [0, 1, 5, 17, 39]) {
      assert.equal(addWorkDays(isoOf(from), n, calendar), ahead[n], `round ${round}: ${n} working days after ${isoOf(from)}`);
    }
  }
});

test('scheduleOnCalendar: three-task plan from 2026-12-24 with a holiday', () => {
  const calendar = { holidays: ['2026-12-25'] };
  const tasks = [job('a', 3), job('b', 2, 'a'), job('gate', 0, 'b')];
  assert.deepEqual(scheduleOnCalendar(tasks, '2026-12-24', calendar), {
    makespan: 5,
    finishDate: '2026-12-31',
    tasks: [
      { id: 'a', start: 0, finish: 3, startDate: '2026-12-24', finishDate: '2026-12-29' },
      { id: 'b', start: 3, finish: 5, startDate: '2026-12-30', finishDate: '2026-12-31' },
      { id: 'gate', start: 5, finish: 5, startDate: '2027-01-01', finishDate: '2027-01-01' },
    ],
  });
});

test('scheduleOnCalendar: two-task plan with a Saturday start date', () => {
  const result = scheduleOnCalendar([job('a', 1), job('b', 1, 'a')], '2026-12-19');
  assert.deepEqual(
    result.tasks.map(({ startDate, finishDate }) => [startDate, finishDate]),
    [['2026-12-21', '2026-12-21'], ['2026-12-22', '2026-12-22']],
  );
  assert.equal(result.finishDate, '2026-12-22');
});

test('scheduleOnCalendar: cycle, fractional duration and invalid start date', () => {
  assert.throws(
    () => scheduleOnCalendar([job('a', 1, 'b'), job('b', 1, 'a')], '2026-12-21'),
    (error) => error instanceof GraphError && error.code === 'CYCLE',
  );
  assert.throws(() => scheduleOnCalendar([job('a', 1.5)], '2026-12-21'), RangeError);
  assert.throws(() => scheduleOnCalendar([job('a', 1)], 'soon'), RangeError);
});

const plan = JSON.parse(readFileSync(new URL('./fixtures/plan.json', import.meta.url), 'utf8'));

test('scheduleOnCalendar: 68-task village plan with winter holidays (golden)', () => {
  const result = scheduleOnCalendar(plan.tasks, plan.startDate, plan.calendar);
  assert.deepEqual(result, plan.expected.onCalendar, 'village plan on the holiday calendar from 2026-12-21');
  for (const { id, startDate, finishDate } of result.tasks) {
    assert.ok(isWorkingDay(startDate, plan.calendar), `${id}: start date ${startDate} should be a working day`);
    assert.ok(isWorkingDay(finishDate, plan.calendar), `${id}: finish date ${finishDate} should be a working day`);
    assert.ok(finishDate >= startDate, `${id}: finish date ${finishDate} against start date ${startDate}`);
  }
  assert.equal(
    workDaysBetween(plan.startDate, result.finishDate, plan.calendar) + 1,
    result.makespan,
    'working days from the start date up to and including the finish date, against the makespan',
  );
});
