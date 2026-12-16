import { GraphError } from './graph.js';
import { schedule } from './schedule.js';

/**
 * Re-planning a build that is already under way.
 */

/**
 * Re-plans the remaining work given what actually happened so far, assuming
 * an unlimited crew.
 *
 * `progress` maps task ids to what is known on day `today` (an integer >= 0):
 *
 * - `{ status: 'done', start, finish }`: it ran from `start` to `finish`
 *   (integers, `0 <= start <= finish <= today`). Those times are kept.
 * - `{ status: 'running', start, remaining }`: it began on `start`
 *   (`0 <= start <= today`) and needs `remaining` (integer >= 1) more days from
 *   `today`, so it finishes at `today + remaining`.
 * - tasks absent from `progress` are pending: each starts at the later of
 *   `today` and the latest finish among its dependencies, and lasts its
 *   planned duration (a pending milestone is a zero-length pending task).
 *
 * A task that is done or running requires all of its dependencies to be done.
 *
 * @param {{ id: string, duration: number, deps?: string[] }[]} tasks the original plan
 * @param {Record<string, { status: 'done', start: number, finish: number } | { status: 'running', start: number, remaining: number }>} progress
 * @param {number} today
 * @returns {{
 *   makespan: number,
 *   slip: number,
 *   moved: string[],
 *   tasks: { id: string, status: 'done' | 'running' | 'pending', start: number, finish: number }[],
 * }} `tasks` in the order `schedule` returns them; `slip` is the new makespan minus
 *   the original plan's makespan (negative when the project is ahead); `moved` lists,
 *   in that same order, the tasks that now finish later than originally planned
 * @throws {GraphError} UNKNOWN_ID for a progress entry that is not a task, plus everything `schedule` throws
 * @throws {RangeError} for an invalid `today` or progress entry, or a done/running task with an unfinished dependency
 */
export function reschedule(tasks, progress, today) {
  if (!Number.isInteger(today) || today < 0) {
    throw new RangeError(`today must be a non-negative integer, got ${today}`);
  }
  const plan = schedule(tasks);
  const byId = new Map(tasks.map((task) => [task.id, task]));
  for (const id of Object.keys(progress)) {
    if (!byId.has(id)) throw new GraphError('UNKNOWN_ID', `unknown task id "${id}"`, { id });
  }
  const isDay = (value, max) => Number.isInteger(value) && value >= 0 && value <= max;
  for (const [id, entry] of Object.entries(progress)) {
    if (entry === null || typeof entry !== 'object') throw new RangeError(`invalid progress for "${id}"`);
    if (entry.status === 'done') {
      if (!isDay(entry.start, today) || !isDay(entry.finish, today) || entry.start > entry.finish) {
        throw new RangeError(`invalid done progress for "${id}"`);
      }
    } else if (entry.status === 'running') {
      if (!isDay(entry.start, today) || !Number.isInteger(entry.remaining) || entry.remaining < 1) {
        throw new RangeError(`invalid running progress for "${id}"`);
      }
    } else {
      throw new RangeError(`invalid status for "${id}": ${String(entry.status)}`);
    }
    for (const dep of byId.get(id).deps ?? []) {
      if (!Object.hasOwn(progress, dep) || progress[dep].status !== 'done') {
        throw new RangeError(`task "${id}" has progress but its dependency "${dep}" is not done`);
      }
    }
  }

  const finishOf = new Map();
  const entries = plan.tasks.map(({ id }) => {
    const entry = Object.hasOwn(progress, id) ? progress[id] : undefined;
    let result;
    if (entry?.status === 'done') {
      result = { id, status: 'done', start: entry.start, finish: entry.finish };
    } else if (entry?.status === 'running') {
      result = { id, status: 'running', start: entry.start, finish: today + entry.remaining };
    } else {
      const { duration, deps = [] } = byId.get(id);
      let start = today;
      for (const dep of deps) start = Math.max(start, finishOf.get(dep));
      result = { id, status: 'pending', start, finish: start + duration };
    }
    finishOf.set(id, result.finish);
    return result;
  });
  const makespan = Math.max(0, ...entries.map(({ finish }) => finish));
  const originalFinish = new Map(plan.tasks.map(({ id, finish }) => [id, finish]));
  return {
    makespan,
    slip: makespan - plan.makespan,
    moved: entries.filter(({ id, finish }) => finish > originalFinish.get(id)).map(({ id }) => id),
    tasks: entries,
  };
}
