# Wrapping Bench Log: Christmas Night, All Gifts Tied
*Filed by The Wrapper, ribbon scissors in hand, tape dispenser cooling down.*
Status: `npm run test:wrapping` — 100 tests, 100 pass, 0 fail.

## Repairs from the earlier shift
**manifest.js**
- Line numbers after multi-line quoted fields drifted low: `\n` inside quotes
  now advances the counter (CRLF counts once, via its `\n`).
- CRLF ends leaked `\r` into the last field: CRLF is now the terminator
  outside quotes, not just LF.
- `parseInt` let `12abc`/`1.5` pass as numbers; digits-only plus safe-integer
  now enforce the spec.
- Serialization left edge-whitespace fields unquoted, so re-reading trimmed
  them; such fields are quoted now and round-trip intact.

**packer.js**
- Dimensions sorted as strings (100 before 20); the sort is numeric now.
- Exact fits were rejected (`<`); fit comparisons are inclusive.

**splitter.js**
- `splitOrder` was a throwing stub; it now does first-fit decreasing per spec
  (unpackable first, largest padded volume first, smallest holding box).

**paper.js**
- `roundUp5` pushed exact multiples up another 5 mm; it is a true ceiling.
- `orientSheet` rejected a long side exactly roll-wide; that fits.
- `planRolls` was a throwing stub; the shelf heuristic is implemented per
  spec, with `RangeError` for a bad roll or uncuttable sheet.

**ribbon.js**
- Spools needed `remaining > cost`, refusing exact fits; now `>=`, and
  `planOrderSpools` callers pass true cost, not a `cost - 1` fudge.
- Split orders were cut shortest-first; now longest-first, ties by lower index.

**labels.js**
- Code-point splitting tore emoji sequences, flags and combining marks apart;
  grapheme clusters (`Intl.Segmenter`) are kept whole.
- `fitPrefix` stopped at exactly the budget; "at most" is inclusive.
- `truncate` stacked "…" on a full-width prefix; prefix budget is width-1.
- Greedy wrapping refused an exactly-full line; `<` became `<=`.
- Balanced wrapping recomputed recursion exponentially; the memoised DP keeps
  the same cost/tie rules and handles long paragraphs promptly.
- `formatTag` was a throwing stub; tags now follow spec (validated options,
  truncated To/# lines, note overflow joined and truncated).

**pipeline.js**
- Recipients mapped from all items let a duplicate id overwrite the first
  row's recipient; the map now comes from deduped items.
- Report widths used string `.length`; they now use display columns.

## My review pass

Walked every hunk against the README and grepped the diff for fixture names
and expected values: none. Probes beyond the visible tests (balanced wrap vs
an exhaustive oracle, flag/ZWJ boundaries, CRLF line numbers, whitespace
round-trips, exact-fit shelves/spools/boxes) all follow the written rules.

**Changed nothing in `src/` during review** — the earlier repairs were already
root-cause fixes, and the bench still runs 100/100 green. Every bow tied,
every tag legible at midnight. Merry Christmas; mind the tape on your sleeves.
