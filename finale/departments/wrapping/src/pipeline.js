import { padEndWidth, padStartWidth, displayWidth } from './labels.js';
import { parseManifest } from './manifest.js';
import { packGifts } from './packer.js';
import { rollsNeeded, sheetSize } from './paper.js';
import { ribbonLength, spoolsNeeded } from './ribbon.js';

/**
 * Keeps the first item of every id and reports the later ones as errors.
 * Ids are compared exactly (case-sensitive).
 *
 * @param {import('./manifest.js').ManifestItem[]} items
 * @returns {{ unique: import('./manifest.js').ManifestItem[], errors: import('./manifest.js').ManifestError[] }}
 */
export function dedupeById(items) {
  const seen = new Set();
  const unique = [];
  const errors = [];
  for (const item of items) {
    if (seen.has(item.id)) {
      errors.push({
        line: item.line,
        code: 'duplicate-id',
        column: 'id',
        message: `id "${item.id}" appears more than once; only the first row is used`,
      });
    } else {
      seen.add(item.id);
      unique.push(item);
    }
  }
  return { unique, errors };
}

/**
 * @typedef {object} WrapResult
 * @property {{ id: string, recipient: string, box: string, sheet: import('./paper.js').Sheet, ribbon: number }[]} gifts
 * @property {{ id: string, reason: 'too-large'|'needs-reinforced' }[]} rejected
 * @property {import('./manifest.js').ManifestError[]} errors
 * @property {{ gifts: number, rolls: number, spools: number, ribbonMm: number }} totals
 */

/**
 * Wraps a whole order: parse, dedupe, pick boxes, size paper and ribbon, count rolls and spools.
 *
 * @param {string} manifestText Raw manifest CSV.
 * @param {{
 *   boxTypes: import('./packer.js').BoxType[],
 *   roll: { width: number, length: number },
 *   spool: { length: number, cutWaste: number },
 *   bow?: boolean,
 * }} config `bow` defaults to true.
 * @returns {WrapResult}
 * @throws {RangeError} If a sheet cannot be cut from the roll or a ribbon piece from a spool.
 */
export function wrapOrder(manifestText, config) {
  const { items, errors: manifestErrors } = parseManifest(manifestText);
  const { unique, errors: duplicateErrors } = dedupeById(items);
  const { packed, unpackable } = packGifts(unique, config.boxTypes);

  const recipients = new Map(unique.map((item) => [item.id, item.recipient]));
  const gifts = packed.map(({ id, box }) => ({
    id,
    recipient: recipients.get(id),
    box: box.name,
    sheet: sheetSize(box),
    ribbon: ribbonLength(box, { bow: config.bow !== false }),
  }));

  const rolls = rollsNeeded(
    gifts.map((gift) => gift.sheet),
    config.roll,
  );
  const spools = spoolsNeeded(
    gifts.map((gift) => gift.ribbon),
    config.spool,
  ).count;

  return {
    gifts,
    rejected: unpackable,
    errors: [...manifestErrors, ...duplicateErrors].sort((a, b) => a.line - b.line),
    totals: {
      gifts: gifts.length,
      rolls,
      spools,
      ribbonMm: gifts.reduce((sum, gift) => sum + gift.ribbon, 0),
    },
  };
}

/**
 * Renders a `wrapOrder` result as plain text (lines joined by `\n`, no trailing newline):
 *
 * 1. `Gifts: <n>  Rolls: <n>  Spools: <n>  Ribbon: <mm> mm`
 * 2. if there are gifts: an empty line and a table with the columns ID, RECIPIENT, BOX, SHEET
 *    (`<wrap>x<span>`) and RIBBON, header first. Cells are left-aligned except RIBBON, which is
 *    right-aligned; every column is as wide (in display columns) as its widest cell and columns
 *    are separated by two spaces.
 * 3. if there are rejected gifts: an empty line, `Rejected:` and one line `  <id>: <reason>` each.
 * 4. if there are errors: an empty line, `Errors:` and one line `  line <line>: <code>` each,
 *    followed by ` (<column>)` when the error has a column.
 *
 * @param {WrapResult} result
 * @returns {string}
 */
export function formatReport(result) {
  const { totals } = result;
  const lines = [`Gifts: ${totals.gifts}  Rolls: ${totals.rolls}  Spools: ${totals.spools}  Ribbon: ${totals.ribbonMm} mm`];
  if (result.gifts.length > 0) {
    const rows = [
      ['ID', 'RECIPIENT', 'BOX', 'SHEET', 'RIBBON'],
      ...result.gifts.map((gift) => [gift.id, gift.recipient, gift.box, `${gift.sheet.wrap}x${gift.sheet.span}`, String(gift.ribbon)]),
    ];
    const widths = rows[0].map((_, column) => Math.max(...rows.map((row) => displayWidth(row[column]))));
    lines.push('');
    for (const row of rows) {
      lines.push(
        row.map((cell, column) => (column === 4 ? padStartWidth(cell, widths[column]) : padEndWidth(cell, widths[column]))).join('  '),
      );
    }
  }
  if (result.rejected.length > 0) {
    lines.push('', 'Rejected:', ...result.rejected.map(({ id, reason }) => `  ${id}: ${reason}`));
  }
  if (result.errors.length > 0) {
    lines.push('', 'Errors:', ...result.errors.map(({ line, code, column }) => `  line ${line}: ${code}${column ? ` (${column})` : ''}`));
  }
  return lines.join('\n');
}
