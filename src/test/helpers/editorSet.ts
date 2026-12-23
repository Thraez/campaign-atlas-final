/** The test world (`content-next/`) as the new editor's source set, for command and panel tests. */
import fs from "node:fs";
import path from "node:path";
import {
  checkSourceSet,
  checkSourceTexts,
  checkSourceValue,
  campaignFile,
  worldFile,
  type SourceSet,
} from "@/atlas/content/v2SourceSet";
import type { EditorNote } from "@/editor/api";
import type { Command } from "@/editor/model/commands";

const PATHS = [
  "_atlas/atlas.yaml",
  "_atlas/campaigns/main.yaml",
  "_atlas/campaigns/sandbox.yaml",
  "quessaly/_atlas/world.yaml",
  "skerrow/_atlas/world.yaml",
];

export function testSet(): SourceSet {
  const r = checkSourceTexts(
    new Map(PATHS.map((p) => [p, fs.readFileSync(path.join("content-next", p), "utf8")])),
  );
  if (r.ok === false) throw new Error(r.issues[0].message);
  return r.set;
}

/** Run a command, and check as the store does that the result can be saved. */
export function runCommand(set: SourceSet, command: Command): SourceSet {
  const next = command(set);
  const files: [string, Parameters<typeof checkSourceValue>[1]][] = [
    ["_atlas/atlas.yaml", next.atlas],
    ...[...next.worlds].map(([id, w]) => [worldFile(id), w] as const),
    ...[...next.campaigns].map(([id, c]) => [campaignFile(id), c] as const),
  ].map(([p, v]) => [p, v] as [string, Parameters<typeof checkSourceValue>[1]]);
  for (const [p, value] of files) {
    const issue = checkSourceValue(p, value);
    if (issue) throw new Error(`${p}: ${issue.path} ${issue.message}`);
  }
  const check = checkSourceSet(next);
  if (check.ok === false) throw new Error(check.issues[0].message);
  return next;
}

/** Notes the players of every campaign may see, so only the maps decide. */
export const TEST_NOTES: EditorNote[] = [
  "saltmeadow",
  "the-lantern-arch",
  "oskmark",
  "haskel-thimbleby",
  "mossbeck-well",
  "marra-quillon",
  "gilda-moth",
].map((id) => ({
  id,
  title: id,
  aliases: [],
  tags: [],
  type: "place",
  world: "quessaly",
  visibility: "player",
  path: `quessaly/places/${id}.md`,
  hash: id,
  secret: false,
  synced: false,
  links: [],
  playerLinks: [],
  pictures: [],
}));
