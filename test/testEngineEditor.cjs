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
var read = function (key) {
	var at = key.indexOf('#');
	return { doc : JSON.parse(fs.readFileSync(path.join(ROOT, key.slice(0, at)), 'utf8')), output : key.slice(at + 1) };
};

describe("the editor's worker entry on the engine (editor/worker.ts)", function () {
	this.timeout(budget(240000));
	var client, port1;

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
	});

	after(function () {
		client.close();
		port1.close();
	});

	it("saves each output's STL file with the bytes the editor saved before the move", async function () {
		var keys = Object.keys(BASELINE).filter(function (k) { return BASELINE[k].stl != null; });
		var compared = 0;
		for (var i = 0; i < keys.length; i++) {
			var q = read(keys[i]);
			// the request editor/main.tsx requestStl sends for the first STL file of an output: its key, no name
			var reply = await client.export({ id : q.output + '#1', doc : q.doc, output : q.output, format : 'stl' });
			reply.kind.should.equal('file', keys[i]);
			reply.ok.should.equal(true, keys[i] + ': ' + reply.error);
			reply.triangles.should.equal(new DataView(reply.data).getUint32(80, true), keys[i]);
			hash.fileDigest(reply.data).should.equal(BASELINE[keys[i]].stl, keys[i]);
			compared++;
		}
		compared.should.equal(keys.length);
		compared.should.be.aboveOrEqual(29);
	});

	it("gives each output that has looks the looks the editor received before the move", async function () {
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
