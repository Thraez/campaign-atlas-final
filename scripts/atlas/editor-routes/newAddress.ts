/**
 * A synced note that gets another name also gets a new id, when nothing holds on to the old one:
 * the id is in the players' files, and the old name may be what the DM took away. A note players
 * may have a link to keeps its id (docs/LINKS.md), and so does one the atlas points at.
 */
import { readNote, type Note } from "../../../src/atlas/content/readNote";
import type { SourceSet } from "../../../src/atlas/content/v2SourceSet";
import type { StagingRow } from "../../../src/atlas/import/stagingState";
import type { ImportLine } from "../../../src/atlas/sync/importLine";
import { contentFolder } from "../editor-publish/content";
import { fetchPublished, git, isRepo, PUBLISHED } from "../editor-publish/git";
import type { EditorConfig } from "./contentRoot";

interface Atlas {
  cfg: EditorConfig;
  notes: readonly Note[];
  excluded: readonly Note[];
  set: SourceSet;
}

/** Whether a world, a campaign or another note names this id. */
export function isUsed(id: string, { notes, set }: Pick<Atlas, "notes" | "set">): boolean {
  const quoted = JSON.stringify(id);
  const names = (n: Note) => JSON.stringify(n.atlas.relationships ?? "").includes(quoted);
  return (
    JSON.stringify([[...set.worlds.values()], [...set.campaigns.values()]]).includes(quoted) ||
    notes.some((n) => n.id !== id && names(n))
  );
}

/**
 * Whether players may have a note, by its path in the repository: it is in what is published now,
 * or in what can be merged at any moment, or was already (this copy, a publish branch). When
 * GitHub can't be asked, every note may be.
 */
async function onlineTest(root: string): Promise<(file: string) => Promise<boolean>> {
  const all = async () => true;
  if (!(await isRepo(root)) || !(await fetchPublished(root)).ok) return all;
  const sent = await git(root, [
    "for-each-ref",
    "--format=%(refname)",
    `--no-merged=${PUBLISHED}`,
    "refs/remotes/origin/publish/",
  ]);
  if (!sent.ok) return all;
  const places = [PUBLISHED, "HEAD", ...sent.out.split("\n").filter(Boolean)];
  return async (file) => {
    for (const at of places) {
      if ((await git(root, ["cat-file", "-e", `${at}:${file}`])).ok) return true;
    }
    return false;
  };
}

/** The rows, with `newId` or `keepsId` on each note that gets another name. */
export async function withNewIds(
  root: string,
  { cfg, notes, excluded, set }: Atlas,
  rows: ReadonlyMap<string, StagingRow>,
): Promise<Map<string, StagingRow>> {
  const byId = new Map(notes.map((n) => [n.id, n]));
  const taken = new Set([...notes, ...excluded].map((n) => n.id));
  for (const r of rows.values()) taken.add(r.resolvedId);
  // Asked once, and only when a note has another name.
  let online: ReturnType<typeof onlineTest> | undefined;
  const isOnline = async ({ relPath }: Note) =>
    (await (online ??= onlineTest(root)))(`${contentFolder(root, cfg)}/${relPath}`);

  const out = new Map(rows);
  for (const [key, row] of rows) {
    const was = byId.get(row.resolvedId);
    // Only a note Sync brought: `baseType` is what it remembers of that.
    if (!was || row.rowKind !== "update" || row.baseType === undefined) continue;
    if (row.parseError !== undefined || row.takesPlaceOf !== undefined) continue;
    const { id, idFromFrontmatter } = readNote(row.rawContent, row.filename);
    if (idFromFrontmatter || !id || id === was.id || row.title === was.title) continue;
    const why: NonNullable<ImportLine["keepsId"]> | null = taken.has(id)
      ? "taken"
      : (await isOnline(was))
        ? "online"
        : isUsed(was.id, { notes, set })
          ? "used"
          : null;
    if (why) out.set(key, { ...row, keepsId: why });
    else {
      taken.add(id);
      out.set(key, { ...row, newId: id });
    }
  }
  return out;
}
