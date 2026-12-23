/** The new editor's dev-server routes (ADR-0005), one module each. */
import type { DevRoute } from "../../vite-plugin-atlas-save";
import { audioRoute, filesRoute } from "./files";
import { imageRoute, trashRoute, uploadRoute } from "./image";
import { keysRoute, saveKeysRoute } from "./keys";
import { notesRoute, sourceRoute } from "./source";
import { writeRoute } from "./write";

export const EDITOR_V2_ROUTES: readonly DevRoute[] = [
  sourceRoute,
  notesRoute,
  imageRoute,
  uploadRoute,
  trashRoute,
  writeRoute,
  filesRoute,
  audioRoute,
  keysRoute,
  saveKeysRoute,
];
