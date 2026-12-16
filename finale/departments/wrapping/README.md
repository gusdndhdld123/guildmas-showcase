# Wrapping department

The Wrapping department turns an order manifest (a CSV file) into wrapped gifts: it picks a box for every
gift, cuts wrapping paper from rolls, cuts ribbon from spools, writes gift tags and totals the order.
Everything lives in `src/`; the tests in `test/` (with fixtures in `test/fixtures/`) are the checks the
department is judged by. Run them from the repository root with `npm run test:wrapping`. The department is
done when every test passes.

| Module | What it does |
| --- | --- |
| `src/manifest.js` | `parseManifest`, `serializeManifest`: manifest CSV to gift items and row errors, and back |
| `src/packer.js` | `isHeavy`, `fitsInBox`, `boxVolume`, `paddedVolume`, `compareBoxes`, `packGifts`: one box per gift |
| `src/splitter.js` | `canHold`, `splitOrder`: shares several gifts of one recipient over as few boxes as possible |
| `src/paper.js` | `roundUp5`, `sheetSize`, `orientSheet`, `checkSheets`, `planRolls`, `rollsNeeded`: paper per box and cutting plan |
| `src/ribbon.js` | `ribbonLength`, `spoolsNeeded`, `planOrderSpools`: ribbon per box and spool plans |
| `src/labels.js` | `displayWidth`, `fitPrefix`, `truncate`, `padEndWidth`, `padStartWidth`, `wrapText`, `formatTag`: text layout |
| `src/pipeline.js` | `dedupeById`, `wrapOrder`, `formatReport`: the whole order and its report |

## Conventions

- Lengths are integer millimetres, weights integer grams, and nothing in this department returns a fractional
  number. The only rounding is rounding **up** to a multiple of 5 mm for paper sheets.
- Fit and capacity comparisons are inclusive: something exactly as large as the space available fits.
- A "positive integer" is a number with `Number.isInteger(x) && x > 0`. Functions that validate their numbers
  throw `RangeError`.
- Functions never modify their arguments and never depend on the clock, randomness or the time zone.
- Ties are always broken in input order unless stated otherwise. Names are compared in plain character-code
  order (`'Zeta'` before `'alpha'`), never with locale rules.

## `src/manifest.js`

```js
parseManifest(text) -> { items: ManifestItem[], errors: ManifestError[] }
serializeManifest(items) -> string
```

`parseManifest` reads standard CSV (RFC 4180 style: quoting, `""` escapes, line breaks inside quotes, CRLF,
optional BOM and final newline) with a header row. It never throws for bad content: a bad row becomes an
error and the other rows are still returned, items and errors in file order. Unquoted fields are trimmed,
quoted fields are kept exactly as written. Blank lines are skipped.

The header names are matched case-insensitively in any order; unknown columns are ignored. Required columns:
`id`, `recipient`, `length_mm`, `width_mm`, `height_mm`, `weight_g`; optional: `fragile`, `note`. Sizes and
weight are positive integers written with digits only. `fragile` accepts `true`/`yes`/`y`/`1` and
`false`/`no`/`n`/`0`/empty in any letter case; a missing column or an empty cell means not fragile.

```js
// ManifestItem  { id, recipient, length, width, height, weight, fragile, note, line }
// ManifestError { line, code, column, message }  (message is free text and never tested)
// code: 'missing-column' | 'unterminated-quote' | 'field-count' | 'required' | 'invalid-number'
//       | 'invalid-boolean' | 'duplicate-id' (the last one comes from pipeline.js)
```

`line` is the 1-based **physical** line on which the record starts. A row yields at most one error, the first
failing check of: unterminated quote, field count (`column: null`), empty `id`, empty `recipient`, `length_mm`,
`width_mm`, `height_mm`, `weight_g` (in this order), `fragile`. A header without all required columns gives
one `missing-column` error per missing column (required-column order, header line) and no items.

`serializeManifest` is the inverse: header `id,recipient,length_mm,width_mm,height_mm,weight_g,fragile,note`,
every record ends with `\n`, `fragile` is `true` or `false`, and `parseManifest` reads the output back to the
same items.

## `src/packer.js`

Constants `PADDING_MM = 20` (on every side of a fragile gift) and `HEAVY_WEIGHT_G = 5000`.
A gift is `{ id, length, width, height, weight, fragile? }`; a box type is `{ name, length, width, height, reinforced? }`.

- `isHeavy(gift)`: heavier than `HEAVY_WEIGHT_G`.
- `fitsInBox(gift, box)`: fits by size in any orientation, fragile gifts including their padding. Weight is ignored.
- `boxVolume(box)` and `paddedVolume(gift)` in mm^3 (a fragile gift is `2 * PADDING_MM` bigger in each dimension).
- `compareBoxes(a, b)`: sort order from smallest volume to largest, equal volumes by `name`.
- `packGifts(gifts, boxTypes) -> { packed: { id, box, padding }[], unpackable: { id, reason }[] }`: every gift gets
  the smallest box type that fits it (heavy gifts only reinforced ones). `reason` is `'too-large'` when no box
  fits by size and `'needs-reinforced'` when only plain boxes fit a heavy gift. `padding` is `PADDING_MM` for
  fragile gifts, else 0; `box` is a copy. Both lists follow the order of `gifts`.

## `src/splitter.js`

`FILL_PERCENT = 75`: a box may only be filled this far, counting `paddedVolume`s.

- `canHold(gifts, box)`: every gift fits by size, the padded volumes add up to at most `FILL_PERCENT` percent of
  the box volume, and the box is reinforced if any gift is heavy or the total weight exceeds `HEAVY_WEIGHT_G`.
- `splitOrder(gifts, boxTypes) -> { boxes: { box, gifts: string[] }[], unpackable: { id, reason }[] }` shares the gifts of
  one recipient over boxes with first-fit decreasing. Gifts that no box type can hold alone are `unpackable`
  (reasons as in `packGifts`: `'needs-reinforced'` if a reinforced version of some box type would hold the gift,
  else `'too-large'`; input order). The others are sorted by `paddedVolume`, largest first, and each goes into
  the first existing group that some box type can hold together with it (`canHold`), otherwise it starts a new
  group. Finally every group gets the smallest box type (`compareBoxes`) that holds all its gifts. `boxes` are
  in group creation order, `gifts` are ids in placement order, `box` is a copy.

## `src/paper.js`

Constants `OVERLAP_MM = 20`, `ROUND_MM = 5`. A sheet is `{ wrap, span }`, a roll `{ width, length }`.

- `roundUp5(mm)`.
- `sheetSize(box) -> Sheet`: `wrap = roundUp5(2 * (width + height) + OVERLAP_MM)`, `span = roundUp5(length + height)`.
  `RangeError` if a dimension is not a positive integer.
- `orientSheet(sheet, roll) -> { across, along, problem }`: the side that runs across the roll must fit the roll
  width; the longer side goes across when it fits (this saves roll length), otherwise the shorter one.
  `problem` is `null`, or `'too-wide'` (even the shorter side is wider than the roll) or `'too-long'` (the
  `along` side is longer than the roll), checked in that order.
- `checkSheets(sheets, roll) -> { index, reason }[]`: the sheets that cannot be cut, in input order.
- `planRolls(sheets, roll) -> { rolls: { used, shelves: { y, height, items: { index, x, across, along }[] }[] }[], wasteMm2 }`
  lays all sheets out with the shelf heuristic and throws `RangeError` for an invalid roll or a sheet that cannot be cut:
  1. orient every sheet (`orientSheet`) and sort by `along`, largest first (ties: input order);
  2. place each sheet on the first shelf, in creation order and across all rolls, with `used + across <= roll.width`;
  3. otherwise open a new shelf `along` tall at the end of the **last** roll, or on a new roll if
     `used + along > roll.length`; a shelf's height is the `along` of its first sheet;
  4. `x` is the used width of the shelf before the sheet, `y` the roll length used before the shelf, `used` the
     roll length cut so far, and `wasteMm2` the area of all rolls minus the area of all sheets.
- `rollsNeeded(sheets, roll)`: the number of rolls of `planRolls` (0 for no sheets).

## `src/ribbon.js`

Constant `BOW_MM = 250`.

- `ribbonLength(box, { bow = true }) = 2 * length + 2 * width + 4 * height (+ BOW_MM)`; `RangeError` for bad dimensions.
- `spoolsNeeded(lengths, spool) -> { count, spools: { pieces: number[], remaining: number }[] }` cuts pieces from
  spools of `spool.length` with first-fit decreasing (longest piece first). Every piece, including the last one
  on a spool, uses its length plus `spool.cutWaste`. `pieces` are input indices in cutting order. `RangeError` for
  invalid numbers or a piece that cannot be cut from an empty spool.
- `planOrderSpools(orders, spool) -> { count, spools: { remaining, cuts: { order, piece }[] }[] }` with orders
  `{ id, pieces: number[] }`. An order stays on one spool whenever its total (piece lengths plus cut waste per piece) fits
  on a spool. Whole orders are placed first, largest total first (ties: input order), each on the first spool with
  room. Orders that exceed a spool are split afterwards, in input order: their pieces go longest first (ties: lower
  index) onto the first spool with room, including spools opened for other orders. Orders without pieces are ignored.
  `cuts` list the order id and the piece index within the order in cutting order.

## `src/labels.js`

Text layout in terminal columns, for gift tags and reports.

- `displayWidth(text)`: the number of terminal columns. East Asian wide and fullwidth characters and emoji
  (including sequences with variation selectors, joiners, modifiers and flags) take 2 columns, combining marks,
  zero-width and control characters take 0, everything else 1.
- `fitPrefix(text, columns)`: the longest prefix that is at most `columns` wide and ends between characters (an emoji sequence counts as one).
- `truncate(text, width)`: text that fits is unchanged, otherwise a prefix followed by `"…"` (U+2026, one column), at
  most `width` wide. `RangeError` for a width below 1.
- `padEndWidth(text, width)`, `padStartWidth(text, width)`: pad with spaces to `width` columns.
- `wrapText(text, width, { balanced = false }) -> string[]`, `width >= 2` (`RangeError` otherwise). Paragraphs are
  separated by `\n` (an empty one gives an empty line); inside a paragraph runs of spaces and tabs are single
  spaces. Lines are filled greedily and are at most `width` columns wide. A word wider than `width` is cut into
  chunks that end between characters, each on its own line, and the next word starts a new line. With `balanced`,
  each run of words between such long words is laid out to minimise the sum of the squared unused columns of all
  lines that are followed by another line of the paragraph; among equal layouts, the one with more words on the
  earlier lines wins.
- `formatTag({ recipient, id, note }, { width = 30, noteLines = 3 }) -> string[]` (`width >= 12`, `noteLines >= 0`,
  `RangeError` otherwise): lines of exactly `width` columns: a `+---+` border, `To: <recipient>`, an empty line,
  `noteLines` lines of the wrapped note (missing ones empty), `#<id>` right-aligned, a border. Text lines start
  with `| ` and end with ` |`. Recipient and id lines are truncated when too wide. If the note needs more than
  `noteLines` lines, the last kept line is replaced by the truncated text of itself and all following lines joined
  with single spaces.

## `src/pipeline.js`

- `dedupeById(items) -> { unique, errors }`: keeps the first item of every id (compared exactly) and reports later
  ones as `duplicate-id` errors with `column: 'id'` on their `line`.
- `wrapOrder(manifestText, config) -> WrapResult` with
  `config = { boxTypes, roll, spool, bow? }` (`bow` defaults to true) and
  `WrapResult = { gifts: { id, recipient, box, sheet, ribbon }[], rejected: { id, reason }[], errors, totals: { gifts, rolls, spools, ribbonMm } }`.
  Parse, dedupe, `packGifts`; `gifts` are the packed gifts in manifest order, with the box **name**, and the sheet and
  ribbon sized from the box (never from the gift). `rejected` is the `unpackable` list. `errors` are the manifest and
  duplicate errors sorted by `line`. `totals.rolls` and `totals.spools` come from `rollsNeeded` and `spoolsNeeded`
  over all sheets and ribbons; `RangeError`s from those propagate.
- `formatReport(result) -> string` renders a `WrapResult` as lines joined by `\n` (no trailing newline):
  1. `Gifts: <n>  Rolls: <n>  Spools: <n>  Ribbon: <mm> mm`
  2. if there are gifts: an empty line and a table with the columns `ID`, `RECIPIENT`, `BOX`, `SHEET` (`<wrap>x<span>`) and
     `RIBBON`, header first. Every column is as wide, in display columns, as its widest cell; cells are left-aligned
     except `RIBBON`, which is right-aligned; columns are separated by two spaces.
  3. if there are rejected gifts: an empty line, `Rejected:` and one line `  <id>: <reason>` each.
  4. if there are errors: an empty line, `Errors:` and one line `  line <line>: <code>` each, followed by
     ` (<column>)` when the error has a column.
