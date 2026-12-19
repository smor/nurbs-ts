var should = require('should');
var lib = require('../dist/index.js');
var Graph = lib.Graph, Materials = lib.Materials, KIT = lib.MATERIAL_KIT;

// The starter kit of materials (#196): a part takes a material of a small library in one gesture, the Material node's
// "material" menu, and is drawn with it; its colour can still be changed. Every value is read from the evaluated result
// (GraphResult.looks) or from the scene the engine draws (glTF), and compared with the kit's own data.

// a box wearing a Material node with these inputs
function boxIn(inputs) {
	var m = Object.assign({ of : '@b' }, inputs);
	return { version : 2, nodes : {
		b : { type : 'primitive/box', in : { width : 20, depth : 20, height : 10 } },
		m : { type : 'look/material', in : m } },
		outputs : { part : '@m' } };
}
var lookOf = function (doc) {
	var r = new Graph().evaluate(doc);
	should.exist(r.looks, 'the material reaches the output');
	r.looks.length.should.equal(1);
	r.looks[0].faces.length.should.equal(6, 'the material covers the box\'s six faces');
	return r.looks[0].values;
};
// sRGB "#rrggbb" to linear, as glTF's baseColorFactor holds it (glTF 2.0, 3.9.2)
var linear = function (hex) {
	return [1, 3, 5].map(function (i) {
		var c = parseInt(hex.slice(i, i + 2), 16) / 255;
		return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
	});
};

describe('the starter kit of materials on the Material node (#196)', function () {

	it('the menu offers "custom" first, then each entry of the kit, and "custom" is the default', function () {
		var port = Graph.REGISTRY['look/material'].inputs.material;
		port.kind.should.equal('choice');
		port.value.should.equal('custom');
		port.options.should.eql(['custom'].concat(KIT.map(function (e) { return e.name; })));
		KIT.map(function (e) { return e.name; }).should.eql(['white PLA', 'translucent PETG', 'brushed steel', 'aluminium', 'brass', 'terracotta', 'glazed stoneware', 'light wood']);
	});

	it('every entry gives the evaluated look its five values, whether chosen in the editor or named in code', function () {
		KIT.forEach(function (e) {
			// the editor's gesture: the menu writes the entry's values on the node
			lookOf(boxIn(Materials.choose({}, e.name))).should.eql(Object.assign({}, e.values), e.name + ', chosen');
			// a document written by code names the entry only
			lookOf(boxIn({ material : e.name })).should.eql(Object.assign({}, e.values), e.name + ', named');
		});
	});

	it('each entry is a material the drawing can tell apart: metals are metallic, the rest not, and no two entries look the same', function () {
		var metals = KIT.filter(function (e) { return e.values.metalness == 1; }).map(function (e) { return e.name; });
		metals.should.eql(['brushed steel', 'aluminium', 'brass']);
		KIT.forEach(function (e) {
			e.values.color.should.match(/^#[0-9a-f]{6}$/);
			['roughness', 'metalness', 'clearcoat', 'grain'].forEach(function (k) { e.values[k].should.be.within(0, 1, e.name + '.' + k); });
		});
		var keys = KIT.map(function (e) { return JSON.stringify(e.values); });
		new Set(keys).size.should.equal(KIT.length);
	});

	it('an entry then a colour: red PLA keeps the PLA\'s roughness, metalness, glaze and grain, with the new colour', function () {
		var pla = Materials.named('white PLA');
		var chosen = Materials.choose({ of : '@b' }, 'white PLA');
		chosen.color = '#cc2222';
		var want = Object.assign({}, pla.values, { color : '#cc2222' });
		lookOf(boxIn(chosen)).should.eql(want);
		// the same in code: a value the node sets wins over the entry's
		lookOf(boxIn({ material : 'white PLA', color : '#cc2222' })).should.eql(want);
		// and any other value too: a rougher brass is still metal
		var brass = lookOf(boxIn({ material : 'brass', roughness : 0.6 }));
		brass.roughness.should.equal(0.6);
		brass.metalness.should.equal(1);
		brass.color.should.equal(Materials.named('brass').values.color);
	});

	it('switching entries replaces the five values; "custom" keeps the values as they are', function () {
		var inputs = Materials.choose({ of : '@b' }, 'white PLA');
		inputs.color = '#cc2222';
		inputs = Materials.choose(inputs, 'terracotta');
		lookOf(boxIn(inputs)).should.eql(Object.assign({}, Materials.named('terracotta').values));
		var custom = Materials.choose(inputs, 'custom');
		custom.material.should.equal('custom');
		lookOf(boxIn(custom)).should.eql(Object.assign({}, Materials.named('terracotta').values));
	});

	it('a node that names an entry only wears its values, in the editor as in the evaluator, and "custom" then keeps them', function () {
		var e = Materials.named('brass');
		var named = { of : '@b', material : 'brass', roughness : 0.6 };
		var worn = lookOf(boxIn(named));
		// what the editor shows: the entry's values where the node sets none, its own where it does
		var shown = Materials.filled(named);
		shown.should.eql(Object.assign({ of : '@b', material : 'brass' }, e.values, { roughness : 0.6 }));
		['color', 'roughness', 'metalness', 'clearcoat', 'grain'].forEach(function (k) { shown[k].should.equal(worn[k], k); });
		// "custom" writes those values down: the look does not change
		var custom = Materials.choose(named, 'custom');
		custom.material.should.equal('custom');
		lookOf(boxIn(custom)).should.eql(worn);
		// a node naming no entry is shown as it is
		Materials.filled({ color : '#123456' }).should.eql({ color : '#123456' });
	});

	it('a field left null or undefined is unset: the editor shows the entry\'s value there, as the evaluator draws it, and "custom" keeps it', function () {
		var brass = Materials.named('brass').values, ports = Object.keys(brass);
		var given = { material : 'brass' };
		given[ports[0]] = null; given[ports[1]] = undefined;
		var shown = Materials.filled(given);
		ports.forEach(function (k) { shown[k].should.equal(brass[k], k); });
		var drawn = lookOf(boxIn(given));
		ports.forEach(function (k) { drawn[k].should.equal(brass[k], 'evaluated ' + k); });
		var custom = Materials.choose(given, 'custom');
		custom.material.should.equal('custom');
		ports.forEach(function (k) { custom[k].should.equal(brass[k], 'custom ' + k); });
	});

	it('a document saved before the menu evaluates to the same looks, the ports\' own defaults filling what it leaves out', function () {
		var old = boxIn({ color : '#15110e', roughness : 0.35, clearcoat : 0.4 });
		var port = Graph.REGISTRY['look/material'].inputs;
		var before = lookOf(old);
		before.should.eql({ color : '#15110e', roughness : 0.35, metalness : port.metalness.value, clearcoat : 0.4, grain : port.grain.value });
		// the same as the menu's "custom", and the document's hash is its own (no "material" is written into it)
		lookOf(boxIn({ material : 'custom', color : '#15110e', roughness : 0.35, clearcoat : 0.4 })).should.eql(before);
		should.not.exist(old.nodes.m.in.material);
		// nothing that is built changes with a material
		Graph.compile(boxIn({ material : 'brass' })).should.eql(Graph.compile(old));
	});

	it('inside a component, each instance wears the entry', function () {
		var doc = { version : 2, nodes : { p : { type : 'component', use : '#Part' } }, outputs : { part : '@p.part' }, components : { Part : boxIn({ material : 'light wood' }) } };
		var r = new Graph().evaluate(doc);
		r.looks.length.should.equal(1);
		r.looks[0].id.should.equal('p/m');
		r.looks[0].values.should.eql(Object.assign({}, Materials.named('light wood').values));
	});

	it('refuses a material the kit does not have, in a document and in the menu', function () {
		(function () { Graph.compile(boxIn({ material : 'unobtainium' })); }).should.throw(/"m.material" must be one of custom, white PLA/);
		(function () { Materials.choose({}, 'unobtainium'); }).should.throw(/"unobtainium" is not "custom" or one of white PLA/);
		should(Materials.named('custom')).be.null();
	});

	it('the drawn part\'s glTF material carries the entry\'s colour, metallic and roughness factors, and its glaze', async function () {
		var names = ['brushed steel', 'white PLA', 'glazed stoneware'];
		for (var i = 0; i < names.length; i++) {
			var e = Materials.named(names[i]);
			var replies = await lib.EngineClient.local().view('v').run({ doc : boxIn({ material : e.name }) });
			var result = replies.find(function (x) { return x.kind == 'result'; });
			result.ok.should.be.true(result.error);
			var mats = result.scene.gltf.materials.filter(function (m) { return m.name == 'm'; });
			mats.length.should.equal(1, e.name + ': one material for the look');
			var pbr = mats[0].pbrMetallicRoughness;
			pbr.metallicFactor.should.equal(e.values.metalness);
			pbr.roughnessFactor.should.equal(e.values.roughness);
			var want = linear(e.values.color);
			for (var c = 0; c < 3; c++) pbr.baseColorFactor[c].should.be.approximately(want[c], 1e-6);
			if (e.values.clearcoat > 0) mats[0].extensions.KHR_materials_clearcoat.clearcoatFactor.should.equal(e.values.clearcoat);
			else should.not.exist(mats[0].extensions);
			// every face of the part wears it: the plain look is left for no triangle
			var part = lib.Scenes.parts(result.scene)[0];
			part.looks.map(function (l) { return l.id; }).should.eql(['m']);
		}
	});
});
