/** R-73 on the editor's page: the keys, links to a panel, and what Publish and Fog show. */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Toaster } from "@/components/ui/sonner";
import EditorPage from "@/editor/EditorPage";
import { publishedText } from "@/editor/model/fogPublished";
import { stillFound } from "@/editor/model/stillFound";
import { campaignVerdicts } from "@/editor/model/verdicts";
import { panelFromLink } from "@/editor/shell/panelLink";
import { TEST_NOTES, testSet } from "../helpers/editorSet";

vi.mock("@/atlas/canvas/AtlasCanvas", () => ({ AtlasCanvas: () => null }));

const WORLD = "quessaly/_atlas/world.yaml";
const NOTE = "quessaly/lore/loose.md";
const FILES = [
  "_atlas/atlas.yaml",
  "_atlas/campaigns/main.yaml",
  "_atlas/campaigns/sandbox.yaml",
  WORLD,
  "skerrow/_atlas/world.yaml",
];
const disk = (p: string) => fs.readFileSync(path.join("content-next", p), "utf8");
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const LOOSE = {
  ...TEST_NOTES[0],
  id: "loose",
  title: "Loose Page",
  path: NOTE,
  visibility: "dm" as const,
  secret: true,
};
const noteText = (visibility: string) =>
  `---\ntitle: Loose Page\natlas:\n  id: loose\n  visibility: ${visibility}\n---\nWords.\n`;

let writes: { path: string; text: string }[][];
let synced: boolean;

beforeEach(() => {
  writes = [];
  synced = false;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const u = new URL(url, "http://localhost");
    if (u.pathname.endsWith("/source")) {
      return Response.json({
        hosting: "public",
        testWorld: true,
        folders: [],
        files: FILES.map((p) => ({ path: p, text: disk(p), hash: hash(disk(p)) })),
      });
    }
    if (u.pathname.endsWith("/notes"))
      return Response.json({ notes: [...TEST_NOTES, { ...LOOSE, synced }] });
    if (u.pathname.endsWith("/note")) {
      return Response.json({ path: NOTE, text: noteText("dm"), hash: "h" });
    }
    if (u.pathname.endsWith("/write")) {
      const { files } = JSON.parse(String(init!.body));
      writes.push(files);
      return Response.json({
        files: files.map((f: { path: string; text: string }) => ({
          path: f.path,
          hash: hash(f.text),
        })),
      });
    }
    if (u.pathname.endsWith("/history")) return Response.json({ versions: [] });
    return Response.json({ images: [], audio: [], unusableAudio: [], sizes: {} });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

async function open(search = "") {
  window.history.replaceState(null, "", `/atlas/edit${search}`);
  render(
    <>
      <EditorPage />
      <Toaster />
    </>,
  );
  await screen.findByRole("navigation", { name: "Tasks" });
}
const panel = (name: string | RegExp) => screen.findByRole("region", { name });
const press = (key: string, more: object = {}) =>
  fireEvent.keyDown(document.activeElement ?? window, { key, ...more });

describe("keys", () => {
  it("Ctrl+Y does again what Ctrl+Z undid, and leaves text to its field", async () => {
    await open("?panel=world&world=quessaly");
    const name = within(await panel("World: Quessaly")).getByLabelText("Name");
    fireEvent.change(name, { target: { value: "Quessalia" } });
    fireEvent.blur(name);
    await panel("World: Quessalia");
    press("z", { ctrlKey: true });
    await panel("World: Quessaly");
    press("y", { ctrlKey: true });
    await panel("World: Quessalia");
    press("z", { ctrlKey: true });
    const field = within(await panel("World: Quessaly")).getByLabelText("Name");
    field.focus();
    expect(press("y", { ctrlKey: true })).toBe(true);
    await panel("World: Quessaly");
  });

  it("Ctrl+S saves what is being typed, says so, and never opens the browser's window", async () => {
    await open("?panel=world&world=quessaly");
    const name = within(await panel("World: Quessaly")).getByLabelText("Name");
    name.focus();
    fireEvent.change(name, { target: { value: "Quessalia" } });
    // False: the browser's own answer is stopped.
    expect(press("s", { ctrlKey: true })).toBe(false);
    await screen.findByText("Saved.");
    expect(writes).toHaveLength(1);
    expect(writes[0][0].text).toContain("Quessalia");
    expect(document.activeElement).toHaveValue("Quessalia");
  });

  it("the question mark lists the keys, but not while typing", async () => {
    await open("?panel=world&world=quessaly");
    const name = within(await panel("World: Quessaly")).getByLabelText("Name");
    name.focus();
    press("?");
    await panel("World: Quessaly");
    name.blur();
    press("?");
    const help = await panel("Keys and help");
    within(help).getByText("Do it again");
    within(help).getByText(/not the test world/);
    expect(screen.getByText("Test world")).toBeInTheDocument();
  });
});

describe("a link to a panel", () => {
  it("opens the calendar of the world it names", async () => {
    await open("?panel=calendar&world=quessaly");
    await panel("World: Quessaly");
    expect(document.activeElement).toBe(screen.getByLabelText("What years are counted from"));
  });

  it("never picks a world itself, and ignores what it doesn't know", () => {
    const set = testSet();
    expect(panelFromLink("?panel=calendar", set)).toEqual({ kind: "task", task: "tree" });
    expect(panelFromLink("?panel=keys&world=nowhere", set)).toEqual({ kind: "task", task: "tree" });
    const one = { ...set, atlas: { ...set.atlas, worlds: ["skerrow"] } };
    expect(panelFromLink("?panel=calendar", one)).toEqual({
      kind: "world",
      world: "skerrow",
      at: "calendar",
    });
    expect(panelFromLink("?panel=sync", set)).toEqual({ kind: "task", task: "sync" });
    // Publish starts a check: only a button does that.
    for (const q of ["", "?panel=publish", "?panel=__proto__"]) {
      expect(panelFromLink(q, set)).toBeNull();
    }
  });
});

it("Saved, and an old link to the saved copies, open Earlier versions", async () => {
  await open();
  fireEvent.click(await screen.findByRole("button", { name: "Saved" }));
  await panel("Earlier versions");
  expect(panelFromLink("?panel=copies", testSet())).toEqual({ kind: "task", task: "history" });
});

it("Publish opens a note that has no pin", async () => {
  await open();
  const real = globalThis.fetch;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const finding = { message: "Loose Page is odd.", target: { kind: "note", note: LOOSE.id } };
    if (/publish-check|\/job\?/.test(url)) {
      const job = { kind: "check", state: "failed", steps: [], findings: [finding] };
      return Response.json({ job });
    }
    return real(url, init);
  });
  fireEvent.click(screen.getByRole("button", { name: "Publish" }));
  const show = await screen.findByRole("button", { name: "Show in editor" });
  await act(async () => void fireEvent.click(show));
  await panel("Loose Page");
});

describe("notes of a hidden place", () => {
  it("are named only when their last pin goes and these players get the note", () => {
    const set = testSet();
    const main = campaignVerdicts(set, TEST_NOTES, "main");
    const pins = set.worlds.get("quessaly")!.maps.find((m) => m.id === "oskmark")!.pins!;
    const all = pins.map((_, i) => i);
    const ids = stillFound(set, "oskmark", all, [main]);
    expect(ids).toContain("mossbeck-well");
    // Another pin of it elsewhere that players see: the place isn't hidden at all.
    const twice = structuredClone(set.worlds.get("quessaly")!);
    twice.maps
      .find((m) => m.id === "quessaly-world")!
      .pins!.push({ note: "mossbeck-well", x: 1, y: 1, visibility: "player" });
    const next = { ...set, worlds: new Map([...set.worlds, ["quessaly", twice]]) };
    const seen = campaignVerdicts(next, TEST_NOTES, "main");
    expect(stillFound(next, "oskmark", all, [seen])).not.toContain("mossbeck-well");
    const secret = TEST_NOTES.map((n) =>
      n.id === "mossbeck-well" ? { ...n, visibility: "dm" as const, secret: true } : n,
    );
    const hidden = campaignVerdicts(set, secret, "main");
    expect(stillFound(set, "oskmark", all, [hidden])).not.toContain("mossbeck-well");
    expect(stillFound(set, "oskmark", all, [])).toEqual([]);
  });
});

describe("since when the fog is published", () => {
  const sandbox = testSet().campaigns.get("sandbox")!;
  const text = disk("_atlas/campaigns/sandbox.yaml");
  const at = "2026-11-02T10:00:00Z";

  it("says whether this map is as players have it", () => {
    const say = (c = sandbox, isPublic = true) =>
      publishedText({ known: true, at, text }, c, "oskmark", isPublic);
    expect(say()).toMatch(/^Published as it is here\. .*2026/);
    const fog = sandbox.maps.oskmark;
    const more = { ...sandbox, maps: { ...sandbox.maps, oskmark: { ...fog, featherPx: 9 } } };
    expect(say(more)).toMatch(/^Your changes to this map aren't published yet/);
    expect(say(sandbox, false)).toMatch(/when you send their site/);
    // The order of the keys is no change.
    const turned = Object.fromEntries(Object.entries(fog).reverse()) as typeof fog;
    expect(say({ ...sandbox, maps: { ...sandbox.maps, oskmark: turned } })).toMatch(/as it is/);
  });

  it("doesn't take an old atlas's campaign with the same id for this one", () => {
    const say = (c: typeof sandbox) => publishedText({ known: true, at, text }, c, "oskmark", true);
    const maps = { harbour: sandbox.maps.oskmark };
    expect(say({ ...sandbox, name: "Friday", maps })).toBe("This campaign was never published.");
    expect(say({ ...sandbox, name: "Friday", maps: {} })).toBe(
      "This campaign was never published.",
    );
    // Only renamed, or only with other maps: still the same campaign.
    expect(say({ ...sandbox, name: "Friday" })).toMatch(/^Published as it is here/);
    expect(say({ ...sandbox, maps })).toMatch(/aren't published yet\. .*2026/);
  });

  it("says nothing it can't know", () => {
    const say = (r: Parameters<typeof publishedText>[0]) =>
      publishedText(r, sandbox, "oskmark", true);
    expect(say({ known: false })).toBeNull();
    expect(say({ known: true, at, text: "maps: [" })).toBeNull();
    expect(say({ known: true, at: null, text: null })).toBe("This campaign was never published.");
  });
});
