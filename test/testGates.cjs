var should = require('should');
var fs = require('fs'), os = require('os'), path = require('path'), child = require('child_process');

// The two test levels (test/README.md, "Two levels") are chosen by scripts, so the choice is tested like code: on
// small repositories and reports made here, through the scripts' real output and exit codes.
describe("Gates: the two test levels", function(){
	var scripts = path.join(__dirname, '..', 'scripts');
	// Inside a git hook (the pre-push hook runs this suite) git sets GIT_DIR and friends, and in a linked worktree
	// GIT_DIR is absolute: a `git init` or `git commit` in a temporary folder would then write to this repository.
	// Every git and script started here gets an environment without them, so it only ever sees its own folder.
	var env = Object.fromEntries(Object.entries(process.env).filter(function(e){ return !/^GIT_/.test(e[0]); }));
	var node = function(cwd, script, args){
		return child.spawnSync(process.execPath, [ path.join(scripts, script) ].concat(args), { cwd : cwd, encoding : 'utf8', env : env });
	};
	var tmp = function(){ return fs.mkdtempSync(path.join(os.tmpdir(), 'nurbs-gates-')); };
	var git = function(cwd){
		var args = Array.prototype.slice.call(arguments, 1);
		return child.execFileSync('git', [ '-c', 'user.name=t', '-c', 'user.email=t@example.com' ].concat(args), { cwd : cwd, encoding : 'utf8', env : env });
	};
	var write = function(dir, file, text){
		fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive : true });
		fs.writeFileSync(path.join(dir, file), text);
	};

	describe('gate-fast picks the @slow tests a change can reach', function(){
		var dir;
		beforeEach(function(){
			dir = tmp();
			git(dir, 'init', '-q', '-b', 'main');
			write(dir, 'src/solid/Fillet.ts', 'export const a = 1;\n');
			write(dir, 'src/core/Vec.ts', 'export const v = 1;\n');
			write(dir, 'test/testFillet.cjs', "it('rounds a box @slow'); // uses Fillet\n");
			write(dir, 'test/testFilletCorner.cjs', "it('a corner @slow'); // uses FilletCorner, not the other\n");
			write(dir, 'test/testQuick.cjs', "it('adds vectors'); // uses Fillet, but none of its tests is tagged\n");
			git(dir, 'add', '-A');
			git(dir, 'commit', '-q', '-m', 'base');
			git(dir, 'checkout', '-q', '-b', 'work');
		});
		afterEach(function(){ fs.rmSync(dir, { recursive : true, force : true }); });

		var picked = function(){
			var r = node(dir, 'gate-fast.mjs', [ '--onto', 'main', '--list' ]);
			r.status.should.equal(0, r.stderr);
			var m = /spec files: (.*)$/m.exec(r.stdout);
			return m[1] === 'none' ? [] : m[1].split(' ');
		};

		it('a source file brings the specs that name it as a whole word, and only those with @slow tests', function(){
			write(dir, 'src/solid/Fillet.ts', 'export const a = 2;\n');
			picked().should.eql([ 'testFillet.cjs' ]);
		});

		it('an uncommitted new spec, and a committed change to another, both count', function(){
			write(dir, 'test/testNew.cjs', "it('a new slow one @slow');\n");
			write(dir, 'test/testFilletCorner.cjs', "it('a corner, changed @slow');\n");
			git(dir, 'add', 'test/testFilletCorner.cjs');
			git(dir, 'commit', '-q', '-m', 'change');
			picked().should.eql([ 'testFilletCorner.cjs', 'testNew.cjs' ]);
		});

		it('a source file no spec names brings none', function(){
			write(dir, 'src/core/Vec.ts', 'export const v = 2;\n');
			picked().should.eql([]);
		});
	});

	describe('check-slow keeps the untagged tests fast', function(){
		var dir;
		beforeEach(function(){ dir = tmp(); });
		afterEach(function(){ fs.rmSync(dir, { recursive : true, force : true }); });

		var check = function(tests){
			var file = path.join(dir, 'report.json');
			fs.writeFileSync(file, JSON.stringify({ passes : tests, failures : [] }));
			return node(dir, 'check-slow.mjs', [ file ]);
		};
		var t = function(title, ms){ return { fullTitle : title, file : '/x/testA.cjs', duration : ms }; };

		it('fails on an untagged test of 5 s or more, and names it', function(){
			var r = check([ t('quick', 50), t('a long one', 5000), t('tagged @slow', 60000) ]);
			r.status.should.equal(1);
			r.stderr.should.match(/a long one \(5\.0 s\)/);
		});

		it('lists an untagged test between 3 and 5 s without failing, and a tagged test under 0.3 s', function(){
			var r = check([ t('near the line', 4999), t('fast now @slow', 299), t('slow @slow', 300) ]);
			r.status.should.equal(0, r.stderr);
			r.stdout.should.match(/near the line, tag it @slow if it stays there: testA\.cjs: near the line/);
			r.stdout.should.match(/fast now: testA\.cjs: fast now @slow/);
			r.stdout.should.not.match(/fast now: testA\.cjs: slow @slow/);
			r.stdout.should.match(/3 tests, 2 tagged @slow, 1 untagged at 3 to 5 s, 0 at 5 s or more/);
		});
	});
});
