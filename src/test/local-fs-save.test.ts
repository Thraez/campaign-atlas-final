import { describe, it, expect } from "vitest";
import { hashContent } from "@/atlas/save/localFsSave";

describe("hashContent", () => {
  it("returns a stable sha256:<hex> prefix", async () => {
    const h = await hashContent("hello");
    expect(h).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it("differs for different content", async () => {
    const a = await hashContent("hello");
    const b = await hashContent("world");
    expect(a).not.toBe(b);
  });
});
