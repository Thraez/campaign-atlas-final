/** The images and sounds in a world's `_atlas` folder, read again when the window is in front. */
import { useEffect, useState } from "react";
import { DEV_EDITOR_V2_PATHS as PATHS } from "../../scripts/atlas/devRoutes";
import { call } from "./api";

export interface WorldFiles {
  /** As the source files write them: `images/x.png`, `audio/x.ogg`. */
  images: string[];
  /** Each image's size in bytes. */
  sizes: Record<string, number>;
  audio: string[];
  /** Files in the sound folder whose name or kind can't be used. */
  unusableAudio: string[];
}

/** `version`: read them again when it changes. */
export function useWorldFiles(
  world: string,
  version = 0,
): { files: WorldFiles | null; problem: string | null } {
  const [state, setState] = useState<{ files: WorldFiles | null; problem: string | null }>({
    files: null,
    problem: null,
  });
  useEffect(() => {
    let live = true;
    const load = () =>
      call<WorldFiles>(`${PATHS.files}?world=${encodeURIComponent(world)}`).then(
        (files) => live && setState({ files, problem: null }),
        (e: Error) => live && setState((s) => ({ ...s, problem: e.message })),
      );
    const again = () => void load();
    again();
    window.addEventListener("focus", again);
    return () => {
      live = false;
      window.removeEventListener("focus", again);
    };
  }, [world, version]);
  return state;
}
