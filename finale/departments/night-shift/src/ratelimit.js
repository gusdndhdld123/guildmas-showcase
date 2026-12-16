const MILLI = 1000;

function ceilDiv(numerator, denominator) {
  return Math.ceil(numerator / denominator);
}

function checkCount(count, capacity) {
  if (!Number.isInteger(count) || count < 1 || count > capacity) {
    throw new RangeError(`count must be an integer from 1 to the capacity (${capacity}): ${count}`);
  }
}

/**
 * @typedef {object} TokenBucket
 * @property {(count?: number) => boolean} tryTake Takes `count` tokens (default 1) if that many are
 *   available and returns true; otherwise takes nothing and returns false.
 * @property {() => number} available Whole tokens available now.
 * @property {(count?: number) => number} waitMs Smallest whole number of milliseconds after which
 *   `count` tokens (default 1) will be available if nothing else is taken; 0 if they are already.
 */

/**
 * A token bucket on an injected clock. The bucket starts full and gains `refillPerSecond` tokens per
 * second continuously (fractions of a token accumulate), up to `capacity`.
 *
 * @param {{ capacity: number, refillPerSecond: number, now: () => number }} options `capacity` and
 *   `refillPerSecond` are positive integers; `now` returns the current time in ms and never goes back.
 * @returns {TokenBucket}
 * @throws {RangeError} For invalid `capacity` or `refillPerSecond`; the methods throw `RangeError` when
 *   `count` is not an integer from 1 to `capacity`.
 */
export function createTokenBucket({ capacity, refillPerSecond, now }) {
  for (const [name, value] of [['capacity', capacity], ['refillPerSecond', refillPerSecond]]) {
    if (!Number.isInteger(value) || value < 1) throw new RangeError(`${name} must be a positive integer: ${value}`);
  }
  const limit = capacity * MILLI;
  let milliTokens = limit;
  let updatedAt = now();

  const refill = () => {
    const current = now();
    if (current > updatedAt) {
      milliTokens = Math.min(limit, milliTokens + (current - updatedAt) * refillPerSecond);
      updatedAt = current;
    }
  };

  return {
    tryTake(count = 1) {
      checkCount(count, capacity);
      refill();
      if (milliTokens < count * MILLI) return false;
      milliTokens -= count * MILLI;
      return true;
    },
    available() {
      refill();
      return Math.floor(milliTokens / MILLI);
    },
    waitMs(count = 1) {
      checkCount(count, capacity);
      refill();
      return Math.max(0, ceilDiv(count * MILLI - milliTokens, refillPerSecond));
    },
  };
}

/**
 * The whole seconds a client should be told to wait (an HTTP `Retry-After` value).
 *
 * @param {TokenBucket} bucket
 * @param {number} [count] Tokens wanted, default 1.
 * @returns {number} `waitMs(count)` in seconds, rounded up; 0 if no wait is needed.
 */
export function retryAfterSeconds(bucket, count = 1) {
  return ceilDiv(bucket.waitMs(count), MILLI);
}

/**
 * Simulates first-come first-served admission through a token bucket that starts full.
 *
 * Requests are served in order of `at` (ties by position in the array). A request is admitted at
 * the first instant, not before its arrival and not before the previous request was admitted, at
 * which the bucket holds `cost` tokens; those are then taken.
 *
 * @param {Array<{ at: number, cost?: number }>} requests Arrival time in ms and tokens needed
 *   (an integer from 1 to `capacity`, default 1). Not modified.
 * @param {{ capacity: number, refillPerSecond: number }} bucket Bucket parameters as for `createTokenBucket`.
 * @returns {number[]} Admission instants in ms, one per request, in the order of `requests`.
 * @throws {RangeError} For invalid bucket parameters or a `cost` that can never be served.
 */
export function planAdmissions(requests, { capacity, refillPerSecond }) {
  for (const [name, value] of [['capacity', capacity], ['refillPerSecond', refillPerSecond]]) {
    if (!Number.isInteger(value) || value < 1) throw new RangeError(`${name} must be a positive integer: ${value}`);
  }
  const costs = requests.map(({ cost = 1 }) => {
    checkCount(cost, capacity);
    return cost;
  });
  const order = requests.map((_, index) => index).sort((a, b) => requests[a].at - requests[b].at || a - b);
  const admitted = new Array(requests.length);
  const limit = capacity * MILLI;
  let milliTokens = limit;
  let time = order.length > 0 ? requests[order[0]].at : 0;
  for (const index of order) {
    const target = Math.max(time, requests[index].at);
    milliTokens = Math.min(limit, milliTokens + (target - time) * refillPerSecond);
    time = target;
    const needed = costs[index] * MILLI;
    if (milliTokens < needed) {
      const wait = ceilDiv(needed - milliTokens, refillPerSecond);
      milliTokens = Math.min(limit, milliTokens + wait * refillPerSecond);
      time += wait;
    }
    milliTokens -= needed;
    admitted[index] = time;
  }
  return admitted;
}
