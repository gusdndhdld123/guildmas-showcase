import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createTokenBucket, planAdmissions, retryAfterSeconds } from '../src/ratelimit.js';

function createClock(start = 0) {
  let now = start;
  return {
    now: () => now,
    tick(ms) {
      now += ms;
    },
  };
}

function createRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('createTokenBucket: capacity 3 refilling 1 token per second, taking 1, 2 and 3 tokens', () => {
  const clock = createClock(1_700_000_000_000);
  const bucket = createTokenBucket({ capacity: 3, refillPerSecond: 1, now: clock.now });
  assert.equal(bucket.available(), 3);
  assert.deepEqual([bucket.tryTake(), bucket.tryTake(), bucket.tryTake(), bucket.tryTake()], [true, true, true, false]);
  assert.equal(bucket.available(), 0);
  clock.tick(999);
  assert.equal(bucket.tryTake(), false, 'tryTake after 999 ms');
  clock.tick(1);
  assert.equal(bucket.tryTake(), true);
  clock.tick(2000);
  assert.equal(bucket.tryTake(3), false, 'tryTake(3) after 2999 ms');
  assert.equal(bucket.available(), 2, 'available() after tryTake(3)');
  assert.equal(bucket.tryTake(2), true);
  clock.tick(3_600_000);
  assert.equal(bucket.available(), 3, 'available() after one hour');
  assert.equal(bucket.tryTake(3), true);
  assert.equal(bucket.tryTake(1), false);
});

test('createTokenBucket: capacity 2 refilling 1 token per second, polled every 400 ms', () => {
  const clock = createClock();
  const bucket = createTokenBucket({ capacity: 2, refillPerSecond: 1, now: clock.now });
  assert.equal(bucket.tryTake(2), true);
  const seen = [];
  for (let i = 0; i < 3; i += 1) {
    clock.tick(400);
    seen.push(bucket.available());
  }
  assert.deepEqual(seen, [0, 0, 1], 'available() after 400, 800 and 1200 ms');
  assert.equal(bucket.waitMs(2), 800);
  clock.tick(800);
  assert.equal(bucket.tryTake(2), true);
});

test('waitMs: capacity 5 at 3 tokens per second and capacity 4 at 2 tokens per second', () => {
  const clock = createClock();
  const slow = createTokenBucket({ capacity: 5, refillPerSecond: 3, now: clock.now });
  assert.equal(slow.waitMs(1), 0);
  assert.equal(slow.tryTake(5), true);
  assert.equal(slow.waitMs(1), 334, 'waitMs(1) at 3 tokens per second');
  assert.equal(slow.waitMs(2), 667);
  assert.equal(slow.waitMs(5), 1667);

  const even = createTokenBucket({ capacity: 4, refillPerSecond: 2, now: clock.now });
  assert.equal(even.tryTake(4), true);
  assert.equal(even.waitMs(1), 500);
  assert.equal(even.waitMs(4), 2000);
  clock.tick(500);
  assert.equal(even.waitMs(1), 0, 'waitMs(1) after 500 ms');
  assert.equal(even.waitMs(2), 500);
});

test('retryAfterSeconds: capacity 10 at 1 token per second and capacity 1 at 2 tokens per second', () => {
  const clock = createClock();
  const bucket = createTokenBucket({ capacity: 10, refillPerSecond: 1, now: clock.now });
  assert.equal(retryAfterSeconds(bucket), 0);
  assert.equal(bucket.tryTake(10), true);
  assert.equal(retryAfterSeconds(bucket, 1), 1);
  assert.equal(retryAfterSeconds(bucket, 4), 4, 'retryAfterSeconds(bucket, 4)');
  clock.tick(500);
  assert.equal(retryAfterSeconds(bucket, 3), 3, 'retryAfterSeconds(bucket, 3) after 500 ms');
  clock.tick(500);
  assert.equal(retryAfterSeconds(bucket, 1), 0);
  const fast = createTokenBucket({ capacity: 1, refillPerSecond: 2, now: clock.now });
  fast.tryTake();
  assert.equal(retryAfterSeconds(fast), 1, 'retryAfterSeconds at 2 tokens per second');
});

test('createTokenBucket: invalid parameters and counts throw RangeError', () => {
  const clock = createClock();
  for (const options of [{ capacity: 0, refillPerSecond: 1 }, { capacity: 1.5, refillPerSecond: 1 }, { capacity: 2, refillPerSecond: 0 }, { capacity: 2, refillPerSecond: -1 }]) {
    assert.throws(() => createTokenBucket({ ...options, now: clock.now }), RangeError, JSON.stringify(options));
  }
  const bucket = createTokenBucket({ capacity: 2, refillPerSecond: 1, now: clock.now });
  for (const count of [0, -1, 3, 1.5, Number.NaN]) {
    assert.throws(() => bucket.tryTake(count), RangeError, 'tryTake ' + count);
    assert.throws(() => bucket.waitMs(count), RangeError, 'waitMs ' + count);
  }
  assert.throws(() => planAdmissions([{ at: 0, cost: 3 }], { capacity: 2, refillPerSecond: 1 }), RangeError);
  assert.throws(() => planAdmissions([], { capacity: 0, refillPerSecond: 1 }), RangeError);
});

test('planAdmissions: capacity 2 refilling 1 token per second', () => {
  const bucket = { capacity: 2, refillPerSecond: 1 };
  assert.deepEqual(planAdmissions([{ at: 0 }, { at: 0 }, { at: 0 }, { at: 0 }], bucket), [0, 0, 1000, 2000]);
  assert.deepEqual(planAdmissions([{ at: 0 }, { at: 0 }, { at: 100_000 }, { at: 100_000 }, { at: 100_000 }], bucket), [
    0, 0, 100_000, 100_000, 101_000,
  ]);
  assert.deepEqual(planAdmissions([], bucket), []);
});

test('planAdmissions: requests out of order, costs above 1 and an unmodified input', () => {
  const requests = [{ at: 500 }, { at: 0 }, { at: 0 }];
  assert.deepEqual(planAdmissions(requests, { capacity: 1, refillPerSecond: 1 }), [2000, 0, 1000]);
  assert.deepEqual(requests, [{ at: 500 }, { at: 0 }, { at: 0 }], 'requests after planAdmissions');
  assert.deepEqual(planAdmissions([{ at: 0, cost: 5 }, { at: 0, cost: 3 }, { at: 0 }], { capacity: 5, refillPerSecond: 2 }), [0, 1500, 2000]);
  const admitted = planAdmissions(
    [{ at: 0, cost: 4 }, { at: 0, cost: 4 }, { at: 0, cost: 1 }, { at: 10, cost: 1 }],
    { capacity: 4, refillPerSecond: 4 },
  );
  assert.deepEqual(admitted, [0, 1000, 1250, 1500]);
});

test('planAdmissions: capacity 2 refilling 3 tokens per second with six requests at time 0', () => {
  const requests = Array.from({ length: 6 }, () => ({ at: 0 }));
  assert.deepEqual(planAdmissions(requests, { capacity: 2, refillPerSecond: 3 }), [0, 0, 334, 667, 1000, 1334]);
});

test('planAdmissions: 4 random buckets with 120 requests each', () => {
  const rng = createRng(4242);
  for (const [capacity, refillPerSecond] of [[1, 1], [5, 2], [10, 7], [3, 50]]) {
    let at = 0;
    const requests = Array.from({ length: 120 }, () => {
      at += Math.floor(rng() * rng() * 1500);
      return { at, cost: 1 + Math.floor(rng() * capacity) };
    });
    const admitted = planAdmissions(requests, { capacity, refillPerSecond });
    const label = 'capacity ' + capacity + ', refill ' + refillPerSecond;
    for (let i = 0; i < requests.length; i += 1) {
      assert.ok(admitted[i] >= requests[i].at, 'request ' + i + ' arriving at ' + requests[i].at + ' admitted at ' + admitted[i] + ', ' + label);
      if (i > 0) assert.ok(admitted[i] >= admitted[i - 1], 'request ' + i + ' admitted at ' + admitted[i] + ' after ' + admitted[i - 1] + ', ' + label);
    }
    for (let i = 0; i < requests.length; i += 1) {
      let spent = 0;
      for (let j = i; j < requests.length; j += 1) {
        spent += requests[j].cost;
        const allowed = capacity + (refillPerSecond * (admitted[j] - admitted[i])) / 1000;
        assert.ok(spent <= allowed + 1e-9, 'requests ' + i + ' to ' + j + ': ' + spent + ' tokens against ' + allowed + ', ' + label);
      }
    }
    const clock = createClock(requests[0].at);
    const replay = createTokenBucket({ capacity, refillPerSecond, now: clock.now });
    let previous = requests[0].at;
    for (let i = 0; i < requests.length; i += 1) {
      const earliest = Math.max(previous, requests[i].at);
      if (admitted[i] > earliest) {
        clock.tick(admitted[i] - 1 - clock.now());
        assert.equal(replay.tryTake(requests[i].cost), false, 'tryTake for request ' + i + ' one millisecond before its admission, ' + label);
      }
      clock.tick(admitted[i] - clock.now());
      assert.equal(replay.tryTake(requests[i].cost), true, 'tryTake for request ' + i + ' at its admission, ' + label);
      previous = admitted[i];
    }
  }
});

test('planAdmissions: a burst of 300 requests, capacity 20, 8 tokens per second (golden)', () => {
  const { bucket, requests, admitted } = JSON.parse(readFileSync(new URL('./fixtures/ratelimit-burst.json', import.meta.url), 'utf8'));
  assert.deepEqual(planAdmissions(requests, bucket), admitted);
});
