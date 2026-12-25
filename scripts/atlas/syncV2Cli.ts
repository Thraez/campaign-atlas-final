/**
 * `npm run atlas:sync` on schema v2 content (R-73). It asks the same planner
 * as the editor's Sync panel (`editor-routes/importPlan.ts`) and writes through
 * the same log (`importRuns.ts`), so every refusal is the same and the editor
 * can undo what was written here.
 *
 * Nobody looks at the list, so it writes only what the panel ticks by itself.
 * A note a person has to look at stops the run (`--skip-held` leaves it out),
 * and one that would show players something they don't get now always does. So
 * does one that takes a note from players: nobody would see it go. A note that is
 * gone from the vault is named and left alone, and so is what the DM unticked in
 * the panel. Who gets which folder is the choice saved with the world (R-118).
 */
import type { ImportLine, ImportRequest } from "../../src/atlas/sync/importLine";
import { HostingPublicError } from "../../src/atlas/sync/hosting";
import type { SyncSettings } from "../../src/atlas/sync/useSyncSettings";
import { losesPlayers } from "../../src/atlas/sync/lineEffects";
import { isPlayerVisible, isValidVisibility } from "../../src/atlas/content/visibility";
import { lineReasons, resultText, unsureText, whoText } from "../../src/editor/panels/importWords";
import type { SyncCliArgs } from "../atlas-sync";
import { readEditorConfig, readSourceFiles } from "./editor-routes/contentRoot";
import { planImport, planWrites } from "./editor-routes/importPlan";
import { applyImport } from "./editor-routes/importRuns";
import { readLocalAtlasJson } from "./fsVaultPort";
import { v2SyncAllowed } from "./v2VaultPort";
import { saveVaultNames } from "./vaultNames";

const PUBLIC =
  "Sync is off: this atlas's files are public, so notes from your vault stay out. " +
  'atlas.config.json must say "hosting": "private" first (task H-04). --dry-run still works.';

const shows = (v: string | undefined) =>
  v !== undefined && isValidVisibility(v) && isPlayerVisible(v);

/** Players would get a note they don't get now. */
const lowersSecrecy = (l: ImportLine) =>
  l.what !== "gone" && l.was !== undefined && !shows(l.was) && shows(l.visibility);

/** Somebody has to look at it before it is written. */
const needsLook = (l: ImportLine) =>
  l.what !== "gone" &&
  // Left out in the panel, after a look. One that hides a note is still said.
  !(l.leftOut && !losesPlayers(l)) &&
  (!l.canTick || l.hold !== undefined || l.localEdits === true || lowersSecrecy(l));

function worldOf(root: string, wanted: string | undefined): string {
  const worlds = [...readSourceFiles(readEditorConfig(root).contentRoot).keys()].flatMap(
    (p) => /^([^/]+)\/_atlas\/world\.yaml$/.exec(p)?.[1] ?? [],
  );
  // Never picked for the DM, not even when there is one (R-13).
  if (wanted === undefined) {
    throw new Error(`Which world? Add --world with one of: ${worlds.join(", ")}`);
  }
  if (!worlds.includes(wanted)) {
    throw new Error(`There is no world "${wanted}". Worlds: ${worlds.join(", ")}`);
  }
  return wanted;
}

function describe(l: ImportLine): string {
  const name = l.from ?? l.key.replace(/^gone:/, "");
  const reasons = lineReasons(l, "sync").map((r) => `      ${r}`);
  return [`  ${name} -> ${l.path} (${l.type}, ${whoText(l)})`, ...reasons].join("\n");
}

const GROUPS: { title: string; has: (l: ImportLine) => boolean }[] = [
  { title: "Look at these in the editor's Sync", has: needsLook },
  { title: "New", has: (l) => l.what === "new" },
  { title: "Changed", has: (l) => l.what === "update" },
  { title: "Renamed", has: (l) => l.what === "rename" },
  { title: "Gone from your vault. Only the editor's Sync can archive these", has: () => true },
];

function describeAll(lines: readonly ImportLine[]): string[] {
  let left = [...lines];
  return GROUPS.flatMap(({ title, has }) => {
    const mine = left.filter(has);
    left = left.filter((l) => !has(l));
    return mine.length > 0 ? ["", `${title} (${mine.length}):`, ...mine.map(describe)] : [];
  });
}

/** Runs one sync and returns what to print. Throws on refusal, with nothing written. */
export async function runSyncV2(args: SyncCliArgs): Promise<string> {
  const root = args.repoRoot;
  const write = args.mode === "write";
  if (write && !v2SyncAllowed(root)) throw new HostingPublicError(PUBLIC);
  const saved = await readLocalAtlasJson<SyncSettings>(root, "editor-settings.json", {});
  // All of them: the world's own choice says which aren't read.
  const folders = args.folders ?? [];
  const req: ImportRequest = {
    world: worldOf(root, args.worldId),
    vault: {
      root: args.vaultRoot,
      folders,
      ignore: args.ignoreGlobs ?? saved.ignoreGlobs ?? [],
    },
  };
  const { check, atlas, vaultNames, seenBefore, sameVault } = await planImport(root, req);
  const { lines } = check;

  const held = lines.filter(needsLook);
  const blocking = held.filter((l) => !args.skipHeld || lowersSecrecy(l));
  if (write && blocking.length > 0) {
    throw new Error(
      [
        `Nothing was saved: ${blocking.length} note(s) need a look. Open Sync in the editor` +
          (blocking.some(lowersSecrecy) ? "." : ", or run again with --skip-held."),
        ...blocking.map(describe),
      ].join("\n"),
    );
  }

  const scope = folders.length > 0 ? folders.join(", ") : "the whole vault";
  const out = [
    `${write ? "Sync" : "Dry run"}: ${args.vaultRoot} (${scope}) into ${req.world}.` +
      (write ? "" : " Nothing written."),
    ...(atlas.vaultFolders === undefined
      ? [
          "",
          "Nobody chose yet who gets which folder, so every note counts as DM only unless it says itself. Choose it in the editor's Sync.",
        ]
      : []),
    ...(check.lostFolders || check.lostSkips
      ? ["", unsureText(check.lostFolders ?? [], check.unsureFolders, check.lostSkips)]
      : []),
    ...describeAll(lines),
    "",
    `${check.unchanged} unchanged.`,
  ];
  if (!write) return out.join("\n");

  const picks = lines.filter((l) => l.ticked && l.what !== "gone" && !needsLook(l));
  // As the panel's check does: the build needs them, though there is nothing to write.
  if (vaultNames) {
    const choices = atlas.world.vaultFolders;
    saveVaultNames(root, req.world, vaultNames, { seenBefore, sameVault, choices });
  }
  if (picks.length === 0) return [...out, "Nothing to write."].join("\n");
  const writes = await planWrites(root, req, picks);
  await applyImport(root, writes, { world: req.world, kind: "sync" });
  const count = (what: ImportLine["what"]) => picks.filter((l) => l.what === what).length;
  out.push(
    `Done: ${resultText({ created: count("new"), updated: count("update"), renamed: count("rename"), removed: 0 })}. ` +
      `To take it back, open Sync in the editor and choose "Undo it".`,
  );
  if (writes.skippedImages > 0) out.push(`${writes.skippedImages} picture(s) left out.`);
  if (writes.stale.length > 0) {
    const names = writes.stale.map((n) => n.title).join(", ");
    out.push(`Set who sees these again for each campaign; until then no player does: ${names}`);
  }
  return out.join("\n");
}
