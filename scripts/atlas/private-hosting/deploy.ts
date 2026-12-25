/**
 * The four things `npm run atlas:deploy` can do for one campaign (H-01, H-02):
 *
 *   check        look at the built site and say what would be sent. Sends nothing.
 *   placeholder  make the Cloudflare project and upload an empty page, so
 *                there is something to put the sign-in in front of.
 *   closed       ask for the site as a stranger. Fails unless every address
 *                sends the stranger to the sign-in page.
 *   send         check, closed, upload, then closed again on the real files.
 *
 * `send` refuses while any address is open, so a real atlas can't go up
 * before its sign-in works.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  createProject,
  getProject,
  noAnswer,
  openProblems,
  type Account,
  type Fetch,
  type Project,
  type Upload,
} from "./cloudflare.js";
import { DeployRefusal, deployableSite, projectFor } from "./sites.js";
import { stageUpload, writePlaceholder } from "./upload.js";

export const ACTIONS = ["check", "placeholder", "closed", "send"] as const;
export type Action = (typeof ACTIONS)[number];

export interface DeployArgs {
  action: Action;
  campaign: string;
  configPath: string;
}

/** `<action> --campaign <id> [--config <file>]`; the action defaults to `check`. */
export function parseDeployArgs(argv: string[]): DeployArgs {
  const args: DeployArgs = { action: "check", campaign: "", configPath: "atlas.config.json" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--campaign" || a === "--config") {
      const v = argv[++i];
      if (!v) throw new DeployRefusal(`${a} needs a value`);
      if (a === "--campaign") args.campaign = v;
      else args.configPath = v;
    } else if (i === 0 && (ACTIONS as readonly string[]).includes(a)) args.action = a as Action;
    else throw new DeployRefusal(`unknown argument ${JSON.stringify(a)}`);
  }
  if (!args.campaign) throw new DeployRefusal("--campaign <id> is missing");
  return args;
}

/** The files a stranger is refused by name: the data, and one file of each kind the site has. */
export function probePaths(files: readonly string[]): string[] {
  const first = (re: RegExp) => files.find((f) => re.test(f));
  return [
    "/",
    ...[
      first(/^atlas\/atlas\.json$/),
      first(/^atlas\/search-index\.json$/),
      first(/^atlas\/assets\/.*\.(png|jpe?g|webp|svg|gif)$/i),
      first(/^atlas\/assets\/audio\/[^/]+\.(ogg|mp3|m4a|wav)$/i),
      first(/^assets\/.*\.js$/),
    ].flatMap((f) => (f ? [`/${f}`] : [])),
  ];
}

export interface DeployDeps {
  account: () => Account;
  upload: (account: Account) => Upload;
  fetch: Fetch;
  log: (line: string) => void;
  /** Between two looks for the new upload. */
  wait?: (ms: number) => Promise<void>;
}

const NO_PROJECT = "has no Cloudflare project yet. Run `placeholder` first";
const TRIES = 10;
const ALARM =
  "THE SITE WAS SENT AND STRANGERS MAY BE ABLE TO OPEN IT. Delete the project in Cloudflare now, then look at the sign-in settings:";
const UNCHECKED =
  "The site was sent, but its sign-in could not be checked, because an address gives no answer yet. Run `closed` in a few minutes:";

export async function deploy(
  { action, campaign, configPath }: DeployArgs,
  root: string,
  deps: DeployDeps,
): Promise<void> {
  const { log, fetch } = deps;
  const wait = deps.wait ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-deploy-"));
  const dir = path.join(scratch, "site");
  const cwd = path.join(scratch, "empty");
  fs.mkdirSync(cwd);

  const mustBeClosed = async (project: Project, paths: string[], after: string) => {
    const open = await openProblems(project, paths, fetch);
    if (open.length > 0) throw new DeployRefusal(`${after}\n  ${open.join("\n  ")}`);
  };
  /** After an upload. A new address may take a moment to answer: silence is asked again, not called open. */
  const mustHaveStayedClosed = async (project: Project, paths: string[]) => {
    for (let i = 1; ; i++) {
      const open = await openProblems(project, paths, fetch);
      if (open.length === 0) return;
      const silent = open.every(noAnswer);
      if (!silent || i === TRIES) {
        throw new DeployRefusal(`${silent ? UNCHECKED : ALARM}\n  ${open.join("\n  ")}`);
      }
      await wait(3000);
    }
  };
  /** Upload `dir` and wait until Cloudflare lists it as the newest. */
  const send = async (account: Account, name: string, before: Project): Promise<Project> => {
    const status = deps.upload(account)(name, dir, cwd);
    if (status !== 0) throw new Error(`the upload failed (exit ${status})`);
    for (let i = 0; i < TRIES; i++) {
      const now = await getProject(account, name, fetch);
      if (now?.latestUrl && now.latestUrl !== before.latestUrl) return now;
      await wait(2000);
    }
    throw new Error("the upload ended, but Cloudflare doesn't list it. Run `closed` in a minute");
  };

  try {
    if (action === "check" || action === "send") {
      const site = deployableSite({ root, configPath: path.resolve(root, configPath), campaign });
      const files = stageUpload(site, dir);
      log(`${site.name}: every scan passed on this site. ${files.length} files.`);
      if (action === "check") {
        log(`Nothing was sent. \`send\` would upload it to the project "${site.project}".`);
        return;
      }
      const account = deps.account();
      const project = await getProject(account, site.project, fetch);
      if (!project) throw new DeployRefusal(`${campaign} ${NO_PROJECT}`);
      await mustBeClosed(
        project,
        ["/", "/atlas/atlas.json"],
        "Nothing was sent, because strangers could open the site:",
      );
      let now: Project;
      try {
        now = await send(account, site.project, project);
      } catch (e) {
        // It may have gone wrong only after the files were up.
        const after = await getProject(account, site.project, fetch).catch(() => null);
        if (after && after.latestUrl !== project.latestUrl) {
          await mustHaveStayedClosed(after, probePaths(files));
        }
        throw e;
      }
      await mustHaveStayedClosed(now, probePaths(files));
      log(`Sent. Players sign in at https://${now.hosts[0]}/`);
      return;
    }

    const name = projectFor(root, campaign);
    const account = deps.account();
    let project = await getProject(account, name, fetch);
    if (action === "closed") {
      if (!project) throw new DeployRefusal(`${campaign} ${NO_PROJECT}`);
      await mustBeClosed(project, ["/", "/atlas/atlas.json"], "Strangers can open the site:");
      log(`Closed: every address of "${name}" asks a stranger to sign in.`);
      return;
    }
    if (project?.latestUrl) {
      throw new DeployRefusal(
        `"${name}" already holds an upload, and the placeholder would replace it. Go on with \`closed\``,
      );
    }
    if (!project) {
      await createProject(account, name, fetch);
      project = await getProject(account, name, fetch);
      if (!project) throw new Error(`Cloudflare did not make the project "${name}"`);
    }
    writePlaceholder(dir);
    const now = await send(account, name, project);
    log(`The empty page is at https://${now.hosts[0]}/`);
    log("Now put the sign-in in front of it (docs/PRIVATE-HOSTING.md, step 5).");
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}
