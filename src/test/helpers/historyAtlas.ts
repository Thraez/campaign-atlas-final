/** A small invented atlas with two campaigns, for the "Earlier versions" tests. */
import { DEV_EDITOR_V2_PATHS as P } from "../../../scripts/atlas/devRoutes";
import type { HistoryApi } from "@/editor/history/api";
import type { editorServer } from "./editorServer";

export const WORLD = "vale/_atlas/world.yaml";
export const HARBOUR = "vale/_atlas/images/harbour.png";
export const MILLER = "vale/npcs/miller.md";
export const FERRY = "vale/places/ferry.md";

const map = (id: string, name: string, rest: string) => `  - id: ${id}
    name: ${name}
    width: 100
    height: 100
    visibility: player
    layers:
      - { id: base, src: images/${id}.png, x: 0, y: 0, width: 100, height: 100 }
    scale: { unitsPerPixel: 1, unitLabel: mi }
    zoom: { min: -2, max: 3 }
${rest}`;

export const campaignText = (id: string, name: string, maps = ["valley", "harbour"]) =>
  `id: ${id}\nname: ${name}\nnotes: vault\nmaps:\n${maps.map((m) => `  ${m}: { state: open }\n`).join("")}`;

export const noteText = (title: string, body: string, visibility = "player") =>
  `---\ntitle: ${title}\natlas:\n  id: ${title.replace(/^The /, "").toLowerCase()}\n  type: npc\n  visibility: ${visibility}\n---\n\n${body}\n`;

export const ATLAS_FILES: Record<string, string | Buffer> = {
  "_atlas/atlas.yaml": `# Written by hand.
schemaVersion: 2
ocean: { width: 1000, height: 1000, sea: default }
worlds: [vale]
campaigns: [red, blue]
onOcean:
  - { map: valley, x: 100, y: 100, scale: 1, rotation: 0 }
`,
  "_atlas/campaigns/red.yaml": campaignText("red", "Red Table"),
  "_atlas/campaigns/blue.yaml": campaignText("blue", "Blue Table"),
  [WORLD]: `schemaVersion: 2
world: { id: vale, name: The Vale }
maps:
${map(
  "valley",
  "Valley",
  `    pins:
      - { note: miller, x: 10, y: 10, visibility: player }
`,
)}${map(
    "harbour",
    "Harbour",
    `    parent: valley
    frame: { x: 40, y: 40, width: 20, height: 20, rotation: 0 }
    enterZoom: 1
    pins:
      - { note: ferry, x: 50, y: 50, visibility: { red: player, blue: dm } }
`,
  )}`,
  "vale/_atlas/images/valley.png": Buffer.from("valley picture"),
  [HARBOUR]: Buffer.from("harbour picture"),
  [MILLER]: noteText("The Miller", "Grinds corn."),
  [FERRY]: noteText("The Ferry", "Crosses at dawn."),
};

export function historyApiOf(server: ReturnType<typeof editorServer>): HistoryApi {
  return {
    list: async () => (await server.call<{ versions: never[] }>("GET", P.history)).versions,
    open: (id) => server.call("GET", P.historyVersion, { id }),
    keep: async () => {
      await server.call("POST", P.history);
    },
    fullCopy: async () => (await server.call<{ file: string }>("POST", P.fullCopy)).file,
    trash: server.api.trash,
  };
}
