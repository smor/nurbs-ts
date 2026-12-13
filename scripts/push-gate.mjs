// The pre-push gate (#340): run `npm run gate:fast` only when what it tests is what the push sends.
//
// The hook (.githooks/pre-push) pipes git's pre-push lines here, one per ref: `<local ref> <local sha> <remote ref>
// <remote sha>`. gate:fast tests the checked-out folder, so a push can only be vouched for when every sha it sends is
// HEAD and the folder holds nothing beside HEAD. Otherwise the push is refused, with the reason and the way out:
//   - a pushed sha that is not HEAD (`git push origin other:branch`): check that ref out, or push from a worktree of it;
//   - a working tree with changes beside HEAD, tracked or untracked (ignored files do not count): commit or stash them.
// A delete (local sha all zeros) sends no tree and is not tested; a push that only deletes runs no gate.
//
// Arguments, in this order only: `--remote <name>` (the hook passes git's remote name, used in the advice alone), then
// `--run <command...>` (the tests use it) to replace the gate command, `npm run --silent gate:fast` by default. Read by
// position, so a remote named `--run` stays a name and can never choose the command.
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
let i = 0;
let remote = 'origin';
if (args[i] === '--remote') { remote = args[i + 1] ?? remote; i += 2; }
const gate = args[i] === '--run' ? args.slice(i + 1) : [ 'npm', 'run', '--silent', 'gate:fast' ];
if (args[i] !== undefined && args[i] !== '--run') {
	console.error(`push-gate: unexpected argument ${JSON.stringify(args[i])}`);
	process.exit(2);
}
// the advice is meant to be pasted: a name that is not a plain shell word is single-quoted
const sh = w => /^[\w@%+=:,./-]+$/.test(w) ? w : `'${w.replace(/'/g, `'\\''`)}'`;

const git = (...a) => execFileSync('git', a, { encoding : 'utf8' }).trim();
const ZERO = /^0+$/;

const pushed = readFileSync(0, 'utf8').split('\n').map(l => l.trim().split(/\s+/)).filter(p => p.length >= 4);
const sent = pushed.filter(([ , sha ]) => !ZERO.test(sha));
if (sent.length === 0) {
	console.log(`push-gate: ${pushed.length === 0 ? 'nothing pushed' : 'only deletes'}, no gate to run`);
	process.exit(0);
}

const head = git('rev-parse', 'HEAD');
// an annotated tag is sent as the tag object's sha: what it sends is the commit it names. A sha that names no commit
// (a tree or a blob pushed by itself) has no folder gate:fast could test, and is refused like another commit
const commitOf = sha => {
	try { return git('rev-parse', '--verify', '-q', `${sha}^{commit}`); } catch { return null; }
};
// --untracked-files=all names each new file; ignored files are left out, as gate:fast leaves them out
const dirty = git('status', '--porcelain', '--untracked-files=all').split('\n').filter(Boolean);
const problems = [];
const short = ref => ref.replace(/^refs\/heads\//, '');
for (const [ localRef, sha, remoteRef ] of sent) {
	const commit = commitOf(sha);
	if (commit !== head) {
		// a branch by its short name; a tag keeps refs/tags/, since a branch of the same name would win the checkout. A ref
		// given as a bare sha (`git push origin abc123:x`) has no name of its own: check out the sha itself
		const target = sh(localRef === sha || localRef === 'HEAD' ? sha : short(localRef));
		problems.push(`${localRef} (${(commit ?? sha).slice(0, 8)}) is not HEAD (${head.slice(0, 8)}), and gate:fast tests the checked-out folder.\n` +
			`  Test it first: ${dirty.length > 0 ? 'set the changes below aside, then ' : ''}git checkout ${target} && git push ${sh(remote)} ${sh((localRef === sha ? 'HEAD' : short(localRef)) + ':' + short(remoteRef))}\n` +
			`  (a sha or a tag leaves HEAD detached; git switch - comes back), or push it from a worktree of it: git worktree add ../push-${sha.slice(0, 8)} ${target}`);
	}
}
if (dirty.length > 0) {
	const shown = dirty.slice(0, 10).map(l => `    ${l}`).join('\n') + (dirty.length > 10 ? `\n    … and ${dirty.length - 10} more` : '');
	problems.push(`the working tree has ${dirty.length} change${dirty.length === 1 ? '' : 's'} beside HEAD, which gate:fast would test but the push does not send:\n${shown}\n` +
		'  Commit them, or set them aside (git stash -u), then push again.');
}
if (problems.length > 0) {
	console.error(`push refused: gate:fast cannot vouch for this push.\n- ${problems.join('\n- ')}`);
	process.exit(1);
}

console.log(`push-gate: testing HEAD ${head.slice(0, 8)}, clean, for ${sent.map(([ , , r ]) => r.replace(/^refs\/heads\//, '')).join(', ')}`);
const r = spawnSync(gate[0], gate.slice(1), { stdio : 'inherit' });
process.exit(r.status ?? 1);
