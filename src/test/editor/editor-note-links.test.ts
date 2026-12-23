// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { dmHtml, linkIndex, linkProblems, playerHtml } from "@/editor/model/noteLinks";
import { noteEntry } from "@/atlas/content/noteSource";
import { readNote } from "@/atlas/content/readNote";
import { editorNote } from "@/test/helpers/editorNote";

const RAW = `---
title: Inn
visibility: player
---
See [[Harbour]], [[Old Name]] and [[Nowhere]]. %%The [[Vault]] is below.%%

![[inn.png|The inn]]
`;
const PATH = "quessaly/places/inn.md";
const inn = { ...noteEntry(readNote(RAW, PATH), PATH, false), hash: "" };
const harbour = editorNote({ id: "harbour", title: "Harbour", visibility: "dm" });
const renamed = editorNote({ id: "renamed", title: "New Name", aliases: ["Old Name"] });
const vault = editorNote({ id: "vault", title: "Vault", visibility: "dm" });
const notes = [inn, harbour, renamed, vault];
const index = linkIndex(notes);

describe("links", () => {
  it("follow titles and other names, and are listed at the other end", () => {
    expect(index.idOf("Old Name")).toBe("renamed");
    expect(index.idOf("Nowhere")).toBeUndefined();
    expect(index.into("harbour").map((n) => n.id)).toEqual(["inn"]);
    expect(index.into("vault").map((n) => n.id)).toEqual(["inn"]);
  });

  it("are a problem when players of a campaign can't follow them, or nobody can", () => {
    const seen = (c: string, id: string) => id === "inn" || (c === "main" && id !== "vault");
    // The vault is only named in a DM part, which players never get.
    expect(
      linkProblems(inn, notes, index, ["main", "sandbox"], seen).map((p) => [
        p.target,
        p.campaigns,
      ]),
    ).toEqual([
      ["Harbour", ["sandbox"]],
      ["Old Name", ["sandbox"]],
      ["Nowhere", []],
    ]);
  });
});

describe("the preview", () => {
  it("shows the DM everything", () => {
    expect(dmHtml(inn, RAW)).toContain("is below");
  });

  it("shows players no DM part and no hidden name", () => {
    const html = playerHtml(inn, RAW, notes, (n) => n.secret);
    expect(html).toContain("Old Name");
    expect(html).not.toMatch(/Harbour|Vault|below/);
  });

  it("takes pictures from the dev server", () => {
    for (const html of [dmHtml(inn, RAW), playerHtml(inn, RAW, notes, (n) => n.secret)]) {
      const src = /<img[^>]* src="([^"]*)"/.exec(html)?.[1];
      expect(src).toContain("/__atlas/");
      expect(decodeURIComponent(src!)).toContain("quessaly/_atlas/images/inn.png");
    }
  });
});
