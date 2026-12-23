/** The new editor's dev-server routes (ADR-0005), one module each. */
import type { DevRoute } from "../../vite-plugin-atlas-save";
import { imageRoute, trashRoute, uploadRoute } from "./image";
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
  ...PUBLISH_ROUTES,
];
