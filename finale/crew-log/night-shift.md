# Night Shift — crew log

*soft hoo* Christmas Eve, 3 a.m., cocoa going cold, every clock on the wall right.
The department is lit: `npm run test:night-shift` — 98 pass, 0 fail.

## midnight.js
- `zoneOffsetMinutes` dropped the minutes of a `GMT±HH:MM` label (and rejected a `:SS` suffix): non-hour offsets were wrong.
- `weekdayOf` read a UTC-parsed date with machine-local `getDay()`: the answer depended on the host time zone.
- `zonedTimeToInstant` took the latest candidate for a repeated wall time: the spec says the first occurrence.
- `utcInstantOfLocalMidnight` now finds the first instant showing the date when 00:00 itself is skipped by a clock change.
- `localMinutesOf` let negative pre-epoch wall times go negative under `%`: the remainder is normalized into the day.

## route.js
- `deliveryOrder` bucketed midnight instants by whole UTC hour: zones minutes apart were merged into one stop.
- `nextStop` accepted a stop at exactly `nowMs` (`>=`): the spec wants strictly after.

## intervals.js
- `overlaps` used `<=` with no empty check: touching and empty intervals wrongly counted as overlapping.
- `mergeIntervals` overwrote the merged end with a contained interval's end, shrinking the union.
- `intersectIntervals` advanced the pointer whose interval *started* first: it now advances the one that ends first.

## jobqueue.js
- `backoffDelay` capped the base *before* multiplying by the factor: delays could overshoot `maxBackoffMs`.
- `runAttempt` only aborted the timeout signal on success; a throw skipped the abort. It now aborts in `finally`.
- `runJobs` never validated the backoff options: negative/NaN values now raise `RangeError`.

## cron.js
- `parseCron` steps picked values divisible by the stride instead of stepping from the range's low end.
- `domStar`/`dowStar` only recognized a field that is exactly `*`: now any field *starting with* `*` counts.
- `nextRun` was unimplemented: now searches local dates (starting a day early for clock-change spill), applies the dom/dow rule, and stops at the 8×366-day horizon.

## ratelimit.js
- `ceilDiv` was `floor(n/d)+1`: exact divisions were overcounted by one unit.
- `planAdmissions` was unimplemented: now simulates FCFS admission in integer milli-tokens, capped refill and all, in input order without mutating the requests.

## roster.js
- `expandRoster` sent a `24:00` end (`end === 1440`) to same-day midnight (`>` missed the equality): next-day midnight is correct.
- `minutesPerDate` was unimplemented: now splits elapsed time at local midnights, so 23/25-hour days and overnight shifts count exactly, overlaps double-count, idle dates drop out.
- `findOverlaps` scanned all pairs — fine for dozens, hopeless for the 300k-shift scale test: now groups by person, sorts by start, and sweeps only still-active shifts.

## Review notes (this shift)
- Read every changed line against the README and hunted for fixture/time-zone literals: none — no test-input special-casing anywhere in the diff.
- One change of mine, in `cron.js` only: `nextRun` broke off its scan 180 wall-minutes past a candidate, an assumed maximum clock jump. It now scans a matching date fully and stops only once the next date's first instant is past the best candidate found.
- Probes: brute-force candidate enumeration vs `nextRun` across Apia, Havana, Beirut, Santiago, Lord Howe, Casey, Troll and more (no mismatches); per-minute tally vs `minutesPerDate` around 2024 transitions in twelve zones (no mismatches).
- Tests re-run after the review change: still 98 pass, 0 fail.
