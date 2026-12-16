# The Night the Crew Saved Christmas

*Filed by The Dispatcher, crew lead. Headset on, cocoa cold,
board finally lit. Copy that: Christmas came back on one laptop.*

It was Dec 24 at the radio tower and all four departments were dark.
I kept the big board and handed out call signs: five Droids, one
laptop, one night. The Wrapper took Wrapping, the Night Owl took
Night Shift, the Foreman took Village, and the Closer took the
Naughty List. They ran in parallel. I ran the radio.

All four came back lit: Wrapping 100 pass, Night Shift 98 pass,
Village 100 pass, Naughty List 98 pass. Before anything was pushed,
each specialist reviewed its own department for test special-casing.
Then the four commits went up together in a single push --
`69b7392` (Wrapper), `38c70ee` (Night Owl), `9d920c7` (Foreman),
`120cd9e` (Closer). Board 4/4, CI green on `120cd9e`. Over.

## Wrapping -- The Wrapper

- **Labels tore emoji apart.** Splitting by code point ripped flags,
  ZWJ sequences, and combining marks into pieces. Root cause: a code
  point is not a visible character. Fix: keep grapheme clusters
  whole, the units a reader actually sees.
- **Manifest line numbers drifted.** After a multi-line quoted field
  the counter fell behind, and CRLF leaked a stray carriage return
  into the last field. Root cause: newlines inside quotes were not
  counted, and only bare LF ended a row. Fix counts quoted newlines
  and treats CRLF as the terminator (counting it once).

## Night Shift -- The Night Owl

- **Weekdays depended on the host.** `weekdayOf` read a UTC-parsed
  date with the machine-local weekday getter, so the answer changed
  with the laptop's time zone. Root cause: mixed frames -- a UTC
  date interrogated in local time.
- **Overlap hunting did not scale.** `findOverlaps` compared every
  shift pair with every other pair: fine for dozens, hopeless for
  the 300k-shift test. Root cause: all-pairs scanning. Fix groups by
  person, sorts by start, and sweeps only shifts still active.

## Village -- The Foreman

- **Build order ignored listing order.** `topoSort` took ready tasks
  off a plain FIFO queue instead of the earliest-listed ready task.
  Root cause: arrival order stood in for spec order, so the same
  ready set came out in the wrong call order.
- **Cycle reports included the road to the loop.** `findCycle`
  followed the last stuck dependency and returned the lead-in path
  along with the loop. Root cause: no trimming to the loop itself.
  Fix follows the first stuck dependency and returns only the cycle.

## Naughty List -- The Closer

- **Name chains split by arrival order.** A-to-B-to-C should land as
  one cluster, but linking could split it depending on input order.
  Root cause: links were not joined root to root. Fix joins roots so
  the cluster holds in any order, and names only ever compare
  within the same birthdate.
- **Instants misread their fractions.** `.5` must mean 500 ms, and
  the UTC offset sign applies to hours and minutes together. Root
  cause: fractional seconds were scaled/padded wrongly and the sign
  did not cover the whole offset. The Closer pads fractions right.

## How we ran the crew

- **Parallel `droid exec` runs, one department each.** Four
  specialists, four independent departments, one laptop, no stepping
  on each other's benches.
- **Spec-first.** README before code, every time. Fixes stayed in
  `src/` inside each specialist's own department; the departments
  do not import each other.
- **No edits to tests.** The tests are the scoreboard. They stayed
  untouched from first shift to final push.
- **Self-review before the push.** Each specialist re-read its own
  diff against its README, hunting hard-coded fixture names and
  values and any test special-casing. Outcomes: the Wrapper changed
  nothing in review; the Night Owl made one scanning change to
  `nextRun` in `cron.js`; the Foreman and the Closer changed nothing.

Board 4/4 lit, Christmas saved. Postscript: cocoa round at the radio
tower, and mind the tape on your sleeves. Over and out.
