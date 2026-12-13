// Re-derives test/fixtures/engine-meshes.json's analysis and view digests from the replies' glTF scenes, as a45f5cb did
// once for ENGINE_PROTOCOL 2 (#194): for each key, the reply's flat digest must equal the recorded one before the scene
// digest of the same reply is written in its place, so the new digests are of the very meshes the old ones recorded.
//
// It needs a tree whose engine still sends the flat mesh fields: 0c8156a, the last commit before a45f5cb removed them.
// The library and the recorded digests are read from that tree; the two recipes (`flatDigest`, the flat arrays and the
// names; `digest`, the scene's part) are this tree's test/support/engineHash.cjs. To reproduce:
//   git worktree add --detach <dir> 0c8156a && (cd <dir> && npm ci && npm run build)
//   node test/support/rederiveEngineMeshes.cjs <dir> > engine-meshes.json
// It prints each key's old and new digests on stderr, then "30 keys: every flat digest is the recorded one", and the
// whole record as JSON on stdout (the keys in the same order; the 30 keys with no error get new analysis and view
// digests, no other field changes). It stops at the first reply whose flat digest is not the recorded one.
var path = require('path'), fs = require('fs');
var hash = require('./engineHash.cjs');
var root = process.argv[2];
if (root == null) { console.error('usage: node test/support/rederiveEngineMeshes.cjs <a built tree at 0c8156a>'); process.exit(2); }
var lib = require(path.join(path.resolve(root), 'dist/index.js'));
var baseline = JSON.parse(fs.readFileSync(path.join(root, 'test/fixtures/engine-meshes.json'), 'utf8'));
(async function () {
	var view = lib.EngineClient.local().view('v'), out = {}, checked = 0;
	for (var key of Object.keys(baseline)) {
		var at = key.indexOf('#'), file = key.slice(0, at), output = key.slice(at + 1), b = baseline[key];
		var doc = JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
		var replies = await view.run({ doc : doc, output : output });
		var result = replies.find(function (r) { return r.kind == 'result'; }), refine = replies.find(function (r) { return r.kind == 'refine'; });
		var rec = Object.assign({}, b);
		if (b.error == null) {
			if (result.pos == null) throw new Error(key + ': the reply has no flat mesh: run this on a tree at 0c8156a');
			if (hash.flatDigest(result) !== b.analysis) throw new Error(key + ': analysis ' + hash.flatDigest(result) + ' is not the recorded ' + b.analysis);
			if ((refine == null ? null : hash.flatDigest(refine)) !== b.view) throw new Error(key + ': view is not the recorded one');
			rec.analysis = hash.digest(result); rec.view = refine == null ? null : hash.digest(refine);
			checked++;
			console.error(key, b.analysis, '->', rec.analysis, b.view, '->', rec.view);
		}
		out[key] = rec;
	}
	console.error(checked + ' keys: every flat digest is the recorded one');
	process.stdout.write(JSON.stringify(out, null, 1) + '\n');
})().catch(function (e) { console.error(e.stack); process.exit(1); });
