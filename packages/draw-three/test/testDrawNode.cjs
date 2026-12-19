var should = require('should');
var fs = require('fs'), os = require('os'), path = require('path');
var ts = require('typescript');

// The drawing adapter's interface is plain data (#195, D-30): an app hands it numbers, arrays, strings and typed arrays,
// and gets the same back, so no app needs three.js and the adapter can be swapped. The TypeScript checker reads the
// package's built declarations (packages/draw-three/dist/index.d.ts, which `npm run build` writes) and walks the type of
// every name the package exports, down through properties, parameters, results, type arguments, unions and
// intersections; none may come from a declaration in three's or @types/three's files. The walk is also run on a
// declarations file that leaks a three.js type, to prove it finds one.
var ROOT = path.join(__dirname, '..', '..', '..');
var THREE_FILE = /[\\/]node_modules[\\/](@types[\\/])?three[\\/]/;

// the exported names whose types reach a declaration in three's files, with the path that reaches it
var leaks = function (entry) {
	var program = ts.createProgram([ entry ], { strict : true, noEmit : true, skipLibCheck : true, types : [], moduleResolution : ts.ModuleResolutionKind.Bundler, module : ts.ModuleKind.ESNext, target : ts.ScriptTarget.ES2022 });
	var checker = program.getTypeChecker(), file = program.getSourceFile(entry);
	should.exist(file, entry);
	var found = [], seen = new Set();
	var fromThree = function (sym) {
		return sym != null && (sym.declarations || []).some(function (d) { return THREE_FILE.test(d.getSourceFile().fileName); });
	};
	// a type of the language's own library (an Array, a Float32Array, a string's methods): plain data, its members not walked
	var fromLib = function (sym) {
		return sym != null && (sym.declarations || []).length > 0 && sym.declarations.every(function (d) { return program.isSourceFileDefaultLibrary(d.getSourceFile()); });
	};
	var walk = function (type, where) {
		if (type == null || seen.has(type)) return;
		seen.add(type);
		if (fromThree(type.aliasSymbol) || fromThree(type.getSymbol())) { found.push(where); return; }
		if (fromLib(type.getSymbol())) {
			if (type.objectFlags & ts.ObjectFlags.Reference) checker.getTypeArguments(type).forEach(function (t, i) { walk(t, where + '<' + i + '>'); });
			return;
		}
		(type.aliasTypeArguments || []).forEach(function (t, i) { walk(t, where + '<' + i + '>'); });
		if (type.isUnionOrIntersection()) type.types.forEach(function (t, i) { walk(t, where + '|' + i); });
		if (type.flags & ts.TypeFlags.Object) {
			(type.objectFlags & ts.ObjectFlags.Reference ? checker.getTypeArguments(type) : []).forEach(function (t, i) { walk(t, where + '<' + i + '>'); });
			checker.getPropertiesOfType(type).forEach(function (p) {
				if (fromThree(p)) { found.push(where + '.' + p.name); return; }
				var decl = p.valueDeclaration || (p.declarations || [])[0];
				if (decl != null) walk(checker.getTypeOfSymbolAtLocation(p, decl), where + '.' + p.name);
			});
			checker.getSignaturesOfType(type, ts.SignatureKind.Call).concat(checker.getSignaturesOfType(type, ts.SignatureKind.Construct)).forEach(function (s) {
				s.getParameters().forEach(function (p) { walk(checker.getTypeOfSymbolAtLocation(p, p.valueDeclaration || file), where + '(' + p.name + ')'); });
				walk(s.getReturnType(), where + '()');
			});
		}
	};
	var names = [];
	checker.getExportsOfModule(checker.getSymbolAtLocation(file)).forEach(function (e) {
		var s = e.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(e) : e;
		names.push(e.name);
		if (fromThree(s)) { found.push(e.name); return; }
		var decl = s.valueDeclaration || (s.declarations || [])[0];
		walk(s.flags & ts.SymbolFlags.Value ? checker.getTypeOfSymbolAtLocation(s, decl) : checker.getDeclaredTypeOfSymbol(s), e.name);
	});
	return { names : names, found : found };
};

describe('the drawing adapter hands out plain data (#195)', function () {
	it('exports no type that refers to a three.js declaration', function () {
		var entry = path.join(ROOT, 'packages', 'draw-three', 'dist', 'index.d.ts');
		fs.existsSync(entry).should.be.true('build first: npm run build writes ' + entry);
		var r = leaks(entry);
		r.names.should.containEql('createDrawing');
		r.names.should.containEql('Drawing');
		r.names.length.should.be.above(10);
		r.found.should.eql([]);
	});

	it('finds a three.js type that a declarations file hands out', function () {
		// a file beside the package's own, so it resolves three as the package does
		var dir = fs.mkdtempSync(path.join(ROOT, 'packages', 'draw-three', 'dist', 'leak-'));
		try {
			var entry = path.join(dir, 'index.d.ts');
			fs.writeFileSync(entry, 'import type { Mesh, Vector3 } from "three";\nexport interface Plain { at : Array<number> }\n' +
				'export interface Leaky { mesh : Mesh }\nexport declare function aim( v : { at : Vector3 } | null ) : void;\nexport type Many = Array<Mesh>;\n');
			var r = leaks(entry);
			r.names.slice().sort().should.eql([ 'Leaky', 'Many', 'Plain', 'aim' ]);
			r.found.slice().sort().should.eql([ 'Leaky.mesh', 'Many<0>', 'aim(v)|1.at' ]);
		} finally { fs.rmSync(dir, { recursive : true, force : true }); }
	});
});
