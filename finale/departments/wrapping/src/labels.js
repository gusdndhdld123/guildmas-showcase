const WIDE_RANGES = [
  [0x1100, 0x115f],
  [0x2e80, 0xa4cf],
  [0xac00, 0xd7a3],
  [0xf900, 0xfaff],
  [0xfe30, 0xfe6f],
  [0xff00, 0xff60],
  [0xffe0, 0xffe6],
  [0x20000, 0x3fffd],
];
const INVISIBLE = /^[\p{Cc}\p{Cf}\p{Mn}\p{Me}]+$/u;
const EMOJI = /^\p{Emoji_Presentation}|\uFE0F/u;

function assertInteger(name, value, min) {
  if (!Number.isInteger(value) || value < min) {
    throw new RangeError(`${name} must be an integer of at least ${min}, got ${value}`);
  }
}

const GRAPHEMES = new Intl.Segmenter('en', { granularity: 'grapheme' });

function clusters(text) {
  return Array.from(GRAPHEMES.segment(text), ({ segment }) => segment);
}

function clusterWidth(cluster) {
  if (INVISIBLE.test(cluster)) return 0;
  const first = cluster.codePointAt(0);
  if (EMOJI.test(cluster) || WIDE_RANGES.some(([low, high]) => first >= low && first <= high)) return 2;
  return 1;
}

/**
 * Width of text in terminal columns. Control, format, nonspacing-mark and enclosing-mark characters
 * take 0 columns, characters in the East Asian wide ranges U+1100-115F, U+2E80-A4CF, U+AC00-D7A3,
 * U+F900-FAFF, U+FE30-FE6F, U+FF00-FF60, U+FFE0-FFE6, U+20000-3FFFD and emoji (an emoji-presentation
 * character or a character followed by U+FE0F, with its joiners, modifiers and flag partners) take
 * 2 columns, everything else takes 1.
 *
 * @param {string} text
 * @returns {number}
 */
export function displayWidth(text) {
  return clusters(text).reduce((sum, cluster) => sum + clusterWidth(cluster), 0);
}

/**
 * The longest prefix that is at most `columns` columns wide and ends between characters
 * (an emoji sequence or a letter with its accents counts as one character).
 *
 * @param {string} text
 * @param {number} columns
 * @returns {string}
 */
export function fitPrefix(text, columns) {
  let used = 0;
  let prefix = '';
  for (const cluster of clusters(text)) {
    const width = clusterWidth(cluster);
    if (used + width > columns) break;
    used += width;
    prefix += cluster;
  }
  return prefix;
}

/**
 * Shortens text to at most `width` columns: text that fits is returned unchanged, otherwise a prefix
 * is followed by "…" (U+2026, one column) so that the result is as long as possible within `width`.
 *
 * @param {string} text
 * @param {number} width At least 1.
 * @returns {string}
 * @throws {RangeError} If `width` is not an integer of at least 1.
 */
export function truncate(text, width) {
  assertInteger('width', width, 1);
  if (displayWidth(text) <= width) return text;
  return `${fitPrefix(text, width - 1)}…`;
}

/**
 * Pads with spaces on the right up to `width` columns (no change if already wider).
 *
 * @param {string} text
 * @param {number} width
 * @returns {string}
 */
export function padEndWidth(text, width) {
  return text + ' '.repeat(Math.max(0, width - displayWidth(text)));
}

/**
 * Pads with spaces on the left up to `width` columns (no change if already wider).
 *
 * @param {string} text
 * @param {number} width
 * @returns {string}
 */
export function padStartWidth(text, width) {
  return ' '.repeat(Math.max(0, width - displayWidth(text))) + text;
}

function greedyLines(words, width) {
  const lines = [];
  let line = '';
  let used = 0;
  for (const word of words) {
    const wordWidth = displayWidth(word);
    if (line !== '' && used + 1 + wordWidth <= width) {
      line += ` ${word}`;
      used += 1 + wordWidth;
    } else {
      if (line !== '') lines.push(line);
      line = word;
      used = wordWidth;
    }
  }
  if (line !== '') lines.push(line);
  return lines;
}

function balancedLines(words, width, lastLineFree) {
  const widths = words.map(displayWidth);
  const memo = new Array(words.length + 1);
  memo[words.length] = { cost: 0, end: words.length };
  for (let start = words.length - 1; start >= 0; start -= 1) {
    let result = null;
    let used = -1;
    for (let end = start + 1; end <= words.length; end += 1) {
      used += widths[end - 1] + 1;
      if (used > width) break;
      const slack = width - used;
      const cost = (end === words.length && lastLineFree ? 0 : slack * slack) + memo[end].cost;
      if (result === null || cost <= result.cost) result = { cost, end };
    }
    memo[start] = result;
  }
  const lines = [];
  for (let start = 0; start < words.length; start = memo[start].end) {
    lines.push(words.slice(start, memo[start].end).join(' '));
  }
  return lines;
}
function wrapParagraph(paragraph, width, balanced) {
  const words = paragraph.split(/[ \t]+/).filter((word) => word !== '');
  if (words.length === 0) return [''];
  const lines = [];
  let run = [];
  const flush = (lastLineFree) => {
    lines.push(...(balanced ? balancedLines(run, width, lastLineFree) : greedyLines(run, width)));
    run = [];
  };
  for (const word of words) {
    if (displayWidth(word) <= width) {
      run.push(word);
      continue;
    }
    flush(false);
    for (let rest = word; rest !== ''; ) {
      const chunk = fitPrefix(rest, width);
      lines.push(chunk);
      rest = rest.slice(chunk.length);
    }
  }
  flush(true);
  return lines;
}

/**
 * Wraps text into lines of at most `width` columns.
 *
 * Text is split at `\n` into paragraphs (an empty paragraph gives one empty line); inside a paragraph
 * words are separated by runs of spaces and tabs, which become a single space. A word wider than
 * `width` is cut into chunks that end between characters, each chunk on its own line, and the next
 * word starts a new line. By default lines are filled greedily. With `balanced`, every run of words
 * between such long words is laid out to minimise the sum of the squared unused columns of all lines
 * that are followed by another line of the paragraph; among equal layouts the one with more words on
 * the earlier lines wins.
 *
 * @param {string} text
 * @param {number} width At least 2.
 * @param {{ balanced?: boolean }} [options]
 * @returns {string[]}
 * @throws {RangeError} If `width` is not an integer of at least 2.
 */
export function wrapText(text, width, { balanced = false } = {}) {
  assertInteger('width', width, 2);
  return text.split('\n').flatMap((paragraph) => wrapParagraph(paragraph, width, balanced));
}

/**
 * Lays out a gift tag as a box of ASCII borders, every line exactly `width` columns wide:
 * a border, `To: <recipient>`, an empty line, `noteLines` lines of the wrapped note (missing
 * lines are empty), `#<id>` right-aligned, a border. Text lines are indented by `| ` and end
 * with ` |`. The recipient line and the id line are truncated if too wide. If the note needs
 * more than `noteLines` lines, the last kept line is replaced by the truncated text of itself
 * and all following lines joined with single spaces.
 *
 * @param {{ recipient: string, id: string, note?: string }} gift
 * @param {{ width?: number, noteLines?: number }} [options] `width` defaults to 30 (at least 12),
 *   `noteLines` to 3 (at least 0).
 * @returns {string[]}
 * @throws {RangeError} On invalid options.
 */
export function formatTag({ recipient, id, note = '' }, { width = 30, noteLines = 3 } = {}) {
  assertInteger('width', width, 12);
  assertInteger('noteLines', noteLines, 0);
  const inner = width - 4;
  const border = `+${'-'.repeat(width - 2)}+`;
  const row = (text) => `| ${padEndWidth(text, inner)} |`;

  let notes = noteLines > 0 ? wrapText(note, inner) : [];
  if (notes.length > noteLines) {
    const rest = notes.slice(noteLines - 1).join(' ');
    notes = [...notes.slice(0, noteLines - 1), truncate(rest, inner)];
  }
  while (notes.length < noteLines) notes.push('');

  return [
    border,
    row(truncate(`To: ${recipient}`, inner)),
    row(''),
    ...notes.map(row),
    `| ${padStartWidth(truncate(`#${id}`, inner), inner)} |`,
    border,
  ];
}
