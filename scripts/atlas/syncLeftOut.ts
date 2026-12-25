/**
 * The lines the DM unticked in Sync, by world (R-118): `.local-atlas/sync-left-out.json`, which git
 * ignores. A line's mark holds the vault's text, so one that changed is ticked again.
 */
import fs from "node:fs";
import path from "node:path";
import type { TickMarks } from "../../src/atlas/sync/lineEffects";

export const LEFT_OUT_FILE = ".local-atlas/sync-left-out.json";

interface LeftOutFile {
  version: 1;
  worlds: Record<string, string[]>;
}

/** Thrown on a damaged file: guessing would tick what the DM left out, and players could get it. */
export class LeftOutUnreadableError extends Error {
  constructor() {
    super(
      `${LEFT_OUT_FILE} can't be read. It holds what you unticked in Sync. Delete it, check again, and look through what is ticked.`,
    );
    this.name = "LeftOutUnreadableError";
  }
}

function readFile(root: string): LeftOutFile {
  const file = path.join(root, LEFT_OUT_FILE);
  if (!fs.existsSync(file)) return { version: 1, worlds: {} };
  try {
    const f = JSON.parse(fs.readFileSync(file, "utf8")) as LeftOutFile;
    const lists = Object.values(f.worlds);
    if (f.version === 1 && lists.every((l) => l.every((m) => typeof m === "string"))) return f;
  } catch {
    // Said below.
  }
  throw new LeftOutUnreadableError();
}

const marksOf = (f: LeftOutFile, world: string) =>
  Object.hasOwn(f.worlds, world) ? f.worlds[world] : [];

export const readLeftOut = (root: string, world: string): ReadonlySet<string> =>
  new Set(marksOf(readFile(root), world));

export function saveLeftOut(root: string, world: string, { on, off }: TickMarks): void {
  const f = readFile(root);
  const drop = new Set([...on, ...off]);
  // Never cut short: a mark that is dropped lets its note in again.
  const marks = [...marksOf(f, world).filter((m) => !drop.has(m)), ...off];
  const next: LeftOutFile = {
    version: 1,
    worlds: Object.fromEntries([...Object.entries(f.worlds), [world, marks]]),
  };
  const file = path.join(root, LEFT_OUT_FILE);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), "utf8");
  fs.renameSync(tmp, file);
}
