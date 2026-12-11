// Root hooks loaded into every mocha process, the parallel workers included (`.mocharc.cjs` `require`, and the gate
// scripts' runs with `--no-config`). See test/README.md, "When a run hangs".
//
// 1. A failed test's error loses its reference cycles before mocha sends it back from a worker. should.js's
//    AssertionError holds one (err.assertion.params.assertion is err.assertion), and under --parallel mocha 10.7
//    serializes each test with its `err` (Test#serialize) through a loop that follows every enumerable object and never
//    checks for one: the worker spins forever, and the run prints nothing more and never ends (#272). Only the event's own
//    error goes through mocha's `breakCircularDeps`. The property that leads back is made non-enumerable here, so the
//    serializer skips it while the error keeps it (its message is generated from it): nothing a report shows is lost.
//
// 2. With GATE_PROGRESS set to a file, each finished test, each failure (file, title, message) and each spec file whose
//    tests have all run is appended to it, one JSON object a line, from whichever process ran it. The gate's watchdog
//    (scripts/mocha-watchdog.mjs) reads it to tell a run that is still working from one that hangs, and to say what had
//    failed and which files had not finished when it stops one.
var fs = require('fs');

// whether `value`, or an object reached from it through enumerable own properties, is one of `ancestors`
function leadsBack(value, ancestors) {
	if (value === null || typeof value !== 'object') return false;
	if (ancestors.has(value)) return true;
	// typed arrays and other array buffer views hold numbers only
	if (ArrayBuffer.isView(value)) return false;
	ancestors.add(value);
	var found = Object.keys(value).some(function (k) { return leadsBack(value[k], ancestors); });
	ancestors.delete(value);
	return found;
}

/**
 * Makes each enumerable own property of `err` through which a reference cycle runs non-enumerable, so that a walk over
 * enumerable properties (mocha's parallel serializer) ends. The values stay where they are.
 */
function breakCycles(err) {
	if (err === null || typeof err !== 'object') return;
	var ancestors = new Set([ err ]);
	Object.keys(err).forEach(function (k) {
		if (!leadsBack(err[k], ancestors)) return;
		try { Object.defineProperty(err, k, { enumerable : false }); } catch (e) { /* a frozen error keeps its property */ }
	});
}

var progress = process.env.GATE_PROGRESS;
function note(entry) {
	if (!progress) return;
	try { fs.appendFileSync(progress, JSON.stringify(entry) + '\n'); } catch (e) { /* the watchdog only loses a hint */ }
}

exports.breakCycles = breakCycles;
exports.mochaHooks = {
	afterEach : function () {
		var t = this.currentTest;
		if (t == null) return;
		if (t.err != null) breakCycles(t.err);
		if (t.state === 'failed') note({ failed : t.file, title : t.fullTitle(), message : String(t.err && t.err.message).slice(0, 2000) });
		else note({ test : t.file });
	},
	// a root afterAll runs once per spec file in a parallel worker, once for the whole run otherwise
	afterAll : function () {
		this.test.parent.suites.forEach(function (s) { if (s.file) note({ done : s.file }); });
	},
};
