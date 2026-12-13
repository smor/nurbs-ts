// The pre-push gate (#340): vouch for the commit each pushed ref points to, not for the folder that happens to be checked
// out. Like the PR flow it guards, it gates each ref's tip, not every commit below it.
//
// The hook (.githooks/pre-push) pipes git's pre-push lines here, one per ref: `<local ref> <local sha> <remote ref>
// <remote sha>`. Each ref's commit is vouched for in one of three ways:
//   - HEAD, with nothing beside it in the working tree: `npm run gate:fast` runs in place, as it always has. Changes
//     beside HEAD, tracked or untracked (ignored files do not count), refuse the push: gate:fast would test them, the
//     push does not send them. Commit or stash them;
//   - another commit whose `Tested-Tree:` trailer names its own tree: it was gated on exactly that tree when it was
//     committed (`wb commit` writes the trailer from its gate run), so it passes without a second run;
//   - any other commit (`git push origin other:branch`, a landing that `wb land` retested on a newer main, which keeps
//     the old trailer): gate:fast runs on it in a scratch worktree, after its own `npm ci --prefer-offline` and a build.
// An annotated tag counts by the commit it names. A delete (local sha all zeros) sends no tree and is not tested; a push
// that only deletes runs no gate. A pushed object that is no commit (a bare tree or blob) is refused.
//
// `--run <command...>` replaces the gate command (the tests use it); the default is `npm run --silent gate:fast`.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
if (args.length > 0 && args[0] !== '--run') {
	console.error(`push-gate: unexpected argument ${JSON.stringify(args[0])}`);
	process.exit(2);
}
const gate = args.length > 0 ? args.slice(1) : [ 'npm', 'run', '--silent', 'gate:fast' ];
// a scratch worktree gets its own install, as workbench's lanes do (`lanes.setup`): a link to this checkout's
// node_modules would not do, since npm links the workspace packages there by relative paths, which would lead back to
// this checkout's packages/ and test them instead of the commit's. Then one build: gate:fast's audit:tools runs before
// its own build step and reports src/ files as unused when dist/ is missing. A `--run` gate (the tests') needs neither
const setup = args.length > 0 ? [] : [ [ 'npm', 'ci', '--prefer-offline', '--no-audit', '--no-fund', '--silent' ], [ 'npm', 'run', '--silent', 'build' ] ];

const git = (...a) => execFileSync('git', a, { encoding : 'utf8' }).trim();
const ZERO = /^0+$/;
const short = ref => ref.replace(/^refs\/heads\//, '');

const pushed = readFileSync(0, 'utf8').split('\n').map(l => l.trim().split(/\s+/)).filter(p => p.length >= 4);
const sent = pushed.filter(([ , sha ]) => !ZERO.test(sha));
if (sent.length === 0) {
	console.log(`push-gate: ${pushed.length === 0 ? 'nothing pushed' : 'only deletes'}, no gate to run`);
	process.exit(0);
}

const head = git('rev-parse', 'HEAD');
const commitOf = sha => {
	try { return git('rev-parse', '--verify', '-q', `${sha}^{commit}`); } catch { return null; }
};
// the last Tested-Tree trailer of the commit, if any. A commit changed after its test (amended, or picked onto another
// base) keeps the old value, which then names another tree and does not count
const testedTree = c => git('log', '-1', '--format=%(trailers:key=Tested-Tree,valueonly,separator=%x0A)', c).split('\n').filter(Boolean).at(-1) ?? null;

const problems = [];
const inPlace = [];
const vouched = [];
const elsewhere = new Map();   // commit -> the remote refs it goes to
for (const [ localRef, sha, remoteRef ] of sent) {
	const commit = commitOf(sha);
	if (commit === null) problems.push(`${localRef} (${sha.slice(0, 8)}) is not a commit: there is no tree gate:fast could test.`);
	else if (commit === head) inPlace.push(short(remoteRef));
	else if (testedTree(commit) === git('rev-parse', `${commit}^{tree}`)) vouched.push(`${short(remoteRef)} (${commit.slice(0, 8)})`);
	else elsewhere.set(commit, [ ...(elsewhere.get(commit) ?? []), short(remoteRef) ]);
}
if (inPlace.length > 0) {
	// --untracked-files=all names each new file; ignored files are left out, as gate:fast leaves them out
	const dirty = git('status', '--porcelain', '--untracked-files=all').split('\n').filter(Boolean);
	if (dirty.length > 0) {
		const shown = dirty.slice(0, 10).map(l => `    ${l}`).join('\n') + (dirty.length > 10 ? `\n    … and ${dirty.length - 10} more` : '');
		problems.push(`the working tree has ${dirty.length} change${dirty.length === 1 ? '' : 's'} beside HEAD, which gate:fast would test but the push does not send:\n${shown}\n` +
			'  Commit them, or set them aside (git stash -u), then push again.');
	}
}
if (problems.length > 0) {
	console.error(`push refused: gate:fast cannot vouch for this push.\n- ${problems.join('\n- ')}`);
	process.exit(1);
}

for (const v of vouched) console.log(`push-gate: ${v} passed its gate on this very tree (its Tested-Tree trailer), not run again`);
let ok = true;
if (inPlace.length > 0) {
	console.log(`push-gate: testing HEAD ${head.slice(0, 8)}, clean, for ${inPlace.join(', ')}`);
	ok = spawnSync(gate[0], gate.slice(1), { stdio : 'inherit' }).status === 0;
}
// inside a hook git may set GIT_DIR and friends to this checkout: the scratch worktree's commands must see their own
const ownGit = Object.fromEntries(Object.entries(process.env).filter(([ k ]) => !/^GIT_/.test(k)));
// Ctrl-C reaches the whole process group: the gate stops, and this process must still remove its worktree. With a
// handler, Node does not die on the signal; it is handled after the running spawnSync returns, and the finally runs
let interrupted = null;
for (const sig of [ 'SIGINT', 'SIGTERM', 'SIGHUP' ]) process.on(sig, () => { interrupted = sig; });
for (const [ commit, refs ] of elsewhere) {
	if (!ok || interrupted !== null) break;
	const dir = path.join(mkdtempSync(path.join(os.tmpdir(), 'push-gate-')), 'tree');
	console.log(`push-gate: testing ${commit.slice(0, 8)} for ${refs.join(', ')} in a scratch worktree (${dir})`);
	git('worktree', 'add', '--detach', '-q', dir, commit);
	try {
		// a signal that came during spawnSync is handled at the next turn of the event loop: yield one after each step
		const run = async cmd => {
			const done = spawnSync(cmd[0], cmd.slice(1), { stdio : 'inherit', cwd : dir, env : ownGit }).status === 0;
			await new Promise(resolve => setImmediate(resolve));
			return done && interrupted === null;
		};
		for (const cmd of [ ...setup, gate ]) if (!(ok = await run(cmd))) break;
	} finally {
		git('worktree', 'remove', '--force', dir);
		rmSync(path.dirname(dir), { recursive : true, force : true });
	}
	if (!ok) console.error(`push refused: gate:fast failed on ${commit.slice(0, 8)} (for ${refs.join(', ')})`);
}
if (interrupted !== null) {
	console.error(`push refused: interrupted (${interrupted}); the scratch worktree was removed`);
	process.exit(130);
}
if (!ok && inPlace.length > 0) console.error('push refused: gate:fast failed');
process.exit(ok ? 0 : 1);
