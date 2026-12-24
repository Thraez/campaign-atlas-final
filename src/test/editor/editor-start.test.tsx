/** Starting an atlas in the editor: the screen on the real routes, over a temporary folder. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import EditorPage from "@/editor/EditorPage";
import { linkDir } from "../helpers/links";
import { DEV_EDITOR_V2_PATHS as P } from "../../../scripts/atlas/devRoutes";
import { keepVersion } from "../../../scripts/atlas/editor-history/versions";
import { EDITOR_V2_ROUTES } from "../../../scripts/atlas/editor-routes";
import { readEditorConfig } from "../../../scripts/atlas/editor-routes/contentRoot";
import { startRoute } from "../../../scripts/atlas/editor-routes/start";

vi.mock("@/atlas/canvas/AtlasCanvas", () => ({ AtlasCanvas: () => null }));

let root: string;
const at = (rel: string) => path.join(root, "content", rel);
const put = (rel: string, text: string) => {
  fs.mkdirSync(path.dirname(at(rel)), { recursive: true });
  fs.writeFileSync(at(rel), text);
};
const setRoot = (contentRoot: string) =>
  fs.writeFileSync(
    path.join(root, "atlas.config.json"),
    JSON.stringify({ contentRoot, include: ["**/*.md"], exclude: [] }),
  );

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "editor-start-")));
  setRoot("content");
  vi.stubGlobal("fetch", async (href: string, init?: RequestInit) => {
    const url = new URL(href, "http://localhost");
    const method = init?.method ?? "GET";
    const route = EDITOR_V2_ROUTES.find((r) => r.method === method && r.path === url.pathname)!;
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    const reply = await route.handle({ root, url, body } as never);
    if (!("json" in reply)) throw new Error("not a JSON reply");
    return Response.json(reply.json, { status: reply.status });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  fs.rmSync(root, { recursive: true, force: true });
});

const post = async (body: unknown) => {
  const r = await startRoute.handle({ root, url: new URL("http://localhost"), body } as never);
  return r as { status: number; json: { error?: string; detail?: string } };
};
const nameAndStart = async (name: string) => {
  const box = await screen.findByLabelText("Name of your campaign");
  fireEvent.change(box, { target: { value: name } });
  fireEvent.click(screen.getByRole("button", { name: "Start" }));
};

it("an empty folder opens the start screen, and starting lands in the editor", async () => {
  render(<EditorPage />);
  await screen.findByRole("heading", { name: "Start your atlas" });
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Start" }).disabled).toBe(true);
  await nameAndStart("Friday Table");
  await screen.findByRole("navigation", { name: "Tasks" });
  expect(fs.readFileSync(at("_atlas/campaigns/main.yaml"), "utf8")).toContain("Friday Table");
});

it("shows a refusal and keeps what was typed", async () => {
  render(<EditorPage />);
  await nameAndStart("%%secret%%");
  expect((await screen.findByRole("alert")).textContent).toContain("This name can't be used.");
  expect(screen.getByLabelText<HTMLInputElement>("Name of your campaign").value).toBe("%%secret%%");
  put("_atlas/atlas.yaml", "came in the meantime");
  await nameAndStart("Friday");
  await waitFor(() =>
    expect(screen.getByRole("alert").textContent).toContain("There is already an atlas here."),
  );
  expect(fs.readdirSync(at("_atlas"))).toEqual(["atlas.yaml"]);
});

it("a folder with other files says what is in it, and offers no start", async () => {
  // Live content without an atlas belongs to the old editor: the new one reads the test world.
  put("vale/a.md", "x");
  put("maps/b.png", "x");
  fs.renameSync(path.join(root, "atlas.config.json"), path.join(root, "atlas.next.config.json"));
  render(<EditorPage />);
  await screen.findByText(/^The folder "content" has files in it, .* It holds maps and vale\./);
  expect(screen.queryByLabelText("Name of your campaign")).toBeNull();
});

it("the route takes the build lock and never writes over or outside the folder", async () => {
  expect(startRoute).toMatchObject({ method: "POST", path: P.start, takesBuildLock: true });
  expect(startRoute.body!.maxBytes).toBeLessThanOrEqual(4096);
  expect((await post(null)).status).toBe(400);
  expect((await post({ name: 7 })).status).toBe(400);
  expect((await post({ name: " " })).status).toBe(422);

  expect((await post({ name: "First" })).status).toBe(200);
  const before = fs.readFileSync(at("_atlas/campaigns/main.yaml"), "utf8");
  expect(await post({ name: "Second" })).toMatchObject({
    status: 409,
    json: { error: "AtlasExists" },
  });
  expect(fs.readFileSync(at("_atlas/campaigns/main.yaml"), "utf8")).toBe(before);

  setRoot("../outside");
  expect(await post({ name: "A" })).toMatchObject({ status: 409, json: { error: "NoConfig" } });
  expect(fs.existsSync(path.resolve(root, "../outside"))).toBe(false);
});

it("refuses a folder whose _atlas is a link to somewhere else", async () => {
  const elsewhere = path.join(root, "elsewhere");
  fs.mkdirSync(elsewhere);
  fs.mkdirSync(at(""));
  linkDir(elsewhere, at("_atlas"));
  fs.renameSync(path.join(root, "atlas.config.json"), path.join(root, "atlas.next.config.json"));
  expect(await post({ name: "A" })).toMatchObject({ status: 409, json: { error: "FolderInUse" } });
  expect(fs.readdirSync(elsewhere)).toEqual([]);
});

describe("files that can't be read (R-97)", () => {
  const MAIN = "_atlas/campaigns/main.yaml";
  const NOTE = "---\ntitle: Mill\n---\nOld.\n";
  /** An atlas with a kept version, and then `now` on disk. */
  const atlasThen = async (now: () => void) => {
    await post({ name: "Friday Table" });
    put("main/places/mill.md", NOTE);
    await keepVersion(root, readEditorConfig(root));
    now();
    render(<EditorPage />);
  };

  it("names the file and why, and puts the kept version back when asked", async () => {
    let good = "";
    await atlasThen(() => {
      good = fs.readFileSync(at(MAIN), "utf8");
      put(MAIN, "");
    });
    const files = await screen.findByRole("list", { name: "Files that can't be read" });
    expect(files.textContent).toBe(`${MAIN}The file is empty.`);
    expect(fs.readFileSync(at(MAIN), "utf8")).toBe("");
    fireEvent.click(await screen.findByRole("button", { name: "Put back" }));
    await screen.findByRole("navigation", { name: "Tasks" });
    expect(fs.readFileSync(at(MAIN), "utf8")).toBe(good);
  });

  it("an atlas that is gone never looks like a first start, unless the DM asks", async () => {
    await atlasThen(() => fs.rmSync(at(""), { recursive: true }));
    await screen.findByText(/Your atlas isn't in the folder "content" any more/);
    expect(screen.queryByLabelText("Name of your campaign")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Start a new, empty atlas instead" }));
    await nameAndStart("Again");
    await screen.findByRole("navigation", { name: "Tasks" });
  });

  it("a note that can't be read is named above the map, and the rest opens", async () => {
    await atlasThen(() => put("main/places/mill.md", `${NOTE}<<<<<<< HEAD\n`));
    const bar = await screen.findByRole("region", { name: "Notes that can't be read" });
    expect(bar.textContent).toMatch(/main\/places\/mill\.md.* Line 5: /);
  });
});
