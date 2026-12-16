import { topoSort } from './graph.js';

/**
 * Work schedules for the village build plan.
 *
 * A task is `{ id: string, duration: number, deps?: string[] }` where
 * `duration` is a whole number of days (0 is a milestone). Times are whole
 * days from day 0 and intervals are half-open: a task with start 3 and
 * duration 2 occupies days 3 and 4 and finishes at 5.
 */

function assertDurations(tasks) {
  for (const task of tasks) {
    if (!Number.isInteger(task.duration) || task.duration < 0) {
      throw new RangeError(`task "${task.id}" has an invalid duration: ${task.duration}`);
    }
  }
}

/**
 * Computes earliest and latest times, slack and the critical path assuming an
 * unlimited crew.
 *
 * @param {{ id: string, duration: number, deps?: string[] }[]} tasks
 * @returns {{
 *   makespan: number,
 *   tasks: { id: string, start: number, finish: number, lateStart: number, lateFinish: number, slack: number }[],
 *   criticalPath: string[],
 * }}
 * @throws {GraphError} for any graph problem (checked before durations)
 * @throws {RangeError} when a duration is not a non-negative integer
 */
export function schedule(tasks) {
  const order = topoSort(tasks);
  assertDurations(tasks);
  const byId = new Map(tasks.map((task) => [task.id, task]));

  const early = new Map();
  for (const id of order) {
    const { duration, deps = [] } = byId.get(id);
    let start = 0;
    for (const dep of deps) start = Math.max(start, early.get(dep).finish);
    early.set(id, { start, finish: start + duration });
  }
  const makespan = Math.max(0, ...[...early.values()].map(({ finish }) => finish));

  const successors = new Map(order.map((id) => [id, []]));
  for (const { id, deps = [] } of tasks) {
    for (const dep of new Set(deps)) successors.get(dep).push(id);
  }
  const late = new Map();
  for (const id of order.toReversed()) {
    const following = successors.get(id).map((next) => late.get(next).lateStart);
    const lateFinish = following.length === 0 ? makespan : Math.min(...following);
    late.set(id, { lateStart: lateFinish - byId.get(id).duration, lateFinish });
  }

  const entries = order.map((id) => {
    const { start, finish } = early.get(id);
    const { lateStart, lateFinish } = late.get(id);
    return { id, start, finish, lateStart, lateFinish, slack: lateStart - start };
  });

  const criticalPath = [];
  let current = tasks.find(
    ({ id }) => successors.get(id).length === 0 && early.get(id).finish === makespan,
  )?.id;
  while (current !== undefined) {
    criticalPath.unshift(current);
    const { start } = early.get(current);
    current = (byId.get(current).deps ?? []).find((dep) => early.get(dep).finish === start);
  }

  return { makespan, tasks: entries, criticalPath };
}

/**
 * Schedules the tasks when only `crewSize` workers are available.
 *
 * Every task with a positive duration occupies one worker for its whole
 * duration; a zero-duration task needs no worker and takes no time. Whenever
 * something can start, the highest-priority startable task starts. Priority is
 * the smaller `lateStart` of the unlimited-crew `schedule`, then the task
 * listed earlier in `tasks`. When nothing can start, time moves to the
 * earliest finish among the running tasks.
 *
 * @param {{ id: string, duration: number, deps?: string[] }[]} tasks
 * @param {number} crewSize positive integer
 * @returns {{ makespan: number, tasks: { id: string, start: number, finish: number }[] }}
 *   entries in `topoSort` order
 * @throws {RangeError} when `crewSize` is not a positive integer
 * @throws {GraphError} / {RangeError} as for `schedule`
 */
export function scheduleWithCrew(tasks, crewSize) {
  if (!Number.isInteger(crewSize) || crewSize < 1) {
    throw new RangeError(`crewSize must be a positive integer, got ${crewSize}`);
  }
  const base = schedule(tasks);
  const position = new Map(tasks.map((task, index) => [task.id, index]));
  const lateStart = new Map(base.tasks.map((entry) => [entry.id, entry.lateStart]));
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const finishOf = new Map();
  const startOf = new Map();
  let pending = tasks.map((task) => task.id);
  let t = 0;
  while (pending.length > 0) {
    const busy = [...finishOf.entries()].filter(
      ([id, finish]) => byId.get(id).duration > 0 && finish > t,
    ).length;
    let best;
    for (const id of pending) {
      const { duration, deps = [] } = byId.get(id);
      if (duration > 0 && busy >= crewSize) continue;
      if (!deps.every((dep) => finishOf.has(dep) && finishOf.get(dep) <= t)) continue;
      if (
        best === undefined ||
        lateStart.get(id) < lateStart.get(best) ||
        (lateStart.get(id) === lateStart.get(best) && position.get(id) < position.get(best))
      ) {
        best = id;
      }
    }
    if (best !== undefined) {
      startOf.set(best, t);
      finishOf.set(best, t + byId.get(best).duration);
      pending = pending.filter((id) => id !== best);
      continue;
    }
    t = Math.min(...[...finishOf.values()].filter((finish) => finish > t));
  }
  const entries = base.tasks.map(({ id }) => ({ id, start: startOf.get(id), finish: finishOf.get(id) }));
  return { makespan: Math.max(0, ...entries.map(({ finish }) => finish)), tasks: entries };
}
