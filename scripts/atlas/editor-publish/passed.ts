/** The safety checks that found nothing, in the DM's words (R-73). */
import type { CheckResult } from "../../../src/editor/publish/types";
import type { ScanId } from "../scanRegistry";
import type { ScanReport } from "../scanReport";
import type { Content } from "./content";

const WHAT: Record<ScanId, string> = {
  "check-no-secrets": "No DM-only text, and nothing of the editor",
  "check-derived-secrets": "No name of anything hidden",
  "check-campaign-isolation": "Nothing this campaign hides, and nothing of another campaign",
  "check-artifact-shape": "The atlas file holds only what players may get",
  "check-image-privacy": "No DM-only picture",
  "check-fog-safety": "No map picture shows what is under fog",
  "check-player-secrets": "No hidden part, locked secret or password can be read",
  "check-player-files": "No file that isn't part of the player site",
  "check-vault-content": "No vault note while the atlas's files are public",
  "audit-assets": "No picture is too large",
};

export function notePassed(check: CheckResult, content: Content, r: ScanReport): void {
  if (r.code !== 0) return;
  const what = WHAT[r.scan] ?? r.label;
  const name = content.campaigns.find((c) => c.id === r.campaign)?.name;
  let line = check.passed.find((p) => p.what === what);
  if (!line) check.passed.push((line = { what, campaigns: [] }));
  if (name && !line.campaigns.includes(name)) line.campaigns.push(name);
}
