// main's binarySTL at 1247db4 (playground/main.ts, lines 467-481), as it was, taking the positions and indices it closed
// over (lastPos, lastIdx) as arguments: see README.md. test/testPlaygroundStl.cjs holds playground/stl.ts to it, byte for
// byte.
import * as THREE from "three";

export function binarySTL( lastPos : Float32Array, lastIdx : Uint32Array ) : Uint8Array {
    const pos = lastPos, idx = lastIdx;
    const n = idx.length / 3;
    const buf = new ArrayBuffer( 84 + n * 50 );
    const dv = new DataView( buf );
    dv.setUint32( 80, n, true );
    let o = 84;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), nr = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
        a.fromArray( pos, idx[3*i] * 3 ); b.fromArray( pos, idx[3*i+1] * 3 ); c.fromArray( pos, idx[3*i+2] * 3 );
        nr.subVectors( b, a ).cross( c.clone().sub( a ) ).normalize();
        for (const v of [nr, a, b, c]) { dv.setFloat32( o, v.x, true ); dv.setFloat32( o + 4, v.y, true ); dv.setFloat32( o + 8, v.z, true ); o += 12; }
        o += 2;
    }
    return new Uint8Array( buf );
}
