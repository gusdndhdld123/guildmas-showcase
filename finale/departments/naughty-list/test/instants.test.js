import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseInstant } from '../src/instants.js';

describe('parseInstant', () => {
  it('parseInstant: date without a time', () => {
    assert.equal(parseInstant('2024-12-24'), Date.UTC(2024, 11, 24));
    assert.equal(parseInstant('2000-01-01'), 946684800000);
  });

  it('parseInstant: date-times with Z, with and without seconds and fractions of a second', () => {
    assert.equal(parseInstant('2024-12-24T18:30Z'), Date.UTC(2024, 11, 24, 18, 30));
    assert.equal(parseInstant('2024-12-24T18:30:15Z'), Date.UTC(2024, 11, 24, 18, 30, 15));
    assert.equal(parseInstant('2024-12-24T18:30:15.250Z'), Date.UTC(2024, 11, 24, 18, 30, 15, 250));
    assert.equal(parseInstant('2024-12-24T18:30:15.5Z'), Date.UTC(2024, 11, 24, 18, 30, 15, 500));
    assert.equal(parseInstant('2024-12-24T18:30:15.2509Z'), Date.UTC(2024, 11, 24, 18, 30, 15, 250), 'fraction .2509');
  });

  it('parseInstant: date-times with +05:30, +05:45, -08:00, +00:00 and -01:00 offsets', () => {
    assert.equal(parseInstant('2024-12-24T18:30:00+05:30'), Date.UTC(2024, 11, 24, 13, 0), '+05:30');
    assert.equal(parseInstant('2024-12-24T06:45:00+05:45'), Date.UTC(2024, 11, 24, 1, 0), '+05:45');
    assert.equal(parseInstant('2024-12-24T10:00:00-08:00'), Date.UTC(2024, 11, 24, 18, 0), '-08:00');
    assert.equal(parseInstant('2024-12-24T10:00:00+00:00'), parseInstant('2024-12-24T10:00:00Z'), '+00:00 against Z');
    assert.equal(parseInstant('2024-12-24T23:30:00-01:00'), Date.UTC(2024, 11, 25, 0, 30), '23:30-01:00 on the next day');
  });

  it('parseInstant: date-times without an offset in winter and summer', () => {
    assert.equal(parseInstant('2024-12-24T18:30:00'), Date.UTC(2024, 11, 24, 18, 30));
    assert.equal(parseInstant('2024-07-04T12:00'), Date.UTC(2024, 6, 4, 12, 0), 'July date without an offset');
  });

  it('parseInstant: malformed text such as an empty string, yesterday and 24/12/2024', () => {
    for (const text of ['', 'yesterday', '2024-12', '24/12/2024', 'December 24, 2024', '2024-12-24 18:30', '2024-12-24T', '12:30', 'n/a']) {
      assert.ok(Number.isNaN(parseInstant(text)), 'expected NaN for ' + JSON.stringify(text));
    }
  });

  it('parseInstant: February 30, month 13, hour 24, minute 60 and offset +24:00', () => {
    const impossible = ['2024-02-30', '2023-02-29', '1900-02-29', '2024-04-31', '2024-13-01', '2024-00-10', '2024-12-00', '2024-12-24T24:00:00', '2024-12-24T10:60:00', '2024-12-24T10:00:60', '2024-12-24T10:00:00+24:00', '2024-12-24T10:00:00+05:60'];
    for (const text of impossible) {
      assert.ok(Number.isNaN(parseInstant(text)), 'expected NaN for ' + text);
    }
    assert.equal(parseInstant('2024-02-29'), Date.UTC(2024, 1, 29), '2024-02-29');
    assert.equal(parseInstant('2000-02-29'), Date.UTC(2000, 1, 29), '2000-02-29');
  });

  it('parseInstant: null, numbers, Date objects, arrays and a padded string', () => {
    for (const value of [null, undefined, 20241224, new Date(0), {}, ['2024-12-24']]) {
      assert.ok(Number.isNaN(parseInstant(value)), 'expected NaN for ' + String(value));
    }
    assert.equal(parseInstant(' 2024-12-24T00:00:00Z\n'), Date.UTC(2024, 11, 24));
  });

  it('parseInstant: 01:00+05:00 and 00:00Z on the same date', () => {
    const lateInTheEast = parseInstant('2024-12-01T01:00:00+05:00');
    const earlyInUtc = parseInstant('2024-12-01T00:00:00Z');
    assert.ok(lateInTheEast < earlyInUtc, 'ordering of 01:00+05:00 and 00:00Z');
    assert.equal(earlyInUtc - lateInTheEast, 4 * 3_600_000);
  });
});
