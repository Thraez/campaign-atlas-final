/**
 * Paths under `src/` that hold only DM-editor code (`/atlas/edit` and its dev-server endpoints).
 * `src/test/build/player-import-graph.test.ts` proves none of them is reachable from the player
 * entry, so other guards may treat them as excluded from player builds.
 *
 * Each folder was checked against its contents:
 * - atlas/editor: text box helpers and the list after `[[`.
 * - atlas/save: what a write to the source files is made of, and which paths may be written.
 * - atlas/sync: the engine of Sync from Obsidian.
 * - atlas/import: Obsidian/markdown import and staging.
 * - atlas/publish: what changed since the last publish.
 * - atlas/canvas-harness: the shared canvas's dev harness page (`/__canvas`, R-31).
 * - editor: the editor and its page (`/atlas/edit`, ADR-0005 and ADR-0006).
 *
 * Paths use `/` and are relative to `src/`; folders end in `/`.
 */
export const EDITOR_ONLY_PATHS: readonly string[] = [
  "atlas/editor/",
  "atlas/save/",
  "atlas/sync/",
  "atlas/import/",
  "atlas/publish/",
  "atlas/canvas-harness/",
  "editor/",
];

/** True when `srcRelative` (relative to `src/`, any separator) is in an editor-only path. */
export function isEditorOnlyPath(srcRelative: string): boolean {
  const normalized = srcRelative.split("\\").join("/");
  return EDITOR_ONLY_PATHS.some((prefix) => normalized.startsWith(prefix));
}
