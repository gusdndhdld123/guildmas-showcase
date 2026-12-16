# Village Site Log: Christmas Eve, Night Shift

*Filed by The Foreman. Hard hat dented, cocoa cold, clipboard intact.*

Plans first, hammers second. The crew read the blueprint (README.md) before
swinging, and the site is lit: **100 of 100 tests green** on `npm run test:village`.

## Repairs on the job

**graph.js**
- `topoSort`: ready tasks came off a plain FIFO queue; now the earliest-listed ready task goes first, per spec.
- `findCycle`: the walk followed the last stuck dep and returned the lead-in too; now it follows the first stuck dep and trims to the loop.
- `transitiveReduction`: only looked one hop up; now carries full ancestor sets, so chained redundancy is dropped.

**schedule.js**
- `schedule`: milestones (duration 0) were rejected; now any integer `>= 0` is allowed.
- `schedule`: earliest times were recomputed recursively per task; now one pass in topo order.
- `schedule`: late finish took the first successor's late start; now the minimum, with sinks at the makespan.
- `scheduleWithCrew`: was unimplemented; now the spec's simulation (lateStart priority, input-order ties, milestones need no worker, time jumps to the next finish).

**reschedule.js**
- `reschedule`: was unimplemented; now replans done, running and pending tasks, validates progress, and reports `slip` and `moved`.

**calendar.js**
- `addWorkDays`: zero days returned a weekend start as-is; now snaps to the first working day.
- `scheduleOnCalendar`: `finishDate` used the finish boundary; now the last day worked (`finish - 1`), or `startDate` for a milestone.

**materials.js**
- `ceilDiv`: added an extra batch on exact multiples; now a true ceiling.
- Positive-integer check let 0 through; now requires at least 1.

**ledger.js**
- `allocate`: equal remainders went to the higher index; now the lower.
- `costBill`: float math rounded by luck; now exact BigInt with halves up, and quantity is validated.
- `earnedValue`: was unimplemented; now BAC/PV/EV/AC, variances, CPI/SPI, EAC/ETC per spec, with nulls on zero divisors.

**sleds.js**
- Sort broke weight ties small-volume-first; now large-volume-first.
- Volume limit was strict; a sled may now be filled exactly to capacity.

## Foreman's inspection

Walked every beam against the README. No test inputs hard-coded, no fixture
values smuggled in, no special cases. Ties, cycles, milestones, empty plans,
negative totals and rounding all follow written rules. **Nothing needed
changing in review.** One note for the next shift: `ceilDiv` in materials uses
float division. It is fine at workshop scale, but keep an eye on it if
quantities ever approach `Number.MAX_SAFE_INTEGER`.

Site's square, reindeer are fed, lights are on. Clocking out.
