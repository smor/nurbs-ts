// The viewer's surface shadings (#195; moved from viewer/main.ts at 1247db4 as they were): "studio", physically based
// shading in a soft room; "zebra", reflection lines, the reflection of an environment of parallel stripes, which move
// with the view, and whose continuity across a seam reads off the seam's continuity (stripes break: G0, position only;
// kink: G1, tangent; flow smoothly: G2, curvature); "isophotes", lines of equal angle between the normal and a fixed
// light, fixed to the object, the same test without the view dependence. Reference: the three.js r187 manual
// (ShaderMaterial, MeshStandardMaterial).
import * as THREE from "three";

/** A surface shading of the stage: `studio`, `zebra` or `isophotes`. */
export type StageShading = "studio" | "zebra" | "isophotes";

/** The materials of the shadings, made once and kept: every surface of a stage shares the one of its shading. */
export interface Shadings {
    /** The material of this shading (the analysis shadings share one, whose mode this sets). */
    material( mode : StageShading ) : THREE.Material;
    /** How many stripes the analysis shadings draw. */
    stripes( n : number ) : void;
    /** Whether the zebra's stripes run across the view (horizontal) rather than along it (vertical). */
    across( on : boolean ) : void;
    /** Whether this material is one of the kept ones. */
    owns( m : THREE.Material ) : boolean;
    /** Frees the materials. */
    dispose() : void;
}

/**
 * The viewer's shadings: a studio material that reads per-vertex colours, and the analysis shader with its uniforms.
 *
 * @param stripes how many stripes the analysis shadings start with
 */
export function shadings( stripes : number ) : Shadings {
    const uniforms = { mode : { value : 0 }, stripes : { value : stripes }, across : { value : 0 }, light : { value : new THREE.Vector3( 0.3, -0.5, 0.81 ).normalize() } };
    let studio : THREE.Material | null = null, analysis : THREE.Material | null = null;
    return {
        material( mode ) {
            if (mode == "studio") return studio ??= new THREE.MeshStandardMaterial( { vertexColors : true, roughness : 0.45, metalness : 0.0, side : THREE.DoubleSide,
                polygonOffset : true, polygonOffsetFactor : 1, polygonOffsetUnits : 1 } );
            uniforms.mode.value = mode == "zebra" ? 0 : 1;
            return analysis ??= new THREE.ShaderMaterial( {
                uniforms, side : THREE.DoubleSide, polygonOffset : true, polygonOffsetFactor : 1, polygonOffsetUnits : 1,
                vertexShader : `
            varying vec3 vViewNormal; varying vec3 vViewPos; varying vec3 vWorldNormal;
            void main() {
                vec4 mv = modelViewMatrix * vec4( position, 1.0 );
                vViewPos = mv.xyz;
                vViewNormal = normalize( normalMatrix * normal );
                vWorldNormal = normalize( mat3( modelMatrix ) * normal );
                gl_Position = projectionMatrix * mv;
            }`,
                fragmentShader : `
            uniform int mode; uniform float stripes; uniform vec3 light; uniform int across;
            varying vec3 vViewNormal; varying vec3 vViewPos; varying vec3 vWorldNormal;
            const float PI = 3.141592653589793;
            void main() {
                vec3 n = normalize( vViewNormal );
                if (!gl_FrontFacing) n = -n;
                float x;
                if (mode == 0) {
                    // reflect the view ray and take its angle around the view's vertical axis (vertical stripes) or
                    // its elevation (horizontal stripes)
                    vec3 r = reflect( normalize( vViewPos ), n );
                    x = across == 1 ? asin( clamp( r.y, -1.0, 1.0 ) ) / PI : atan( r.x, -r.z ) / PI;
                } else {
                    vec3 w = normalize( vWorldNormal ) * (gl_FrontFacing ? 1.0 : -1.0);
                    x = acos( clamp( dot( w, light ), -1.0, 1.0 ) ) / PI;
                }
                float f = x * stripes;
                // anti-aliased square wave: the edge is as wide as a pixel
                float w = fwidth( f );
                float s = smoothstep( 0.5 - w, 0.5 + w, abs( fract( f ) - 0.5 ) * 2.0 );
                float shade = 0.35 + 0.65 * abs( n.z );
                vec3 dark = vec3( 0.08, 0.09, 0.1 ), lit = vec3( 0.97 ) * shade + 0.03;
                gl_FragColor = vec4( mix( dark, lit, s ), 1.0 );
            }`,
            } );
        },
        stripes( n ) { uniforms.stripes.value = n; },
        across( on ) { uniforms.across.value = on ? 1 : 0; },
        owns( m ) { return m === studio || m === analysis; },
        dispose() { studio?.dispose(); analysis?.dispose(); },
    };
}
