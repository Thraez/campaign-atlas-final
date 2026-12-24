/** The pictures a world's notes may show (R-72). */
import { useEffect, useState } from "react";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import { allMaps } from "./model/commands";
import type { NoteActions } from "./panels/noteUi";

/** `images/arch.png` -> `arch.png`, as a note's text names it. */
export const pictureName = (src: string) => src.replace(/^images\//, "");

/**
 * The pictures a note may show. A map's own image on a note could show what
 * the map hides: the build refuses it.
 */
export function useNotePictures(
  set: SourceSet,
  world: string,
  pictures: NoteActions["pictures"],
  wanted = true,
): { list: string[] | null; problem: string | null } {
  const [all, setAll] = useState<string[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (!wanted) return;
    let left = false;
    pictures(world).then(
      (found) => !left && setAll(found),
      (e: unknown) => !left && setProblem(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      left = true;
    };
  }, [pictures, world, wanted]);
  const maps = new Set(
    allMaps(set).flatMap(({ world: w, map }) =>
      w === world ? map.layers.flatMap((l) => [l.src, l.tileSrc]) : [],
    ),
  );
  return { list: all && all.filter((p) => !maps.has(p)), problem };
}
