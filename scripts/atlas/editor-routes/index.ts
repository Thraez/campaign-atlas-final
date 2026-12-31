/** The new editor's dev-server routes (ADR-0005), one module each. */
import type { DevRoute } from "../../vite-plugin-atlas-save";
import { blendedImageRoute, blendPictureRoute, blendSeaRoute } from "./blend";
import { audioRoute, filesRoute } from "./files";
import { asideRoute, fullCopyRoute, historyRoute, keepVersionRoute, versionRoute } from "./history";
import { hiddenNamesRoute } from "./hiddenNames";
import { imageRoute, trashRoute, uploadRoute } from "./image";
import {
  importCheckRoute,
  importRoute,
  importStatusRoute,
  importTicksRoute,
  importUndoRoute,
} from "./import";
import { PUBLISH_ROUTES } from "./publish";
import { publishedRoute } from "./published";
import { keysRoute, saveKeysRoute } from "./keys";
import { imagesRoute, noteRoute, notesRoute } from "./notes";
import { RESCUE_ROUTES } from "./rescue";
import { removeVaultNotesRoute } from "./removeVaultNotes";
import { sourceRoute } from "./source";
import { startRoute } from "./start";
import { tellsTable } from "../table/changes";
import { TABLE_ROUTES } from "./table";
import { writeRoute } from "./write";

const ROUTES: readonly DevRoute[] = [
  sourceRoute,
  notesRoute,
  noteRoute,
  imagesRoute,
  imageRoute,
  uploadRoute,
  trashRoute,
  blendPictureRoute,
  blendedImageRoute,
  blendSeaRoute,
  writeRoute,
  startRoute,
  importStatusRoute,
  importCheckRoute,
  importRoute,
  importTicksRoute,
  importUndoRoute,
  removeVaultNotesRoute,
  ...PUBLISH_ROUTES,
  filesRoute,
  audioRoute,
  publishedRoute,
  hiddenNamesRoute,
  keysRoute,
  saveKeysRoute,
  historyRoute,
  keepVersionRoute,
  versionRoute,
  fullCopyRoute,
  asideRoute,
  ...RESCUE_ROUTES,
];

/** The table window looks after every route that can write (R-123). */
export const EDITOR_V2_ROUTES: readonly DevRoute[] = [...ROUTES.map(tellsTable), ...TABLE_ROUTES];
