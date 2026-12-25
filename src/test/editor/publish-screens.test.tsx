/** The two screens of E11 and E12, on a server played by `fakeApi`. */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import type { JobApi } from "@/editor/publish/api";
import { PreviewScreen } from "@/editor/publish/PreviewScreen";
import { PublishScreen } from "@/editor/publish/PublishScreen";
import { selectionFor } from "@/editor/publish/selection";
import type { Finding, Job, JobKind } from "@/editor/publish/types";

afterEach(cleanup);

const job = (kind: JobKind, over: Partial<Job> = {}): Job => ({
  kind,
  state: "running",
  steps: [{ label: "Safety checks", state: "running", detail: "2 of 16" }],
  findings: [],
  ...over,
});
const finding: Finding = {
  message: "The name of something hidden would reach players.",
  campaign: "Lantern Road",
  file: "content-next/a/b.md",
  line: 7,
  target: { kind: "note", note: "b" },
};

/** `ends`: what each kind of job turns into at the first question. */
function fakeApi(ends: Partial<Record<JobKind, Job>>, running: Job | null = null) {
  const calls: string[] = [];
  let started = false;
  const api: JobApi = {
    start: vi.fn(async (kind: JobKind, campaign?: string) => {
      calls.push(`start ${kind}${campaign ? ` ${campaign}` : ""}`);
      started = true;
      return job(kind);
    }),
    latest: vi.fn(async (kind: JobKind) => (started || running ? (ends[kind] ?? job(kind)) : null)),
    stop: vi.fn(async (kind: JobKind) => void calls.push(`stop ${kind}`)),
    report: vi.fn(async () => null as Job | null),
  };
  if (running) {
    const after = api.latest;
    let first = true;
    api.latest = async (k: JobKind) => (first ? ((first = false), running) : after(k));
  }
  return { api, calls };
}
const props = () => ({
  save: vi.fn(async (): Promise<string | null> => null),
  canShow: vi.fn(() => true),
  onShow: vi.fn(),
  onBack: vi.fn(),
  onHideNote: vi.fn(() => true),
  onRemoveVault: vi.fn(async (): Promise<string | null> => null),
});
const TWO = [
  { id: "main", name: "Lantern Road" },
  { id: "sandbox", name: "Sandbox" },
];
const HOSTED = { hosting: "public" as const, campaigns: TWO };
const button = (name: string | RegExp) => screen.getByRole("button", { name });

const DONE = job("preview", {
  state: "done",
  steps: [],
  preview: {
    url: "http://127.0.0.1:5000/atlas",
    campaign: "main",
    name: "Lantern Road",
    builtAt: "2026-12-23T12:04:00Z",
    scans: 16,
  },
});

describe("notes from the vault in a public atlas", () => {
  it("are one box with their names and one button that removes them, then checks again", async () => {
    const p = props();
    const vaultNotes = [
      { path: "quessaly/lore/a.md", title: "Quill Shilling" },
      { path: "quessaly/lore/b.md", title: "The Salt Compact" },
    ];
    const message = "2 notes came from your vault, and this atlas is public.";
    const check = { warnings: [], tips: [], passed: [], campaigns: null };
    const { api, calls } = fakeApi({
      check: job("check", { state: "failed", findings: [{ message, vaultNotes }], check }),
    });
    render(<PublishScreen {...HOSTED} api={api} {...p} />);
    expect(await screen.findByText("Quill Shilling")).toBeInTheDocument();
    // There is nothing under it yet.
    expect(screen.queryByRole("heading", { name: "What changes for players" })).toBeNull();
    fireEvent.click(button("Remove 2 synced notes"));
    fireEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", { name: /^Remove/ }),
    );
    await waitFor(() => expect(calls).toEqual(["start check", "start check"]));
    expect(p.onRemoveVault).toHaveBeenCalledWith(new Set(vaultNotes.map((n) => n.path)));
  });
});

describe("Preview as players", () => {
  it("saves, builds the chosen campaign and shows it in a frame, with a banner", async () => {
    const p = props();
    const { api, calls } = fakeApi({ preview: DONE });
    render(<PreviewScreen campaigns={TWO} campaign="main" api={api} {...p} />);
    await screen.findByText("2 of 16");
    expect(p.save).toHaveBeenCalledOnce();
    expect(calls).toEqual(["stop preview", "start preview main"]);
    const frame = await screen.findByTitle("The atlas as Lantern Road sees it");
    expect(frame).toHaveAttribute("src", DONE.preview!.url);
    expect(frame.getAttribute("sandbox")).not.toContain("top-navigation");
    expect(screen.getByRole("heading", { name: "What Lantern Road sees" })).toBeInTheDocument();
    expect(screen.getByText(/^Built .* Every safety check passed\.$/)).toBeInTheDocument();
    fireEvent.click(button("Back to editing"));
    expect(p.onBack).toHaveBeenCalledOnce();
    expect(calls.at(-1)).toBe("stop preview");
  });

  it("opens on the map being worked on, when those players get it (R-93)", async () => {
    const open = async (gets: boolean) => {
      const { api } = fakeApi({ preview: DONE });
      const map = { id: "oskmark", name: "Oskmark" };
      render(
        <PreviewScreen
          campaigns={TWO}
          campaign="main"
          map={map}
          getsMap={() => gets}
          api={api}
          {...props()}
        />,
      );
      return (await screen.findByTitle(/^The atlas as/)).getAttribute("src");
    };
    expect(await open(true)).toBe(`${DONE.preview!.url}?map=oskmark`);
    expect(screen.queryByText(/don't get Oskmark/)).toBeNull();
    cleanup();
    // The address must not name it to them either.
    expect(await open(false)).toBe(DONE.preview!.url);
    screen.getByText(/These players don't get Oskmark, so it opens at the start/);
  });

  it("asks which campaign when none is chosen", async () => {
    const { api, calls } = fakeApi({});
    // As the editor's: there is no verdict for nobody. It crashed the whole editor (R-96).
    const getsMap = (c: string) => {
      if (!c) throw new Error("no campaign");
      return true;
    };
    const map = { id: "oskmark", name: "Oskmark" };
    render(
      <PreviewScreen
        campaigns={TWO}
        campaign=""
        map={map}
        getsMap={getsMap}
        api={api}
        {...props()}
      />,
    );
    expect(calls).toEqual([]);
    fireEvent.click(button("Sandbox"));
    await waitFor(() => expect(calls).toContain("start preview sandbox"));
  });

  it("builds nothing when the last change can't be saved", async () => {
    const { api, calls } = fakeApi({});
    const p = props();
    p.save.mockResolvedValue("Not saved.");
    render(<PreviewScreen campaigns={TWO} campaign="main" api={api} {...p} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Not saved.");
    expect(calls).toEqual([]);
  });

  it("shows no frame when a check fails, but what is wrong and where", async () => {
    const failed = job("preview", { state: "failed", findings: [finding] });
    const p = props();
    const { api } = fakeApi({ preview: failed });
    render(<PreviewScreen campaigns={TWO} campaign="main" api={api} {...p} />);
    expect(await screen.findByText("content-next/a/b.md, line 7")).toBeInTheDocument();
    expect(document.querySelector("iframe")).toBeNull();
    fireEvent.click(button("Show in editor"));
    expect(p.onShow).toHaveBeenCalledWith(finding.target);
  });
});

const GREEN = job("check", {
  state: "done",
  steps: [{ label: "Safety checks", state: "done" }],
  check: {
    warnings: [{ message: "Saltmeadow has no scale.", target: { kind: "map", mapId: "s" } }],
    tips: [{ message: "The Inn has no summary.", target: { kind: "note", note: "b" } }],
    passed: [{ what: "No DM-only picture", campaigns: ["Lantern Road", "Sandbox"] }],
    campaigns: [
      {
        id: "main",
        name: "Lantern Road",
        isNew: false,
        changes: [{ what: "pin", how: "new", name: "The Inn", on: "Oskmark" }],
        gets: { notes: 12, maps: 3, pins: 1 },
      },
      {
        id: "sandbox",
        name: "Sandbox",
        isNew: false,
        changes: [],
        gets: { notes: 1, maps: 1, pins: 0 },
      },
    ],
  },
});
const SEND = "Send to GitHub";

describe("Publish", () => {
  it("checks first, and sends only on the DM's click once all is green", async () => {
    const pushed = job("push", {
      state: "done",
      push: {
        branch: "publish/x",
        sent: true,
        compareUrl: "https://github.com/o/r/compare/x",
        sendUrl: "https://github.com/o/r/actions/x",
      },
    });
    const { api, calls } = fakeApi({ check: GREEN, push: pushed });
    render(<PublishScreen {...HOSTED} api={api} {...props()} />);
    await screen.findByText("2 of 16");
    expect(button(SEND)).toBeDisabled();
    await screen.findByText("Every check passed.");
    expect(calls).toEqual(["start check"]);
    const changes = screen.getByRole("region", { name: "What changes for players" });
    expect(changes).toHaveTextContent("New pin: The Inn on Oskmark");
    expect(changes).toHaveTextContent("Sandbox Nothing changes.");
    expect(
      within(screen.getByRole("region", { name: "Worth a look" })).getByText(/no scale/),
    ).toBeInTheDocument();
    fireEvent.click(button(SEND));
    await waitFor(() => expect(button("Back to editing")).toBeDisabled());
    expect(await screen.findByRole("link")).toHaveAttribute(
      "href",
      "https://github.com/o/r/compare/x",
    );
    expect(calls).toEqual(["start check", "start push"]);
  });

  it("says which campaign a public repository doesn't put online", async () => {
    const { api } = fakeApi({ check: GREEN });
    render(<PublishScreen {...HOSTED} online="main" api={api} {...props()} />);
    const changes = await screen.findByRole("region", { name: "What changes for players" });
    expect(changes).toHaveTextContent("Sandbox needs a site of its own.");
    expect(changes).not.toHaveTextContent("Lantern Road needs a site");
  });

  it("lists notes found only by search, sets one to DM only, and wants a new check then (R-99)", async () => {
    const warning: Finding = {
      message: "Players can still find these 2 notes by search or a link.",
      campaign: "Lantern Road",
      notes: {
        campaign: "main",
        list: [
          { note: "crypt", title: "The Crypt", where: "its pin is DM only" },
          { note: "well", title: "The Well", where: "its pin is under fog" },
        ],
      },
    };
    const check = { ...GREEN, check: { ...GREEN.check!, warnings: [warning] } };
    const { api, calls } = fakeApi({ check });
    const p = props();
    render(<PublishScreen {...HOSTED} api={api} {...p} />);
    await screen.findByText("Every check passed.");
    // It stops nothing.
    expect(button(SEND)).toBeEnabled();
    fireEvent.click(button("Set The Crypt to DM only for Lantern Road"));
    expect(p.onHideNote).toHaveBeenCalledExactlyOnceWith("crypt", "main");
    screen.getByText("DM only now");
    button("Set The Well to DM only for Lantern Road");
    // What was checked isn't what is there now.
    expect(button(SEND)).toBeDisabled();
    screen.getByText(/You changed something after this check/);
    fireEvent.click(button("Check again"));
    await screen.findByText("Every check passed.");
    expect(calls.filter((x) => x === "start check")).toHaveLength(2);
    expect(button(SEND)).toBeEnabled();
  });

  it("says with private hosting that merging alone isn't enough, sent or not", async () => {
    for (const sent of [true, false]) {
      const push = { branch: "publish/x", sent, compareUrl: null, sendUrl: "https://gh/send" };
      const { api } = fakeApi({ check: GREEN, push: job("push", { state: "done", push }) });
      const { unmount } = render(
        <PublishScreen {...HOSTED} api={api} {...props()} hosting="private" />,
      );
      await screen.findByText("Every check passed.");
      screen.getByText(/until you merge it on GitHub and send each campaign's site/);
      screen.getByText(/merged something there but haven't sent the site yet/);
      fireEvent.click(button(SEND));
      expect(await screen.findByRole("link", { name: /Send a private site/ })).toHaveAttribute(
        "href",
        "https://gh/send",
      );
      expect(screen.getByText("sandbox")).toBeInTheDocument();
      expect(screen.queryByText(/only change a player key/)).toBeNull();
      unmount();
    }
  });

  it("says first when this copy is behind what is published", async () => {
    const behind = { ...GREEN, check: { ...GREEN.check!, behind: true as const } };
    render(<PublishScreen {...HOSTED} api={fakeApi({ check: behind }).api} {...props()} />);
    expect(
      await screen.findByText(/GitHub has newer changes to the atlas than this computer/),
    ).toBeInTheDocument();
  });

  it("gives tips and what passed, and the report to copy", async () => {
    const copied = vi.fn(async (_: string) => {});
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText: copied } });
    const { api } = fakeApi({ check: GREEN });
    render(<PublishScreen {...HOSTED} api={api} {...props()} />);
    const tips = await screen.findByRole("region", { name: "Tips" });
    expect(tips).toHaveTextContent("The Inn has no summary.");
    expect(screen.getByRole("region", { name: "Passed" })).toHaveTextContent(
      "No DM-only pictureLantern Road, Sandbox",
    );
    fireEvent.click(button("Copy report"));
    const text = copied.mock.calls[0][0];
    expect(text).toMatch(/every check passed/);
    expect(text).toContain("- Lantern Road: 12 notes, 3 maps, 1 pin. 1 change.");
    expect(text).toContain("  - New pin: The Inn on Oskmark");
    expect(text).toContain("## Tips\n\n- The Inn has no summary.");
    expect(text).toContain("- No DM-only picture (Lantern Road, Sandbox)");
    vi.unstubAllGlobals();
  });

  it("saves the report as a file with the day in its name", async () => {
    const saved: { name: string; blob: Blob }[] = [];
    let blob: Blob;
    vi.stubGlobal(
      "URL",
      Object.assign(URL, {
        createObjectURL: (b: Blob) => ((blob = b), "blob:x"),
        revokeObjectURL: () => {},
      }),
    );
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      saved.push({ name: this.download, blob });
    });
    const done = { ...GREEN, endedAt: "2026-12-20T10:00:00Z" };
    render(<PublishScreen {...HOSTED} api={fakeApi({ check: done }).api} {...props()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Download report" }));
    expect(saved).toHaveLength(1);
    expect(saved[0].name).toBe("publish-check-2026-12-20.md");
    expect(saved[0].blob.size).toBeGreaterThan(100);
    click.mockRestore();
    vi.unstubAllGlobals();
  });

  it("shows the report of the check before this one", async () => {
    const { api } = fakeApi({});
    const old = job("check", {
      state: "failed",
      findings: [finding],
      endedAt: "2026-12-20T10:00:00Z",
    });
    vi.mocked(api.report).mockResolvedValue(old);
    render(<PublishScreen {...HOSTED} api={api} {...props()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Show its report" }));
    const report = screen.getByLabelText("Report of the last check");
    expect(report).toHaveTextContent(/can't be published yet/);
    expect(report).toHaveTextContent("Lantern Road: The name of something hidden");
    expect(report).toHaveTextContent("content-next/a/b.md, line 7");
  });

  it("can't send when something is red", async () => {
    const red = job("check", { state: "failed", findings: [finding] });
    const p = props();
    render(<PublishScreen {...HOSTED} api={fakeApi({ check: red }).api} {...p} />);
    await screen.findByText("This can't be published yet.");
    expect(button(SEND)).toBeDisabled();
    fireEvent.click(button("Show in editor"));
    expect(p.onShow).toHaveBeenCalledWith(finding.target);
  });

  it("stops the check when the DM leaves", async () => {
    const p = props();
    const { api, calls } = fakeApi({});
    render(<PublishScreen {...HOSTED} api={api} {...p} />);
    await screen.findByText("2 of 16");
    fireEvent.click(button("Back to editing"));
    expect(calls).toEqual(["start check", "stop check"]);
    expect(p.onBack).toHaveBeenCalledOnce();
  });

  it("picks up a check that is still running", async () => {
    const { api, calls } = fakeApi({ check: GREEN }, job("check"));
    render(<PublishScreen {...HOSTED} api={api} {...props()} />);
    await screen.findByText("Every check passed.");
    expect(calls).toEqual([]);
  });

  it("says why when the server refuses", async () => {
    const { api } = fakeApi({});
    api.start = async () => {
      throw new Error("A player preview is being built.");
    };
    render(<PublishScreen {...HOSTED} api={api} {...props()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("A player preview is being built.");
    expect(button("Check again")).toBeEnabled();
  });
});

describe("Show in editor", () => {
  const set = {
    atlas: { worlds: ["w"] },
    worlds: new Map([
      ["w", { maps: [{ id: "m", pins: [{ note: "a" }, { note: "b" }], regions: [{ id: "r" }] }] }],
    ]),
    campaigns: new Map(),
  } as unknown as SourceSet;
  it("selects a note's pin, a map or an area, and nothing that isn't on a map", () => {
    expect(selectionFor(set, { kind: "note", note: "b" })).toEqual({
      kind: "pin",
      mapId: "m",
      index: 1,
    });
    expect(selectionFor(set, { kind: "note", note: "c" })).toBeNull();
    const area = { kind: "region" as const, mapId: "m", regionId: "r" };
    expect(selectionFor(set, area)).toEqual(area);
    expect(selectionFor(set, { ...area, regionId: "x" })).toBeNull();
    expect(selectionFor(set, { kind: "map", mapId: "x" })).toBeNull();
  });
});
