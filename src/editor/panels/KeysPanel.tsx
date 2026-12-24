/**
 * Player keys (R-66): the old editor's own panel, with its guards against
 * losing keys, on the new editor's route.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ConflictError } from "@/atlas/save/localFsSave";
import {
  CharacterKeysPanel,
  type CharacterKeysIo,
  type UnsavedKeys,
} from "@/atlas/secrets/CharacterKeysPanel";
import { DEV_EDITOR_V2_PATHS as PATHS } from "../../../scripts/atlas/devRoutes";
import { ApiError, call, post } from "../api";
import { Hint, Panel } from "./fields";

export const keysIo = (world: string): CharacterKeysIo => ({
  read: async () =>
    (await call<{ text: string | null }>(`${PATHS.keys}?world=${encodeURIComponent(world)}`)).text,
  write: async (text, baseHash) => {
    try {
      await post(PATHS.keys, JSON.stringify({ world, text, baseHash }));
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        throw new ConflictError("stale-base", world);
      }
      throw e;
    }
  },
});

/** Keys that aren't saved, by world. They outlive the panel, until the page goes. */
const unsaved = new Map<string, UnsavedKeys>();
export const keysUnsaved = () => unsaved.size > 0;

export function KeysPanel({
  world,
  name,
  onClose,
}: {
  world: string;
  name: string;
  onClose: () => void;
}) {
  const io = useMemo(() => keysIo(world), [world]);
  const [left] = useState(() => unsaved.get(world));
  const [open, setOpen] = useState(!!left);
  const onUnsaved = useCallback(
    (now: UnsavedKeys | null) => {
      if (now) unsaved.set(world, now);
      else unsaved.delete(world);
      setOpen(!!now);
    },
    [world],
  );
  useEffect(() => {
    // Open again, so it is being dealt with.
    toast.dismiss("keys-unsaved");
    return () => {
      if (!unsaved.has(world)) return;
      toast.warning(
        `The player keys of ${name} aren't saved yet. Open Player keys again and press Save keys.`,
        { id: "keys-unsaved", duration: 12000 },
      );
    };
  }, [world, name]);
  return (
    <Panel title={`Player keys: ${name}`} onClose={onClose}>
      <Hint>
        A player types their key on the site to read what is written for their character alone. Keys
        stay on this computer: they are never published, and Undo doesn't touch them. Press Save
        keys when you are done. A new key only works after the next publish.
      </Hint>
      {open && (
        <p role="status" className="rounded border border-primary/50 bg-primary/10 p-2 text-xs">
          These changes aren't saved yet. Press Save keys.
        </p>
      )}
      {/* Its own height, so Save keys follows the list. */}
      <div>
        <CharacterKeysPanel
          key={world}
          contentRoot=""
          world={world}
          io={io}
          unsaved={left}
          onUnsaved={onUnsaved}
        />
      </div>
    </Panel>
  );
}
