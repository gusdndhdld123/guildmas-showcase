import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { bestMatch, compareNames, levenshtein, namesMatch, normalizeName, similarity } from '../src/names.js';
import { makeRandom } from './support.js';

function oracleDistance(a, b) {
  const left = Array.from(a);
  const right = Array.from(b);
  const memo = new Map();
  const solve = (i, j) => {
    if (i === left.length) return right.length - j;
    if (j === right.length) return left.length - i;
    const key = i * 100 + j;
    if (!memo.has(key)) {
      memo.set(key, Math.min(solve(i + 1, j) + 1, solve(i, j + 1) + 1, solve(i + 1, j + 1) + (left[i] === right[j] ? 0 : 1)));
    }
    return memo.get(key);
  };
  return solve(0, 0);
}

describe('normalizeName', () => {
  it('normalizeName: accented, upper-case, ligature, ø and æ inputs', () => {
    assert.equal(normalizeName('Zo\u00EB Fernsby'), 'zoe fernsby');
    assert.equal(normalizeName('Zoe\u0308 FERNSBY'), 'zoe fernsby', 'decomposed input');
    assert.equal(normalizeName('\u00C1SA Lindqvist'), 'asa lindqvist');
    assert.equal(normalizeName('\uFB01ona Brightwater'), 'fiona brightwater', 'ligature');
    assert.equal(normalizeName('S\u00F8ren \u00C6bel\u00F8'), 's\u00F8ren \u00E6bel\u00F8', 'o-slash and ae inputs');
  });

  it('normalizeName: names containing ß and ẞ', () => {
    assert.equal(normalizeName('Greta Strau\u00DF'), 'greta strauss');
    assert.equal(normalizeName('GRETA STRAU\u1E9E'), 'greta strauss');
  });

  it('normalizeName: dashes, underscores, apostrophes, symbols, tabs and non-string input', () => {
    assert.equal(normalizeName("  Mary-Jane\t O'Brien-Smythe  "), 'mary jane obrien smythe');
    assert.equal(normalizeName('Anne\u2013Marie D\u2019Arcy'), 'anne marie darcy');
    assert.equal(normalizeName('St. Nick_Jr'), 'st nick jr');
    assert.equal(normalizeName('Pip \u{1F384} Thistlewick'), 'pip thistlewick');
    assert.equal(normalizeName('Pip\u00A0\n Thistlewick 2nd'), 'pip thistlewick 2nd');
    assert.equal(normalizeName('?!'), '');
    assert.throws(() => normalizeName(null), TypeError);
    assert.throws(() => normalizeName(42), TypeError);
  });
});

describe('levenshtein', () => {
  it('levenshtein: kitten and sitting, empty strings, swapped neighbours, case and accent changes', () => {
    assert.equal(levenshtein('kitten', 'sitting'), 3);
    assert.equal(levenshtein('', 'abc'), 3);
    assert.equal(levenshtein('abc', ''), 3);
    assert.equal(levenshtein('', ''), 0);
    assert.equal(levenshtein('flaw', 'flaw'), 0);
    assert.equal(levenshtein('ab', 'ba'), 2);
    assert.equal(levenshtein('A', 'a'), 1);
    assert.equal(levenshtein('\u00E9', 'e'), 1);
    assert.equal(levenshtein('saturday', 'sunday'), 3);
  });

  it('levenshtein: strings with emoji and CJK characters', () => {
    assert.equal(levenshtein('\u{20BB7}', 'a'), 1);
    assert.equal(levenshtein('\u{20BB7}\u7530', '\u7530'), 1);
    assert.equal(levenshtein('\u{1F600}\u{1F600}', '\u{1F600}'), 1);
  });

  it('levenshtein: 400 random strings (seed 7) against a brute-force distance', () => {
    const random = makeRandom(7);
    const alphabet = ['a', 'b', 'c', '\u00E9', '\u{1F600}'];
    let checked = 0;
    for (let round = 0; round < 400; round++) {
      const make = () => Array.from({ length: random.int(9) }, () => random.pick(alphabet.slice(0, random.chance(0.5) ? 2 : 5))).join('');
      const a = make();
      const b = make();
      assert.equal(levenshtein(a, b), oracleDistance(a, b), 'distance between ' + JSON.stringify(a) + ' and ' + JSON.stringify(b));
      checked += 1;
    }
    assert.equal(checked, 400);
  });

  it('levenshtein: 200 random string triples (seed 11) and distance properties', () => {
    const random = makeRandom(11);
    for (let round = 0; round < 200; round++) {
      const make = () => Array.from({ length: random.int(12) }, () => random.pick(['a', 'b', 'c'])).join('');
      const [a, b, c] = [make(), make(), make()];
      const label = JSON.stringify([a, b, c]);
      assert.equal(levenshtein(a, b), levenshtein(b, a), 'symmetry ' + label);
      assert.equal(levenshtein(a, b) === 0, a === b, 'identity ' + label);
      assert.ok(levenshtein(a, b) >= Math.abs(a.length - b.length), 'lower bound ' + label);
      assert.ok(levenshtein(a, b) <= Math.max(a.length, b.length), 'upper bound ' + label);
      assert.ok(levenshtein(a, c) <= levenshtein(a, b) + levenshtein(b, c), 'triangle ' + label);
    }
  });
});

describe('similarity, namesMatch and bestMatch', () => {
  it('similarity: sample name pairs with accents, punctuation and CJK characters', () => {
    assert.equal(similarity('Pip', 'pip'), 1);
    assert.equal(similarity('Zo\u00EB', 'zoe'), 1);
    assert.equal(similarity('abcd', 'abce'), 0.75);
    assert.equal(similarity('ab', 'abcd'), 0.5);
    assert.equal(similarity('abc', 'xyz'), 0);
    assert.equal(similarity('!!', '??'), 1);
    assert.equal(similarity('\u{20BB7}\u7530', '\u7530'), 0.5);
    assert.equal(similarity("O'Brien", 'obrian'), 5 / 6, "similarity of O'Brien and obrian");
  });

  it('namesMatch: sample pairs at thresholds 0.8, 0.81 and 0.85, and empty names', () => {
    assert.equal(namesMatch('Pip Thistlewick', 'pip  thistlewik'), true);
    assert.equal(namesMatch('Pip Thistlewick', 'Pim Thistlewack'), true);
    assert.equal(namesMatch('Pip Thistlewick', 'Maple Brightwater'), false);
    assert.equal(namesMatch('abcde', 'abcdf'), false, 'abcde and abcdf with the default threshold');
    assert.equal(namesMatch('abcde', 'abcdf', 0.8), true, 'abcde and abcdf at threshold 0.8');
    assert.equal(namesMatch('abcde', 'abcdf', 0.81), false);
    assert.equal(namesMatch('!!!', '???'), false);
    assert.equal(namesMatch('', ''), false);
    assert.equal(namesMatch('Pip', '!!!'), false);
  });

  it('bestMatch: Pip Thistlewick candidates with duplicates, no match and an empty list', () => {
    const candidates = ['Maple Brightwater', 'Pip Thistlewik', 'Pip Thistlewick', 'PIP THISTLEWICK'];
    assert.deepEqual(bestMatch('pip thistlewick', candidates), { index: 2, name: 'Pip Thistlewick', similarity: 1 });
    assert.deepEqual(bestMatch('Pip Thistlewik', ['Pip Thistlewick', 'Pip Thistlewik']), { index: 1, name: 'Pip Thistlewik', similarity: 1 });
    assert.equal(bestMatch('Oren Wildgrove', candidates), null);
    assert.equal(bestMatch('Pip', []), null);
    assert.equal(bestMatch('abcde', ['abcdf'], 0.8).index, 0);
  });
});

describe('compareNames', () => {
  it('compareNames: Zed, Émile, emile, adam, Adam and Bob, and accented pairs', () => {
    const names = ['Zed', '\u00C9mile', 'emile', 'adam', 'Adam', 'Bob'];
    assert.deepEqual([...names].sort(compareNames), ['Adam', 'adam', 'Bob', 'emile', '\u00C9mile', 'Zed']);
    assert.equal(compareNames('Zo\u00EB', 'Zoe') > 0, true, 'accented Zoe against plain Zoe');
    assert.equal(compareNames('Zo\u00EB', 'Zoey') < 0, true, 'accented Zoe against Zoey');
    assert.equal(compareNames('Pip', 'Pip'), 0);
    assert.equal(compareNames('b', 'a'), 1);
    assert.equal(compareNames('a', 'b'), -1);
  });

  it('compareNames: x followed by U+FFFD against x followed by U+1F600', () => {
    assert.equal(compareNames('x\uFFFD', 'x\u{1F600}'), -1, 'x followed by U+FFFD against x followed by U+1F600');
    assert.equal(compareNames('x\u{1F600}', 'x\uFFFD'), 1);
  });
});

describe('name comparison on generated data', () => {
  it('similarity and namesMatch: 300 random name pairs (seed 63)', () => {
    const random = makeRandom(63);
    const alphabet = ['a', 'b', 'e', 'é', 'ß', 'S', ' ', '-', "'", '7'];
    const randomName = () => Array.from({ length: random.int(9) }, () => random.pick(alphabet)).join('');
    for (let round = 0; round < 300; round++) {
      const a = randomName();
      const b = randomName();
      const value = similarity(a, b);
      assert.equal(value, similarity(b, a), `similarity(${JSON.stringify(a)}, ${JSON.stringify(b)}) against reversed arguments`);
      assert.ok(value >= 0 && value <= 1, `similarity ${value} for ${JSON.stringify([a, b])}`);
      assert.equal(namesMatch(a, b), namesMatch(b, a), `namesMatch(${JSON.stringify([a, b])}) against reversed arguments`);
      const left = normalizeName(a);
      const right = normalizeName(b);
      const longest = Math.max(Array.from(left).length, Array.from(right).length);
      if (longest > 0) {
        assert.equal(value, (longest - oracleDistance(left, right)) / longest, `similarity of ${JSON.stringify([a, b])}`);
      }
    }
  });
});
