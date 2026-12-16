import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { GraphError } from '../src/graph.js';
import { schedule, scheduleWithCrew } from '../src/schedule.js';

const job = (id, duration, ...deps) => ({ id, duration, deps });

function deepFreeze(value) {
  for (const inner of Object.values(value)) {
    if (typeof inner === 'object' && inner !== null) deepFreeze(inner);
  }
  return Object.freeze(value);
}

const row = (id, start, finish, lateStart, lateFinish, slack) => ({
  id,
  start,
  finish,
  lateStart,
  lateFinish,
  slack,
});

const slot = (id, start, finish) => ({ id, start, finish });

const diamond = () => [job('a', 3), job('b', 2, 'a'), job('c', 4, 'a'), job('d', 1, 'b', 'c')];

test('schedule: empty plan', () => {
  assert.deepEqual(schedule([]), { makespan: 0, tasks: [], criticalPath: [] });
});

test('schedule: diamond', () => {
  const result = schedule(deepFreeze(diamond()));
  assert.deepEqual(result, {
    makespan: 8,
    tasks: [
      row('a', 0, 3, 0, 3, 0),
      row('b', 3, 5, 5, 7, 2),
      row('c', 3, 7, 3, 7, 0),
      row('d', 7, 8, 7, 8, 0),
    ],
    criticalPath: ['a', 'c', 'd'],
  });
});

test('schedule: setup, carve, wrap and ship', () => {
  const tasks = [job('setup', 1), job('carve', 6, 'setup'), job('wrap', 2, 'setup'), job('ship', 1, 'wrap')];
  assert.deepEqual(schedule(tasks), {
    makespan: 7,
    tasks: [
      row('setup', 0, 1, 0, 1, 0),
      row('carve', 1, 7, 1, 7, 0),
      row('wrap', 1, 3, 4, 6, 3),
      row('ship', 3, 4, 6, 7, 3),
    ],
    criticalPath: ['setup', 'carve'],
  });
});

test('schedule: two branches of equal length', () => {
  const first = schedule([job('a', 2), job('b', 3, 'a'), job('c', 3, 'a'), job('d', 1, 'b', 'c')]);
  assert.deepEqual(first.criticalPath, ['a', 'b', 'd']);
  assert.ok(first.tasks.every(({ slack }) => slack === 0));

  const second = schedule([job('a', 2), job('b', 3, 'a'), job('c', 3, 'a'), job('d', 1, 'c', 'b')]);
  assert.deepEqual(second.criticalPath, ['a', 'c', 'd']);
});

test('schedule: milestones at the start and end of a plan', () => {
  const tasks = [job('kickoff', 0), job('build', 4, 'kickoff'), job('done', 0, 'build')];
  assert.deepEqual(schedule(tasks), {
    makespan: 4,
    tasks: [row('kickoff', 0, 0, 0, 0, 0), row('build', 0, 4, 0, 4, 0), row('done', 4, 4, 4, 4, 0)],
    criticalPath: ['kickoff', 'build', 'done'],
  });
});

test('schedule: milestone between parallel branches', () => {
  const tasks = [job('a', 3), job('gate', 0, 'a'), job('b', 2, 'gate'), job('c', 5, 'gate'), job('d', 1, 'a')];
  assert.deepEqual(schedule(tasks), {
    makespan: 8,
    tasks: [
      row('a', 0, 3, 0, 3, 0),
      row('gate', 3, 3, 3, 3, 0),
      row('b', 3, 5, 6, 8, 3),
      row('c', 3, 8, 3, 8, 0),
      row('d', 3, 4, 7, 8, 4),
    ],
    criticalPath: ['a', 'gate', 'c'],
  });
});

test('schedule: invalid durations', () => {
  for (const duration of [-1, 1.5, Number.NaN, '3', undefined, null]) {
    assert.throws(() => schedule([job('a', duration)]), RangeError, `duration ${String(duration)}`);
  }
});

test('schedule: malformed graphs with invalid durations', () => {
  const cyclic = [job('a', 1, 'b'), job('b', 1, 'a')];
  assert.throws(() => schedule(cyclic), (error) => error instanceof GraphError && error.code === 'CYCLE');
  assert.throws(
    () => schedule([job('a', -1, 'ghost')]),
    (error) => error instanceof GraphError && error.code === 'MISSING_DEPENDENCY',
  );
});

test('scheduleWithCrew: one worker, several ready tasks', () => {
  const tasks = [job('a', 2), job('b', 3), job('c', 1), job('d', 1)];
  assert.deepEqual(scheduleWithCrew(tasks, 1), {
    makespan: 7,
    tasks: [slot('a', 3, 5), slot('b', 0, 3), slot('c', 5, 6), slot('d', 6, 7)],
  });
});

test('scheduleWithCrew: diamond with one worker', () => {
  assert.deepEqual(scheduleWithCrew(deepFreeze(diamond()), 1), {
    makespan: 10,
    tasks: [slot('a', 0, 3), slot('b', 7, 9), slot('c', 3, 7), slot('d', 9, 10)],
  });
});

test('scheduleWithCrew: milestone gate before two tasks, one worker', () => {
  const tasks = [job('a', 2), job('gate', 0, 'a'), job('b', 3, 'gate'), job('c', 3, 'gate')];
  assert.deepEqual(scheduleWithCrew(tasks, 1), {
    makespan: 8,
    tasks: [slot('a', 0, 2), slot('gate', 2, 2), slot('b', 2, 5), slot('c', 5, 8)],
  });
});

test('scheduleWithCrew: milestone listed after two tasks, one worker', () => {
  const tasks = [job('x', 4), job('y', 4), job('m', 0)];
  assert.deepEqual(scheduleWithCrew(tasks, 1), {
    makespan: 8,
    tasks: [slot('x', 0, 4), slot('y', 4, 8), slot('m', 0, 0)],
  });
});

test('scheduleWithCrew: invalid crew sizes', () => {
  for (const crewSize of [0, -1, 1.5, '2', Number.NaN, undefined]) {
    assert.throws(() => scheduleWithCrew(diamond(), crewSize), RangeError, `crew ${String(crewSize)}`);
  }
});

// Seeded generator (mulberry32) so the generated plans are identical on every machine.
function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled(random, list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** Random plan; ids n0..n(size-1) only depend on lower numbers, and the listing order is shuffled. */
function randomPlan(random, size, { maxDeps = 3, maxDuration = 6 } = {}) {
  const tasks = [];
  for (let i = 0; i < size; i += 1) {
    const deps = [];
    const wanted = Math.floor(random() * (maxDeps + 1));
    for (let k = 0; k < wanted && i > 0; k += 1) {
      const dep = `n${Math.floor(random() * i)}`;
      if (!deps.includes(dep)) deps.push(dep);
    }
    tasks.push({ id: `n${i}`, duration: Math.floor(random() * (maxDuration + 1)), deps });
  }
  return shuffled(random, tasks);
}

/** Runs an exported function in a worker thread that is killed after `ms`. */
function runLimited(file, name, args, ms) {
  const url = new URL(`../src/${file}`, import.meta.url).href;
  const code = `
    const { parentPort, workerData } = require('node:worker_threads');
    import(workerData.url)
      .then((module) => parentPort.postMessage({ ok: true, value: module[workerData.name](...workerData.args) }))
      .catch((error) => parentPort.postMessage({ ok: false, message: String(error) }));`;
  return new Promise((resolve, reject) => {
    const worker = new Worker(code, { eval: true, workerData: { url, name, args } });
    const timer = setTimeout(() => {
      worker.terminate();
      reject(new Error(`${name} did not finish within ${ms} ms`));
    }, ms);
    worker.once('message', (message) => {
      clearTimeout(timer);
      worker.terminate();
      if (message.ok) resolve(message.value);
      else reject(new Error(message.message));
    });
    worker.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

function ladder(layers, width) {
  const tasks = [];
  for (let layer = 0; layer < layers; layer += 1) {
    for (let slotIndex = 0; slotIndex < width; slotIndex += 1) {
      const deps = layer === 0 ? [] : Array.from({ length: width }, (_, k) => `l${layer - 1}-${k}`);
      tasks.push(job(`l${layer}-${slotIndex}`, 1, ...deps));
    }
  }
  return tasks;
}

test('schedule: fan-out and fan-in with unequal branches', () => {
  const tasks = [
    job('start', 1),
    job('left', 4, 'start'),
    job('right-1', 1, 'start'),
    job('right-2', 2, 'right-1'),
    job('side', 1, 'start'),
    job('join', 2, 'left', 'right-2', 'side'),
  ];
  const slackById = Object.fromEntries(schedule(tasks).tasks.map(({ id, slack }) => [id, slack]));
  assert.deepEqual(slackById, { start: 0, left: 0, 'right-1': 1, 'right-2': 1, side: 3, join: 0 });
});

test('schedule: generated plans', () => {
  const random = seeded(9001);
  for (let round = 0; round < 60; round += 1) {
    const tasks = deepFreeze(randomPlan(random, 30));
    const result = schedule(tasks);
    const byId = new Map(result.tasks.map((entry) => [entry.id, entry]));
    assert.equal(result.tasks.length, tasks.length, `round ${round}: one entry per task`);
    for (const { id, duration, deps } of tasks) {
      const entry = byId.get(id);
      const expectedStart = Math.max(0, ...deps.map((dep) => byId.get(dep).finish));
      assert.equal(entry.start, expectedStart, `round ${round}: start of ${id}`);
      assert.equal(entry.finish, entry.start + duration, `round ${round}: finish of ${id}`);
      assert.equal(entry.lateFinish - entry.lateStart, duration, `round ${round}: late window of ${id}`);
      assert.ok(entry.slack >= 0, `round ${round}: slack of ${id}`);
      assert.equal(entry.slack, entry.lateFinish - entry.finish);
    }
    assert.equal(result.makespan, Math.max(0, ...result.tasks.map(({ finish }) => finish)));
    assert.ok(result.tasks.some(({ slack }) => slack === 0), `round ${round}: tasks with zero slack`);
    const path = result.criticalPath;
    assert.equal(byId.get(path[0]).start, 0, `round ${round}: start of the first path task`);
    assert.equal(byId.get(path.at(-1)).finish, result.makespan, `round ${round}: finish of the last path task against the makespan`);
    for (const [i, id] of path.entries()) {
      assert.equal(byId.get(id).slack, 0, `round ${round}: slack of path task ${id}`);
      if (i > 0) {
        const owner = tasks.find((entry) => entry.id === id);
        assert.ok(owner.deps.includes(path[i - 1]), `round ${round}: ${path[i - 1]} before ${id} on the path`);
        assert.equal(byId.get(path[i - 1]).finish, byId.get(id).start, `round ${round}: finish of ${path[i - 1]} against start of ${id}`);
      }
    }
  }
});

test('schedule: 40 layers of 3 tasks, each layer depending on the whole layer before', async () => {
  const result = await runLimited('schedule.js', 'schedule', [ladder(40, 3)], 5000);
  assert.equal(result.makespan, 40);
  assert.equal(result.tasks.length, 120);
  assert.ok(result.tasks.every((entry) => entry.slack === 0 && entry.start === Number(entry.id.slice(1).split('-')[0])));
  assert.deepEqual(
    result.criticalPath,
    Array.from({ length: 40 }, (_, layer) => `l${layer}-0`),
    'critical path of the 40-layer plan',
  );
});

test('schedule: 1500 generated tasks', async () => {
  const random = seeded(424242);
  const tasks = randomPlan(random, 1500, { maxDeps: 4, maxDuration: 9 });
  const result = await runLimited('schedule.js', 'schedule', [tasks], 5000);
  const byIndex = [...tasks].sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
  const finish = new Map();
  for (const { id, duration, deps } of byIndex) {
    finish.set(id, Math.max(0, ...deps.map((dep) => finish.get(dep))) + duration);
  }
  assert.equal(result.makespan, Math.max(...finish.values()));
  for (const entry of result.tasks) assert.equal(entry.finish, finish.get(entry.id), `finish of ${entry.id}`);
});

test('scheduleWithCrew: generated plans and crews', () => {
  const random = seeded(1234);
  for (let round = 0; round < 40; round += 1) {
    const tasks = deepFreeze(randomPlan(random, 25, { maxDeps: 3, maxDuration: 5 }));
    const crewSize = 1 + Math.floor(random() * 4);
    const result = scheduleWithCrew(tasks, crewSize);
    const byId = new Map(result.tasks.map((entry) => [entry.id, entry]));
    assert.equal(byId.size, tasks.length, `round ${round}: tasks in the crew schedule`);
    for (const { id, duration, deps } of tasks) {
      const entry = byId.get(id);
      assert.equal(entry.finish - entry.start, duration, `round ${round}: length of ${id}`);
      for (const dep of deps) {
        assert.ok(entry.start >= byId.get(dep).finish, `round ${round}: start of ${id} against finish of ${dep}`);
      }
    }
    const readyAt = (id) =>
      Math.max(0, ...tasks.find((entry) => entry.id === id).deps.map((dep) => byId.get(dep).finish));
    for (let day = 0; day < result.makespan; day += 1) {
      const busy = result.tasks.filter((entry) => entry.start <= day && day < entry.finish).length;
      assert.ok(busy <= crewSize, `round ${round}: workers busy on day ${day} (${busy}) with a crew of ${crewSize}`);
      const waiting = result.tasks.filter(
        (entry) => entry.finish > entry.start && entry.start > day && readyAt(entry.id) <= day,
      );
      assert.ok(waiting.length === 0 || busy === crewSize, `round ${round}: busy workers on day ${day} with ${waiting[0]?.id} ready, crew of ${crewSize}`);
    }
    assert.equal(result.makespan, Math.max(0, ...result.tasks.map(({ finish }) => finish)));
    const unlimited = schedule(tasks);
    assert.ok(result.makespan >= unlimited.makespan, `round ${round}: crew makespan against the unlimited makespan`);
    if (crewSize >= tasks.length) {
      for (const entry of unlimited.tasks) assert.equal(byId.get(entry.id).start, entry.start);
    }
  }
});

const plan = JSON.parse(readFileSync(new URL('./fixtures/plan.json', import.meta.url), 'utf8'));

test('schedule and scheduleWithCrew: 68-task village plan (golden)', () => {
  const base = schedule(plan.tasks);
  assert.deepEqual(base, plan.expected.schedule, 'schedule of the village plan');
  assert.equal(base.criticalPath.at(-1), 'final-b', 'last critical-path task of the village plan');
  const crew = scheduleWithCrew(plan.tasks, plan.crewSize);
  assert.deepEqual(crew, plan.expected.crew, 'scheduleWithCrew of the village plan with 4 workers');
  const work = plan.tasks.reduce((sum, { duration }) => sum + duration, 0);
  assert.ok(crew.makespan >= Math.ceil(work / plan.crewSize), 'crew makespan against total work divided by 4');
  assert.ok(crew.makespan >= base.makespan, 'crew makespan against the unlimited makespan');
});
