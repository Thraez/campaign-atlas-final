/** Hands a restore the DM has looked at to the store, as one undo step. */
import { CommandError } from "../model/commands";
import type { EditorStore } from "../store";
import type { HistoryApi } from "./api";
import type { Now, Outcome } from "./restore";

const why = (e: unknown) => (e instanceof Error ? e.message : String(e));
const CHANGED = "Something changed in the atlas meanwhile. Look at the list again.";

/** Resolves to why nothing was brought back, or null. */
export async function bringBack(
  store: EditorStore,
  api: Pick<HistoryApi, "keep" | "trash">,
  now: Now,
  out: Outcome,
  label: string,
): Promise<string | null> {
  const asSeen = () => {
    const s = store.getState();
    return s.status === "ready" && s.set === now.set && s.notes === now.notes;
  };
  await store.flush();
  if (store.hasUnsaved()) return "Your last changes aren't saved yet. Save them first.";
  if (!asSeen()) return CHANGED;
  try {
    await api.keep();
  } catch (e) {
    return `The atlas as it is now couldn't be kept first. ${why(e)}`;
  }
  const there = new Set(now.notes.map((n) => n.path));
  for (const path of out.texts.keys()) {
    const problem = there.has(path) ? await store.openNote(path) : null;
    if (problem) return problem;
  }

  const back: Outcome["pictures"] = [];
  const failed = async (problem: string) => {
    // Left in place if this fails: an unused picture, nothing lost.
    for (const p of back) await api.trash(p, false).catch(() => undefined);
    return problem;
  };
  for (const p of out.pictures) {
    try {
      await api.trash(p, true);
      back.push(p);
    } catch (e) {
      return failed(`A map's picture couldn't be brought back. ${why(e)}`);
    }
  }
  if (!asSeen()) return failed(CHANGED);
  const problem = store.run(
    label,
    (set) => {
      if (set !== now.set) throw new CommandError(CHANGED);
      return out.set;
    },
    out.texts,
    out.sources,
  );
  if (problem) return failed(problem);
  await store.flush();
  return null;
}
