// @vitest-environment jsdom
/**
 * R-49: an import that fails says what failed. Notes saved without their
 * sync map are not an "Import failed"; any other error shows its message's
 * first line only, so a YAML error's source excerpt (which can quote the
 * note) stays out of the toast.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { toast } from "sonner";
import { useMdImportFlow } from "@/atlas/import/useMdImportFlow";
import type { ImportFolderConfig } from "@/atlas/content/schema";
import { createMemoryVaultPort, type MemoryVaultPort } from "../helpers/memoryVaultPort";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), warning: vi.fn(), success: vi.fn() } }));

const importConfig: ImportFolderConfig = { folders: { npc: "npcs" }, defaultFolder: "notes" };
const NOTE = "---\ntitle: Ilse\natlas:\n  type: npc\n---\nA cook.\n";

function setup(port: MemoryVaultPort, onImported = vi.fn()) {
  return renderHook(() =>
    useMdImportFlow({
      worldId: "w",
      importConfig,
      existingById: new Map([["corven", "content/w/npcs/corven.md"]]),
      dmBuildSize: 1,
      onImported,
      port,
    }),
  );
}

const toastTexts = () =>
  [toast.error, toast.warning, toast.success].flatMap((f) =>
    vi.mocked(f).mock.calls.map((c) => JSON.stringify(c)),
  );

describe("useMdImportFlow says what failed (R-49)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("notes saved without their sync map: says the notes were saved, closes and reloads", async () => {
    const p = createMemoryVaultPort({ notes: { "03_Entities/Ilse.md": NOTE } });
    p.saveSyncMap = async () => {
      throw new Error("no DM build");
    };
    const onImported = vi.fn();
    const { result } = setup(p, onImported);
    await act(async () => {
      await result.current.openWithVaultScan("/vault", [], [], "w");
    });
    await act(async () => {
      await result.current.commit();
    });

    expect(p.atlas.has("content/w/npcs/ilse.md")).toBe(true);
    expect(toastTexts().some((t) => t.includes("Import failed"))).toBe(false);
    expect(toast.warning).toHaveBeenCalledWith(
      "Saved 1 note, but not the sync map",
      expect.objectContaining({ description: expect.stringContaining("no DM build") }),
    );
    expect(onImported).toHaveBeenCalledTimes(1);
    expect(result.current.open).toBe(false);
    expect(result.current.rows).toEqual([]);
  });

  it("any other error: its first line only, no source excerpt", async () => {
    const p = createMemoryVaultPort();
    p.writeAtlasFiles = async () => {
      throw new Error(
        "bad indentation of a mapping entry (3:5)\n\n 1 | ---\n 2 | secret: Corven is the king\n",
      );
    };
    const { result } = setup(p);
    act(() => {
      result.current.openWithInputs([{ filename: "Ilse.md", raw: NOTE }]);
    });
    await act(async () => {
      await result.current.commit();
    });

    expect(toast.error).toHaveBeenCalledWith(
      "Import failed: bad indentation of a mapping entry (3:5)",
    );
    expect(toastTexts().some((t) => t.includes("Corven is the king"))).toBe(false);
    expect(result.current.rows).toHaveLength(1);
  });

  it("caps a long message", async () => {
    const p = createMemoryVaultPort();
    p.writeAtlasFiles = async () => {
      throw new Error(`write refused: ${"x".repeat(500)}`);
    };
    const { result } = setup(p);
    act(() => {
      result.current.openWithInputs([{ filename: "Ilse.md", raw: NOTE }]);
    });
    await act(async () => {
      await result.current.commit();
    });

    const [text] = vi.mocked(toast.error).mock.calls[0] as [string];
    expect(text.startsWith("Import failed: write refused: xxx")).toBe(true);
    expect(text.endsWith("…")).toBe(true);
    expect(text.length).toBeLessThanOrEqual("Import failed: ".length + 200);
  });

  it("a thrown non-Error still says the import failed", async () => {
    const p = createMemoryVaultPort();
    p.writeAtlasFiles = async () => {
      throw "boom";
    };
    const { result } = setup(p);
    act(() => {
      result.current.openWithInputs([{ filename: "Ilse.md", raw: NOTE }]);
    });
    await act(async () => {
      await result.current.commit();
    });

    expect(toast.error).toHaveBeenCalledWith("Import failed: boom");
  });

  const STDERR =
    "YAMLException: bad indentation of a mapping entry (4:3)\n\n 3 | atlas:\n 4 |   secret: Corven is the king\n";

  it("a failed rebuild's stderr shows its first line only, with the sync map unsaved", async () => {
    const p = createMemoryVaultPort({ notes: { "03_Entities/Ilse.md": NOTE } });
    p.writeAtlasFiles = async (changes) => {
      for (const c of changes) p.atlas.set(c.path, c.content);
      return { saved: changes.length, rebuilt: false, rebuildError: STDERR };
    };
    p.saveSyncMap = async () => {
      throw new Error("no DM build");
    };
    const { result } = setup(p);
    await act(async () => {
      await result.current.openWithVaultScan("/vault", [], [], "w");
    });
    await act(async () => {
      await result.current.commit();
    });

    expect(toastTexts().some((t) => t.includes("Corven is the king"))).toBe(false);
    const [, opts] = vi.mocked(toast.warning).mock.calls[0] as [string, { description: string }];
    expect(opts.description).toContain("no DM build");
    expect(opts.description).toContain("YAMLException: bad indentation of a mapping entry (4:3)");
    expect(opts.description).toContain("npm run atlas:build");
  });

  it("a failed rebuild after a saved import shows the stderr's first line only", async () => {
    const p = createMemoryVaultPort();
    p.writeAtlasFiles = async (changes) => {
      for (const c of changes) p.atlas.set(c.path, c.content);
      return { saved: changes.length, rebuilt: false, rebuildError: STDERR };
    };
    const { result } = setup(p);
    act(() => {
      result.current.openWithInputs([{ filename: "Ilse.md", raw: NOTE }]);
    });
    await act(async () => {
      await result.current.commit();
    });

    expect(toastTexts().some((t) => t.includes("Corven is the king"))).toBe(false);
    expect(toast.warning).toHaveBeenCalledWith(
      "Imported 1 file but atlas rebuild failed",
      expect.objectContaining({
        description: "YAMLException: bad indentation of a mapping entry (4:3)",
      }),
    );
  });

  it("a reload that fails after notes saved without their map says so, and commit resolves", async () => {
    const p = createMemoryVaultPort({ notes: { "03_Entities/Ilse.md": NOTE } });
    p.saveSyncMap = async () => {
      throw new Error("no DM build");
    };
    const onImported = vi.fn(async () => {
      throw new Error("canon reload failed\nstack line");
    });
    const { result } = setup(p, onImported);
    await act(async () => {
      await result.current.openWithVaultScan("/vault", [], [], "w");
    });
    await act(async () => {
      await expect(result.current.commit()).resolves.toBeUndefined();
    });

    expect(toast.error).toHaveBeenCalledWith("Reload failed: canon reload failed");
    expect(result.current.isImporting).toBe(false);
  });

  it("a reload that fails after a clean import is no 'Import failed' (R-51)", async () => {
    const p = createMemoryVaultPort();
    const onImported = vi.fn(async () => {
      throw new Error("canon reload failed\nstack line");
    });
    const { result } = setup(p, onImported);
    act(() => {
      result.current.openWithInputs([{ filename: "Ilse.md", raw: NOTE }]);
    });
    await act(async () => {
      await expect(result.current.commit()).resolves.toBeUndefined();
    });

    expect(p.atlas.has("content/w/npcs/ilse.md")).toBe(true);
    expect(toastTexts().some((t) => t.includes("Import failed"))).toBe(false);
    expect(toast.success).toHaveBeenCalledWith(
      "Imported 1 note and rebuilt the atlas",
      expect.anything(),
    );
    expect(toast.error).toHaveBeenCalledWith("Reload failed: canon reload failed");
    expect(result.current.open).toBe(false);
    expect(result.current.isImporting).toBe(false);
  });
});
