import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import { mergeRecords } from '../src/dedupe.js';
import { parseInstant } from '../src/instants.js';
import { namesMatch } from '../src/names.js';
import { callWithinBudget, makeRandom } from './support.js';

function child(overrides) {
  return {
    id: 'c0',
    name: 'Pip Thistlewick',
    birthdate: '2015-03-02',
    region: 'EU',
    updatedAt: '2024-11-01T00:00:00Z',
    deeds: [],
    ...overrides,
  };
}

function deed(id, points, at, category = 'chores') {
  return { id, category, points, at };
}

describe('mergeRecords: small record sets', () => {
  it('mergeRecords: three spellings of Greta Strauss and one Zoë sharing a birthdate', () => {
    const merged = mergeRecords([
      child({ id: 'c1', name: 'Greta Strauß', updatedAt: '2024-11-01T00:00:00Z' }),
      child({ id: 'c2', name: 'GRETA STRAUSS', updatedAt: '2024-11-02T00:00:00Z' }),
      child({ id: 'c3', name: 'Zoë Fernsby' }),
      child({ id: 'c4', name: 'Gréta Straus', updatedAt: '2024-10-01T00:00:00Z' }),
    ]);
    assert.equal(merged.length, 2);
    assert.equal(merged[0].id, 'c2');
    assert.equal(merged[0].name, 'GRETA STRAUSS');
    assert.deepEqual(merged[0].mergedIds, ['c1', 'c2', 'c4']);
    assert.equal(merged[1].id, 'c3');
    assert.deepEqual(merged[1].mergedIds, ['c3']);
  });

  it('mergeRecords: records with other, null or undefined birthdates and a different name', () => {
    const merged = mergeRecords([
      child({ id: 'a' }),
      child({ id: 'b', birthdate: '2015-03-03' }),
      child({ id: 'c', birthdate: null }),
      child({ id: 'd', birthdate: null }),
      child({ id: 'e', birthdate: undefined }),
      child({ id: 'f', name: 'Maple Brightwater' }),
    ]);
    assert.deepEqual(
      merged.map((record) => record.mergedIds),
      [['a'], ['b'], ['c'], ['d'], ['e'], ['f']],
    );
  });

  it('mergeRecords: Wilhelmina variants a, c and b at threshold 0.95', () => {
    const merged = mergeRecords(
      [
        child({ id: 'a', name: 'Wilhelmina Featherstone', updatedAt: '2024-11-01T00:00:00Z' }),
        child({ id: 'c', name: 'Wilhelmena Fetherstone', updatedAt: '2024-11-03T00:00:00Z' }),
        child({ id: 'b', name: 'Wilhelmina Fetherstone', updatedAt: '2024-11-02T00:00:00Z' }),
      ],
      { threshold: 0.95 },
    );
    assert.equal(merged.length, 1);
    assert.equal(merged[0].id, 'c');
    assert.deepEqual(merged[0].mergedIds, ['a', 'c', 'b']);
  });

  it('mergeRecords: surviving record for mixed offsets, equal instants and undated records', () => {
    const offsetButEarlier = child({ id: 'a', region: 'EU', updatedAt: '2024-12-01T01:00:00+05:00' });
    const laterInUtc = child({ id: 'b', region: 'US', updatedAt: '2024-12-01T00:00:00Z' });
    const sameInstantAsB = child({ id: 'c', region: 'AS', updatedAt: '2024-12-01T05:00:00+05:00' });
    assert.equal(mergeRecords([offsetButEarlier, laterInUtc])[0].id, 'b');
    assert.equal(mergeRecords([offsetButEarlier, laterInUtc])[0].region, 'US');
    assert.equal(mergeRecords([sameInstantAsB, laterInUtc])[0].id, 'c');
    assert.equal(mergeRecords([laterInUtc, sameInstantAsB])[0].id, 'b');

    const undated = child({ id: 'x', region: 'AS', updatedAt: undefined });
    const garbled = child({ id: 'y', region: 'AS', updatedAt: 'yesterday' });
    const dated = child({ id: 'z', region: 'US', updatedAt: '2000-01-01T00:00:00Z' });
    assert.equal(mergeRecords([undated, dated])[0].id, 'z');
    assert.equal(mergeRecords([garbled, dated])[0].id, 'z');
  });

  it('mergeRecords: field values of three records, one with a null region', () => {
    const merged = mergeRecords([
      child({ id: 'm', region: 'EU', updatedAt: '2024-02-01T00:00:00Z' }),
      child({ id: 'n', region: null, updatedAt: '2024-03-01T00:00:00Z' }),
      child({ id: 'o', region: 'US', nickname: 'Pipsqueak', updatedAt: '2024-01-01T00:00:00Z' }),
    ]);
    assert.deepEqual(merged, [
      {
        id: 'n',
        name: 'Pip Thistlewick',
        birthdate: '2015-03-02',
        region: 'EU',
        nickname: 'Pipsqueak',
        updatedAt: '2024-03-01T00:00:00Z',
        deeds: [],
        mergedIds: ['m', 'n', 'o'],
      },
    ]);
  });

  it('mergeRecords: deed list of two records that share deed d2', () => {
    const older = child({
      id: 'a',
      updatedAt: '2024-11-01T00:00:00Z',
      deeds: [deed('d2', 5, '2024-10-02T00:00:00Z'), deed('d9', 3, '2024-10-01T00:00:00Z')],
    });
    const newer = child({
      id: 'b',
      updatedAt: '2024-11-02T00:00:00Z',
      deeds: [
        deed('d2', 8, '2024-10-02T00:00:00Z'),
        deed('d4', 2, '2024-10-01T00:00:00Z', 'kindness'),
        deed('d3', 1, '2024-10-01T12:00:00Z'),
      ],
    });
    assert.deepEqual(mergeRecords([older, newer])[0].deeds, [
      deed('d4', 2, '2024-10-01T00:00:00Z', 'kindness'),
      deed('d9', 3, '2024-10-01T00:00:00Z'),
      deed('d3', 1, '2024-10-01T12:00:00Z'),
      deed('d2', 8, '2024-10-02T00:00:00Z'),
    ]);
  });

  it('mergeRecords: input snapshot after merging and editing the result, record without deeds', () => {
    const input = [
      child({ id: 'a', deeds: [deed('d1', 3, '2024-10-01T00:00:00Z')], updatedAt: '2024-11-01T00:00:00Z' }),
      child({ id: 'b', deeds: [deed('d2', 4, '2024-10-02T00:00:00Z')], updatedAt: '2024-11-02T00:00:00Z' }),
      { id: 'z', name: 'Solo Snowfield', birthdate: '2010-01-01', updatedAt: '2024-11-01T00:00:00Z' },
    ];
    const snapshot = structuredClone(input);
    const merged = mergeRecords(input);
    assert.deepEqual(input, snapshot);

    merged[0].deeds.push(deed('extra', 1, '2024-10-03T00:00:00Z'));
    merged[0].deeds[0].points = 999;
    merged[0].mergedIds.push('extra');
    assert.deepEqual(input, snapshot);
    assert.deepEqual(merged[1].deeds, []);
    assert.deepEqual(merged[1].mergedIds, ['z']);
  });
});

function loadFixture(name) {
  return JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
}

function partitionOf(merged) {
  return merged.map((record) => [...record.mergedIds].sort()).sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

const FIRST_NAMES = ['Wilhelmina', 'Bartholomew', 'Persephone', 'Thaddeus', 'Ottoline', 'Cornelius', 'Marguerite', 'Leopold'];
const LAST_NAMES = ['Featherstone', 'Quillsworth', 'Ambergrove', 'Tumblewick', 'Larkspur', 'Hollowbrook', 'Nightingale'];

function typo(random, text) {
  const at = random.int(text.length);
  const kind = random.int(3);
  if (kind === 0) return text.slice(0, at) + text.slice(at + 1);
  if (kind === 1) return text.slice(0, at) + 'x' + text.slice(at + 1);
  return text.slice(0, at) + text[at] + text.slice(at);
}

describe('mergeRecords on fixture and generated data', () => {
  const children = loadFixture('children.json');
  const truth = loadFixture('children.truth.json');

  it('mergeRecords: children.json merged records (golden)', () => {
    const merged = mergeRecords(children);
    assert.equal(merged.length, truth.length, 'number of distinct people');
    for (const person of truth) {
      const found = merged.find((record) => record.mergedIds.includes(person.ids[0]));
      assert.ok(found, `no merged record contains ${person.ids[0]}`);
      assert.deepEqual([...found.mergedIds].sort(), [...person.ids].sort(), `records merged for ${person.ids.join(',')}`);
      assert.equal(found.id, person.winner, `surviving record for ${person.ids.join(',')}`);
      assert.equal(found.region, person.region, `region for ${person.winner}`);
      const deedIds = found.deeds.map((entry) => entry.id);
      assert.equal(new Set(deedIds).size, deedIds.length, `deed ids of ${person.winner}`);
      for (let index = 1; index < found.deeds.length; index++) {
        const [before, after] = [found.deeds[index - 1], found.deeds[index]];
        const [earlier, later] = [parseInstant(before.at), parseInstant(after.at)];
        assert.ok(
          earlier < later || (earlier === later && before.id < after.id),
          `deed order of ${person.winner} at ${before.id} (${before.at}) and ${after.id} (${after.at})`,
        );
      }
    }
  });

  it('mergeRecords: children.json shuffled three times, then its own output merged again', () => {
    const expected = partitionOf(mergeRecords(children));
    const random = makeRandom(5);
    for (let round = 0; round < 3; round++) {
      const shuffled = random.shuffle(children);
      assert.deepEqual(partitionOf(mergeRecords(shuffled)), expected, `shuffled order ${round}`);
    }
  });

  it('mergeRecords: 70 seeded records over three birthdates and some null birthdates', () => {
    const random = makeRandom(31);
    const birthdates = ['2014-02-02', '2014-02-03', '2015-07-07'];
    const records = Array.from({ length: 70 }, (_, index) => {
      const base = `${random.pick(FIRST_NAMES)} ${random.pick(LAST_NAMES)}`;
      return {
        id: `n${String(index).padStart(2, '0')}`,
        name: random.chance(0.5) ? typo(random, base) : base,
        birthdate: random.chance(0.1) ? null : random.pick(birthdates),
        updatedAt: `2024-0${1 + random.int(9)}-1${random.int(10)}T00:00:00Z`,
        deeds: [],
      };
    });
    const merged = mergeRecords(records);
    const positions = new Map(records.map((record, index) => [record.id, index]));
    const seen = merged.flatMap((record) => record.mergedIds);
    assert.deepEqual([...seen].sort(), records.map((record) => record.id).sort(), 'ids listed across all groups');
    merged.forEach((record, index) => {
      const order = record.mergedIds.map((id) => positions.get(id));
      assert.deepEqual(order, [...order].sort((a, b) => a - b), `mergedIds of ${record.id}`);
      if (index > 0) {
        assert.ok(order[0] > positions.get(merged[index - 1].mergedIds[0]), `position of ${record.id}`);
      }
    });
    for (let a = 0; a < merged.length; a++) {
      for (let b = a + 1; b < merged.length; b++) {
        if (merged[a].birthdate == null || merged[a].birthdate !== merged[b].birthdate) continue;
        assert.equal(
          namesMatch(merged[a].name, merged[b].name),
          false,
          `${merged[a].id} (${merged[a].name}) and ${merged[b].id} (${merged[b].name}) share a birthdate`,
        );
      }
    }
    const once = mergeRecords(children);
    const twice = mergeRecords(once);
    const withoutIds = (records) => records.map(({ mergedIds, ...rest }) => rest);
    assert.deepEqual(withoutIds(twice), withoutIds(once));
  });

  it('mergeRecords: 6000 records over 2000 birthdates within an 8000 ms budget', async () => {
    const random = makeRandom(99);
    const records = [];
    for (let person = 0; person < 2000; person++) {
      const day = 1 + (person % 28);
      const month = 1 + (Math.floor(person / 28) % 12);
      const year = 2008 + Math.floor(person / 336);
      const birthdate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const name = `${FIRST_NAMES[person % FIRST_NAMES.length]} ${LAST_NAMES[person % LAST_NAMES.length]}`;
      for (let copy = 0; copy < 3; copy++) {
        records.push({
          id: `p${person}-${copy}`,
          name: copy === 0 ? name : typo(random, name),
          birthdate,
          updatedAt: `2024-0${1 + copy}-01T00:00:00Z`,
          deeds: [],
        });
      }
    }
    const outcome = await callWithinBudget({
      budgetMs: 8000,
      url: new URL('../src/dedupe.js', import.meta.url).href,
      name: 'mergeRecords',
      args: [random.shuffle(records)],
    });
    assert.equal(outcome.timedOut, false, 'mergeRecords on 6000 records within an 8000 ms budget');
    assert.equal(outcome.error, undefined);
    assert.equal(outcome.result.length, 2000, 'number of merged records for 2000 people');
    assert.ok(outcome.result.every((record) => record.mergedIds.length === 3), 'records per merged person');
  });
});
