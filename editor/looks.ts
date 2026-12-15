// Looks in the 3D view (drawn by packages/draw-three since #195, src/Looks.ts): each face's material (glTF's
// metallic-roughness: base colour, roughness, metalness, a clear coat for a glaze) and the paint over it, bands and friezes in the solid's own coordinates (the angle round its
// vertical axis, and the height as a fraction of its own), drawn by the shader. A coarse clay's grain is a speckle in
// colour and roughness. Nothing here changes what is built (docs/visual-programming.md, "Looks").

/** Materials the editor offers as presets for a Material node: glTF values for the wares of ancient pottery and more. */
export const PRESETS : Array<{ name : string, values : { color : string, roughness : number, metalness : number, clearcoat : number, grain : number } }> = [
    { name : "Terracotta", values : { color : "#b5653a", roughness : 0.88, metalness : 0, clearcoat : 0, grain : 0.35 } },
    { name : "Impasto", values : { color : "#4b3a2e", roughness : 0.93, metalness : 0, clearcoat : 0, grain : 0.6 } },
    { name : "Black gloss", values : { color : "#17120f", roughness : 0.32, metalness : 0, clearcoat : 0.35, grain : 0.05 } },
    { name : "Red slip", values : { color : "#a8452a", roughness : 0.55, metalness : 0, clearcoat : 0.1, grain : 0.1 } },
    { name : "White slip", values : { color : "#e6dcc8", roughness : 0.8, metalness : 0, clearcoat : 0, grain : 0.2 } },
    { name : "Glaze", values : { color : "#2f6f78", roughness : 0.15, metalness : 0, clearcoat : 0.9, grain : 0 } },
    { name : "Bronze", values : { color : "#8c6a3f", roughness : 0.4, metalness : 1, clearcoat : 0, grain : 0.1 } },
];
