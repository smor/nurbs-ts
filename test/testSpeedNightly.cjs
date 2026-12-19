var should = require('should');
var fs = require('fs');
var path = require('path');
var url = require('url');
var os = require('os');
var cp = require('child_process');
var budget = require('./support/budget.cjs');

// The nightly speed table on main (#371): which samples a change can make slower (the coverage map), whether the
// machine is quiet, the verdict on a row (both orders slower and past the self-test's spread, at any size), and the
// issues it opens. GitHub is never reached: every run here puts a fake `gh` first on the PATH, which records its calls.

var root = path.join(__dirname, '..');
var mod = function (f) { return import(url.pathToFileURL(path.join(root, 'scripts', f)).href); };
var env = Object.fromEntries(Object.entries(process.env).filter(function (e) { return !/^GIT_/.test(e[0]); }));
var git = function (cwd) {
	return cp.execFileSync('git', [ '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false' ].concat(Array.prototype.slice.call(arguments, 1)), { cwd : cwd, encoding : 'utf8', env : env }).trim();
};
var write = function (dir, file, text) { fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive : true }); fs.writeFileSync(path.join(dir, file), text); };
var BOX = 'Box less a cone, rounded';

// a folder of fake commands: `gh` keeps its issues in a JSON file and records every call with the body it was given;
// `ps` prints the listing given (tests of the refusal)
var fakeBin = function (dir, psLines) {
	var bin = path.join(dir, 'bin');
	fs.mkdirSync(bin, { recursive : true });
	fs.writeFileSync(path.join(bin, 'gh'), '#!' + process.execPath + '\n' + [
		"const fs = require('fs'), path = require('path');",
		"const dir = process.env.FAKE_GH_DIR, a = process.argv.slice(2), at = k => a[a.indexOf(k) + 1];",
		"const file = path.join(dir, 'issues.json'), issues = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];",
		"const body = a.includes('--body-file') ? fs.readFileSync(at('--body-file'), 'utf8') : null;",
		"fs.appendFileSync(path.join(dir, 'calls.jsonl'), JSON.stringify({ args: a, body }) + '\\n');",
		"const save = () => fs.writeFileSync(file, JSON.stringify(issues));",
		"if (a[0] === 'issue' && a[1] === 'list') process.stdout.write(JSON.stringify(issues.filter(i => i.state === 'open').map(i => ({ number: i.number, body: i.body }))));",
		"else if (a[0] === 'issue' && a[1] === 'create') { const n = 900 + issues.length; issues.push({ number: n, title: at('--title'), body, state: 'open', labels: a.filter((x, i) => a[i - 1] === '--label'), comments: [] }); save(); process.stdout.write('https://github.com/o/r/issues/' + n + '\\n'); }",
		"else if (a[0] === 'issue' && a[1] === 'comment') { issues.find(i => i.number === Number(a[2])).comments.push(body); save(); }",
		"else if (a[0] === 'issue' && a[1] === 'close') { issues.find(i => i.number === Number(a[2])).state = 'closed'; save(); }",
		"else { console.error('fake gh: ' + a.join(' ')); process.exit(1); }",
	].join('\n') + '\n', { mode : 0o755 });
	if (psLines) fs.writeFileSync(path.join(bin, 'ps'), '#!/bin/sh\ncat <<\'EOF\'\n' + psLines.join('\n') + '\nEOF\n', { mode : 0o755 });
	return bin;
};
var calls = function (dir) {
	var f = path.join(dir, 'calls.jsonl');
	return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').map(JSON.parse) : [];
};

describe('the nightly speed table (#371)', function () {
	this.timeout(budget(600000));
	var Sel, Q, R, N, S;

	before(async function () {
		Sel = await mod('speed/select.mjs');
		Q = await mod('speed/quiet.mjs');
		R = await mod('speed/report.mjs');
		N = await mod('speed/nightly.mjs');
		S = await mod('check-page/speed.mjs');
	});

	describe('which samples a change can make slower', function () {
		var A = 'a'.repeat(40), B = 'b'.repeat(40);
		var titles = [ 'Fillet one', 'Fillet two', 'Boolean only', 'New sample' ];
		var map = function (commit) {
			return { version : Sel.MAP_VERSION, commit : commit, samples : {
				'Fillet one' : { edit : 'nodes.r.in.value', ms : 100, files : [ 'src/core/Vec.ts', 'src/geom/Fillet.ts', 'src/model/Graph.ts' ] },
				'Fillet two' : { edit : 'nodes.r.in.value', ms : 300, files : [ 'src/core/Vec.ts', 'src/geom/Fillet.ts', 'src/solid/Brep.ts' ] },
				'Boolean only' : { edit : 'nodes.h.in.value', ms : 200, files : [ 'src/core/Vec.ts', 'src/solid/Brep.ts', 'src/solid/BrepBoolean.ts' ] },
			} };
		};
		var pick = function (changed, maps) { return Sel.select({ titles : titles, changed : changed, maps : maps || { before : map(B), after : map(A) }, commits : { before : B, after : A } }); };
		var names = function (list) { return list.map(function (x) { return x.title; }); };

		it('a change to src/geom/Fillet.ts times every sample whose edit runs it, the one not in the maps, and no other', function () {
			var c = pick([ 'src/geom/Fillet.ts', 'docs/x.md' ]);
			names(c.timed).should.eql([ 'Fillet one', 'Fillet two', 'New sample' ]);
			c.timed[0].why.should.equal('its edit runs src/geom/Fillet.ts');
			c.timed[2].why.should.equal('its edit is not in both coverage maps');
			names(c.skipped).should.eql([ 'Boolean only' ]);
			c.skipped[0].why.should.equal('none of the 3 source files its edit runs changed');
			should(c.all).be.null();
		});

		it('a change to the Boolean code times only the samples that run the Boolean (the acceptance of #371)', function () {
			names(pick([ 'src/solid/BrepBoolean.ts' ]).timed).should.eql([ 'Boolean only', 'New sample' ]);
		});

		it('a file only the old code ran still counts: both maps are read', function () {
			var before = map(B);
			before.samples['Fillet one'].files.push('src/geom/Gone.ts');
			names(pick([ 'src/geom/Gone.ts' ], { before : before, after : map(A) }).timed).should.eql([ 'Fillet one', 'New sample' ]);
		});

		[ 'src/core/Vec.ts', 'src/engine/Engine.ts' ].forEach(function (f) {
			it('a change to shared code (' + f + ') times every sample', function () {
				var c = pick([ f ]);
				names(c.timed).should.eql(titles);
				c.all.should.equal('a change to shared code (' + f + ')');
			});
		});

		[ 'package-lock.json', 'tsconfig.json', 'packages/sketch/package.json' ].forEach(function (f) {
			it('a change to the build\'s settings (' + f + ') times every sample', function () {
				pick([ f ]).all.should.equal('a change to the build\'s settings (' + f + ')');
			});
		});

		it('with the map deleted, or made at another commit, or of another format, every sample is timed', function () {
			var c = pick([ 'src/solid/BrepBoolean.ts' ], { before : null, after : map(A) });
			names(c.timed).should.eql(titles);
			c.all.should.match(/^there is no coverage map of the last timed night \(bbbbbbbb\)$/);
			pick([ 'src/solid/BrepBoolean.ts' ], { before : map(A), after : map(A) }).all.should.match(/was made at aaaaaaaa, not at bbbbbbbb/);
			var old = map(A);
			old.version = 0;
			pick([], { before : map(B), after : old }).all.should.match(/of format 0/);
		});

		it('a change outside the library (docs, tests, scripts) times nothing but a sample not in the maps, and says why', function () {
			var c = pick([ 'docs/check-pages.md', 'test/testFillet.cjs', 'scripts/speed/nightly.mjs' ]);
			names(c.timed).should.eql([ 'New sample' ]);
			c.skipped.map(function (x) { return x.why; }).should.eql([ 'no source file changed', 'no source file changed', 'no source file changed' ]);
		});

		it('a built file stands for its source file, and only a function that ran counts', async function () {
			var M = await mod('speed/map.mjs');
			var r = '/repo';
			M.sourceOf(r, 'file:///repo/dist/geom/Fillet.js').should.equal('src/geom/Fillet.ts');
			M.sourceOf(r, 'file:///repo/packages/sketch/dist/Solve.js').should.equal('packages/sketch/src/Solve.ts');
			should(M.sourceOf(r, 'file:///repo/node_modules/cdt2d/cdt2d.js')).be.null();
			should(M.sourceOf(r, 'node:internal/timers')).be.null();
			var fn = function (count) { return { functionName : 'f', ranges : [ { startOffset : 0, endOffset : 9, count : count } ] }; };
			M.filesRun(r, { result : [
				{ url : 'file:///repo/dist/geom/Fillet.js', functions : [ fn(0), fn(3) ] },
				{ url : 'file:///repo/dist/solid/Brep.js', functions : [ fn(0), fn(0) ] },
				{ url : 'file:///repo/dist/core/Vec.js', functions : [ fn(1) ] },
			] }).should.eql([ 'src/core/Vec.ts', 'src/geom/Fillet.ts' ]);
		});
	});

	describe('the coverage map read from a real edit', function () {
		it('the box\'s edit runs the Boolean and the fillet and not the STEP writer, and a change to the Boolean then times the box @slow', async function () {
			var M = await mod('speed/map.mjs');
			var map = await M.makeMap(root, { only : BOX });
			map.version.should.equal(Sel.MAP_VERSION);
			map.commit.should.equal(git(root, 'rev-parse', 'HEAD'));
			var e = map.samples[BOX];
			should(e.error).be.undefined();
			e.edit.should.equal('nodes.h.in.value');
			e.ms.should.be.above(0);
			// what a box less a cone, rounded must run, and what an edit of it cannot (the STEP writer runs on export only)
			[ 'src/solid/BrepBoolean.ts', 'src/solid/Fillet.ts', 'src/engine/Engine.ts', 'src/model/Graph.ts' ].forEach(function (f) { e.files.should.containEql(f); });
			e.files.should.not.containEql('src/io/Step.ts');
			e.files.forEach(function (f) { fs.existsSync(path.join(root, f)).should.be.true(f); });
			// the real map, as both nights' maps: the Boolean times the box, the STEP writer does not
			var both = { before : map, after : map }, commits = { before : map.commit, after : map.commit };
			Sel.select({ titles : [ BOX ], changed : [ 'src/solid/BrepBoolean.ts' ], maps : both, commits : commits }).timed.map(function (x) { return x.title; }).should.eql([ BOX ]);
			Sel.select({ titles : [ BOX ], changed : [ 'src/io/Step.ts' ], maps : both, commits : commits }).skipped.map(function (x) { return x.title; }).should.eql([ BOX ]);
		});
	});

	describe('a quiet machine', function () {
		var procs = [
			{ pid : 50, ppid : 1, command : '/bin/zsh -lc cd "/repo" && npx --no-install wb nightly; cd .claude/nightly && npm run --silent speed:nightly' },
			{ pid : 100, ppid : 50, command : 'node scripts/speed/nightly.mjs' },
			{ pid : 101, ppid : 100, command : 'node scripts/check-page/speed.mjs --root a --before b' },
			{ pid : 102, ppid : 101, command : 'node scripts/check-page/speed-child.mjs' },
			{ pid : 60, ppid : 50, command : 'node node_modules/.bin/mocha --grep @slow' },
			{ pid : 200, ppid : 1, command : 'node scripts/gate-full.mjs --report out/r.json' },
			{ pid : 201, ppid : 200, command : 'node node_modules/.bin/tsc -p .' },
			{ pid : 300, ppid : 1, command : '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome --headless=new --remote-debugging-port=0' },
			{ pid : 400, ppid : 1, command : 'vim notes.md' },
		];

		it('names the gate, the build, the test run beside the night job and the headless browser, never the table\'s own processes or its ancestors', function () {
			var found = Q.busy({ procs : procs, self : 100 });
			found.length.should.equal(4);
			found[0].should.match(/^a test run \(pid 60: /);
			found[1].should.match(/^a gate \(pid 200: node scripts\/gate-full\.mjs/);
			found[2].should.match(/^a TypeScript build \(pid 201/);
			found[3].should.match(/^a headless browser \(pid 300/);
			found.join('\n').should.not.match(/speed|wb nightly|vim/);
		});

		it('reads ps\'s listing, counts another repository\'s workbench slot, and a high load only when asked', function () {
			var listed = Q.parsePs('  100    50 node scripts/speed/nightly.mjs\n   50     1 zsh\n  777     1 npm run gate:fast\n');
			listed.should.eql([ { pid : 100, ppid : 50, command : 'node scripts/speed/nightly.mjs' }, { pid : 50, ppid : 1, command : 'zsh' }, { pid : 777, ppid : 1, command : 'npm run gate:fast' } ]);
			var quiet = [ { pid : 100, ppid : 50, command : 'node x' }, { pid : 50, ppid : 1, command : 'zsh' } ];
			Q.busy({ procs : quiet, self : 100, slots : [ { pid : 50, repo : 'nurbs-ts' } ] }).should.eql([]);
			Q.busy({ procs : quiet, self : 100, slots : [ { pid : 999, repo : '507', label : 'gate' } ] }).should.eql([ 'a workbench job of 507 holds a slot: pid 999, gate' ]);
			Q.busy({ procs : quiet, self : 100, load : { avg : 6, cores : 10 } }).should.eql([ 'the load is 6.00 on 10 cores (busy from 5.0)' ]);
			Q.busy({ procs : quiet, self : 100, load : { avg : 2, cores : 10 } }).should.eql([]);
		});

		it('the table refuses to start while a heavy job is running, says so, and times nothing (exit 3)', function () {
			var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'speed-nightly-busy-'));
			try {
				var repo = path.join(dir, 'repo');
				fs.mkdirSync(repo);
				git(repo, 'init', '-q', '-b', 'main');
				write(repo, 'src/a.ts', 'export const a = 1;\n');
				git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'one');
				write(repo, 'src/a.ts', 'export const a = 2;\n');
				git(repo, 'commit', '-qam', 'two (#5)');
				var bin = fakeBin(dir, [ '  4242     1 node scripts/gate-full.mjs --report out/x.json' ]);
				var r = cp.spawnSync(process.execPath, [ path.join(root, 'scripts/speed/nightly.mjs'), '--repo', 'o/r', '--before', 'HEAD~1', '--state', path.join(dir, 'state'), '--work', path.join(dir, 'work'), '--wait', '0' ],
					{ cwd : repo, encoding : 'utf8', env : Object.assign({}, env, { PATH : bin + path.delimiter + env.PATH, FAKE_GH_DIR : dir, WB_SLOTS_DIR : path.join(dir, 'slots') }) });
				r.status.should.equal(N.REFUSED, r.stdout + r.stderr);
				r.stdout.should.match(/^speed:nightly: refused: the machine stayed busy for 0 minutes \(a gate \(pid 4242: node scripts\/gate-full\.mjs --report out\/x\.json\)/m);
				r.stdout.should.match(/nothing timed/);
				fs.existsSync(path.join(dir, 'work')).should.be.false();
				fs.existsSync(path.join(dir, 'state', 'state.json')).should.be.false();
				fs.readFileSync(path.join(dir, 'state', 'latest.md'), 'utf8').should.match(/refused: the machine stayed busy/);
				calls(dir).map(function (c) { return c.args.slice(0, 2).join(' '); }).should.eql([ 'issue list' ]);
			} finally {
				fs.rmSync(dir, { recursive : true, force : true });
			}
		});

		it('waits while the machine is busy, saying why once, and goes on once it is quiet', async function () {
			var answers = [ [ 'a gate (pid 1: x)' ], [ 'a gate (pid 1: x)' ], [] ], logged = [];
			var why = await N.waitQuiet({ quiet : function () { return answers.shift(); }, budget : 1000, poll : 1, log : function (m) { logged.push(m); } });
			why.should.eql([]);
			logged.should.eql([ 'waiting, the machine is busy: a gate (pid 1: x)', 'the machine is quiet again' ]);
		});
	});

	describe('the verdict on a row, and its issue', function () {
		var row = function (bf, af, added) {
			return { title : BOX, runs : 42, added : added, before : { median : 100 }, after : { median : 100 * (1 + added) },
				orders : { beforeFirst : { runs : 21, before : 100, after : 100 * (1 + bf), added : bf }, afterFirst : { runs : 21, before : 100, after : 100 * (1 + af), added : af } } };
		};
		var st = { beforeFirst : 0.003, afterFirst : -0.004 };

		it('a row is slower when both orders are slower and the balanced value is past the self-test\'s spread, at any size: no 5% allowance', function () {
			R.spreadOf(st).should.equal(0.004);
			var v = R.verdict(row(0.006, 0.005, 0.0055), st);
			v.slower.should.be.true();
			v.why.should.equal('both orders slower (+0.60% and +0.50%) and the balanced +0.55% past the self-test\'s ±0.40%');
			R.verdict(row(0.08, -0.002, 0.039), st).slower.should.be.false();
			R.verdict(row(0.08, -0.002, 0.039), st).why.should.match(/do not both read slower/);
			R.verdict(row(0.004, 0.003, 0.0035), st).slower.should.be.false();
			R.verdict(row(0.004, 0.003, 0.0035), st).why.should.match(/within the self-test's ±0\.40%/);
			R.verdict(row(-0.1, -0.1, -0.1), st).slower.should.be.false();
		});

		it('the before build drew the sample only with a mesh at every edit, a different one at each (#461)', function () {
			S.beforeDraws([ [ 'p:1', 'p:2' ], [ 'p:3', 'p:4' ] ], [ 'p:2', 'p:4' ]).should.eql({ ok : true, why : null });
			// no mesh: the answer of a build older than the sample's node type
			S.beforeDraws([ [ '', '' ], [ 'p:3', '' ] ], [ '', '' ]).should.eql({ ok : false, why : '3 of its 4 edits gave no mesh' });
			// the same mesh for two values: the edit did not reach what it draws
			S.beforeDraws([ [ 'p:1', 'p:1' ] ], [ 'p:1' ]).should.eql({ ok : false, why : 'two edits of pair 1 gave the same mesh' });
			S.beforeDraws([ [ 'p:1', 'p:2' ], [ 'p:3', 'p:2' ] ], [ 'p:2', 'p:2' ]).should.eql({ ok : false, why : 'two timed edits gave the same mesh' });
		});

		it('the before build drew the sample only with the same parts as the after build at every edit (#467)', function () {
			S.sameParts([ { before : [ 'A', 'B' ], after : [ 'A', 'B' ] }, { before : [ '' ], after : [ '' ] } ]).should.eql({ ok : true, why : null });
			S.sameParts([ { before : [ 'A', 'B' ], after : [ 'A', 'B' ] }, { before : [ 'A' ], after : [ 'A', 'B' ] } ])
				.should.eql({ ok : false, why : 'at edit 2 of 2, it does not draw "B", which the after build draws' });
			S.sameParts([ { before : [ '', 'C' ], after : [ 'A' ] } ])
				.should.eql({ ok : false, why : 'at edit 1 of 1, it does not draw "A", which the after build draws, and it draws the result, "C", which the after build does not' });
			// meshes all there and all distinct, but one part fewer: no verdict, naming the part
			S.beforeDraws([ [ 'A:1,B:1', 'A:2,B:1' ] ], [ 'A:2,B:1' ], [ { before : [ 'A' ], after : [ 'A', 'B' ] } ])
				.should.eql({ ok : false, why : 'at edit 1 of 1, it does not draw "B", which the after build draws' });
		});

		it('a shelf whose before build cannot build one part gives no verdict, naming the part, on the engine\'s real replies (#467) @slow', async function () {
			this.timeout(budget(60000));
			var lib = require('../dist/index.js');
			// the before build as an older one would be: the same engine, but output "B" uses a node type it does not know
			var blind = Object.assign({}, lib, { Engine : { serve : function (port) {
				var e = new lib.Engine(), graph = e.graph, evaluate = graph.evaluate.bind(graph);
				graph.evaluate = function (doc, o) {
					if (o && o.output === 'B') throw new Error('Graph: unknown node type "primitive/new" in "b"');
					return evaluate(doc, o);
				};
				return lib.Engine.serve(port, e);
			} } });
			var doc = { version : 2, view : { shelf : {} },
				nodes : { a : { type : 'primitive/box', in : { width : 30, depth : 20, height : 10 } }, b : { type : 'primitive/cylinder', in : { radius : 12, height : 25 } } },
				outputs : { A : '@a', B : '@b' } };
			var edit = { keys : [ 'nodes', 'a', 'in', 'width' ], path : 'nodes.a.in.width', base : 30 };
			var r = await S.measureSample({ title : 'two parts', group : 'test', doc : doc }, { before : blind, after : lib }, { runs : 2, warmups : 0, edit : edit, pause : 0 });
			// the before build's meshes are there and distinct (#461 alone would pass it), but it drew A without B
			r.distinct.should.be.true();
			r.beforeDraws.ok.should.be.false();
			r.beforeDraws.why.should.match(/^at edit 1 of \d+, it does not draw "B", which the after build draws$/);
			// the same engine on both sides draws the same parts
			var same = await S.measureSample({ title : 'two parts', group : 'test', doc : doc }, { before : lib, after : lib }, { runs : 2, warmups : 0, edit : edit, pause : 0 });
			same.beforeDraws.should.eql({ ok : true, why : null });
		});

		it('finds the pull requests merged since the last timed night, merged or squashed', function () {
			var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'speed-prs-'));
			try {
				git(dir, 'init', '-q', '-b', 'main');
				write(dir, 'a', '1'); git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'base');
				var base = git(dir, 'rev-parse', 'HEAD');
				git(dir, 'checkout', '-q', '-b', 'topic'); write(dir, 'b', '1'); git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'work');
				git(dir, 'checkout', '-q', 'main');
				git(dir, 'merge', '-q', '--no-ff', 'topic', '-m', 'Merge pull request #12 from o/topic\n\nMake the fillet rounder');
				write(dir, 'c', '1'); git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'Cut faster (#13)');
				write(dir, 'd', '1'); git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'A direct commit');
				R.mergedSince(dir, base, 'HEAD', env).should.eql([ { number : 12, title : 'Make the fillet rounder' }, { number : 13, title : 'Cut faster' } ]);
			} finally {
				fs.rmSync(dir, { recursive : true, force : true });
			}
		});

		it('the issue names the sample, the numbers and the pull requests, and its marker finds it again', function () {
			var r = row(0.03, 0.02, 0.025), v = Object.assign(R.verdict(r, st), { selfTest : st });
			var t = R.issueText({ row : r, v : v, commits : { before : 'b'.repeat(40), after : 'a'.repeat(40) }, prs : [ { number : 12, title : 'Make the fillet rounder' } ], night : '2026-12-14', settings : '42 runs over 21 pairs of processes' });
			t.title.should.equal('Speed: "Box less a cone, rounded" is slower on main since bbbbbbbb (+2.50%)');
			t.body.should.match(/\*\*Box less a cone, rounded\*\* on main aaaaaaaa against bbbbbbbb/);
			t.body.should.match(/\| before first \(21 runs\) \| 100\.0 ms \| 103\.0 ms \| \+3\.00% \|/);
			t.body.should.match(/\| after first \(21 runs\) \| 100\.0 ms \| 102\.0 ms \| \+2\.00% \|/);
			t.body.should.match(/\*\*\+2\.50%\*\*/);
			t.body.should.match(/^- #12 Make the fillet rounder$/m);
			t.body.should.match(/## Seen[\s\S]*## Why[\s\S]*## Wanted[\s\S]*## Tests[\s\S]*## Acceptance[\s\S]*## Size\nsmall$/);
			R.readMarker(t.body).should.eql({ title : BOX, before : 'b'.repeat(40) });
			should(R.readMarker('no marker here')).be.null();
		});
	});

	describe('a night with a slower build, and the next night', function () {
		var dir, repo, beforeDir, A, B, bin, state, titles;

		// 10 runs of a 200 ms edit of one build against itself, with a little noise: a passing self-test, as
		// test/testSceneSpeed.cjs makes one, since a busy machine running the other tests in parallel could otherwise
		// refuse it; the rows themselves are measured for real
		var fakeSelfTest = function (title) {
			var before = [], after = [], noise = [ 0, 1, -1, 2, 0, -2, 1, 0, -1, 1 ];
			for (var j = 0; j < 10; j++) { before.push(200 + noise[j]); after.push(200 - noise[j]); }
			var b = S.balanced(before, after), orders = { beforeFirst : b.beforeFirst, afterFirst : b.afterFirst };
			return Object.assign({ title : title, edit : 'nodes.h.in.value', runs : 10, orders : orders, added : b.added }, S.selfTestVerdict(orders));
		};

		// a build of `dir` whose dist/ is this checkout's, with a busy loop of SLOW_MS in every request the engine handles,
		// in the table's own processes only (speed-child.mjs: the test's process loads the same library). 80 ms was too
		// little on a busy machine: in a 4-core cloud container running gate:fast's other tests, the box's edit took about
		// 590 ms and one order of 4 runs read it not slower (balanced +13.63%, 2026-12-15, #442), so night 1 opened no
		// issue. 500 ms is close to the whole edit, which the noise between two runs of one order does not reach.
		// `blind` instead answers every request at once with no mesh, as a build older than a sample's node type does
		// (#461: beb3f043 and the sketch node)
		var SLOW_MS = 500;
		var built = function (d, slow, blind) {
			var real = JSON.stringify(url.pathToFileURL(path.join(root, 'dist', 'index.js')).href);
			fs.mkdirSync(path.join(d, 'dist'), { recursive : true });
			var wrap = function (body) { return 'import * as L from ' + real + ';\nif (process.argv[1] && process.argv[1].endsWith("speed-child.mjs")) {\n\tconst handle = L.Engine.prototype.handle;\n\t' + body + '\n}\nexport * from ' + real + ';\n'; };
			fs.writeFileSync(path.join(d, 'dist', 'index.js'), slow
				? wrap('L.Engine.prototype.handle = function (...a) { const t = performance.now(); while (performance.now() - t < ' + SLOW_MS + '); return handle.apply(this, a); };')
				: blind
					? wrap('L.Engine.prototype.handle = function (req, send) { return handle.call(this, req, (r, ...t) => send(r && (r.kind === "result" || r.kind === "part") ? { ...r, scene: undefined, pos: undefined } : r, ...t)); };')
					: 'export * from ' + real + ';\n');
			if (!fs.existsSync(path.join(d, 'node_modules'))) fs.symlinkSync(path.join(root, 'node_modules'), path.join(d, 'node_modules'));
			var t = Date.now() / 1000 - 100;
			[ 'src/a.ts', 'src/geom/Fillet.ts', 'tsconfig.json' ].forEach(function (f) { fs.utimesSync(path.join(d, f), t, t); });
		};

		before(async function () {
			dir = fs.mkdtempSync(path.join(os.tmpdir(), 'speed-nightly-'));
			repo = path.join(dir, 'repo');
			fs.mkdirSync(repo);
			git(repo, 'init', '-q', '-b', 'main');
			write(repo, 'src/a.ts', 'export const a = 1;\n');
			write(repo, 'src/geom/Fillet.ts', 'export const f = 1;\n');
			write(repo, 'tsconfig.json', '{}\n');
			write(repo, 'package.json', '{"type":"module"}\n');
			write(repo, '.gitignore', 'dist/\nnode_modules\n');
			// the editor's samples, and the files editor/samples.ts imports, which the table bundles from its root
			var copy = function (f) { write(repo, f, fs.readFileSync(path.join(root, f))); };
			[ 'editor/samples.ts', 'editor/sample.ts', 'test/fixtures/formats/crank.graph.json', 'test/fixtures/507/A-pin-overhanging-window.graph.json',
				'test/fixtures/507/D-six-windows.graph.json', 'test/fixtures/507/E-flush-union.graph.json' ].forEach(copy);
			var walk = function (d) { fs.readdirSync(path.join(root, d), { withFileTypes : true }).forEach(function (e) { if (e.isDirectory()) walk(d + '/' + e.name); else copy(d + '/' + e.name); }); };
			walk('editor/samples');
			git(repo, 'add', '-A');
			git(repo, 'commit', '-q', '-m', 'The samples (#1)');
			B = git(repo, 'rev-parse', 'HEAD');
			write(repo, 'src/geom/Fillet.ts', 'export const f = 2; // slower\n');
			git(repo, 'commit', '-qam', 'Round the fillet again (#77)');
			A = git(repo, 'rev-parse', 'HEAD');
			beforeDir = path.join(dir, 'before');
			git(repo, 'worktree', 'add', '-q', '--detach', beforeDir, B);
			built(repo, true);
			built(beforeDir, false);
			bin = fakeBin(dir);
			// the coverage maps of both commits: only the box runs src/geom/Fillet.ts
			state = path.join(dir, 'state');
			fs.mkdirSync(state);
			titles = (await S.loadSamples(repo)).map(function (s) { return s.title; });
			[ A, B ].forEach(function (c) {
				var samples = {};
				titles.forEach(function (t) { samples[t] = { edit : 'x', ms : 100, files : t === BOX ? [ 'src/core/Vec.ts', 'src/geom/Fillet.ts' ] : [ 'src/core/Vec.ts', 'src/solid/Brep.ts' ] }; });
				fs.writeFileSync(path.join(state, 'map-' + c + '.json'), JSON.stringify({ version : Sel.MAP_VERSION, commit : c, samples : samples }));
			});
		});

		after(function () { if (dir) fs.rmSync(dir, { recursive : true, force : true }); });

		var openings = [];
		var night = async function (extra, openWith) {
			var logged = [];
			var code = await N.nightly(Object.assign({ cwd : repo, ref : 'HEAD', repo : 'o/r', state : state, work : path.join(dir, 'work'), runs : 8, processes : 4, wait : 0, poll : 1, plan : false,
				rootOf : [ [ A, repo ], [ B, beforeDir ] ], env : Object.assign({}, env, { PATH : bin + path.delimiter + env.PATH, FAKE_GH_DIR : dir }), log : function (m) { logged.push(m); } }, extra || {}), {
				quiet : function () { return []; },
				makeMap : function () { throw new Error('the maps are given'); },
				// opening (#541): a stand-in that answers at once, the night's k-th opening k seconds a moment
				opening : async function (o) {
					if (openWith) return openWith(o);
					openings.push(o);
					var k = openings.length * 1000;
					return { title : o.title, after : { outputs : 5, failed : [], runs : [ {} ], median : { first : k, built : 2 * k, firstSharp : 3 * k, sharp : 4 * k } }, before : null };
				},
				speed : async function (argv) {
					try {
						return { data : (await S.run(argv, function () {}, { selfTest : async function (sample) { return fakeSelfTest(sample.title); } })).data };
					} catch (e) { return { refused : e.message }; }
				},
			});
			return { code : code, log : logged };
		};

		it('the nightly times only the box, finds it slower, opens one issue naming it, then reports on the same issue the next night @slow', async function () {
			// the plan, with the old map moved away: every sample would be timed
			fs.renameSync(path.join(state, 'map-' + B + '.json'), path.join(dir, 'map-B.json'));
			var plan = await night({ before : B, plan : true });
			plan.code.should.equal(0);
			// every editor sample, as the table loads them from the copied editor/samples (14 since #323 added the two
			// sketched plates): read, not typed, so a new sample does not break this test
			titles.length.should.be.above(0);
			plan.log.filter(function (l) { return /^speed:nightly: to time: /.test(l); }).length.should.equal(titles.length);
			plan.log.join('\n').should.match(/there is no coverage map of the last timed night/);
			fs.renameSync(path.join(dir, 'map-B.json'), path.join(state, 'map-' + B + '.json'));

			// night 1: main A against B, only the box
			var n1 = await night({ before : B });
			n1.code.should.equal(0, n1.log.join('\n'));
			var text = n1.log.join('\n');
			text.should.match(new RegExp('to time: ' + BOX + ': its edit runs src/geom/Fillet.ts'));
			n1.log.filter(function (l) { return /^speed:nightly: skipped: .*none of the 2 source files its edit runs changed$/.test(l); }).length.should.equal(titles.length - 1);
			text.should.match(new RegExp(BOX + ': SLOWER: balanced \\+'));
			var issues = JSON.parse(fs.readFileSync(path.join(dir, 'issues.json'), 'utf8'));
			issues.length.should.equal(1);
			issues[0].number.should.equal(900);
			issues[0].labels.should.eql([ 'perf', 'ready-for-agent' ]);
			issues[0].title.should.startWith('Speed: "' + BOX + '" is slower on main since ' + B.slice(0, 8));
			issues[0].body.should.match(/^- #77 Round the fillet again$/m);
			issues[0].body.should.match(/8 runs over 4 pairs of processes, --predictable-gc-schedule/);
			R.readMarker(issues[0].body).should.eql({ title : BOX, before : B });
			JSON.parse(fs.readFileSync(path.join(state, 'state.json'), 'utf8')).lastTimed.should.equal(A);
			// opening (#541): the pottery shelf and six windows on tonight's main, after the timed samples, and in the record
			openings.map(function (o) { return [ o.title, o.root, o.runs ]; }).should.eql([ [ 'Pottery of ancient Italy, by period and form', repo, 1 ], [ '507: six windows', repo, 3 ] ]);
			text.should.match(/^speed:nightly: opening Pottery of ancient Italy, by period and form \(5 outputs, 1 run\): first piece 1\.00 s, all built 2\.00 s, first piece sharp 3\.00 s, all sharp 4\.00 s$/m);
			var history = fs.readFileSync(path.join(state, 'history.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
			history[history.length - 1].opening.map(function (r) { return r.title; }).should.eql([ 'Pottery of ancient Italy, by period and form', '507: six windows' ]);

			// night 2: nothing merged, the issue is open: the box again against its baseline, on the same issue
			var n2 = await night();
			n2.code.should.equal(0, n2.log.join('\n'));
			n2.log.join('\n').should.match(new RegExp('to time: ' + BOX + ': issue #900 is open, against its baseline ' + B.slice(0, 8)));
			n2.log.join('\n').should.match(/issue #900: still slower, said so/);
			issues = JSON.parse(fs.readFileSync(path.join(dir, 'issues.json'), 'utf8'));
			issues.length.should.equal(1);
			issues[0].state.should.equal('open');
			issues[0].comments.length.should.equal(1);
			issues[0].comments[0].should.match(/^\*\*Still slower\*\* the night of \d{4}-\d{2}-\d{2}: main [0-9a-f]{8} against [0-9a-f]{8}/);
			calls(dir).filter(function (c) { return c.args[1] === 'create'; }).length.should.equal(1);
			// night 2's openings beside night 1's: the third opening reads 3 s, night 1's first read 1 s
			n2.log.join('\n').should.match(/^speed:nightly: opening Pottery of ancient Italy, by period and form \(5 outputs, 1 run\): first piece 3\.00 s \(was 1\.00 s\), all built 6\.00 s \(was 2\.00 s\)/m);
			N.lastOpenings(path.join(state, 'history.jsonl'))[1].after.median.first.should.equal(4000);
			// night 3: the shelf's opening fails and six windows is refused: the night still ends and records its verdicts,
			// and the last reading of each stays night 2's
			var failing = await night({}, function (o) {
				if (o.title === '507: six windows') return { title : o.title, refused : 'it was superseded' };
				throw new Error('out of memory');
			});
			failing.code.should.equal(0, failing.log.join('\n'));
			failing.log.join('\n').should.match(/^speed:nightly: opening Pottery of ancient Italy, by period and form: no reading: it failed: out of memory$/m);
			failing.log.join('\n').should.match(/^speed:nightly: opening 507: six windows: no reading: it was superseded$/m);
			failing.log.join('\n').should.match(/issue #900: still slower, said so/);
			N.lastOpenings(path.join(state, 'history.jsonl')).map(function (r) { return r.after.median.first; }).should.eql([ 3000, 4000 ]);
		});

		it('gives no verdict, and opens no issue, when the before build draws nothing for the sample (#461) @slow', async function () {
			// B again, built blind: it answers the box's edits at once with no mesh, as beb3f043 answered the sketched plate
			var blindDir = path.join(dir, 'blind'), blindState = path.join(dir, 'blind-state');
			git(repo, 'worktree', 'add', '-q', '--detach', blindDir, B);
			built(blindDir, false, true);
			fs.mkdirSync(blindState);
			[ A, B ].forEach(function (c) { fs.copyFileSync(path.join(state, 'map-' + c + '.json'), path.join(blindState, 'map-' + c + '.json')); });
			var created = calls(dir).filter(function (c) { return c.args[1] === 'create'; }).length;
			var n = await night({ before : B, state : blindState, rootOf : [ [ A, repo ], [ B, blindDir ] ] });
			n.code.should.equal(0, n.log.join('\n'));
			var text = n.log.join('\n');
			// the after build is SLOW_MS slower per edit and the blind before takes no time: a slowdown it would have read
			text.should.match(new RegExp('no verdict on ' + BOX + ': the before build ' + B.slice(0, 8) + ' does not draw this sample: \\d+ of its \\d+ edits gave no mesh'));
			text.should.not.match(new RegExp(BOX + ': SLOWER'));
			text.should.match(/some samples got no verdict/);
			calls(dir).filter(function (c) { return c.args[1] === 'create'; }).length.should.equal(created);
		});
	});
});
