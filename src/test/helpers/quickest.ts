/**
 * The shortest of up to five runs, in ms, stopping at the first under `enough`. For a limit that guards
 * against code that takes forever on odd input: a busy computer slows one run, slow code slows all.
 */
export function quickest(enough: number, run: () => void): number {
  let best = Infinity;
  for (let i = 0; i < 5 && best >= enough; i++) {
    const start = performance.now();
    run();
    best = Math.min(best, performance.now() - start);
  }
  return best;
}
