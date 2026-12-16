const DEFAULTS = { concurrency: 1, retries: 0, backoffMs: 100, backoffFactor: 2, maxBackoffMs: 30_000 };

/** Rejection reason of an attempt that exceeded `timeoutMs`. */
export class JobTimeoutError extends Error {
  /** @param {number} timeoutMs The limit that was exceeded. */
  constructor(timeoutMs) {
    super(`job timed out after ${timeoutMs}ms`);
    this.name = 'JobTimeoutError';
    this.timeoutMs = timeoutMs;
  }
}

function defaultSleep(ms, signal) {
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function createLimiter(limit) {
  let active = 0;
  const waiting = [];
  const release = () => {
    const next = waiting.shift();
    if (next) next();
    else active -= 1;
  };
  return async (job) => {
    if (active >= limit) await new Promise((resolve) => waiting.push(resolve));
    else active += 1;
    try {
      return await job();
    } finally {
      release();
    }
  };
}

function resolveOptions(options) {
  const {
    concurrency = DEFAULTS.concurrency,
    retries = DEFAULTS.retries,
    backoffMs = DEFAULTS.backoffMs,
    backoffFactor = DEFAULTS.backoffFactor,
    maxBackoffMs = DEFAULTS.maxBackoffMs,
    timeoutMs,
    sleep = defaultSleep,
  } = options;
  if (concurrency !== Infinity && !(Number.isInteger(concurrency) && concurrency >= 1)) {
    throw new RangeError('concurrency must be a positive integer or Infinity');
  }
  if (!Number.isInteger(retries) || retries < 0) throw new RangeError('retries must be a non-negative integer');
  if (timeoutMs !== undefined && !(Number.isFinite(timeoutMs) && timeoutMs > 0)) {
    throw new RangeError('timeoutMs must be a positive finite number');
  }
  for (const [name, value] of [['backoffMs', backoffMs], ['backoffFactor', backoffFactor], ['maxBackoffMs', maxBackoffMs]]) {
    if (typeof value !== 'number' || Number.isNaN(value) || value < 0) throw new RangeError(`${name} must be a non-negative number`);
  }
  if (typeof sleep !== 'function') throw new TypeError('sleep must be a function');
  return { concurrency, retries, backoffMs, backoffFactor, maxBackoffMs, timeoutMs, sleep };
}

async function runAttempt(task, attempt, { timeoutMs, sleep }) {
  if (timeoutMs === undefined) return task(attempt);
  const timer = new AbortController();
  const expired = sleep(timeoutMs, timer.signal).then(() => {
    throw new JobTimeoutError(timeoutMs);
  });
  try {
    return await Promise.race([(async () => task(attempt))(), expired]);
  } finally {
    timer.abort();
  }
}

async function runJob(task, config) {
  let attempts = 0;
  for (;;) {
    attempts += 1;
    try {
      return { status: 'fulfilled', value: await runAttempt(task, attempts, config), attempts };
    } catch (error) {
      if (attempts > config.retries) return { status: 'rejected', error, attempts };
    }
    await config.sleep(backoffDelay(attempts, config));
  }
}

/**
 * Delay before a retry: `backoffMs * backoffFactor ** (retry - 1)`, never more than `maxBackoffMs`.
 *
 * @param {number} retry Which retry this wait precedes, counting from 1.
 * @param {{ backoffMs?: number, backoffFactor?: number, maxBackoffMs?: number }} [options]
 *   Defaults: 100, 2 and 30000.
 * @returns {number} Milliseconds, not rounded.
 * @throws {RangeError} If `retry` is not an integer of at least 1.
 */
export function backoffDelay(
  retry,
  {
    backoffMs = DEFAULTS.backoffMs,
    backoffFactor = DEFAULTS.backoffFactor,
    maxBackoffMs = DEFAULTS.maxBackoffMs,
  } = {},
) {
  if (!Number.isInteger(retry) || retry < 1) throw new RangeError('retry must be an integer of at least 1');
  return Math.min(maxBackoffMs, backoffMs * backoffFactor ** (retry - 1));
}

/**
 * @typedef {{ status: 'fulfilled', value: unknown, attempts: number }
 *   | { status: 'rejected', error: unknown, attempts: number }} JobOutcome
 */

/**
 * Runs async jobs with a concurrency limit, retries with capped exponential backoff and
 * per-attempt timeouts.
 *
 * @param {Array<(attempt: number) => unknown>} tasks Functions called with the 1-based attempt
 *   number; they may return a value or a promise, or throw.
 * @param {object} [options]
 * @param {number} [options.concurrency=1] Most jobs in progress at once; a positive integer or Infinity.
 * @param {number} [options.retries=0] Extra attempts after a failed first one; a non-negative integer.
 * @param {number} [options.backoffMs=100] See `backoffDelay`.
 * @param {number} [options.backoffFactor=2] See `backoffDelay`.
 * @param {number} [options.maxBackoffMs=30000] See `backoffDelay`.
 * @param {number} [options.timeoutMs] Per-attempt limit, a positive finite number; none by default.
 * @param {(ms: number, signal?: AbortSignal) => Promise<void>} [options.sleep] Timer used for backoff
 *   waits (`sleep(ms)`) and attempt timeouts (`sleep(ms, signal)`); aborting the signal must reject
 *   the promise. Defaults to one built on `setTimeout`.
 * @returns {Promise<JobOutcome[]>} One outcome per task, in the order of `tasks`. A failing job never
 *   makes the promise reject.
 * @throws {TypeError} (as a rejection) If `tasks` is not an array of functions or `sleep` is not a function.
 * @throws {RangeError} (as a rejection) If an option is out of range.
 */
export async function runJobs(tasks, options = {}) {
  if (!Array.isArray(tasks) || !tasks.every((task) => typeof task === 'function')) {
    throw new TypeError('tasks must be an array of functions');
  }
  const config = resolveOptions(options);
  const limit = createLimiter(config.concurrency);
  return Promise.all(tasks.map((task) => limit(() => runJob(task, config))));
}
