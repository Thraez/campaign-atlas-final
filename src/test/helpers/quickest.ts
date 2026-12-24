/**
 * The shortest of up to five runs, in ms, stopping at the first under `enough`. For a limit that guards
 * against code that takes forever on odd input: a busy computer slows one run, slow code slows all.
 * What the code remembers between runs must be made anew by `prepare`, which is not timed: else the
 * second run skips the work the limit is for.
 */
export function quickest<T = void>(
  enough: number,
  run: (made: T) => void,
  prepare?: () => T,
): number {
  let best = Infinity;
  for (let i = 0; i < 5 && best >= enough; i++) {
    const made = prepare?.() as T;
    const start = performance.now();
    run(made);
    best = Math.min(best, performance.now() - start);
  }
  return best;
}
