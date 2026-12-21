// Every sketch document of the repository's samples and fixtures, and a hash of what `solveSketch` gives for each (the
// golden solves of testGoldenSolves.cjs, #650): the sketches found inside the graph documents under editor/samples and
// test/fixtures (an object with `sketch: 1` and its `entities`), keyed by the file and the path to the sketch in it.
var fs = require('fs'), path = require('path'), crypto = require('crypto');

var ROOT = path.join(__dirname, '..', '..', '..', '..');

/** The sketch documents, as [key, document] pairs, in a stable order. */
function sketches() {
	var files = [];
	var walk = function (d) {
		for (var f of fs.readdirSync(d, { withFileTypes : true }).sort(function (a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; })) {
			var p = path.join(d, f.name);
			if (f.isDirectory()) walk(p); else if (p.endsWith('.json')) files.push(p);
		}
	};
	walk(path.join(ROOT, 'editor', 'samples')); walk(path.join(ROOT, 'test', 'fixtures'));
	var out = [];
	var find = function (x, where, at) {
		if (x == null || typeof x != 'object') return;
		if (x.sketch === 1 && Array.isArray(x.entities)) { out.push([where + '#' + at, x]); return; }
		for (var k of Object.keys(x)) find(x[k], where, at + '/' + k);
	};
	for (var f of files) {
		var doc;
		try { doc = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { continue; }
		find(doc, path.relative(ROOT, f).split(path.sep).join('/'), '');
	}
	return out;
}

/** A hash of a solve: its whole result as JSON (typed arrays as lists), or the words it was refused with. */
function hashOf(solve, doc) {
	var text;
	try { text = JSON.stringify(solve(doc), function (k, v) { return ArrayBuffer.isView(v) ? Array.from(v) : v; }); }
	catch (e) { text = 'refused: ' + String(e && e.message); }
	return crypto.createHash('sha256').update(text).digest('hex');
}

/** A hash of a sketch document itself (its JSON): a record whose input changed is not compared. */
function inputOf(doc) { return crypto.createHash('sha256').update(JSON.stringify(doc)).digest('hex'); }

module.exports = { sketches : sketches, hashOf : hashOf, inputOf : inputOf, ROOT : ROOT };
