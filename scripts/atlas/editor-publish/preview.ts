/**
 * The player preview (E11): the strict player build of one campaign, in the
 * app its players get, on a port of its own.
 *
 * The dev server can't show that itself: it runs the app in development, with
 * the editor in it. So the player app is built once as `atlas:publish` builds
 * it (about 12 s) and kept until its code changes; after that a preview is the
 * campaign's build and the scans, a few seconds. The campaign's name goes into
 * the page's head and manifest as the publish puts it there, and the scans
 * read the finished site, so a mix-up of two campaigns fails them. Only the
 * service worker is left out, and the server says it is a preview, so the app
 * looks for none and has no offline button, also in a tab of its own.
 *
 * Everything is under `.local-atlas/player-preview/`, a dir per campaign.
 * Nothing is served that didn't pass every scan, or that changed since.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import type http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { PREVIEW_MARK } from "../../../src/atlas/previewMark";
import { campaignStoreDir } from "../build/campaignStore";
import { CAMPAIGN_PUBLIC_DIR_ENV } from "../campaignSitePublicDir";
import { brandIndexHtml, brandManifest } from "../campaignSiteBranding";
import { EditorRouteError } from "../editor-routes/contentRoot";
import { editorConfigFile } from "../liveContent";
import { CAMPAIGN_SITE_STATIC_FILES, stageCampaignPublicDir, toolArgv } from "../publishPlan";
import { digestSite, stampGuard, stampSites } from "../scansStamp";
import { BIND_HOST, listen, siteHandler } from "../serveCampaigns";
import { runChild } from "./child";
import { configPathOf, readContent } from "./content";
import { explainBuild } from "./explain";
import { JobFailure, type JobControl } from "./jobs";
import { runScans } from "./scans";
import { tooBigFindings } from "./tooBig";

export const previewDirOf = (root: string) => path.join(root, ".local-atlas", "player-preview");

export const PREVIEW_STEPS = {
  build: "Build what the players get",
  app: "Build the player app",
  scan: "Safety checks",
};

const REVEALED = "/atlas/revealed.json";

let server: http.Server | null = null;

/** Take the preview off its port. */
export function closePreview(): void {
  server?.close();
  server?.closeAllConnections();
  server = null;
}

/** Everything that decides what the built player app is. */
function appHash(root: string): string {
  const h = createHash("sha256");
  const add = (rel: string) => {
    h.update(`${rel}\0`);
    h.update(fs.readFileSync(path.join(root, rel)));
  };
  const walk = (rel: string) => {
    for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      if (e.isDirectory()) walk(`${rel}/${e.name}`);
      else if (e.isFile()) add(`${rel}/${e.name}`);
    }
  };
  walk("src");
  walk("scripts");
  for (const e of fs.readdirSync(root, { withFileTypes: true })) {
    if (
      e.isFile() &&
      /^(index\.html|package(-lock)?\.json|.*\.config\.[jt]s|tsconfig.*\.json|\.env.*)$/.test(
        e.name,
      )
    )
      add(e.name);
  }
  for (const f of CAMPAIGN_SITE_STATIC_FILES) add(`public/${f}`);
  return h.digest("hex");
}

/** The player app without any campaign in it, built when its code changed. */
async function playerApp(c: JobControl, root: string, dir: string, store: string): Promise<string> {
  const app = path.join(dir, "app");
  const mark = path.join(dir, "app.sha256");
  const hash = appHash(root);
  if (fs.existsSync(mark) && fs.readFileSync(mark, "utf8") === hash) return app;
  // Written back last, so an app half built is never used.
  fs.rmSync(mark, { force: true });
  const stage = path.join(dir, "stage");
  stageCampaignPublicDir({ publicDir: path.join(root, "public"), storeDir: store, dest: stage });
  const { code, lines } = await runChild(
    toolArgv(["vite", "build", "--mode", "production", "--outDir", app, "--emptyOutDir"], root),
    { cwd: root, signal: c.signal, env: { [CAMPAIGN_PUBLIC_DIR_ENV]: stage } },
  );
  fs.rmSync(stage, { recursive: true, force: true });
  if (code !== 0) {
    throw new JobFailure([
      {
        message: "The player app can't be built. This is a fault in the app, not in your atlas.",
        detail: lines.slice(-10).join("\n").trim(),
      },
    ]);
  }
  fs.rmSync(path.join(app, "atlas"), { recursive: true, force: true });
  for (const f of fs.readdirSync(app)) {
    if (/^(sw|workbox-.*)\.js(\.map)?$/.test(f)) fs.rmSync(path.join(app, f));
  }
  fs.writeFileSync(mark, hash);
  return app;
}

/** Build, scan and serve `campaign`; the job ends with its address. */
export async function buildPreview(
  c: JobControl,
  { root, campaign, dir = previewDirOf(root) }: { root: string; campaign: string; dir?: string },
): Promise<void> {
  closePreview();
  c.plan(Object.values(PREVIEW_STEPS));
  c.step(PREVIEW_STEPS.build);
  const content = readContent(root);
  const it = content.campaigns.find((x) => x.id === campaign);
  if (!it) throw new JobFailure([{ message: "That campaign isn't in the atlas any more." }]);
  const tooBig = tooBigFindings(content, campaign);
  if (tooBig.length > 0) throw new JobFailure(tooBig);

  const own = path.join(dir, "campaigns", campaign);
  const stores = path.join(own, "stores");
  const store = campaignStoreDir(stores, campaign);
  const site = path.join(own, "site");
  fs.rmSync(own, { recursive: true, force: true });
  fs.mkdirSync(own, { recursive: true });
  const built = await runChild(
    toolArgv(
      [
        "tsx",
        "scripts/build-atlas.ts",
        "--player",
        "--strict",
        "--config",
        editorConfigFile(root),
        "--campaign",
        campaign,
        "--out",
        stores,
      ],
      root,
    ),
    { cwd: root, signal: c.signal },
  );
  if (built.code !== 0) {
    throw new JobFailure(explainBuild(content, built.code, built.lines, campaign));
  }

  c.step(PREVIEW_STEPS.app);
  const app = await playerApp(c, root, dir, store);
  fs.cpSync(app, site, { recursive: true });
  const rewrite = (file: string, change: (text: string) => string) => {
    const f = path.join(site, file);
    fs.writeFileSync(f, change(fs.readFileSync(f, "utf8")));
  };
  rewrite("index.html", (html) => brandIndexHtml(html, it.name));
  rewrite("manifest.webmanifest", (m) =>
    JSON.stringify({ ...(JSON.parse(m) as object), ...brandManifest(it.name) }),
  );
  fs.cpSync(store, path.join(site, "atlas"), { recursive: true });

  c.step(PREVIEW_STEPS.scan);
  const before = new Map([[site, digestSite(site)]]);
  const reports = await runScans(
    c,
    content,
    toolArgv(
      ["tsx", "scripts/atlas/preview-scan.ts", configPathOf(root), campaign, store, site],
      root,
    ),
  );
  const scans = reports.map((r) => r.label);
  stampSites({ entries: [{ campaign, siteDir: site, scans }], before, scansNow: () => scans });

  const serve = siteHandler(site, stampGuard(campaign, site));
  const up = await listen((req, res, port) => {
    // Not in the page: the scans take nothing there that the site build doesn't write.
    res.setHeader("Server-Timing", PREVIEW_MARK);
    // A site with nothing new in it has none, and the app asks for it: no error in the console.
    if (req.url?.split("?")[0] === REVEALED && !fs.existsSync(path.join(site, REVEALED))) {
      res.setHeader("Content-Type", "application/json");
      res.end('{"ids":[]}');
      return;
    }
    serve(req, res, port);
  }, 0);
  up.unref();
  if (c.signal.aborted) {
    up.close();
    return;
  }
  server = up;
  c.job.preview = {
    url: `http://${BIND_HOST}:${(up.address() as AddressInfo).port}/atlas`,
    campaign,
    name: it.name,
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
