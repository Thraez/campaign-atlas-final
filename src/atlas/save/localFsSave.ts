/**
 * What a write to the source files is made of, how it can fail, and the hash
 * that tells whether a file changed meanwhile. Shared by Sync, the editor and
 * the scripts. No request is made here.
 */
export type FileKind = "entity-md" | "world-yaml" | "asset-binary";

export interface FileChange {
  path: string;
  /**
   * For `entity-md` and `world-yaml` this is the UTF-8 text body. For
   * `asset-binary` it's a `data:<mime>;base64,<payload>` URL — the server
   * decodes it before writing the raw bytes to disk.
   */
  content: string;
  kind: FileKind;
  /**
   * `"sha256:<hex>"` hash of the file's content as the editor loaded it,
   * or `null` for a create-only write (target must not exist).
   *
   * For `asset-binary`, the hash is over the **decoded bytes**, not the
   * data URL wrapper — keeps the hash stable across whitespace / quoting
   * changes in the dataUrl prefix.
   */
  baseHash: string | null;
}

export type ConflictReason = "stale-base" | "missing-base" | "already-exists";

/**
 * Thrown when the Save endpoint refuses a write because the on-disk file
 * has diverged from what the editor loaded (stale-base / missing-base) or
 * because a create-only write hit an existing file (already-exists).
 * UI should surface `failedPath` and `reason`; for `stale-base` it should
 * offer a Reload button.
 */
export class ConflictError extends Error {
  constructor(
    public readonly reason: ConflictReason,
    public readonly failedPath: string,
    public readonly currentHash?: string,
  ) {
    super(`Save conflict (${reason}) on ${failedPath}`);
    this.name = "ConflictError";
  }
}

export class LocalSaveError extends Error {
  constructor(
    message: string,
    public readonly detail?: unknown,
  ) {
    super(message);
    this.name = "LocalSaveError";
  }
}

/**
 * Compute the `sha256:<hex>` hash for a string. Uses `crypto.subtle` in the
 * browser; falls back to Node's `crypto` in test environments. Exported so
 * the editor can fingerprint a file at load time and again at save time.
 */
export async function hashContent(content: string): Promise<string> {
  const bytes = new TextEncoder().encode(content);
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const buf = await crypto.subtle.digest("SHA-256", bytes);
    const hex = Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    return `sha256:${hex}`;
  }
  // Node test fallback (only reached when Web Crypto is unavailable, i.e.
  // older Node test envs). Dynamic ESM import so this stays bundler-safe in
  // the browser, where this branch is never taken.
  const { createHash } = await import("node:crypto");
  const hex = createHash("sha256").update(bytes).digest("hex");
  return `sha256:${hex}`;
}
