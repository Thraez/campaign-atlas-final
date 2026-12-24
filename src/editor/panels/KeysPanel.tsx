/**
 * Player keys (R-66): the old editor's own panel, with its guards against
 * losing keys, on the new editor's route.
 */
import { useMemo } from "react";
import { ConflictError } from "@/atlas/save/localFsSave";
import { CharacterKeysPanel, type CharacterKeysIo } from "@/atlas/secrets/CharacterKeysPanel";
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
  return (
    <Panel title={`Player keys: ${name}`} onClose={onClose}>
      <Hint>
        A player types their key on the site to read what is written for their character alone. Keys
        stay on this computer: they are never published, and Undo doesn't touch them. Press Save
        keys when you are done. A new key only works after the next publish.
      </Hint>
      {/* Its own height, so Save keys follows the list. */}
      <div>
        <CharacterKeysPanel key={world} contentRoot="" world={world} io={io} />
      </div>
    </Panel>
  );
}
