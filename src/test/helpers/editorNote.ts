import type { EditorNote } from "@/editor/api";

/** A note as the editor lists it, seen by players unless told otherwise. */
export function editorNote(n: Partial<EditorNote> & { id: string }): EditorNote {
  const world = n.world ?? "quessaly";
  return {
    title: n.id,
    aliases: [],
    tags: [],
    type: "place",
    world,
    path: `${world}/places/${n.id}.md`,
    visibility: "player",
    secret: n.visibility === "dm" || n.visibility === "hidden",
    synced: false,
    links: [],
    playerLinks: [],
    pictures: [],
    hash: "",
    ...n,
  };
}
