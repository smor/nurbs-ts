// Try a pull request on this machine without touching this checkout (#527): `npm run try-pr 523`.
//
// 1. Fetches the PR's head from GitHub (`pull/<n>/head`, so a PR from a fork works too) into refs/try-pr/<n>.
// 2. Checks it out, detached, in its own worktree, ~/worktrees/nurbs-ts-<n> (TRY_PR_DIR=<folder> moves it). This
//    checkout's branch, files and node_modules stay as they are. Run it again to bring the worktree to the PR's new
//    head; a worktree with changes of its own is refused rather than overwritten.
// 3. `npm ci` there when package-lock.json changed since its last install, then `npm run build` and `npm run editor`.
// 4. Serves editor/dist/index.html on http://127.0.0.1:<port>/ and opens it in the browser, until Ctrl-C.
//
// Why a server, not the file: the editor reopens the document it autosaved in the browser's storage, and file://
// pages share one storage, so a PR's build would open the document last edited in any other build (main's, another
// PR's). A port is an origin of its own with a storage of its own. The port is the PR's (40000 + n % 20000), so
// edits made while trying a PR are still there on the next run; `fresh` takes a new port, whose storage is empty, and
// the editor then opens on its first sample, or on the document named after the number.
//
// Usage (npm keeps words that start with "--" for itself unless they come after "--"):
//   npm run try-pr 523                 the PR in the editor, with what was autosaved for it
//   npm run try-pr 523 pottery         opens on the sample whose file or name contains "pottery" (implies fresh)
//   npm run try-pr 523 fresh           empty storage: the editor's first sample
//   npm run try-pr -- 523 --no-browser builds and serves, and prints the address
// From any folder: npm --prefix ~/dev/nurbs-ts run try-pr 523
//   --checkout-only   stops after the worktree is at the PR's head (no install, build or server)
//   --remote <name>   the remote to fetch from (default origin)
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, mkdirSync, realpathSync, statSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const die = (message, code = 1) => { console.error(`try-pr: ${message}`); process.exit(code); };
const USAGE = 'usage: npm run try-pr <pr number> [fresh | <sample word or .graph.json path>] [-- --no-browser --checkout-only --remote <name> --open <sample>]';

// ------------------------------------------------------------ arguments
const args = process.argv.slice(2);
let pr = null, sample = null, fresh = false, browser = true, checkoutOnly = false, remote = 'origin';
for (let i = 0; i < args.length; i++) {
	const a = args[i];
	if (a === '--') continue;
	else if (a === '--fresh' || a === 'fresh') fresh = true;
	else if (a === '--no-browser') browser = false;
	else if (a === '--checkout-only') checkoutOnly = true;
	else if (a === '--remote') { remote = args[++i] ?? die(USAGE, 2); }
	else if (a === '--open') { sample = args[++i] ?? die(USAGE, 2); }
	else if (a === '-h' || a === '--help') { console.log(USAGE); process.exit(0); }
	else if (a.startsWith('-')) die(`unknown option ${a}\n${USAGE}`, 2);
	else if (pr == null && /^#?\d+$/.test(a)) pr = Number(a.replace('#', ''));
	else if (sample == null) sample = a;
	else die(`unexpected argument ${JSON.stringify(a)}\n${USAGE}`, 2);
}
if (pr == null || pr <= 0) die(USAGE, 2);
if (sample != null) fresh = true;

// ------------------------------------------------------------ the worktree, at the PR's head
const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding : 'utf8', stdio : [ 'ignore', 'pipe', 'pipe' ] }).trim();
const run = (cwd, cmd, ...a) => {
	console.log(`\n$ ${[ cmd, ...a ].join(' ')}   (in ${cwd})`);
	const r = spawnSync(cmd, a, { cwd, stdio : 'inherit', shell : process.platform === 'win32' });
	if (r.status !== 0) die(`${cmd} ${a.join(' ')} failed (${r.status ?? r.signal})`);
};

let repo;
try { repo = git(process.cwd(), 'rev-parse', '--show-toplevel'); } catch { die('run it from a nurbs-ts checkout (or with npm --prefix <checkout>)'); }
// the main worktree (the first one git lists) names the folder, also when this runs from another worktree
const listed = () => git(repo, 'worktree', 'list', '--porcelain').split('\n')
	.filter(l => l.startsWith('worktree ')).map(l => path.resolve(l.slice('worktree '.length)));
// a worktree whose folder was deleted by hand is still listed until it is pruned: forget those first
git(repo, 'worktree', 'prune');
const mainTree = listed()[0];
const dir = path.resolve(process.env.TRY_PR_DIR ?? path.join(os.homedir(), 'worktrees', `${path.basename(mainTree)}-${pr}`));
const real = p => { try { return realpathSync(p); } catch { return path.resolve(p); } };
// never the checkout this runs from, nor the main one (507 links it as its kernel)
if ([ repo, mainTree ].some(t => real(t) === real(dir))) die(`${dir} is ${real(dir) === real(mainTree) ? 'the main checkout' : 'the checkout this runs from'}: a PR gets a worktree of its own (unset TRY_PR_DIR)`);
const ref = `refs/try-pr/${pr}`;

console.log(`try-pr: fetching PR #${pr} from ${remote}`);
try { git(repo, 'fetch', '--quiet', remote, `+refs/pull/${pr}/head:${ref}`); }
catch (e) { die(`could not fetch pull/${pr}/head from ${remote}: ${String(e.stderr ?? e.message).trim()}`); }
const head = git(repo, 'rev-parse', ref);

// a folder is "ours" when git lists it as a worktree of this repository
const known = listed().some(w => w === dir || real(w) === real(dir));
if (!known && existsSync(dir)) die(`${dir} exists and is not a worktree of ${repo}: move it, or set TRY_PR_DIR`);

let before = null;
if (!known) {
	mkdirSync(path.dirname(dir), { recursive : true });
	git(repo, 'worktree', 'add', '--quiet', '--detach', dir, head);
	console.log(`try-pr: new worktree ${dir}`);
} else {
	const changes = git(dir, 'status', '--porcelain', '--untracked-files=normal');
	if (changes !== '') die(`${dir} has changes of its own, kept as they are:\n${changes}\ncommit, stash or remove them, then run again`);
	before = git(dir, 'rev-parse', 'HEAD');
	if (before !== head) git(dir, 'checkout', '--quiet', '--detach', head);
}
const subject = git(dir, 'log', '-1', '--format=%h %s (%cr)', head);
console.log(before == null || before === head
	? `try-pr: ${dir} is at PR #${pr}: ${subject}`
	: `try-pr: ${dir} moved from ${before.slice(0, 7)} to PR #${pr}'s head: ${subject}`);
if (checkoutOnly) process.exit(0);

// ------------------------------------------------------------ install (when the lock changed), build, editor
const lock = path.join(dir, 'package-lock.json');
const stamp = path.join(dir, 'node_modules', '.try-pr-lock');
const lockHash = existsSync(lock) ? createHash('sha256').update(readFileSync(lock)).digest('hex') : '';
if (!existsSync(stamp) || readFileSync(stamp, 'utf8') !== lockHash) {
	run(dir, 'npm', 'ci', '--no-audit', '--no-fund');
	writeFileSync(stamp, lockHash);
} else console.log('try-pr: package-lock.json unchanged since the last install, no npm ci');
run(dir, 'npm', 'run', '--silent', 'build');

// the document to open on: a path, or a word found in a sample's file name or in its meta.name
let start = null;
if (sample != null) {
	const asPath = path.resolve(dir, sample);
	if (/\.graph\.json$/.test(sample) && existsSync(asPath) && statSync(asPath).isFile()) start = asPath;
	else {
		const files = git(dir, 'ls-files', '--', 'editor/samples/*.graph.json', 'test/fixtures/*.graph.json').split('\n').filter(Boolean);
		const word = sample.toLowerCase();
		const name = f => { try { return String(JSON.parse(readFileSync(path.join(dir, f), 'utf8')).meta?.name ?? ''); } catch { return ''; } };
		const hits = files.filter(f => f.toLowerCase().includes(word) || name(f).toLowerCase().includes(word));
		if (hits.length === 0) die(`no sample matches ${JSON.stringify(sample)} in editor/samples or test/fixtures`);
		if (hits.length > 1) die(`${hits.length} samples match ${JSON.stringify(sample)}, say which:\n  ${hits.slice(0, 20).join('\n  ')}`);
		start = path.join(dir, hits[0]);
	}
	console.log(`try-pr: the editor opens on ${path.relative(dir, start)}`);
}
const env = { ...process.env };
if (start != null) env.EDITOR_START = start; else delete env.EDITOR_START;
console.log(`\n$ npm run editor   (in ${dir})`);
const built = spawnSync('npm', [ 'run', '--silent', 'editor' ], { cwd : dir, stdio : 'inherit', env, shell : process.platform === 'win32' });
if (built.status !== 0) die('npm run editor failed');
const page = path.join(dir, 'editor', 'dist', 'index.html');

// ------------------------------------------------------------ serve and open
const openBrowser = url => {
	if (!browser) return;
	const [ cmd, ...a ] = process.platform === 'darwin' ? [ 'open', url ] : process.platform === 'win32' ? [ 'cmd', '/c', 'start', '', url ] : [ 'xdg-open', url ];
	const r = spawnSync(cmd, a, { stdio : 'ignore' });
	if (r.status !== 0) console.log(`try-pr: open ${url} in your browser`);
};
const WHO = '/.try-pr';
const server = http.createServer((req, res) => {
	const url = (req.url ?? '/').split('?')[0];
	if (url === WHO) { res.writeHead(200, { 'content-type' : 'text/plain' }); res.end(dir); return; }
	if (url !== '/' && url !== '/index.html') { res.writeHead(404); res.end(); return; }
	// read on each request: a later run's build is what a reload shows
	res.writeHead(200, { 'content-type' : 'text/html; charset=utf-8', 'cache-control' : 'no-store' });
	res.end(readFileSync(page));
});
const port = fresh ? 0 : 40000 + pr % 20000;
server.on('error', e => {
	if (e.code !== 'EADDRINUSE') die(`could not serve on port ${port}: ${e.message}`);
	// a server is already on the PR's port: when it is an earlier try-pr of this PR, it serves the new build already
	const url = `http://127.0.0.1:${port}/`;
	http.get(url + WHO.slice(1), res => {
		let body = '';
		res.on('data', c => body += c);
		res.on('end', () => {
			if (body.trim() !== dir) die(`port ${port} is taken by another program; add "fresh" to use a free one`);
			console.log(`\ntry-pr: an earlier run serves this worktree at ${url}: it shows the new build on reload`);
			openBrowser(url);
			process.exit(0);
		});
	}).on('error', () => die(`port ${port} is taken by another program; add "fresh" to use a free one`));
});
server.listen(port, '127.0.0.1', () => {
	const url = `http://127.0.0.1:${server.address().port}/`;
	console.log(`\ntry-pr: PR #${pr} (${subject}) in the editor at ${url}`);
	console.log(fresh ? 'try-pr: a new address, so the editor starts with an empty storage'
		: 'try-pr: this address keeps what you edit for this PR; add "fresh" (or a sample name) to start clean');
	console.log('try-pr: Ctrl-C stops the server. The worktree stays; remove it with:');
	console.log(`  git -C ${repo} worktree remove ${dir}`);
	openBrowser(url);
});
