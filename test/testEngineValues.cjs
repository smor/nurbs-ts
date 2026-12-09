var should = require('should');
var fs = require('fs');
var path = require('path');
var lib = require('../dist/index.js');
var budget = require('./support/budget.cjs');
var recordedPort = require('./support/recordedPort.cjs').recordedPort;

// The wire values cross the engine (#175 on #193's engine): for each document of test/fixtures/wires, the `values` of the
// engine's result reply, previews included, are field for field what `new Graph().values( doc )` gives for the same
// document in this process, and the shelf summary's are `Graph.values( doc, { preview : [] } )`'s. A refused wire comes
// back with the node, port, type and message the direct evaluation's GraphError has. The previews' buffers are in the
// reply's transfer list. The engine is reached as the editor reaches it: an `EngineClient` on one end of a channel and
// `Engine.serve` on the other, each message copied with structuredClone (the recorded posts give the transfer lists).

var ROOT = path.join(__dirname, '..');
var DIR = path.join(ROOT, 'test', 'fixtures', 'wires');
var FILES = fs.readdirSync(DIR).filter(function (f) { return /\.graph\.json$/.test(f); }).sort();
var read = function (f) { return JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')); };
// the document with every node previewed, so that each value that can be drawn carries its preview
var previewed = function (f) { var d = read(f); d.view = Object.assign({}, d.view, { preview : Object.keys(d.nodes) }); return d; };

// a value as plain JSON, its typed arrays written out as arrays of numbers (so that two values compare field by field, by
// number, and a typed array is never equal to an array of another kind by accident)
function plain(x) {
	if (ArrayBuffer.isView(x)) return { typed : x.constructor.name, numbers : Array.from(x) };
	if (Array.isArray(x)) return x.map(plain);
	if (x != null && typeof x == 'object') {
		var out = {};
		Object.keys(x).sort().forEach(function (k) { out[k] = plain(x[k]); });
		return out;
	}
	return x;
}

// the replies to one evaluate request, through a client and a served engine, with the transfer list of each as posted
async function ask(request) {
	var port = recordedPort();
	lib.Engine.serve(port.engineEnd);
	var client = new lib.EngineClient(port.clientEnd);
	var replies = await client.view('v').run(request);
	client.close();
	var posts = port.posted.filter(function (p) { return p.from == 0; });
	posts.length.should.equal(replies.length);
	return replies.map(function (r, i) { return { reply : r, transfer : posts[i].transfer, sent : posts[i].message }; });
}

// compares a list of values field by field, naming the value and the field that differ
function sameValues(got, want, what) {
	should.exist(got, what + ': the reply carries no values');
	got.length.should.equal(want.length, what + ': how many values');
	want.forEach(function (w, i) {
		var g = got[i], label = what + ' ' + w.node + ':' + w.port;
		Object.keys(g).sort().should.eql(Object.keys(w).sort(), label + ': the fields');
		Object.keys(w).forEach(function (k) { plain(g[k]).should.eql(plain(w[k]), label + ': ' + k); });
	});
}

describe('the engine carries the wire values (#175)', function () {
	this.timeout(budget(240000));

	FILES.forEach(function (f) {
		it(f + ': the result\'s values and previews equal Graph.values for the same document, field by field', async function () {
			var doc = previewed(f);
			var want = new lib.Graph().values(previewed(f)).values;
			// the inline fixtures wire nothing: their values are empty, and the reply must still carry the (empty) field
			want.length.should.be.above(/inline/.test(f) ? -1 : 0);
			var replies = await ask({ doc : doc });
			var result = replies.filter(function (r) { return r.reply.kind == 'result'; })[0];
			should.exist(result, f + ': a result reply');
			sameValues(result.reply.values, want, f);
			// every buffer of a preview went in the transfer list, and none twice
			var buffers = [];
			result.sent.values.forEach(function (v) {
				var p = v.preview;
				if (p == null) return;
				(p.polyline != null ? [p.polyline] : [p.pos, p.idx].concat(p.loops || [])).forEach(function (a) { buffers.push(a.buffer); });
			});
			buffers.forEach(function (b) { result.transfer.indexOf(b).should.be.aboveOrEqual(0, f + ': a preview buffer is transferred'); });
			result.transfer.length.should.equal(new Set(result.transfer).size);
		});
	});

	it('the fixtures preview at least a curve, a surface and a mesh, so the comparison covers each kind of preview', async function () {
		var kinds = new Set();
		FILES.forEach(function (f) {
			new lib.Graph().values(previewed(f)).values.forEach(function (v) {
				if (v.preview != null) kinds.add(v.type);
			});
		});
		['curve', 'surface', 'mesh'].forEach(function (t) { kinds.has(t).should.equal(true, t); });
	});

	it('a shelf\'s summary carries the values Graph.values gives with no preview, for every wires fixture with outputs', async function () {
		for (var i = 0; i < FILES.length; i++) {
			var f = FILES[i], doc = previewed(f);
			var replies = await ask({ doc : doc, shelf : true });
			var shelf = replies.filter(function (r) { return r.reply.kind == 'shelf'; })[0];
			should.exist(shelf, f + ': a shelf reply');
			sameValues(shelf.reply.values, new lib.Graph().values(previewed(f), { preview : [] }).values, f + ' (shelf)');
			shelf.reply.values.forEach(function (v) { should.not.exist(v.preview, f + ' ' + v.node); });
		}
	});

	it('a refused wire comes back with the node, type, port and message of the direct evaluation\'s GraphError', async function () {
		var doc = read('refused.graph.json'), err = null;
		try { new lib.Graph().evaluate(read('refused.graph.json')); } catch (e) { err = e; }
		should.exist(err);
		err.should.be.instanceof(lib.GraphError);
		var result = (await ask({ doc : doc }))[0].reply;
		result.kind.should.equal('result');
		result.ok.should.equal(false);
		result.error.should.equal(err.message);
		result.failure.stage.should.equal(err.stage);
		result.failure.node.should.equal(err.node);
		result.failure.type.should.equal(err.type);
		result.failure.port.should.equal(err.port);
		// the failed result still carries the values that compile, as Graph.values gives them
		sameValues(result.values, new lib.Graph().values(read('refused.graph.json')).values, 'refused');
	});

	it('a document without wires gets the values Graph.values gives it too, and its mesh is the same with or without them', async function () {
		var file = path.join(ROOT, 'test', 'fixtures', 'formats', 'cone-cut.graph.json');
		var doc = JSON.parse(fs.readFileSync(file, 'utf8'));
		var result = (await ask({ doc : doc }))[0].reply;
		result.ok.should.equal(true);
		sameValues(result.values, new lib.Graph().values(JSON.parse(fs.readFileSync(file, 'utf8'))).values, 'cone-cut');
		// the mesh is the one a plain evaluation packs, byte for byte
		var a = lib.Meshes.analysis(new lib.Graph().evaluate(JSON.parse(fs.readFileSync(file, 'utf8'))));
		['pos', 'idx', 'face', 'normal'].forEach(function (k) { Buffer.from(result[k].buffer, result[k].byteOffset, result[k].byteLength).equals(Buffer.from(a[k].buffer, a[k].byteOffset, a[k].byteLength)).should.equal(true, k); });
	});

	it('values is a protocol field: an extra of that name is refused', async function () {
		lib.PROTOCOL_FIELDS.should.containEql('values');
		lib.ENGINE_PROTOCOL.should.equal(1);
		var replies = await ask({ doc : read('types.graph.json'), values : [] });
		replies.map(function (r) { return r.reply.kind; }).should.eql(['refused']);
		replies[0].reply.error.should.match(/"values"/);
	});
});
