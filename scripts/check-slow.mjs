// Keeps the everyday gate fast (test/README.md, "Two levels"): reads a mocha JSON report of a plain run (no coverage)
// and fails when a test that is not tagged @slow took SLOW_MS or more. Tag it " @slow" in its title, or make it faster.
// It also lists the @slow tests that now take under a tenth of that, which could lose the tag.
//
//   node scripts/check-slow.mjs <report.json>
import { readFileSync } from 'node:fs';
import path from 'node:path';

// the wall time, in milliseconds, from which a test belongs to the nightly level only
const SLOW_MS = 3000;

const file = process.argv[2];
if (!file) {
	console.error('usage: node scripts/check-slow.mjs <mocha JSON report>');
	process.exit(2);
}
const report = JSON.parse(readFileSync(file, 'utf8'));
const tests = [ ...report.passes, ...report.failures ].filter(t => typeof t.duration === 'number');
const name = t => `${path.basename(t.file ?? '?')}: ${t.fullTitle} (${(t.duration / 1000).toFixed(1)} s)`;

const untaggedSlow = tests.filter(t => !t.fullTitle.includes('@slow') && t.duration >= SLOW_MS);
const taggedFast = tests.filter(t => t.fullTitle.includes('@slow') && t.duration < SLOW_MS / 10);

for (const t of taggedFast) console.log(`check-slow: tagged @slow but fast now: ${name(t)}`);
for (const t of untaggedSlow) console.error(`check-slow: takes ${SLOW_MS / 1000} s or more, tag it @slow: ${name(t)}`);
console.log(`check-slow: ${tests.length} tests, ${tests.filter(t => t.fullTitle.includes('@slow')).length} tagged @slow, ${untaggedSlow.length} untagged at ${SLOW_MS / 1000} s or more`);
process.exit(untaggedSlow.length === 0 ? 0 : 1);
