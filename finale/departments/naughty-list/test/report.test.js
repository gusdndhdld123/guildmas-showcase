import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { QueryError } from '../src/query.js';
import { readFileSync } from 'node:fs';
import { classify, closeTheBooks, paginate, rankEntries, sortEntries, summarize } from '../src/report.js';
import { firstDifference, makeRandom } from './support.js';

const AS_OF = '2024-12-24T00:00:00Z';
const TEN_DAYS_AGO = '2024-12-14T00:00:00Z';

function deed(id, category, points, at = AS_OF) {
  return { id, category, points, at };
}

const BOOKS = [
  {
    id: 'child-1',
    name: 'Pip Thistlewick',
    birthdate: '2014-05-05',
    region: 'EU',
    updatedAt: '2024-12-01T00:00:00Z',
    deeds: [deed('c1', 'chores', 20, TEN_DAYS_AGO), deed('k1', 'kindness', 15)],
  },
  {
    id: 'child-2',
    name: 'Maple Brightwater',
    birthdate: '2013-01-09',
    region: 'US',
    updatedAt: '2024-12-01T00:00:00Z',
    deeds: [deed('m1', 'mischief', -20)],
  },
  {
    id: 'child-3',
    name: 'Juniper Oakhollow',
    birthdate: '2012-07-30',
    region: 'EU',
    updatedAt: '2024-12-01T00:00:00Z',
    deeds: [deed('k2', 'kindness', 5)],
  },
  {
    id: 'child-4',
    name: 'Oren Wildgrove',
    birthdate: '2011-11-11',
    region: 'EU',
    updatedAt: '2024-12-01T00:00:00Z',
    deeds: [deed('k3', 'kindness', 25), deed('c3', 'chores', 10), deed('f1', 'chores', 50, '2025-01-01T00:00:00Z')],
  },
  {
    id: 'child-9',
    name: 'PIP THISTLEWICK',
    birthdate: '2014-05-05',
    region: 'EU',
    updatedAt: '2024-11-01T00:00:00Z',
    deeds: [deed('c2', 'chores', 20, TEN_DAYS_AGO), deed('c1', 'chores', 20, TEN_DAYS_AGO)],
  },
];

const OPTIONS = { halfLifeDays: 10 };

function summary(entries) {
  return entries.map((entry) => [entry.rank, entry.id, entry.score, entry.status]);
}

describe('classify', () => {
  it('classify: scores around the default and custom cutoffs and bands', () => {
    assert.equal(classify(65), 'nice');
    assert.equal(classify(64.99), 'review');
    assert.equal(classify(60), 'review');
    assert.equal(classify(55), 'review');
    assert.equal(classify(54.99), 'naughty');
    assert.equal(classify(100), 'nice');
    assert.equal(classify(0), 'naughty');
    assert.equal(classify(80, { cutoff: 80, band: 10 }), 'review');
    assert.equal(classify(90, { cutoff: 80, band: 10 }), 'nice');
    assert.equal(classify(70, { cutoff: 80, band: 10 }), 'review');
    assert.equal(classify(69.5, { cutoff: 80, band: 10 }), 'naughty');
    assert.equal(classify(60, { band: 0 }), 'nice');
    assert.equal(classify(59.9, { band: 0 }), 'naughty');
  });
});

describe('rankEntries', () => {
  it('rankEntries: five entries with tied scores, an input snapshot and an empty list', () => {
    const input = [
      { id: 'e', score: 70 },
      { id: 'b', score: 80 },
      { id: 'c', score: 70 },
      { id: 'a', score: 80 },
      { id: 'd', score: 60 },
    ];
    const snapshot = structuredClone(input);
    assert.deepEqual(rankEntries(input), [
      { id: 'a', score: 80, rank: 1 },
      { id: 'b', score: 80, rank: 1 },
      { id: 'c', score: 70, rank: 3 },
      { id: 'e', score: 70, rank: 3 },
      { id: 'd', score: 60, rank: 5 },
    ]);
    assert.deepEqual(input, snapshot);
    assert.deepEqual(rankEntries([]), []);
  });
});

describe('paginate', () => {
  const ranked = [
    { id: 'a', score: 80 },
    { id: 'b', score: 80 },
    { id: 'c', score: 70 },
    { id: 'e', score: 70 },
    { id: 'f', score: 60 },
  ];

  it('paginate: three pages of two over five entries', () => {
    const first = paginate(ranked, { limit: 2 });
    assert.deepEqual(first.entries.map((entry) => entry.id), ['a', 'b']);
    assert.equal(first.nextCursor, '80:b');
    const second = paginate(ranked, { limit: 2, cursor: first.nextCursor });
    assert.deepEqual(second.entries.map((entry) => entry.id), ['c', 'e']);
    assert.equal(second.nextCursor, '70:e');
    const third = paginate(ranked, { limit: 2, cursor: second.nextCursor });
    assert.deepEqual(third.entries.map((entry) => entry.id), ['f']);
    assert.equal(third.nextCursor, null);
    assert.equal(paginate(ranked, { limit: 5 }).nextCursor, null);
    assert.equal(paginate(ranked).entries.length, 5);
    assert.deepEqual(paginate([], { limit: 3 }), { entries: [], nextCursor: null });
  });

  it('paginate: cursors 70:d, 75:zzz and 10:a, and an id containing a colon', () => {
    assert.deepEqual(paginate(ranked, { limit: 10, cursor: '70:d' }).entries.map((entry) => entry.id), ['e', 'f']);
    assert.deepEqual(paginate(ranked, { limit: 10, cursor: '75:zzz' }).entries.map((entry) => entry.id), ['c', 'e', 'f']);
    assert.deepEqual(paginate(ranked, { limit: 10, cursor: '10:a' }).entries, []);
    const withColon = [
      { id: 'x:1', score: 70 },
      { id: 'x:2', score: 70 },
    ];
    assert.deepEqual(paginate(withColon, { cursor: '70:x:1' }).entries, [{ id: 'x:2', score: 70 }]);
  });

  it('paginate: RangeError for cursors garbage, :a, abc:a, 70 and 5, and limits 0, -1, 1.5, 3 and NaN', () => {
    for (const cursor of ['garbage', ':a', 'abc:a', '70', 5]) {
      assert.throws(() => paginate(ranked, { cursor }), RangeError, String(cursor));
    }
    for (const limit of [0, -1, 1.5, '3', Number.NaN]) {
      assert.throws(() => paginate(ranked, { limit }), RangeError, String(limit));
    }
  });
});

describe('closeTheBooks', () => {
  it('closeTheBooks: five records for four children, half-life 10 days', () => {
    const result = closeTheBooks(BOOKS, AS_OF, OPTIONS);
    assert.deepEqual(summary(result.entries), [
      [1, 'child-1', 85, 'nice'],
      [1, 'child-4', 85, 'nice'],
      [3, 'child-3', 55, 'review'],
      [4, 'child-2', 30, 'naughty'],
    ]);
    assert.equal(result.total, 4);
    assert.deepEqual(result.counts, { nice: 2, naughty: 1, review: 1 });
    assert.equal(result.nextCursor, null);
    assert.deepEqual(result.entries[0], {
      rank: 1,
      id: 'child-1',
      name: 'Pip Thistlewick',
      region: 'EU',
      birthdate: '2014-05-05',
      score: 85,
      status: 'nice',
      deeds: { count: 3, categories: ['chores', 'kindness'] },
      mergedIds: ['child-1', 'child-9'],
    });
    assert.deepEqual(result.entries[1].deeds, { count: 3, categories: ['chores', 'kindness'] });
    assert.deepEqual(result.entries[3].deeds, { count: 1, categories: ['mischief'] });
  });

  it('closeTheBooks: where on region, deeds.count, name and score', () => {
    const result = closeTheBooks(BOOKS, AS_OF, {
      ...OPTIONS,
      where: "region = 'EU' AND (deeds.count > 2 OR name ~ 'JUNI')",
    });
    assert.deepEqual(summary(result.entries), [
      [1, 'child-1', 85, 'nice'],
      [1, 'child-4', 85, 'nice'],
      [3, 'child-3', 55, 'review'],
    ]);
    assert.equal(result.total, 3);
    assert.deepEqual(result.counts, { nice: 2, naughty: 0, review: 1 });

    const lowest = closeTheBooks(BOOKS, AS_OF, { ...OPTIONS, where: 'score < 60' });
    assert.deepEqual(summary(lowest.entries), [
      [3, 'child-3', 55, 'review'],
      [4, 'child-2', 30, 'naughty'],
    ]);
  });

  it('closeTheBooks: two pages of two for where NOT status = naughty', () => {
    const where = "NOT status = 'naughty'";
    const first = closeTheBooks(BOOKS, AS_OF, { ...OPTIONS, where, limit: 2 });
    assert.deepEqual(summary(first.entries), [
      [1, 'child-1', 85, 'nice'],
      [1, 'child-4', 85, 'nice'],
    ]);
    assert.equal(first.nextCursor, '85:child-4');
    assert.equal(first.total, 3);
    assert.deepEqual(first.counts, { nice: 2, naughty: 0, review: 1 });
    const second = closeTheBooks(BOOKS, AS_OF, { ...OPTIONS, where, limit: 2, cursor: first.nextCursor });
    assert.deepEqual(summary(second.entries), [[3, 'child-3', 55, 'review']]);
    assert.equal(second.nextCursor, null);
    assert.equal(second.total, 3);
  });

  it('closeTheBooks: caps, cutoff, band and similarity options, and an invalid filter', () => {
    const custom = closeTheBooks(BOOKS, AS_OF, { ...OPTIONS, caps: { kindness: 5 }, cutoff: 70, band: 5 });
    assert.deepEqual(summary(custom.entries), [
      [1, 'child-1', 75, 'nice'],
      [2, 'child-4', 65, 'review'],
      [3, 'child-3', 55, 'naughty'],
      [4, 'child-2', 30, 'naughty'],
    ]);

    const lookalikes = [
      { id: 'a', name: 'Wilhelmina Featherstone', birthdate: '2012-01-01', updatedAt: '2024-11-01T00:00:00Z', deeds: [] },
      { id: 'b', name: 'Wilhelmina Fetherstone', birthdate: '2012-01-01', updatedAt: '2024-11-02T00:00:00Z', deeds: [] },
    ];
    assert.equal(closeTheBooks(lookalikes, AS_OF).total, 1);
    assert.equal(closeTheBooks(lookalikes, AS_OF, { similarity: 1 }).total, 2);
    assert.equal(closeTheBooks(lookalikes, AS_OF, { similarity: 1 }).entries[0].region, null);

    assert.throws(
      () => closeTheBooks(BOOKS, AS_OF, { where: 'score >=' }),
      (error) => error instanceof QueryError && error.position === 8,
    );
  });
});

describe('sortEntries', () => {
  const people = [
    { id: 'a', region: 'US', score: 70, deeds: { count: 2 } },
    { id: 'b', region: 'EU', score: 70, deeds: { count: 5 } },
    { id: 'c', region: 'US', score: 90, deeds: { count: 5 } },
    { id: 'd', region: 'EU', score: 50, deeds: { count: 1 } },
    { id: 'e', region: 'US', score: 70, deeds: { count: 2 } },
  ];
  const ids = (entries) => entries.map((entry) => entry.id).join('');

  it('sortEntries: keys on score, id, region and deeds.count, ascending and descending', () => {
    assert.equal(ids(sortEntries(people, [{ field: 'score', order: 'desc' }, { field: 'id' }])), 'cabed');
    assert.equal(ids(sortEntries(people, [{ field: 'region' }, { field: 'deeds.count', order: 'desc' }, { field: 'id', order: 'desc' }])), 'bdcea');
  });

  it('sortEntries: tied scores, an empty key list, an input snapshot and invalid keys', () => {
    const snapshot = structuredClone(people);
    assert.equal(ids(sortEntries(people, [{ field: 'score' }])), 'dabec');
    assert.equal(ids(sortEntries(people, [{ field: 'score', order: 'desc' }])), 'cabed');
    assert.equal(ids(sortEntries(people, [])), 'abcde');
    assert.notEqual(sortEntries(people, []), people);
    assert.deepEqual(people, snapshot);
  });

  it('sortEntries: null, undefined, numbers, strings and booleans in one field', () => {
    const mixed = [
      { id: 'n', v: null },
      { id: 't', v: true },
      { id: 's', v: 'b' },
      { id: 'x' },
      { id: 'k', v: 3 },
      { id: 'f', v: false },
      { id: 'j', v: -1 },
    ];
    assert.equal(ids(sortEntries(mixed, [{ field: 'v' }])), 'jksftnx');
    assert.equal(ids(sortEntries(mixed, [{ field: 'v', order: 'desc' }])), 'tfskjnx');
  });

  it('sortEntries: names Zoe, eve, émile, Adam and Émile', () => {
    const names = ['Zoe', 'eve', 'émile', 'Adam', 'Émile'].map((name) => ({ name }));
    assert.deepEqual(
      sortEntries(names, [{ field: 'name' }]).map((entry) => entry.name),
      ['Adam', 'Émile', 'émile', 'eve', 'Zoe'],
    );
    assert.throws(() => sortEntries(people, [{ order: 'asc' }]), RangeError);
    assert.throws(() => sortEntries(people, [{ field: '' }]), RangeError);
    assert.throws(() => sortEntries(people, [{ field: 'score', order: 'up' }]), RangeError);
  });
});

describe('summarize', () => {
  const entry = (region, score) => ({ region, score });

  it('summarize: one group of four scores with percentiles 0, 25, 50, 90 and 100', () => {
    const entries = [10, 40, 20, 30].map((score) => entry('EU', score));
    assert.deepEqual(summarize(entries, { groupBy: 'region', percentiles: [0, 25, 50, 90, 100] }), [
      {
        key: 'EU',
        count: 4,
        mean: 25,
        min: 10,
        max: 40,
        percentiles: { p0: 10, p25: 17.5, p50: 25, p90: 37, p100: 40 },
      },
    ]);
  });

  it('summarize: default percentiles, means of 0.125 and -0.125, a single entry', () => {
    const [group] = summarize([entry('US', 0.125), entry('US', 0.125)], { groupBy: 'region' });
    assert.equal(group.mean, 0.13);
    assert.deepEqual(Object.keys(group.percentiles), ['p50', 'p90']);
    const [single] = summarize([entry('US', 42)], { groupBy: 'region' });
    assert.deepEqual(single.percentiles, { p50: 42, p90: 42 });
    const [negative] = summarize([entry('US', -0.125), entry('US', -0.125)], { groupBy: 'region' });
    assert.equal(negative.mean, -0.12, 'mean of -0.125 and -0.125');
  });

  it('summarize: numeric, string, boolean, null and missing group keys', () => {
    const entries = [
      { k: 'b', score: 1 },
      { score: 2 },
      { k: true, score: 3 },
      { k: 'B', score: 4 },
      { k: 10, score: 5 },
      { k: null, score: 6 },
      { k: 2, score: 7 },
      { k: false, score: 8 },
      { k: 'a', score: 9 },
    ];
    const groups = summarize(entries, { groupBy: 'k' });
    assert.deepEqual(groups.map((group) => group.key), [2, 10, 'B', 'a', 'b', false, true, null]);
    assert.equal(groups.at(-1).count, 2, 'count of the last group');
  });

  it('summarize: scores that are strings, NaN, Infinity, null and numbers', () => {
    const entries = [entry('EU', 10), entry('EU', 'n/a'), entry('EU', Number.NaN), entry('EU', Infinity), entry('EU', 30), entry('US', null)];
    const [eu, us] = summarize(entries, { groupBy: 'region', percentiles: [50] });
    assert.deepEqual(eu, { key: 'EU', count: 5, mean: 20, min: 10, max: 30, percentiles: { p50: 20 } });
    assert.deepEqual(us, { key: 'US', count: 1, mean: null, min: null, max: null, percentiles: { p50: null } });
  });

  it('summarize: field deeds.count, no groupBy, empty input and percentiles -1, 100.5, NaN and 50 as text', () => {
    const entries = [{ deeds: { count: 2 } }, { deeds: { count: 6 } }];
    assert.deepEqual(summarize(entries, { field: 'deeds.count', percentiles: [50] }), [
      { key: null, count: 2, mean: 4, min: 2, max: 6, percentiles: { p50: 4 } },
    ]);
    assert.deepEqual(summarize([], { groupBy: 'region' }), []);
    for (const p of [-1, 100.5, Number.NaN, '50']) {
      assert.throws(() => summarize([entry('EU', 1)], { percentiles: [p] }), RangeError, String(p));
    }
  });
});

describe('closeTheBooks with groupBy', () => {
  it('closeTheBooks: groupBy region with limit 1', () => {
    const result = closeTheBooks(BOOKS, AS_OF, { ...OPTIONS, groupBy: 'region', limit: 1 });
    assert.equal(result.entries.length, 1);
    assert.deepEqual(result.groups, [
      { key: 'EU', count: 3, mean: 75, min: 55, max: 85, percentiles: { p50: 85, p90: 85 } },
      { key: 'US', count: 1, mean: 30, min: 30, max: 30, percentiles: { p50: 30, p90: 30 } },
    ]);
  });

  it('closeTheBooks: groupBy status with where score > 50, percentiles [100], and no groupBy', () => {
    const result = closeTheBooks(BOOKS, AS_OF, { ...OPTIONS, groupBy: 'status', percentiles: [100], where: 'score > 50' });
    assert.deepEqual(result.groups, [
      { key: 'nice', count: 2, mean: 85, min: 85, max: 85, percentiles: { p100: 85 } },
      { key: 'review', count: 1, mean: 55, min: 55, max: 55, percentiles: { p100: 55 } },
    ]);
    assert.equal('groups' in closeTheBooks(BOOKS, AS_OF, OPTIONS), false);
  });
});

describe('children.json', () => {
  const children = JSON.parse(readFileSync(new URL('./fixtures/children.json', import.meta.url), 'utf8'));
  const expected = JSON.parse(readFileSync(new URL('./fixtures/children.expected.json', import.meta.url), 'utf8'));
  const close = () => closeTheBooks(children, expected.asOf, expected.options);

  it('closeTheBooks: ranking, counts and statuses for children.json (golden)', () => {
    const result = close();
    const rows = result.entries.map((entry) => [entry.rank, entry.id, entry.score, entry.status, entry.mergedIds.join('|')]);
    assert.equal(result.total, expected.total, 'total');
    assert.deepEqual(result.counts, expected.counts, 'counts');
    assert.equal(rows.length, expected.rows.length, 'number of rows');
    const difference = firstDifference(rows, expected.rows);
    assert.equal(difference, null, `first difference in the ranking: ${difference}`);
  });

  it('closeTheBooks: regional summary for children.json (golden)', () => {
    const result = close();
    const difference = firstDifference(result.groups, expected.groups);
    assert.equal(difference, null, `first difference in the regional summary: ${difference}`);
  });

  it('closeTheBooks: children.json read in pages of 25 and 100 (golden)', () => {
    for (const limit of [25, 100]) {
      const seen = [];
      let cursor = null;
      let pages = 0;
      do {
        const page = closeTheBooks(children, expected.asOf, { ...expected.options, limit, cursor });
        seen.push(...page.entries.map((entry) => entry.id));
        cursor = page.nextCursor;
        pages += 1;
      } while (cursor !== null && pages < 500);
      assert.deepEqual(seen, close().entries.map((entry) => entry.id), `limit ${limit}`);
    }
  });
});

describe('ranking and paging on generated data', () => {
  function randomEntries(random, count) {
    const scores = [10, 20.5, 33, 33.01, 47, 50, 62.25, 80, 99.99, 100];
    return Array.from({ length: count }, (_, index) => ({
      id: `${random.pick(['k', 'K', 'é', 'x:'])}${index}${random.pick(['', ':', 'b'])}`,
      score: random.pick(scores),
    }));
  }

  it('rankEntries: 120 seeded entries against a brute-force rank, then shuffled', () => {
    const random = makeRandom(12);
    const entries = randomEntries(random, 120);
    const ranked = rankEntries(entries);
    assert.equal(ranked.length, entries.length);
    for (const item of ranked) {
      const better = entries.filter((other) => other.score > item.score).length;
      assert.equal(item.rank, better + 1, `rank of ${item.id}`);
    }
    for (let index = 1; index < ranked.length; index++) {
      const [before, after] = [ranked[index - 1], ranked[index]];
      assert.ok(
        before.score > after.score || (before.score === after.score && before.id < after.id),
        `order of ${before.id} and ${after.id}`,
      );
    }
    assert.deepEqual(rankEntries(random.shuffle(entries)), ranked);
  });

  it('paginate: 150 seeded entries read with limits 1, 2, 3, 7, 50, 149, 150 and 151', () => {
    const random = makeRandom(13);
    const ranked = rankEntries(randomEntries(random, 150));
    for (const limit of [1, 2, 3, 7, 50, 149, 150, 151]) {
      const seen = [];
      let cursor = null;
      let pages = 0;
      do {
        const page = paginate(ranked, { limit, cursor });
        assert.ok(page.entries.length <= limit);
        seen.push(...page.entries);
        cursor = page.nextCursor;
        pages += 1;
      } while (cursor !== null && pages < 400);
      assert.deepEqual(seen, ranked, `limit ${limit}`);
    }
  });
});
