/**
 * One campaign's player site, built, scanned and stamped, and then served on a
 * port of its own: what the preview (E11) and the table window (R-123) share.
 *
 * The player app is built once as `atlas:publish` builds it (about 12 s) and
 * kept until its code changes; after that a site is the campaign's build and
 * the scans, a few seconds. The campaign's name goes into the page's head and
 * manifest as the publish puts it there, and the scans read the finished site,
 * so a mix-up of two campaigns fails them. Only the service worker is left out,
 * and the server says it is a preview, so the app looks for none.
 *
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
import { editorConfigFile } from "../liveContent";
import { CAMPAIGN_SITE_STATIC_FILES, stageCampaignPublicDir, toolArgv } from "../publishPlan";
import { digestSite, stampGuard, stampSites } from "../scansStamp";
import { BIND_HOST, listen, plain, resolveSitePath, siteHandler } from "../serveCampaigns";
import { runChild, Stopped } from "./child";
import { configPathOf, readContent } from "./content";
import { explainBuild } from "./explain";
import { JobFailure, type JobControl } from "./jobs";
import { runScans } from "./scans";
import { tooBigFindings } from "./tooBig";

/** What building one takes of a job. */
export type SiteControl = Pick<JobControl, "signal" | "step" | "detail">;

export const SITE_STEPS = {
  build: "Build what the players get",
  app: "Build the player app",
  scan: "Safety checks",
};

const REVEALED = "/atlas/revealed.json";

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

/** The player app without any campaign in it, built when its code changed. Only inside `withApp`. */
async function playerApp(
  c: SiteControl,
  root: string,
  dir: string,
  store: string,
): Promise<string> {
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

/** By app dir: the last one at work there. The preview and the table never build or copy it at once. */
const appTurns = new Map<string, Promise<unknown>>();

/** Bring the player app up to date and hand it to `use`, one caller at a time. */
async function withApp(
  c: SiteControl,
  root: string,
  dir: string,
  store: string,
  use: (app: string) => void,
): Promise<void> {
  const before = appTurns.get(dir) ?? Promise.resolve();
  const mine = before.then(async () => {
    if (c.signal.aborted) throw new Stopped();
    use(await playerApp(c, root, dir, store));
  });
  appTurns.set(
    dir,
    mine.catch(() => {}),
  );
  // Stopped while it waits for the other's build: no need to see the end of that. Its own it
  // does see: the process has to be gone.
  let stop = () => {};
  const stopped = new Promise<void>((resolve) => {
    stop = resolve;
    c.signal.addEventListener("abort", stop, { once: true });
  });
  await Promise.race([before, stopped]);
  c.signal.removeEventListener("abort", stop);
  if (c.signal.aborted) throw new Stopped();
  await mine;
}

export interface PlayerSite {
  /** The finished site, stamped. */
  site: string;
  /** The player store it was made from. */
  store: string;
  /** The campaign's name. */
  name: string;
  /** The scans that passed. */
  scans: string[];
}

/** Build and scan `campaign` in the folder `own`, which is emptied first. */
export async function buildPlayerSite(
  c: SiteControl,
  { root, campaign, appDir, own }: { root: string; campaign: string; appDir: string; own: string },
): Promise<PlayerSite> {
  c.step(SITE_STEPS.build);
  const content = readContent(root);
  const it = content.campaigns.find((x) => x.id === campaign);
  if (!it) throw new JobFailure([{ message: "That campaign isn't in the atlas any more." }]);
  const tooBig = tooBigFindings(content, campaign);
  if (tooBig.length > 0) throw new JobFailure(tooBig);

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

  c.step(SITE_STEPS.app);
  await withApp(c, root, appDir, store, (app) => fs.cpSync(app, site, { recursive: true }));
  const rewrite = (file: string, change: (text: string) => string) => {
    const f = path.join(site, file);
    fs.writeFileSync(f, change(fs.readFileSync(f, "utf8")));
  };
  rewrite("index.html", (html) => brandIndexHtml(html, it.name));
  rewrite("manifest.webmanifest", (m) =>
    JSON.stringify({ ...(JSON.parse(m) as object), ...brandManifest(it.name) }),
  );
  fs.cpSync(store, path.join(site, "atlas"), { recursive: true });

  c.step(SITE_STEPS.scan);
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
  return { site, store, name: it.name, scans };
}

/** The app and pictures and sounds: no text of a note is in these. Whatever else there is may hold some. */
const NO_TEXT = /^\.(html|js|css|woff2?|webmanifest|ico|png|jpe?g|webp|gif|svg|mp3|ogg|wav|m4a)$/;

/**
 * Serve a site `buildPlayerSite` made, for as long as it is what the scans passed.
 * While `withheld` says so, no file that may hold a note's text.
 */
export async function servePlayerSite(
  site: string,
  campaign: string,
  withheld: () => boolean = () => false,
): Promise<{ server: http.Server; origin: string }> {
  const root = fs.realpathSync(site);
  const serve = siteHandler(site, stampGuard(campaign, site));
  const up = await listen((req, res, port) => {
    if (withheld()) {
      // By the file it leads to: a path can be written in many ways.
      const r = resolveSitePath(root, req.url ?? "/");
      if (r.kind === "file" && !NO_TEXT.test(path.extname(r.file).toLowerCase())) {
        return plain(res, 410, "410\n", req.method === "HEAD");
      }
    }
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
  return { server: up, origin: `http://${BIND_HOST}:${(up.address() as AddressInfo).port}` };
}

/** Take a server off its port, its open connections too. */
export function closeServer(server: http.Server | null): void {
  server?.close();
  server?.closeAllConnections();
}
