import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { breakdown, decayWeight, niceness, roundHalfUp, trend, weightedScore } from '../src/scoring.js';
import { makeRandom } from './support.js';

const AS_OF = '2024-12-24T00:00:00Z';

function deed(category, points, at = AS_OF) {
  return { id: `${category}-${points}-${at}`, category, points, at };
}

describe('niceness', () => {
  it('niceness: no deeds, a 200-point deed and a -80-point deed', () => {
    assert.equal(niceness([], AS_OF), 50);
    assert.equal(niceness([deed('bonus', 200)], AS_OF), 100);
    assert.equal(niceness([deed('bonus', -80)], AS_OF), 0);
  });

  it('niceness: deeds one, two and several half-lives old with positive and negative points', () => {
    const options = { halfLifeDays: 2 };
    assert.equal(niceness([deed('bonus', 20, '2024-12-22T00:00:00Z')], AS_OF, options), 60);
    assert.equal(niceness([deed('bonus', 40, '2024-12-20T00:00:00Z')], AS_OF, options), 60);
    assert.equal(niceness([deed('mischief', -15, '2024-12-22T00:00:00Z')], AS_OF, options), 42.5);
    assert.equal(niceness([deed('bonus', 40, '2024-09-25T00:00:00Z')], AS_OF), 70);
  });

  it('niceness: a deed 36 hours old with a 3-day half-life', () => {
    assert.equal(niceness([deed('bonus', 10, '2024-12-22T12:00:00Z')], AS_OF, { halfLifeDays: 3 }), 57.07);
  });

  it('niceness: deeds with offsets, deeds at and just after asOf, and an asOf with an offset', () => {
    assert.equal(niceness([deed('bonus', 10, '2024-12-23T19:00:00-05:00')], AS_OF), 60);
    assert.equal(niceness([deed('bonus', 10, '2024-12-23T20:00:00-05:00')], AS_OF), 50);
    assert.equal(niceness([deed('bonus', 10), deed('bonus', 1000, '2024-12-24T00:00:00.001Z')], AS_OF), 60);
    assert.equal(niceness([deed('bonus', 10)], '2024-12-23T19:00:00-05:00'), 60);
  });

  it('niceness: chores, kindness and homework deeds around their category caps', () => {
    const twoDaysAgo = '2024-12-22T00:00:00Z';
    const options = { halfLifeDays: 2 };
    assert.equal(niceness([deed('chores', 20, twoDaysAgo), deed('chores', 21, twoDaysAgo)], AS_OF, options), 70.5);
    assert.equal(niceness([deed('chores', 20), deed('chores', 20), deed('chores', 20)], AS_OF), 80);
    assert.equal(niceness([deed('kindness', 30)], AS_OF), 75);
    assert.equal(niceness([deed('homework', 15, twoDaysAgo), deed('homework', 15, twoDaysAgo)], AS_OF, options), 65);
  });

  it('niceness: several categories, negative chores, custom caps and categories named toString and constructor', () => {
    assert.equal(niceness([deed('chores', 40), deed('kindness', 10)], AS_OF), 90);
    assert.equal(niceness([deed('chores', -40)], AS_OF), 10);
    assert.equal(niceness([deed('chores', 20)], AS_OF, { caps: { chores: 5 } }), 55);
    assert.equal(niceness([deed('chores', 20), deed('chores', 20)], AS_OF, { caps: {} }), 90);
    assert.equal(niceness([deed('chores', 40)], AS_OF, { caps: { kindness: 1 } }), 90);
    assert.equal(niceness([deed('toString', 10), deed('constructor', 5)], AS_OF), 65);
  });

  it('niceness: single deeds of 0.025, 0.035, 0.004 and 0.015 points', () => {
    assert.equal(niceness([deed('bonus', 0.025)], AS_OF), 50.03);
    assert.equal(niceness([deed('bonus', 0.035)], AS_OF), 50.04);
    assert.equal(niceness([deed('bonus', 0.004)], AS_OF), 50);
    assert.equal(niceness([deed('bonus', 0.015)], AS_OF), 50.02);
  });

  it('niceness: two chores deeds and a 0.035-point deed with a 2-day half-life', () => {
    const twoDaysAgo = '2024-12-22T00:00:00Z';
    const deeds = [deed('chores', 20, twoDaysAgo), deed('chores', 20, twoDaysAgo), deed('bonus', 0.035)];
    assert.equal(niceness(deeds, AS_OF, { halfLifeDays: 2 }), 70.04);
  });

  it('niceness: RangeError for an invalid asOf, deed time soon and half-lives 0 and -3', () => {
    assert.throws(() => niceness([], 'not a date'), RangeError);
    assert.throws(() => niceness([deed('bonus', 1, 'soon')], AS_OF), RangeError);
    assert.throws(() => niceness([deed('bonus', 1)], AS_OF, { halfLifeDays: 0 }), RangeError);
    assert.throws(() => niceness([], AS_OF, { halfLifeDays: -3 }), RangeError);
  });
});

describe('decayWeight', () => {
  it('decayWeight: days 0, 10 and 30 with a 10-day half-life, and invalid half-lives', () => {
    assert.equal(decayWeight(0, 10), 1);
    assert.equal(decayWeight(10, 10), 0.5);
    assert.equal(decayWeight(30, 10), 0.125);
    assert.throws(() => decayWeight(1, 0), RangeError);
    assert.throws(() => decayWeight(1, Number.NaN), RangeError);
  });
});

describe('roundHalfUp', () => {
  it('roundHalfUp: 1.236, 0.125, -0.125, -1.236, 70, -0.004 and -0', () => {
    assert.equal(roundHalfUp(1.236), 1.24);
    assert.equal(roundHalfUp(1.2349), 1.23);
    assert.equal(roundHalfUp(0.125), 0.13);
    assert.equal(roundHalfUp(-0.125), -0.12);
    assert.equal(roundHalfUp(-1.236), -1.24);
    assert.equal(roundHalfUp(70), 70);
    assert.ok(Object.is(roundHalfUp(-0.004), 0), 'roundHalfUp(-0.004)');
    assert.ok(Object.is(roundHalfUp(-0), 0), 'roundHalfUp(-0)');
  });
});

describe('breakdown', () => {
  it('breakdown: four deeds in three categories at asOf', () => {
    const deeds = [deed('kindness', 10), deed('chores', 20), deed('chores', 20), deed('bonus', 5)];
    assert.deepEqual(breakdown(deeds, AS_OF), [
      { category: 'bonus', total: 5, contribution: 5 },
      { category: 'chores', total: 40, contribution: 30 },
      { category: 'kindness', total: 10, contribution: 10 },
    ]);
  });

  it('breakdown: homework, mischief and bonus deeds with a 2-day half-life, some after asOf', () => {
    const deeds = [
      deed('homework', 30, '2024-12-22T00:00:00Z'),
      deed('homework', 30, '2024-12-20T00:00:00Z'),
      deed('mischief', -10, '2024-12-23T00:00:00Z'),
      deed('mischief', -99, '2024-12-25T00:00:00Z'),
      deed('bonus', 7, '2024-12-30T00:00:00Z'),
    ];
    const rows = breakdown(deeds, AS_OF, { halfLifeDays: 2 });
    assert.deepEqual(
      rows.map((row) => row.category),
      ['homework', 'mischief'],
      'categories listed',
    );
    assert.equal(rows[0].total, 15 + 7.5);
    assert.equal(rows[0].contribution, 20, 'homework contribution');
    assert.ok(Math.abs(rows[1].total + 10 * 0.5 ** 0.5) < 1e-9, `mischief total ${rows[1].total}`);
    assert.equal(rows[1].contribution, rows[1].total, 'mischief contribution');
  });

  it('breakdown: caps option and RangeError inputs', () => {
    assert.equal(breakdown([deed('chores', 20)], AS_OF, { caps: { chores: 3 } })[0].contribution, 3);
    assert.equal(breakdown([deed('chores', 20)], AS_OF, { caps: {} })[0].contribution, 20);
    assert.throws(() => breakdown([], 'tomorrow'), RangeError);
    assert.throws(() => breakdown([deed('chores', 1, 'then')], AS_OF), RangeError);
    assert.throws(() => breakdown([], AS_OF, { halfLifeDays: 0 }), RangeError);
  });
});

describe('weightedScore', () => {
  it('weightedScore: no deeds, 200 points, -80 points, chores 40 with bonus 3, and 0.004 points', () => {
    assert.equal(weightedScore([], AS_OF), 50);
    assert.equal(weightedScore([deed('bonus', 200)], AS_OF), 250);
    assert.equal(weightedScore([deed('bonus', -80)], AS_OF), -30);
    assert.equal(weightedScore([deed('chores', 40), deed('bonus', 3)], AS_OF), 83);
    const fine = weightedScore([deed('bonus', 0.004)], AS_OF);
    assert.ok(fine > 50 && fine < 50.005, `weightedScore for 0.004 points: ${fine}`);
  });
});

describe('trend', () => {
  it('trend: a 20-point deed over two-day windows, a 0.25-point deed and a deed made inside the window', () => {
    const options = { halfLifeDays: 2 };
    const deeds = [deed('bonus', 20, '2024-12-20T00:00:00Z')];
    assert.equal(trend(deeds, '2024-12-20T00:00:00Z', '2024-12-22T00:00:00Z', options), -10);
    assert.equal(trend(deeds, '2024-12-22T00:00:00Z', '2024-12-24T00:00:00Z', options), -5);
    const small = [deed('bonus', 0.25, '2024-12-20T00:00:00Z')];
    assert.equal(trend(small, '2024-12-20T00:00:00Z', '2024-12-22T00:00:00Z', options), -0.12, 'trend of a 0.25-point deed from 2024-12-20 to 2024-12-22');
    const later = [deed('bonus', 8, '2024-12-23T00:00:00Z')];
    assert.equal(trend(later, '2024-12-22T00:00:00Z', '2024-12-24T00:00:00Z', { halfLifeDays: 1 }), 4);
    assert.equal(trend(later, '2024-12-24T00:00:00Z', '2024-12-24T00:00:00Z'), 0);
  });

  it('trend: a 300-point deed across one day, reversed windows and invalid instants', () => {
    const deeds = [deed('bonus', 300, '2024-12-24T00:00:00Z')];
    assert.equal(trend(deeds, '2024-12-24T00:00:00Z', '2024-12-25T00:00:00Z', { halfLifeDays: 1 }), -150);
    assert.equal(niceness(deeds, '2024-12-24T00:00:00Z'), 100);
    assert.equal(niceness(deeds, '2024-12-25T00:00:00Z', { halfLifeDays: 1 }), 100);
    assert.throws(() => trend([], '2024-12-25T00:00:00Z', '2024-12-24T00:00:00Z'), RangeError);
    assert.throws(() => trend([], 'x', AS_OF), RangeError);
    assert.throws(() => trend([], AS_OF, 'y'), RangeError);
  });
});

describe('niceness with date-only and offset-less timestamps', () => {
  it('niceness: deeds dated 2024-12-23 with and without a time, 2024-02-29 and impossible dates', () => {
    const options = { halfLifeDays: 1 };
    assert.equal(niceness([deed('bonus', 10, '2024-12-23')], AS_OF, options), 55);
    assert.equal(niceness([deed('bonus', 10, '2024-12-23T00:00:00')], AS_OF, options), 55);
    assert.equal(niceness([deed('bonus', 10, '2024-12-23T00:00')], '2024-12-24', options), 55);
    assert.throws(() => niceness([deed('bonus', 1, '2024-02-30T00:00:00Z')], AS_OF), RangeError);
    assert.throws(() => niceness([], '2023-02-29T00:00:00Z'), RangeError);
    assert.equal(niceness([deed('bonus', 10, '2024-02-29T00:00:00Z')], '2024-02-29T00:00:00Z'), 60);
  });
});

describe('niceness on generated data', () => {
  function randomDeeds(random, count, spanDays, endMs) {
    const categories = ['chores', 'kindness', 'homework', 'bonus', 'mischief'];
    return Array.from({ length: count }, (_, index) => ({
      id: `d${index}`,
      category: random.pick(categories),
      points: random.int(41) - 15,
      at: new Date(endMs - random.int(spanDays * 24 * 60) * 60_000).toISOString(),
    }));
  }

  it('niceness: 25 seeded deed lists in original and shuffled order', () => {
    const random = makeRandom(2024);
    const end = Date.parse(AS_OF);
    for (let round = 0; round < 25; round++) {
      const deeds = randomDeeds(random, 12, 200, end);
      assert.equal(
        niceness(random.shuffle(deeds), AS_OF, { halfLifeDays: 45 }),
        niceness(deeds, AS_OF, { halfLifeDays: 45 }),
        `round ${round}`,
      );
    }
  });

  it('niceness: 25 seeded deed lists with every timestamp moved by the same amount', () => {
    const random = makeRandom(77);
    const end = Date.parse(AS_OF);
    const shift = 1234 * 60_000 * 37;
    for (let round = 0; round < 25; round++) {
      const deeds = randomDeeds(random, 10, 120, end);
      const moved = deeds.map((entry) => ({ ...entry, at: new Date(Date.parse(entry.at) + shift).toISOString() }));
      const movedAsOf = new Date(end + shift).toISOString();
      assert.equal(niceness(moved, movedAsOf), niceness(deeds, AS_OF), `round ${round}`);
    }
  });

  it('niceness: 15 positive deeds scored every 20 days for 400 days', () => {
    const random = makeRandom(5);
    const end = Date.parse(AS_OF);
    const deeds = randomDeeds(random, 15, 100, end).map((entry) => ({ ...entry, points: Math.abs(entry.points) + 1 }));
    let previous = Infinity;
    for (let day = 0; day <= 400; day += 20) {
      const score = niceness(deeds, new Date(end + day * 86_400_000).toISOString());
      assert.ok(score <= previous, `score ${score} after ${previous} at day ${day}`);
      assert.ok(score >= 50 && score <= 100, `score ${score} at day ${day}`);
      previous = score;
    }
  });
});
