/**
 * `GET /__atlas/v2/published?campaign=<id>` (R-73): a campaign's file as `main`
 * holds it, and when it last changed there, for the Fog panel. It asks git on
 * this computer only: Publish is what fetches.
 */
import {
  campaignFile,
  isSafeWorldId,
  readSourcePath,
} from "../../../src/atlas/content/v2SourceSet";
import type { DevRoute } from "../../vite-plugin-atlas-save";
import { DEV_EDITOR_V2_PATHS } from "../devRoutes";
import { contentFolder } from "../editor-publish/content";
import { git, isRepo, PUBLISHED } from "../editor-publish/git";
import { editorReply, EditorRouteError, readEditorConfig } from "./contentRoot";

/** `file` null: it isn't on `main`. `known` false: there is no `main` to ask. */
export type PublishedCampaign =
  { known: false } | { known: true; at: string | null; text: string | null };

export async function publishedCampaign(root: string, id: string): Promise<PublishedCampaign> {
  const cfg = readEditorConfig(root);
  if (!isSafeWorldId(id) || !readSourcePath(campaignFile(id))) {
    throw new EditorRouteError(400, "InvalidQuery", "campaign must be a campaign's id");
  }
  if (!(await isRepo(root))) return { known: false };
  if (!(await git(root, ["rev-parse", "--verify", "--quiet", PUBLISHED])).ok) {
    return { known: false };
  }
  const file = `${contentFolder(root, cfg)}/${campaignFile(id)}`;
  const text = await git(root, ["show", `${PUBLISHED}:${file}`]);
  if (!text.ok) return { known: true, at: null, text: null };
  // First parents only: the day it was merged, not the day it was written.
  const at = await git(root, [
    "log",
    "-1",
    "--first-parent",
    "--format=%cI",
    PUBLISHED,
    "--",
    file,
  ]);
  return { known: true, at: at.ok && at.out ? at.out : null, text: text.out };
}

export const publishedRoute: DevRoute = {
  method: "GET",
  path: DEV_EDITOR_V2_PATHS.published,
  takesBuildLock: false,
  body: null,
  handle: ({ root, url }) =>
    editorReply(async () => ({
      status: 200,
      json: await publishedCampaign(root, url.searchParams.get("campaign") ?? ""),
    })),
};
