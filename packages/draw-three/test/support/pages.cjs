// The drawing specs' pages (#195): an entry (legacy/main.ts, adapter.ts) bundled into one HTML page whose host has the size
// and background of the view it stands for, and the data the editor draws for a sample (specOf). Used by testDrawThree.cjs
// and by test/testAppsDraw.cjs.
var fs = require('fs'), path = require('path'), url = require('url');
var esbuild = require('esbuild');

var ROOT = path.join(__dirname, '..', '..', '..', '..');
var TOKENS = { placement : '#3d24a8', curve : '#0a9275', text : '#a81f6e', solid : '#8fa7bf', ink : '#1b2430', panel : '#ffffff' };
var PLAIN = { color : '#8fa7bf', roughness : 0.45, metalness : 0.15 };

/**
 * Writes `<dir>/<name>.html`, the bundle of `entry` (relative to packages/draw-three/test) in a host of `width` by `height`
 * pixels on `background`; returns its URL. `workers` (`{ NAME : entry }`) bundles each entry too, its source given to the
 * page as the string constant NAME (a page makes its worker from it, as the editor does).
 */
var bundle = function (entry, dir, name, view, workers) {
	var one = function (e) { return esbuild.buildSync({ entryPoints : [ path.join(__dirname, '..', e) ], bundle : true, format : 'iife', write : false, logLevel : 'error', target : 'es2020' }).outputFiles[0].text; };
	var define = {};
	Object.keys(workers || {}).forEach(function (k) { define[k] = JSON.stringify(one(workers[k])); });
	var out = esbuild.buildSync({ entryPoints : [ path.join(__dirname, '..', entry) ], bundle : true, format : 'iife', write : false, logLevel : 'error', target : 'es2020', define : define });
	var file = path.join(dir, name + '.html');
	fs.writeFileSync(file, '<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;background:' + view.background + '}#host{width:' + view.width + 'px;height:' + view.height + 'px;position:relative}</style></head>' +
		'<body><div id="host"></div><script>' + out.outputFiles[0].text.replace(/<\/script/gi, '<\\/script') + '</script></body></html>');
	return url.pathToFileURL(file).href;
};

/**
 * The data of a sample's output (its first, or `output`), as the editor draws it once the view mesh arrives: its scene
 * part, looks and previewed values, as JSON (typed arrays as plain arrays; revive.ts makes them typed again). With
 * `previewAll`, every node of the document is previewed.
 */
var specOf = async function (file, previewAll, output) {
	var lib = require(path.join(ROOT, 'dist', 'index.js'));
	var doc = JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
	if (previewAll) doc.view = Object.assign({}, doc.view, { preview : Object.keys(doc.nodes) });
	var replies = await lib.EngineClient.local().view('v').run(output == null ? { doc : doc } : { doc : doc, output : output });
	var result = replies.find(function (r) { return r.kind == 'result'; });
	var refine = replies.find(function (r) { return r.kind == 'refine' && r.scene != null; });
	var part = lib.Scenes.parts((refine || result).scene)[0];
	var arr = function (a) { return Array.from(a); };
	var values = (result.values || []).filter(function (v) { return [ 'point', 'vector', 'plane', 'curve', 'surface', 'mesh' ].indexOf(v.type) >= 0; }).map(function (v) {
		var p = v.preview, out = { name : v.name, type : v.type, value : v.value };
		if (v.error != null) out.error = v.error;
		if (p != null) out.preview = { polyline : p.polyline && arr(p.polyline), pos : p.pos && arr(p.pos), idx : p.idx && arr(p.idx), loops : p.loops && p.loops.map(arr) };
		return out;
	});
	return { part : { names : part.names, position : arr(part.vertices.position), normal : arr(part.vertices.normal), face : arr(part.vertices.face), index : arr(part.index) },
		looks : part.looks, plain : PLAIN, tokens : TOKENS, values : values };
};

/**
 * A shelf of a few outputs, as the editor draws it: each piece's scene part and looks (from `outputs`: `{ name, file,
 * output? }`, in the order they are put), and the layout `Shelf.layout` gives on their boxes (`Shelf.boxes` of each
 * part's scene, as the editor reads them) with the rows, columns and places of `spec` (a document's `view.shelf`).
 */
var shelfOf = async function (outputs, spec) {
	var lib = require(path.join(ROOT, 'dist', 'index.js'));
	var arr = function (a) { return Array.from(a); };
	var pieces = [], boxes = new Map();
	for (var i = 0; i < outputs.length; i++) {
		var o = outputs[i];
		var doc = JSON.parse(fs.readFileSync(path.join(ROOT, o.file), 'utf8'));
		var replies = await lib.EngineClient.local().view('v').run(o.output == null ? { doc : doc } : { doc : doc, output : o.output });
		var result = replies.find(function (r) { return r.kind == 'result'; });
		var refine = replies.find(function (r) { return r.kind == 'refine' && r.scene != null; });
		var scene = (refine || result).scene, part = lib.Scenes.parts(scene)[0];
		// the scene of one output holds one part: its box, keyed by the output's name (the editor reads it by the part reply's name)
		var all = Object.values(lib.Shelf.boxes(scene).boxes);
		if (all.length != 1) throw new Error(o.file + ': expected one part, found ' + all.length);
		boxes.set(o.name, all[0]); // (a Map, in the order given, as the editor's shelf lays its pieces out, #353)
		pieces.push({ name : o.name, part : { names : part.names, position : arr(part.vertices.position), normal : arr(part.vertices.normal), face : arr(part.vertices.face),
			index : arr(part.index) }, looks : part.looks });
	}
	return { pieces : pieces, plain : PLAIN, layout : lib.Shelf.layout(boxes, spec) };
};

module.exports = { bundle : bundle, specOf : specOf, shelfOf : shelfOf, TOKENS : TOKENS, PLAIN : PLAIN };
