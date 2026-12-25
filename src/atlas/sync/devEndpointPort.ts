/**
 * The editor's vault port: the dev server's `/__atlas/*` routes
 * (`scripts/vite-plugin-atlas-save.ts`). Editor-only, like every route it calls.
 */
import { ImportCommitError } from "@/atlas/import/buildImportChanges";
import { isWritableSourcePath } from "@/atlas/save/sourcePathAllowlist";
import { saveAtlasPatchToLocalFs } from "@/atlas/save/localFsSave";
import { worldSyncMap } from "@/atlas/import/syncMap";
import { loadSettings, loadSyncMapFile, saveSettings, saveWorldSyncMap } from "./useSyncSettings";
import { HOSTING_PUBLIC_ERROR, HostingPublicError } from "./hosting";
import { VaultScanError, type VaultImageCopyResult, type VaultPort } from "./vaultPort";

export type VaultScanReply =
  { ok: true; files: Record<string, string> } | { ok: false; status: number; error: string };

/**
 * Reads a `/__atlas/vault-scan` reply. The route answers `{ files }` on 200
 * and `{ error }` otherwise; success is the HTTP status, not a body field
 * (eval-2026-10/13: the client used to look for `ok` in the body, which the
 * route never sends, so every real scan failed).
 */
export async function readVaultScanReply(resp: Response): Promise<VaultScanReply> {
  const body = (await resp.json().catch(() => ({}))) as { files?: unknown; error?: unknown };
  if (resp.ok && body.files && typeof body.files === "object") {
    return { ok: true, files: body.files as Record<string, string> };
  }
  const error = typeof body.error === "string" ? body.error : `HTTP ${resp.status}`;
  return { ok: false, status: resp.ok ? 500 : resp.status, error };
}

/** `fetchFn` defaults to the global `fetch`, looked up at call time. */
export function createDevEndpointPort(
  fetchFn: typeof fetch = (input, init) => fetch(input, init),
): VaultPort {
  return {
    async scanVault(source) {
      const params = new URLSearchParams({ vaultRoot: source.vaultRoot });
      for (const g of source.ignoreGlobs) params.append("ignore", g);
      for (const f of source.candidateFolders) params.append("folder", f);
      let reply: VaultScanReply;
      try {
        reply = await readVaultScanReply(await fetchFn(`/__atlas/vault-scan?${params.toString()}`));
      } catch (err) {
        throw new VaultScanError(0, err instanceof Error ? err.message : String(err));
      }
      if (!reply.ok) throw new VaultScanError(reply.status, reply.error);
      return reply.files;
    },

    async copyVaultImage(req) {
      const resp = await fetchFn("/__atlas/vault-image-copy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(req),
      });
      const body = (await resp.json()) as VaultImageCopyResult & {
        error?: unknown;
        detail?: unknown;
      };
      if (resp.status === 403 && body.error === HOSTING_PUBLIC_ERROR) {
        throw new HostingPublicError(typeof body.detail === "string" ? body.detail : undefined);
      }
      return body;
    },

    async readAtlasFile(path) {
      if (!isWritableSourcePath(path)) {
        throw new ImportCommitError(`Path not in source allowlist: ${path}`, path);
      }
      const res = await fetchFn(`/__atlas/read?path=${encodeURIComponent(path)}`, {
        method: "GET",
      });
      if (res.status === 404) return null;
      if (!res.ok)
        throw new ImportCommitError(`Failed to read ${path}: status ${res.status}`, path);
      const body = (await res.json()) as { contents?: unknown };
      if (typeof body.contents !== "string") {
        throw new ImportCommitError(`Malformed read response for ${path}`, path);
      }
      return body.contents;
    },

    writeAtlasFiles: (changes, opts) =>
      saveAtlasPatchToLocalFs(changes, { fetchFn }, { rebuild: true, origin: opts?.origin }),
    loadSyncMap: async (worldId) => worldSyncMap(await loadSyncMapFile(), worldId),
    async checkSyncMapWritable(worldId) {
      const resp = await fetchFn(
        `/__atlas/local/sync-map/world?world=${encodeURIComponent(worldId)}`,
      );
      if (resp.ok) return;
      const body = (await resp.json().catch(() => ({}))) as { detail?: unknown };
      throw new Error(typeof body.detail === "string" ? body.detail : `HTTP ${resp.status}`);
    },
    // The dev server merges this world into the file under a lock (R-14).
    saveSyncMap: (worldId, map) => saveWorldSyncMap(worldId, map),
    async markSynced(at) {
      const s = await loadSettings();
      await saveSettings({ ...s, lastSyncAt: at });
    },
  };
}
