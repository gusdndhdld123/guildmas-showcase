import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GraphError, dependentsOf, findCycle, topoSort, transitiveReduction } from '../src/graph.js';

const task = (id, ...deps) => ({ id, deps });

function deepFreeze(value) {
  for (const inner of Object.values(value)) {
    if (typeof inner === 'object' && inner !== null) deepFreeze(inner);
  }
  return Object.freeze(value);
}

function expectGraphError(fn, code, details = {}) {
  assert.throws(fn, (error) => {
    assert.ok(error instanceof GraphError, 'expected a GraphError');
    assert.equal(error.code, code);
    for (const [key, value] of Object.entries(details)) {
      assert.deepEqual(error[key], value, `error.${key}`);
    }
    return true;
  });
}

test('topoSort: roof, walls and foundation chain', () => {
  const tasks = [task('roof', 'walls'), task('walls', 'foundation'), task('foundation')];
  assert.deepEqual(topoSort(tasks), ['foundation', 'walls', 'roof']);
});

test('topoSort: several tasks ready at once', () => {
  assert.deepEqual(topoSort([task('d', 'a'), task('a'), task('b')]), ['a', 'd', 'b']);
  assert.deepEqual(topoSort([task('a'), task('b', 'a'), task('c')]), ['a', 'b', 'c']);
});

test('topoSort: missing deps, repeated deps and frozen input', () => {
  const tasks = deepFreeze([{ id: 'a' }, { id: 'b', deps: ['a', 'a'] }]);
  assert.deepEqual(topoSort(tasks), ['a', 'b']);
});

test('topoSort: duplicate id', () => {
  expectGraphError(() => topoSort([task('a'), task('b'), task('a')]), 'DUPLICATE_ID', { id: 'a' });
});

test('topoSort: task listing itself in deps', () => {
  expectGraphError(() => topoSort([task('a'), task('b', 'a', 'b')]), 'SELF_DEPENDENCY', { id: 'b' });
});

test('topoSort: unknown dependency, with and without a cycle in the graph', () => {
  expectGraphError(() => topoSort([task('a'), task('b', 'a', 'ghost')]), 'MISSING_DEPENDENCY', {
    id: 'b',
    dependency: 'ghost',
  });
  const tasks = [task('x', 'y'), task('y', 'x'), task('z', 'nope')];
  expectGraphError(() => topoSort(tasks), 'MISSING_DEPENDENCY', { id: 'z', dependency: 'nope' });
});

test('topoSort and findCycle: three-task cycle', () => {
  const tasks = [task('a', 'c'), task('b', 'a'), task('c', 'b')];
  expectGraphError(() => topoSort(tasks), 'CYCLE', { cycle: ['a', 'c', 'b', 'a'] });
  assert.deepEqual(findCycle(tasks), ['a', 'c', 'b', 'a']);
  assert.equal(findCycle([task('a'), task('b', 'a')]), null);
});

test('findCycle: cycles with dependent tasks and with several candidate dependencies', () => {
  const later = [task('ok'), task('use-ok', 'ok'), task('deploy', 'b'), task('b', 'c'), task('c', 'b')];
  expectGraphError(() => topoSort(later), 'CYCLE', { cycle: ['b', 'c', 'b'] });

  const mixed = [task('x'), task('a', 'x', 'b'), task('b', 'a')];
  assert.deepEqual(findCycle(mixed), ['a', 'b', 'a']);

  const fork = [task('a', 'b', 'c'), task('b', 'a'), task('c', 'a')];
  assert.deepEqual(findCycle(fork), ['a', 'b', 'a']);
});

test('dependentsOf: diamond plus an unrelated task', () => {
  const tasks = [task('a'), task('b', 'a'), task('c', 'a'), task('d', 'b', 'c'), task('e')];
  assert.deepEqual(dependentsOf(tasks, 'a'), ['b', 'c', 'd']);
  assert.deepEqual(dependentsOf(tasks, 'b'), ['d']);
  assert.deepEqual(dependentsOf(tasks, 'd'), []);
  assert.deepEqual(dependentsOf(tasks, 'e'), []);
});

test('dependentsOf: unknown id', () => {
  expectGraphError(() => dependentsOf([task('a')], 'zzz'), 'UNKNOWN_ID', { id: 'zzz' });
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

/** A random acyclic task list whose listing order is unrelated to the dependency order. */
function randomDag(random, size, maxDeps) {
  const tasks = [];
  for (let i = 0; i < size; i += 1) {
    const deps = [];
    const wanted = Math.floor(random() * (maxDeps + 1));
    for (let k = 0; k < wanted && i > 0; k += 1) {
      const dep = `n${Math.floor(random() * i)}`;
      if (!deps.includes(dep)) deps.push(dep);
    }
    tasks.push({ id: `n${i}`, deps });
  }
  return shuffled(random, tasks);
}

/** Brute-force oracle: id -> every task it depends on, directly or not. */
function ancestorsOf(tasks) {
  const byId = new Map(tasks.map((entry) => [entry.id, entry]));
  const memo = new Map();
  const visit = (id) => {
    if (memo.has(id)) return memo.get(id);
    const found = new Set();
    memo.set(id, found);
    for (const dep of byId.get(id).deps ?? []) {
      found.add(dep);
      for (const ancestor of visit(dep)) found.add(ancestor);
    }
    return found;
  };
  for (const entry of tasks) visit(entry.id);
  return memo;
}

const sameClosure = (a, b) =>
  a.every((entry) => {
    const left = [...ancestorsOf(a).get(entry.id)].sort();
    const right = [...ancestorsOf(b).get(entry.id)].sort();
    return left.length === right.length && left.every((id, index) => id === right[index]);
  });

test('transitiveReduction: task with a direct and an indirect route to the same dependency', () => {
  const reduced = transitiveReduction([task('a'), task('b', 'a'), task('c', 'a', 'b')]);
  assert.deepEqual(reduced, [
    { id: 'a', deps: [] },
    { id: 'b', deps: ['a'] },
    { id: 'c', deps: ['b'] },
  ]);
});

test('transitiveReduction: dependency order, repeated deps and extra task fields', () => {
  const tasks = deepFreeze([
    { id: 'x', duration: 2 },
    { id: 'y', duration: 3 },
    { id: 'z', duration: 1, deps: ['y', 'x', 'y'] },
  ]);
  assert.deepEqual(transitiveReduction(tasks), [
    { id: 'x', duration: 2, deps: [] },
    { id: 'y', duration: 3, deps: [] },
    { id: 'z', duration: 1, deps: ['y', 'x'] },
  ]);
});

test('transitiveReduction: diamond and malformed graphs', () => {
  const diamond = [task('a'), task('b', 'a'), task('c', 'a'), task('d', 'b', 'c')];
  assert.deepEqual(
    transitiveReduction(diamond).map(({ deps }) => deps),
    [[], ['a'], ['a'], ['b', 'c']],
  );
  expectGraphError(() => transitiveReduction([task('a', 'b'), task('b', 'a')]), 'CYCLE');
  expectGraphError(() => transitiveReduction([task('a', 'ghost')]), 'MISSING_DEPENDENCY');
});

test('transitiveReduction: generated plans', () => {
  const random = seeded(2024);
  for (let round = 0; round < 40; round += 1) {
    const tasks = randomDag(random, 24, 5);
    const reduced = transitiveReduction(tasks);
    assert.ok(sameClosure(tasks, reduced), `round ${round}: reachability of the reduced plan`);
    assert.deepEqual(transitiveReduction(reduced), reduced, `round ${round}: reducing the reduced plan`);
    for (const entry of reduced) {
      const original = tasks.find((candidate) => candidate.id === entry.id);
      assert.ok(entry.deps.every((dep) => original.deps.includes(dep)), `round ${round}: dependencies of ${entry.id} in the reduced plan`);
      for (const dep of entry.deps) {
        const without = reduced.map((other) =>
          other.id === entry.id ? { ...other, deps: other.deps.filter((d) => d !== dep) } : other,
        );
        assert.ok(
          !ancestorsOf(without).get(entry.id).has(dep),
          `round ${round}: dependency ${entry.id} -> ${dep} in the reduced plan`,
        );
      }
    }
  }
});

test('topoSort: generated plans', () => {
  const random = seeded(77);
  for (let round = 0; round < 40; round += 1) {
    const tasks = randomDag(random, 30, 4);
    const order = topoSort(tasks);
    assert.equal(order.length, tasks.length);
    const placed = new Set();
    for (const id of order) {
      const firstReady = tasks.find(
        (entry) => !placed.has(entry.id) && (entry.deps ?? []).every((dep) => placed.has(dep)),
      );
      assert.equal(id, firstReady.id, `round ${round}: expected ${firstReady.id} at this step, got ${id}`);
      placed.add(id);
    }
  }
});

test('dependentsOf: generated plans', () => {
  const random = seeded(5150);
  for (let round = 0; round < 25; round += 1) {
    const tasks = randomDag(random, 20, 3);
    const ancestors = ancestorsOf(tasks);
    const order = topoSort(tasks);
    for (const { id } of tasks) {
      const expected = order.filter((other) => ancestors.get(other).has(id));
      assert.deepEqual(dependentsOf(tasks, id), expected, `round ${round}, task ${id}`);
    }
  }
});

test('findCycle: generated plans with a cycle', () => {
  const random = seeded(31337);
  for (let round = 0; round < 30; round += 1) {
    const tasks = randomDag(random, 15, 3);
    assert.equal(findCycle(tasks), null);
    const victim = tasks.find(({ deps }) => deps.length > 0);
    if (!victim) continue;
    const root = tasks.find(({ id }) => id === victim.deps[0]);
    const broken = tasks.map((entry) => (entry.id === root.id ? { ...entry, deps: [...entry.deps, victim.id] } : entry));
    const cycle = findCycle(broken);
    assert.ok(cycle, `round ${round}: cycle of the generated graph`);
    assert.equal(cycle[0], cycle.at(-1));
    for (let i = 0; i + 1 < cycle.length; i += 1) {
      const owner = broken.find(({ id }) => id === cycle[i]);
      assert.ok(owner.deps.includes(cycle[i + 1]), `round ${round}: ${cycle[i]} should depend on ${cycle[i + 1]}`);
    }
    expectGraphError(() => topoSort(broken), 'CYCLE', { cycle });
  }
});

const plan = JSON.parse(readFileSync(new URL('./fixtures/plan.json', import.meta.url), 'utf8'));

test('transitiveReduction: 68-task village plan (golden)', () => {
  const reduced = transitiveReduction(plan.tasks);
  assert.deepEqual(reduced, plan.expected.reduced, 'transitiveReduction of the village plan');
  assert.deepEqual(transitiveReduction(reduced), reduced, 'transitiveReduction of the reduced village plan');
  const before = plan.tasks.reduce((sum, { deps }) => sum + new Set(deps).size, 0);
  const after = reduced.reduce((sum, { deps }) => sum + deps.length, 0);
  assert.ok(after < before, 'dependency count of the village plan before and after reduction');
  for (const [i, { id, deps }] of reduced.entries()) {
    assert.equal(id, plan.tasks[i].id, `task ${i} id after reduction`);
    assert.ok(deps.every((dep) => plan.tasks[i].deps.includes(dep)), `deps of ${id} after reduction`);
  }
});
