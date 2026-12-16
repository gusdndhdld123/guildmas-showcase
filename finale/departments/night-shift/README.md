# Night Shift

Christmas Eve is a relay race against the clock. Midnight arrives at a different moment in every
time zone, the elves work in shifts that run past midnight, scheduled jobs fire on the wall clock of
the workshop, and the sleigh's job runner has to keep hundreds of flaky tasks moving without ever
running too many at once. The Night Owl keeps the clocks. Seven modules need your attention; the
tests in `test/` are the checklist, and each module has a test file with the same name
(`test/midnight.test.js` and so on). `test/scale.test.js` runs the roster code on a full season of shifts.

```text
npm run test:night-shift
# or, from the repository root:
TZ=America/Los_Angeles node --test departments/night-shift/test/*.test.js
```

## Conventions

- **Instant**: an integer number of milliseconds since the Unix epoch, like `Date.now()`.
- **Zone**: an IANA time zone name such as `Asia/Kolkata`. **Date**: a real calendar date `YYYY-MM-DD`.
- **Minutes**: integer minutes since 00:00 of a day (a day has 1440 of them).
- **Interval**: `{ start, end }`, half-open: it includes `start` and excludes `end`.
- Invalid arguments throw `RangeError` (unknown zone, impossible date, bad range and so on) unless a
  function says otherwise. Strings are ordered by plain code-unit comparison (`'Zed' < 'abe'`).
- The tests run with `TZ=America/Los_Angeles`; the answers must not depend on the time zone of the machine.
  `Intl.DateTimeFormat` knows the zones.
- **Wall-clock times and clock changes.** A wall-clock time that a clock change skipped (02:30 when the
  clocks jump from 02:00 to 03:00) means the instant that is later by the length of the gap (03:30). A
  wall-clock time that happens twice means its first occurrence. Every module that turns wall-clock
  times into instants uses these two rules.
- No dependencies, no real clock, no randomness. Do not edit the tests.

## `src/midnight.js`

Time zone arithmetic; everything else builds on it.

- `zoneOffsetMinutes(zone, instantMs)`: the zone's UTC offset at that instant in whole minutes, positive
  east of UTC (`Asia/Tokyo` is `540`).
- `utcInstantOfLocalMidnight(zone, date)`: the first instant at which the zone's clocks show `date`. When
  DST skips local midnight, that is the instant of the clock change; when midnight happens twice, the
  earlier one.
- `localDateOf(zone, instantMs)`: the `YYYY-MM-DD` the zone's clocks show at the instant.
- `localMinutesOf(zone, instantMs)`: the wall-clock time of day then, in whole minutes (seconds dropped), 0-1439.
- `zonedTimeToInstant(zone, date, minutes)`: the instant at which the zone's clocks show `minutes` (an integer
  0-1439) on `date`, following the two clock-change rules above.
- `dayLengthMinutes(zone, date)`: minutes from the start of `date` to the start of the next date.
- `addDays(date, days)`: calendar arithmetic with an integer `days` (negative goes back).
- `weekdayOf(date)`: `0` for Sunday to `6` for Saturday.

## `src/route.js`

Santa follows midnight around the globe. Uses `src/midnight.js`.

- `deliveryOrder(zones, date)`: stops `{ at, zones }` in ascending order of `at`, the instant local midnight of `date`
  arrives. Zones with exactly the same instant share a stop; names inside a stop are sorted and
  repeated names collapsed. The input is not modified.
- `nextStop(order, nowMs)`: given stops in any order, the stop with the smallest `at` that is strictly after
  `nowMs`, as a new `{ at, zones, waitMs }` (`zones` a copy, `waitMs = at - nowMs`), or `null`.

## `src/intervals.js`

Shift rosters, measured in minutes of one day, `[0, 1440)`: a shift from 22:00 to 06:00 is the two pieces
`[1320, 1440)` and `[0, 360)`.

- `parseShift(text)`: `'HH:MM-HH:MM'` (two digits each) into `{ start, end }`. An end at or before the start is on the
  next day and 1440 is added to it (`'22:00-06:00'` is `{ 1320, 1800 }`); `24:00` is allowed as an end only; a shift whose
  start equals its end is an error.
- `formatShift(interval)`: the inverse of `parseShift` for an interval that `splitAtMidnight` would accept; an end at exactly
  midnight is written `24:00` (`'22:00-24:00'`).
- `splitAtMidnight(interval)`: cuts an interval with integer `start` in `[0, 1440)` and `start < end <= start + 1440`
  into pieces that each lie within one day, in chronological order; anything else is an error.
- `mergeIntervals(intervals)`: new objects, sorted, with overlapping and touching intervals joined and empty
  ones dropped; `start > end` is an error. Inputs are never modified.
- `overlaps(a, b)`: whether two intervals share at least one minute.
- `intersectIntervals(a, b)` and `subtractIntervals(a, b)`: the minutes in both lists / in `a` but not in `b`, as
  merged, sorted new intervals. Each list may be unsorted and self-overlapping; `start > end` is an error, as
  in `mergeIntervals`.
- `coverage(shifts)`: merged intervals within one day covered by at least one shift string.
- `findGaps(shifts, { from = 0, to = 1440 })`: the uncovered intervals inside the window, clipped to it. The
  window needs integers with `0 <= from < to <= 1440`.
- `staffingLevels(shifts)`: a partition of `[0, 1440)` into `{ start, end, count }` segments, `count` being the number of
  shifts on duty (identical shifts count separately). Neighbouring segments with the same count are one.
- `understaffed(shifts, minimum)`: merged intervals of the day with fewer than `minimum` shifts on duty (`minimum` a non-negative integer).

## `src/jobqueue.js`

The sleigh's job runner.

- `backoffDelay(retry, options)`: `backoffMs * backoffFactor ** (retry - 1)`, never more than `maxBackoffMs`
  (defaults 100, 2, 30000), not rounded. `retry` counts from 1.
- `class JobTimeoutError extends Error`: `name` `'JobTimeoutError'`, `message` `job timed out after <timeoutMs>ms`, and a
  `timeoutMs` property.
- `runJobs(tasks, options)`: runs an array of functions (called with the 1-based attempt number; they may
  return a value or a promise, or throw) and resolves to one outcome per task **in task order**:
  `{ status: 'fulfilled', value, attempts }` or `{ status: 'rejected', error, attempts }` (the last attempt's
  error). A failing job never rejects the whole run. Options: `concurrency` (default 1, a positive integer or
  `Infinity`; a job holds its slot for all its attempts), `retries` (default 0), `backoffMs`, `backoffFactor`,
  `maxBackoffMs`, `timeoutMs` (per attempt, none by default; an attempt that exceeds it fails with
  `JobTimeoutError` and is retried like any failure) and `sleep`.
- `sleep(ms, signal?)` returns a promise that resolves after `ms` milliseconds and is how the tests control
  time (the default uses `setTimeout`). Backoff waits call `sleep(ms)`; each attempt with a timeout calls
  `sleep(timeoutMs, signal)`, and `runJobs` aborts that signal when the attempt settles; an aborted `sleep` rejects
  with the signal's reason.
- Invalid options reject the returned promise: `TypeError` for `tasks` that is not an array of functions or a
  `sleep` that is not a function, `RangeError` for out-of-range numbers.

## `src/cron.js`

Scheduled jobs on the workshop's wall clock.

- `parseCron(expr)`: a classic five-field expression (minute, hour, day of month, month, day of week; `*`,
  numbers, lists, ranges, `/step` after `*` or a range; no names; day of week 0-7 with both 0 and 7 meaning
  Sunday). Returns `{ minutes, hours, daysOfMonth, months, daysOfWeek, domStar, dowStar }`: sorted unique
  numbers (Sunday is 0 in `daysOfWeek`) and two booleans telling whether the day-of-month / day-of-week
  field *starts with* `*`.
- `nextRun(expr, afterMs, zone)`: the earliest instant strictly after `afterMs` whose wall-clock time in
  `zone` matches, with the usual cron rule for the two day fields. A matching time that DST skipped
  fires once, shifted by the gap; one that happens twice fires only at its first occurrence. Gives
  `null` if nothing matches within the next 8 years (counted as 8 * 366 days of local dates).
- `nextRuns(expr, afterMs, zone, count)`: up to `count` consecutive runs (a non-negative integer, else
  `RangeError`); fewer if the schedule runs out.

## `src/roster.js`

Who works when. Uses `src/midnight.js` and `src/intervals.js`.

- `expandRoster(entries, { zone, from, to })`: entries are `{ who, days, shift }` (`days` are weekdays 0-6 on which
  the shift **starts**, `shift` a shift string in the wall-clock time of `zone`). Every date from `from` to `to`
  inclusive is visited. Returns `{ who, date, start, end }` (the local start date; instants) sorted by `start`,
  then `who`, then `end`. Shifts that end after `to` are kept. `from` after `to` or a weekday that is not
  an integer 0-6 is a `RangeError`.
- `minutesPerDate(shifts, zone)`: elapsed working minutes per local date for `{ start, end }` instants (whole
  minutes, possibly overlapping, which then count twice). Returns `[{ date, minutes }]` ascending, without
  idle dates; `end < start` is an error.
- `findOverlaps(shifts)`: for `{ who, start, end }` shifts, the index pairs `[i, j]` (`i < j`, sorted) of the
  same `who` whose half-open ranges overlap; `end < start` is an error. The input can hold a few hundred thousand shifts.

## `src/ratelimit.js`

Keeping the sleigh's API polite.

- `createTokenBucket({ capacity, refillPerSecond, now })`: a bucket that starts full and gains
  `refillPerSecond` tokens per second continuously (fractions accumulate), never holding more than
  `capacity`; both are positive integers and `now()` is an injected clock in ms. It has
  `tryTake(count = 1)` (takes the tokens and returns `true`, or takes nothing and returns `false`),
  `available()` (whole tokens) and `waitMs(count = 1)` (the smallest whole number of milliseconds after which
  `count` tokens exist; 0 if they already do). `count` is an integer from 1 to `capacity`.
- `retryAfterSeconds(bucket, count = 1)`: `waitMs` in seconds, rounded up (an HTTP `Retry-After`).
- `planAdmissions(requests, { capacity, refillPerSecond })`: simulates a bucket that starts full at the time of
  the first arrival. Requests `{ at, cost = 1 }` (`cost` an integer from 1 to `capacity`) are served first come first served (by `at`, ties by array
  position); each is admitted at the first whole millisecond that is not before its arrival or the previous
  admission and at which the bucket holds `cost` tokens. Returns the admission instants in the order of
  `requests`, which is not modified.
