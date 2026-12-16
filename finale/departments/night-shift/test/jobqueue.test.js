import assert from 'node:assert/strict';
import { test } from 'node:test';
import { backoffDelay, JobTimeoutError, runJobs } from '../src/jobqueue.js';

// A virtual clock: `sleep` is what runJobs receives, `work` stands in for a job doing something slow.
function createClock() {
  let now = 0;
  let nextId = 0;
  const timers = new Map();
  const schedule = (ms, signal) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      timers.set(id, { id, at: now + ms, resolve });
      signal?.addEventListener(
        'abort',
        () => {
          timers.delete(id);
          reject(signal.reason);
        },
        { once: true },
      );
    });
  const clock = {
    sleeps: [],
    timeouts: [],
    get now() {
      return now;
    },
    get pending() {
      return timers.size;
    },
    sleep(ms, signal) {
      (signal ? clock.timeouts : clock.sleeps).push(ms);
      return schedule(ms, signal);
    },
    work: (ms) => schedule(ms),
    async drive(promise) {
      let settled = false;
      promise.then(
        () => (settled = true),
        () => (settled = true),
      );
      while (!settled) {
        await new Promise((resolve) => setImmediate(resolve));
        if (settled) break;
        const next = [...timers.values()].sort((a, b) => a.at - b.at || a.id - b.id)[0];
        assert.ok(next, 'pending timers while runJobs is unfinished');
        now = Math.max(now, next.at);
        timers.delete(next.id);
        next.resolve();
      }
      return promise;
    },
  };
  return clock;
}

test('runJobs: three jobs of different durations with concurrency 3', async () => {
  const clock = createClock();
  const job = (name, ms) => async () => {
    await clock.work(ms);
    return name;
  };
  const outcomes = await clock.drive(
    runJobs([job('a', 30), job('b', 10), job('c', 20)], { concurrency: 3, sleep: clock.sleep }),
  );
  assert.deepEqual(outcomes, [
    { status: 'fulfilled', value: 'a', attempts: 1 },
    { status: 'fulfilled', value: 'b', attempts: 1 },
    { status: 'fulfilled', value: 'c', attempts: 1 },
  ]);
  assert.equal(clock.now, 30);
});

test('runJobs: synchronous and asynchronous values and errors', async () => {
  const clock = createClock();
  const asyncBoom = new Error('async boom');
  const syncBoom = new Error('sync boom');
  const outcomes = await clock.drive(
    runJobs(
      [
        () => 'plain value',
        async () => {
          throw asyncBoom;
        },
        () => {
          throw syncBoom;
        },
        async () => 42,
      ],
      { concurrency: 2, sleep: clock.sleep },
    ),
  );
  assert.deepEqual(outcomes, [
    { status: 'fulfilled', value: 'plain value', attempts: 1 },
    { status: 'rejected', error: asyncBoom, attempts: 1 },
    { status: 'rejected', error: syncBoom, attempts: 1 },
    { status: 'fulfilled', value: 42, attempts: 1 },
  ]);
  assert.equal(outcomes[1].error, asyncBoom);
});

test('runJobs: concurrency 2 with four jobs and concurrency 3 with seven jobs', async () => {
  const clock = createClock();
  const starts = [];
  let running = 0;
  let peak = 0;
  const job = (name, ms) => async () => {
    starts.push([name, clock.now]);
    running += 1;
    peak = Math.max(peak, running);
    await clock.work(ms);
    running -= 1;
    return name;
  };
  await clock.drive(runJobs([job('a', 30), job('b', 10), job('c', 10), job('d', 10)], { concurrency: 2, sleep: clock.sleep }));
  assert.deepEqual(starts, [
    ['a', 0],
    ['b', 0],
    ['c', 10],
    ['d', 20],
  ]);
  assert.equal(peak, 2);
  assert.equal(clock.now, 30);

  const second = createClock();
  const sevenJobs = Array.from({ length: 7 }, () => async () => {
    running += 1;
    peak = Math.max(peak, running);
    await second.work(10);
    running -= 1;
  });
  peak = 0;
  await second.drive(runJobs(sevenJobs, { concurrency: 3, sleep: second.sleep }));
  assert.equal(peak, 3);
  assert.equal(second.now, 30);
});

test('runJobs: concurrency 1 with a retrying job followed by a second job', async () => {
  const clock = createClock();
  const log = [];
  let calls = 0;
  const flaky = async () => {
    calls += 1;
    log.push(`a${calls}@${clock.now}`);
    if (calls === 1) throw new Error('flaky');
    return 'a';
  };
  const other = async () => {
    log.push(`b@${clock.now}`);
    return 'b';
  };
  const outcomes = await clock.drive(
    runJobs([flaky, other], { concurrency: 1, retries: 1, backoffMs: 50, sleep: clock.sleep }),
  );
  assert.deepEqual(log, ['a1@0', 'a2@50', 'b@50']);
  assert.deepEqual(
    outcomes.map((outcome) => outcome.status),
    ['fulfilled', 'fulfilled'],
  );
});

test('runJobs: attempt numbers and attempt counts with retries 0 and 2', async () => {
  const clock = createClock();
  const seen = [];
  const flaky = (attempt) => {
    seen.push(attempt);
    if (attempt < 3) throw new Error(`fail ${attempt}`);
    return `ok on ${attempt}`;
  };
  const [recovered] = await clock.drive(runJobs([flaky], { retries: 2, sleep: clock.sleep }));
  assert.deepEqual(recovered, { status: 'fulfilled', value: 'ok on 3', attempts: 3 });
  assert.deepEqual(seen, [1, 2, 3]);

  const errors = [];
  const hopeless = (attempt) => {
    const error = new Error(`fail ${attempt}`);
    errors.push(error);
    throw error;
  };
  const [failed] = await clock.drive(runJobs([hopeless], { retries: 2, sleep: clock.sleep }));
  assert.equal(failed.status, 'rejected');
  assert.equal(failed.attempts, 3);
  assert.equal(errors.length, 3);
  assert.equal(failed.error, errors[2]);

  errors.length = 0;
  const [once] = await clock.drive(runJobs([hopeless], { sleep: clock.sleep }));
  assert.equal(once.attempts, 1);
  assert.equal(errors.length, 1);
});

test('runJobs: backoff sleeps with default and custom options', async () => {
  const clock = createClock();
  const fail = () => {
    throw new Error('nope');
  };
  await clock.drive(runJobs([fail], { retries: 3, sleep: clock.sleep }));
  assert.deepEqual(clock.sleeps, [100, 200, 400]);
  assert.equal(clock.now, 700);

  const custom = createClock();
  await custom.drive(runJobs([fail], { retries: 2, backoffMs: 10, backoffFactor: 3, sleep: custom.sleep }));
  assert.deepEqual(custom.sleeps, [10, 30]);

  const calm = createClock();
  await calm.drive(runJobs([() => 'fine'], { retries: 3, sleep: calm.sleep }));
  assert.deepEqual(calm.sleeps, []);
});

test('backoffDelay: defaults, a custom factor, maxBackoffMs and invalid retry numbers', () => {
  assert.deepEqual([1, 2, 3].map((retry) => backoffDelay(retry)), [100, 200, 400]);
  assert.deepEqual([1, 2, 3].map((retry) => backoffDelay(retry, { backoffMs: 10, backoffFactor: 3 })), [10, 30, 90]);
  const capped = { backoffMs: 100, backoffFactor: 2, maxBackoffMs: 500 };
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((retry) => backoffDelay(retry, capped)), [100, 200, 400, 500, 500, 500]);
  assert.equal(backoffDelay(1, { backoffMs: 800, maxBackoffMs: 500 }), 500);
  assert.equal(backoffDelay(30), 30_000);
  assert.throws(() => backoffDelay(0), RangeError);
  assert.throws(() => backoffDelay(1.5), RangeError);
});

test('runJobs: retries 4 with backoffMs 100 and maxBackoffMs 250', async () => {
  const clock = createClock();
  const fail = () => {
    throw new Error('nope');
  };
  await clock.drive(runJobs([fail], { retries: 4, backoffMs: 100, maxBackoffMs: 250, sleep: clock.sleep }));
  assert.deepEqual(clock.sleeps, [100, 200, 250, 250]);
});

test('runJobs: timeoutMs 100 with a job that hangs once and a job that hangs always', async () => {
  const clock = createClock();
  const hangsOnce = (attempt) => (attempt === 1 ? clock.work(500) : 'recovered');
  const hangsAlways = () => clock.work(500);
  const [recovered, doomed] = await clock.drive(
    runJobs([hangsOnce, hangsAlways], { concurrency: 2, retries: 1, timeoutMs: 100, sleep: clock.sleep }),
  );
  assert.deepEqual(recovered, { status: 'fulfilled', value: 'recovered', attempts: 2 });
  assert.equal(doomed.status, 'rejected');
  assert.equal(doomed.attempts, 2);
  assert.ok(doomed.error instanceof JobTimeoutError);
  assert.equal(doomed.error.name, 'JobTimeoutError');
  assert.equal(doomed.error.timeoutMs, 100);
  assert.equal(doomed.error.message, 'job timed out after 100ms');
  assert.equal(clock.now, 300);
  assert.deepEqual(clock.sleeps, [100, 100]);
});

test('runJobs: timeoutMs 1000 with three successful jobs', async () => {
  const clock = createClock();
  const outcomes = await clock.drive(
    runJobs([() => 'a', async () => 'b', () => clock.work(40).then(() => 'c')], {
      concurrency: 3,
      timeoutMs: 1000,
      sleep: clock.sleep,
    }),
  );
  assert.deepEqual(
    outcomes.map((outcome) => outcome.value),
    ['a', 'b', 'c'],
  );
  assert.deepEqual(clock.timeouts, [1000, 1000, 1000]);
  assert.equal(clock.pending, 0);
});

test('runJobs: timeoutMs 1000 with a failing job and retries 1', async () => {
  const clock = createClock();
  const alwaysFails = () => {
    throw new Error('nope');
  };
  const outcomes = await clock.drive(
    runJobs([alwaysFails, async () => 'fine'], {
      concurrency: 2,
      retries: 1,
      backoffMs: 10,
      timeoutMs: 1000,
      sleep: clock.sleep,
    }),
  );
  assert.deepEqual(
    outcomes.map((outcome) => [outcome.status, outcome.attempts]),
    [
      ['rejected', 2],
      ['fulfilled', 1],
    ],
  );
  assert.deepEqual(clock.timeouts, [1000, 1000, 1000]);
  assert.equal(clock.pending, 0);
});

test('runJobs: invalid arguments, an empty job list and unlimited concurrency', async () => {
  assert.deepEqual(await runJobs([]), []);
  await assert.rejects(runJobs('nope'), TypeError);
  await assert.rejects(runJobs([() => 1, 'not a function']), TypeError);
  const badOptions = [
    { concurrency: 0 },
    { concurrency: -1 },
    { concurrency: 1.5 },
    { concurrency: Number.NaN },
    { retries: -1 },
    { retries: 1.5 },
    { timeoutMs: 0 },
    { timeoutMs: -5 },
    { timeoutMs: Number.POSITIVE_INFINITY },
  ];
  for (const options of badOptions) {
    await assert.rejects(runJobs([() => 1], options), RangeError, JSON.stringify(options));
  }
  const unlimited = await runJobs([() => 1, () => 2], { concurrency: Infinity });
  assert.deepEqual(
    unlimited.map((outcome) => outcome.value),
    [1, 2],
  );
});

test('runJobs: 8 random workloads with concurrency, retries and timeouts', async () => {
  let state = 424242;
  const rng = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let round = 0; round < 8; round += 1) {
    const clock = createClock();
    const concurrency = 1 + Math.floor(rng() * 5);
    const retries = Math.floor(rng() * 3);
    const timeoutMs = 51;
    const plans = Array.from({ length: 25 }, () =>
      Array.from({ length: retries + 1 }, () => {
        const ms = 1 + Math.floor(rng() * (round < 4 ? 49 : 90));
        return { kind: rng() < 0.4 ? 'fail' : 'ok', ms: ms === timeoutMs ? ms + 1 : ms };
      }),
    );
    let running = 0;
    let peak = 0;
    const calls = plans.map(() => 0);
    const tasks = plans.map((plan, index) => async (attempt) => {
      assert.equal(attempt, ++calls[index], 'attempt number of job ' + index);
      running += 1;
      peak = Math.max(peak, running);
      try {
        await clock.work(plan[attempt - 1].ms);
        if (plan[attempt - 1].kind === 'fail') throw new Error('job ' + index + ' attempt ' + attempt);
        return index;
      } finally {
        running -= 1;
      }
    });
    const outcomes = await clock.drive(runJobs(tasks, { concurrency, retries, timeoutMs, backoffMs: 5, sleep: clock.sleep }));
    const label = 'round ' + round + ' (concurrency ' + concurrency + ', retries ' + retries + ')';
    // A timed-out attempt keeps running in the background, so only rounds without timeouts can be measured this way.
    if (round < 4) assert.ok(peak <= concurrency, 'peak concurrency ' + peak + ', ' + label);
    if (round < 4) assert.equal(clock.pending, 0, 'pending timers, ' + label);
    plans.forEach((plan, index) => {
      const good = plan.findIndex(({ kind, ms }) => kind === 'ok' && ms <= timeoutMs);
      const outcome = outcomes[index];
      if (good >= 0) {
        assert.deepEqual(outcome, { status: 'fulfilled', value: index, attempts: good + 1 }, 'job ' + index + ', ' + label);
      } else {
        assert.equal(outcome.status, 'rejected', 'job ' + index + ', ' + label);
        assert.equal(outcome.attempts, retries + 1, 'job ' + index + ', ' + label);
        const last = plan[retries];
        assert.equal(outcome.error instanceof JobTimeoutError, last.ms > timeoutMs, 'error of job ' + index + ', ' + label);
      }
    });
  }
});
