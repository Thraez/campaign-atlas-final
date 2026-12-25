/**
 * The folder that is uploaded for a campaign (H-01): the scanned site, byte
 * for byte, plus the few files that tell Cloudflare Pages how to serve it.
 *
 * Pages answers an unknown path with `index.html` (so `/atlas/tag/x` works)
 * as long as the site has no `404.html` at its top. The two folders that hold
 * only files get their own, so a missing script or picture is a 404 there and
 * not a page that a browser would keep under the file's name.
 */
import fs from "node:fs";
import path from "node:path";
import { scanDir } from "../../check-no-secrets.js";
import { siteDigest } from "../scansStamp.js";
import { HOST_FILE_LIMIT_BYTES } from "../../../src/atlas/assets/assetSize.js";
import { DeployRefusal, type DeployableSite } from "./sites.js";

/** Pages limits (developers.cloudflare.com/pages/platform/limits, read 2026-12-23). */
export const MAX_FILES = 20_000;
export const MAX_FILE_BYTES = HOST_FILE_LIMIT_BYTES;

/** Names Pages reads as instructions: a scanned site holds none, so one is a mistake or worse. */
const PAGES_CONTROL = [
  "_headers",
  "_redirects",
  "_routes.json",
  "_worker.js",
  "functions",
  "404.html",
];

/**
 * How the site is served. `Cache-Control` is removed before it is set again,
 * because Pages joins the values of every rule that matches.
 *   - Everything is asked for again each time (a 304 when nothing changed), so
 *     a player never sees an old atlas, page or service worker.
 *   - `/assets/` has a content hash in every name, so a week without asking is
 *     safe. Not longer: the service worker already stores these files.
 *   - `private`: only the player's own browser keeps a copy.
 *   - No page of another site may read this one or put it in a frame, and
 *     search engines are told to leave it out.
 */
export const HEADERS_FILE = `/*
  X-Robots-Tag: noindex, nofollow
  Referrer-Policy: no-referrer
  Content-Security-Policy: frame-ancestors 'none'
  ! Access-Control-Allow-Origin
  ! Cache-Control
  Cache-Control: private, no-cache
/assets/*
  ! Cache-Control
  Cache-Control: private, max-age=604800
`;

const page = (title: string, text: string) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="robots" content="noindex" />
    <title>${title}</title>
  </head>
  <body>
    <p>${text}</p>
  </body>
</html>
`;

const NOT_FOUND = page("Not found", "There is no such file here.");

const ADDED: Record<string, string> = {
  _headers: HEADERS_FILE,
  "assets/404.html": NOT_FOUND,
  "atlas/assets/404.html": NOT_FOUND,
};

function write(dir: string, files: Record<string, string>): void {
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
}

/** The placeholder uploaded first, while nobody has to sign in yet. Nothing of the atlas is in it. */
export function writePlaceholder(dest: string): void {
  write(dest, {
    _headers: HEADERS_FILE,
    "index.html": page("Not open yet", "There is nothing here yet."),
  });
}

/** Files of `dir`, posix and relative. */
export function listFiles(dir: string): string[] {
  return fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => !e.isDirectory())
    .map((e) => path.relative(dir, path.join(e.parentPath, e.name)).split(path.sep).join("/"))
    .sort();
}

/**
 * Copy `site` into the empty folder `dest`, check that the copy is what the
 * scans passed on, then add the serving files. The upload is made from this
 * copy, so a build that starts meanwhile can't change it. Returns the files.
 */
export function stageUpload(site: DeployableSite, dest: string): string[] {
  const no = (why: string): never => {
    throw new DeployRefusal(`${site.campaign}: ${why}`);
  };
  fs.cpSync(site.siteDir, dest, { recursive: true });
  if (siteDigest(dest) !== site.digest) no("the site changed after the scans passed");
  for (const name of PAGES_CONTROL) {
    if (fs.existsSync(path.join(dest, name))) no(`the site holds ${name}, which Pages would obey`);
  }
  // A second look for the editor or DM text, whatever the stamp says.
  const found = scanDir(dest);
  if (found.files === 0) no("the site holds no text file, so it is not a built site");
  if (found.editorHits.length > 0) no("this is a DM site: the editor is in it");
  if (found.dmHits.length > 0) no("this is a DM site: DM text is in it");

  for (const rel of Object.keys(ADDED)) {
    if (fs.existsSync(path.join(dest, rel))) no(`the site already holds ${rel}`);
  }
  write(dest, ADDED);
  const files = listFiles(dest);
  if (files.length > MAX_FILES) no(`${files.length} files; Cloudflare takes ${MAX_FILES}`);
  for (const rel of files) {
    const size = fs.statSync(path.join(dest, rel)).size;
    if (size > MAX_FILE_BYTES) {
      no(`${rel} is ${(size / 1024 / 1024).toFixed(1)} MB; Cloudflare takes 25 MB a file`);
    }
  }
  return files;
}
