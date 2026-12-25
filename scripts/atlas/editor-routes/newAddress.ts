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
import { git, isRepo, PUBLISHED } from "../editor-publish/git";
import type { EditorConfig } from "./contentRoot";

interface Atlas {
  cfg: EditorConfig;
  notes: readonly Note[];
  excluded: readonly Note[];
  set: SourceSet;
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
  const settings = JSON.stringify([[...set.worlds.values()], [...set.campaigns.values()]]);
  const isUsed = (id: string) => {
    const quoted = JSON.stringify(id);
    const names = (n: Note) => JSON.stringify(n.atlas.relationships ?? "").includes(quoted);
    return settings.includes(quoted) || notes.some((n) => n.id !== id && names(n));
  };
  const known =
    (await isRepo(root)) && (await git(root, ["rev-parse", "--verify", "--quiet", PUBLISHED])).ok;
  const isOnline = async ({ relPath }: Note) =>
    !known ||
    (await git(root, ["cat-file", "-e", `${PUBLISHED}:${contentFolder(root, cfg)}/${relPath}`])).ok;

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
        : isUsed(was.id)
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
