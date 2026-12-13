// The pre-push gate (#340): vouch for the commit each pushed ref points to, not for the folder that happens to be checked
// out. Like the PR flow it guards, it gates each ref's tip, not every commit below it.
//
// The hook (.githooks/pre-push) pipes git's pre-push lines here, one per ref: `<local ref> <local sha> <remote ref>
// <remote sha>`. Each ref's commit is vouched for in one of three ways:
//   - a commit whose `Tested-Tree:` trailer names its own tree, HEAD included: it was gated on exactly that tree when
//     it was committed (`wb commit` writes the trailer from its gate run), so it passes without a second run. What lies
//     beside HEAD in the working tree does not matter then: nothing runs in place, and the push sends the tested tree;
//   - HEAD without such a trailer, with nothing beside it in the working tree: `npm run gate:fast` runs in place.
//     Changes beside HEAD, tracked or untracked (ignored files do not count), refuse the push: gate:fast would test
//     them, the push does not send them. Commit or stash them;
//   - any other commit (`git push origin other:branch`, a landing that `wb land` retested on a newer main, which keeps
//     the old trailer): gate:fast runs on it in a scratch worktree, after its own `npm ci --prefer-offline` and a build.
// An annotated tag counts by the commit it names. A delete (local sha all zeros) sends no tree and is not tested; a push
// that only deletes runs no gate. A pushed object that is no commit (a bare tree or blob) is refused.
//
// `--run <command...>` replaces the gate command (the tests use it); the default is `npm run --silent gate:fast`.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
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
	// the trailer first, so a HEAD that already passed on this very tree is not gated a second time (the owner's
	// decision on #340: https://github.com/smor/nurbs-ts/issues/340#issuecomment-7669891731)
	else if (testedTree(commit) === git('rev-parse', `${commit}^{tree}`)) vouched.push(`${short(remoteRef)} (${commit.slice(0, 8)})`);
	else if (commit === head) inPlace.push(short(remoteRef));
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
// Ctrl-C reaches this process; a SIGTERM may reach it alone. Either way the running command is stopped (the signal is
// passed on to it), and this process still removes its worktree before it exits.
// Each command runs in its own process group (gate:fast chains nested npm runs, whose workers can outlive npm): the
// signal goes to the whole group, and the worktree is removed only once no process of the group is left
let interrupted = null;
let running = null;
const signalGroup = (pid, sig) => { try { process.kill(-pid, sig); return true; } catch { return false; } };
for (const sig of [ 'SIGINT', 'SIGTERM', 'SIGHUP' ]) process.on(sig, () => { interrupted = sig; if (running !== null) signalGroup(running.pid, sig); });
// waits until the group is empty; one that still holds out after GROUP_GRACE_MS (a worker ignoring the signal) is killed
const GROUP_GRACE_MS = 10000;
async function emptyGroup(pid) {
	for (const t0 = Date.now(); signalGroup(pid, 0);) {
		if (Date.now() - t0 > GROUP_GRACE_MS) signalGroup(pid, 'SIGKILL');
		await new Promise(resolve => setTimeout(resolve, 50));
	}
}
for (const [ commit, refs ] of elsewhere) {
	if (!ok || interrupted !== null) break;
	const dir = path.join(mkdtempSync(path.join(os.tmpdir(), 'push-gate-')), 'tree');
	console.log(`push-gate: testing ${commit.slice(0, 8)} for ${refs.join(', ')} in a scratch worktree (${dir})`);
	git('worktree', 'add', '--detach', '-q', dir, commit);
	try {
		const run = cmd => new Promise(resolve => {
			const p = spawn(cmd[0], cmd.slice(1), { stdio : 'inherit', cwd : dir, env : ownGit, detached : true });
			running = p;
			p.on('error', () => { running = null; resolve(false); });
			p.on('close', async code => {
				if (interrupted !== null) await emptyGroup(p.pid);
				running = null;
				resolve(code === 0 && interrupted === null);
			});
		});
		for (const cmd of [ ...setup, gate ]) if (!(ok = await run(cmd))) break;
	} finally {
		git('worktree', 'remove', '--force', dir);
		rmSync(path.dirname(dir), { recursive : true, force : true });
	}
	if (!ok && interrupted === null) console.error(`push refused: gate:fast failed on ${commit.slice(0, 8)} (for ${refs.join(', ')})`);
}
if (interrupted !== null) {
	console.error(`push refused: interrupted (${interrupted}); the scratch worktree was removed`);
	process.exit(130);
}
if (!ok && inPlace.length > 0) console.error('push refused: gate:fast failed');
process.exit(ok ? 0 : 1);
