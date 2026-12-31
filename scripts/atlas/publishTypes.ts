/**
 * What a scan found, as the publish check hands it on.
 *
 * D8: reasons are generated from a static plain-language template keyed on
 * scan identity — never copied from scan output, never echoing a secret.
 */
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
