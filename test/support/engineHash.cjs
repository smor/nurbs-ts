// The editor's meshes and STL files for the fixture documents, as digests (#193). Recorded in
// test/fixtures/engine-meshes.json from the editor's own code before the mesh packing moved into src/engine, and
// recomputed after, so that the phase's claim "the engine gives the editor's meshes byte for byte" is checked
// against bytes that were recorded before the move, never against the code that is being checked.
//
// A mesh is equal when the little-endian bytes of its pos, idx, face and normal buffers are equal and its names are
// equal as JSON in UTF-8; an STL file is equal when the whole file is. Both are the first 16 hex characters of a
// SHA-256 (`digest` and `fileDigest`, one recipe). The STL file is the one the editor saves for an output: editor/main.tsx
// requestStl keys the first STL file of an output `<output>#1`, and editor/worker.ts writes it with `printStl`, whose
// header (`<key>, from nurbs-ts`) is part of the bytes.
//
// `before( lib )` bundles editor/meshes.ts against the built library (as test/testEditorMeshes.cjs does) and records,
// with one Graph and no resolver (the editor gives none), the first output of each fixture and every output of the
// shelf fixtures (documents with 2 to 5 outputs). Run as a script, it prints the records as JSON, keys sorted.
var crypto = require('crypto');
var fs = require('fs');
var path = require('path');
var esbuild = require('esbuild');

var ROOT = path.join(__dirname, '..', '..');
var DIRS = ['test/fixtures/507', 'test/fixtures/formats', 'test/fixtures/export-open', 'editor/samples', 'editor/samples/ceramics'];

// the one hashing helper: the first 16 hex characters of the SHA-256 of the given byte chunks
function sha(chunks) {
	var h = crypto.createHash('sha256');
	chunks.forEach(function (c) { h.update(c); });
	return h.digest('hex').slice(0, 16);
}

var bytes = function (a) { return Buffer.from(a.buffer, a.byteOffset, a.byteLength); };

// a packed mesh: its four buffers (little-endian, as on every machine CI runs), then its names as JSON in UTF-8
function digest(m) {
	return sha([bytes(m.pos), bytes(m.idx), bytes(m.face), bytes(m.normal), Buffer.from(JSON.stringify(m.names), 'utf8')]);
}

// a whole file (an ArrayBuffer or a typed array), byte for byte
function fileDigest(data) {
	return sha([data instanceof ArrayBuffer ? Buffer.from(data) : bytes(data)]);
}

// the fixture documents: every *.graph.json directly inside DIRS, sorted by repo-relative path
var FIXTURES = [].concat.apply([], DIRS.map(function (d) {
	return fs.readdirSync(path.join(ROOT, d)).filter(function (f) { return /\.graph\.json$/.test(f); }).map(function (f) { return d + '/' + f; });
})).sort().map(function (file) {
	var doc = JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
	var outputs = Object.keys(doc.outputs || {});
	return { file : file, outputs : outputs, shelf : outputs.length >= 2 && outputs.length <= 5 };
});

// the editor's meshes module, bundled against the built library
function editorMeshes(lib) {
	var out = esbuild.buildSync({ entryPoints : [path.join(ROOT, 'editor', 'meshes.ts')], bundle : true, format : 'cjs', platform : 'node',
		write : false, logLevel : 'error', external : ['../src/index.js'] });
	var m = { exports : {} };
	var req = function (p) { return p == '../src/index.js' ? lib : require(p); };
	new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, req);
	return m.exports;
}

// what editor/worker.ts sends as `looks`: each look's faces by name
function looksOf(r) {
	return r.looks == null ? null : r.looks.map(function (l) { return Object.assign({}, l, { faces : l.faces.map(function (i) { return r.faceNames[i]; }) }); });
}

function record(M, g, doc, output) {
	try {
		var r = g.evaluate(doc, { output : output });
		// the analysis mesh first, then the view mesh, the order editor/worker.ts uses: building the view changes what
		// `analysis( r )` returns for some documents, so the other order records bytes the editor never received
		var analysis = digest(M.analysis(r)), v = M.view(g, r), looks = looksOf(r);
		return {
			analysis : analysis,
			view : v == null ? null : digest(v),
			volume : r.result.report.volume,
			verdict : r.verdict.kind,
			reasons : r.verdict.reasons,
			looks : looks == null ? null : sha([Buffer.from(JSON.stringify(looks), 'utf8')]),
			stl : fileDigest(M.printStl(g, r, output + '#1').data)
		};
	} catch (e) { return { error : e.message }; }
}

// every record, keyed `<file>#<output>`, keys sorted
function before(lib) {
	var M = editorMeshes(lib), g = new lib.Graph(), out = {};
	FIXTURES.forEach(function (f) {
		var doc = JSON.parse(fs.readFileSync(path.join(ROOT, f.file), 'utf8'));
		(f.shelf ? f.outputs : f.outputs.slice(0, 1)).forEach(function (o) { out[f.file + '#' + o] = record(M, g, doc, o); });
	});
	return Object.fromEntries(Object.keys(out).sort().map(function (k) { return [k, out[k]]; }));
}

module.exports = { FIXTURES : FIXTURES, digest : digest, fileDigest : fileDigest, before : before };

// run as a script: print the records, and end by itself so that a pipe receives every byte
if (require.main === module) process.stdout.write(JSON.stringify(before(require('../../dist/index.js')), null, 1) + '\n');
