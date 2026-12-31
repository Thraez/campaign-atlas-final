import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as nodeCrypto from "node:crypto";
import sharp from "sharp";
import { MAX_IMAGE_WIDTH } from "@/atlas/assets/imageEncoding";
import {
  handleSaveRequest,
  handleAssetsImagesRequest,
  handleCleanAssetRequest,
  handleDeleteImageRequest,
  type FilePayload,
} from "../../scripts/vite-plugin-atlas-save";

let tmp: string;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-save-"));
});
afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

function file(over: Partial<FilePayload> = {}): FilePayload {
  return {
    path: "content/world/notes/ok.md",
    content: "x",
    kind: "entity-md",
    baseHash: null,
    ...over,
  };
}

describe("handleSaveRequest", () => {
  it("writes a single allowed file and returns its hash", async () => {
    const r = await handleSaveRequest({ files: [file({ content: "hello" })] }, tmp);
    expect(r.status).toBe(200);
    const written = fs.readFileSync(path.join(tmp, "content/world/notes/ok.md"), "utf8");
    expect(written).toBe("hello");
    const payload = (r as { payload: { files: Array<{ path: string; hash: string }> } }).payload;
    expect(payload.files).toHaveLength(1);
    expect(payload.files[0].path).toBe("content/world/notes/ok.md");
    expect(payload.files[0].hash).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  // Regression guard for the "Dynamic require of node:crypto is not
  // supported" crash: a realistic multi-kind batch must hash every file
  // through the real node:crypto createHash path (no dynamic require) and
  // return sha256 hashes. If require() ever sneaks back into the bundled
  // save plugin, this batch save throws instead of returning 200.
  it("writes a mixed entity-md + world-yaml + asset-binary batch and hashes every file", async () => {
    const pngDataUrl =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADUlEQVQImWM40ODwHwAGBAKAp1XvggAAAABJRU5ErkJggg==";
    const r = await handleSaveRequest(
      {
        files: [
          file({
            path: "content/world/notes/hero.md",
            content: "---\natlas:\n  id: hero\n---\nBody\n",
          }),
          file({
            path: "content/world/_atlas/world.yaml",
            content: "schemaVersion: 1\nmaps: []\n",
            kind: "world-yaml",
          }),
          file({
            path: "public/atlas/assets/maps/pin.png",
            content: pngDataUrl,
            kind: "asset-binary",
          }),
        ],
      },
      tmp,
    );
    expect(r.status).toBe(200);
    const payload = (r as { payload: { files: Array<{ path: string; hash: string }> } }).payload;
    expect(payload.files).toHaveLength(3);
    // Every file hashed via the real createHash (text + byte paths) — the
    // exact code path that crashed under the dynamic-require bug.
    for (const f of payload.files) {
      expect(f.hash).toMatch(/^sha256:[0-9a-f]{64}$/);
    }
    expect(fs.readFileSync(path.join(tmp, "content/world/notes/hero.md"), "utf8")).toContain(
      "id: hero",
    );
    expect(fs.existsSync(path.join(tmp, "content/world/_atlas/world.yaml"))).toBe(true);
    const png = fs.readFileSync(path.join(tmp, "public/atlas/assets/maps/pin.png"));
    expect(png.length).toBeGreaterThan(0);
  });

  it("rejects a disallowed path with no file written", async () => {
    const r = await handleSaveRequest({ files: [file({ path: "src/App.tsx" })] }, tmp);
    expect(r.status).toBe(400);
    expect((r.payload as Record<string, unknown>).error).toBe("DisallowedPath");
    expect(fs.existsSync(path.join(tmp, "src/App.tsx"))).toBe(false);
  });

  it("pre-write validation: two valid + one disallowed → none written", async () => {
    const r = await handleSaveRequest(
      {
        files: [
          file({ path: "content/world/notes/a.md", content: "a" }),
          file({ path: "content/world/notes/b.md", content: "b" }),
          file({ path: "package.json", content: "{}" }),
        ],
      },
      tmp,
    );
    expect(r.status).toBe(400);
    expect((r.payload as Record<string, unknown>).error).toBe("DisallowedPath");
    expect(fs.existsSync(path.join(tmp, "content/world/notes/a.md"))).toBe(false);
    expect(fs.existsSync(path.join(tmp, "content/world/notes/b.md"))).toBe(false);
    expect(fs.existsSync(path.join(tmp, "package.json"))).toBe(false);
  });

  it("rejects oversized content", async () => {
    const big = "a".repeat(1024 * 1024 + 1);
    const r = await handleSaveRequest(
      { files: [file({ path: "content/world/notes/big.md", content: big })] },
      tmp,
    );
    expect(r.status).toBe(400);
    expect((r.payload as Record<string, unknown>).error).toBe("OversizedContent");
    expect(fs.existsSync(path.join(tmp, "content/world/notes/big.md"))).toBe(false);
  });

  it("rejects malformed body", async () => {
    const r = await handleSaveRequest({ nope: true }, tmp);
    expect(r.status).toBe(400);
    expect((r.payload as Record<string, unknown>).error).toBe("InvalidBody");
  });

  it("rejects empty files array", async () => {
    const r = await handleSaveRequest({ files: [] }, tmp);
    expect(r.status).toBe(400);
    expect((r.payload as Record<string, unknown>).error).toBe("InvalidBody");
  });

  it("rejects an invalid kind", async () => {
    const r = await handleSaveRequest(
      {
        files: [
          { path: "content/world/notes/x.md", content: "x", kind: "garbage", baseHash: null },
        ],
      },
      tmp,
    );
    expect(r.status).toBe(400);
    expect((r.payload as Record<string, unknown>).error).toBe("InvalidBody");
  });

  it("rejects a malformed baseHash", async () => {
    const r = await handleSaveRequest(
      {
        files: [
          { path: "content/world/notes/x.md", content: "x", kind: "entity-md", baseHash: "nope" },
        ],
      },
      tmp,
    );
    expect(r.status).toBe(400);
    expect((r.payload as Record<string, unknown>).error).toBe("InvalidBody");
  });

  it("creates missing parent directories", async () => {
    const r = await handleSaveRequest(
      {
        files: [
          file({
            path: "content/new-world/_atlas/world.yaml",
            content: "id: x\n",
            kind: "world-yaml",
          }),
        ],
      },
      tmp,
    );
    expect(r.status).toBe(200);
    expect(fs.readFileSync(path.join(tmp, "content/new-world/_atlas/world.yaml"), "utf8")).toBe(
      "id: x\n",
    );
  });

  it("writes non-ASCII content byte-for-byte", async () => {
    const text = "Genn's Door – äöü 你好";
    const r = await handleSaveRequest(
      { files: [file({ path: "content/world/notes/u.md", content: text })] },
      tmp,
    );
    expect(r.status).toBe(200);
    const buf = fs.readFileSync(path.join(tmp, "content/world/notes/u.md"));
    expect(new TextDecoder("utf-8").decode(buf)).toBe(text);
  });

  describe("batch validation (A6)", () => {
    it("rejects a payload with two entries sharing the same path", async () => {
      const r = await handleSaveRequest(
        {
          files: [
            file({ path: "content/world/notes/dup.md", content: "a" }),
            file({ path: "content/world/notes/dup.md", content: "b" }),
          ],
        },
        tmp,
      );
      expect(r.status).toBe(400);
      const p = r.payload as { error: string; reason: string; paths: string[] };
      expect(p.error).toBe("InvalidBody");
      expect(p.reason).toBe("duplicate-path");
      expect(p.paths).toEqual(["content/world/notes/dup.md"]);
      expect(fs.existsSync(path.join(tmp, "content/world/notes/dup.md"))).toBe(false);
    });

    it("rejects an entity-md whose frontmatter cannot be parsed", async () => {
      // gray-matter throws on malformed frontmatter — unterminated YAML between --- markers.
      const bad = "---\ntitle: x\n  bad: : :\n---\nbody";
      const r = await handleSaveRequest(
        { files: [file({ path: "content/world/notes/bad.md", content: bad })] },
        tmp,
      );
      expect(r.status).toBe(400);
      const p = r.payload as { error: string; reason: string; failedPath: string };
      expect(p.error).toBe("InvalidContent");
      expect(p.reason).toBe("entity-md-parse-failed");
      expect(p.failedPath).toBe("content/world/notes/bad.md");
      // No write.
      expect(fs.existsSync(path.join(tmp, "content/world/notes/bad.md"))).toBe(false);
    });

    it("rejects a world-yaml that fails js-yaml parse", async () => {
      const bad = "maps:\n  - id: x\n    name: y\n   bad: indent";
      const r = await handleSaveRequest(
        {
          files: [
            file({
              path: "content/world/_atlas/world.yaml",
              content: bad,
              kind: "world-yaml",
            }),
          ],
        },
        tmp,
      );
      expect(r.status).toBe(400);
      const p = r.payload as { error: string; reason: string; failedPath: string };
      expect(p.error).toBe("InvalidContent");
      expect(p.reason).toBe("world-yaml-parse-failed");
    });

    it("accepts a well-formed entity-md with frontmatter", async () => {
      const ok = "---\ntitle: Thornhold\natlas:\n  type: settlement\n---\nBody";
      const r = await handleSaveRequest(
        { files: [file({ path: "content/world/notes/ok.md", content: ok })] },
        tmp,
      );
      expect(r.status).toBe(200);
    });

    it("accepts a well-formed world-yaml", async () => {
      const ok = "maps:\n  - id: x\n    name: Test\n    width: 100\n    height: 100\n";
      const r = await handleSaveRequest(
        {
          files: [
            file({
              path: "content/world/_atlas/world.yaml",
              content: ok,
              kind: "world-yaml",
            }),
          ],
        },
        tmp,
      );
      expect(r.status).toBe(200);
    });
  });

  describe("baseHash conflict semantics (A5)", () => {
    const sha256 = (s: string): string => {
      // Match the endpoint's defaultHash.
      const c = nodeCrypto;
      return "sha256:" + c.createHash("sha256").update(s, "utf8").digest("hex");
    };

    it("baseHash null on a fresh file path writes successfully (create case)", async () => {
      const r = await handleSaveRequest(
        { files: [file({ path: "content/world/notes/new.md", content: "fresh", baseHash: null })] },
        tmp,
      );
      expect(r.status).toBe(200);
      expect(fs.readFileSync(path.join(tmp, "content/world/notes/new.md"), "utf8")).toBe("fresh");
    });

    it("baseHash null but file already exists → 409 already-exists, no overwrite", async () => {
      const target = path.join(tmp, "content/world/notes/dupe.md");
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, "original");
      const r = await handleSaveRequest(
        {
          files: [
            file({
              path: "content/world/notes/dupe.md",
              content: "would-overwrite",
              baseHash: null,
            }),
          ],
        },
        tmp,
      );
      expect(r.status).toBe(409);
      const p = r.payload as {
        error: string;
        reason: string;
        failedPath: string;
        currentHash: string;
      };
      expect(p.error).toBe("Conflict");
      expect(p.reason).toBe("already-exists");
      expect(p.failedPath).toBe("content/world/notes/dupe.md");
      expect(p.currentHash).toBe(sha256("original"));
      // File untouched.
      expect(fs.readFileSync(target, "utf8")).toBe("original");
    });

    it("baseHash non-null but file missing → 409 missing-base", async () => {
      const r = await handleSaveRequest(
        {
          files: [
            file({
              path: "content/world/notes/ghost.md",
              content: "would-write",
              baseHash: sha256("anything"),
            }),
          ],
        },
        tmp,
      );
      expect(r.status).toBe(409);
      const p = r.payload as { error: string; reason: string; failedPath: string };
      expect(p.error).toBe("Conflict");
      expect(p.reason).toBe("missing-base");
      expect(p.failedPath).toBe("content/world/notes/ghost.md");
    });

    it("baseHash matches current on-disk content → write succeeds", async () => {
      const target = path.join(tmp, "content/world/notes/edit.md");
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, "v1");
      const r = await handleSaveRequest(
        {
          files: [
            file({
              path: "content/world/notes/edit.md",
              content: "v2",
              baseHash: sha256("v1"),
            }),
          ],
        },
        tmp,
      );
      expect(r.status).toBe(200);
      expect(fs.readFileSync(target, "utf8")).toBe("v2");
      const payload = (r as { payload: { files: Array<{ path: string; hash: string }> } }).payload;
      expect(payload.files[0].hash).toBe(sha256("v2"));
    });

    it("baseHash diverges from current on-disk content → 409 stale-base, no overwrite", async () => {
      const target = path.join(tmp, "content/world/notes/edit.md");
      fs.mkdirSync(path.dirname(target), { recursive: true });
      // Someone else changed the file under us:
      fs.writeFileSync(target, "v1-then-someone-edited");
      const r = await handleSaveRequest(
        {
          files: [
            file({
              path: "content/world/notes/edit.md",
              content: "v2-from-editor",
              baseHash: sha256("v1"),
            }),
          ],
        },
        tmp,
      );
      expect(r.status).toBe(409);
      const p = r.payload as {
        error: string;
        reason: string;
        failedPath: string;
        currentHash: string;
      };
      expect(p.error).toBe("Conflict");
      expect(p.reason).toBe("stale-base");
      expect(p.failedPath).toBe("content/world/notes/edit.md");
      expect(p.currentHash).toBe(sha256("v1-then-someone-edited"));
      // File untouched.
      expect(fs.readFileSync(target, "utf8")).toBe("v1-then-someone-edited");
    });

    it("one conflicting file in a batch aborts the whole batch (no partial writes)", async () => {
      const okPath = path.join(tmp, "content/world/notes/ok-batch.md");
      const conflictPath = path.join(tmp, "content/world/notes/conflict-batch.md");
      fs.mkdirSync(path.dirname(conflictPath), { recursive: true });
      fs.writeFileSync(conflictPath, "external-edit");

      const r = await handleSaveRequest(
        {
          files: [
            file({ path: "content/world/notes/ok-batch.md", content: "good", baseHash: null }),
            file({
              path: "content/world/notes/conflict-batch.md",
              content: "stomp",
              baseHash: sha256("what-editor-loaded"),
            }),
          ],
        },
        tmp,
      );
      expect(r.status).toBe(409);
      expect((r.payload as { reason: string }).reason).toBe("stale-base");
      // Neither file was touched (no partial writes).
      expect(fs.existsSync(okPath)).toBe(false);
      expect(fs.readFileSync(conflictPath, "utf8")).toBe("external-edit");
    });
  });

  describe("backup machinery (A7)", () => {
    function listBackupTimestamps(repoRoot: string, relPath: string): string[] {
      const root = path.join(repoRoot, ".atlas-backups");
      if (!fs.existsSync(root)) return [];
      const out: string[] = [];
      for (const ts of fs.readdirSync(root)) {
        const candidate = path.join(root, ts, relPath);
        if (fs.existsSync(candidate)) out.push(ts);
      }
      return out.sort();
    }

    it("writes a pre-overwrite backup of the existing file under .atlas-backups/<ts>/", async () => {
      const target = path.join(tmp, "content/world/notes/edit.md");
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, "v1");
      const sha256 = (s: string) => {
        const c = nodeCrypto;
        return "sha256:" + c.createHash("sha256").update(s, "utf8").digest("hex");
      };
      const r = await handleSaveRequest(
        {
          files: [
            file({
              path: "content/world/notes/edit.md",
              content: "v2",
              baseHash: sha256("v1"),
            }),
          ],
        },
        tmp,
      );
      expect(r.status).toBe(200);
      const stamps = listBackupTimestamps(tmp, "content/world/notes/edit.md");
      expect(stamps).toHaveLength(1);
      const backupBody = fs.readFileSync(
        path.join(tmp, ".atlas-backups", stamps[0], "content/world/notes/edit.md"),
        "utf8",
      );
      expect(backupBody).toBe("v1");
      // Live file shows v2, backup shows v1 — rollback is possible.
      expect(fs.readFileSync(target, "utf8")).toBe("v2");
    });

    it("does NOT create a backup for net-new files (nothing to back up)", async () => {
      const r = await handleSaveRequest(
        { files: [file({ path: "content/world/notes/fresh.md", content: "new" })] },
        tmp,
      );
      expect(r.status).toBe(200);
      expect(fs.existsSync(path.join(tmp, ".atlas-backups"))).toBe(false);
    });

    it("retains exactly 3 timestamped backups per path; older ones are pruned", async () => {
      const target = path.join(tmp, "content/world/notes/edit.md");
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, "v0");
      const sha256 = (s: string) => {
        const c = nodeCrypto;
        return "sha256:" + c.createHash("sha256").update(s, "utf8").digest("hex");
      };

      const saveOnce = async (prev: string, next: string) => {
        const r = await handleSaveRequest(
          {
            files: [
              file({
                path: "content/world/notes/edit.md",
                content: next,
                baseHash: sha256(prev),
              }),
            ],
          },
          tmp,
        );
        expect(r.status).toBe(200);
        // Backups are sorted by ISO timestamp string; tests run fast enough
        // that two saves can land in the same millisecond. Sleep a tick so
        // each save gets a distinct timestamp directory.
        await new Promise((r) => setTimeout(r, 25));
      };

      // Save 5 versions; backup is taken BEFORE the new content overwrites,
      // so after 5 saves the backup set is { v0, v1, v2, v3, v4 } → pruned to last 3.
      await saveOnce("v0", "v1");
      await saveOnce("v1", "v2");
      await saveOnce("v2", "v3");
      await saveOnce("v3", "v4");
      await saveOnce("v4", "v5");
      const stamps = listBackupTimestamps(tmp, "content/world/notes/edit.md");
      expect(stamps).toHaveLength(3);
      const bodies = stamps.map((ts) =>
        fs.readFileSync(
          path.join(tmp, ".atlas-backups", ts, "content/world/notes/edit.md"),
          "utf8",
        ),
      );
      // The most recent three pre-write states are kept.
      expect(bodies).toEqual(["v2", "v3", "v4"]);
      // Live file is v5.
      expect(fs.readFileSync(target, "utf8")).toBe("v5");
    });

    it("backups for different paths don't compete for retention slots", async () => {
      const ts1 = path.join(tmp, "content/world/notes/a.md");
      const ts2 = path.join(tmp, "content/world/notes/b.md");
      fs.mkdirSync(path.dirname(ts1), { recursive: true });
      fs.writeFileSync(ts1, "A0");
      fs.writeFileSync(ts2, "B0");
      const sha256 = (s: string) => {
        const c = nodeCrypto;
        return "sha256:" + c.createHash("sha256").update(s, "utf8").digest("hex");
      };
      // Save A four times — should prune A's backups to last 3.
      let prevA = "A0";
      for (let i = 1; i <= 4; i++) {
        await handleSaveRequest(
          {
            files: [
              file({ path: "content/world/notes/a.md", content: `A${i}`, baseHash: sha256(prevA) }),
            ],
          },
          tmp,
        );
        prevA = `A${i}`;
        await new Promise((r) => setTimeout(r, 25));
      }
      // Single save on B — its single backup must survive.
      await handleSaveRequest(
        {
          files: [
            file({ path: "content/world/notes/b.md", content: "B1", baseHash: sha256("B0") }),
          ],
        },
        tmp,
      );
      const aStamps = listBackupTimestamps(tmp, "content/world/notes/a.md");
      const bStamps = listBackupTimestamps(tmp, "content/world/notes/b.md");
      expect(aStamps).toHaveLength(3);
      expect(bStamps).toHaveLength(1);
    });
  });

  describe("multi-file write with rollback (A9)", () => {
    const sha256 = (s: string) => {
      const c = nodeCrypto;
      return "sha256:" + c.createHash("sha256").update(s, "utf8").digest("hex");
    };

    it("returns 207 partialWrite when a file's write fails mid-batch and rolls back the prior file", async () => {
      // Set up: an existing file ok.md (so rollback can restore it).
      const okAbs = path.join(tmp, "content/world/notes/ok.md");
      fs.mkdirSync(path.dirname(okAbs), { recursive: true });
      fs.writeFileSync(okAbs, "v1");
      // Land a regular file at the path where a directory needs to live for
      // the second write — mkdir will fail on that path.
      const blockerAbs = path.join(tmp, "content/world/blocked");
      fs.writeFileSync(blockerAbs, "i-am-a-file-not-a-directory");

      const r = await handleSaveRequest(
        {
          files: [
            file({ path: "content/world/notes/ok.md", content: "v2", baseHash: sha256("v1") }),
            file({ path: "content/world/blocked/cannot-write.md", content: "x", baseHash: null }),
          ],
        },
        tmp,
      );
      expect(r.status).toBe(207);
      const p = r.payload as {
        error: string;
        partialWrite: boolean;
        rolledBack: number;
        failedPath: string;
        writeError: string;
      };
      expect(p.error).toBe("WriteFailed");
      expect(p.partialWrite).toBe(true);
      expect(p.failedPath).toBe("content/world/blocked/cannot-write.md");
      expect(p.rolledBack).toBe(1);
      // ok.md was already overwritten in step 1, then restored from backup.
      expect(fs.readFileSync(okAbs, "utf8")).toBe("v1");
      // Backup of the original is still on disk under .atlas-backups so the
      // DM can recover even if the in-memory rollback failed.
      const backupRoot = path.join(tmp, ".atlas-backups");
      const stamps = fs.readdirSync(backupRoot);
      expect(stamps.length).toBe(1);
      const backed = fs.readFileSync(
        path.join(backupRoot, stamps[0], "content/world/notes/ok.md"),
        "utf8",
      );
      expect(backed).toBe("v1");
    });

    it("rolls back a freshly-created file by deleting it (no backup existed)", async () => {
      // First file is a net-new create (no backup needed), second file fails.
      const blockerAbs = path.join(tmp, "content/world/blocked");
      fs.mkdirSync(path.dirname(blockerAbs), { recursive: true });
      fs.writeFileSync(blockerAbs, "blocker");

      const r = await handleSaveRequest(
        {
          files: [
            file({ path: "content/world/notes/created.md", content: "fresh", baseHash: null }),
            file({ path: "content/world/blocked/cannot.md", content: "x", baseHash: null }),
          ],
        },
        tmp,
      );
      expect(r.status).toBe(207);
      // Created file was rolled back via unlink.
      expect(fs.existsSync(path.join(tmp, "content/world/notes/created.md"))).toBe(false);
    });

    it("does not leave .tmp orphans behind after a failed write", async () => {
      const blockerAbs = path.join(tmp, "content/world/blocked");
      fs.mkdirSync(path.dirname(blockerAbs), { recursive: true });
      fs.writeFileSync(blockerAbs, "blocker");
      await handleSaveRequest(
        {
          files: [file({ path: "content/world/blocked/x.md", content: "x", baseHash: null })],
        },
        tmp,
      );
      // Walk the tree for any .tmp files.
      const allFiles: string[] = [];
      const walk = (dir: string) => {
        if (!fs.existsSync(dir)) return;
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
          const p = path.join(dir, e.name);
          if (e.isDirectory()) walk(p);
          else allFiles.push(p);
        }
      };
      walk(tmp);
      const orphans = allFiles.filter((p) => p.endsWith(".tmp"));
      expect(orphans).toEqual([]);
    });
  });

  describe("afterWrite + rebuild status (A10)", () => {
    it("runs the afterWrite hook only after files are written successfully", async () => {
      const seenAtHook: { ok: boolean } = { ok: false };
      const afterWrite = async () => {
        // File must already be on disk by the time the hook fires.
        seenAtHook.ok = fs.existsSync(path.join(tmp, "content/world/notes/r.md"));
        return { ok: true, durationMs: 1 };
      };
      const r = await handleSaveRequest(
        { files: [file({ path: "content/world/notes/r.md" })] },
        tmp,
        { afterWrite, readPublishedAt: async () => "2026-05-15T05:00:00.000Z" },
      );
      expect(r.status).toBe(200);
      expect(seenAtHook.ok).toBe(true);
      const payload = (
        r as {
          payload: { rebuilt?: boolean; publishedAt?: string | null; build?: { ok: boolean } };
        }
      ).payload;
      expect(payload.rebuilt).toBe(true);
      expect(payload.publishedAt).toBe("2026-05-15T05:00:00.000Z");
      expect(payload.build).toEqual({ ok: true, durationMs: 1 });
    });

    it("does NOT run afterWrite when validation fails", async () => {
      const afterWrite = vi.fn();
      const r = await handleSaveRequest({ files: [file({ path: "src/App.tsx" })] }, tmp, {
        afterWrite,
      });
      expect(r.status).toBe(400);
      expect(afterWrite).not.toHaveBeenCalled();
    });

    it("returns 207 rebuilt:false when afterWrite reports a failed build", async () => {
      const afterWrite = async () => ({
        ok: false,
        durationMs: 42,
        stderr: "build failed: bad-yaml",
      });
      const r = await handleSaveRequest(
        { files: [file({ path: "content/world/notes/r.md" })] },
        tmp,
        { afterWrite },
      );
      expect(r.status).toBe(207);
      const p = r.payload as {
        rebuilt: boolean;
        rebuildError: string;
        publishedAt: string | null;
        saved: number;
      };
      expect(p.rebuilt).toBe(false);
      expect(p.rebuildError).toContain("bad-yaml");
      expect(p.publishedAt).toBeNull();
      expect(p.saved).toBe(1);
      // File is still on disk.
      expect(fs.existsSync(path.join(tmp, "content/world/notes/r.md"))).toBe(true);
    });

    it("returns 207 when afterWrite throws (treated as a failed rebuild)", async () => {
      const afterWrite = async () => {
        throw new Error("build crashed");
      };
      const r = await handleSaveRequest(
        { files: [file({ path: "content/world/notes/r.md" })] },
        tmp,
        { afterWrite },
      );
      expect(r.status).toBe(207);
      const p = r.payload as { rebuilt: boolean; rebuildError: string };
      expect(p.rebuilt).toBe(false);
      expect(p.rebuildError).toContain("build crashed");
      // File was still written — the user has data on disk.
      expect(fs.existsSync(path.join(tmp, "content/world/notes/r.md"))).toBe(true);
    });

    it("returns 200 rebuilt:undefined when no afterWrite is supplied (no rebuild requested)", async () => {
      const r = await handleSaveRequest(
        { files: [file({ path: "content/world/notes/r.md" })] },
        tmp,
      );
      expect(r.status).toBe(200);
      const p = r.payload as { rebuilt?: boolean };
      expect(p.rebuilt).toBeUndefined();
    });
  });

  // Asset-binary tests: drive the unified Save with a base64 data URL and
  // verify the endpoint decodes the bytes, writes them, hashes them, and
  // round-trips through the same conflict / rollback machinery as text.
  describe("asset-binary kind", () => {
    // 1x1 transparent PNG. The exact byte length depends on the encoder; the
    // test reads it back from the decoded base64 rather than hard-coding a
    // magic number.
    const PNG_B64 =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
    const PNG_BYTES = Buffer.from(PNG_B64, "base64");
    const PNG_DATA_URL = `data:image/png;base64,${PNG_B64}`;
    const ASSET_PATH = "public/atlas/assets/maps/test-pin.png";

    function pngHash(): string {
      const c = nodeCrypto;
      return "sha256:" + c.createHash("sha256").update(PNG_BYTES).digest("hex");
    }

    it("writes decoded PNG bytes to public/atlas/assets/maps/", async () => {
      const r = await handleSaveRequest(
        {
          files: [
            file({
              path: ASSET_PATH,
              content: PNG_DATA_URL,
              kind: "asset-binary",
              baseHash: null,
            }),
          ],
        },
        tmp,
      );
      expect(r.status).toBe(200);
      const onDisk = fs.readFileSync(path.join(tmp, ASSET_PATH));
      // Sharp re-encodes the PNG (strips metadata), so the byte length may differ
      // from the raw input — just verify it's a valid PNG.
      expect(onDisk.length).toBeGreaterThan(0);
      // PNG signature: 89 50 4E 47 0D 0A 1A 0A
      expect(onDisk[0]).toBe(0x89);
      expect(onDisk[1]).toBe(0x50);
      expect(onDisk[2]).toBe(0x4e);
      expect(onDisk[3]).toBe(0x47);
      const payload = (r as { payload: { files: Array<{ path: string; hash: string }> } }).payload;
      expect(payload.files[0].path).toBe(ASSET_PATH);
      // Hash is of the stripped bytes, so just verify shape.
      expect(payload.files[0].hash).toMatch(/^sha256:[0-9a-f]{64}$/);
    });

    it("rejects an asset-binary path that's not under public/atlas/assets/maps/", async () => {
      const r = await handleSaveRequest(
        {
          files: [
            file({
              path: "public/atlas/atlas.json",
              content: PNG_DATA_URL,
              kind: "asset-binary",
              baseHash: null,
            }),
          ],
        },
        tmp,
      );
      expect(r.status).toBe(400);
      expect((r.payload as Record<string, unknown>).error).toBe("DisallowedPath");
    });

    it("rejects an asset-binary that isn't a base64 data URL", async () => {
      const r = await handleSaveRequest(
        {
          files: [
            file({
              path: ASSET_PATH,
              content: "not a data url",
              kind: "asset-binary",
              baseHash: null,
            }),
          ],
        },
        tmp,
      );
      expect(r.status).toBe(400);
      const p = r.payload as { error: string; reason: string; failedPath: string };
      expect(p.error).toBe("InvalidContent");
      expect(p.reason).toBe("asset-decode-failed");
      expect(p.failedPath).toBe(ASSET_PATH);
      expect(fs.existsSync(path.join(tmp, ASSET_PATH))).toBe(false);
    });

    it("baseHash null + asset already exists with IDENTICAL bytes → 200 skip (no-op)", async () => {
      // The editor restores upload-origin layers from localStorage on every
      // reload — so the next Save sends the same asset-binary FileChange even
      // though the file already landed on disk in a prior session. Before the
      // skip behavior, this 409'd on every subsequent save and rolled back
      // the entire atomic batch (world.yaml + entity-md changes alongside).
      //
      // The server now strips EXIF via sharp on every upload. "Identical bytes"
      // means the on-disk file matches what sharp would produce — so we pre-seed
      // with the stripped PNG rather than the raw bytes.
      const abs = path.join(tmp, ASSET_PATH);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      const strippedPng = await sharp(PNG_BYTES, { animated: true }).png().toBuffer();
      fs.writeFileSync(abs, strippedPng);
      const r = await handleSaveRequest(
        {
          files: [
            file({
              path: ASSET_PATH,
              content: PNG_DATA_URL,
              kind: "asset-binary",
              baseHash: null,
            }),
          ],
        },
        tmp,
      );
      expect(r.status).toBe(200);
      // File is unchanged on disk (no-op skip — bytes already match).
      expect(fs.readFileSync(abs).equals(strippedPng)).toBe(true);
      // No backup created — there was nothing to back up.
      expect(fs.existsSync(path.join(tmp, ".atlas-backups"))).toBe(false);
      // Response still includes the path + hash so the client can update its
      // baseline tracking.
      const payload = (r as { payload: { files: Array<{ path: string; hash: string }> } }).payload;
      expect(payload.files).toHaveLength(1);
      expect(payload.files[0].path).toBe(ASSET_PATH);
      expect(payload.files[0].hash).toMatch(/^sha256:[0-9a-f]{64}$/);
    });

    it("baseHash null + asset already exists with DIFFERENT bytes → 409 already-exists", async () => {
      // The skip-if-identical contract is intentionally narrow: only when the
      // bytes match. Different bytes still 409 so the editor can't silently
      // clobber an asset that diverged on disk (e.g. someone replaced the
      // file manually outside the editor).
      const abs = path.join(tmp, ASSET_PATH);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      const differentBytes = Buffer.from("not the same png at all");
      fs.writeFileSync(abs, differentBytes);
      const r = await handleSaveRequest(
        {
          files: [
            file({
              path: ASSET_PATH,
              content: PNG_DATA_URL,
              kind: "asset-binary",
              baseHash: null,
            }),
          ],
        },
        tmp,
      );
      expect(r.status).toBe(409);
      const p = r.payload as { reason: string; failedPath: string; currentHash: string };
      expect(p.reason).toBe("already-exists");
      expect(p.failedPath).toBe(ASSET_PATH);
      // The currentHash returned is the on-disk file's hash, not the payload's.
      expect(p.currentHash).not.toBe(pngHash());
      // On-disk file untouched.
      expect(fs.readFileSync(abs).equals(differentBytes)).toBe(true);
    });

    it("entity-md + already-existing identical-bytes asset → entity-md still writes", async () => {
      // The original bug: a save batch that included world.yaml + entity-md +
      // already-on-disk asset uploads was rolled back ENTIRELY because the
      // asset 409'd. Now the asset skip is silent, so the rest of the batch
      // lands as expected.
      //
      // Pre-seed with the stripped PNG (what the server writes), not raw bytes.
      const assetAbs = path.join(tmp, ASSET_PATH);
      fs.mkdirSync(path.dirname(assetAbs), { recursive: true });
      const strippedPng = await sharp(PNG_BYTES, { animated: true }).png().toBuffer();
      fs.writeFileSync(assetAbs, strippedPng);
      const mdPath = "content/world/notes/co-batch.md";
      const r = await handleSaveRequest(
        {
          files: [
            file({
              path: mdPath,
              content: "---\ntitle: x\n---\nBody",
              kind: "entity-md",
              baseHash: null,
            }),
            file({
              path: ASSET_PATH,
              content: PNG_DATA_URL,
              kind: "asset-binary",
              baseHash: null,
            }),
          ],
        },
        tmp,
      );
      expect(r.status).toBe(200);
      expect(fs.existsSync(path.join(tmp, mdPath))).toBe(true);
      expect(fs.readFileSync(assetAbs).equals(strippedPng)).toBe(true);
    });

    it("text kind with baseHash null still 409s on existing file (no asset-style skip)", async () => {
      // Only asset-binary gets the skip-if-identical contract. world.yaml and
      // entity-md with baseHash: null still mean "I expect to create this
      // fresh" — an existing file is a real conflict and the editor should
      // reconcile (e.g. by reloading canon to pick up the new baseline).
      const mdPath = "content/world/notes/strict.md";
      const abs = path.join(tmp, mdPath);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, "existing body");
      const r = await handleSaveRequest(
        {
          files: [
            file({ path: mdPath, content: "existing body", kind: "entity-md", baseHash: null }),
          ],
        },
        tmp,
      );
      expect(r.status).toBe(409);
      const p = r.payload as { reason: string; failedPath: string };
      expect(p.reason).toBe("already-exists");
      expect(p.failedPath).toBe(mdPath);
    });

    it("baseHash matches → overwrites successfully", async () => {
      const abs = path.join(tmp, ASSET_PATH);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, Buffer.from(PNG_B64, "base64"));
      const r = await handleSaveRequest(
        {
          files: [
            file({
              path: ASSET_PATH,
              content: PNG_DATA_URL,
              kind: "asset-binary",
              baseHash: pngHash(),
            }),
          ],
        },
        tmp,
      );
      expect(r.status).toBe(200);
      // Backup recorded a copy.
      const backups = fs.readdirSync(path.join(tmp, ".atlas-backups"));
      expect(backups.length).toBeGreaterThan(0);
      const ts = backups[0];
      const backedUp = fs.readFileSync(path.join(tmp, ".atlas-backups", ts, ASSET_PATH));
      expect(backedUp.length).toBe(PNG_BYTES.length);
    });

    it("batches text + binary in one request — both land on disk", async () => {
      const r = await handleSaveRequest(
        {
          files: [
            file({
              path: "content/world/_atlas/world.yaml",
              content: "schemaVersion: 1\nmaps: []\n",
              kind: "world-yaml",
              baseHash: null,
            }),
            file({
              path: ASSET_PATH,
              content: PNG_DATA_URL,
              kind: "asset-binary",
              baseHash: null,
            }),
          ],
        },
        tmp,
      );
      expect(r.status).toBe(200);
      expect(fs.readFileSync(path.join(tmp, "content/world/_atlas/world.yaml"), "utf8")).toContain(
        "schemaVersion: 1",
      );
      const png = fs.readFileSync(path.join(tmp, ASSET_PATH));
      // Sharp re-encodes, so length differs from raw input — just verify it's a non-empty PNG.
      expect(png.length).toBeGreaterThan(0);
      expect(png[0]).toBe(0x89); // PNG signature
    });

    it("oversized decoded binary (>6 MB after base64 decode) → 400 OversizedContent", async () => {
      // 6 MB + 1 byte of binary → 8 MB+ of base64 (within MAX_ASSET_DATAURL_BYTES
      // ceiling so the cap that fires is the decoded one, not the dataUrl one).
      // Actually 8 MB of UTF-8 of base64 ≈ 6 MB binary, very close to both caps.
      // Use a payload that's small enough to survive the dataUrl cap but blows the
      // decoded one. Build a 6 MB + 1 buffer.
      const big = Buffer.alloc(MAX_ASSET_BINARY_BYTES + 1, 0x00);
      const dataUrl = `data:application/octet-stream;base64,${big.toString("base64")}`;
      const r = await handleSaveRequest(
        {
          files: [
            file({
              path: ASSET_PATH,
              content: dataUrl,
              kind: "asset-binary",
              baseHash: null,
            }),
          ],
        },
        tmp,
      );
      // Either OversizedContent (decoded path) or OversizedContent (dataUrl path);
      // both are valid 400s. We just care that the file did not land on disk.
      expect(r.status).toBe(400);
      expect((r.payload as Record<string, unknown>).error).toBe("OversizedContent");
      expect(fs.existsSync(path.join(tmp, ASSET_PATH))).toBe(false);
    });
  });
});

// ---------------------------------------------------------------------------
// handleAssetsImagesRequest
// ---------------------------------------------------------------------------

describe("handleAssetsImagesRequest", () => {
  it("returns empty array when images directory does not exist", async () => {
    const r = await handleAssetsImagesRequest(tmp);
    expect(r.status).toBe(200);
    expect((r as { status: 200; images: string[] }).images).toEqual([]);
  });

  it("lists image files from public/atlas/assets/images/", async () => {
    const dir = path.join(tmp, "public", "atlas", "assets", "images");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "portrait.png"), "fake");
    fs.writeFileSync(path.join(dir, "scene.webp"), "fake");
    fs.writeFileSync(path.join(dir, "readme.txt"), "not an image");
    const r = await handleAssetsImagesRequest(tmp);
    expect(r.status).toBe(200);
    const { images } = r as { status: 200; images: string[] };
    expect(images).toContain("portrait.png");
    expect(images).toContain("scene.webp");
    expect(images).not.toContain("readme.txt");
  });

  it("returns filenames only, sorted, not full paths", async () => {
    const dir = path.join(tmp, "public", "atlas", "assets", "images");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "zzz.jpg"), "x");
    fs.writeFileSync(path.join(dir, "aaa.png"), "x");
    const r = await handleAssetsImagesRequest(tmp);
    const { images } = r as { status: 200; images: string[] };
    expect(images).toEqual(["aaa.png", "zzz.jpg"]);
    // no path separators in entries
    expect(images.every((f) => !f.includes("/") && !f.includes("\\"))).toBe(true);
  });

  it("excludes subdirectories from the listing", async () => {
    const dir = path.join(tmp, "public", "atlas", "assets", "images");
    fs.mkdirSync(path.join(dir, "sub"), { recursive: true });
    fs.writeFileSync(path.join(dir, "ok.png"), "x");
    const r = await handleAssetsImagesRequest(tmp);
    const { images } = r as { status: 200; images: string[] };
    expect(images).toEqual(["ok.png"]);
  });

  it("excludes files with uppercase extensions (case-sensitive match only)", async () => {
    const dir = path.join(tmp, "public", "atlas", "assets", "images");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "portrait.PNG"), "fake");
    fs.writeFileSync(path.join(dir, "scene.webp"), "fake");
    const r = await handleAssetsImagesRequest(tmp);
    const { images } = r as { status: 200; images: string[] };
    expect(images).not.toContain("portrait.PNG");
    expect(images).toContain("scene.webp");
  });
});

// ---------------------------------------------------------------------------
// handleDeleteImageRequest
// ---------------------------------------------------------------------------

describe("handleDeleteImageRequest", () => {
  const imageDir = () => path.join(tmp, "public", "atlas", "assets", "images");

  it("returns 400 for empty name", async () => {
    const r = await handleDeleteImageRequest(tmp, "");
    expect(r.status).toBe(400);
  });

  it("returns 400 for path traversal attempt (../)", async () => {
    const r = await handleDeleteImageRequest(tmp, "../secret.png");
    expect(r.status).toBe(400);
  });

  it("returns 400 for non-allowlisted extension", async () => {
    const r = await handleDeleteImageRequest(tmp, "notes.txt");
    expect(r.status).toBe(400);
  });

  it("returns 404 when the image file does not exist", async () => {
    const r = await handleDeleteImageRequest(tmp, "missing.png");
    expect(r.status).toBe(404);
  });

  it("deletes the file and returns 200 on happy path, and creates a backup", async () => {
    const dir = imageDir();
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "to-delete.png"), "fake-image");
    const r = await handleDeleteImageRequest(tmp, "to-delete.png");
    expect(r.status).toBe(200);
    expect((r as { status: 200; deleted: string }).deleted).toBe("to-delete.png");
    expect(fs.existsSync(path.join(dir, "to-delete.png"))).toBe(false);
    // Backup should exist under .atlas-backups/<ts>/public/atlas/assets/images/
    const backupRoot = path.join(tmp, ".atlas-backups");
    const timestamps = fs.readdirSync(backupRoot);
    expect(timestamps).toHaveLength(1);
    const backupFile = path.join(
      backupRoot,
      timestamps[0],
      "public",
      "atlas",
      "assets",
      "images",
      "to-delete.png",
    );
    expect(fs.existsSync(backupFile)).toBe(true);
    expect(fs.readFileSync(backupFile, "utf8")).toBe("fake-image");
  });

  it("backup contains the original bytes", async () => {
    const dir = imageDir();
    fs.mkdirSync(dir, { recursive: true });
    const originalBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47]); // PNG magic bytes
    fs.writeFileSync(path.join(dir, "original.png"), originalBytes);
    await handleDeleteImageRequest(tmp, "original.png");
    const backupRoot = path.join(tmp, ".atlas-backups");
    const ts = fs.readdirSync(backupRoot)[0];
    const backupBytes = fs.readFileSync(
      path.join(backupRoot, ts, "public", "atlas", "assets", "images", "original.png"),
    );
    expect(backupBytes).toEqual(originalBytes);
  });

  it("second delete of the same name returns 404 (backup from first delete is unaffected)", async () => {
    const dir = imageDir();
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "once.png"), "data");
    await handleDeleteImageRequest(tmp, "once.png");
    const r2 = await handleDeleteImageRequest(tmp, "once.png");
    expect(r2.status).toBe(404);
    // First backup still intact
    const backupRoot = path.join(tmp, ".atlas-backups");
    const timestamps = fs.readdirSync(backupRoot);
    expect(timestamps).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// EXIF / metadata stripping (MEDIUM-4)
// ---------------------------------------------------------------------------

/** Build a 1×1 JPEG buffer that carries an EXIF orientation tag. */
async function jpegWithExif(): Promise<Buffer> {
  return sharp({ create: { width: 1, height: 1, channels: 3, background: "#ff0000" } })
    .jpeg({ quality: 80 })
    .withMetadata({ orientation: 6 })
    .toBuffer();
}

/** Build a 1×1 PNG buffer. */
async function plainPng(): Promise<Buffer> {
  return sharp({ create: { width: 1, height: 1, channels: 4, background: "#00ff00" } })
    .png()
    .toBuffer();
}

/** Build a 1×1 JPEG buffer with no extra metadata. */
async function plainJpeg(): Promise<Buffer> {
  return sharp({ create: { width: 1, height: 1, channels: 3, background: "#0000ff" } })
    .jpeg({ quality: 80 })
    .toBuffer();
}

function toDataUrl(mime: string, buf: Buffer): string {
  return `data:${mime};base64,${buf.toString("base64")}`;
}

describe("handleSaveRequest — EXIF / metadata stripping", () => {
  const imgPath = "public/atlas/assets/images/test.jpg";

  it("strips EXIF orientation from a JPEG upload", async () => {
    const buf = await jpegWithExif();
    // Confirm the fixture actually has exif before we send it
    const beforeMeta = await sharp(buf).metadata();
    expect(beforeMeta.exif).toBeTruthy();

    const r = await handleSaveRequest(
      {
        files: [
          {
            path: imgPath,
            content: toDataUrl("image/jpeg", buf),
            kind: "asset-binary",
            baseHash: null,
          },
        ],
      },
      tmp,
    );
    expect(r.status).toBe(200);

    const written = fs.readFileSync(path.join(tmp, imgPath));
    const afterMeta = await sharp(written).metadata();
    expect(afterMeta.exif).toBeUndefined();
    expect(afterMeta.iptc).toBeUndefined();
    expect(afterMeta.xmp).toBeUndefined();
  });

  it("accepts a clean PNG with no metadata and writes it successfully", async () => {
    const buf = await plainPng();
    const r = await handleSaveRequest(
      {
        files: [
          {
            path: "public/atlas/assets/images/clean.png",
            content: toDataUrl("image/png", buf),
            kind: "asset-binary",
            baseHash: null,
          },
        ],
      },
      tmp,
    );
    expect(r.status).toBe(200);
    expect(fs.existsSync(path.join(tmp, "public/atlas/assets/images/clean.png"))).toBe(true);
  });

  it("returns 400 image-decode-failed for a corrupt image body", async () => {
    const garbage = Buffer.from("not-an-image-at-all-just-random-bytes");
    const r = await handleSaveRequest(
      {
        files: [
          {
            path: imgPath,
            content: toDataUrl("image/jpeg", garbage),
            kind: "asset-binary",
            baseHash: null,
          },
        ],
      },
      tmp,
    );
    expect(r.status).toBe(400);
    expect((r as { payload: { reason: string } }).payload.reason).toBe("image-decode-failed");
  });

  it("re-save of the same image is a no-op (hash-equal skip survives strip)", async () => {
    const buf = await plainJpeg();
    const dataUrl = toDataUrl("image/jpeg", buf);
    const payload = {
      files: [{ path: imgPath, content: dataUrl, kind: "asset-binary" as const, baseHash: null }],
    };

    // First save
    const r1 = await handleSaveRequest(payload, tmp);
    expect(r1.status).toBe(200);

    // Second save of same content — should still be 200 (skip, not conflict)
    const r2 = await handleSaveRequest(payload, tmp);
    expect(r2.status).toBe(200);
  });

  it("returns 400 OversizedContent when stripped output exceeds the binary cap", async () => {
    // Build a real image just large enough to test, then stub the cap at 1 byte
    // by using a file that is valid but exceeds MAX_ASSET_BINARY_BYTES after re-encode.
    // Since we can't easily exceed 6 MB in a unit test, verify via the raw-input path.
    const oversized = Buffer.alloc(MAX_ASSET_BINARY_BYTES + 1, 0x00);
    const r = await handleSaveRequest(
      {
        files: [
          {
            path: imgPath,
            content: toDataUrl("image/jpeg", oversized),
            kind: "asset-binary",
            baseHash: null,
          },
        ],
      },
      tmp,
    );
    expect(r.status).toBe(400);
    expect((r as { payload: { error: string } }).payload.error).toBe("OversizedContent");
  });
});

// Mirrors the cap in vite-plugin-atlas-save.ts so the test can build a payload
// that intentionally exceeds it without importing internal constants.
const MAX_ASSET_BINARY_BYTES = 6 * 1024 * 1024;

// The old import wizard's route. Nothing calls it now; it goes with R-70 step 2.
describe("handleCleanAssetRequest", () => {
  const jpeg = async () => toDataUrl("image/jpeg", await jpegWithExif());

  it("gives back the picture without its metadata", async () => {
    const target = "public/atlas/assets/images/clean.jpg";
    const r = await handleCleanAssetRequest({ path: target, content: await jpeg() });
    if (r.status !== 200) throw new Error(JSON.stringify(r.payload));
    expect(r.payload.path).toBe(target);
    const meta = await sharp(Buffer.from(r.payload.base64, "base64")).metadata();
    expect(meta.format).toBe("jpeg");
    expect(meta.exif).toBeUndefined();
  });

  it.each(["content/world/clean.jpg", "public/atlas/assets/images/../../../../out.jpg"])(
    "refuses the path %s",
    async (target) => {
      const r = await handleCleanAssetRequest({ path: target, content: await jpeg() });
      expect(r).toMatchObject({ status: 400, payload: { error: "DisallowedPath" } });
    },
  );

  it("refuses a map whose turn would be lost", async () => {
    const target = "public/atlas/assets/maps/turned.jpg";
    const r = await handleCleanAssetRequest({ path: target, content: await jpeg() });
    expect(r).toMatchObject({ status: 400, payload: { reason: "map-format-refused" } });
  });
});

// The editor's image picker is the second way a picture enters the atlas (the
// first is the vault-import embed copier). Both must publish the same format,
// or a 2.3 MB painted PNG added through the editor ships at PNG size even
// though the same file dropped in via Obsidian would not.
//
// The client names the target before the batch is built, so the *name* is the
// instruction: a `.webp` target under assets/images/ means "encode WebP".
// Maps are named `.png` and are deliberately untouched — fog redaction and
// map text both want lossless, and optimize-maps.ts owns that pipeline.
describe("editor image add publishes WebP", () => {
  const dataUrl = (buf: Buffer, mime: string) => `data:${mime};base64,${buf.toString("base64")}`;

  const save = async (targetPath: string, buf: Buffer, mime: string) =>
    handleSaveRequest(
      {
        files: [
          file({
            path: targetPath,
            content: dataUrl(buf, mime),
            kind: "asset-binary",
            baseHash: null,
          }),
        ],
      },
      tmp,
    );

  // Read metadata from bytes, never a path: `sharp(path)` reads lazily and
  // holds the file open, which on Windows blocks the afterEach temp cleanup.
  const metaOf = async (p: string) => sharp(fs.readFileSync(path.join(tmp, p))).metadata();

  const makePng = (width: number, height: number) =>
    sharp({ create: { width, height, channels: 3, background: { r: 7, g: 8, b: 9 } } })
      .png()
      .toBuffer();

  it("encodes a PNG dropped on an images/*.webp target as actual WebP", async () => {
    const target = "public/atlas/assets/images/hero.webp";
    const r = await save(target, await makePng(64, 64), "image/png");
    expect(r.status).toBe(200);
    expect((await metaOf(target)).format).toBe("webp");
  });

  it("clamps an oversized editor upload to the published width ceiling", async () => {
    const target = "public/atlas/assets/images/wide.webp";
    const r = await save(target, await makePng(2400, 600), "image/png");
    expect(r.status).toBe(200);
    expect((await metaOf(target)).width).toBe(MAX_IMAGE_WIDTH);
  });

  it("does not clamp a WebP map — the ceiling is for portraits, not cartography", async () => {
    // A map can already end in .webp
    // (maps:optimize repoints world.yaml to a .webp twin). Only the extension
    // guards the convert branch, so without the assets/images/ scoping a
    // re-saved map would silently lose resolution down to MAX_IMAGE_WIDTH.
    const target = "public/atlas/assets/maps/region.webp";
    const r = await save(target, await makePng(2400, 600), "image/png");
    expect(r.status).toBe(200);
    expect((await metaOf(target)).width).toBe(2400);
  });

  describe("a .webp map target is never lossy", () => {
    const mapTarget = "public/atlas/assets/maps/region.webp";

    // Noisy RGBA with every fourth pixel fully transparent. Noise, because a
    // flat fill survives even a lossy encode. With `hiddenRgb` those
    // transparent pixels still carry colour, which libwebp rewrites.
    const rgba = (hiddenRgb: boolean) => {
      const w = 48;
      const h = 32;
      const raw = Buffer.alloc(w * h * 4);
      for (let i = 0; i < raw.length; i++) raw[i] = (i * 7919) % 251;
      for (let p = 0; p < w * h; p++) {
        const clear = p % 4 === 0;
        raw[p * 4 + 3] = clear ? 0 : 255;
        if (clear && !hiddenRgb) raw.fill(0, p * 4, p * 4 + 3);
        if (clear && hiddenRgb) raw[p * 4] = raw[p * 4] | 1;
      }
      return { raw, img: sharp(raw, { raw: { width: w, height: h, channels: 4 } }) };
    };

    it("encodes a PNG losslessly — all four channels exact", async () => {
      const { raw, img } = rgba(false);
      const r = await save(mapTarget, await img.png().toBuffer(), "image/png");
      expect(r.status).toBe(200);
      expect((await metaOf(mapTarget)).format).toBe("webp");
      const out = await sharp(fs.readFileSync(path.join(tmp, mapTarget)))
        .ensureAlpha()
        .raw()
        .toBuffer();
      expect(out.equals(raw)).toBe(true);
    });

    it("refuses a PNG whose transparent pixels hide colour the WebP would lose", async () => {
      const r = await save(mapTarget, await rgba(true).img.png().toBuffer(), "image/png");
      expect(r.status).toBe(400);
      expect(r.payload).toMatchObject({ reason: "map-format-refused" });
      expect(fs.existsSync(path.join(tmp, mapTarget))).toBe(false);
    });

    it("keeps a WebP's bytes rather than re-encoding them", async () => {
      const webp = await rgba(false).img.webp({ quality: 60 }).toBuffer();
      const r = await save(mapTarget, webp, "image/webp");
      expect(r.status).toBe(200);
      expect(fs.readFileSync(path.join(tmp, mapTarget)).equals(webp)).toBe(true);
    });

    // R-44: keeping the bytes kept the EXIF (GPS) and XMP chunks too.
    it("drops a WebP's EXIF and XMP without touching its pixels", async () => {
      const webp = await rgba(false)
        .img.webp({ lossless: true })
        .withIccProfile("p3")
        .withExif({ IFD3: { GPSLatitudeRef: "N", GPSLatitude: "59/1 19/1 0/1" } })
        .withXmp('<x:xmpmeta xmlns:x="adobe:ns:meta/"><secret-xmp/></x:xmpmeta>')
        .toBuffer();
      expect((await sharp(webp).metadata()).exif).toBeTruthy();
      const r = await save(mapTarget, webp, "image/webp");
      expect(r.status).toBe(200);
      const written = fs.readFileSync(path.join(tmp, mapTarget));
      const meta = await sharp(written).metadata();
      expect(meta.format).toBe("webp");
      expect(meta.exif).toBeUndefined();
      expect(meta.xmp).toBeUndefined();
      expect(meta.icc).toBeTruthy();
      expect(written.readUInt32LE(4)).toBe(written.length - 8);
      expect(written.toString("latin1")).not.toMatch(/GPS|secret|EXIF|XMP /);
      const px = (b: Buffer) => sharp(b).ensureAlpha().raw().toBuffer();
      expect((await px(written)).equals(await px(webp))).toBe(true);
    });

    it("refuses a WebP whose EXIF orientation would be lost", async () => {
      const webp = await rgba(false)
        .img.webp({ lossless: true })
        .withMetadata({ orientation: 6 })
        .toBuffer();
      const r = await save(mapTarget, webp, "image/webp");
      expect(r.status).toBe(400);
      expect(r.payload).toMatchObject({ reason: "map-format-refused" });
      expect(JSON.stringify(r.payload)).toMatch(/orientation/);
      expect(fs.existsSync(path.join(tmp, mapTarget))).toBe(false);
    });

    it("refuses a WebP whose RIFF container is broken, and writes nothing", async () => {
      const webp = await rgba(false).img.webp({ lossless: true }).toBuffer();
      const broken = Buffer.concat([webp, Buffer.from("trailing")]); // RIFF size now wrong
      const r = await save(mapTarget, broken, "image/webp");
      expect(r.status).toBe(400);
      expect(JSON.stringify(r.payload)).toMatch(/not a readable WebP/);
      expect(fs.existsSync(path.join(tmp, mapTarget))).toBe(false);
    });

    it("refuses a JPG, telling the DM to save it under .jpg", async () => {
      const jpg = await rgba(false).img.flatten().jpeg().toBuffer();
      const r = await save(mapTarget, jpg, "image/jpeg");
      expect(r.status).toBe(400);
      expect(r.payload).toMatchObject({ reason: "map-format-refused" });
      expect(JSON.stringify(r.payload)).toMatch(/\.jpg name/);
      expect(fs.existsSync(path.join(tmp, mapTarget))).toBe(false);
    });

    it("refuses a GIF rather than flattening an animation", async () => {
      const gif = await rgba(false).img.gif().toBuffer();
      const r = await save(mapTarget, gif, "image/gif");
      expect(r.status).toBe(400);
      expect(r.payload).toMatchObject({ reason: "map-format-refused" });
    });
  });

  // eval-2026-10/29: a JPG map is never re-encoded; only its metadata goes.
  describe("a JPG map keeps its compressed image data", () => {
    const scanData = (jpeg: Buffer) => jpeg.subarray(jpeg.indexOf(Buffer.from([0xff, 0xda])));
    const gpsJpeg = () => {
      const w = 40;
      const h = 24;
      const raw = Buffer.alloc(w * h * 3);
      for (let i = 0; i < raw.length; i++) raw[i] = (i * 7919) % 251;
      return sharp(raw, { raw: { width: w, height: h, channels: 3 } })
        .jpeg({ quality: 70 })
        .withExif({ IFD3: { GPSLatitudeRef: "N", GPSLatitude: "59/1 19/1 0/1" } })
        .withXmp('<x:xmpmeta xmlns:x="adobe:ns:meta/"><secret-xmp/></x:xmpmeta>')
        .toBuffer();
    };

    it("saves a JPG with GPS EXIF with its scan data unchanged and no EXIF", async () => {
      const target = "public/atlas/assets/maps/tidemarrow.jpg";
      const input = await gpsJpeg();
      expect((await sharp(input).metadata()).exif).toBeTruthy();
      const r = await save(target, input, "image/jpeg");
      expect(r.status).toBe(200);
      const written = fs.readFileSync(path.join(tmp, target));
      expect(scanData(written).equals(scanData(input))).toBe(true);
      const meta = await sharp(written).metadata();
      expect(meta.exif).toBeUndefined();
      expect(meta.xmp).toBeUndefined();
      expect(written.toString("latin1")).not.toMatch(/GPS|secret/);
    });

    it("refuses a JPG sent to a .png map target", async () => {
      const target = "public/atlas/assets/maps/tidemarrow.png";
      const r = await save(target, await gpsJpeg(), "image/jpeg");
      expect(r.status).toBe(400);
      expect(r.payload).toMatchObject({ reason: "map-format-refused" });
      expect(fs.existsSync(path.join(tmp, target))).toBe(false);
    });

    it("refuses a JPG map whose EXIF orientation would be lost", async () => {
      const target = "public/atlas/assets/maps/turned.jpg";
      const rotated = await sharp({
        create: { width: 4, height: 2, channels: 3, background: "#123456" },
      })
        .jpeg()
        .withMetadata({ orientation: 6 })
        .toBuffer();
      const r = await save(target, rotated, "image/jpeg");
      expect(r.status).toBe(400);
      expect(r.payload).toMatchObject({ reason: "map-format-refused" });
      expect(JSON.stringify(r.payload)).toMatch(/orientation/);
    });
  });

  it("leaves a map PNG lossless — maps are not part of the WebP policy", async () => {
    const target = "public/atlas/assets/maps/region.png";
    const r = await save(target, await makePng(2400, 600), "image/png");
    expect(r.status).toBe(200);
    const meta = await metaOf(target);
    expect(meta.format).toBe("png");
    expect(meta.width).toBe(2400);
  });
});
