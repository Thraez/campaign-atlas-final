import { dmAtlasIsStale } from "./atlas/dmAtlas.js";
import { liveContentIsV2, newEditorOwnsLive } from "./atlas/liveContent.js";
import { runBuild } from "./build-atlas.js";

const ROOT = process.cwd();

async function main(): Promise<void> {
  // No atlas yet: nothing to build, and the editor offers to start one (R-77).
  if (newEditorOwnsLive(ROOT) && !liveContentIsV2(ROOT)) return;
  if (!dmAtlasIsStale(ROOT)) {
    return; // atlas is fresh, skip build
  }

  console.log("[ensure-dm-atlas] Building DM atlas...");

  try {
    const result = await runBuild({ player: false, strict: false });
    if (result.ok) {
      console.log(`[ensure-dm-atlas] DM atlas built in ${result.durationMs}ms.`);
    } else {
      console.warn(
        `[ensure-dm-atlas] Build finished with errors (${result.error ?? "unknown"}). Starting dev server anyway.`,
      );
    }
  } catch (e) {
    console.warn(
      "[ensure-dm-atlas] Build failed. Starting dev server anyway.",
      e instanceof Error ? e.message : String(e),
    );
  }
}

main().catch((e) => {
  console.warn(
    "[ensure-dm-atlas] Unexpected error. Starting dev server anyway.",
    e instanceof Error ? e.message : String(e),
  );
});
