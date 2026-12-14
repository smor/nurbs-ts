// The night's verdict on each timed row, and the issues it opens (#371, Wanted 3 and 4).
//
// A row is slower when both orders read slower and the balanced value is past its self-test's spread, at any size: no
// 5% allowance. The self-test's spread is how far from 0% the build timed against itself read in either order (the
// noise floor of the run, docs/check-pages.md "How to read the result"). A slower row opens an issue, labelled perf and
// ready-for-agent, naming the sample, the numbers and the pull requests merged since the last timed night; a row still
// slower the next night is reported again on the same issue, and a row no longer slower closes it with the numbers.
//
// The issues are found again by a marker in their body, `<!-- speed-nightly sample="…" before=<sha> -->`: the ledger
// is GitHub's, not a file on this machine. GitHub is reached through `gh` on the PATH only, so that the tests stand a
// fake one in its place.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const pct = x => `${x >= 0 ? '+' : ''}${(100 * x).toFixed(2)}%`;

/** How far from 0% a self-test read, in either order (its `beforeFirst` and `afterFirst` added shares). */
export const spreadOf = selfTest => Math.max(Math.abs(selfTest.beforeFirst), Math.abs(selfTest.afterFirst));

/**
 * The verdict on one row of speed.mjs: `{ slower, added, spread, beforeFirst, afterFirst, why }`.
 * @param row a sample's row (`added`, `orders.beforeFirst.added`, `orders.afterFirst.added`)
 * @param selfTest the self-test of the same run (`beforeFirst`, `afterFirst`: the shares the build against itself read)
 */
export function verdict(row, selfTest) {
	const bf = row.orders.beforeFirst.added, af = row.orders.afterFirst.added, spread = spreadOf(selfTest);
	const both = bf > 0 && af > 0, past = row.added > spread;
	const slower = both && past;
	const why = slower ? `both orders slower (${pct(bf)} and ${pct(af)}) and the balanced ${pct(row.added)} past the self-test's ±${(100 * spread).toFixed(2)}%`
		: !both ? `the two orders do not both read slower (${pct(bf)} and ${pct(af)})`
			: `the balanced ${pct(row.added)} is within the self-test's ±${(100 * spread).toFixed(2)}%`;
	return { slower, added: row.added, spread, beforeFirst: bf, afterFirst: af, why };
}

/** The pull requests merged on main's first-parent line between two commits: `[{ number, title }]`, oldest first. */
export function mergedSince(cwd, before, after, env = process.env) {
	const out = execFileSync('git', [ 'log', '--first-parent', '--reverse', '--format=%s%x1f%b%x1e', `${before}..${after}` ], { cwd, encoding: 'utf8', env });
	const prs = [];
	for (const rec of out.split('\x1e').map(r => r.trim()).filter(Boolean)) {
		const [ subject, body = '' ] = rec.split('\x1f');
		const merge = /^Merge pull request #(\d+)/.exec(subject);
		if (merge) { prs.push({ number: Number(merge[1]), title: body.trim().split('\n')[0] || subject }); continue; }
		const squash = /\(#(\d+)\)\s*$/.exec(subject);
		if (squash) prs.push({ number: Number(squash[1]), title: subject.replace(/\s*\(#\d+\)\s*$/, '') });
	}
	return prs;
}

/** The marker a slowdown issue carries in its body. */
export const marker = (title, before) => `<!-- speed-nightly sample=${JSON.stringify(title)} before=${before} -->`;

/** The sample and baseline a body's marker names, or null. */
export function readMarker(body) {
	const m = /<!-- speed-nightly sample=("(?:[^"\\]|\\.)*") before=([0-9a-f]{7,40}) -->/.exec(body ?? '');
	return m === null ? null : { title: JSON.parse(m[1]), before: m[2] };
}

// the two orders and the balanced value, as a Markdown table
function numbers(row, v, commits) {
	const o = row.orders;
	return [
		`| ${row.runs} runs | before ${commits.before.slice(0, 8)} | after ${commits.after.slice(0, 8)} | added |`,
		'|---|---|---|---|',
		`| before first (${o.beforeFirst.runs} runs) | ${o.beforeFirst.before.toFixed(1)} ms | ${o.beforeFirst.after.toFixed(1)} ms | ${pct(o.beforeFirst.added)} |`,
		`| after first (${o.afterFirst.runs} runs) | ${o.afterFirst.before.toFixed(1)} ms | ${o.afterFirst.after.toFixed(1)} ms | ${pct(o.afterFirst.added)} |`,
		`| **balanced** | ${row.before.median.toFixed(1)} ms (median) | ${row.after.median.toFixed(1)} ms (median) | **${pct(row.added)}** |`,
		'',
		`The self-test (the after build timed against itself, the same runs) read ${pct(v.selfTest.beforeFirst)} before first and ${pct(v.selfTest.afterFirst)} after first: a spread of ±${(100 * v.spread).toFixed(2)}%. Verdict: ${v.why}.`,
	].join('\n');
}

/**
 * The issue a slower row opens: `{ title, body }`.
 * @param row the speed.mjs row; `v` its verdict with `selfTest`; `commits` `{ before, after }`; `prs` mergedSince's;
 * `night` the date of the night (YYYY-MM-DD)
 */
export function issueText({ row, v, commits, prs, night, settings }) {
	const list = prs.length === 0 ? '- none found on the first-parent line (a direct commit?)' : prs.map(p => `- #${p.number} ${p.title}`).join('\n');
	return {
		title: `Speed: "${row.title}" is slower on main since ${commits.before.slice(0, 8)} (${pct(row.added)})`,
		body: [
			marker(row.title, commits.before),
			'',
			'## Seen',
			`The night of ${night}, the nightly speed table (\`npm run speed:nightly\`, docs/check-pages.md, "Speed is proven every night") timed the editor sample **${row.title}** on main ${commits.after.slice(0, 8)} against ${commits.before.slice(0, 8)}, the last timed night's main, and it reads slower (${settings}):`,
			'',
			numbers(row, v, commits),
			'',
			`Pull requests merged since the last timed night (${commits.before.slice(0, 8)}..${commits.after.slice(0, 8)}):`,
			list,
			'',
			'## Why',
			'**The owner\'s decision, 2026-12-14** (#371): no change may make an edit slower, and no slowdown is ever accepted. It is enforced after merge, every night: no slowdown stays.',
			'',
			'## Wanted',
			'1. Find which of the changes above makes this edit slower (`node scripts/check-page/speed.mjs --before <build> --only "<sample>"` on one of them against its parent).',
			'2. Make it as fast as before in a follow-up PR, or revert the change.',
			'',
			'## Tests',
			`- The speed table on the fix against ${commits.before.slice(0, 8)} reads this sample within its self-test's spread, or faster.`,
			'',
			'## Acceptance',
			'The nightly table no longer reads this sample slower: it then says so on this issue and closes it.',
			'',
			'## Size',
			'small',
		].join('\n'),
	};
}

/** The comment of a night that reads the same sample slower again, or no longer slower. */
export function commentText({ row, v, commits, night, settings }) {
	const head = v.slower
		? `**Still slower** the night of ${night}: main ${commits.after.slice(0, 8)} against ${commits.before.slice(0, 8)} (${settings}).`
		: `**No longer slower** the night of ${night}: main ${commits.after.slice(0, 8)} against ${commits.before.slice(0, 8)} (${settings}). Closing.`;
	return [ head, '', numbers(row, v, commits) ].join('\n');
}

// ------------------------------------------------------------------------------------------------ gh

/** `gh` on the PATH of `env`, with a body passed through a file. Throws with gh's own words when it fails. */
export function gh(args, { env = process.env, body = null } = {}) {
	let dir = null;
	try {
		const full = [ ...args ];
		if (body !== null) {
			dir = mkdtempSync(path.join(os.tmpdir(), 'speed-gh-'));
			const f = path.join(dir, 'body.md');
			writeFileSync(f, body);
			full.push('--body-file', f);
		}
		const r = spawnSync('gh', full, { encoding: 'utf8', env });
		if (r.status !== 0) throw new Error(`gh ${args.slice(0, 2).join(' ')} failed: ${(r.stderr || r.stdout || String(r.error)).trim().split('\n')[0]}`);
		return r.stdout;
	} finally {
		if (dir !== null) rmSync(dir, { recursive: true, force: true });
	}
}

/** The open slowdown issues of a repository: `[{ number, title, before }]` (the sample and baseline their marker names). */
export function openSlowdowns(repo, env) {
	const list = JSON.parse(gh([ 'issue', 'list', '-R', repo, '--state', 'open', '--label', 'perf', '--limit', '200', '--json', 'number,body' ], { env }));
	return list.map(i => ({ number: i.number, ...readMarker(i.body) })).filter(i => i.title !== undefined && i.title !== null);
}

/** Opens an issue; returns its number (read from the URL gh prints). */
export function openIssue(repo, text, env) {
	const out = gh([ 'issue', 'create', '-R', repo, '--title', text.title, '--label', 'perf', '--label', 'ready-for-agent' ], { env, body: text.body });
	const m = /\/issues\/(\d+)/.exec(out);
	if (m === null) throw new Error(`gh issue create printed no issue URL: ${out.trim()}`);
	return Number(m[1]);
}

/** Comments on an issue, and closes it when `close`. */
export function report(repo, number, text, { env, close = false }) {
	gh([ 'issue', 'comment', String(number), '-R', repo ], { env, body: text });
	if (close) gh([ 'issue', 'close', String(number), '-R', repo ], { env });
}
