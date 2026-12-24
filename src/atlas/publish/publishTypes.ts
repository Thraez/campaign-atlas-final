/**
 * Shared result types for the two publish endpoints.
 * Canonical home is src/ so the client UI can import them.
 * scripts/atlas/publishTypes.ts re-exports from here.
 *
 * D8: reasons are generated from a static plain-language template keyed on
 * scan identity — never copied from scan output, never echoing a secret.
 */
import type { AtlasDiff } from "./computeAtlasDiff";

export interface PublishScanReason {
  /** Scan identity — the disambiguator (NOT exit code; 13 is shared by 3 scans). */
  scan:
    | "check-no-secrets-dm"
    | "check-no-secrets-editor"
    | "check-derived-secrets"
    | "check-campaign-isolation"
    | "check-image-privacy"
    | "check-fog-safety"
    | "check-artifact-shape"
    | "check-player-secrets"
    | "check-player-files"
    | "check-vault-content"
    | "audit-assets";
  target: string;
  severity: "blocking";
  /** Plain-language message; from the static template — NEVER scan output. */
  message: string;
  /** Locator availability is scan-dependent (§2.3). Never contains a secret. */
  locator?: { entityId?: string; mapId?: string; file?: string };
}

export interface PublishCheckResult {
  verdict: "safe" | "blocked" | "build-failed";
  reasons: PublishScanReason[];
  diff: AtlasDiff;
  builtAt: string;
  buildError?: string;
  repoIsPublic: true;
}

export type PublishPushResult =
  | { status: "published"; pushedAt: string; commit: string }
  | { status: "blocked"; reasons: PublishScanReason[] }
  | { status: "nothing-to-publish" }
  /** Publish only runs with `main` checked out. `branch` is the current
   *  branch name, or "" for a detached HEAD. Nothing was staged, committed or pushed. */
  | { status: "wrong-branch"; branch: string }
  | {
      status: "git-failed";
      reason: "offline" | "auth" | "behind" | "conflict" | "locked" | "refused" | "unknown";
    };
