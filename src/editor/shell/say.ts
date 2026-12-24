/**
 * The editor's messages, so they don't pile up (R-99). One that only tells
 * something goes by itself, and the next one takes its place. One the DM can
 * act on, or that says something went wrong, stays until it is dealt with.
 */
import { toast } from "sonner";

let told: string | number | undefined;

/** Tell what was done. */
export function say(words: string, duration?: number): void {
  // Not one message with new words: that one would keep the time it had left.
  if (told !== undefined) toast.dismiss(told);
  told = toast(words, { duration });
}

/** Why something wasn't done. Gone once something else is (`settled`). */
export const refuse = (problem: string) =>
  toast.error(problem, { id: "refused", duration: Infinity });
export const settled = () => void toast.dismiss("refused");

/** Ctrl+S that didn't work. Gone once it is saved. */
export const sayUnsaved = () =>
  toast.error("Not saved yet. The top bar says why.", { id: "unsaved", duration: Infinity });
export const saved = () => void toast.dismiss("unsaved");
