/** The four departments. `key` is the name the score API uses; `dir` is the folder under departments/. */
export const DEPARTMENTS = [
  { key: 'wrapping', dir: 'wrapping', name: 'Wrapping', specialist: 'The Wrapper' },
  { key: 'night_shift', dir: 'night-shift', name: 'Night Shift', specialist: 'The Night Owl' },
  { key: 'village', dir: 'village', name: 'Village', specialist: 'The Foreman' },
  { key: 'naughty_list', dir: 'naughty-list', name: 'Naughty List', specialist: 'The Closer' },
];

/** Runs tests with a fixed time zone so local-time mistakes fail the same way on every machine. */
export const TEST_TZ = 'America/Los_Angeles';
