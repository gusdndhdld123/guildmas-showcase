import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkSheets, orientSheet, planRolls, rollsNeeded, roundUp5, sheetSize } from '../src/paper.js';
import { assertSameList, createRng, readJsonFixture } from './support.js';

test('sheetSize: 300x200x100 and 100x50x30 mm boxes', () => {
  assert.deepEqual(sheetSize({ length: 300, width: 200, height: 100 }), { wrap: 620, span: 400 });
  assert.deepEqual(sheetSize({ length: 100, width: 50, height: 30 }), { wrap: 180, span: 130 });
});

test('sheetSize: 300x202x101 mm box', () => {
  // wrap = 2 * (202 + 101) + 20 = 626, span = 300 + 101 = 401
  assert.deepEqual(sheetSize({ length: 300, width: 202, height: 101 }), { wrap: 630, span: 405 });
});

test('sheetSize: boxes whose sheet sides land on or just past a multiple of 5 mm', () => {
  assert.deepEqual(sheetSize({ length: 301, width: 200, height: 100 }), { wrap: 620, span: 405 });
  assert.deepEqual(sheetSize({ length: 300, width: 201, height: 100 }), { wrap: 625, span: 400 });
  assert.deepEqual(sheetSize({ length: 304, width: 200, height: 100 }), { wrap: 620, span: 405 });
});

test('sheetSize: dimensions 0, 300.5 and "300"', () => {
  assert.throws(() => sheetSize({ length: 300, width: 0, height: 100 }), RangeError);
  assert.throws(() => sheetSize({ length: 300.5, width: 200, height: 100 }), RangeError);
  assert.throws(() => sheetSize({ length: '300', width: 200, height: 100 }), RangeError);
});

test('roundUp5: values from 1 to 626', () => {
  const cases = [[1, 5], [4, 5], [5, 5], [6, 10], [620, 620], [621, 625], [624, 625], [625, 625], [626, 630]];
  for (const [input, expected] of cases) assert.equal(roundUp5(input), expected, `roundUp5(${input})`);
});

test('orientSheet: 420x300, 300x420 and 1200x400 sheets on a 500 mm wide roll', () => {
  const roll = { width: 500, length: 1200 };
  assert.deepEqual(orientSheet({ wrap: 420, span: 300 }, roll), { across: 420, along: 300, problem: null });
  assert.deepEqual(orientSheet({ wrap: 300, span: 420 }, roll), { across: 420, along: 300, problem: null });
  assert.deepEqual(orientSheet({ wrap: 1200, span: 400 }, roll), { across: 400, along: 1200, problem: null });
});

test('orientSheet and checkSheets: four sheets on a 500x1000 roll', () => {
  const roll = { width: 500, length: 1000 };
  assert.deepEqual(orientSheet({ wrap: 600, span: 700 }, roll).problem, 'too-wide');
  assert.deepEqual(orientSheet({ wrap: 400, span: 1200 }, roll).problem, 'too-long');
  const sheets = [{ wrap: 400, span: 300 }, { wrap: 600, span: 700 }, { wrap: 400, span: 1200 }, { wrap: 500, span: 1000 }];
  assert.deepEqual(checkSheets(sheets, roll), [
    { index: 1, reason: 'too-wide' },
    { index: 2, reason: 'too-long' },
  ]);
  assert.throws(() => orientSheet({ wrap: 0, span: 10 }, roll), RangeError);
});

test('planRolls: no sheets, and one 620x400 sheet on a 1000 mm roll', () => {
  const roll = { width: 1000, length: 1000 };
  assert.deepEqual(planRolls([], roll), { rolls: [], wasteMm2: 0 });
  assert.deepEqual(planRolls([{ wrap: 620, span: 400 }], roll), {
    rolls: [{ used: 400, shelves: [{ y: 0, height: 400, items: [{ index: 0, x: 0, across: 620, along: 400 }] }] }],
    wasteMm2: 1_000_000 - 620 * 400,
  });
});

test('rollsNeeded: 1200x400 and 400x1200 sheets on a 500x1200 roll', () => {
  const roll = { width: 500, length: 1200 };
  assert.equal(rollsNeeded([{ wrap: 1200, span: 400 }], roll), 1);
  assert.equal(rollsNeeded([{ wrap: 400, span: 1200 }], roll), 1);
  assert.throws(() => rollsNeeded([{ wrap: 1200, span: 400 }], { width: 500, length: 1100 }), RangeError);
});

test('rollsNeeded: three 400x300 sheets on 1000 mm wide rolls of 500 and 600 mm length', () => {
  const sheets = Array.from({ length: 3 }, () => ({ wrap: 400, span: 300 }));
  assert.equal(rollsNeeded(sheets, { width: 1000, length: 500 }), 2);
  assert.equal(rollsNeeded(sheets, { width: 1000, length: 600 }), 1);
});

test('planRolls: 600x700 sheet, zero-width roll and fractional roll length', () => {
  assert.throws(() => planRolls([{ wrap: 600, span: 700 }], { width: 500, length: 5000 }), RangeError);
  assert.throws(() => planRolls([{ wrap: 100, span: 100 }], { width: 0, length: 5000 }), RangeError);
  assert.throws(() => planRolls([{ wrap: 100, span: 100 }], { width: 500, length: 99.5 }), RangeError);
});

test('rollsNeeded: 12 and 13 sheets of 450x300 on a 900x900 roll', () => {
  const roll = { width: 900, length: 900 };
  const sheet = { wrap: 450, span: 300 };
  assert.equal(rollsNeeded(Array.from({ length: 12 }, () => sheet), roll), 2);
  assert.equal(rollsNeeded(Array.from({ length: 13 }, () => sheet), roll), 3);
});

test('planRolls: sheets 600x500, 650x400 and 400x400 on a 1000x1000 roll', () => {
  const sheets = [
    { wrap: 600, span: 500 },
    { wrap: 650, span: 400 },
    { wrap: 400, span: 400 },
  ];
  const plan = planRolls(sheets, { width: 1000, length: 1000 });
  assert.equal(plan.rolls.length, 1);
  assert.deepEqual(plan.rolls[0], {
    used: 900,
    shelves: [
      {
        y: 0,
        height: 500,
        items: [
          { index: 0, x: 0, across: 600, along: 500 },
          { index: 2, x: 600, across: 400, along: 400 },
        ],
      },
      { y: 500, height: 400, items: [{ index: 1, x: 0, across: 650, along: 400 }] },
    ],
  });
  assert.equal(plan.wasteMm2, 1_000_000 - (600 * 500 + 650 * 400 + 400 * 400));
});

test('rollsNeeded: sheets 400x100, 500x400 and 900x900 on a 1000x1000 roll', () => {
  const sheets = [
    { wrap: 400, span: 100 },
    { wrap: 500, span: 400 },
    { wrap: 900, span: 900 },
  ];
  assert.equal(rollsNeeded(sheets, { width: 1000, length: 1000 }), 2);
});

test('planRolls: seven 450x300 sheets on a 900x900 roll', () => {
  const sheet = { wrap: 450, span: 300 };
  const plan = planRolls(Array.from({ length: 7 }, () => sheet), { width: 900, length: 900 });
  assert.deepEqual(
    plan.rolls.map((r) => [r.used, r.shelves.map((s) => [s.y, s.items.map((item) => item.index).join(',')])]),
    [
      [900, [[0, '0,1'], [300, '2,3'], [600, '4,5']]],
      [300, [[0, '6']]],
    ],
  );
  assert.equal(plan.wasteMm2, 2 * 900 * 900 - 7 * 450 * 300);
});

test('planRolls: sheets 900x300, 600x400 and 400x300 on a 1000x500 roll', () => {
  const sheets = [{ wrap: 900, span: 300 }, { wrap: 600, span: 400 }, { wrap: 400, span: 300 }];
  const plan = planRolls(sheets, { width: 1000, length: 500 });
  assert.deepEqual(
    plan.rolls.map((r) => r.shelves.map((s) => s.items.map((item) => item.index))),
    [[[1, 2]], [[0]]],
  );
});

test('planRolls: 150 generated sheets on a 1000x6000 roll (generated)', () => {
  const rng = createRng(5150);
  const roll = { width: 1000, length: 6000 };
  const sheets = Array.from({ length: 150 }, () =>
    sheetSize({ length: rng.int(100, 600), width: rng.int(80, 400), height: rng.int(20, 200) }),
  );
  const before = structuredClone(sheets);
  const plan = planRolls(sheets, roll);
  assert.deepEqual(sheets, before);
  assert.equal(rollsNeeded(sheets, roll), plan.rolls.length);

  const seen = new Set();
  let sheetArea = 0;
  for (const [rollNumber, cutRoll] of plan.rolls.entries()) {
    const rects = [];
    for (const shelf of cutRoll.shelves) {
      assert.equal(shelf.height, Math.max(...shelf.items.map((item) => item.along)), `roll ${rollNumber}: shelf at y=${shelf.y} with ${shelf.items.length} sheets`);
      for (const item of shelf.items) {
        assert.ok(!seen.has(item.index), `sheet ${item.index} listed more than once`);
        seen.add(item.index);
        const { wrap, span } = sheets[item.index];
        assert.deepEqual([item.across, item.along].sort((a, b) => a - b), [wrap, span].sort((a, b) => a - b));
        sheetArea += wrap * span;
        assert.ok(item.x + item.across <= roll.width, `roll ${rollNumber}: sheet ${item.index} at x=${item.x} across=${item.across}, roll width ${roll.width}`);
        assert.ok(shelf.y + item.along <= roll.length, `roll ${rollNumber}: sheet ${item.index} at y=${shelf.y} along=${item.along}, roll length ${roll.length}`);
        rects.push({ index: item.index, x: item.x, y: shelf.y, w: item.across, h: item.along });
      }
    }
    for (let i = 0; i < rects.length; i += 1) {
      for (let j = i + 1; j < rects.length; j += 1) {
        const a = rects[i];
        const b = rects[j];
        const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
        assert.ok(apart, `roll ${rollNumber}: rectangles of sheets ${a.index} and ${b.index}`);
      }
    }
    assert.equal(cutRoll.used, cutRoll.shelves.reduce((sum, shelf) => sum + shelf.height, 0));
  }
  assert.equal(seen.size, sheets.length, `${seen.size} of ${sheets.length} sheets listed in the plan`);
  assert.equal(plan.wasteMm2, plan.rolls.length * roll.width * roll.length - sheetArea);
});

test('planRolls: 90 generated sheets on a 1100x5000 roll (golden)', () => {
  const rng = createRng(7);
  const sheets = Array.from({ length: 90 }, () =>
    sheetSize({ length: rng.int(150, 600), width: rng.int(100, 450), height: rng.int(30, 250) }),
  );
  const plan = planRolls(sheets, { width: 1100, length: 5000 });
  const expected = readJsonFixture('rolls.golden.json');
  const shelves = plan.rolls.flatMap((cutRoll, rollNumber) =>
    cutRoll.shelves.map((shelf) => [rollNumber, shelf.y, shelf.height, shelf.items.map((item) => item.index).join(',')]),
  );
  assertSameList(shelves, expected.shelves, 'shelves');
  assert.equal(plan.rolls.length, expected.rollCount);
  assert.equal(plan.wasteMm2, expected.wasteMm2);
});
