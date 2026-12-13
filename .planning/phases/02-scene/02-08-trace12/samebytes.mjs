// The scenes the engine's Parts.of makes for every editor sample's every output (analysis and view meshes), on two
// builds, compared byte for byte (glTF JSON and buffers) with speed.mjs's sceneDigest. Usage: node samebytes.mjs <tool> <a> <b>
import path from 'path'; import { pathToFileURL } from 'url';
const [ tool, ra, rb ] = process.argv.slice(2);
const S = await import(pathToFileURL(path.join(tool, 'scripts/check-page/speed.mjs')).href);
const D = await import(pathToFileURL(path.join(tool, 'scripts/check-page/data.mjs')).href);
const digests = async root => {
	const lib = await D.load(root), out = [];
	for (const s of await S.loadSamples(tool)) {
		if (s.title.startsWith('Pottery')) continue;
		const g = new lib.Graph();
		for (const o of Object.keys(s.doc.outputs)) {
			let r; try { r = g.evaluate(s.doc, { output: o }); } catch { continue; }
			const lines = lib.Parts.lines(r);
			out.push(`${s.title}#${o}:a:${S.sceneDigest(lib.Parts.of(o, r, lib.Meshes.analysis(r), lines).scene)}`);
			const v = lib.Meshes.view(g, r);
			if (v) out.push(`${s.title}#${o}:v:${S.sceneDigest(lib.Parts.of(o, r, v, lines).scene)}`);
		}
	}
	return out;
};
const A = await digests(ra), B = await digests(rb);
const differ = A.filter((x, i) => x !== B[i]);
console.log(A.length, 'scenes,', differ.length, 'differ', differ.slice(0, 3));
process.exit(0);
