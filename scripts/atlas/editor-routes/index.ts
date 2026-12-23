/** The new editor's dev-server routes (ADR-0005), one module each. */
import type { DevRoute } from "../../vite-plugin-atlas-save";
import { imageRoute, trashRoute, uploadRoute } from "./image";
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
];
