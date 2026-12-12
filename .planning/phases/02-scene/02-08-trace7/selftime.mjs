// Self time by function (name, file:line) in two .cpuprofile files, and the difference (b minus a), largest first.
// Usage: node selftime.mjs <a.cpuprofile> <b.cpuprofile> [top]
import fs from 'fs';
const self = f => {
	const p = JSON.parse(fs.readFileSync(f, 'utf8')), byId = new Map(p.nodes.map(n => [ n.id, n ])), out = new Map();
	const dt = new Map();
	for (let i = 0; i < p.samples.length; i++) dt.set(i, (p.timeDeltas[i + 1] ?? 0) / 1000);
	for (let i = 0; i < p.samples.length; i++) {
		const n = byId.get(p.samples[i]), c = n.callFrame;
		const k = `${c.functionName || '(anon)'} ${c.url.split('/').slice(-2).join('/')}:${c.lineNumber + 1}`;
		out.set(k, (out.get(k) ?? 0) + dt.get(i));
	}
	return out;
};
const [ a, b, top ] = process.argv.slice(2), A = self(a), B = self(b);
const keys = new Set([ ...A.keys(), ...B.keys() ]);
const rows = [ ...keys ].map(k => [ k, A.get(k) ?? 0, B.get(k) ?? 0 ]).map(r => [ ...r, r[2] - r[1] ]);
const tot = m => [ ...m.values() ].reduce((x, y) => x + y, 0);
console.log(`total self ms: a ${tot(A).toFixed(0)}, b ${tot(B).toFixed(0)}`);
rows.sort((x, y) => Math.abs(y[3]) - Math.abs(x[3]));
for (const r of rows.slice(0, Number(top ?? 40))) console.log(`${r[3] >= 0 ? '+' : ''}${r[3].toFixed(1)}\t${r[1].toFixed(1)}\t${r[2].toFixed(1)}\t${r[0]}`);
