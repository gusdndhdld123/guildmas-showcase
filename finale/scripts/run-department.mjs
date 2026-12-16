#!/usr/bin/env node
// Runs one department's tests. Exit code 0 means the department is fixed.
// Usage: node scripts/run-department.mjs <wrapping|night-shift|village|naughty-list>
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEPARTMENTS, TEST_TZ } from './departments.mjs';

const TEST_TIMEOUT_MS = 30_000;
const DEPARTMENT_TIMEOUT_MS = 180_000;

// --test-timeout needs Node 20.11 or newer.
function timeoutFlags() {
  const [major, minor] = process.versions.node.split('.').map(Number);
  return major > 20 || (major === 20 && minor >= 11) ? [`--test-timeout=${TEST_TIMEOUT_MS}`] : [];
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Runs the test files of a department.
 * @param {string} dir department folder name, e.g. "night-shift"
 * @param {{ quiet?: boolean }} [options] quiet captures output instead of printing it
 * @returns {{ ok: boolean, output: string }}
 */
export function runDepartment(dir, { quiet = false } = {}) {
  const testDir = join(root, 'departments', dir, 'test');
  const files = existsSync(testDir)
    ? readdirSync(testDir)
        .filter((name) => name.endsWith('.test.js'))
        .sort()
        .map((name) => join('departments', dir, 'test', name))
    : [];
  if (files.length === 0) {
    return { ok: false, output: `No test files found in departments/${dir}/test\n` };
  }
  const result = spawnSync(process.execPath, ['--test', ...timeoutFlags(), ...files], {
    cwd: root,
    env: { ...process.env, TZ: TEST_TZ },
    encoding: 'utf8',
    stdio: quiet ? 'pipe' : 'inherit',
    maxBuffer: 64 * 1024 * 1024,
    // A solution that never terminates must fail the department, not hang the run.
    timeout: DEPARTMENT_TIMEOUT_MS,
    killSignal: 'SIGKILL',
  });
  return { ok: result.status === 0, output: `${result.stdout ?? ''}${result.stderr ?? ''}` };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2];
  if (!DEPARTMENTS.some((department) => department.dir === dir)) {
    console.error(`Unknown department "${dir ?? ''}". Choose one of: ${DEPARTMENTS.map((d) => d.dir).join(', ')}`);
    process.exit(2);
  }
  const { ok, output } = runDepartment(dir);
  if (output) process.stderr.write(output);
  process.exit(ok ? 0 : 1);
}
