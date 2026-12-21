// The overlay layer's "View" menu (#650, the owner's decision of 2026-12-20: the switch is a menu laid over the view, like
// Blender's Viewport Display): the ways of drawing the 3D view this machine offers (Auto, Rays and Mesh; Auto the default
// since slice 7), the active one checked, how Auto draws the view now, and what the active one can draw, read from its
// capabilities, so that the menus over the view offer only that.
import type { DrawShading, ViewAdapter, ViewCapabilities } from "@nurbs-ts/draw-three";

/** The words for a shading mode, in a menu (the data pictures are for tests and have none). */
const SHADING_WORDS : Readonly<Partial<Record<DrawShading, string>>> = { studio : "Studio", zebra : "Zebra", curvature : "Curvature" };

/** The shadings an adapter offers people, with their words, in its order: the shading menu's options. */
export const shadingOptions = ( c : ViewCapabilities ) : Array<[DrawShading, string]> =>
    c.shadings.flatMap( s => { const w = SHADING_WORDS[s]; return w == null ? [] : [[s, w] as [DrawShading, string]]; } );

const PICK_WORDS : Record<ViewCapabilities["picks"][number], string> = { face : "faces", preview : "previewed values", piece : "shelf pieces" };
// "a", "a and b", "a, b and c"
const list = ( words : ReadonlyArray<string> ) : string => words.length < 2 ? words.join( "" ) : `${words.slice( 0, -1 ).join( ", " )} and ${words[words.length - 1] ?? ""}`;

/** What an adapter can draw, in words, one line per capability it has, in a fixed order: the menu's list. */
function capabilityWords( c : ViewCapabilities ) : Array<string> {
    const out : Array<string> = [];
    const shadings = shadingOptions( c ).map( ( [, w] ) => w );
    if (shadings.length > 0) out.push( `Shading: ${shadings.join( ", " )}` );
    if (c.picks.length > 0) out.push( `Names the ${list( c.picks.map( p => PICK_WORDS[p] ) )} under the pointer` );
    if (c.previews) out.push( "Previews of values beside the part" );
    if (c.shelf) out.push( "The shelf: every output at once" );
    return out;
}

/**
 * The "View" menu: a button over the 3D view ("View: Auto") that opens the adapters offered, as radio buttons, how the
 * view is drawn now (`status`: Auto's words, null for none), and the active adapter's capabilities.
 */
export function ViewMenu( { adapters, active, onChoose, status = null } : { adapters : ReadonlyArray<ViewAdapter>, active : ViewAdapter | null, onChoose : ( id : string ) => void, status? : string | null } ) {
    return <details className="view-menu">
        <summary title="How the 3D view is drawn, and what it can show">View: {active?.label ?? "…"}</summary>
        <div className="view-menu-panel">
            <fieldset>
                <legend>Draw the view by</legend>
                {adapters.map( a => <label key={a.id}><input type="radio" name="view-adapter" value={a.id} checked={a.id == active?.id}
                    onChange={() => onChoose( a.id )} /> {a.label}</label> )}
            </fieldset>
            {status != null && <p className="view-status" role="status">{status}</p>}
            {active != null && <>
                <p className="view-can-title">{active.label} can draw:</p>
                <ul className="view-can">{capabilityWords( active.capabilities() ).map( w => <li key={w}>{w}</li> )}</ul>
            </>}
        </div>
    </details>;
}
