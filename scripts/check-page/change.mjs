// What a check page's change is (#364): the files it changes against its base, and whether it is docs only, by the rule
// the everyday gate uses (scripts/docs-only.mjs, one source). A docs-only page builds no parts and has no viewer: it
// lists the files with their lines added and removed, and the gate's result. See docs/check-pages.md, "Docs-only
// changes".
//
// The change is read as scripts/gate-fast.mjs reads it: the difference between the working tree (untracked files
// included) and its merge base with `--onto <ref>`, origin/main by default, deleted and renamed files by both names.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { docsOnly, isDoc } from '../docs-only.mjs';
import { gitEnv, parseGateLog } from './data.mjs';

const git = (root, ...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', env: gitEnv(), stdio: [ 'ignore', 'pipe', 'pipe' ] }).trim();
const lines = s => s.split('\n').filter(Boolean);

/**
 * The change at `root` against its base, or null when git finds no merge base and `required` is false (a checkout with
 * no origin/main: the page is then built as for a change that touches code, as before #364): `{ onto, base: { sha, short }, files: [{ file, added, removed }], docsOnly,
 * dirty }`. `added` and `removed` are git's counts of lines (null for a binary file, and for an untracked one, which git
 * does not count); `dirty` lists the files beside HEAD (`git status --porcelain`), which a page refuses, since it
 * describes one commit. With `required`, refuses a base that git cannot find.
 * @param root the repository's root
 * @param onto the base branch, as `gate-fast.mjs --onto` takes it
 * @param {{ required?: boolean }} o
 */
export function changeOf(root, onto = 'origin/main', { required = true } = {}) {
	let sha;
	try { sha = git(root, 'merge-base', 'HEAD', onto); } catch { if (!required) return null; throw new Error(`refused: no merge base between HEAD and ${onto} in ${root}: give the base with --onto <ref>`); }
	const files = new Map();
	for (const l of lines(git(root, 'diff', '--numstat', '--no-renames', sha))) {
		const [ a, r, ...name ] = l.split('\t'), file = name.join('\t');
		files.set(file, { file, added: a === '-' ? null : Number(a), removed: r === '-' ? null : Number(r) });
	}
	for (const file of lines(git(root, 'ls-files', '--others', '--exclude-standard'))) if (!files.has(file)) files.set(file, { file, added: null, removed: null });
	const list = [ ...files.values() ].sort((x, y) => x.file < y.file ? -1 : x.file > y.file ? 1 : 0);
	return { onto, base: { sha, short: sha.slice(0, 8) }, files: list, docsOnly: docsOnly(list.map(f => f.file)), dirty: lines(git(root, 'status', '--porcelain')) };
}

// The lines of a docs-only run of `npm run gate:fast` (also as the pre-push hook runs it, `npm run --silent`). The npm
// script chains its steps with &&, so each line is printed only when every step before it passed: layers, lint,
// ratchets, audit:tools, build (which prints nothing under --silent), then gate-fast.mjs. Each step's own line is still
// required, so that a log of gate-fast.mjs alone, or of a run cut short, is refused.
const STEPS = [
	[ 'layers', /^Layering: every import .* follows /m ],
	[ 'ratchets', /^ratchets: no gate loosened /m ],
	[ 'strictness', /^strictness: no count rose /m ],
	[ 'audit', /^audit-tools: matches quality-baseline\.json$/m ],
	[ 'docs only', /^gate:fast: untagged tests: none to run \(docs only: 0 specs\)$/m ],
	[ 'no @slow test', /^gate:fast: @slow tests of 0 spec files: none$/m ],
	[ 'its summary', /^wb-summary: gate:fast \(untagged tests of docs only: 0 specs, @slow of none\)$/m ],
];
const DOCS_LINE = STEPS.find(s => s[0] === 'docs only')[1];
const FILES = /^gate:fast: (\d+) files? changed since (\S+) \(([0-9a-f]{8})\)$/gm;

/**
 * A docs-only gate log read (#364): null when the log is not a docs-only run (it has no line "gate:fast: untagged tests:
 * none to run (docs only: 0 specs)"); else `{ warnings, files, onto, base, head }`: the lint warnings (ESLint's "✖ N
 * problems (0 errors, W warnings)", none when it printed no such line), the count of changed files, the base it named
 * (8 hex digits), and the commit that the pre-push hook named (`push-gate: testing HEAD <sha>`), or null. Refuses a
 * docs-only log with a step's line missing, a failure, a lint error, or not exactly one run.
 * @param text the log
 */
export function docsGateLog(text) {
	if (!DOCS_LINE.test(text)) return null;
	const missing = STEPS.filter(s => !s[1].test(text)).map(s => s[0]);
	if (missing.length > 0) throw new Error(`refused: the docs-only gate log lacks the line of ${missing.join(', ')}`);
	if (/^\s*\d+ failing\b|FAILED|HUNG and was stopped/m.test(text)) throw new Error('refused: the docs-only gate log records a failure');
	const runs = [ ...text.matchAll(FILES) ];
	if (runs.length !== 1) throw new Error(`refused: the docs-only gate log holds ${runs.length} gate runs, not one`);
	const lint = [ ...text.matchAll(/^✖ \d+ problems? \((\d+) errors?, (\d+) warnings?\)$/gm) ];
	if (lint.length > 1) throw new Error(`refused: the docs-only gate log holds ${lint.length} lint summaries, not one`);
	if (lint.length === 1 && Number(lint[0][1]) > 0) throw new Error(`refused: the docs-only gate log records ${lint[0][1]} lint errors`);
	// the hook names the commit it tests in place (`testing HEAD <sha>`) or in a scratch worktree (`testing <sha> for`)
	const head = /^push-gate: testing (?:HEAD )?([0-9a-f]{7,40})\b/m.exec(text);
	return { warnings: lint.length === 1 ? Number(lint[0][2]) : 0, files: Number(runs[0][1]), onto: runs[0][2], base: runs[0][3], head: head ? head[1] : null };
}

/**
 * The gate's result for a page (#364): a log with mocha's "N passing" lines gives its counts (data.mjs `parseGateLog`, as
 * before). Otherwise it must be a docs-only run (`docsGateLog`) of this very change: the change must be docs only, the
 * log's base and count of files must be the change's, and the commit the hook named, if any, must be the page's. It then
 * gives `{ docsOnly: true, warnings, cap, summary }`, the cap read from the package.json at `root` (`config.maxLintWarnings`).
 * Any other log is refused, so that a gate that ran no test can never pass for one that did.
 * @param text the log
 * @param change the page's change (`changeOf`), or null when it was not read
 * @param commit the page's commit (data.mjs `commitOf`)
 * @param root the repository's root
 */
export function gateOf(text, change, commit, root) {
	if (/^\s*\d+ passing\b/m.test(text)) return parseGateLog(text);
	const d = docsGateLog(text);
	if (d === null) throw new Error('the gate log has no "N passing" line, and it is not a docs-only run (no line "gate:fast: untagged tests: none to run (docs only: 0 specs)")');
	if (change === null) throw new Error('refused: the gate log is a docs-only run, but the change was not read (--data, or no merge base: give --onto)');
	if (!change.docsOnly) throw new Error(`refused: the gate log is a docs-only run, but the change is not docs only (${change.files.filter(f => !isDoc(f.file)).map(f => f.file).slice(0, 5).join(', ') || 'no file changed'})`);
	if (d.base !== change.base.sha.slice(0, 8)) throw new Error(`refused: the gate log ran against the base ${d.base}, the page against ${change.base.short} (give the gate's base with --onto)`);
	if (d.files !== change.files.length) throw new Error(`refused: the gate log counts ${d.files} files changed, the page ${change.files.length}`);
	if (d.head !== null && !commit.sha.startsWith(d.head)) throw new Error(`refused: the gate log tested ${d.head}, the page is built for ${commit.short}`);
	const cap = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).config?.maxLintWarnings;
	if (typeof cap !== 'number') throw new Error(`refused: ${path.join(root, 'package.json')} has no config.maxLintWarnings, the lint cap`);
	const w = n => `${n} warning${n === 1 ? '' : 's'}`;
	return { docsOnly: true, warnings: d.warnings, cap, summary: `layers, lint (${w(d.warnings)}, cap ${cap}), ratchets, audit and build passed; 0 specs, docs only` };
}
