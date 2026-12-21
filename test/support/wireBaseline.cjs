// What every released graph document compiles to and builds, recorded before wire types (#175): for each output of the
// fixture documents, the first 16 hex characters of the SHA-256 of the compiled model document, the volume of the
// result, and the same digest of its face names. test/fixtures/wire-baseline.json holds the record made from the code at
// origin/main before any change to src/, editor/ or schema/. Every later commit of the phase has to give the same
// record: an existing document keeps evaluating to the same model, volume and face names (WIRE-06).
//
// The record is regenerated only when a change moves a fixture on purpose, and the commit says so. It is never
// regenerated to make a comparison pass: a fixture that moves is fixed in src/.
//
//   node test/support/wireBaseline.cjs | cmp - test/fixtures/wire-baseline.json
var crypto = require('crypto');
var fs = require('fs'), path = require('path');

var ROOT = path.join(__dirname, '..', '..');
var FOLDERS = ['test/fixtures/507', 'test/fixtures/formats', 'test/fixtures/export-open', 'test/fixtures/samples', 'test/fixtures/samples/ceramics'];
// a document with more outputs than this is recorded for its first output only (the others take minutes)
var MANY = 5;

// every *.graph.json directly inside the folders, as { file (repo-relative), outputs }, sorted by path
function fixtures() {
	var found = [];
	FOLDERS.forEach(function (dir) {
		fs.readdirSync(path.join(ROOT, dir)).filter(function (f) { return f.endsWith('.graph.json'); }).forEach(function (f) {
			var file = dir + '/' + f;
			var doc = JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
			found.push({ file : file, outputs : Object.keys(doc.outputs) });
		});
	});
	return found.sort(function (a, b) { return a.file < b.file ? -1 : a.file > b.file ? 1 : 0; });
}
var FIXTURES = fixtures();

// a component's document, from the folder of the fixture that uses it (as test/testFormats.cjs resolveFixture does)
function resolve(file) {
	return function (use) { return JSON.parse(fs.readFileSync(path.join(ROOT, path.dirname(file), use), 'utf8')); };
}

function digest(text) { return crypto.createHash('sha256').update(text).digest('hex').slice(0, 16); }

// the record of every key, `<file>#<output>`: { model, volume, names }, or { error } when the output throws;
// `files`, when given, the fixtures to record (all by default)
function record(lib, files) {
	var g = new lib.Graph(), out = {};
	FIXTURES.filter(function (f) { return !files || files.indexOf(f.file) >= 0; }).forEach(function (f) {
		var doc = JSON.parse(fs.readFileSync(path.join(ROOT, f.file), 'utf8'));
		var outputs = f.outputs.length <= MANY ? f.outputs : f.outputs.slice(0, 1);
		outputs.forEach(function (output) {
			var options = { output : output, resolve : resolve(f.file) };
			try {
				var model = lib.Graph.compile(doc, options);
				var r = g.evaluate(doc, options);
				out[f.file + '#' + output] = { model : digest(JSON.stringify(model)), volume : r.result.report.volume, names : digest(JSON.stringify(r.faceNames)) };
			} catch (e) {
				out[f.file + '#' + output] = { error : e.message };
			}
		});
	});
	return out;
}

module.exports = { FIXTURES : FIXTURES, resolve : resolve, record : record };

// run as a script: print the record as JSON, keys sorted
if (require.main === module) {
	var r = record(require('../../dist/index.js'));
	var sorted = {};
	Object.keys(r).sort().forEach(function (k) { sorted[k] = r[k]; });
	process.stdout.write(JSON.stringify(sorted, null, 1) + '\n');
}
