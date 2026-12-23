/**
 * Start an atlas from nothing: an empty ocean and one campaign that sees
 * nothing yet. The first map added in the editor makes the first world.
 *
 * Only into a content folder that holds no real file (`realEntries`), so an
 * atlas, old or new, can't be overwritten. Used by the editor's start screen
 * (`editor-routes/start.ts`) and by `npm run atlas:new`.
 */
import fs from "node:fs";
import path from "node:path";
import {
  ATLAS_FILE,
  campaignFile,
  checkSourceTexts,
  sourceText,
} from "../../src/atlas/content/v2SourceSet";
import { realEntries } from "./liveContent";

/** Links, saved notes and the config's `pagesCampaign` use this id. The name is the DM's. */
export const FIRST_CAMPAIGN = "main";

export class StartRefused extends Error {
  constructor(
    readonly code: "BadName" | "AtlasExists" | "FolderInUse",
    message: string,
  ) {
    super(message);
  }
}

/** The files of an empty atlas, path to text, `atlas.yaml` last. Refuses a name players can't get. */
export function emptyAtlas(campaignName: string): Map<string, string> {
  const name = campaignName.trim();
  if (!name) throw new StartRefused("BadName", "Give your campaign a name.");
  const campaign = campaignFile(FIRST_CAMPAIGN);
  const files = new Map([
    [campaign, sourceText(campaign, { id: FIRST_CAMPAIGN, name, maps: {}, notes: "hidden" }, null)],
    [
      ATLAS_FILE,
      sourceText(
        ATLAS_FILE,
        {
          schemaVersion: 2,
          ocean: { width: 3000, height: 2000, sea: "default" },
          worlds: [],
          campaigns: [FIRST_CAMPAIGN],
          onOcean: [],
        },
        null,
      ),
    ],
  ]);
  if (!checkSourceTexts(files).ok) {
    throw new StartRefused(
      "BadName",
      "This name can't be used. Try one with only letters, numbers and spaces.",
    );
  }
  return files;
}

/** Write an empty atlas into `contentRoot`, which may be missing. All of it or nothing. */
export function startAtlas(contentRoot: string, campaignName: string): void {
  const files = emptyAtlas(campaignName);
  if (fs.existsSync(path.join(contentRoot, ATLAS_FILE))) {
    throw new StartRefused(
      "AtlasExists",
      "There is already an atlas here. Reload the page to open it.",
    );
  }
  if (realEntries(contentRoot).length > 0) {
    throw new StartRefused(
      "FolderInUse",
      "There are files in the atlas folder now. Reload the page.",
    );
  }
  const written: string[] = [];
  try {
    for (const [rel, text] of files) {
      const abs = path.join(contentRoot, rel);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      // "wx": never over a file that came in the meantime.
      fs.writeFileSync(abs, text, { encoding: "utf8", flag: "wx" });
      written.push(abs);
    }
  } catch (e) {
    for (const abs of written) fs.rmSync(abs, { force: true });
    throw e;
  }
}
