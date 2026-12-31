/**
 * The scans-passed stamp (R-42): proof that every scan passed on a campaign
 * site as it is now, which `atlas:serve:next` requires before serving it.
 *
 * `atlas:publish` writes one per campaign site (`dist-campaigns/<id>.scans-passed.json`,
 * beside the site dir, so it never ships and no scan reads it) only after the
 * scan step exits 0. The publish removes `dist-campaigns/` first, so a failed
 * or partial publish leaves no stamp. The stamp names the result, the scans
 * run on the site, and the sha256 of its `atlas/atlas.json` and of the whole
 * site (every file's path and bytes), so a site changed after the scans
 * (rebuilt, edited, a file added) no longer matches it. Those hashes are
 * taken right before the scans run and checked again before stamping
 * (`stampSites`), so a site changed while the scans ran gets no stamp; the
 * server rechecks the stamp on every request (`stampGuard`).
 *
 * The publish's stamp also holds the sha256 of the content folder and the
 * config from before the build (R-88). Serve and deploy compare it with what is
 * on disk (`contentProblem`): an older note copied back keeps its old date.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const STAMP_SUFFIX = ".scans-passed.json";
export const STAMP_VERSION = 1;

export interface ScansStamp {
  version: typeof STAMP_VERSION;
  campaign: string;
  result: "passed";
  /** The scan task labels that ran on this campaign (and passed). */
  scans: string[];
  /** sha256 of `<site>/atlas/atlas.json`. */
  atlasJson: string;
  /** sha256 over every file in the site: sorted posix paths and their bytes. */
  site: string;
  /** `contentDigest` from before the build. The editor's preview, which never leaves this computer, has none. */
  content?: string;
  at: string;
}

/** `dist-campaigns/<id>.scans-passed.json`: beside `siteDir`, never in it. */
export function stampPathFor(siteDir: string): string {
  return path.join(path.dirname(siteDir), path.basename(siteDir) + STAMP_SUFFIX);
}

const sha256 = (b: Buffer | string) => crypto.createHash("sha256").update(b).digest("hex");

/**
 * One hash for the whole site dir. Throws on a link or anything but a file
 * or directory, so a site the stamp can't fully describe gets no stamp.
 * `as` can give other bytes for a file, to leave out what differs between two builds of the same.
 */
export function siteDigest(
  siteDir: string,
  as: (file: string, bytes: Buffer) => Buffer = (_, bytes) => bytes,
): string {
  const h = crypto.createHash("sha256");
  const files: string[] = [];
  const walk = (d: string, rel: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(d, e.name), r);
      else if (e.isFile()) files.push(r);
      else throw new Error(`${path.join(d, e.name)} is not a file or directory`);
    }
  };
  walk(siteDir, "");
  files.sort();
  for (const r of files) {
    const bytes = as(r, fs.readFileSync(path.join(siteDir, ...r.split("/"))));
    h.update(`${r}\0${bytes.length}\0`);
    h.update(bytes);
  }
  return h.digest("hex");
}

/** One hash for the content folder and the config: what a site is built from. */
export const contentDigest = (contentDir: string, configPath: string): string =>
  sha256(`${siteDigest(contentDir)}\0${sha256(fs.readFileSync(configPath))}`);

export interface SiteDigests {
  atlasJson: string;
  site: string;
}

/** The two hashes a stamp records. Throws on a site without `atlas/atlas.json` or holding a link. */
export function digestSite(siteDir: string): SiteDigests {
  return {
    atlasJson: sha256(fs.readFileSync(path.join(siteDir, "atlas", "atlas.json"))),
    site: siteDigest(siteDir),
  };
}

export interface StampEntry {
  campaign: string;
  siteDir: string;
  /** The scan task labels planned for this campaign. */
  scans: string[];
}

function stampFor(e: StampEntry, d: SiteDigests & { content?: string }, now: Date): string {
  if (e.scans.length === 0) throw new Error(`no scans ran on ${e.siteDir}, so it gets no stamp`);
  const stamp: ScansStamp = {
    version: STAMP_VERSION,
    campaign: e.campaign,
    result: "passed",
    scans: e.scans,
    ...d,
    at: now.toISOString(),
  };
  return JSON.stringify(stamp, null, 2) + "\n";
}

/**
 * Write the stamp for `siteDir` as it is now, with no before-the-scans check.
 * For tests; the publish uses `stampSites`.
 */
export function writeScansStamp({
  campaign,
  siteDir,
  scans,
  content,
  now = new Date(),
}: StampEntry & { content?: string; now?: Date }): string {
  const text = stampFor({ campaign, siteDir, scans }, { ...digestSite(siteDir), content }, now);
  const file = stampPathFor(siteDir);
  fs.writeFileSync(file, text);
  return file;
}

const sameList = (a: string[], b: string[]) =>
  a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * The publish's stamp step, run after the scans exited 0. All or nothing:
 * removes every entry's old stamp first, then checks each site still has the
 * digests `before` took right before the scans ran (so a site changed while
 * they ran gets none) and that `scansNow(campaign)`, the scan labels as the
 * registry lists them now, are the planned `scans`; only when every site
 * passes does it write the stamps, removing those written if a write fails.
 * Returns the stamp files; throws, leaving no stamp, otherwise.
 */
export function stampSites({
  entries,
  before,
  scansNow,
  content,
  now = new Date(),
}: {
  entries: StampEntry[];
  before: ReadonlyMap<string, SiteDigests>;
  scansNow: (campaign: string) => string[];
  /** `contentDigest` from before the build. */
  content?: string;
  now?: Date;
}): string[] {
  for (const e of entries) fs.rmSync(stampPathFor(e.siteDir), { force: true });
  const texts = entries.map((e) => {
    const was = before.get(e.siteDir);
    if (!was) throw new Error(`${e.campaign}: ${e.siteDir} was not hashed before the scans`);
    const is = digestSite(e.siteDir);
    if (is.atlasJson !== was.atlasJson || is.site !== was.site) {
      throw new Error(`${e.campaign}: ${e.siteDir} changed while the scans ran`);
    }
    if (!sameList(scansNow(e.campaign), e.scans)) {
      throw new Error(`${e.campaign}: the scans that ran are not the ones planned`);
    }
    return { file: stampPathFor(e.siteDir), text: stampFor(e, { ...is, content }, now) };
  });
  const written: string[] = [];
  try {
    for (const t of texts) {
      fs.writeFileSync(t.file, t.text);
      written.push(t.file);
    }
  } catch (e) {
    for (const f of written) fs.rmSync(f, { force: true });
    throw e;
  }
  return written;
}

/**
 * Why `siteDir` has no valid stamp for what it holds now, or `null` when it
 * has one. Fails closed: an unreadable, malformed or mismatched stamp is a
 * reason.
 */
export function stampProblem(campaign: string, siteDir: string): string | null {
  const file = stampPathFor(siteDir);
  const name = path.basename(file);
  const st = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!st) return `${name} is missing, so the scans have not passed on this site`;
  if (!st.isFile()) return `${name} is not a file`;
  let s: Partial<ScansStamp>;
  try {
    s = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<ScansStamp>;
  } catch {
    return `${name} can't be read`;
  }
  if (s === null || typeof s !== "object") return `${name} can't be read`;
  if (s.version !== STAMP_VERSION) return `${name} has an unknown version`;
  if (s.result !== "passed") return `${name} does not say the scans passed`;
  if (s.campaign !== campaign) return `${name} is for another campaign`;
  if (!Array.isArray(s.scans) || s.scans.length === 0) return `${name} names no scans`;
  let atlasJson: string;
  let site: string;
  try {
    atlasJson = sha256(fs.readFileSync(path.join(siteDir, "atlas", "atlas.json")));
    site = siteDigest(siteDir);
  } catch (e) {
    return `the site can't be hashed (${(e as Error).message})`;
  }
  if (s.atlasJson !== atlasJson) return `${name} covers another atlas.json`;
  if (s.site !== site) return `the site changed after the scans passed (${name})`;
  return null;
}

/** Why the site isn't built from the content that hashes to `content` now, or null. */
export function contentProblem(siteDir: string, content: string): string | null {
  const name = path.basename(stampPathFor(siteDir));
  let was: unknown;
  try {
    was = (JSON.parse(fs.readFileSync(stampPathFor(siteDir), "utf8")) as ScansStamp | null)
      ?.content;
  } catch {
    return `${name} can't be read`;
  }
  if (typeof was !== "string") return `${name} doesn't say which content the site was built from`;
  return was === content ? null : "the content or the config changed since the site was built";
}

/**
 * A cheap fingerprint of the stamp and the site: every entry's path, type,
 * size, mtime and inode. A change to any of them makes `stampGuard` rerun the
 * full check. A dir it can't walk gets a fingerprint that never repeats.
 */
function fingerprint(siteDir: string): string {
  const parts: string[] = [];
  const add = (p: string, rel: string) => {
    const st = fs.lstatSync(p, { throwIfNoEntry: false });
    if (!st) return parts.push(`${rel}:none`);
    const kind = st.isFile() ? "f" : st.isDirectory() ? "d" : "o";
    parts.push(`${rel}:${kind}:${st.size}:${st.mtimeMs}:${st.ctimeMs}:${st.ino}`);
    if (kind === "d" && rel !== "stamp") {
      for (const name of fs.readdirSync(p).sort()) add(path.join(p, name), `${rel}/${name}`);
    }
  };
  try {
    add(stampPathFor(siteDir), "stamp");
    add(siteDir, "site");
  } catch {
    return `unreadable:${Math.random()}`;
  }
  return parts.join("\n");
}

/**
 * For the server: a check to run on every request, `null` while the site
 * still has a valid stamp. Reruns `stampProblem` only when the fingerprint of
 * the stamp or the site changed, or the last verdict is older than `maxAgeMs`.
 */
export function stampGuard(
  campaign: string,
  siteDir: string,
  {
    check = stampProblem,
    maxAgeMs = 30_000,
    now = Date.now,
  }: {
    check?: (campaign: string, siteDir: string) => string | null;
    maxAgeMs?: number;
    now?: () => number;
  } = {},
): () => string | null {
  let cached: { print: string; at: number; verdict: string | null } | undefined;
  return () => {
    const print = fingerprint(siteDir);
    const t = now();
    if (!cached || cached.print !== print || t - cached.at > maxAgeMs) {
      cached = { print, at: t, verdict: check(campaign, siteDir) };
    }
    return cached.verdict;
  };
}
