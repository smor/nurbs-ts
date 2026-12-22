var should = require('should');
var fs = require('fs'), os = require('os'), path = require('path'), child = require('child_process');

// "Exact geometry first" held by a list that only shrinks (#570): scripts/check-mesh-decisions.mjs reads the real src/
// with TypeScript's parser. Here it runs on the repository itself, and on a scratch copy of src/ and of the list in a
// temporary folder, changed as each case says; its output and exit code are read.
describe("Mesh decisions: the functions that still decide with a mesh, a list that only shrinks", function(){
	var root = path.join(__dirname, '..');
	var script = path.join(root, 'scripts', 'check-mesh-decisions.mjs');
	var env = Object.fromEntries(Object.entries(process.env).filter(function(e){ return !/^GIT_/.test(e[0]); }));
	var run = function(at){
		var r = child.spawnSync(process.execPath, at ? [ script, '--root', at ] : [ script ], { cwd : root, encoding : 'utf8', env : env });
		return { status : r.status, out : r.stdout + r.stderr };
	};
	var dir;
	beforeEach(function(){
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nurbs-mesh-decisions-'));
		fs.cpSync(path.join(root, 'src'), path.join(dir, 'src'), { recursive : true });
		fs.cpSync(path.join(root, 'scripts', 'mesh-decisions'), path.join(dir, 'scripts', 'mesh-decisions'), { recursive : true });
	});
	afterEach(function(){ fs.rmSync(dir, { recursive : true, force : true }); });

	it('passes on this repository, with each listed function named by one file of one line @slow', function(){
		var r = run(null);
		r.status.should.equal(0, r.out);
		var n = 0;
		(function walk(d){ fs.readdirSync(d).forEach(function(e){
			var p = path.join(d, e);
			if (fs.statSync(p).isDirectory()) return walk(p);
			if (!/\.txt$/.test(e)) return;
			n++;
			var text = fs.readFileSync(p, 'utf8').trim();
			text.should.not.equal('');
			text.split('\n').length.should.equal(1, p);
		}); })(path.join(root, 'scripts', 'mesh-decisions'));
		n.should.be.above(0);
		r.out.should.containEql(n + ' functions still decide with a mesh');
	});

	it('passes on the scratch copy as it is @slow', function(){
		var r = run(dir);
		r.status.should.equal(0, r.out);
	});

	it('fails on a new function that classifies with MeshBVH, and names it @slow', function(){
		var f = path.join(dir, 'src', 'solid', 'Clearance.ts');
		fs.appendFileSync(f, '\nexport function insideByMesh( bvh : MeshBVH, p : Point ) : boolean { return bvh.contains( p ); }\n');
		var r = run(dir);
		r.status.should.equal(1, r.out);
		r.out.should.containEql('src/solid/Clearance.ts: insideByMesh uses a mesh and is not listed');
		r.out.should.not.containEql('Clearance.inside uses');
	});

	it('fails on a method added to a class, named Class.method @slow', function(){
		var f = path.join(dir, 'src', 'model', 'Wall.ts');
		var text = fs.readFileSync(f, 'utf8');
		var at = text.indexOf('public static thinnest');
		at.should.be.above(-1);
		fs.writeFileSync(f, text.slice(0, at) + 'public static crossesByMesh( m : TriMesh ) : boolean { return m.triangles.length > 0; }\n    ' + text.slice(at));
		var r = run(dir);
		r.status.should.equal(1, r.out);
		r.out.should.containEql('src/model/Wall.ts: Wall.crossesByMesh uses a mesh and is not listed');
	});

	it('fails on a listed function that no longer uses a mesh: its file is stale @slow', function(){
		var f = path.join(dir, 'src', 'model', 'Wall.ts');
		// the function keeps its body, but no longer names the mesh type: it is not a mesh decision any more
		fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/TriMesh/g, 'Soup').replace(/^/, 'type Soup = { points : Array<Point>, triangles : Array<Array<number>> };\n'));
		var r = run(dir);
		r.status.should.equal(1, r.out);
		r.out.should.containEql('scripts/mesh-decisions/src/model/Wall.ts/Wall.thinnest.txt is stale');
	});

	it('fails on a listed function that was deleted or renamed @slow', function(){
		var f = path.join(dir, 'src', 'solid', 'Brep.ts');
		fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('public orient()', 'public orientFaces()'));
		var r = run(dir);
		r.status.should.equal(1, r.out);
		r.out.should.containEql('scripts/mesh-decisions/src/solid/Brep.ts/BrepSolid.orient.txt is stale');
		r.out.should.containEql('src/solid/Brep.ts: BrepSolid.orientFaces uses a mesh and is not listed');
	});

	it('fails on a function that reaches a mesh only through a property, read by its type @slow', function(){
		var f = path.join(dir, 'src', 'solid', 'Clearance.ts');
		// no mesh type is named in the function: only the type checker sees that r.mesh is a TriMesh
		fs.appendFileSync(f, '\nexport function insideOf( r : { mesh : Parameters<typeof Clearance.deepest>[0] }, p : Point ) : boolean { return r.mesh.containsPoint( p ); }\n');
		var r = run(dir);
		r.status.should.equal(1, r.out);
		r.out.should.containEql('src/solid/Clearance.ts: insideOf uses a mesh and is not listed');
	});

	it('ignores the words in comments and strings @slow', function(){
		var f = path.join(dir, 'src', 'solid', 'Clearance.ts');
		fs.appendFileSync(f, '\n// a TriMesh or a MeshBVH would tessellate this\nexport function described() : string { return "TriMesh MeshBVH tessellate"; }\n');
		var r = run(dir);
		r.status.should.equal(0, r.out);
	});
});
