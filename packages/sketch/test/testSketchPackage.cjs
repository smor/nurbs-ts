var should = require('should');
var path = require('path');

// The package loads by its name, and reaches both what it may import: @nurbs-ts/constraints through the workspace
// link, and the kernel's core by path, to the very module the library itself loads (#319).
describe("@nurbs-ts/sketch (packages/sketch)", function(){
	var sketch = require('@nurbs-ts/sketch');

	it('loads by its package name from its build', function(){
		sketch.PACKAGE_NAME.should.equal('@nurbs-ts/sketch');
		path.dirname(require.resolve('@nurbs-ts/sketch')).should.equal(path.join(__dirname, '..', 'dist'));
	});

	it('reaches @nurbs-ts/constraints by its name', function(){
		sketch.REACHES.constraints.should.equal(require('@nurbs-ts/constraints').PACKAGE_NAME);
	});

	it('reaches the kernel\'s core by path, the same module as the library\'s, and it computes', function(){
		// the file the library's entry point imports as ./core/Vec.js
		var Vec = require('../../../dist/core/Vec.js').Vec;
		(sketch.REACHES.Vec === Vec).should.be.true();
		// a 3-4-5 triangle: the distance is exactly 5
		sketch.REACHES.Vec.dist([ 0, 0 ], [ 3, 4 ]).should.equal(5);
	});
});
