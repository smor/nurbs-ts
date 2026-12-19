// The glTF 2.0 subset the scene writes and reads (#194). Types and constants only: glTF's own schema governs the rest
// and the Khronos glTF Validator checks it, so no JSON schema of our own is kept. References:
//   The Khronos Group, "glTF 2.0 Specification", version 2.0.1, 2021 (https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html).
//   Cesium, "EXT_mesh_features" and "EXT_structural_metadata", Khronos glTF extension registry.
// Our own data inside any `extras` sits under the one key "nurbs-ts", so it never collides with another tool's.

/**
 * Anything an `extras` field may hold (glTF 2.0 Specification, "Extras"). Unknown fields pass through untouched
 * (SCN-03): the scene's readers keep every field they do not know.
 */
export type GltfExtras = { [field : string] : unknown };

/** The fields every glTF object may carry (glTF 2.0 Specification, "Extensions" and "Extras"). */
export interface GltfObject {
    /** The object's name (glTF 2.0 Specification, "name"). */
    name? : string;
    /** Extension objects by extension name. */
    extensions? : { [extension : string] : unknown };
    /** Application data. */
    extras? : GltfExtras;
}

/** The asset's metadata (glTF 2.0 Specification, "asset"). */
export interface GltfAsset extends GltfObject {
    /** The glTF version, "2.0". */
    version : string;
    /** The lowest glTF version a reader needs, if any. */
    minVersion? : string;
    /** The tool that wrote the file. */
    generator? : string;
    copyright? : string;
}

/** A glTF scene: the nodes it shows (glTF 2.0 Specification, "scene"). */
export interface GltfScene extends GltfObject {
    nodes? : Array<number>;
}

/** A node of the scene's tree (glTF 2.0 Specification, "node"): its transform, its mesh and its children. */
export interface GltfNode extends GltfObject {
    /** The indices of the children. */
    children? : Array<number>;
    /** The index of the node's mesh. */
    mesh? : number;
    /** The node's local transform, 16 numbers, column-major. */
    matrix? : Array<number>;
    /** The node's translation (x, y, z). */
    translation? : Array<number>;
    /** The node's rotation as a unit quaternion (x, y, z, w). */
    rotation? : Array<number>;
    /** The node's scale (x, y, z). */
    scale? : Array<number>;
}

/** A mesh: its primitives (glTF 2.0 Specification, "mesh"). */
export interface GltfMesh extends GltfObject {
    primitives : Array<GltfPrimitive>;
}

/** What a primitive draws, and from which accessors (glTF 2.0 Specification, "mesh.primitive"). */
export interface GltfPrimitive extends GltfObject {
    /** Accessor indices by semantic: POSITION, NORMAL, or an application attribute that starts with "_". */
    attributes : { [semantic : string] : number };
    /** The accessor of the indices, if the primitive is indexed. */
    indices? : number;
    /** The index of the primitive's material; none draws with the default material. */
    material? : number;
    /** The topology: `GLTF.LINES`, `GLTF.TRIANGLES`, ... (default 4, triangles). */
    mode? : number;
}

/** A material (glTF 2.0 Specification, "material"). */
export interface GltfMaterial extends GltfObject {
    pbrMetallicRoughness? : {
        /** Linear red, green, blue and alpha. */
        baseColorFactor? : Array<number>;
        metallicFactor? : number;
        roughnessFactor? : number;
    };
    /** Whether both sides of a triangle are drawn (glTF 2.0 Specification, "material.doubleSided"); default false. */
    doubleSided? : boolean;
}

/** A typed view of a buffer view's bytes (glTF 2.0 Specification, "accessor"). */
export interface GltfAccessor extends GltfObject {
    /** The index of the buffer view the accessor reads. */
    bufferView? : number;
    /** The offset into the buffer view, in bytes. */
    byteOffset? : number;
    /** A `GLTF` component type: 5120 to 5126. */
    componentType : number;
    /** How many elements. */
    count : number;
    /** "SCALAR", "VEC2", "VEC3", "VEC4", "MAT2", "MAT3" or "MAT4". */
    type : string;
    /** The smallest value of each component (required of POSITION). */
    min? : Array<number>;
    /** The largest value of each component (required of POSITION). */
    max? : Array<number>;
    normalized? : boolean;
    /** Sparse storage: refused by the scene's readers. */
    sparse? : unknown;
}

/** A slice of a buffer (glTF 2.0 Specification, "bufferView"). */
export interface GltfBufferView extends GltfObject {
    /** The index of the buffer. */
    buffer : number;
    /** The offset into the buffer, in bytes. */
    byteOffset? : number;
    /** The slice's length, in bytes. */
    byteLength : number;
    /** The stride between elements, in bytes, for vertex data that is not tightly packed. */
    byteStride? : number;
    /** `GLTF.ARRAY_BUFFER` for vertex data, `GLTF.ELEMENT_ARRAY_BUFFER` for indices. */
    target? : number;
}

/** A binary buffer (glTF 2.0 Specification, "buffer"). In memory it has no `uri`: its bytes are an ArrayBuffer. */
export interface GltfBuffer extends GltfObject {
    byteLength : number;
    /** Where a .gltf file finds the bytes; set when a file is written, absent in memory. */
    uri? : string;
}

/**
 * The glTF extension EXT_mesh_features on a primitive: which feature each vertex belongs to (Cesium, "EXT_mesh_features").
 * The scene uses one feature ID set per triangle primitive, per vertex, for the face's index in the part's names.
 */
export interface MeshFeatures {
    featureIds : Array<{
        /** How many features there are. */
        featureCount : number;
        /** N of the primitive's `_FEATURE_ID_N` attribute. */
        attribute? : number;
        /** The property table (of EXT_structural_metadata) that describes each feature. */
        propertyTable? : number;
        label? : string;
    }>;
}

/**
 * The glTF extension EXT_structural_metadata on the root: a schema of classes and property tables of values per
 * feature (Cesium, "EXT_structural_metadata"). The scene keeps each part's face names in a property table.
 */
export interface StructuralMetadata {
    schema : {
        id : string;
        classes : { [name : string] : { name? : string, properties : { [name : string] : { type : string } } } };
    };
    propertyTables : Array<{
        name? : string;
        /** The class of the table's rows. */
        class : string;
        /** The number of rows. */
        count : number;
        /** Per property: the buffer view of the values and, for STRING, that of the offsets. */
        properties : { [name : string] : { values : number, stringOffsets? : number, stringOffsetType? : "UINT8" | "UINT16" | "UINT32" | "UINT64" } };
    }>;
}

/** A glTF 2.0 document: the JSON of a .gltf file or of a .glb file's first chunk (glTF 2.0 Specification, "glTF"). */
export interface Gltf extends GltfObject {
    asset : GltfAsset;
    extensionsUsed? : Array<string>;
    extensionsRequired? : Array<string>;
    /** The index of the scene to show. */
    scene? : number;
    scenes? : Array<GltfScene>;
    nodes? : Array<GltfNode>;
    meshes? : Array<GltfMesh>;
    materials? : Array<GltfMaterial>;
    accessors? : Array<GltfAccessor>;
    bufferViews? : Array<GltfBufferView>;
    buffers? : Array<GltfBuffer>;
}

/** The numbers glTF 2.0 gives its enumerations (glTF 2.0 Specification, "accessor.componentType", "mesh.primitive.mode", "bufferView.target"). */
export const GLTF = {
    /** Component types. */
    BYTE : 5120, UNSIGNED_BYTE : 5121, SHORT : 5122, UNSIGNED_SHORT : 5123, UNSIGNED_INT : 5125, FLOAT : 5126,
    /** The 64-bit float of `KHR_accessor_float64`, which the exact B-rep's numbers use (`KHR_brep`, #254). */
    DOUBLE : 5130,
    /** Primitive modes. */
    POINTS : 0, LINES : 1, TRIANGLES : 4,
    /** Buffer view targets: vertex data and indices. */
    ARRAY_BUFFER : 34962, ELEMENT_ARRAY_BUFFER : 34963,
    /** The components of each accessor type. */
    COMPONENTS : { SCALAR : 1, VEC2 : 2, VEC3 : 3, VEC4 : 4, MAT2 : 4, MAT3 : 9, MAT4 : 16 } as { [type : string] : number },
    /** The bytes of each component type. */
    BYTES : { 5120 : 1, 5121 : 1, 5122 : 2, 5123 : 2, 5125 : 4, 5126 : 4, 5130 : 8 } as { [componentType : number] : number }
} as const;
