import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GraphError } from '../src/graph.js';
import { reschedule } from '../src/reschedule.js';

const plan = JSON.parse(readFileSync(new URL('./fixtures/plan.json', import.meta.url), 'utf8'));

const job = (id, duration, ...deps) => ({ id, duration, deps });
const diamond = () => [job('a', 3), job('b', 2, 'a'), job('c', 4, 'a'), job('d', 1, 'b', 'c')];

function deepFreeze(value) {
  for (const inner of Object.values(value)) {
    if (typeof inner === 'object' && inner !== null) deepFreeze(inner);
  }
  return Object.freeze(value);
}

const entry = (id, status, start, finish) => ({ id, status, start, finish });

test('reschedule: diamond, no progress, day 0', () => {
  assert.deepEqual(reschedule(deepFreeze(diamond()), deepFreeze({}), 0), {
    makespan: 8,
    slip: 0,
    moved: [],
    tasks: [entry('a', 'pending', 0, 3), entry('b', 'pending', 3, 5), entry('c', 'pending', 3, 7), entry('d', 'pending', 7, 8)],
  });
});

test('reschedule: diamond, task a done on day 4', () => {
  const result = reschedule(diamond(), { a: { status: 'done', start: 0, finish: 4 } }, 4);
  assert.deepEqual(result, {
    makespan: 9,
    slip: 1,
    moved: ['a', 'b', 'c', 'd'],
    tasks: [entry('a', 'done', 0, 4), entry('b', 'pending', 4, 6), entry('c', 'pending', 4, 8), entry('d', 'pending', 8, 9)],
  });
});

test('reschedule: diamond, two tasks running on day 4', () => {
  const progress = {
    a: { status: 'done', start: 0, finish: 3 },
    b: { status: 'running', start: 3, remaining: 1 },
    c: { status: 'running', start: 3, remaining: 2 },
  };
  assert.deepEqual(reschedule(diamond(), progress, 4), {
    makespan: 7,
    slip: -1,
    moved: [],
    tasks: [entry('a', 'done', 0, 3), entry('b', 'running', 3, 5), entry('c', 'running', 3, 6), entry('d', 'pending', 6, 7)],
  });
});

test('reschedule: chain ending in a milestone, day 10', () => {
  const tasks = [job('x', 2), job('y', 3, 'x'), job('m', 0, 'y')];
  const result = reschedule(tasks, { x: { status: 'done', start: 0, finish: 2 } }, 10);
  assert.deepEqual(result, {
    makespan: 13,
    slip: 8,
    moved: ['y', 'm'],
    tasks: [entry('x', 'done', 0, 2), entry('y', 'pending', 10, 13), entry('m', 'pending', 13, 13)],
  });
});

test('reschedule: invalid today', () => {
  for (const today of [-1, 1.5, '3', undefined, Number.NaN]) {
    assert.throws(() => reschedule(diamond(), {}, today), RangeError, `today = ${String(today)}`);
  }
});

test('reschedule: invalid progress and malformed plans', () => {
  const done = (start, finish) => ({ status: 'done', start, finish });
  assert.throws(() => reschedule(diamond(), { zzz: done(0, 1) }, 5), (e) => e instanceof GraphError && e.code === 'UNKNOWN_ID' && e.id === 'zzz');
  const invalid = [
    { a: done(0, 6) },
    { a: done(3, 2) },
    { a: { status: 'running', start: 0, remaining: 0 } },
    { a: { status: 'running', start: 6, remaining: 1 } },
    { a: { status: 'paused' } },
    { b: done(3, 4) },
  ];
  for (const progress of invalid) {
    assert.throws(() => reschedule(diamond(), progress, 5), RangeError, JSON.stringify(progress));
  }
  assert.throws(() => reschedule([job('p', 1, 'q'), job('q', 1, 'p')], {}, 0), (e) => e instanceof GraphError && e.code === 'CYCLE');
  assert.throws(() => reschedule([job('p', -1)], {}, 0), RangeError);
});

test('reschedule: 68-task village plan on day 18 (golden)', () => {
  const result = reschedule(plan.tasks, plan.progress, plan.today);
  assert.deepEqual(result, plan.expected.rescheduled, 'reschedule of the village plan on day 18');
  const finishes = new Map(result.tasks.map((t) => [t.id, t.finish]));
  for (const { id, duration, deps } of plan.tasks) {
    const t = result.tasks.find((x) => x.id === id);
    for (const dep of deps) assert.ok(t.start >= finishes.get(dep), `${id}: start against finish of ${dep}`);
    if (t.status === 'pending') {
      assert.ok(t.start >= plan.today, `${id}: pending start against today (${plan.today})`);
      assert.equal(t.finish - t.start, duration, `${id}: pending length against planned duration`);
    }
  }
  assert.equal(result.makespan, Math.max(...finishes.values()));
});
