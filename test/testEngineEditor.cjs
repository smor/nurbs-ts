// gate:fast draws: editor/worker.ts editor/main.tsx test/fixtures/engine-meshes.json
var should = require('should');
var fs = require('fs');
var path = require('path');
var esbuild = require('esbuild');
var PACKAGE_ALIAS = require('../scripts/bundle-alias.cjs').PACKAGE_ALIAS;
var worker_threads = require('node:worker_threads');
var lib = require('../dist/index.js');
var budget = require('./support/budget.cjs');
var hash = require('./support/engineHash.cjs');

// The editor's STL files and looks, made by its own worker entry (editor/worker.ts, which serves the engine), have the
// bytes the editor saved and received before the move (#193). The digests come from test/fixtures/engine-meshes.json,
// which was recorded from the editor's code before anything moved. The worker entry is bundled here with esbuild against
// the built library and given one end of a MessageChannel as its own `self`, as the editor's Worker gives it its global
// scope; the other end is an EngineClient, the page's side. Nothing is recomputed here: both tests hash what the worker sends.

var ROOT = path.join(__dirname, '..');
var BASELINE = JSON.parse(fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'engine-meshes.json'), 'utf8'));

// a baseline key `<file>#<output>`: the document (read from the repository) and the output
// how many worker threads share the STL files: fixed, so the split is the same on every machine
var STL_ENGINES = 4;
// one worker thread running the editor's worker entry with the channel's end it is given as its own `self`
var STL_WORKER = [
	"var wt = require('worker_threads'), lib = require(wt.workerData.lib), m = { exports : {} };",
	"var req = function (p) { return p == '../src/index.js' ? lib : require(p); };",
	"new Function('module', 'exports', 'require', 'self', wt.workerData.code)(m, m.exports, req, wt.workerData.port);",
].join('\n');

var read = function (key) {
	var at = key.indexOf('#');
	return { doc : JSON.parse(fs.readFileSync(path.join(ROOT, key.slice(0, at)), 'utf8')), output : key.slice(at + 1) };
};

describe("the editor's worker entry on the engine (editor/worker.ts)", function () {
	this.timeout(budget(240000));
	var client, port1, clients = [], threads = [];

	before(function () {
		var out = esbuild.buildSync({ alias : PACKAGE_ALIAS, entryPoints : [path.join(ROOT, 'editor', 'worker.ts')], bundle : true, format : 'cjs', platform : 'node',
			write : false, logLevel : 'error', external : ['../src/index.js'] });
		var m = { exports : {} };
		var req = function (p) { return p == '../src/index.js' ? lib : require(p); };
		var channel = new worker_threads.MessageChannel();
		port1 = channel.port1;
		// the worker entry's own `self` is one end of the channel: its Engine.serve( self ) serves the protocol there
		new Function('module', 'exports', 'require', 'self', out.outputFiles[0].text)(m, m.exports, req, port1);
		client = new lib.EngineClient(channel.port2);
		// the same worker entry in STL_ENGINES worker threads, each served through a channel the same way, for the STL files
		for (var i = 0; i < STL_ENGINES; i++) {
			var c = new worker_threads.MessageChannel();
			threads.push(new worker_threads.Worker(STL_WORKER, { eval : true, workerData : { lib : require.resolve('../dist/index.js'), code : out.outputFiles[0].text, port : c.port1 },
				transferList : [c.port1] }));
			clients.push(new lib.EngineClient(c.port2));
		}
	});

	after(function () {
		client.close();
		port1.close();
		clients.forEach(function (c) { c.close(); });
		threads.forEach(function (t) { t.terminate(); });
	});

	// both tests take well over the 3 s that makes a test @slow (#486: the STL files 35 s on four worker threads, the looks
	// 12 s, alone in a 4-core cloud container on 2026-12-17), so they run every night, and in gate:fast when a change
	// touches this spec, a source file it names, or a path of its `gate:fast draws:` line (the worker entry, the page's
	// request in editor/main.tsx, the baseline)
	it("saves each output's STL file with the bytes the editor saved before the move @slow", async function () {
		var keys = Object.keys(BASELINE).filter(function (k) { return BASELINE[k].stl != null; });
		var compared = 0;
		// the print files take about 165 s of one core (measured alone on 2026-12-15 in a 4-core cloud container), more than
		// the limit on a machine busy with gate:fast's other tests (#442): the outputs are shared between the engines of the
		// worker threads, each asked one output at a time as the editor asks
		await Promise.all(clients.map(async function (c, j) {
			for (var i = j; i < keys.length; i += clients.length) {
				var q = read(keys[i]);
				// the request editor/main.tsx requestStl sends for the first STL file of an output: its key, no name
				var reply = await c.export({ id : q.output + '#1', doc : q.doc, output : q.output, format : 'stl' });
				reply.kind.should.equal('file', keys[i]);
				reply.ok.should.equal(true, keys[i] + ': ' + reply.error);
				reply.triangles.should.equal(new DataView(reply.data).getUint32(80, true), keys[i]);
				hash.fileDigest(reply.data).should.equal(BASELINE[keys[i]].stl, keys[i]);
				compared++;
			}
		}));
		compared.should.equal(keys.length);
		compared.should.be.aboveOrEqual(29);
	});

	it("gives each output that has looks the looks the editor received before the move @slow", async function () {
		var keys = Object.keys(BASELINE).filter(function (k) { return BASELINE[k].looks != null; });
		var view = client.view('looks');
		var compared = 0;
		for (var i = 0; i < keys.length; i++) {
			var q = read(keys[i]);
			var replies = await view.run({ doc : q.doc, output : q.output });
			var result = replies.find(function (r) { return r.kind == 'result'; });
			should.exist(result, keys[i]);
			result.ok.should.equal(true, keys[i] + ': ' + result.error);
			// the worker names the faces of each look itself: the digest is taken of what it sent
			hash.looksDigest(result.looks).should.equal(BASELINE[keys[i]].looks, keys[i]);
			compared++;
		}
		view.close();
		compared.should.equal(keys.length);
		compared.should.be.aboveOrEqual(1);
	});
});
