/** The new editor's dev-server routes (ADR-0005), one module each. */
import type { DevRoute } from "../../vite-plugin-atlas-save";
import { audioRoute, filesRoute } from "./files";
import { imageRoute, trashRoute, uploadRoute } from "./image";
import { importCheckRoute, importRoute, importStatusRoute, importUndoRoute } from "./import";
import { PUBLISH_ROUTES } from "./publish";
import { keysRoute, saveKeysRoute } from "./keys";
import { imagesRoute, noteRoute, notesRoute } from "./notes";
import { sourceRoute } from "./source";
import { writeRoute } from "./write";

export const EDITOR_V2_ROUTES: readonly DevRoute[] = [
  sourceRoute,
  notesRoute,
  noteRoute,
  imagesRoute,
  imageRoute,
  uploadRoute,
  trashRoute,
  writeRoute,
  importStatusRoute,
  importCheckRoute,
  importRoute,
  importUndoRoute,
  ...PUBLISH_ROUTES,
  filesRoute,
  audioRoute,
  keysRoute,
  saveKeysRoute,
];
