var should = require('should');

// The package loads by its name, through the workspace link that `npm install` makes (#319).
describe("@nurbs-ts/constraints (packages/constraints)", function(){
	it('loads by its package name from its build, and imports no other module', function(){
		var c = require('@nurbs-ts/constraints');
		c.PACKAGE_NAME.should.equal('@nurbs-ts/constraints');
		// its build is one module that imports nothing: no import or require statement in the emitted file
		var fs = require('fs'), path = require('path');
		var js = fs.readFileSync(require.resolve('@nurbs-ts/constraints'), 'utf8');
		js.should.not.match(/\bimport\b[^;]*\bfrom\b|\brequire\s*\(|\bimport\s*\(/);
		path.dirname(require.resolve('@nurbs-ts/constraints')).should.equal(path.join(__dirname, '..', 'dist'));
	});
});
