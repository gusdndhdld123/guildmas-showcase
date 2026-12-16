import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseManifest, serializeManifest } from '../src/manifest.js';
import { assertSameList, createRng, readFixture, readJsonFixture } from './support.js';

const HEADER = 'id,recipient,length_mm,width_mm,height_mm,weight_g,fragile,note';

const summarize = (errors) => errors.map(({ line, code, column }) => ({ line, code, column }));

test('parseManifest: one complete row', () => {
  const { items, errors } = parseManifest(`${HEADER}\ng1,Ann,200,100,50,500,true,Handle with care\n`);
  assert.deepEqual(errors, []);
  assert.deepEqual(items, [
    {
      id: 'g1',
      recipient: 'Ann',
      length: 200,
      width: 100,
      height: 50,
      weight: 500,
      fragile: true,
      note: 'Handle with care',
      line: 2,
    },
  ]);
});

test('parseManifest: header with mixed case, reordered and extra columns', () => {
  const text = 'Weight_G , ID,Recipient,extra,HEIGHT_MM,Width_mm,length_mm\n 500,g9, Bo ,zzz,50,100,200\n';
  const { items, errors } = parseManifest(text);
  assert.deepEqual(errors, []);
  assert.deepEqual(items, [
    {
      id: 'g9',
      recipient: 'Bo',
      length: 200,
      width: 100,
      height: 50,
      weight: 500,
      fragile: false,
      note: '',
      line: 2,
    },
  ]);
});

test('parseManifest: quoted fields with commas, doubled quotes and padding spaces', () => {
  const text = [
    HEADER,
    'g1,"Smith, Ann",200,100,50,500,false,"She said ""hi"" ,  "',
    'we"ird,Cy,1,1,1,1,false,',
  ].join('\n');
  const { items, errors } = parseManifest(text);
  assert.deepEqual(errors, []);
  assert.equal(items.length, 2);
  assert.equal(items[0].recipient, 'Smith, Ann');
  assert.equal(items[0].note, 'She said "hi" ,  ');
  assert.equal(items[1].id, 'we"ird');
  assert.equal(items[1].note, '');
});

test('parseManifest: quoted note with line breaks in a CRLF file', () => {
  const text = `${HEADER}\r\ng1,Ann,200,100,50,500,false,"line one\r\nline two\nline three"\r\ng2,Bo,1,1,1,1,true,plain\r\n`;
  const { items, errors } = parseManifest(text);
  assert.deepEqual(errors, []);
  assert.deepEqual(
    items.map((item) => item.note),
    ['line one\r\nline two\nline three', 'plain'],
  );
  assert.equal(items[1].fragile, true);
});

test('parseManifest: BOM, blank lines and no final newline', () => {
  const text = `\uFEFF${HEADER}\n\n  \ng1,Ann,200,100,50,500,false,\n\n\ng2,Bo,10,20,30,40,true,x`;
  const { items, errors } = parseManifest(text);
  assert.deepEqual(errors, []);
  assert.deepEqual(
    items.map((item) => [item.id, item.line]),
    [
      ['g1', 4],
      ['g2', 7],
    ],
  );
});

test('parseManifest: fragile column with ten different spellings', () => {
  const cases = [
    ['true', true],
    ['TRUE', true],
    ['Yes', true],
    ['y', true],
    ['1', true],
    ['false', false],
    ['No', false],
    ['n', false],
    ['0', false],
    ['', false],
  ];
  for (const [word, expected] of cases) {
    const { items, errors } = parseManifest(`${HEADER}\ng1,Ann,1,1,1,1,${word},`);
    assert.deepEqual(errors, [], `fragile "${word}"`);
    assert.equal(items[0].fragile, expected, `fragile "${word}"`);
  }
});

test('parseManifest: fragile value "maybe" next to a valid row', () => {
  const { items, errors } = parseManifest(`${HEADER}\ng1,Ann,1,1,1,1,maybe,\ng2,Bo,1,1,1,1,true,`);
  assert.deepEqual(summarize(errors), [{ line: 2, code: 'invalid-boolean', column: 'fragile' }]);
  assert.deepEqual(
    items.map((item) => item.id),
    ['g2'],
  );
});

test('parseManifest: error line in a file with a multi-line note and a blank line', () => {
  const text = `${HEADER}\ng1,Ann,200,100,50,500,false,"a\nb\nc"\n\ng2,Bo,x,100,50,500,false,\n`;
  const { items, errors } = parseManifest(text);
  assert.deepEqual(summarize(errors), [{ line: 6, code: 'invalid-number', column: 'length_mm' }]);
  assert.equal(items[0].line, 2);
});

test('parseManifest: file with one bad row for each kind of error', () => {
  const text = [
    HEADER,
    '  ,Ann,1,1,1,1,false,',
    'g3,,1,1,1,1,false,',
    'g4,Ann,12abc,1,1,1,false,',
    'g5,Ann,1,0,1,1,false,',
    'g6,Ann,1,1,-3,1,false,',
    'g7,Ann,1,1,1,1.5,false,',
    'g8,Ann,1,1,1',
    'g9,Ann,007,1,1,1,false,',
    'g10,Ann,,x,1,1,false,',
    'g11,Ann,1e3,1,1,1,false,',
  ].join('\n');
  const { items, errors } = parseManifest(text);
  assert.deepEqual(summarize(errors), [
    { line: 2, code: 'required', column: 'id' },
    { line: 3, code: 'required', column: 'recipient' },
    { line: 4, code: 'invalid-number', column: 'length_mm' },
    { line: 5, code: 'invalid-number', column: 'width_mm' },
    { line: 6, code: 'invalid-number', column: 'height_mm' },
    { line: 7, code: 'invalid-number', column: 'weight_g' },
    { line: 8, code: 'field-count', column: null },
    { line: 10, code: 'invalid-number', column: 'length_mm' },
    { line: 11, code: 'invalid-number', column: 'length_mm' },
  ]);
  assert.deepEqual(
    items.map((item) => [item.id, item.length]),
    [['g9', 7]],
  );
});

test('parseManifest: length_mm written as "200", " 200", 9007199254740991 and 9007199254740992', () => {
  const text = [
    HEADER,
    'a1,Ann,"200",1,1,1,false,',
    'a2,Ann," 200",1,1,1,false,',
    'a3,Ann,9007199254740991,1,1,1,false,',
    'a4,Ann,9007199254740992,1,1,1,false,',
  ].join('\n');
  const { items, errors } = parseManifest(text);
  assert.deepEqual(
    items.map((item) => [item.id, item.length]),
    [
      ['a1', 200],
      ['a3', 9007199254740991],
    ],
  );
  assert.deepEqual(summarize(errors), [
    { line: 3, code: 'invalid-number', column: 'length_mm' },
    { line: 5, code: 'invalid-number', column: 'length_mm' },
  ]);
});

test('parseManifest: header without width_mm and weight_g', () => {
  const { items, errors } = parseManifest('\n\nid,recipient,length_mm,height_mm\ng1,Ann,1,1\n');
  assert.deepEqual(items, []);
  assert.deepEqual(summarize(errors), [
    { line: 3, code: 'missing-column', column: 'width_mm' },
    { line: 3, code: 'missing-column', column: 'weight_g' },
  ]);
});

test('parseManifest: unclosed quote in the third row', () => {
  const text = `${HEADER}\ng1,Ann,200,100,50,500,false,\ng2,Bo,1,1,1,1,false,"open note\nstill open\n`;
  const { items, errors } = parseManifest(text);
  assert.deepEqual(summarize(errors), [{ line: 3, code: 'unterminated-quote', column: null }]);
  assert.deepEqual(
    items.map((item) => item.id),
    ['g1'],
  );
});

test('parseManifest: empty text, blank lines and a header row without data', () => {
  for (const text of ['', '\n\n', `${HEADER}\n`]) {
    assert.deepEqual(parseManifest(text), { items: [], errors: [] });
  }
});

test('serializeManifest: two items, one with a comma, quotes and a line break', () => {
  const items = [
    { id: 'g1', recipient: 'Ann', length: 200, width: 100, height: 50, weight: 500, fragile: true, note: '' },
    { id: 'g2', recipient: 'Smith, Ann', length: 300, width: 200, height: 100, weight: 6000, fragile: false, note: 'say "hi"\nbye' },
  ];
  assert.equal(
    serializeManifest(items),
    `${HEADER}\ng1,Ann,200,100,50,500,true,\ng2,"Smith, Ann",300,200,100,6000,false,"say ""hi""\nbye"\n`,
  );
  assert.equal(serializeManifest([]), `${HEADER}\n`);
});

test('serializeManifest and parseManifest: 250 generated items (generated)', () => {
  const rng = createRng(20241224);
  const tokens = ['a', 'b', 'Z', ' ', '  ', ',', '"', '\n', '\r\n', '\t', 'é', '日本', '😀', 'x y', '\u00a0', '='];
  const text = (low, high) => Array.from({ length: rng.int(low, high) }, () => rng.pick(tokens)).join('');
  const items = [];
  let line = 2;
  for (let i = 0; i < 250; i += 1) {
    const item = {
      id: `g${i}${text(0, 2)}`,
      recipient: `${text(0, 3)}r${text(0, 3)}`,
      length: rng.int(1, 99999),
      width: rng.int(1, 99999),
      height: rng.int(1, 99999),
      weight: rng.int(1, 99999),
      fragile: rng.chance(0.4),
      note: text(0, 6),
    };
    items.push({ ...item, line });
    line += 1 + [item.id, item.recipient, item.note].join('').split('\n').length - 1;
  }
  const parsed = parseManifest(serializeManifest(items.map(({ line: _line, ...item }) => item)));
  assert.deepEqual(parsed.errors, []);
  assertSameList(parsed.items, items, 'round trip');
});

test('parseManifest: holiday-orders.csv (golden)', () => {
  const { items, errors } = parseManifest(readFixture('holiday-orders.csv'));
  const expected = readJsonFixture('holiday-orders.parsed.json');
  assertSameList(items, expected.items, 'items');
  assertSameList(summarize(errors), expected.errors, 'errors');
});
