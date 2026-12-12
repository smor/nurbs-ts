// Inclusive time of the callers of a function (by name and file:line) in two .cpuprofile files, and the difference.
// Usage: node callers.mjs <a> <b> <name> [depth]
import fs from 'fs';
const [ a, b, name, depth ] = process.argv.slice(2);
const of = f => {
	const p = JSON.parse(fs.readFileSync(f, 'utf8')), byId = new Map(p.nodes.map(n => [ n.id, n ])), parent = new Map();
	for (const n of p.nodes) for (const c of n.children || []) parent.set(c, n.id);
	const out = new Map();
	for (let i = 0; i < p.samples.length; i++) {
		const dt = (p.timeDeltas[i + 1] ?? 0) / 1000;
		let id = p.samples[i], hit = false, chain = [];
		while (id != null) { const n = byId.get(id), c = n.callFrame; const k = `${c.functionName || '(anon)'} ${c.url.split('/').slice(-2).join('/')}:${c.lineNumber + 1}`; if (k.startsWith(name)) hit = true; else if (hit) chain.push(k); id = parent.get(id); if (hit && chain.length >= Number(depth || 3)) break; }
		if (hit) { const k = chain.join(' < '); out.set(k, (out.get(k) ?? 0) + dt); }
	}
	return out;
};
const A = of(a), B = of(b), keys = new Set([ ...A.keys(), ...B.keys() ]);
const rows = [ ...keys ].map(k => [ k, A.get(k) ?? 0, B.get(k) ?? 0 ]).sort((x, y) => Math.abs(y[2] - y[1]) - Math.abs(x[2] - x[1]));
for (const r of rows.slice(0, 15)) console.log(`${(r[2] - r[1]).toFixed(1)}\t${r[1].toFixed(1)}\t${r[2].toFixed(1)}\t${r[0]}`);
