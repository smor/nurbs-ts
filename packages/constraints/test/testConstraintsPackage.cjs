var should = require('should');

// The package loads by its name, through the workspace link that `npm install` makes (#319).
describe("@nurbs-ts/constraints (packages/constraints)", function(){
	it('loads by its package name from its build, whose modules import only one another', function(){
		var c = require('@nurbs-ts/constraints');
		c.PACKAGE_NAME.should.equal('@nurbs-ts/constraints');
		var fs = require('fs'), path = require('path');
		var dist = path.dirname(require.resolve('@nurbs-ts/constraints'));
		dist.should.equal(path.join(__dirname, '..', 'dist'));
		// every emitted module imports or re-exports only "./<file>.js" of the build: no package, no file of the library,
		// no require and no dynamic import
		var files = fs.readdirSync(dist).filter(function(f){ return f.endsWith('.js'); });
		files.should.containEql('index.js');
		files.forEach(function(f){
			var js = fs.readFileSync(path.join(dist, f), 'utf8');
			js.should.not.match(/\brequire\s*\(|\bimport\s*\(/);
			(js.match(/\bfrom\s*["'][^"']*["']/g) || []).forEach(function(spec){
				var target = /["']([^"']*)["']/.exec(spec)[1];
				target.should.match(/^\.\/[A-Za-z]+\.js$/, f + ' imports ' + target);
				fs.existsSync(path.join(dist, target)).should.be.true(f + ' imports a missing ' + target);
			});
		});
	});
});
