// Sonde : temps d'un premier calcul exact et d'une retouche (+5 % sur un paramètre), par exemple de l'éditeur.
const lib = require('/home/claude/nurbs-ts/dist/index.js');
const fs = require('fs'); const dir = '/home/claude/nurbs-ts/editor/samples/';
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.json'))) {
  const doc = JSON.parse(fs.readFileSync(dir + f, 'utf8'));
  try {
    const m = new lib.Model(); let t = Date.now();
    const md = lib.Graph.compile(doc); const r1 = m.evaluate(md); const cold = Date.now() - t;
    const name = Object.keys(doc.nodes).find(k => doc.nodes[k].type === 'number' && typeof doc.nodes[k].in?.value === 'number');
    let warm = null;
    if (name) { const d2 = JSON.parse(JSON.stringify(doc)); d2.nodes[name].in.value *= 1.05;
      t = Date.now(); m.evaluate(lib.Graph.compile(d2)); warm = Date.now() - t; }
    console.log(`${f}\tcold ${cold} ms\tretouche(${name}) ${warm} ms\tverdict ${r1.verdict?.kind}`);
  } catch (e) { console.log(f, 'ERR', e.message.slice(0, 80)); }
}
