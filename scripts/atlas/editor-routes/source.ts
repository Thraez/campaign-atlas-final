/** `GET /__atlas/v2/source` and `GET /__atlas/v2/notes` (ADR-0005). Read only. */
import { scanContentFolder } from "../../../src/atlas/content/scanContentFolder";
import type { DevRoute } from "../../vite-plugin-atlas-save";
import { DEV_EDITOR_V2_PATHS } from "../devRoutes";
import { readContentFiles } from "../readContentFiles";
import { editorReply, hashOf, readEditorConfig, readSourceFiles, topFolders } from "./contentRoot";

export const sourceRoute: DevRoute = {
  method: "GET",
  path: DEV_EDITOR_V2_PATHS.source,
  takesBuildLock: false,
  body: null,
  handle: ({ root }) =>
    editorReply(async () => {
      const cfg = readEditorConfig(root);
      return {
        status: 200,
        json: {
          hosting: cfg.hosting,
          folders: topFolders(cfg.contentRoot),
          files: [...readSourceFiles(cfg.contentRoot)].map(([path, text]) => ({
            path,
            text,
            hash: hashOf(text),
          })),
        },
      };
    }),
};

/** One note as Place pin and the map tree list it. */
export interface EditorNote {
  id: string;
  title: string;
  aliases: string[];
  type: string;
  world: string;
  visibility: string;
}

export const notesRoute: DevRoute = {
  method: "GET",
  path: DEV_EDITOR_V2_PATHS.notes,
  takesBuildLock: false,
  body: null,
  handle: ({ root }) =>
    editorReply(async () => {
      const cfg = readEditorConfig(root);
      const files = readContentFiles(cfg.contentRoot, cfg.contentRoot);
      const notes: EditorNote[] = scanContentFolder(files, cfg).notes.map((n) => ({
        id: n.id,
        title: n.title,
        aliases: n.aliases,
        type: n.type ?? "note",
        world: n.relPath.includes("/") ? n.relPath.slice(0, n.relPath.indexOf("/")) : "",
        visibility: n.isSecret ? "dm" : n.visibility,
      }));
      notes.sort((a, b) => a.title.localeCompare(b.title));
      return { status: 200, json: { notes } };
    }),
};
