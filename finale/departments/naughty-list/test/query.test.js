import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { QueryError, compile, getField, tokenize } from '../src/query.js';
import { makeRandom } from './support.js';

function check(cases) {
  assert.ok(cases.length > 0);
  for (const [source, record, expected] of cases) {
    assert.equal(compile(source)(record), expected, `${source} on ${JSON.stringify(record)}`);
  }
}

function assertQueryError(source, position) {
  assert.throws(
    () => compile(source),
    (error) => error instanceof QueryError && error.position === position,
    `error position for ${JSON.stringify(source)}: ${position}`,
  );
}

describe('QueryError', () => {
  it('QueryError: constructed with message boom and position 7', () => {
    const error = new QueryError('boom', 7);
    assert.ok(error instanceof Error);
    assert.equal(error.name, 'QueryError');
    assert.equal(error.position, 7);
    assert.match(error.message, /boom/);
  });
});

describe('getField', () => {
  it('getField: nested object, array index, array length, string, null and missing paths', () => {
    const record = { deeds: { count: 3 }, tags: ['a', 'b'], name: 'bob', empty: null };
    assert.equal(getField(record, 'deeds.count'), 3);
    assert.equal(getField(record, 'tags.1'), 'b');
    assert.equal(getField(record, 'tags.length'), 2);
    assert.equal(getField(record, 'tags.2'), undefined);
    assert.equal(getField(record, 'empty.x'), undefined);
    assert.equal(getField(record, 'name.length'), undefined);
    assert.equal(getField(record, 'constructor'), undefined);
    assert.equal(getField(record, '__proto__'), undefined);
    assert.equal(getField(null, 'a'), undefined);
    assert.equal(getField(record, 'missing.deeper'), undefined);
  });
});

describe('compile', () => {
  it('compile: comparison operators on numbers, strings, booleans and missing fields', () => {
    check([
      ['score >= 50', { score: 50 }, true],
      ['score >= 50', { score: 49.99 }, false],
      ['score > 50', { score: 50 }, false],
      ['score < 50', { score: 49 }, true],
      ['score <= 50', { score: 50 }, true],
      ['score = 50', { score: 50 }, true],
      ['score != 50', { score: 50 }, false],
      ['score > -5', { score: -4.5 }, true],
      ["name < 'm'", { name: 'bob' }, true],
      ["name < 'a'", { name: 'Zed' }, true],
      ["name >= 'bob'", { name: 'bob' }, true],
      ["name > 'bob'", { name: 'bobby' }, true],
      ["name = 'Bob'", { name: 'bob' }, false],
      ['score > 5', { score: '7' }, false],
      ['score < 5', { score: '3' }, false],
      ['name > 5', { name: 'x' }, false],
      ['score >= 5', { score: true }, false],
      ['score = 5', { score: '5' }, false],
      ['score != 5', { score: '5' }, true],
      ['score > 5', {}, false],
      ['score <= 5', {}, false],
      ['score = 5', {}, false],
      ['score != 5', {}, true],
      ['score >= 1', { score: null }, false],
      ['flag > false', { flag: true }, false],
      ['flag <= true', { flag: true }, false],
    ]);
  });

  it('compile: quoted strings with escapes and newlines, and whitespace around tokens', () => {
    check([
      ["name = 'O\\'Brien'", { name: "O'Brien" }, true],
      ['name = "say \\"hi\\""', { name: 'say "hi"' }, true],
      ["name = 'back\\\\slash'", { name: 'back\\slash' }, true],
      ["name = 'He said \"hi\"'", { name: 'He said "hi"' }, true],
      ["name = 'a\nb'", { name: 'a\nb' }, true],
      ["name = ''", { name: '' }, true],
      ["name = 'a AND b (c) [d]'", { name: 'a AND b (c) [d]' }, true],
      ["name='x'\t\r\n AND\n\tscore>1", { name: 'x', score: 2 }, true],
      ["name='x'\t\r\n AND\n\tscore>1", { name: 'x', score: 1 }, false],
    ]);
  });

  it('compile: combinations of NOT, AND, OR and parentheses', () => {
    check([
      ['a = 1 OR b = 1 AND c = 1', { a: 1, b: 0, c: 0 }, true],
      ['a = 1 OR b = 1 AND c = 1', { a: 0, b: 1, c: 0 }, false],
      ['a = 1 OR b = 1 AND c = 1', { a: 0, b: 1, c: 1 }, true],
      ['a = 1 AND b = 1 OR c = 1', { a: 0, b: 0, c: 1 }, true],
      ['NOT a = 1 AND b = 1', { a: 0, b: 1 }, true],
      ['NOT a = 1 AND b = 1', { a: 1, b: 1 }, false],
      ['NOT a = 1 AND b = 1', { a: 1, b: 0 }, false],
      ['NOT NOT a = 1', { a: 1 }, true],
      ['NOT NOT a = 1', { a: 2 }, false],
      ['(a = 1 OR b = 1) AND c = 1', { a: 1, b: 0, c: 0 }, false],
      ['(a = 1 OR b = 1) AND c = 1', { a: 0, b: 1, c: 1 }, true],
      ['NOT (a = 1 OR b = 1)', { a: 0, b: 0 }, true],
      ['NOT (a = 1 OR b = 1)', { a: 0, b: 1 }, false],
      ['((a = 1))', { a: 1 }, true],
      ["score >= 50 AND (region = 'EU' OR deeds.count > 3) AND NOT name ~ 'bob'", { score: 60, region: 'EU', name: 'Pip', deeds: { count: 0 } }, true],
      ["score >= 50 AND (region = 'EU' OR deeds.count > 3) AND NOT name ~ 'bob'", { score: 60, region: 'US', name: 'Pip', deeds: { count: 4 } }, true],
      ["score >= 50 AND (region = 'EU' OR deeds.count > 3) AND NOT name ~ 'bob'", { score: 60, region: 'US', name: 'Pip', deeds: { count: 3 } }, false],
      ["score >= 50 AND (region = 'EU' OR deeds.count > 3) AND NOT name ~ 'bob'", { score: 60, region: 'EU', name: 'Bobby', deeds: { count: 9 } }, false],
    ]);
  });

  it('compile: IN lists of strings, numbers, null and booleans', () => {
    check([
      ["region in ['EU', 'US']", { region: 'US' }, true],
      ["region in ['EU', 'US']", { region: 'AS' }, false],
      ['score in [1, 2.5, -3]', { score: 2.5 }, true],
      ['score in [1, 2.5, -3]', { score: '2.5' }, false],
      ['x in []', { x: 1 }, false],
      ['x in [null]', {}, true],
      ['x in [null, 1]', { x: 0 }, false],
      ['flag IN [true]', { flag: true }, true],
      ["tags.0 in ['a']", { tags: ['a'] }, true],
      ["NOT region in ['EU']", { region: 'US' }, true],
      ["region in ['EU'] AND score > 1", { region: 'EU', score: 2 }, true],
    ]);
  });

  it('compile: ~ on strings, numbers, arrays and missing fields', () => {
    check([
      ["name ~ 'bob'", { name: 'Bobby Tables' }, true],
      ["name ~ 'BOB'", { name: 'bobby' }, true],
      ["name ~ 'bob'", { name: 'ROBOT' }, false],
      ["name ~ ''", { name: '' }, true],
      ["name ~ 'a'", { name: 5 }, false],
      ["name ~ 'a'", {}, false],
      ["name ~ 'a'", { name: ['a'] }, false],
    ]);
  });

  it('compile: dotted paths, array indexes, keyword-like field names and records of other types', () => {
    check([
      ['deeds.count > 2', { deeds: { count: 3 } }, true],
      ["tags.0 = 'a'", { tags: ['a', 'b'] }, true],
      ['tags.length = 2', { tags: ['a', 'b'] }, true],
      ['tags.2 = null', { tags: ['a', 'b'] }, true],
      ['a.b.c = 1', { a: null }, false],
      ['a.b = null', {}, true],
      ['a.b = null', { a: { b: null } }, true],
      ['a.b = null', { a: { b: 0 } }, false],
      ['a.b = null', { a: 'str' }, true],
      ['constructor = null', {}, true],
      ['not.x = 1', { not: { x: 1 } }, true],
      ['order = 1 AND input = 2 AND android = 3', { order: 1, input: 2, android: 3 }, true],
      ['a = null', null, true],
      ['a = null', undefined, true],
      ['a = null', 42, true],
      ['a = null', 'abc', true],
      ['a != null', null, false],
    ]);
  });

  it('compile: lower-case and mixed-case keywords, True and NULL', () => {
    check([
      ['a = 1 and b = 2', { a: 1, b: 2 }, true],
      ['a = 1 AnD b = 2', { a: 1, b: 3 }, false],
      ['a = 1 oR b = 2', { a: 0, b: 2 }, true],
      ['not a = 1', { a: 2 }, true],
      ['a In [1]', { a: 1 }, true],
      ['active = true', { active: true }, true],
      ['active = true', { active: 'true' }, false],
      ['active = false', { active: false }, true],
      ['active = false', {}, false],
      ['x = null', { x: undefined }, true],
    ]);
    assertQueryError('active = True', 9);
    assertQueryError('active = NULL', 9);
  });

  it('compile: QueryError positions for malformed filters such as score >= and (score > 1', () => {
    assertQueryError('', 0);
    assertQueryError('   ', 3);
    assertQueryError('score >=', 8);
    assertQueryError('score >= 5 6', 11);
    assertQueryError('(score > 1', 10);
    assertQueryError('score > 1)', 9);
    assertQueryError('score = = 1', 8);
    assertQueryError("region in 'EU'", 10);
    assertQueryError("region in ['EU' 'US']", 16);
    assertQueryError("region in ['EU',]", 16);
    assertQueryError("name ~ 5", 7);
    assertQueryError('AND score > 1', 0);
    assertQueryError('score > 1 AND', 13);
    assertQueryError('NOT', 3);
    assertQueryError('5 > score', 0);
    assertQueryError('a = b', 4);
    assertQueryError('a', 1);
    assertQueryError('a b', 2);
    assertQueryError('score > 1 AND ()', 15);
    assertQueryError("a = 1 OR OR b = 2", 9);
    assert.throws(() => compile(42), TypeError);
    assert.throws(() => compile(null), TypeError);
  });

  it('compile: QueryError positions for unterminated strings, bad escapes and stray characters', () => {
    assertQueryError("name = 'bob", 7);
    assertQueryError("name = 'bob\\'", 7);
    assertQueryError("name = 'a\\qb'", 9);
    assertQueryError("name = 'a\\nb'", 9);
    assertQueryError('score > 5 & x', 10);
    assertQueryError('score ! 5', 6);
    assertQueryError('score > -', 8);
    assertQueryError('a.b. = 1', 3);
    assertQueryError('a == 1', 3);
    assertQueryError("score >= >= 'x", 9);
    assertQueryError("score >= 'x AND (", 9);
  });
});

describe('tokenize', () => {
  it('tokenize: a.b >= -2.5 AND name ~ x, and the empty filter', () => {
    assert.deepEqual(tokenize("a.b >= -2.5 AND name ~ 'x'"), [
      { type: 'path', value: 'a.b', position: 0 },
      { type: 'operator', value: '>=', position: 4 },
      { type: 'number', value: -2.5, position: 7 },
      { type: 'keyword', value: 'AND', position: 12 },
      { type: 'path', value: 'name', position: 16 },
      { type: 'operator', value: '~', position: 21 },
      { type: 'string', value: 'x', position: 23 },
      { type: 'end', position: 26 },
    ]);
    assert.deepEqual(tokenize(''), [{ type: 'end', position: 0 }]);
  });

  it('tokenize: not X in [true, null] and a string with an escaped quote', () => {
    assert.deepEqual(tokenize('not X in [true, null]'), [
      { type: 'keyword', value: 'NOT', position: 0 },
      { type: 'path', value: 'X', position: 4 },
      { type: 'keyword', value: 'IN', position: 6 },
      { type: 'operator', value: '[', position: 9 },
      { type: 'literal', value: true, position: 10 },
      { type: 'operator', value: ',', position: 14 },
      { type: 'literal', value: null, position: 16 },
      { type: 'operator', value: ']', position: 20 },
      { type: 'end', position: 21 },
    ]);
    assert.equal(tokenize("'it\\'s'")[0].value, "it's");
  });

  it('tokenize: unterminated string, stray # and bad escape', () => {
    for (const [source, position, count] of [
      ["a = 'x", 4, 3],
      ['a # b', 2, 2],
      ["name = 'a\\qb'", 9, 3],
    ]) {
      const tokens = tokenize(source);
      const last = tokens[tokens.length - 1];
      assert.equal(last.type, 'error', `${source} ends with an error token`);
      assert.equal(last.position, position, `${source} error position`);
      assert.equal(typeof last.message, 'string');
      assert.equal(tokens.length, count, `${source} token count`);
    }
  });
});

describe('BETWEEN and NOT IN', () => {
  it('compile: BETWEEN with numeric and string bounds', () => {
    check([
      ['score between 40 and 60', { score: 40 }, true],
      ['score between 40 and 60', { score: 60 }, true],
      ['score between 40 and 60', { score: 60.01 }, false],
      ['score BETWEEN -1.5 AND 0', { score: -1 }, true],
      ["name BETWEEN 'b' AND 'd'", { name: 'c' }, true],
      ["name BETWEEN 'b' AND 'd'", { name: 'd' }, true],
      ["name BETWEEN 'b' AND 'd'", { name: 'dd' }, false],
      ['score BETWEEN 60 AND 40', { score: 50 }, false],
    ]);
  });

  it('compile: BETWEEN on missing, null and mistyped fields, and inside longer filters', () => {
    check([
      ['score BETWEEN 1 AND 9', {}, false],
      ['score BETWEEN 1 AND 9', { score: null }, false],
      ['score BETWEEN 1 AND 9', { score: '5' }, false],
      ["name BETWEEN 'a' AND 'z'", { name: 5 }, false],
      ["score BETWEEN 1 AND 9 AND region = 'EU'", { score: 5, region: 'EU' }, true],
      ["score BETWEEN 1 AND 9 AND region = 'EU'", { score: 5, region: 'US' }, false],
      ['score BETWEEN 1 AND 9 OR score = 20', { score: 20 }, true],
    ]);
  });

  it('compile: NOT IN and NOT BETWEEN on present and missing fields', () => {
    check([
      ["region NOT IN ['EU', 'US']", { region: 'AS' }, true],
      ["region NOT IN ['EU', 'US']", { region: 'EU' }, false],
      ["region not in ['EU']", {}, true],
      ['region NOT IN [null]', {}, false],
      ['region NOT IN [null]', { region: 'EU' }, true],
      ['score NOT BETWEEN 40 AND 60', { score: 61 }, true],
      ['score NOT BETWEEN 40 AND 60', { score: 40 }, false],
      ['score NOT BETWEEN 40 AND 60', {}, true],
      ["NOT region NOT IN ['EU']", { region: 'EU' }, true],
    ]);
  });

  it('compile: QueryError positions for malformed BETWEEN and NOT forms', () => {
    assertQueryError('a BETWEEN 1 2', 12);
    assertQueryError('a BETWEEN 1 AND', 15);
    assertQueryError("a BETWEEN 1 AND 'x'", 16);
    assertQueryError('a BETWEEN null AND 3', 10);
    assertQueryError('a BETWEEN [1] AND 3', 10);
    assertQueryError('a NOT = 1', 6);
    assertQueryError('a NOT', 5);
    assertQueryError("a NOT ~ 'x'", 6);
  });
});

describe('compile on generated data', () => {
  const FIELDS = ['a', 'b', 'c.d'];
  const VALUES = [0, 1, 2, 3, 10, -4, 2.5, 'x', 'y', 'xy', '', true, null, undefined];

  function randomRecord(random) {
    const record = { c: {} };
    for (const field of ['a', 'b']) {
      const value = random.pick(VALUES);
      if (value !== undefined) record[field] = value;
    }
    const nested = random.pick(VALUES);
    if (nested !== undefined) record.c.d = nested;
    return record;
  }

  function randomComparison(random) {
    const field = random.pick(FIELDS);
    const literal = random.pick([0, 1, 2, 3, 10, "'x'", "'y'", 'null', 'true']);
    return `${field} ${random.pick(['=', '!=', '<', '<=', '>', '>='])} ${literal}`;
  }

  it('compile: 60 random filter pairs (seed 404) on random records', () => {
    const random = makeRandom(404);
    let checked = 0;
    for (let round = 0; round < 60; round++) {
      const left = randomComparison(random);
      const right = randomComparison(random);
      const pairs = [
        [`NOT (${left} AND ${right})`, `NOT ${left} OR NOT ${right}`],
        [`NOT (${left} OR ${right})`, `NOT ${left} AND NOT ${right}`],
        [`NOT NOT (${left} OR ${right})`, `${left} OR ${right}`],
      ];
      for (const [first, second] of pairs) {
        const one = compile(first);
        const two = compile(second);
        for (let sample = 0; sample < 8; sample++) {
          const record = randomRecord(random);
          assert.equal(one(record), two(record), `${first} versus ${second} on ${JSON.stringify(record)}`);
          checked += 1;
        }
      }
    }
    assert.ok(checked > 1000);
  });

  it('compile: 80 random BETWEEN and NOT IN filters (seed 808) against spelled-out filters', () => {
    const random = makeRandom(808);
    let matched = 0;
    for (let round = 0; round < 80; round++) {
      const field = random.pick(FIELDS);
      const [low, high] = random.pick([[0, 3], [2, 2], [-4, 10], ["'x'", "'xy'"], ["'a'", "'z'"]]);
      const members = Array.from({ length: random.int(4) }, () => random.pick([0, 1, 2, "'x'", "'y'", 'null']));
      const between = compile(`${field} BETWEEN ${low} AND ${high}`);
      const spelledOut = compile(`${field} >= ${low} AND ${field} <= ${high}`);
      const notIn = compile(`${field} NOT IN [${members.join(', ')}]`);
      const negatedIn = compile(`NOT ${field} IN [${members.join(', ')}]`);
      for (let sample = 0; sample < 10; sample++) {
        const record = randomRecord(random);
        assert.equal(between(record), spelledOut(record), `${field} between ${low} and ${high} on ${JSON.stringify(record)}`);
        assert.equal(notIn(record), negatedIn(record), `${field} not in [${members}] on ${JSON.stringify(record)}`);
        if (between(record)) matched += 1;
      }
    }
    assert.ok(matched > 20, 'generated records inside a range');
  });
});
