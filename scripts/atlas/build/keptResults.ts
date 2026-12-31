/**
 * Results that take long to work out, kept between builds in a git-ignored
 * folder (R-122). An entry's name is a hash of everything it was made from, the
 * code that paints included (`paintedBy`), so it never goes stale: another
 * picture, setting or way to paint is another entry.
 *
 * An entry is one file, written beside its place and renamed onto it: a line
 * of JSON (its parts' names and lengths, and a hash of their bytes), then the
 * bytes. One that doesn't match its hash is made again, never used.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { paintedBy } from "./paintedBy";

/** Under the project's root; in `.gitignore`, and ignored by the dev server and lint. */
export const KEPT_DIR = path.join(".atlas-cache", "ocean");
/** An entry no build has used for this long goes away. */
const KEEP_DAYS = 30;
/** More bytes than this together, and those used longest ago go. The real atlas has some 40 MB. */
const KEEP_BYTES = 500_000_000;

export type Parts = Record<string, Buffer>;

export interface KeptResults {
  /** The parts made from `from`: the kept ones, or those `make` gives, which are then kept. */
  get(from: unknown[], make: () => Promise<Parts>): Promise<Parts>;
}

const sha256 = (b: Buffer | string) => crypto.createHash("sha256").update(b).digest("hex");

export function keptResults(dir: string, most = KEEP_BYTES, painted = paintedBy()): KeptResults {
  dropOld(dir, most);
  return {
    async get(from, make) {
      const file = path.join(dir, `${sha256(JSON.stringify([painted, from]))}.bin`);
      const kept = read(file);
      if (kept) return kept;
      const parts = await make();
      try {
        write(file, parts);
      } catch {
        // Only the next build is slower.
      }
      return parts;
    },
  };
}

function read(file: string): Parts | null {
  try {
    const bytes = fs.readFileSync(file);
    const line = bytes.indexOf(10);
    const head = JSON.parse(bytes.toString("utf8", 0, line)) as {
      parts: [string, number][];
      sha: string;
    };
    const body = bytes.subarray(line + 1);
    if (sha256(body) !== head.sha) return null;
    const parts: Parts = {};
    let at = 0;
    for (const [name, length] of head.parts) {
      parts[name] = body.subarray(at, at + length);
      at += length;
    }
    fs.utimesSync(file, new Date(), new Date());
    return parts;
  } catch {
    return null; // none yet, or damaged
  }
}

function write(file: string, parts: Parts): void {
  const body = Buffer.concat(Object.values(parts));
  const head = {
    parts: Object.entries(parts).map(([name, b]) => [name, b.length]),
    sha: sha256(body),
  };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const beside = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(beside, Buffer.concat([Buffer.from(`${JSON.stringify(head)}\n`), body]));
  fs.renameSync(beside, file);
}

function dropOld(dir: string, most: number): void {
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return; // no folder yet
  }
  const oldest = Date.now() - KEEP_DAYS * 24 * 60 * 60 * 1000;
  const files = names.flatMap((name) => {
    const file = path.join(dir, name);
    try {
      const { mtimeMs, size } = fs.statSync(file);
      return [{ file, used: mtimeMs, size }];
    } catch {
      return []; // gone, or it can't be read
    }
  });
  let all = 0;
  for (const { file, used, size } of files.sort((a, b) => b.used - a.used)) {
    all += size;
    if (used >= oldest && all <= most) continue;
    try {
      fs.unlinkSync(file);
    } catch {
      // Another build took it, or it is in use.
    }
  }
}
