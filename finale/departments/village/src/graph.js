/**
 * Dependency-graph helpers for the village build plan.
 *
 * A task is `{ id: string, deps?: string[] }`. `deps` lists the ids of the
 * tasks that must be finished first; a missing `deps` means "no dependencies"
 * and a repeated id inside `deps` counts once.
 */

/** Error thrown for a malformed task graph. `code` says what is wrong. */
export class GraphError extends Error {
  /**
   * @param {'DUPLICATE_ID'|'SELF_DEPENDENCY'|'MISSING_DEPENDENCY'|'CYCLE'|'UNKNOWN_ID'} code
   * @param {string} message
   * @param {Record<string, unknown>} [details] extra properties copied onto the error
   */
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'GraphError';
    this.code = code;
    Object.assign(this, details);
  }
}

function indexTasks(tasks) {
  const index = new Map();
  for (const [position, task] of tasks.entries()) {
    if (index.has(task.id)) {
      throw new GraphError('DUPLICATE_ID', `duplicate task id "${task.id}"`, { id: task.id });
    }
    index.set(task.id, position);
  }
  for (const task of tasks) {
    for (const dep of task.deps ?? []) {
      if (dep === task.id) {
        throw new GraphError('SELF_DEPENDENCY', `task "${task.id}" depends on itself`, { id: task.id });
      }
      if (!index.has(dep)) {
        throw new GraphError(
          'MISSING_DEPENDENCY',
          `task "${task.id}" depends on unknown task "${dep}"`,
          { id: task.id, dependency: dep },
        );
      }
    }
  }
  return index;
}

function resolve(tasks) {
  const index = indexTasks(tasks);
  const waiting = tasks.map((task) => new Set(task.deps ?? []));
  const dependents = tasks.map(() => []);
  waiting.forEach((deps, position) => {
    for (const dep of deps) dependents[index.get(dep)].push(position);
  });

  const ready = [];
  waiting.forEach((deps, position) => {
    if (deps.size === 0) ready.push(position);
  });
  const order = [];
  while (ready.length > 0) {
    let best = 0;
    for (let k = 1; k < ready.length; k += 1) if (ready[k] < ready[best]) best = k;
    const next = ready[best];
    ready[best] = ready[ready.length - 1];
    ready.pop();
    order.push(next);
    for (const position of dependents[next]) {
      waiting[position].delete(tasks[next].id);
      if (waiting[position].size === 0) ready.push(position);
    }
  }

  const sorted = new Set(order);
  const stuck = new Set([...tasks.keys()].filter((position) => !sorted.has(position)));
  return { index, order, stuck };
}

function walkCycle(tasks, index, stuck) {
  const walk = [];
  let current = Math.min(...stuck);
  while (!walk.includes(current)) {
    walk.push(current);
    current = (tasks[current].deps ?? []).map((dep) => index.get(dep)).find((position) => stuck.has(position));
  }
  return [...walk.slice(walk.indexOf(current)), current].map((position) => tasks[position].id);
}

/**
 * Orders tasks so every task comes after all of its dependencies.
 *
 * Among the tasks that are ready at any step, the one listed earliest in the
 * input is taken first, so the result is deterministic.
 *
 * @param {{ id: string, deps?: string[] }[]} tasks
 * @returns {string[]} task ids in build order
 * @throws {GraphError} DUPLICATE_ID, SELF_DEPENDENCY, MISSING_DEPENDENCY or CYCLE
 */
export function topoSort(tasks) {
  const { index, order, stuck } = resolve(tasks);
  if (stuck.size > 0) {
    const cycle = walkCycle(tasks, index, stuck);
    throw new GraphError('CYCLE', `dependency cycle: ${cycle.join(' -> ')}`, { cycle });
  }
  return order.map((position) => tasks[position].id);
}

/**
 * Finds a dependency cycle.
 *
 * @param {{ id: string, deps?: string[] }[]} tasks
 * @returns {string[] | null} the cycle as `[x, ..., x]` where each id depends on
 *   the next one, or `null` when the graph is acyclic
 * @throws {GraphError} DUPLICATE_ID, SELF_DEPENDENCY or MISSING_DEPENDENCY
 */
export function findCycle(tasks) {
  const { index, stuck } = resolve(tasks);
  return stuck.size > 0 ? walkCycle(tasks, index, stuck) : null;
}

/**
 * Lists every task that directly or transitively depends on `id`, i.e. what
 * slips when that task slips.
 *
 * @param {{ id: string, deps?: string[] }[]} tasks
 * @param {string} id
 * @returns {string[]} dependent ids, each once, in `topoSort` order
 * @throws {GraphError} UNKNOWN_ID when `id` is not a task, plus every error `topoSort` throws
 */
export function dependentsOf(tasks, id) {
  const order = topoSort(tasks);
  if (!order.includes(id)) {
    throw new GraphError('UNKNOWN_ID', `unknown task id "${id}"`, { id });
  }
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const affected = new Set([id]);
  const dependents = [];
  for (const candidate of order) {
    if ((byId.get(candidate).deps ?? []).some((dep) => affected.has(dep))) {
      affected.add(candidate);
      dependents.push(candidate);
    }
  }
  return dependents;
}

/**
 * Removes dependencies that are already implied by other dependencies.
 *
 * A dependency `d` of task `t` is redundant when another dependency of `t`
 * depends, directly or through any chain, on `d`. The result keeps the order
 * of `tasks`; each returned task is a copy of the original with a `deps` array
 * (always present) holding the non-redundant dependencies, deduplicated, in
 * their original order. Reachability between tasks is unchanged.
 *
 * @param {{ id: string, deps?: string[] }[]} tasks
 * @returns {{ id: string, deps: string[] }[]}
 * @throws {GraphError} for every error `topoSort` throws
 */
export function transitiveReduction(tasks) {
  const order = topoSort(tasks);
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const ancestors = new Map();
  const reduced = new Map();
  for (const id of order) {
    const deps = [...new Set(byId.get(id).deps ?? [])];
    const reachable = new Set();
    for (const dep of deps) {
      reachable.add(dep);
      for (const ancestor of ancestors.get(dep)) reachable.add(ancestor);
    }
    ancestors.set(id, reachable);
    reduced.set(
      id,
      deps.filter((dep) => !deps.some((other) => other !== dep && ancestors.get(other).has(dep))),
    );
  }
  return tasks.map((task) => ({ ...task, deps: reduced.get(task.id) }));
}
