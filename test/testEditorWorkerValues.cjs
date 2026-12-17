var should = require('should');
var fs = require('fs');
var path = require('path');
var esbuild = require('esbuild');
var PACKAGE_ALIAS = require('../scripts/bundle-alias.cjs').PACKAGE_ALIAS;
var worker_threads = require('node:worker_threads');
var lib = require('../dist/index.js');
var budget = require('./support/budget.cjs');
var Graph = lib.Graph;

// The editor's worker (editor/worker.ts, #175) run in Node: it sends the document's values with every evaluation, and where a
// failed evaluation failed. The worker serves the engine (src/engine/Engine.ts, #193); it is bundled here against the built
// library, as test/testEngineEditor.cjs does, and given one end of a MessageChannel as its own `self`, wrapped to record what
// it posts and which buffers it transfers. The other end is an EngineClient, the page's side.

var root = path.join(__dirname, '..');
var fixture = function (n) { return JSON.parse(fs.readFileSync(path.join(root, 'test/fixtures/wires', n + '.graph.json'), 'utf8')); };
var code;
before(function () {
	var out = esbuild.buildSync({ alias : PACKAGE_ALIAS, entryPoints : [path.join(root, 'editor', 'worker.ts')], bundle : true, format : 'cjs', platform : 'node',
		write : false, logLevel : 'error', external : ['../src/index.js'] });
	code = out.outputFiles[0].text;
});

// a worker of its own, so that one test's requests never meet another's: ask it through an EngineClient, wait for its `done`,
// give the replies the client received and what the worker posted (each message as posted, with the buffers it transferred)
var ask = async function (request) {
	var channel = new worker_threads.MessageChannel(), port = channel.port1, sent = [];
	var self = {
		postMessage : function (message, transfer) { sent.push({ message : message, transfer : transfer }); port.postMessage(message, transfer); },
		addEventListener : function (type, listener) { port.addEventListener(type, listener); },
		start : function () { port.start(); },
	};
	var m = { exports : {} };
	var req = function (p) { return p == '../src/index.js' ? lib : require(p); };
	new Function('module', 'exports', 'require', 'self', code)(m, m.exports, req, self);
	var client = new lib.EngineClient(channel.port2);
	try { return { replies : await client.view('editor').run(request), sent : sent }; }
	finally { client.close(); port.close(); }
};
var kinds = function (replies) { return replies.map(function (r) { return r.kind; }); };
var names = function (values) { return values.map(function (v) { return v.node + ':' + v.port + ':' + v.name; }); };

describe("the editor's worker sends values and failures (#175)", function () {
	this.timeout(budget(120000));

	it('answers an evaluation with the document\'s values: the previewed curve has its name, its kind and a polyline of at least 2 points, transferred', async function () {
		var doc = fixture('curve-shared');
		doc.view = { preview : ['rail'] };
		var got = await ask({ seq : 1, doc : doc });
		// what the page received, and the message the worker posted (whose transferred buffers are now detached there)
		var received = got.replies.filter(function (r) { return r.kind == 'result'; })[0];
		var result = got.sent.filter(function (s) { return s.message.kind == 'result'; })[0];
		should.exist(received);
		should.exist(result);
		received.ok.should.equal(true);
		var rail = received.values.filter(function (v) { return v.node == 'rail'; })[0];
		rail.type.should.equal('curve');
		rail.kind.should.equal('function');
		rail.name.should.equal('rail');
		rail.preview.polyline.should.be.instanceof(Float32Array);
		(rail.preview.polyline.length / 3).should.be.aboveOrEqual(2);
		// the curve's three coordinates are the function's, written with its parameters
		rail.value.variable.should.equal('t');
		// the buffer is transferred with the message, and a node that is not previewed carries no polyline
		var posted = result.message.values.filter(function (v) { return v.node == 'rail'; })[0];
		result.transfer.indexOf(posted.preview.polyline.buffer).should.be.aboveOrEqual(0);
		posted.preview.polyline.buffer.byteLength.should.equal(0);
		received.values.filter(function (v) { return v.node != 'rail' && v.preview != null; }).should.eql([]);
	});

	it('keeps every field a result already carried, and adds only values (and, since #194, its glTF scene)', async function () {
		var doc = fixture('curve-shared');
		var got = await ask({ seq : 4, doc : doc });
		var result = got.replies.filter(function (r) { return r.kind == 'result'; })[0];
		// `scene`: the reply's glTF scene (#194, PR 2), its only mesh since PR 3 (ENGINE_PROTOCOL 2: no pos, idx, face, names or
		// normal, the owner's decision of 2026-12-11); `fingerprint`: the scene's fingerprint (#315); the list stays exact, so
		// any other new field still fails here
		Object.keys(result).sort().should.eql(['faces', 'fingerprint', 'kind', 'looks', 'model', 'ms', 'nodes', 'ok', 'params', 'scene', 'seq', 'values', 'verdict', 'view', 'volume'].sort());
		result.fingerprint.should.equal(lib.Fingerprint.of(result.scene), 'the fingerprint of the scene it carries');
		result.ok.should.equal(true);
		result.volume.should.be.above(0);
		result.faces.should.be.above(0);
		lib.Scenes.parts(result.scene)[0].index.length.should.be.above(0);
		// the view mesh follows, as before
		got.replies.filter(function (r) { return r.kind == 'refine'; }).length.should.equal(1);
		// a document with no view.preview has no preview on any value
		result.values.forEach(function (v) { should.not.exist(v.preview, v.node); });
	});

	it('sends, for geometry.graph.json, the names Graph.values gives, with no set and with r set to 31', async function () {
		var doc = fixture('geometry');
		var result = function (replies) { return replies.filter(function (r) { return r.kind == 'result'; })[0]; };
		var got = result((await ask({ seq : 2, doc : doc })).replies).values;
		got.length.should.be.above(10);
		names(got).should.eql(names(new Graph().values(doc).values));
		// r set to 31: the worker is sent the edited document, Graph.values the original with the set
		var edited = fixture('geometry');
		edited.nodes.r.in.value = 31;
		var again = result((await ask({ seq : 3, doc : edited })).replies).values;
		names(again).should.eql(names(new Graph().values(doc, { set : { r : 31 } }).values));
		// the names are those of the first build, and the values are not
		names(again).should.eql(names(got));
		JSON.stringify(again.filter(function (v) { return v.node == 'a'; })[0].value).should.not.equal(JSON.stringify(got.filter(function (v) { return v.node == 'a'; })[0].value));
	});

	it('answers a refused document with ok false, the failure the GraphError carries and the values that compile', async function () {
		var got = await ask({ seq : 5, doc : fixture('refused') });
		kinds(got.replies).should.eql(['result', 'done']);
		var m = got.replies[0];
		m.ok.should.equal(false);
		m.error.should.match(/"u\.a" takes a solid, but "p\.value" is a point/);
		m.failure.should.eql({ stage : 'node', node : 'u', type : 'boolean/union', port : 'a' });
		m.values.map(function (v) { return v.node; }).should.eql(['p']);
		m.values[0].value.should.eql([0, 0, 0]);
		m.ms.should.be.a.Number();
	});

	it('leaves failure out of a result that is ok, and error out of one whose values were all given', async function () {
		var m = (await ask({ seq : 6, doc : fixture('curve-shared') })).replies.filter(function (r) { return r.kind == 'result'; })[0];
		m.ok.should.equal(true);
		m.should.not.have.property('failure');
		m.should.not.have.property('error');
	});

	it('gives a shelf\'s summary the values, with no preview', async function () {
		var doc = fixture('curve-shared');
		doc.view = { preview : ['rail'] };
		var got = await ask({ seq : 7, doc : doc, shelf : true });
		var summary = got.replies.filter(function (r) { return r.kind == 'shelf'; })[0];
		summary.ok.should.equal(true);
		var rail = summary.values.filter(function (v) { return v.node == 'rail'; })[0];
		rail.name.should.equal('rail');
		rail.type.should.equal('curve');
		summary.values.forEach(function (v) { should.not.exist(v.preview, v.node); });
		// the shelf's parts are as they were: one per output, then the view meshes
		got.replies.filter(function (r) { return r.kind == 'part' && r.refine == null; }).map(function (r) { return r.part; }).should.eql(['tube', 'groove', 'lever']);
	});
});
