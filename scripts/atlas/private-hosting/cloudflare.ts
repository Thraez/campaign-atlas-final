/**
 * What the deploy asks of Cloudflare: the Pages project, whether a stranger is
 * sent to the sign-in page, and the upload itself (wrangler).
 *
 * The token comes from the environment only and is never printed.
 */
import { spawnSync } from "node:child_process";
import { DeployRefusal } from "./sites.js";

/** The branch whose uploads are the live site. Set when the project is made. */
export const PRODUCTION_BRANCH = "main";
/** Exact, so an upload never runs a version nobody chose. The last tried line that runs on Node 20. */
export const WRANGLER = "wrangler@4.85.0";

const API = "https://api.cloudflare.com/client/v4";

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export interface Account {
  id: string;
  token: string;
}

export function accountFrom(env: Record<string, string | undefined>): Account {
  const id = env.CLOUDFLARE_ACCOUNT_ID?.trim();
  const token = env.CLOUDFLARE_API_TOKEN?.trim();
  if (!id || !token) {
    throw new DeployRefusal(
      "CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN are not set (docs/PRIVATE-HOSTING.md, step 3)",
    );
  }
  if (!/^[0-9a-f]{32}$/i.test(id)) {
    throw new DeployRefusal("CLOUDFLARE_ACCOUNT_ID should be 32 letters and digits");
  }
  // Fetch quotes a header it can't send in its error, which would print the key.
  if (!/^[\x21-\x7e]+$/.test(token)) {
    throw new DeployRefusal("CLOUDFLARE_API_TOKEN has a space or line break in it. Paste it again");
  }
  return { id, token };
}

export interface Project {
  /** Every address of the live site: `<name>.pages.dev` and any domain of the owner's. */
  hosts: string[];
  /** The newest upload's own address, `https://<hash>.<name>.pages.dev`. */
  latestUrl: string | null;
}

interface ApiProject {
  subdomain?: unknown;
  domains?: unknown;
  production_branch?: unknown;
  source?: unknown;
  latest_deployment?: { url?: unknown } | null;
}

async function call(
  account: Account,
  fetchImpl: Fetch,
  path: string,
  init: RequestInit = {},
): Promise<{ status: number; result?: ApiProject }> {
  const res = await fetchImpl(`${API}/accounts/${account.id}/pages/projects${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${account.token}`, "Content-Type": "application/json" },
  });
  if (res.status === 404) return { status: 404 };
  if (!res.ok) {
    throw new DeployRefusal(
      `Cloudflare answered ${res.status}. ` +
        (res.status === 401 || res.status === 403
          ? 'Check the account id, and that the token may edit "Cloudflare Pages"'
          : "Try again later"),
    );
  }
  return { status: res.status, result: ((await res.json()) as { result?: ApiProject }).result };
}

/** The project, or null when there is none. Refuses one set up in a way that could publish by itself. */
export async function getProject(
  account: Account,
  name: string,
  fetchImpl: Fetch,
): Promise<Project | null> {
  const { status, result } = await call(account, fetchImpl, `/${name}`);
  if (status === 404) return null;
  const no = (why: string): never => {
    throw new DeployRefusal(`Cloudflare project "${name}" ${why}`);
  };
  const subdomain = result?.subdomain;
  if (typeof subdomain !== "string" || !/^[a-z0-9-]+\.pages\.dev$/.test(subdomain)) {
    return no("has no pages.dev address");
  }
  if (result!.source) no("is connected to a Git repository. Make one without, or it builds itself");
  if (result!.production_branch !== PRODUCTION_BRANCH) {
    no(`has another production branch than "${PRODUCTION_BRANCH}"`);
  }
  const domains = Array.isArray(result!.domains) ? result!.domains : [];
  const latest = result!.latest_deployment?.url;
  return {
    hosts: [...new Set([subdomain, ...domains.filter((d) => typeof d === "string")])],
    latestUrl: typeof latest === "string" ? latest : null,
  };
}

/** Make the project: direct upload only, no Git. */
export async function createProject(
  account: Account,
  name: string,
  fetchImpl: Fetch,
): Promise<void> {
  await call(account, fetchImpl, "", {
    method: "POST",
    body: JSON.stringify({ name, production_branch: PRODUCTION_BRANCH }),
  });
}

/** How a problem reads when an address gave no answer at all, so nobody could read it just then. */
const NO_ANSWER = " can't be reached (";
export const noAnswer = (problem: string): boolean => problem.includes(NO_ANSWER);

/**
 * Why a stranger might read `url`, or null when Cloudflare Access sends them to
 * its sign-in page. Anything else counts as open: a page, a 404, no answer.
 */
export async function openProblem(url: string, fetchImpl: Fetch): Promise<string | null> {
  let res: Response;
  try {
    res = await fetchImpl(url, { redirect: "manual", cache: "no-store" });
  } catch (e) {
    return `${url}${NO_ANSWER}${(e as Error).message})`;
  }
  const to = res.headers.get("location") ?? "";
  let login = false;
  try {
    const u = new URL(to);
    login =
      u.protocol === "https:" &&
      u.hostname.endsWith(".cloudflareaccess.com") &&
      u.pathname.startsWith("/cdn-cgi/access/login");
  } catch {
    // No address to go to: not the sign-in page.
  }
  return res.status === 302 && login ? null : `${url} does not ask to sign in (${res.status})`;
}

/** `openProblem` for every path on every address of the project, its newest upload's own included. */
export async function openProblems(
  project: Project,
  paths: readonly string[],
  fetchImpl: Fetch,
): Promise<string[]> {
  if (!project.latestUrl) return ["nothing was uploaded yet, so there is nothing to check"];
  const origins = [...project.hosts.map((h) => `https://${h}`), new URL(project.latestUrl).origin];
  const found = await Promise.all(
    origins.flatMap((o) => paths.map((p) => openProblem(o + p, fetchImpl))),
  );
  return found.filter((p) => p !== null);
}

/** Node's arguments for the upload: npm runs the pinned wrangler, with no shell. */
export function wranglerArgv(npmCli: string, project: string, dir: string): string[] {
  return [
    npmCli,
    "exec",
    "--yes",
    `--package=${WRANGLER}`,
    "--",
    "wrangler",
    "pages",
    "deploy",
    dir,
    `--project-name=${project}`,
    `--branch=${PRODUCTION_BRANCH}`,
  ];
}

export type Upload = (project: string, dir: string, cwd: string) => number;

/** Run wrangler from `cwd`, an empty folder: it would pick up a `functions/` or config beside it. */
export function wranglerUpload(account: Account, env: NodeJS.ProcessEnv): Upload {
  return (project, dir, cwd) => {
    const npmCli = env.npm_execpath;
    if (!npmCli) throw new DeployRefusal("start this with `npm run atlas:deploy`");
    const res = spawnSync(process.execPath, wranglerArgv(npmCli, project, dir), {
      cwd,
      stdio: "inherit",
      env: {
        ...env,
        CLOUDFLARE_ACCOUNT_ID: account.id,
        CLOUDFLARE_API_TOKEN: account.token,
        WRANGLER_SEND_METRICS: "false",
      },
    });
    return res.status ?? 1;
  };
}
