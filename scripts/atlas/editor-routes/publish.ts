/**
 * The player preview's and Publish's routes (E11, E12). Each POST starts one
 * job and answers at once; `GET job` tells how it goes. The jobs are loaded
 * when first used: they pull in the whole build and every scan.
 */
import type { JobKind } from "../../../src/editor/publish/types";
import type { DevRoute } from "../../vite-plugin-atlas-save";
import { DEV_EDITOR_V2_PATHS } from "../devRoutes";
import { EditorRouteError, editorReply, readEditorConfig } from "./contentRoot";

const BODY = { maxBytes: 1024 };

// The job takes the build lock itself and keeps it after the reply.
const route = (
  method: "GET" | "POST",
  path: string,
  json: (req: Parameters<DevRoute["handle"]>[0]) => Promise<unknown>,
): DevRoute => ({
  method,
  path,
  takesBuildLock: false,
  body: method === "POST" ? BODY : null,
  handle: (req) => editorReply(async () => ({ status: 200, json: { job: await json(req) } })),
});

function readKind(v: unknown): JobKind {
  if (v === "preview" || v === "check" || v === "push") return v;
  throw new EditorRouteError(400, "InvalidBody", "Which job?");
}

const jobs = () => import("../editor-publish/jobs");

export const PUBLISH_ROUTES: readonly DevRoute[] = [
  route("POST", DEV_EDITOR_V2_PATHS.preview, async ({ root, body }) => {
    const { buildPreview, readCampaign } = await import("../editor-publish/preview");
    const campaign = readCampaign(body);
    readEditorConfig(root);
    return (await jobs()).startJob("preview", (c) => buildPreview(c, { root, campaign }));
  }),
  route("POST", DEV_EDITOR_V2_PATHS.publishCheck, async ({ root }) => {
    const { runCheck } = await import("../editor-publish/check");
    const { saveReport } = await import("../editor-publish/report");
    readEditorConfig(root);
    return (await jobs()).startJob(
      "check",
      (c) => runCheck(c, root),
      (job) => saveReport(root, job),
    );
  }),
  route("POST", DEV_EDITOR_V2_PATHS.publishPush, async ({ root }) => {
    const { commitAndPush } = await import("../editor-publish/push");
    readEditorConfig(root);
    return (await jobs()).startJob("push", (c) => commitAndPush(c, root));
  }),
  route("GET", DEV_EDITOR_V2_PATHS.publishReport, async ({ root }) => {
    const { readReport } = await import("../editor-publish/report");
    return readReport(root);
  }),
  route("GET", DEV_EDITOR_V2_PATHS.job, async ({ url }) =>
    (await jobs()).latestJob(readKind(url.searchParams.get("kind"))),
  ),
  route("POST", DEV_EDITOR_V2_PATHS.jobStop, async ({ body }) => {
    const kind = readKind((body as { kind?: unknown } | null)?.kind);
    const { latestJob, stopJob } = await jobs();
    await stopJob(kind);
    // Nobody looks at it any more, so it leaves its port.
    if (kind === "preview") (await import("../editor-publish/preview")).closePreview();
    return latestJob(kind);
  }),
];
