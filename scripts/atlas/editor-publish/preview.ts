/**
 * The player preview (E11): the strict player build of one campaign, in the
 * app its players get, on a port of its own.
 *
 * The dev server can't show that itself: it runs the app in development, with
 * the editor in it. `playerSite.ts` builds, scans and serves it; here is the
 * one preview there is at a time.
 *
 * Everything is under `.local-atlas/player-preview/`, a dir per campaign.
 */
import type http from "node:http";
import path from "node:path";
import { EditorRouteError } from "../editor-routes/contentRoot";
import type { JobControl } from "./jobs";
import { buildPlayerSite, closeServer, servePlayerSite, SITE_STEPS } from "./playerSite";

export const previewDirOf = (root: string) => path.join(root, ".local-atlas", "player-preview");

let server: http.Server | null = null;

/** Take the preview off its port. */
export function closePreview(): void {
  closeServer(server);
  server = null;
}

/** Build, scan and serve `campaign`; the job ends with its address. */
export async function buildPreview(
  c: JobControl,
  { root, campaign, dir = previewDirOf(root) }: { root: string; campaign: string; dir?: string },
): Promise<void> {
  closePreview();
  c.plan(Object.values(SITE_STEPS));
  const own = path.join(dir, "campaigns", campaign);
  const { site, name, scans } = await buildPlayerSite(c, { root, campaign, appDir: dir, own });
  const up = await servePlayerSite(site, campaign);
  if (c.signal.aborted) return closeServer(up.server);
  server = up.server;
  c.job.preview = {
    url: `${up.origin}/atlas`,
    campaign,
    name,
    builtAt: new Date().toISOString(),
    scans: scans.length,
  };
}

/** The `{ campaign }` of a preview request, checked against nothing but its shape. */
export function readCampaign(body: unknown): string {
  const id = (body as { campaign?: unknown } | null)?.campaign;
  if (typeof id !== "string" || !/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(id)) {
    throw new EditorRouteError(400, "InvalidBody", "Which campaign?");
  }
  return id;
}
