# Naughty List: Shift Report, Christmas Eve

Filed by The Closer, green eyeshade on, fountain pen uncapped.
Status at close: 98 tests, 98 pass, 0 fail. The books balance.

## Entries corrected

- `src/instants.js` / `parseInstant`: fractions padded on the right (`.5` is 500 ms)
  and the offset sign applied to hours and minutes together.
- `src/names.js` / `bestMatch`: earliest candidate now wins a tie.
- `src/names.js` / `compareCodePoints`: a prefix now sorts before the longer string.
- `src/dedupe.js` / `clusterIndices`: links joined root to root, so A~B~C is one child
  in any input order; names compared only within the same birthdate.
- `src/dedupe.js` / `mergeCluster`: undated records no longer compare as NaN; deeds
  sorted by the instant they denote, not by their spelling.
- `src/scoring.js` / `roundHalfUp`: halves round toward positive infinity, per spec.
- `src/scoring.js` / `breakdown`: written from a stub. Fractional-day decay, future
  deeds ignored, own-category caps from above only, rows by category name.
- `src/scoring.js` / `trend`: score at `to` minus score at `from`.
- `src/query.js` / `tokenize`: keywords in any case; dotted words stay paths.
- `src/query.js` / `isOrderable`: only number-number or string-string may be ordered.
- `src/query.js` / `parse`: written from a stub. Recursive descent with NOT > AND > OR,
  [NOT] IN, [NOT] BETWEEN, leftmost error at its token, and a predicate that never throws.
- `src/report.js` / `rankEntries`: id tie-break in plain code-unit order.
- `src/report.js` / `summarize`: written from a stub. Typed group order, finite numbers
  only, inclusive interpolated percentiles, RangeError on bad percentiles.
- `src/report.js` / `closeTheBooks`: rank first, filter after; groups cover every
  selected child, not just the page; missing deeds count as none.

## Audit

Second pass, line by line against the README. No hard-coded fixture values, no
special cases for test inputs, tests untouched. Review found nothing to change.

The list is closed. Whoever said "it was my brother" has been filed under the
correct heading. Merry Christmas.
