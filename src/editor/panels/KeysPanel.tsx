/**
 * Player keys (R-66): the old editor's own panel, with its guards against
 * losing keys, on the new editor's route.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  CHARACTER_KEYS_VARIABLE,
  githubKeysValue,
  parseCharacterKeys,
  type CharacterKeyEntry,
} from "@/atlas/secrets/characterKeysFile";
import { copyToClipboard } from "@/lib/clipboard";
import { ConflictError } from "@/atlas/save/localFsSave";
import {
  CharacterKeysPanel,
  type CharacterKeysIo,
  type UnsavedKeys,
} from "@/atlas/secrets/CharacterKeysPanel";
import { DEV_EDITOR_V2_PATHS as PATHS } from "../../../scripts/atlas/devRoutes";
import { ApiError, call, post } from "../api";
import { Fold, Hint, Panel } from "./fields";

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

interface WorldName {
  id: string;
  name: string;
}

/** The saved keys of every world, as one value: GitHub holds one secret for the whole atlas (R-105). */
async function copyForGithub(worlds: readonly WorldName[]): Promise<void> {
  const byWorld = new Map<string, CharacterKeyEntry[]>();
  for (const { id, name } of worlds) {
    const keys = await keysIo(id)
      .read()
      .then((text) => parseCharacterKeys(text ?? ""))
      .catch(() => null);
    if (!keys?.ok || keys.unsupported.length > 0) {
      toast.error(`Nothing was copied: the player keys of ${name} can't be read. Open them first.`);
      return;
    }
    byWorld.set(id, keys.entries);
  }
  if (![...byWorld.values()].flat().some((e) => e.key)) {
    toast.error(
      "There are no saved keys to copy. If GitHub still has old ones, delete the secret there.",
    );
  } else if (await copyToClipboard(githubKeysValue(byWorld))) {
    toast.success("Copied. Paste it into the secret on GitHub, and nowhere else.");
  } else {
    toast.error("The keys could not be copied.");
  }
}

export function KeysPanel({
  world,
  name,
  worlds,
  onClose,
}: {
  world: string;
  name: string;
  /** Every world of the atlas: the value for GitHub holds the keys of all. */
  worlds: readonly WorldName[];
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
        are saved on this computer only: they are never published, and Undo doesn't touch them.
        Press Save keys when you are done. A new key only works after the next publish.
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
      <Fold title="For a site that GitHub builds">
        <Hint>
          GitHub can only lock a secret for one character if it has the keys. This copies the saved
          keys of every world of this atlas. On GitHub open the repository, then Settings, Secrets
          and variables, Actions. Press New repository secret, type the name{" "}
          <code className="select-all">{CHARACTER_KEYS_VARIABLE}</code>, paste, and save. After you
          change a key, copy again and edit that secret. Then on GitHub open Actions, Publish Atlas
          (for private sites: Send a private site), Run workflow: Publish here sends nothing when
          only a key changed. Whoever has this text can open every one of these secrets, so paste it
          nowhere else.
        </Hint>
        <Button
          variant="outline"
          size="sm"
          disabled={open}
          title={open ? "Press Save keys first" : undefined}
          onClick={() => void copyForGithub(worlds)}
        >
          <Copy /> Copy for GitHub
        </Button>
      </Fold>
    </Panel>
  );
}
