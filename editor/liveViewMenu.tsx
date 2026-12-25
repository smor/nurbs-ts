// The View menu and the note under Rays as they read the view's status (#650 slice 7e, editor/viewStatus.ts): each is
// rendered again when the words it shows change, through `useSyncExternalStore`, not when the editor renders.
import { useSyncExternalStore } from "react";
import type { ViewAdapter } from "@nurbs-ts/draw-three";
import { ViewMenu } from "./overlay/ViewMenu.js";
import type { ViewStatus } from "./viewStatus.js";

/**
 * The View menu, with the words of how Auto draws now: rendered again when those words change, not the editor.
 *
 * @param props the menu's adapters, the active one, what choosing one does, and the status it reads
 */
export function LiveViewMenu( { adapters, active, onChoose, status } : { adapters : ReadonlyArray<ViewAdapter>, active : ViewAdapter | null, onChoose : ( id : string ) => void, status : ViewStatus } ) {
    const words = useSyncExternalStore( status.subscribe, status.get );
    return <ViewMenu adapters={adapters} active={active} onChoose={onChoose} status={active?.id == "auto" ? words.auto : null} />;
}

/**
 * The note under Rays: why the rays do not draw their own way just now (nothing when they do).
 *
 * @param props the status it reads
 */
export function RaysNote( { status } : { status : ViewStatus } ) {
    const words = useSyncExternalStore( status.subscribe, status.get );
    return words.note == null ? null : <div className="view-note" role="status">Rays: {words.note}</div>;
}
