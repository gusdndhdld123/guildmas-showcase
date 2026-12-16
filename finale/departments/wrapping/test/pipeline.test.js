import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dedupeById, formatReport, wrapOrder } from '../src/pipeline.js';
import { readFixture, readJsonFixture } from './support.js';

const HEADER = 'id,recipient,length_mm,width_mm,height_mm,weight_g,fragile,note';

const config = {
  boxTypes: [
    { name: 'small', length: 250, width: 150, height: 100, reinforced: false },
    { name: 'large', length: 400, width: 300, height: 200, reinforced: true },
  ],
  roll: { width: 1000, length: 1200 },
  spool: { length: 3900, cutWaste: 25 },
};

test('dedupeById: four items with ids a, b, a, a', () => {
  const items = [
    { id: 'a', line: 2 },
    { id: 'b', line: 3 },
    { id: 'a', line: 4 },
    { id: 'a', line: 6 },
  ];
  const { unique, errors } = dedupeById(items);
  assert.deepEqual(unique, [items[0], items[1]]);
  assert.deepEqual(
    errors.map(({ line, code, column }) => ({ line, code, column })),
    [
      { line: 4, code: 'duplicate-id', column: 'id' },
      { line: 6, code: 'duplicate-id', column: 'id' },
    ],
  );
});

test('dedupeById: ids A and a in frozen input', () => {
  const items = Object.freeze([Object.freeze({ id: 'A', line: 2 }), Object.freeze({ id: 'a', line: 3 })]);
  const { unique, errors } = dedupeById(items);
  assert.equal(unique.length, 2);
  assert.deepEqual(errors, []);
});

test('wrapOrder: five-row manifest with a duplicate id, an invalid fragile value and an oversized gift', () => {
  const manifest = [
    HEADER,
    'g1,Ann,200,100,50,500,false,',
    'g2,Bo,300,200,100,6000,true,"big,\nheavy"',
    'g1,Cy,10,10,10,10,no,',
    'g3,Di,50,50,50,200,maybe,',
    'g4,Ed,5000,5000,5000,1,false,',
  ].join('\n');
  const result = wrapOrder(manifest, config);
  assert.deepEqual(result.gifts, [
    { id: 'g1', recipient: 'Ann', box: 'small', sheet: { wrap: 520, span: 350 }, ribbon: 1450 },
    { id: 'g2', recipient: 'Bo', box: 'large', sheet: { wrap: 1020, span: 600 }, ribbon: 2450 },
  ]);
  assert.deepEqual(result.rejected, [{ id: 'g4', reason: 'too-large' }]);
  assert.deepEqual(
    result.errors.map(({ line, code }) => ({ line, code })),
    [
      { line: 5, code: 'duplicate-id' },
      { line: 6, code: 'invalid-boolean' },
    ],
  );
  assert.deepEqual(result.totals, { gifts: 2, rolls: 2, spools: 2, ribbonMm: 3900 });
});

test('wrapOrder: manifest with a header row and no data', () => {
  assert.deepEqual(wrapOrder(`${HEADER}\n`, config), {
    gifts: [],
    rejected: [],
    errors: [],
    totals: { gifts: 0, rolls: 0, spools: 0, ribbonMm: 0 },
  });
});

test('wrapOrder: manifest with a single gift, a 5000 mm cube', () => {
  const result = wrapOrder(`${HEADER}\ng4,Ed,5000,5000,5000,1,false,\n`, config);
  assert.deepEqual(result.rejected, [{ id: 'g4', reason: 'too-large' }]);
  assert.deepEqual(result.totals, { gifts: 0, rolls: 0, spools: 0, ribbonMm: 0 });
});

test('wrapOrder: two gifts with bow set to false', () => {
  const manifest = `${HEADER}\ng1,Ann,200,100,50,500,false,\ng2,Bo,300,200,100,6000,true,\n`;
  const { gifts, totals } = wrapOrder(manifest, { ...config, bow: false });
  assert.deepEqual(
    gifts.map((entry) => entry.ribbon),
    [1200, 2200],
  );
  assert.deepEqual(totals, { gifts: 2, rolls: 2, spools: 1, ribbonMm: 3400 });
});

test('wrapOrder: 300x200x100 gift of 6000 g on a 400 mm wide roll', () => {
  const manifest = `${HEADER}\ng2,Bo,300,200,100,6000,true,\n`;
  assert.throws(() => wrapOrder(manifest, { ...config, roll: { width: 400, length: 5000 } }), RangeError);
});

test('formatReport: two gifts, one rejected gift and two errors, and an empty result', () => {
  const result = {
    gifts: [
      { id: 'g1', recipient: 'Ann', box: 'small', sheet: { wrap: 520, span: 350 }, ribbon: 1450 },
      { id: 'long-id', recipient: '日本', box: 'large', sheet: { wrap: 1020, span: 600 }, ribbon: 12450 },
    ],
    rejected: [{ id: 'g4', reason: 'too-large' }],
    errors: [
      { line: 5, code: 'duplicate-id', column: 'id', message: 'ignored' },
      { line: 7, code: 'unterminated-quote', column: null, message: 'ignored' },
    ],
    totals: { gifts: 2, rolls: 2, spools: 2, ribbonMm: 13900 },
  };
  const expected = [
    'Gifts: 2  Rolls: 2  Spools: 2  Ribbon: 13900 mm',
    '',
    ['ID     ', 'RECIPIENT', 'BOX  ', 'SHEET   ', 'RIBBON'].join('  '),
    ['g1     ', 'Ann      ', 'small', '520x350 ', '  1450'].join('  '),
    ['long-id', '日本     ', 'large', '1020x600', ' 12450'].join('  '),
    '',
    'Rejected:',
    '  g4: too-large',
    '',
    'Errors:',
    '  line 5: duplicate-id (id)',
    '  line 7: unterminated-quote',
  ].join('\n');
  assert.equal(formatReport(result), expected);
  const empty = { gifts: [], rejected: [], errors: [], totals: { gifts: 0, rolls: 0, spools: 0, ribbonMm: 0 } };
  assert.equal(formatReport(empty), 'Gifts: 0  Rolls: 0  Spools: 0  Ribbon: 0 mm', 'result without gifts, rejections or errors');
});

test('wrapOrder and formatReport: holiday-orders.csv (golden)', () => {
  const config = {
    boxTypes: [
      { name: 'small', length: 250, width: 150, height: 100, reinforced: false },
      { name: 'medium', length: 350, width: 250, height: 200, reinforced: false },
      { name: 'Large', length: 500, width: 400, height: 300, reinforced: true },
    ],
    roll: { width: 1500, length: 4000 },
    spool: { length: 6000, cutWaste: 25 },
  };
  const result = wrapOrder(readFixture('holiday-orders.csv'), config);
  const expected = readJsonFixture('holiday-orders.wrapped.json');
  assert.deepEqual(result.gifts, expected.gifts, 'gifts');
  assert.deepEqual(result.rejected, expected.rejected, 'rejected');
  assert.deepEqual(
    result.errors.map(({ line, code, column }) => ({ line, code, column })),
    expected.errors.map(({ line, code, column }) => ({ line, code, column })),
    'errors',
  );
  assert.deepEqual(result.totals, expected.totals, 'totals');
  assert.equal(formatReport(result), readFixture('holiday-orders.report.txt').trimEnd());
});

test('wrapOrder: id a three times and several invalid rows', () => {
  const manifest = [
    HEADER,
    'a,First,100,100,100,100,false,',
    'b,Bee,100,100,100,100,false,x',
    'a,Second,100,100,100,100,false,',
    'c,Cee,0,100,100,100,false,',
    'a,Third,100,100,100,100,false,',
    'd,Dee,100,100,100,100,false',
  ].join('\n');
  const frozen = Object.freeze({ ...config, boxTypes: Object.freeze(config.boxTypes.map((box) => Object.freeze({ ...box }))) });
  const result = wrapOrder(manifest, frozen);
  assert.deepEqual(
    result.gifts.map(({ id, recipient }) => [id, recipient]),
    [
      ['a', 'First'],
      ['b', 'Bee'],
    ],
  );
  assert.deepEqual(
    result.errors.map(({ line, code }) => [line, code]),
    [
      [4, 'duplicate-id'],
      [5, 'invalid-number'],
      [6, 'duplicate-id'],
      [7, 'field-count'],
    ],
  );
});
