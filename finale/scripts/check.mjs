#!/usr/bin/env node
// Local scoreboard: runs all four departments and shows which ones are lit.
import { DEPARTMENTS } from './departments.mjs';
import { runDepartment } from './run-department.mjs';

let lit = 0;
console.log(`\n  Running the ${DEPARTMENTS.length} departments (about 30 seconds)...\n`);
for (const department of DEPARTMENTS) {
  const label = department.name.padEnd(13);
  // The progress line is overwritten in a terminal; in a log it would only add noise.
  if (process.stdout.isTTY) process.stdout.write(`  ...   ${label}`);
  const { ok } = runDepartment(department.dir, { quiet: true });
  if (ok) lit += 1;
  if (process.stdout.isTTY) process.stdout.write('\r\x1b[K');
  console.log(`  ${ok ? 'LIT  ' : 'DARK '} ${label} (${department.specialist})${ok ? '' : `  -> npm run test:${department.dir}`}`);
}
console.log(`\n  ${lit}/${DEPARTMENTS.length} departments lit${lit === DEPARTMENTS.length ? '. Christmas, shipped.' : '.'}\n`);
process.exit(lit === DEPARTMENTS.length ? 0 : 1);
