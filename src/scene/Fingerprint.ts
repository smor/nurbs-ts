import type { Scene } from "./Scene.js";

// MurmurHash3's 32-bit multiply-rotate constants (x86_128 variant)
const C1 = 0x239b961b, C2 = 0xab0e9789, C3 = 0x38b34ae5, C4 = 0xa1e38b93;

const rotl = ( x : number, r : number ) : number => (x << r) | (x >>> (32 - r));

// the final avalanche of one 32-bit lane
const fmix = ( h : number ) : number => {
    h ^= h >>> 16; h = Math.imul( h, 0x85ebca6b );
    h ^= h >>> 13; h = Math.imul( h, 0xc2b2ae35 );
    return h ^ (h >>> 16);
};

// the seed of every fingerprint (Fingerprint.SEED)
const SEED = 0x315;

const hex = ( h : number ) : string => (h >>> 0).toString( 16 ).padStart( 8, "0" );

/**
 * MurmurHash3, x86_128 variant (Austin Appleby, "MurmurHash3", SMHasher, 2011; public domain), of `bytes`, as four
 * unsigned 32-bit lanes. Little-endian words, as the reference reads them on x86: the 16-byte blocks are read through a
 * `Uint32Array` when `bytes` starts on a 4-byte boundary (an `ArrayBuffer`'s own bytes always do), which is the
 * platform's order; every platform a page or Node runs on today is little-endian.
 *
 * @param bytes the bytes to hash
 * @param seed the seed of the four lanes
 */
function murmur128( bytes : Uint8Array, seed : number ) : [number, number, number, number] {
    const n = bytes.length, blocks = n >>> 4;
    let h1 = seed, h2 = seed, h3 = seed, h4 = seed;
    const aligned = (bytes.byteOffset & 3) == 0;
    const words = aligned ? new Uint32Array( bytes.buffer, bytes.byteOffset, blocks * 4 ) : null;
    const word = ( i : number ) : number => words != null ? words[i] : (bytes[4 * i] | (bytes[4 * i + 1] << 8) | (bytes[4 * i + 2] << 16) | (bytes[4 * i + 3] << 24));
    for (let b = 0; b < blocks; b++) {
        let k1 = word( 4 * b ), k2 = word( 4 * b + 1 ), k3 = word( 4 * b + 2 ), k4 = word( 4 * b + 3 );
        k1 = Math.imul( k1, C1 ); k1 = rotl( k1, 15 ); k1 = Math.imul( k1, C2 ); h1 ^= k1;
        h1 = rotl( h1, 19 ); h1 = (h1 + h2) | 0; h1 = (Math.imul( h1, 5 ) + 0x561ccd1b) | 0;
        k2 = Math.imul( k2, C2 ); k2 = rotl( k2, 16 ); k2 = Math.imul( k2, C3 ); h2 ^= k2;
        h2 = rotl( h2, 17 ); h2 = (h2 + h3) | 0; h2 = (Math.imul( h2, 5 ) + 0x0bcaa747) | 0;
        k3 = Math.imul( k3, C3 ); k3 = rotl( k3, 17 ); k3 = Math.imul( k3, C4 ); h3 ^= k3;
        h3 = rotl( h3, 15 ); h3 = (h3 + h4) | 0; h3 = (Math.imul( h3, 5 ) + 0x96cd1c35) | 0;
        k4 = Math.imul( k4, C4 ); k4 = rotl( k4, 18 ); k4 = Math.imul( k4, C1 ); h4 ^= k4;
        h4 = rotl( h4, 13 ); h4 = (h4 + h1) | 0; h4 = (Math.imul( h4, 5 ) + 0x32ac3b17) | 0;
    }
    // the last 0 to 15 bytes, as the reference's switch takes them
    const t = blocks * 16, r = n & 15;
    let k1 = 0, k2 = 0, k3 = 0, k4 = 0;
    for (let i = r - 1; i >= 0; i--) {
        const v = bytes[t + i], s = (i & 3) * 8;
        if (i >= 12) k4 ^= v << s; else if (i >= 8) k3 ^= v << s; else if (i >= 4) k2 ^= v << s; else k1 ^= v << s;
    }
    if (r > 12) { k4 = Math.imul( k4, C4 ); k4 = rotl( k4, 18 ); k4 = Math.imul( k4, C1 ); h4 ^= k4; }
    if (r > 8) { k3 = Math.imul( k3, C3 ); k3 = rotl( k3, 17 ); k3 = Math.imul( k3, C4 ); h3 ^= k3; }
    if (r > 4) { k2 = Math.imul( k2, C2 ); k2 = rotl( k2, 16 ); k2 = Math.imul( k2, C3 ); h2 ^= k2; }
    if (r > 0) { k1 = Math.imul( k1, C1 ); k1 = rotl( k1, 15 ); k1 = Math.imul( k1, C2 ); h1 ^= k1; }
    h1 ^= n; h2 ^= n; h3 ^= n; h4 ^= n;
    h1 = (h1 + h2 + h3 + h4) | 0; h2 = (h2 + h1) | 0; h3 = (h3 + h1) | 0; h4 = (h4 + h1) | 0;
    h1 = fmix( h1 ); h2 = fmix( h2 ); h3 = fmix( h3 ); h4 = fmix( h4 );
    h1 = (h1 + h2 + h3 + h4) | 0; h2 = (h2 + h1) | 0; h3 = (h3 + h1) | 0; h4 = (h4 + h1) | 0;
    return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

/**
 * Fingerprints of scenes (#315): a 128-bit hash of a scene's bytes, 32 hexadecimal digits. Two scenes with the same
 * glTF JSON and the same buffers, byte for byte, have the same fingerprint, on every machine and in every engine; any
 * other pair has the same one with a probability of about 2^-128 per pair (MurmurHash3 is not a cryptographic hash: it
 * guards against chance, not against a scene made on purpose to collide, which a page and its own engine never are).
 *
 * The engine computes it once, when it builds a scene, and keeps it with the scene (`KeptScenes`); a page compares it
 * with the fingerprint of the scene it holds, and the engine sends a scene only when they differ (docs/engine.md, "Sending
 * only what a page lacks"). The function was chosen by measurement: docs/engine.md gives the cost per megabyte of the
 * candidates.
 */
export const Fingerprint = Object.freeze( {

    /** The seed of the hash: any fixed number; changing it changes every fingerprint, so it never changes. */
    SEED : 0x315,

    /**
     * The fingerprint of bytes: MurmurHash3 x86_128, as 32 hexadecimal digits in the reference's order (h1 to h4, each
     * big-endian), so that it can be checked against the reference's published values.
     *
     * @param bytes the bytes
     * @param seed the seed (default: `SEED`, the one every fingerprint uses)
     */
    bytes( bytes : Uint8Array, seed : number = SEED ) : string {
        return murmur128( bytes, seed ).map( hex ).join( "" );
    },

    /**
     * The fingerprint of a scene: the hash of the hashes of its parts, in order, each with its length (so that no bytes
     * moved from one part to the next give the same fingerprint): its glTF JSON (`JSON.stringify`, UTF-8), then each of
     * its buffers.
     *
     * @param scene the scene
     */
    of( scene : Scene ) : string {
        const parts = [new TextEncoder().encode( JSON.stringify( scene.gltf ) ), ...scene.buffers.map( b => new Uint8Array( b ) )];
        const all = new Uint32Array( 1 + 6 * parts.length );
        all[0] = parts.length;
        parts.forEach( ( p, i ) => {
            all[1 + 6 * i] = p.length % 0x100000000;
            all[2 + 6 * i] = Math.floor( p.length / 0x100000000 );
            all.set( murmur128( p, SEED ), 3 + 6 * i );
        } );
        return murmur128( new Uint8Array( all.buffer ), SEED ).map( hex ).join( "" );
    },
} );
