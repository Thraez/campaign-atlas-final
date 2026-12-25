/**
 * Tests for the "unreadable file/dir" paths in the text secret scanners
 * (check-no-secrets, check-derived-secrets).
 *
 * Two contracts are pinned:
 *   1. A genuine OS-level I/O error (permission, race) STOPS the scan (R-103):
 *      what can't be read is never called clean.
 *   2. Undecodable bytes do NOT make a file "unreadable": Node's utf8 read
 *      substitutes U+FFFD rather than throwing, so a planted secret in a file
 *      with junk bytes is still detected. (So junk bytes
 *      never stop a scan.)
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { scanFile, DM_CONTENT_SENTINELS } from "../../scripts/check-no-secrets";
import { scanArtifactForSecrets } from "../../scripts/check-derived-secrets";
import { type SecretEntry } from "../../scripts/atlas/secretSearch";

const SENTINEL = DM_CONTENT_SENTINELS[0];

function mkTmp(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "scanner-unreadable-"));
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("check-no-secrets scanFile — unreadable file", () => {
  it("stops when the read throws", () => {
    vi.spyOn(fs, "readFileSync").mockImplementationOnce(() => {
      throw new Error("EACCES: permission denied");
    });
    expect(() => scanFile("blocked.txt")).toThrow(/EACCES/);
  });

  it("still detects a sentinel in a file with undecodable leading bytes", () => {
    const dir = mkTmp();
    try {
      const file = path.join(dir, "junk.txt");
      // 0xFF 0xFE 0x00 are invalid UTF-8; utf8 read yields U+FFFD, not a throw.
      fs.writeFileSync(
        file,
        Buffer.concat([Buffer.from([0xff, 0xfe, 0x00]), Buffer.from(SENTINEL)]),
      );

      const hits = scanFile(file);

      expect(hits.some((h) => h.pattern === SENTINEL)).toBe(true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("check-derived-secrets scanArtifactForSecrets — unreadable file", () => {
  const secret: SecretEntry = { name: "Drowned-Shrine-Cabal", source: "test.md", field: "title" };

  it("stops when one file read throws", () => {
    const dir = mkTmp();
    try {
      fs.writeFileSync(path.join(dir, "page.txt"), "nothing here");
      vi.spyOn(fs, "readFileSync").mockImplementationOnce(() => {
        throw new Error("EBUSY: resource busy");
      });
      expect(() => scanArtifactForSecrets(dir, [secret])).toThrow(/EBUSY/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("still detects a secret in a file with undecodable bytes", () => {
    const dir = mkTmp();
    try {
      fs.writeFileSync(
        path.join(dir, "leak.txt"),
        Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(`leaked: ${secret.name}`)]),
      );

      const result = scanArtifactForSecrets(dir, [secret]);

      expect(result.hits.some((h) => h.match.name === secret.name)).toBe(true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
