// Keeps the everyday gate fast (test/README.md, "Two levels"): reads a mocha JSON report of a plain run (no coverage)
// and fails when a test that is not tagged @slow took FAIL_MS or more. Tag it " @slow" in its title, or make it faster.
// It lists the untagged tests between TAG_MS and FAIL_MS, and the @slow tests that now take under a tenth of TAG_MS.
//
//   node scripts/check-slow.mjs <report.json>
import { readFileSync } from 'node:fs';
import path from 'node:path';

// the wall time, in milliseconds, from which a test is tagged @slow and belongs to the nightly level
const TAG_MS = 3000;
// the wall time from which an untagged test fails the check. A test's time varies by up to half from one run to the
// next on the same machine (a sweep test took 2.7 s, then 3.9 s, on 2026-11-30), so the failure sits well above the
// tagging line: a test near it neither flaps nor goes unseen, it is listed.
const FAIL_MS = 5000;

const file = process.argv[2];
if (!file) {
	console.error('usage: node scripts/check-slow.mjs <mocha JSON report>');
	process.exit(2);
}
const report = JSON.parse(readFileSync(file, 'utf8'));
const tests = [ ...report.passes, ...report.failures ].filter(t => typeof t.duration === 'number');
const name = t => `${path.basename(t.file ?? '?')}: ${t.fullTitle} (${(t.duration / 1000).toFixed(1)} s)`;

const untagged = tests.filter(t => !t.fullTitle.includes('@slow'));
const untaggedSlow = untagged.filter(t => t.duration >= FAIL_MS);
const nearly = untagged.filter(t => t.duration >= TAG_MS && t.duration < FAIL_MS);
const taggedFast = tests.filter(t => t.fullTitle.includes('@slow') && t.duration < TAG_MS / 10);

for (const t of taggedFast) console.log(`check-slow: tagged @slow but fast now: ${name(t)}`);
for (const t of nearly) console.log(`check-slow: near the line, tag it @slow if it stays there: ${name(t)}`);
for (const t of untaggedSlow) console.error(`check-slow: takes ${FAIL_MS / 1000} s or more, tag it @slow: ${name(t)}`);
console.log(`check-slow: ${tests.length} tests, ${tests.length - untagged.length} tagged @slow, ${nearly.length} untagged at ${TAG_MS / 1000} to ${FAIL_MS / 1000} s, ${untaggedSlow.length} at ${FAIL_MS / 1000} s or more`);
process.exit(untaggedSlow.length === 0 ? 0 : 1);
