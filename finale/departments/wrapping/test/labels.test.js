import assert from 'node:assert/strict';
import { test } from 'node:test';
import { displayWidth, fitPrefix, formatTag, padEndWidth, padStartWidth, truncate, wrapText } from '../src/labels.js';
import { callInWorker, createRng } from './support.js';

const LABELS_URL = new URL('../src/labels.js', import.meta.url);

test('displayWidth: ASCII, Korean, Japanese and fullwidth Latin text', () => {
  assert.equal(displayWidth('Hello'), 5);
  assert.equal(displayWidth(''), 0);
  assert.equal(displayWidth('日本語'), 6);
  assert.equal(displayWidth('한글'), 4);
  assert.equal(displayWidth('ＡＢ'), 4);
  assert.equal(displayWidth('x日y'), 4);
});

test('displayWidth: accented letters, zero width space and tab', () => {
  assert.equal(displayWidth('e\u0301'), 1, 'e followed by U+0301');
  assert.equal(displayWidth('\u00e9'), 1);
  assert.equal(displayWidth('a\u200bb'), 2, 'a, U+200B, b');
  assert.equal(displayWidth('a\tb'), 2, 'a, tab, b');
});

test('displayWidth: heart, gift, family, flag and thumbs-up emoji', () => {
  assert.equal(displayWidth('🎁'), 2);
  assert.equal(displayWidth('\u2764\ufe0f'), 2, 'U+2764 U+FE0F');
  assert.equal(displayWidth('\u2764'), 1, 'U+2764 alone');
  assert.equal(displayWidth('👨\u200d👩\u200d👧'), 2, 'three people joined by U+200D');
  assert.equal(displayWidth('🇫🇮'), 2, 'flag of Finland');
  assert.equal(displayWidth('👍🏽'), 2, 'thumbs up with skin tone modifier');
});

test('fitPrefix: ASCII, Japanese and family-emoji text against column budgets', () => {
  assert.equal(fitPrefix('abcdef', 3), 'abc', "'abcdef' within 3 columns");
  assert.equal(fitPrefix('abc', 10), 'abc');
  assert.equal(fitPrefix('abc', 0), '');
  assert.equal(fitPrefix('日本語', 5), '日本', "'日本語' within 5 columns");
  assert.equal(fitPrefix('a👨\u200d👩\u200d👧b', 2), 'a', "'a', family emoji, 'b' within 2 columns");
});

test('truncate: ASCII and Japanese text at widths from 1 to 8 columns', () => {
  assert.equal(truncate('Hello', 5), 'Hello');
  assert.equal(truncate('Hello, world', 8), 'Hello, \u2026');
  assert.equal(truncate('abc', 1), '\u2026');
  assert.equal(truncate('日本語テキスト', 8), '日本語\u2026', "'日本語テキスト' at width 8");
});

test('padEndWidth and padStartWidth: Japanese, accented and long words', () => {
  assert.equal(padEndWidth('日本', 6), '日本  ');
  assert.equal(padStartWidth('\u00e9', 3), '  \u00e9');
  assert.equal(padEndWidth('e\u0301', 3), 'e\u0301  ');
  assert.equal(padEndWidth('toolong', 3), 'toolong');
  assert.equal(padStartWidth('toolong', 3), 'toolong');
});

test('wrapText: "the quick brown fox jumps over" at 10 columns', () => {
  assert.deepEqual(wrapText('the quick brown fox jumps over', 10), ['the quick', 'brown fox', 'jumps over']);
});

test('wrapText: paragraphs, blank lines, tabs and repeated spaces', () => {
  assert.deepEqual(wrapText('a b\n\nc', 10), ['a b', '', 'c']);
  assert.deepEqual(wrapText('a  \t b', 10), ['a b']);
  assert.deepEqual(wrapText('', 10), ['']);
});

test('wrapText: 10-letter and 8-letter words at 4 columns', () => {
  assert.deepEqual(wrapText('abcdefghij kl', 4), ['abcd', 'efgh', 'ij', 'kl']);
  assert.deepEqual(wrapText('ab abcdefgh', 4), ['ab', 'abcd', 'efgh']);
});

test('wrapText: Japanese words at 8 and 9 columns', () => {
  assert.deepEqual(wrapText('日本語 テキスト 文字', 8), ['日本語', 'テキスト', '文字']);
  assert.deepEqual(wrapText('日本語 ab', 9), ['日本語 ab']);
});

test('wrapText with balanced layout: "aaa bbb cc ddddd" at 7 columns', () => {
  assert.deepEqual(wrapText('aaa bbb cc ddddd', 7), ['aaa bbb', 'cc', 'ddddd']);
  assert.deepEqual(wrapText('aaa bbb cc ddddd', 7, { balanced: true }), ['aaa', 'bbb cc', 'ddddd']);
});

test('wrapText with balanced layout: texts of two and four words at 20 and 6 columns', () => {
  assert.deepEqual(wrapText('aaa bbb', 20, { balanced: true }), ['aaa bbb'], "'aaa bbb' at 20 columns");
  assert.deepEqual(wrapText('aa bbb cc dddd', 6, { balanced: true }), ['aa bbb', 'cc', 'dddd']);
});

test('wrapText with balanced layout: 120 generated texts against an exhaustive search (generated)', () => {
  const rng = createRng(2024);
  const syllables = ['a', 'bo', 'cat', 'door', 'eagle', 'fo', 'gum'];
  const raggedness = (lines, width) => lines.slice(0, -1).reduce((sum, line) => sum + (width - displayWidth(line)) ** 2, 0);
  for (let round = 0; round < 120; round += 1) {
    const words = Array.from({ length: rng.int(1, 9) }, () => rng.pick(syllables));
    const width = rng.int(5, 12);
    let best = Infinity;
    for (let mask = 0; mask < 1 << (words.length - 1); mask += 1) {
      const lines = [[words[0]]];
      for (let i = 1; i < words.length; i += 1) {
        if (mask & (1 << (i - 1))) lines.push([words[i]]);
        else lines.at(-1).push(words[i]);
      }
      const joined = lines.map((line) => line.join(' '));
      if (joined.every((line) => displayWidth(line) <= width)) best = Math.min(best, raggedness(joined, width));
    }
    const text = words.join(' ');
    const got = wrapText(text, width, { balanced: true });
    assert.equal(got.join(' '), text, `"${text}" at ${width} columns gave ${JSON.stringify(got)}: expected the same words in order`);
    assert.ok(got.every((line) => displayWidth(line) <= width), `"${text}" at ${width} columns gave ${JSON.stringify(got)}: expected every line within ${width} columns`);
    assert.equal(raggedness(got, width), best, `"${text}" at ${width} columns gave ${JSON.stringify(got)}: expected raggedness ${best}`);
  }
});

test('wrapText with balanced layout: 150-word paragraph at 60 columns', async () => {
  const rng = createRng(77);
  const vocabulary = ['ho', 'snow', 'sleigh', 'cocoa', 'tinsel', 'elf', 'jingle', 'star'];
  const text = Array.from({ length: 150 }, () => rng.pick(vocabulary)).join(' ');
  const lines = await callInWorker(LABELS_URL, 'wrapText', [text, 60, { balanced: true }]);
  assert.equal(lines.join(' '), text);
  assert.ok(lines.every((line) => displayWidth(line) <= 60));
});

test('formatTag: 20-column tag with a two-line note', () => {
  const tag = formatTag({ recipient: 'Ann', id: 'g1', note: 'Happy birthday, see you soon' }, { width: 20, noteLines: 2 });
  assert.deepEqual(tag, [
    '+------------------+',
    '| To: Ann          |',
    '|                  |',
    '| Happy birthday,  |',
    '| see you soon     |',
    '|              #g1 |',
    '+------------------+',
  ]);
});

test('formatTag: 14-column tag with a seven-word note and two note lines', () => {
  const tag = formatTag({ recipient: 'Ann', id: 'g1', note: 'one two three four five six seven' }, { width: 14, noteLines: 2 });
  assert.deepEqual(tag.slice(3, 5), ['| one two    |', '| three fou\u2026 |']);
});

test('formatTag: default options, and noteLines 0', () => {
  const tag = formatTag({ recipient: 'Bo', id: 'x', note: '' });
  assert.equal(tag.length, 8);
  assert.ok(tag.every((line) => line.length === 30), tag.join('\n'));
  assert.equal(formatTag({ recipient: 'Bo', id: 'x', note: 'ignored note' }, { noteLines: 0 }).length, 5);
});

test('formatTag: Japanese recipient and 40-character id in a 20-column tag', () => {
  const tag = formatTag({ recipient: '日本語の名前はとても長い', id: 'x'.repeat(40), note: '' }, { width: 20, noteLines: 0 });
  assert.equal(tag[1], '| To: 日本語の名\u2026  |');
  assert.equal(tag[3], '| #xxxxxxxxxxxxxx\u2026 |');
});

test('formatTag: 80 generated tags with mixed scripts and emoji (generated)', () => {
  const rng = createRng(9);
  const pieces = ['Ann', '日本語', 'Zoë', '👨\u200d👩\u200d👧', 'wonderful', 'x', 'e\u0301', '🎁', 'Christmas'];
  for (let round = 0; round < 80; round += 1) {
    const width = rng.int(12, 40);
    const noteLines = rng.int(0, 4);
    const text = (count) => Array.from({ length: count }, () => rng.pick(pieces)).join(rng.chance(0.5) ? ' ' : '');
    const tag = formatTag({ recipient: text(rng.int(1, 6)), id: text(rng.int(1, 3)), note: text(rng.int(0, 12)) }, { width, noteLines });
    assert.equal(tag.length, noteLines + 5, `width ${width}, noteLines ${noteLines}`);
    for (const line of tag) assert.equal(displayWidth(line), width, `expected every line to be ${width} columns wide:\n${tag.join('\n')}`);
  }
});

test('label functions: invalid widths and option values', () => {
  assert.throws(() => truncate('abc', 0), RangeError);
  assert.throws(() => truncate('abc', 2.5), RangeError);
  assert.throws(() => wrapText('abc', 1), RangeError);
  assert.throws(() => wrapText('abc', 3.5), RangeError);
  assert.throws(() => formatTag({ recipient: 'A', id: '1' }, { width: 11 }), RangeError);
  assert.throws(() => formatTag({ recipient: 'A', id: '1' }, { noteLines: -1 }), RangeError);
});
