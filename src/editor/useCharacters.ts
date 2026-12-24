/** Who has a player key in a world (R-72): the names alone, the keys are dropped at once. */
import { useEffect, useState } from "react";
import { parseCharacterKeys } from "@/atlas/secrets/characterKeysFile";
import { keysIo } from "./panels/KeysPanel";

/** null: not known (yet). */
export function useCharacters(world: string): readonly string[] | null {
  const [names, setNames] = useState<readonly string[] | null>(null);
  useEffect(() => {
    let left = false;
    setNames(null);
    void keysIo(world)
      .read()
      .then((text) => {
        const keys = parseCharacterKeys(text ?? "");
        if (!left && keys.ok) setNames(keys.entries.filter((e) => e.key).map((e) => e.name));
      })
      // Not known: no secret is called wrong for it. The keys panel says why.
      .catch(() => undefined);
    return () => {
      left = true;
    };
  }, [world]);
  return names;
}
