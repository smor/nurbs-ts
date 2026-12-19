// node tools/exact-view/catvol.mjs [json list of { name, values }]  (after npm run build; N points, default 40000)
// each described primitive: the preview's inside test against the exact solid's tessellation (volume and disagreement)
import path from "node:path"; import url from "node:url";
const root = path.join(path.dirname(url.fileURLToPath(import.meta.url)), "..", ".."), d = f => import(url.pathToFileURL(path.join(root, "dist", f)).href);
const { Catalog } = await d("solid/primitives/Catalog.js"); const { Canonical } = await d("model/Canonical.js");
const only = process.argv[2] ? JSON.parse(process.argv[2]) : null;
for (const e of Catalog.ENTRIES) {
  if (only && !only.some(x => x.name == e.name)) continue;
  const vals = only ? only.find(x => x.name == e.name).values : {};
  const o = Catalog.describe(e.name, vals); if (o == null) continue;
  const s = o.kind == "tube" ? { kind : "tube", spine : o.spine, radius : o.radius, ends : o.ends } : o.kind == "polyhedron" ? { kind : "polyhedron", faces : o.polygons } : o.kind == "box" ? { kind : "box", min : o.min, max : o.max } : o.kind == "revolve" ? { kind : "revolution", pieces : o.pieces } : { kind : "extrusion", pieces : o.pieces, z0 : 0, z1 : o.height };
  const M = o.matrix; const inv = M == null ? null : Canonical.inverse(Canonical.affine(M.slice(0, 3)));
  const solid = Catalog.build(e.name, vals); const mesh = solid.tessellate();
  const vexact = mesh.pieces().reduce((x, y) => x + y.volume, 0);
  const bb = solid.boundingBox(); const N = +(process.env.N ?? 40000); let a = 0, dis = 0, seed = 1;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const V = (bb.max[0]-bb.min[0])*(bb.max[1]-bb.min[1])*(bb.max[2]-bb.min[2]);
  for (let i = 0; i < N; i++) {
    const p = [0,1,2].map(k => bb.min[k] + rnd() * (bb.max[k]-bb.min[k]));
    const q = inv == null ? p : Canonical.apply(inv, p);
    const ins = Canonical.inside(s, q); if (ins) a++;
    if (ins != mesh.containsPoint(p)) dis++;
  }
  console.log((e.name + " " + JSON.stringify(vals)).padEnd(46), "vol exact(mesh)", vexact.toFixed(1).padStart(9), " preview(MC)", (a/N*V).toFixed(1).padStart(9), " disagree", (100*dis/N).toFixed(2) + "%");
}
