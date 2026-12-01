var should = require('should');
var fs = require('fs');
var path = require('path');
var esbuild = require('esbuild');
var lib = require('../dist/index.js');
var budget = require('./support/budget.cjs');
var Graph = lib.Graph;

// The editor's worker (editor/worker.ts, #175) run in Node: it sends the document's values with every evaluation, and where a
// failed evaluation failed. Bundled here against the built library, as test/testEditorMeshes.cjs does for editor/meshes.ts,
// with a stand-in `self` that records what the worker posts and which buffers it transfers.

var root = path.join(__dirname, '..');
var fixture = function (n) { return JSON.parse(fs.readFileSync(path.join(root, 'test/fixtures/wires', n + '.graph.json'), 'utf8')); };
var code;
before(function () {
	var out = esbuild.buildSync({ entryPoints : [path.join(root, 'editor', 'worker.ts')], bundle : true, format : 'cjs', platform : 'node',
		write : false, logLevel : 'error', external : ['../src/index.js'] });
	code = out.outputFiles[0].text;
});

// a worker of its own, so that one test's requests never meet another's: ask it, wait until it has sent everything, give what it sent
var ask = async function (request) {
	var sent = [], self = { postMessage : function (message, transfer) { sent.push({ message : message, transfer : transfer }); } };
	var m = { exports : {} };
	var req = function (p) { return p == '../src/index.js' ? lib : require(p); };
	new Function('module', 'exports', 'require', 'self', code)(m, m.exports, req, self);
	await self.onmessage({ data : request });
	return sent;
};
var names = function (values) { return values.map(function (v) { return v.node + ':' + v.port + ':' + v.name; }); };

describe("the editor's worker sends values and failures (#175)", function () {
	this.timeout(budget(120000));

	it('answers an evaluation with the document\'s values: the previewed curve has its name, its kind and a polyline of at least 2 points, transferred', async function () {
		var doc = fixture('curve-shared');
		doc.view = { preview : ['rail'] };
		var sent = await ask({ seq : 1, doc : doc });
		var result = sent.filter(function (s) { return s.message.seq == 1 && s.message.ok === true && s.message.refine == null; })[0];
		should.exist(result);
		var rail = result.message.values.filter(function (v) { return v.node == 'rail'; })[0];
		rail.type.should.equal('curve');
		rail.kind.should.equal('function');
		rail.name.should.equal('rail');
		rail.preview.polyline.should.be.instanceof(Float32Array);
		(rail.preview.polyline.length / 3).should.be.aboveOrEqual(2);
		// the curve's three coordinates are the function's, written with its parameters
		rail.value.variable.should.equal('t');
		// the buffer is transferred with the message, and a node that is not previewed carries no polyline
		result.transfer.indexOf(rail.preview.polyline.buffer).should.be.aboveOrEqual(0);
		result.message.values.filter(function (v) { return v.node != 'rail' && v.preview != null; }).should.eql([]);
	});

	it('keeps every field a result already carried, and adds only values', async function () {
		var doc = fixture('curve-shared');
		var sent = await ask({ seq : 4, doc : doc });
		var result = sent[0].message;
		Object.keys(result).sort().should.eql(['face', 'faces', 'idx', 'looks', 'model', 'ms', 'names', 'nodes', 'normal', 'ok', 'params', 'pos', 'seq', 'values', 'verdict', 'volume'].sort());
		result.ok.should.equal(true);
		result.volume.should.be.above(0);
		result.faces.should.be.above(0);
		result.pos.should.be.instanceof(Float32Array);
		// the view mesh follows, as before
		sent.filter(function (s) { return s.message.refine === true; }).length.should.equal(1);
		// a document with no view.preview has no preview on any value
		result.values.forEach(function (v) { should.not.exist(v.preview, v.node); });
	});

	it('sends, for geometry.graph.json, the names Graph.values gives, with no set and with r set to 31', async function () {
		var doc = fixture('geometry');
		var sent = await ask({ seq : 2, doc : doc });
		var got = sent[0].message.values;
		got.length.should.be.above(10);
		names(got).should.eql(names(new Graph().values(doc).values));
		// r set to 31: the worker is sent the edited document, Graph.values the original with the set
		var edited = fixture('geometry');
		edited.nodes.r.in.value = 31;
		var again = (await ask({ seq : 3, doc : edited }))[0].message.values;
		names(again).should.eql(names(new Graph().values(doc, { set : { r : 31 } }).values));
		// the names are those of the first build, and the values are not
		names(again).should.eql(names(got));
		JSON.stringify(again.filter(function (v) { return v.node == 'a'; })[0].value).should.not.equal(JSON.stringify(got.filter(function (v) { return v.node == 'a'; })[0].value));
	});

	it('answers a refused document with ok false, the failure the GraphError carries and the values that compile', async function () {
		var sent = await ask({ seq : 5, doc : fixture('refused') });
		sent.length.should.equal(1);
		var m = sent[0].message;
		m.ok.should.equal(false);
		m.error.should.match(/"u\.a" takes a solid, but "p\.value" is a point/);
		m.failure.should.eql({ stage : 'node', node : 'u', type : 'boolean/union', port : 'a' });
		m.values.map(function (v) { return v.node; }).should.eql(['p']);
		m.values[0].value.should.eql([0, 0, 0]);
		m.ms.should.be.a.Number();
	});

	it('leaves failure out of a result that is ok, and error out of one whose values were all given', async function () {
		var m = (await ask({ seq : 6, doc : fixture('curve-shared') }))[0].message;
		m.should.not.have.property('failure');
		m.should.not.have.property('error');
	});

	it('gives a shelf\'s summary the values, with no preview', async function () {
		var doc = fixture('curve-shared');
		doc.view = { preview : ['rail'] };
		var sent = await ask({ seq : 7, doc : doc, shelf : true });
		var summary = sent.filter(function (s) { return s.message.shelf === true; })[0].message;
		summary.ok.should.equal(true);
		var rail = summary.values.filter(function (v) { return v.node == 'rail'; })[0];
		rail.name.should.equal('rail');
		rail.type.should.equal('curve');
		summary.values.forEach(function (v) { should.not.exist(v.preview, v.node); });
		// the shelf's parts are as they were: one per output, then the view meshes
		sent.filter(function (s) { return s.message.part != null && s.message.refine == null; }).map(function (s) { return s.message.part; }).should.eql(['tube', 'groove', 'lever']);
	});
});
