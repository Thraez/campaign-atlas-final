// Shared asset-size thresholds + formatting, used by both the build-time
// auditor (scripts/atlas/audit-assets.ts) and the editor's Asset Manager
// panel. Kept dependency-free (no fs/path/node built-ins) so it can be
// imported from browser-bundled editor code as well as the Node CLI.

/** Soft warning threshold for a single asset (bytes). */
export const SIZE_WARN_BYTES = 1 * 1024 * 1024;
/** Hard error threshold for a single asset (bytes). */
export const SIZE_ERROR_BYTES = 4 * 1024 * 1024;

/** Soft warning threshold for the total shipped asset payload (bytes). */
export const TOTAL_BUDGET_WARN_BYTES = 40 * 1024 * 1024;
/** Hard error threshold for the total shipped asset payload (bytes). */
export const TOTAL_BUDGET_ERROR_BYTES = 80 * 1024 * 1024;

/**
 * A map's own picture: big and lossless, and bigger still once fog is baked in
 * (that copy is a PNG). It warns where another image fails, and fails only
 * where the private host refuses the file (`private-hosting/upload.ts`).
 */
export const HOST_FILE_LIMIT_BYTES = 25 * 1024 * 1024;
export const MAP_SIZE_WARN_BYTES = SIZE_ERROR_BYTES;
export const MAP_SIZE_ERROR_BYTES = HOST_FILE_LIMIT_BYTES;

/** All of a site's map pictures together; GitHub Pages takes sites up to 1 GB. */
export const MAP_BUDGET_WARN_BYTES = 200 * 1024 * 1024;
export const MAP_BUDGET_ERROR_BYTES = 800 * 1024 * 1024;

/** Whether a shipped path (`atlas/assets/maps/…`) is a map's picture. */
export const isMapAsset = (refPath: string) => /(^|\/)assets\/maps\//.test(refPath);

/** For a DM to read: "31.2 MB", "25 MB". Rounded up, so a file over a limit never reads as the limit. */
export const formatMb = (n: number): string => `${Math.ceil((n / (1024 * 1024)) * 10) / 10} MB`;

export function formatBytes(n: number): string {
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(2)} KB`;
  return `${n} B`;
}
