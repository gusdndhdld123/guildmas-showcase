const COMBINING_MARKS = /\p{M}/gu;
const DASHES_AND_UNDERSCORES = /[\p{Pd}_]/gu;
const NON_NAME_CHARACTERS = /[^\p{L}\p{N}\s]/gu;
const WHITESPACE_RUNS = /\s+/g;

/** Similarity at or above which two names are considered the same person. */
export const DEFAULT_THRESHOLD = 0.85;

/**
 * Reduces a name to a canonical comparison form: accents removed, case folded,
 * punctuation dropped and whitespace collapsed.
 *
 * @param {string} name
 * @returns {string}
 * @throws {TypeError} when `name` is not a string
 */
export function normalizeName(name) {
  if (typeof name !== 'string') {
    throw new TypeError('name must be a string');
  }
  return name
    .normalize('NFKD')
    .replace(COMBINING_MARKS, '')
    .toLowerCase()
    .replaceAll('ß', 'ss')
    .replace(DASHES_AND_UNDERSCORES, ' ')
    .replace(NON_NAME_CHARACTERS, '')
    .replace(WHITESPACE_RUNS, ' ')
    .trim();
}

/**
 * Edit distance between two strings, counted in Unicode code points. Insertions,
 * deletions and substitutions cost 1; swapping two neighbours therefore costs 2.
 * The strings are compared exactly as given (no normalization).
 *
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
export function levenshtein(a, b) {
  const left = Array.from(a);
  const right = Array.from(b);
  let start = 0;
  while (start < left.length && start < right.length && left[start] === right[start]) {
    start += 1;
  }
  let leftEnd = left.length;
  let rightEnd = right.length;
  while (leftEnd > start && rightEnd > start && left[leftEnd - 1] === right[rightEnd - 1]) {
    leftEnd -= 1;
    rightEnd -= 1;
  }
  const rows = left.slice(start, leftEnd);
  const columns = right.slice(start, rightEnd);
  let previous = Array.from({ length: columns.length + 1 }, (_, index) => index);
  for (let i = 1; i <= rows.length; i++) {
    const current = [i];
    for (let j = 1; j <= columns.length; j++) {
      const substitution = previous[j - 1] + (rows[i - 1] === columns[j - 1] ? 0 : 1);
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, substitution);
    }
    previous = current;
  }
  return previous[columns.length];
}

/**
 * Similarity of two names in [0, 1] after normalizing both:
 * `(maxLength - distance) / maxLength`, lengths in code points.
 * Two names that both normalize to the empty string have similarity 1.
 *
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
export function similarity(a, b) {
  const left = normalizeName(a);
  const right = normalizeName(b);
  const maxLength = Math.max(Array.from(left).length, Array.from(right).length);
  if (maxLength === 0) {
    return 1;
  }
  return (maxLength - levenshtein(left, right)) / maxLength;
}

/**
 * Whether two names refer to the same person: similarity is at least
 * `threshold`, and neither name normalizes to the empty string.
 *
 * @param {string} a
 * @param {string} b
 * @param {number} [threshold]
 * @returns {boolean}
 */
export function namesMatch(a, b, threshold = DEFAULT_THRESHOLD) {
  if (normalizeName(a) === '' || normalizeName(b) === '') {
    return false;
  }
  return similarity(a, b) >= threshold;
}

/**
 * The candidate most similar to `name`, or `null` when none reaches
 * `threshold`. Equal similarities go to the earlier candidate.
 *
 * @param {string} name
 * @param {string[]} candidates
 * @param {number} [threshold]
 * @returns {{ index: number, name: string, similarity: number } | null}
 */
export function bestMatch(name, candidates, threshold = DEFAULT_THRESHOLD) {
  let best = null;
  candidates.forEach((candidate, index) => {
    if (!namesMatch(name, candidate, threshold)) return;
    const score = similarity(name, candidate);
    if (best === null || score > best.similarity) {
      best = { index, name: candidate, similarity: score };
    }
  });
  return best;
}

function compareCodePoints(a, b) {
  const left = Array.from(a);
  const right = Array.from(b);
  const shared = Math.min(left.length, right.length);
  for (let index = 0; index < shared; index++) {
    const difference = left[index].codePointAt(0) - right[index].codePointAt(0);
    if (difference !== 0) return Math.sign(difference);
  }
  return Math.sign(left.length - right.length);
}

/**
 * Locale-independent ordering of display names: first by normalized form
 * (accents and case ignored), then by the raw strings. Both comparisons use
 * Unicode code point order. Returns -1, 0 or 1.
 *
 * @param {string} a
 * @param {string} b
 * @returns {-1 | 0 | 1}
 */
export function compareNames(a, b) {
  return compareCodePoints(normalizeName(a), normalizeName(b)) || compareCodePoints(a, b);
}
