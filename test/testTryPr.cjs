var should = require('should');
var fs = require('fs'), os = require('os'), path = require('path'), child = require('child_process');

// `npm run try-pr <n>` (scripts/try-pr.mjs) puts a pull request in a worktree of its own. What matters is what it does
// to the folders: the PR's head in the worktree, the checkout it runs from left alone, a second run that follows the
// PR, and a worktree's own changes never overwritten. Checked on small repositories made here, with a "pull/<n>/head"
// ref like GitHub's, through the script's real exit codes and git's own answers.
describe("try-pr: a pull request in a worktree of its own", function(){
	var script = path.join(__dirname, '..', 'scripts', 'try-pr.mjs');
	// inside a git hook git sets GIT_DIR and friends: without them, git here only ever sees its own folders
	var env = Object.fromEntries(Object.entries(process.env).filter(function(e){ return !/^GIT_/.test(e[0]); }));
	var git = function(cwd){
		var args = Array.prototype.slice.call(arguments, 1);
		return child.execFileSync('git', [ '-c', 'user.name=t', '-c', 'user.email=t@example.com' ].concat(args), { cwd : cwd, encoding : 'utf8', env : env }).trim();
	};
	var root, origin, main, wt;
	var tryPr = function(){
		var args = Array.prototype.slice.call(arguments);
		return child.spawnSync(process.execPath, [ script ].concat(args, [ '--checkout-only' ]),
			{ cwd : main, encoding : 'utf8', env : Object.assign({}, env, { TRY_PR_DIR : wt }) });
	};
	// a commit on the PR's branch in origin, and GitHub's ref for it
	var push = function(text){
		fs.writeFileSync(path.join(origin, 'part.txt'), text);
		git(origin, 'commit', '-q', '-am', text);
		var sha = git(origin, 'rev-parse', 'HEAD');
		git(origin, 'update-ref', 'refs/pull/7/head', sha);
		return sha;
	};

	beforeEach(function(){
		root = fs.mkdtempSync(path.join(os.tmpdir(), 'nurbs-try-pr-'));
		origin = path.join(root, 'origin'); main = path.join(root, 'main'); wt = path.join(root, 'worktrees', 'pr-7');
		fs.mkdirSync(origin);
		git(origin, 'init', '-q', '-b', 'main');
		fs.writeFileSync(path.join(origin, 'part.txt'), 'main\n');
		git(origin, 'add', '-A');
		git(origin, 'commit', '-q', '-m', 'main');
		git(root, 'clone', '-q', origin, main);
		git(origin, 'checkout', '-q', '-b', 'feature');
	});
	afterEach(function(){ fs.rmSync(root, { recursive : true, force : true }); });

	it('checks out the PR head in the worktree and leaves the checkout it runs from as it was', function(){
		var mainHead = git(main, 'rev-parse', 'HEAD');
		var pr = push('pr, first push\n');
		var r = tryPr('7');
		r.status.should.equal(0, r.stderr);
		git(wt, 'rev-parse', 'HEAD').should.equal(pr);
		fs.readFileSync(path.join(wt, 'part.txt'), 'utf8').should.equal('pr, first push\n');
		git(main, 'rev-parse', 'HEAD').should.equal(mainHead);
		git(main, 'rev-parse', '--abbrev-ref', 'HEAD').should.equal('main');
		git(main, 'status', '--porcelain').should.equal('');
		fs.readFileSync(path.join(main, 'part.txt'), 'utf8').should.equal('main\n');
	});

	it('a second run follows the PR to its new head', function(){
		push('pr, first push\n');
		tryPr('7').status.should.equal(0);
		var second = push('pr, second push\n');
		var r = tryPr('#7');
		r.status.should.equal(0, r.stderr);
		git(wt, 'rev-parse', 'HEAD').should.equal(second);
		r.stdout.should.match(/moved from [0-9a-f]{7} to PR #7's head/);
	});

	it("refuses to move a worktree that has changes of its own, and keeps them", function(){
		var first = push('pr, first push\n');
		tryPr('7').status.should.equal(0);
		fs.writeFileSync(path.join(wt, 'part.txt'), 'my edit\n');
		push('pr, second push\n');
		var r = tryPr('7');
		r.status.should.equal(1);
		r.stderr.should.match(/changes of its own/);
		git(wt, 'rev-parse', 'HEAD').should.equal(first);
		fs.readFileSync(path.join(wt, 'part.txt'), 'utf8').should.equal('my edit\n');
	});

	it('refuses a folder that is there but is no worktree of the repository', function(){
		push('pr\n');
		fs.mkdirSync(wt, { recursive : true });
		fs.writeFileSync(path.join(wt, 'mine.txt'), 'not git\n');
		var r = tryPr('7');
		r.status.should.equal(1);
		r.stderr.should.match(/is not a worktree/);
		fs.readdirSync(wt).should.eql([ 'mine.txt' ]);
	});

	it('makes the worktree again when its folder was deleted by hand', function(){
		push('pr, first push\n');
		tryPr('7').status.should.equal(0);
		fs.rmSync(wt, { recursive : true, force : true });
		var second = push('pr, second push\n');
		var r = tryPr('7');
		r.status.should.equal(0, r.stderr);
		git(wt, 'rev-parse', 'HEAD').should.equal(second);
	});

	it('never checks the PR out in the main checkout, even when TRY_PR_DIR names it', function(){
		var mainHead = git(main, 'rev-parse', 'HEAD');
		push('pr\n');
		var r = child.spawnSync(process.execPath, [ script, '7', '--checkout-only' ],
			{ cwd : main, encoding : 'utf8', env : Object.assign({}, env, { TRY_PR_DIR : main }) });
		r.status.should.equal(1);
		r.stderr.should.match(/the main checkout/);
		git(main, 'rev-parse', '--abbrev-ref', 'HEAD').should.equal('main');
		git(main, 'rev-parse', 'HEAD').should.equal(mainHead);
	});

	it('never moves a worktree it did not make for that PR', function(){
		var mine = git(main, 'rev-parse', 'HEAD');
		git(main, 'worktree', 'add', '-q', '--detach', wt, mine);
		push('pr\n');
		var r = tryPr('7');
		r.status.should.equal(1);
		r.stderr.should.match(/not made by try-pr/);
		git(wt, 'rev-parse', 'HEAD').should.equal(mine);
	});

	it("never moves PR 7's worktree to PR 8", function(){
		var first = push('pr 7\n');
		tryPr('7').status.should.equal(0);
		git(origin, 'update-ref', 'refs/pull/8/head', git(origin, 'rev-parse', 'main'));
		var r = tryPr('8');
		r.status.should.equal(1);
		r.stderr.should.match(/did not make for PR #8/);
		git(wt, 'rev-parse', 'HEAD').should.equal(first);
	});

	// npm ci runs the PR's `prepare`, which may set core.hooksPath in the configuration every worktree shares
	var failingInstall = function(){
		fs.writeFileSync(path.join(origin, 'package.json'), JSON.stringify({ name : 'p', version : '1.0.0',
			scripts : { prepare : 'git config core.hooksPath from-the-pr && exit 3' } }));
		fs.writeFileSync(path.join(origin, 'package-lock.json'), JSON.stringify({ name : 'p', version : '1.0.0',
			lockfileVersion : 3, requires : true, packages : { '' : { name : 'p', version : '1.0.0' } } }));
		git(origin, 'add', '-A');
		push('pr with an install that fails\n');
	};
	var tryBuild = function(){
		return child.spawnSync(process.execPath, [ script, '7', '--no-browser' ], { cwd : main, encoding : 'utf8',
			env : Object.assign({}, env, { TRY_PR_DIR : wt, TRY_PR_PORTS : path.join(root, 'ports.json') }) });
	};
	it('puts back the repository\'s own core.hooksPath when the install fails', function(){
		this.timeout(60000);
		failingInstall();
		git(main, 'config', 'core.hooksPath', 'mine');
		var r = tryBuild();
		r.status.should.equal(1);
		r.stderr.should.match(/npm ci failed/);
		git(main, 'config', '--local', 'core.hooksPath').should.equal('mine');
	});
	it('leaves core.hooksPath unset when it was unset, after a failed install', function(){
		this.timeout(60000);
		failingInstall();
		var r = tryBuild();
		r.status.should.equal(1);
		(function(){ git(main, 'config', '--local', 'core.hooksPath'); }).should.throw();
	});

	it('says so when the PR does not exist, and makes no worktree', function(){
		var r = tryPr('8');
		r.status.should.equal(1);
		r.stderr.should.match(/could not fetch pull\/8\/head/);
		fs.existsSync(wt).should.equal(false);
	});
});
