var should = require('should');
var fs = require('fs'), os = require('os'), path = require('path'), child = require('child_process');
var lib = require('../dist/index.js');
var budget = require('./support/budget.cjs');
var hash = require('./support/engineHash.cjs');

// The Node script (examples/engine.mjs) evaluates a document through the engine protocol, the engine in a worker thread
// (#193, ENG-08): it gets the editor's meshes, volumes and verdicts (the baseline, test/fixtures/engine-meshes.json,
// recorded from the editor before the engine existed), and the in-process engine's STL bytes.
describe("Node script (examples/engine.mjs)", function () {
	this.timeout(budget(180000));

	var ROOT = path.join(__dirname, '..');
	var SCRIPT = path.join('examples', 'engine.mjs');
	var baseline = require('./fixtures/engine-meshes.json');
	var FIELDS = ['analysis', 'view', 'volume', 'verdict', 'reasons', 'looks'];

	// runs the script from the repository root; resolves with the exit code, what it printed and what it wrote on stderr
	var run = function (args) {
		return new Promise(function (resolve) {
			child.execFile(process.execPath, [SCRIPT].concat(args), { cwd : ROOT, encoding : 'utf8', maxBuffer : 1 << 26 }, function (err, stdout, stderr) {
				resolve({ code : err == null ? 0 : err.code, stdout : stdout, stderr : stderr });
			});
		});
	};

	// the printed records of a script run that must have succeeded
	var records = async function (args) {
		var r = await run(args);
		r.code.should.equal(0, r.stderr);
		return JSON.parse(r.stdout);
	};

	// each record equals the baseline's key `<file>#<output>` on the fields the script prints
	var sameAsEditor = function (file, got) {
		Object.keys(got).forEach(function (output) {
			var want = baseline[file + '#' + output];
			should.exist(want, file + '#' + output);
			FIELDS.forEach(function (f) { should(got[output][f]).eql(want[f], file + '#' + output + ' ' + f); });
		});
	};

	var tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'engine-node-'));
	after(function () { fs.rmSync(tmp, { recursive : true, force : true }); });

	it("gives each of the 3 outputs of 507 A the digests, volume, verdict, reasons and looks the editor received @slow", async function () {
		var file = 'test/fixtures/507/A-pin-overhanging-window.graph.json';
		var got = await records([file]);
		Object.keys(got).sort().should.eql(['flywheel', 'flywheel-overlap', 'wheel']);
		// all three keys are in the baseline: the check is not vacuous
		Object.keys(got).forEach(function (o) { should.exist(baseline[file + '#' + o], o); });
		sameAsEditor(file, got);
		// and the digests really are those of meshes: 16 hex characters, not the baseline's own text echoed
		got.flywheel.analysis.should.match(/^[0-9a-f]{16}$/);
		got.flywheel.view.should.not.equal(got.flywheel.analysis);
	});

	it("gives the wall bracket (one output) the editor's digests too @slow", async function () {
		var file = 'test/fixtures/samples/wall-bracket.graph.json';
		var got = await records([file]);
		Object.keys(got).should.eql(['bracket']);
		sameAsEditor(file, got);
	});

	it("resolves a component given by path next to the document, as the in-process engine does @slow", async function () {
		var file = 'test/fixtures/formats/crank-pair.graph.json';
		var got = await records([file, '--output', 'flywheel-1']);
		Object.keys(got).should.eql(['flywheel-1']);
		var resolve = function (use) { return JSON.parse(fs.readFileSync(path.join(ROOT, path.dirname(file), use), 'utf8')); };
		var doc = JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
		var replies = await lib.EngineClient.local(new lib.Engine({ resolve : resolve })).view().run({ doc : doc, output : 'flywheel-1' });
		var result = replies.find(function (r) { return r.kind == 'result'; });
		result.ok.should.equal(true);
		got['flywheel-1'].analysis.should.equal(hash.digest(result));
		got['flywheel-1'].volume.should.equal(result.volume);
		got['flywheel-1'].volume.should.be.above(0);
		// the baseline holds this key as the editor's error (no resolver there): the script, which has one, builds it
		should.exist(baseline[file + '#flywheel-1'].error);
		should.not.exist(got['flywheel-1'].error);
	});

	it("writes <dir>/<output>.stl with the bytes the in-process engine gives for the same export request @slow", async function () {
		var file = 'test/fixtures/formats/crank.graph.json';
		var dir = path.join(tmp, 'stl');
		var got = await records([file, '--output', 'flywheel', '--stl', dir]);
		Object.keys(got).should.eql(['flywheel']);
		var doc = JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
		var want = await lib.EngineClient.local().export({ doc : doc, output : 'flywheel', format : 'stl', name : 'flywheel' });
		want.ok.should.equal(true);
		var written = fs.readFileSync(path.join(dir, 'flywheel.stl'));
		written.length.should.equal(want.data.byteLength);
		written.length.should.equal(84 + 50 * want.triangles);
		Buffer.compare(written, Buffer.from(want.data)).should.equal(0);
		// only the one asked for
		fs.readdirSync(dir).should.eql(['flywheel.stl']);
	});

	it("exits with code 1 and the error on stderr for a missing file, and does not hang", async function () {
		var r = await run([path.join(tmp, 'nothing.graph.json')]);
		r.code.should.equal(1);
		r.stderr.should.match(/nothing\.graph\.json/);
		r.stdout.should.equal('');
	});

	it("exits with code 1 and the error on stderr for an output that fails or does not exist", async function () {
		var r = await run(['test/fixtures/formats/crank.graph.json', '--output', 'no-such-output']);
		r.code.should.equal(1);
		r.stderr.should.match(/no-such-output/);
		// a document whose component is not there: the resolver fails, and so does the output
		var bad = path.join(tmp, 'bad.graph.json');
		fs.writeFileSync(bad, JSON.stringify({ version : 2, nodes : { c : { type : 'component', use : 'gone.graph.json' } }, outputs : { out : '@c.x' } }));
		var r2 = await run([bad]);
		r2.code.should.equal(1);
		r2.stderr.length.should.be.above(0);
	});
});
