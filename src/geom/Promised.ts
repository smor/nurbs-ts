// The promise API of verb's `...Async` methods, without upstream's worker dispatcher.

/**
 * Runs `f` at once, on the calling thread, and returns its value as a promise; a throw becomes a rejection.
 *
 * This is what upstream verb's `exe/Dispatcher` did in this port since the start: it never owned a worker pool, it
 * computed the value inside the promise. The `...Async` methods of `NurbsCurve`, `NurbsSurface` and `Intersect` keep
 * that contract: the same values, still promises, still computed on the calling thread.
 *
 * Evaluation off the main thread is the engine's job (`src/engine`, docs/engine.md): whole documents run in a worker.
 * A geometry method cannot reach the engine, because `geom` sits below `model`.
 *
 * @param f the computation; it runs inside the promise executor, so it starts before `promised` returns
 * @returns a promise of the value of `f`, rejected with whatever `f` throws
 */
export function promised<T>( f : () => T ) : Promise<T> {
    return new Promise<T>( resolve => resolve( f() ) );
}
