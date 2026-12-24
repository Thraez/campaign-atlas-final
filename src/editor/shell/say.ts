/**
 * The editor's messages, so they don't pile up (R-99). One that only tells
 * something goes by itself, and the next one takes its place. One the DM can
 * act on, or that says something went wrong, stays until it is dealt with.
 */
import { toast } from "sonner";

/**
 * One place for a message: the next one takes it. Never by the same id: a message
 * that is fading out would take the new one with it, unread.
 */
function place() {
  let last: string | number | undefined;
  const clear = () => {
    if (last !== undefined) toast.dismiss(last);
    last = undefined;
  };
  const show = (put: () => string | number) => {
    clear();
    last = put();
  };
  return { show, clear };
}
const told = place();
const refused = place();
const unsaved = place();

/** Tell what was done. */
export const say = (words: string, duration?: number) =>
  told.show(() => toast(words, { duration }));

/** Why something wasn't done. Gone once something else is (`settled`). */
export const refuse = (problem: string) =>
  refused.show(() => toast.error(problem, { duration: Infinity }));
export const settled = refused.clear;

/** Ctrl+S that didn't work. Gone once it is saved. */
export const sayUnsaved = () =>
  unsaved.show(() => toast.error("Not saved yet. The top bar says why.", { duration: Infinity }));
export const saved = unsaved.clear;
