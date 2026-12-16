// JSON written for people and diffs: indented, but any object or array that fits in `width` characters on one line is
// written on one line (a sketch's points and constraints, one per line, instead of six lines each). Same data as
// JSON.stringify; only the white space differs.
export function jsonText( value, indent = 1, width = 120 ) {
    const pad = ( n ) => " ".repeat( n * indent );
    const write = ( v, depth ) => {
        const flat = JSON.stringify( v );
        if (v == null || typeof v != "object" || flat.length + depth * indent <= width) return flat;
        const inner = Array.isArray( v )
            ? v.map( x => pad( depth + 1 ) + write( x, depth + 1 ) )
            : Object.entries( v ).filter( ( [, x] ) => x !== undefined ).map( ( [k, x] ) => pad( depth + 1 ) + JSON.stringify( k ) + ": " + write( x, depth + 1 ) );
        return Array.isArray( v ) ? `[\n${inner.join( ",\n" )}\n${pad( depth )}]` : `{\n${inner.join( ",\n" )}\n${pad( depth )}}`;
    };
    return write( value, 0 ) + "\n";
}
