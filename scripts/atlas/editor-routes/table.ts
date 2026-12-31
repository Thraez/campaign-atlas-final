/**
 * The table window's routes (R-123, part 5), for the DM's bar. Each answers with how the table stands.
 * The table is loaded when first used: it pulls in the whole build and every scan.
 */
import fs from "node:fs";
import path from "node:path";
import { readTableView } from "../../../src/atlas/table/messages";
import type { DevRoute } from "../../vite-plugin-atlas-save";
import { DEV_EDITOR_V2_PATHS } from "../devRoutes";
import type { TableServer } from "../table";
import { EditorRouteError, editorReply, readEditorConfig } from "./contentRoot";

let loaded: Promise<typeof import("../table")> | null = null;
const load = () => (loaded ??= import("../table"));

const route = (
  method: "GET" | "POST",
  path: string,
  act: (table: TableServer, body: unknown, root: string) => unknown,
): DevRoute => ({
  method,
  path,
  takesBuildLock: false,
  body: method === "POST" ? { maxBytes: 2048 } : null,
  handle: ({ root, body }) =>
    editorReply(async () => {
      // Nobody opened one: asking after it shouldn't load it.
      if (method === "GET" && !loaded) return { status: 200, json: { table: null } };
      const table = (await load()).tableOf(root);
      await act(table, body, root);
      return { status: 200, json: { table: table.info() } };
    }),
});

const P = DEV_EDITOR_V2_PATHS;

export const TABLE_ROUTES: readonly DevRoute[] = [
  route("GET", P.table, () => {}),
  route("POST", P.tableOpen, async (table, body, root) => {
    const { readCampaign } = await import("../editor-publish/preview");
    const campaign = readCampaign(body);
    readEditorConfig(root);
    await table.open(campaign);
  }),
  route("POST", P.tableView, (table, body) => {
    const view = readTableView(body);
    if (!view) throw new EditorRouteError(400, "InvalidBody", "Which view?");
    table.look(view);
  }),
  route("POST", P.tableMode, (table, body) =>
    table.mode((body as { mode?: unknown } | null)?.mode),
  ),
  route("POST", P.tableShow, (table) => table.show()),
  route("POST", P.tableClose, (table) => table.close()),
];

/** As the dev server starts: a table that was open gets its port back. Loads nothing when none was. */
export function resumeTable(root: string): void {
  if (!fs.existsSync(path.join(root, ".local-atlas", "player-preview", "table.json"))) return;
  load()
    .then(({ tableOf }) => tableOf(root).resume())
    .catch((e: unknown) => console.warn(`[atlas] the table: ${String(e)}`));
}

/** As it ends. */
export function endTable(): void {
  void loaded?.then(({ shutTable }) => shutTable());
}
