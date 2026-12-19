var should = require('should');
var path = require('path');
var child = require('child_process');
var gateHooks = require('./support/gateHooks.cjs');

// The gates end red with the failure, never hang (#272). Under mocha --parallel, a should.js failure used to stop the run
// for ever: its error holds a reference cycle that mocha's worker serializer follows without end. test/support/gateHooks.cjs
// breaks the cycle, and scripts/mocha-watchdog.mjs stops any run that goes quiet. The fixture specs in test/fixtures/gate
// fail or hang on purpose; test/fixtures/gate/drive.mjs runs them under the watchdog, as the gates run the suite.

var ROOT = path.join(__dirname, '..');
var fixture = function (n) { return path.join('test', 'fixtures', 'gate', n + '.cjs'); };
// the quiet time the driven runs allow while mocha starts: a busy machine's start-up of mocha took more than the tests'
// 1.5 s quiet limit (#309, at a load average of 24), and is not a hang
var START_MS = 20000;
// runs the driver: its exit code, everything it printed, and how long it took
var drive = function (hooks, idleMs, specs, startMs) {
	var t0 = Date.now();
	var r = child.spawnSync(process.execPath, [ path.join('test', 'fixtures', 'gate', 'drive.mjs'), hooks, String(idleMs), String(startMs || START_MS) ].concat(specs.map(fixture)),
		{ cwd : ROOT, encoding : 'utf8', maxBuffer : 256 * 1024 * 1024, env : Object.assign({}, process.env, { GATE_PROGRESS : '' }) });
	return { code : r.status, out : r.stdout + r.stderr, s : (Date.now() - t0) / 1000 };
};

describe('the gates end red, never hang, when a test fails (#272)', function () {
	this.timeout(60000);

	it('breaks the reference cycle of a should.js error, keeping the property and its message', function () {
		var err;
		try { ({ v : 1 }).should.eql({ v : 2 }); } catch (e) { err = e; }
		// should.js's error refers back to itself: err.assertion.params.assertion is err.assertion
		err.assertion.params.assertion.should.equal(err.assertion);
		gateHooks.breakCycles(err);
		Object.keys(err).should.not.containEql('assertion');
		err.assertion.params.assertion.should.equal(err.assertion);
		err.message.should.match(/expected Object \{ v: 1 \} to equal Object \{ v: 2 \}/);
		// a walk over enumerable properties, as mocha's serializer makes, now ends
		var seen = 0, walk = function (o, depth) { seen++; depth.should.be.below(20); Object.keys(o).forEach(function (k) { if (o[k] !== null && typeof o[k] == 'object') walk(o[k], depth + 1); }); };
		walk(err, 0);
		seen.should.be.below(20);
	});

	it('reports each kind of failure that hung under --parallel at once, naming the spec file and the assertion', function () {
		// a quiet limit far longer than the run: the failures come back by themselves, the watchdog never fires
		var r = drive('hooks', 30000, [ 'fail-should', 'fail-f32', 'open-port', 'pass' ]);
		r.code.should.equal(1, r.out);
		r.s.should.be.below(20);
		r.out.should.not.match(/STOPPED/);
		r.out.should.match(/3 failing/);
		r.out.should.match(/1 passing/);
		r.out.should.match(/the recorded volume/);
		r.out.should.match(/fail-should\.cjs:\d+/);
		r.out.should.match(/fail-f32\.cjs:\d+/);
		r.out.should.match(/expected 1 to be 2/);
		r.out.should.match(/open-port\.cjs:\d+/);
	});

	it('stops a run that hangs as the gate used to, reruns the files it had not finished without --parallel, and fails @slow', function () {
		// without the hooks, the should.js failure hangs the parallel run; the rerun on its own prints it
		var r = drive('bare', 1500, [ 'fail-should', 'pass' ]);
		r.code.should.equal(3, r.out);
		r.s.should.be.below(30);
		r.out.should.match(/fixture: STOPPED: nothing printed and no test finished for 2 s/);
		r.out.should.match(/had not finished: .*test\/fixtures\/gate\/fail-should\.cjs/);
		r.out.should.match(/fixture: test\/fixtures\/gate\/fail-should\.cjs FAILED on its own/);
		r.out.should.match(/the recorded volume/);
		r.out.should.match(/fail-should\.cjs:\d+/);
	});

	it('stops a test that never ends, names its file as hanging on its own too, and keeps the failures of the others @slow', function () {
		var r = drive('hooks', 1500, [ 'hang', 'fail-should', 'pass' ]);
		r.code.should.equal(3, r.out);
		r.s.should.be.below(30);
		r.out.should.match(/fixture: STOPPED/);
		r.out.should.match(/had not finished: test\/fixtures\/gate\/hang\.cjs$/m);
		r.out.should.match(/fixture: test\/fixtures\/gate\/hang\.cjs HUNG on its own too/);
		// the other files finished: their results were printed, and they are not run again
		r.out.should.match(/the recorded volume/);
		r.out.should.not.match(/running test\/fixtures\/gate\/(fail-should|pass)\.cjs on its own/);
	});

	it('does not count a silent start-up longer than the quiet limit as a hang: a spec file that loads in 2.5 s passes under a 1.5 s limit @slow', function () {
		// the parallel run and a serial rerun print nothing until the file is loaded, as mocha on a busy machine (#309)
		var r = drive('hooks', 1500, [ 'slow-start' ]);
		r.code.should.equal(0, r.out);
		r.s.should.be.above(2.5);
		r.out.should.match(/1 passing/);
		r.out.should.not.match(/STOPPED|on its own/);
	});

	it('still stops a run that never starts, at the start-up limit, and names the file as hanging on its own too @slow', function () {
		var r = drive('hooks', 1500, [ 'hang-load' ], 3000);
		r.code.should.equal(3, r.out);
		// the parallel run and the rerun each waited the start-up limit, not the quiet one
		r.s.should.be.above(6);
		r.s.should.be.below(30);
		r.out.should.match(/fixture: STOPPED: nothing printed and no test finished for 3 s/);
		r.out.should.match(/had not finished: test\/fixtures\/gate\/hang-load\.cjs$/m);
		r.out.should.match(/fixture: test\/fixtures\/gate\/hang-load\.cjs HUNG on its own too \(nothing for 3 s\)/);
	});

	it('gives each rerun the start-up limit, whatever the reruns before it finished @slow', function () {
		// the first rerun finishes a test and then hangs; the second never loads, and must still wait 3 s, not 1.5
		var r = drive('hooks', 1500, [ 'pass-then-hang', 'hang-load' ], 3000);
		r.code.should.equal(3, r.out);
		r.s.should.be.below(30);
		r.out.should.match(/fixture: test\/fixtures\/gate\/pass-then-hang\.cjs HUNG on its own too \(nothing for 2 s\)/);
		r.out.should.match(/fixture: test\/fixtures\/gate\/hang-load\.cjs HUNG on its own too \(nothing for 3 s\)/);
	});

	// the processes whose process group is `pgid`, from ps
	var inGroup = function (pgid) {
		return child.execFileSync('ps', [ '-A', '-o', 'pid=,pgid=' ], { encoding : 'utf8' }).split('\n')
			.map(function (l) { return l.trim().split(/\s+/).map(Number); }).filter(function (p) { return p[1] === pgid; });
	};
	// the process group of the mocha run of `spec`, once it has started (null if it never does)
	var groupOf = async function (spec) {
		for (var k = 0; k < 200; k++) {
			var rows = child.execFileSync('ps', [ '-A', '-o', 'pgid=,command=' ], { encoding : 'utf8' }).split('\n')
				.filter(function (l) { return l.indexOf('mocha') >= 0 && l.indexOf(spec) >= 0; });
			if (rows.length > 0) return Number(rows[0].trim().split(/\s+/)[0]);
			await new Promise(function (res) { setTimeout(res, 50); });
		}
		return null;
	};
	[ 'SIGTERM', 'SIGINT', 'SIGHUP' ].forEach(function (sig) {
		it('leaves no mocha behind when the gate is ended by ' + sig + ' during a run that hangs', async function () {
			var spec = fixture('hang');
			var d = child.spawn(process.execPath, [ path.join('test', 'fixtures', 'gate', 'drive.mjs'), 'hooks', '30000', '30000', spec ],
				{ cwd : ROOT, stdio : 'ignore', env : Object.assign({}, process.env, { GATE_PROGRESS : '' }) });
			var ended = new Promise(function (res) { d.on('exit', function (code, signal) { res({ code : code, signal : signal }); }); });
			var pgid = await groupOf(spec);
			should.exist(pgid, 'the hanging run started');
			pgid.should.not.equal(d.pid);
			inGroup(pgid).length.should.be.above(0);
			d.kill(sig);
			var e = await ended;
			// the gate ends as a signal ends it (128 + its number), and its run's group is gone with it
			e.code.should.equal(128 + require('os').constants.signals[sig]);
			for (var k = 0; k < 100 && inGroup(pgid).length > 0; k++) await new Promise(function (res) { setTimeout(res, 50); });
			inGroup(pgid).should.eql([]);
		});
	});

	it('waits at least as long as any test may declare it runs: no budget(ms) in the suite exceeds the quiet limit', async function () {
		var fs = require('fs');
		var limit = (await import('../scripts/mocha-watchdog.mjs')).IDLE_LIMIT_MS;
		var budgets = [];
		fs.readdirSync(__dirname).filter(function (f) { return /\.cjs$/.test(f); }).forEach(function (f) {
			var m, re = /budget\(\s*(\d+)\s*\)/g, text = fs.readFileSync(path.join(__dirname, f), 'utf8');
			while ((m = re.exec(text)) != null) budgets.push(Number(m[1]));
		});
		budgets.length.should.be.above(10);
		Math.max.apply(null, budgets).should.be.belowOrEqual(limit);
	});

	it('leaves a passing run as it was: its output, exit code 0, no rerun', function () {
		var r = drive('hooks', 30000, [ 'pass' ]);
		r.code.should.equal(0, r.out);
		r.out.should.match(/1 passing/);
		r.out.should.not.match(/STOPPED|on its own/);
	});
});
