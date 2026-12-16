# Village (The Foreman)

The village has to be built before Christmas: a pile of tasks that depend on each other, a workshop that turns raw materials into toys, a budget to split between the elves' guilds, a calendar of working days, and a fleet of sleds to load. This department plans all of it.

Run the tests from the repository root:

```bash
npm run test:village
```

The source is in `src/`, the tests (and a few reviewed data sets in `test/fixtures/`) in `test/`. A department is lit when every test passes. Do not edit the tests or the fixtures; they and this file are the specification.

## Conventions

- Plain JavaScript ES modules, no dependencies. Results are deterministic: the same input gives the same output in the same order. Functions never modify their arguments.
- Task ids and item names are strings and are ordered by UTF-16 code units: `"Zinc"` sorts before `"brass"`.
- `GraphError` (from `graph.js`, with a string `code`) reports a malformed task graph; `RangeError` reports an argument value that is not allowed. Messages are free text.
- Times are whole days from day 0 and intervals are half-open: start 3 with duration 2 finishes at 5 and occupies days 3 and 4. A duration of 0 is a milestone. Money is integer cents.

Modules: `graph.js`, `schedule.js`, `materials.js`, `ledger.js`, `calendar.js`, `sleds.js`, `reschedule.js`. Each function's signature and JSDoc in `src/` states its argument and result shapes; this file only fixes what the shapes do not say.

## graph.js

A task is `{ id, deps? }`; `deps` lists the ids that must come first (missing means none, a repeated id counts once).

- `GraphError` codes: `DUPLICATE_ID` (`id`), `SELF_DEPENDENCY` (`id`), `MISSING_DEPENDENCY` (`id`, `dependency`), `CYCLE` (`cycle`), `UNKNOWN_ID` (`id`). Everything below reports them in that order of precedence: the first duplicate id, then (task by task, dep by dep, in input order) the first self or missing dependency, and only then a cycle.
- `topoSort(tasks)` returns ids so that every task follows its dependencies. Among tasks that are ready, the one listed earliest in `tasks` goes first: `[d(deps a), a, b]` gives `a, d, b`.
- `findCycle(tasks)` returns `null` or one cycle `[x, ..., x]` where each id depends on the next; `topoSort` throws `CYCLE` with the same array as `error.cycle`. Which cycle: let *stuck* be the tasks `topoSort` cannot place (cycle members and everything depending on them). Start at the stuck task listed first, repeatedly move to the first stuck id in the current task's `deps`, until a task repeats. The cycle is the walk from that task's first visit on, closed with that task again.
- `dependentsOf(tasks, id)` lists every direct or transitive dependent once, in `topoSort` order, excluding `id`. Unknown `id` is `UNKNOWN_ID` (after the graph checks above).
- `transitiveReduction(tasks)` drops each dependency that another dependency of the same task already implies, directly or through any chain. It returns copies of the tasks in the original order, each with a `deps` array (always present, deduplicated, in the original order) of what is left. Reachability does not change. Graph errors as for `topoSort`.

## schedule.js

A job is `{ id, duration, deps? }`.

- `schedule(tasks)` is the usual critical-path calculation with an unlimited crew: earliest start/finish, latest start/finish that keep the project's `makespan` (0 for an empty plan), `slack = lateStart - start`. Entries come in `topoSort` order. Graph errors come first, then a duration that is not an integer `>= 0` is a `RangeError`.
- `criticalPath` is one path: begin with the job listed first in `tasks` that nothing depends on and whose `finish === makespan`; then step to the first id in the current job's `deps` whose `finish` equals the current job's `start`, until there is none. Return the ids first job first.
- `scheduleWithCrew(tasks, crewSize)` returns `{ makespan, tasks: [{ id, start, finish }] }` (entries in `topoSort` order) for `crewSize` workers; `crewSize` must be an integer `>= 1` (`RangeError`). A job with positive duration holds one worker from start to finish, and the worker is free again on the finish day. A milestone needs no worker and starts the moment its dependencies are done. Simulate from `t = 0`: while some ready job can start (dependencies all finished by `t`, and a worker free unless it is a milestone), start the one with the smaller `lateStart` from the unlimited `schedule`, ties to the job listed earlier; look again after every start (a milestone can release more work at the same `t`). When nothing can start, move `t` to the earliest finish after `t` among started jobs.

## materials.js

A recipe book maps an item to `{ makes?, needs? }` (a batch consumes `needs` and yields `makes`, default 1). An item with no recipe is raw.

- `explode(recipes, orders)` makes `ceil(demand / makes)` batches of each crafted item, where an item's demand is its total over the whole recipe tree. Ingredients are consumed per whole batch; surplus is reported but not reused. `items` (crafted) and `raw` are sorted by name; only items reachable from the orders appear and are validated. Order quantities, `makes` and `needs` quantities must be positive integers (`RangeError`). Recipes that reach each other throw `GraphError` `CYCLE`; to get a stable path treat each reachable item as a task whose `deps` are its ingredient names, with both the tasks and the `deps` sorted by name.
- `buyList(raw, stock, packs?)` turns a raw list into a shopping list using the formulas in its JSDoc (stock is used first, the rest is bought in whole packs, no pack size means 1, an item missing from `stock` has none). Lines keep the input order.

## ledger.js

- `allocate(totalCents, weights)` is the largest-remainder method on exact arithmetic (totals and weights may reach `Number.MAX_SAFE_INTEGER`). Equal remainders go to the lower index first. A negative total is the mirror image of the positive one and no share is ever `-0`.
- `costBill(rawLines, prices)` prices each line at `quantity * cents / per` rounded to a whole cent with halves rounding up, and the total is the sum of the rounded lines. An item without its own entry in `prices`, or an invalid price, is a `RangeError`.
- `earnedValue(items, asOfDay)` follows the standard definitions of budget at completion, planned value, earned value, actual cost, variances and the CPI/SPI indices, with these conventions: planned value of an item is pro rata by days elapsed between its `start` and `finish` (the whole budget from `finish`, nothing up to `start`); planned and earned value are rounded to whole cents per item, halves away from zero, and then summed; `cpi` and `spi` are rounded to two decimals, halves away from zero, from the exact ratio; `eacCents = round(bac * ac / ev)` and `etcCents = eac - ac`. A figure whose divisor is zero is `null` (`eacCents` and `etcCents` need both `ev` and `ac` above zero). Invalid days or item fields are a `RangeError`.

## calendar.js

Dates are ISO `'YYYY-MM-DD'` strings; a day number counts days from 1970-01-01. A calendar is `{ weekend?, holidays? }` with weekday numbers 0 = Sunday to 6 = Saturday (default `[0, 6]`) and ISO holiday dates; a calendar with no working day is a `RangeError`, as is any malformed or impossible date.

- `addWorkDays(date, n, calendar)`: zero days gives the first working day on or after `date`; each further day moves to the next working day.
- `workDaysBetween(from, to, calendar)` counts working days `d` with `from <= d < to` (0 when `to <= from`); `workingDaysIn` lists them.
- `scheduleOnCalendar(tasks, startDate, calendar)` puts `schedule(tasks)` on the calendar: working day 0 is the first working day on or after `startDate` and schedule time `t` is the start of working day `t`. A job's `startDate` is the date of working day `start`; its `finishDate` is the date of the last day it works (working day `finish - 1`), or `startDate` for a milestone. The project `finishDate` is the date of working day `max(makespan - 1, 0)`.

## sleds.js

`packSleds(items, sled)` is first-fit decreasing. Items that can never fit an empty sled (too heavy, too bulky, or fragile when `maxFragile` is 0) are `unplaceable`, sorted by id. The others go in this order: heavier first, then larger volume first, then id ascending; each goes on the first sled, in opening order, that stays within the weight, volume and fragile-count limits, or on a new sled. A sled lists its ids in the order they were placed. Invalid capacities or sizes, or a repeated id, are a `RangeError`.

## reschedule.js

`reschedule(tasks, progress, today)` re-plans a running build with an unlimited crew. A `done` task keeps its real `start` and `finish`; a `running` task keeps its `start` and finishes at `today + remaining`; every other task is pending and starts at the later of `today` and the latest finish among its dependencies, keeping its planned duration (a pending milestone has length 0). A task with progress needs all its dependencies done. `slip` is the new makespan minus the original plan's, and `moved` lists the tasks (in `schedule` order) that now finish later than originally planned. Unknown ids in `progress` are `UNKNOWN_ID`; any other invalid input is a `RangeError`; graph and duration errors are those of `schedule`.
