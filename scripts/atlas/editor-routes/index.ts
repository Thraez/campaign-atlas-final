/** The new editor's dev-server routes (ADR-0005), one module each. */
import type { DevRoute } from "../../vite-plugin-atlas-save";
import { imageRoute, trashRoute, uploadRoute } from "./image";
import { importCheckRoute, importRoute, importStatusRoute, importUndoRoute } from "./import";
import { PUBLISH_ROUTES } from "./publish";
import { notesRoute, sourceRoute } from "./source";
import { writeRoute } from "./write";

export const EDITOR_V2_ROUTES: readonly DevRoute[] = [
  sourceRoute,
  notesRoute,
  imageRoute,
  uploadRoute,
  trashRoute,
  writeRoute,
  importStatusRoute,
  importCheckRoute,
  importRoute,
  importUndoRoute,
  ...PUBLISH_ROUTES,
];
