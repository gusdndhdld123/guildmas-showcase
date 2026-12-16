# Naughty List

The Closer's department. The Naughty List office closes the books on every child
before the sleigh leaves: it matches messy names, merges duplicate records,
scores niceness from the year's deeds, answers filter queries, summarises the
results and prints the final ranked report.

The department is lit when every test in `test/` passes. This README says what each
function is for and fixes the conventions that tests cannot guess (formats, orders,
rounding, error classes). Everything else is ordinary behaviour for the domain: the
tests, with their descriptive names, show the rest. Do not edit the tests or the
fixtures.

```text
src/instants.js  parsing ISO-8601 timestamps
src/names.js     name normalization, edit distance, similarity, matching, ordering
src/dedupe.js    merging duplicate child records
src/scoring.js   niceness score with decaying, capped deeds
src/query.js     the filter language (QueryError, tokenize, getField, compile)
src/report.js    classification, ranking, pagination, sorting, summaries, closeTheBooks
```

`dedupe.js` and `scoring.js` build on `instants.js` and `names.js`; `report.js` builds on all
of them. When a report test fails, check the lower modules first.

## Conventions

- Plain JavaScript ES modules, no dependencies, no clock, no randomness. Functions never
  modify their arguments.
- Behaviour never depends on the machine time zone. Timestamps are ISO-8601 strings and
  are always ordered and subtracted as the instants they denote.
- "Compare text" means plain `<` / `>` on strings (code unit order).
- Every test has a time limit; implementations are expected to stay efficient on large inputs.

A child record: `id`, `name`, `birthdate` (`YYYY-MM-DD`, `null` or missing), `region`,
`updatedAt` (ISO-8601 instant, may be missing or garbage) and `deeds` (missing means none).
A deed is `{ id, category, points, at }`; `points` is negative for naughty deeds.

## instants.js

`parseInstant(text) -> number` reads an ISO-8601 date (`2024-12-24`) or date-time
(`2024-12-24T18:30`, optional seconds and fraction, `Z` or `±hh:mm`) into milliseconds since
the epoch. A date or a date-time without an offset means UTC. Anything that is not a real
calendar date and time (including non-strings) gives `NaN`; it never throws. Digits
beyond milliseconds are dropped. Surrounding whitespace is ignored.

## names.js

- `normalizeName(name)`: canonical comparison form. Unicode compatibility decomposition
  (NFKD), combining marks removed (so accents go, but letters that do not decompose, like
  `ø`, stay), lower case, `ß` to `ss`, dash punctuation (Unicode `Pd`) and underscores to a
  space, every other character that is not a letter, number or whitespace deleted, whitespace
  runs collapsed and trimmed. Throws `TypeError` for non-strings.
- `levenshtein(a, b)`: edit distance (insert, delete, substitute, each 1; a swap of
  neighbours is 2) on the strings exactly as given, counted in Unicode **code points**.
- `similarity(a, b)`: `(maxLength - distance) / maxLength` on the normalized names, lengths in
  code points; 1 when both are empty after normalizing.
- `namesMatch(a, b, threshold = DEFAULT_THRESHOLD)`: similarity at or above the threshold
  (`DEFAULT_THRESHOLD` is `0.85`). A name that normalizes to nothing matches nothing.
- `bestMatch(name, candidates, threshold)`: the most similar candidate that matches, as
  `{ index, name, similarity }`, or `null`. The earliest candidate wins a tie.
- `compareNames(a, b) -> -1 | 0 | 1`: locale-independent ordering for display names: by
  normalized form first, then by the raw strings, both in code point order.

## dedupe.js

`mergeRecords(records, { threshold }) -> mergedRecords` collapses duplicates into one record per
person.

- Two records are linked when both have a birthdate, the birthdates are equal and
  `namesMatch` holds. If A matches B and B matches C, all three are one person, in any input order.
- One merged record per person, in order of the person's earliest record.
- The newest record of a group is the one with the latest `updatedAt` instant; missing or
  unparsable values are older than any valid one; on equal instants the record that is
  **earlier in the input** counts as newer.
- Each top-level field (except `deeds`) takes its value from the newest record that has a
  non-null value for it. Fields that are empty everywhere are left out.
- `deeds` are the union by deed `id` (the copy from the newest record wins), as new objects,
  sorted by `at` instant, then by `id` (compare text).
- `mergedIds` lists the ids of the group's records in input order.

## scoring.js

Constants: `BASE_SCORE = 50`, `DEFAULT_HALF_LIFE_DAYS = 90`,
`DEFAULT_CAPS = { chores: 30, kindness: 25, homework: 20 }`.

- `roundHalfUp(value)`: round to 2 decimals as `Math.round(value * 100) / 100` (halves go
  toward positive infinity: `-0.125` gives `-0.12`) and never return `-0`.
- `decayWeight(days, halfLifeDays)`: `0.5 ** (days / halfLifeDays)`. `RangeError` unless the
  half-life is a positive finite number.
- `breakdown(deeds, asOf, { halfLifeDays, caps })`: one row `{ category, total, contribution }`
  per category that has a counted deed, sorted by category name (compare text). A deed's age is
  the exact fractional number of days between `deed.at` and `asOf`; deeds after `asOf` are
  ignored; a deed counts `points * decayWeight(age)`. `total` is the sum for the category;
  `contribution` is that total limited from above by the category's own entry in `caps`
  (the cap applies to the decayed total and limits from above only; categories without an own
  entry are uncapped; a `caps` option replaces the defaults entirely).
- `weightedScore(deeds, asOf, options)`: `BASE_SCORE` plus all contributions, not clamped or
  rounded.
- `niceness(deeds, asOf, options)`: `weightedScore` clamped to `[0, 100]`, then `roundHalfUp`.
- `trend(deeds, from, to, options)`: `roundHalfUp(weightedScore at to - weightedScore at from)`.
  `RangeError` when `to` is before `from`.

Every function here throws `RangeError` for an unparsable timestamp or an invalid half-life,
even when there are no deeds.

## query.js

The filter language: boolean expressions over a record, for example

```text
score >= 50 AND (region = 'EU' OR deeds.count > 3) AND NOT name ~ 'bob'
```

- `QueryError(message, position)`: `name` is `'QueryError'`, `position` a zero-based index
  into the source.
- `getField(record, path)`: follows a dot-separated path through **own** properties of
  objects and arrays (indexes and `length` included) and gives `undefined` for anything else
  (strings are not traversed, inherited properties are never followed).
- `tokenize(source)`: tokens `{ type, value, position }` with `type` one of `number`, `string`
  (value is unescaped), `literal` (`true`, `false`, `null`; lower case only), `path`, `keyword`
  (value upper-cased) and `operator`, followed by `{ type: 'end', position: source.length }`.
  A lexical problem stops the list with `{ type: 'error', message, position }` instead of the
  end token.
- `compile(source)`: returns a reusable `predicate(record) -> boolean` that never throws,
  whatever the record. `TypeError` for a non-string source, `QueryError` for any lexical or
  syntax error.

Lexical rules: whitespace separates tokens. Numbers are `-?digits[.digits]`. Strings use `'`
or `"`, with `\\`, `\'`, `\"` as the only escapes. A word is a letter or underscore followed
by letters, digits and underscores, optionally followed by `.segment` groups (segments
may start with a digit: `tags.0`). A word without a dot that equals `AND`, `OR`, `NOT`, `IN`
or `BETWEEN` in any letter case is a keyword; the lower-case words `true`, `false`, `null`
are literals; every other word is a field path. Operators: `=` `!=` `<` `<=` `>` `>=` `~`
`(` `)` `[` `]` `,`.

```text
expression := or
or         := and ( OR and )*
and        := not ( AND not )*
not        := NOT not | '(' expression ')' | comparison
comparison := path op value
            | path [NOT] IN list
            | path [NOT] BETWEEN bound AND bound
op         := '=' | '!=' | '<' | '<=' | '>' | '>=' | '~'
list       := '[' [ value ( ',' value )* ] ']'
value      := number | string | true | false | null
bound      := number | string          (both bounds of one test have the same type)
```

`NOT` binds tighter than `AND`, which binds tighter than `OR`. The left side of a
comparison is always a field path and the right side a literal; the right side of `~` is a
string. `BETWEEN` is inclusive at both ends.

Semantics. A missing field reads as `undefined`.

- `=` with `null` is true for `null` and for missing fields; otherwise it is strict equality
  (`5` never equals `'5'`). `!=` is the exact negation of `=`.
- `<` `<=` `>` `>=` `BETWEEN` apply to two numbers or two strings (strings by code unit
  order); every other combination, including a missing field, is false.
- `~` is a case-insensitive substring test on strings; other values are false.
- `IN` is true when the field equals any listed value under the `=` rule.
- `NOT IN` and `NOT BETWEEN` negate the whole test, so a missing field satisfies them.

Errors are found left to right and the leftmost one is reported. A syntax error is
reported at the start of the first token that cannot be accepted, or at `source.length`
when the input ends too early. A lexical error is reported at the offending character, at
the opening quote of an unterminated string and at the backslash of a bad escape.

## report.js

- `classify(score, { cutoff = 60, band = 5 })`: `'nice'` from `cutoff + band` upward,
  `'naughty'` below `cutoff - band`, otherwise `'review'`.
- `rankEntries(entries)`: new objects `{ ...entry, rank }` sorted by `score` descending, then
  `id` ascending (compare text). Competition ranking: equal scores share a rank and the next
  rank skips ahead (80, 80, 70 give 1, 1, 3).
- `paginate(entries, { limit = 10, cursor = null })` over ranked entries. A cursor is the text
  `"<score>:<id>"` of the last entry of the previous page (`String(score)`, a colon, the id,
  which may itself contain colons: split at the first one). A page starts at the first entry
  strictly after the cursor position in ranking order, whether or not that entry still
  exists. Returns `{ entries, nextCursor }`; `nextCursor` is `null` on the last page.
  `RangeError` for a limit that is not a positive integer or a malformed cursor.
- `sortEntries(entries, keys)`: a stable multi-key sort into a new array. A key is
  `{ field, order: 'asc' | 'desc' }` (`field` is a dotted path, `order` defaults to `'asc'`).
  Missing (`null`/`undefined`) values sort last in both directions. Values of different types
  sort numbers, then strings, then booleans (descending reverses this). Strings compare with
  `compareNames`. `RangeError` for a key without a field or with another order.
- `summarize(entries, { groupBy, field = 'score', percentiles = [50, 90] })`: one group per
  value of the `groupBy` path, ordered numbers ascending, strings (compare text), booleans,
  then the group for missing values (key `null`); without `groupBy` everything is one group
  with key `null`. A group is `{ key, count, mean, min, max, percentiles }` where `count` is
  the number of entries and the statistics use only entries whose `field` is a finite number
  (`null` when there are none). `mean` and the percentiles are rounded with `roundHalfUp`;
  `percentiles` maps `p<N>` to the N-th percentile by linear interpolation between closest
  ranks (0 is the minimum, 100 the maximum). `RangeError` for a percentile outside 0 to 100.
- `closeTheBooks(records, asOf, options = {})`: `mergeRecords`, then one entry per person
  `{ id, name, region, birthdate, score, status, deeds: { count, categories }, mergedIds }`
  (`score` from `niceness`, `status` from `classify`, `region` and `birthdate` `null` when
  missing, `deeds.count` counting every deed of the merged record, `deeds.categories` the
  distinct categories sorted), then `rankEntries` over all of them, so `rank` is the position
  among all children. A `where` filter (see `compile`) is applied to those ranked entries
  afterwards. The result is `{ entries, nextCursor, total, counts,
  groups? }`: `total` and `counts` (`{ nice, naughty, review }`) cover every selected entry,
  `entries` and `nextCursor` come from `paginate`, and with a `groupBy` option `groups` is
  `summarize` of every selected entry (using the `percentiles` option).

  Options: `cutoff`, `band`, `limit`, `cursor`, `where`, `similarity` (the threshold given to
  `mergeRecords`), `halfLifeDays`, `caps`, `groupBy`, `percentiles`.

## Running the tests

From the repository root:

```bash
npm run test:naughty-list
```

or directly: `TZ=America/Los_Angeles node --test departments/naughty-list/test/*.test.js`.
