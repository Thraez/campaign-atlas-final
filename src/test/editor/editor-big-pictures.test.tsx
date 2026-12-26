/** A very big picture is named before it is kept, and can still be used (R-82). */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bigMapWords, bigNotePictureWords, grewTooBig, pixelsOf } from "@/editor/model/bigPicture";
import { AddMapPanel } from "@/editor/panels/AddMapPanel";
import { LayersPanel } from "@/editor/panels/LayersPanel";
import { PictureChooser } from "@/editor/panels/PictureChooser";
import { testSet } from "../helpers/editorSet";

const MB = 1024 * 1024;
/** The first bytes of a PNG of this size; `bytes` is what the file says it weighs. */
function png(name: string, width: number, height: number, bytes = 1000): File {
  const head = new DataView(new ArrayBuffer(24));
  head.setUint32(0, 0x89504e47);
  head.setUint32(16, width);
  head.setUint32(20, height);
  const file = new File([head], name, { type: "image/png" });
  const part = { arrayBuffer: async () => head.buffer };
  Object.defineProperties(file, { size: { value: bytes }, slice: { value: () => part } });
  return file;
}
const HUGE = () => png("huge.png", 12000, 9000, 31 * MB);

beforeEach(() => {
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL() {} })); // prettier-ignore
});
afterEach(() => vi.unstubAllGlobals());

describe("what is said", () => {
  it("nothing of a usual map; size, waiting, memory and Publish of a very big one", () => {
    expect(bigMapWords("a.png", { bytes: 9 * MB, pixels: { width: 6000, height: 6000 } })).toEqual([]); // prettier-ignore
    expect(bigMapWords("a.png", { bytes: 100 })).toEqual([]);
    const all = bigMapWords("a.png", { bytes: 31 * MB, pixels: { width: 12000, height: 9000 } });
    expect(all[0]).toBe("a.png is very big: 12000 x 9000 pixels, 31 MB.");
    expect(all.join(" ")).toMatch(/about 30 seconds.*432 MB.*Publish stops at.*over 25 MB/);
    // The copy it proposes is not very big itself.
    expect(all.at(-1)).toContain("a copy of 7300 x 5400 pixels saved as WebP");
    expect(bigMapWords("a.webp", { bytes: MB, pixels: { width: 7300, height: 5400 } })).toEqual([]);
    const heavy = bigMapWords("a.png", { bytes: 11 * MB, pixels: { width: 100, height: 100 } });
    expect(heavy.join(" ")).not.toMatch(/memory|Publish|copy of/);
    const long = bigMapWords("a.png", { bytes: MB, pixels: { width: 9000, height: 100 } });
    expect(long.join(" ")).toMatch(/fog/);
    expect(long.join(" ")).not.toMatch(/seconds/);
  });

  it("a note's picture only when Publish would stop at it, and a file that grew", () => {
    expect(bigNotePictureWords("a.png", 4 * MB)).toEqual([]);
    expect(bigNotePictureWords("a.png", 4 * MB + 1)[0]).toContain("4.1 MB");
    expect(grewTooBig(png("a.png", 1, 1, 9 * MB), 26 * MB)).toContain("26 MB");
    expect(grewTooBig(png("a.png", 1, 1, 26 * MB), 26 * MB)).toBeNull();
    expect(grewTooBig(png("a.png", 1, 1, 9 * MB), 9 * MB)).toBeNull();
  });

  it("a file that is no picture, or ends too soon, says no size", () => {
    for (const bytes of [[], [0xff, 0xd8], [0x89, 0x50, 0x4e, 0x47], [1, 2, 3, 4, 5, 6]]) {
      expect(pixelsOf(new DataView(new Uint8Array(bytes).buffer))).toBeUndefined();
    }
  });
});

const chooseFile = async (label: string, files: File[]) => {
  await act(async () => void fireEvent.change(screen.getByLabelText(label), { target: { files } }));
};

describe("where a picture is added", () => {
  it("Add map says it before the map is kept, and the DM can go on", async () => {
    const onAdd = vi.fn(async () => null);
    render(<AddMapPanel set={testSet()} here={null} isPublic={false} onAdd={onAdd} onClose={() => {}} />); // prettier-ignore
    await chooseFile("Map image", [png("small.png", 800, 600)]);
    screen.getByRole("button", { name: "Add map" });
    await chooseFile("Map image", [HUGE()]);
    expect(await screen.findByRole("alert")).toHaveTextContent("huge.png is very big: 12000 x 9000 pixels, 31 MB."); // prettier-ignore
    expect(onAdd).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Add map anyway" }));
    // On the ocean it asks which world, and doesn't guess.
    await screen.findByText("Choose a world, or A new world.");
    expect(onAdd).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("World"), { target: { value: "quessaly" } });
    fireEvent.click(screen.getByRole("button", { name: "Add map anyway" }));
    await waitFor(() => expect(onAdd).toHaveBeenCalledTimes(1));
    await chooseFile("Map image", [png("small.png", 800, 600)]);
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  it("Add map asks also when the button is pressed before the size is read", async () => {
    const onAdd = vi.fn(async () => null);
    render(<AddMapPanel set={testSet()} here={null} isPublic={false} onAdd={onAdd} onClose={() => {}} />); // prettier-ignore
    fireEvent.change(screen.getByLabelText("Map image"), { target: { files: [HUGE()] } });
    fireEvent.change(screen.getByLabelText("World"), { target: { value: "quessaly" } });
    fireEvent.click(screen.getByRole("button", { name: "Add map" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/very big/);
    expect(onAdd).not.toHaveBeenCalled();
  });

  it("a map's Pictures asks first, also when no players see the map", async () => {
    const onImage = vi.fn(async () => null);
    const map = testSet().worlds.get("quessaly")!.maps[0];
    render(
      <LayersPanel
        map={map}
        seenBy={[]}
        isPublic={false}
        picked={null}
        urlOf={() => ""}
        run={() => true}
        onPick={() => {}}
        onImage={onImage}
        onDraw={() => {}}
        onSea={() => {}}
        onMark={() => {}}
        onClose={() => {}}
      />,
    );
    await chooseFile("Picture file", [HUGE()]);
    const alert = (await screen.findAllByRole("alert"))[0];
    expect(alert).toHaveTextContent("huge.png is very big");
    expect(alert).not.toHaveTextContent("Players of");
    fireEvent.click(screen.getByRole("button", { name: "Don't use it" }));
    expect(onImage).not.toHaveBeenCalled();
    await chooseFile("Picture file", [HUGE()]);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Use it" })));
    expect(onImage).toHaveBeenCalledTimes(1);
    await chooseFile("Picture file", [png("small.png", 800, 600)]);
    await waitFor(() => expect(onImage).toHaveBeenCalledTimes(2));
  });

  it("a note's picture over what Publish takes is asked about", async () => {
    const upload = vi.fn(async () => ({ src: "images/x.png" }) as never);
    const onPick = vi.fn();
    render(<PictureChooser set={testSet()} world="quessaly" actions={{ pictures: async () => [], upload }} onPick={onPick} />); // prettier-ignore
    await chooseFile("Picture file", [png("wide.png", 3000, 2000, 5 * MB)]);
    expect(await screen.findByRole("alert")).toHaveTextContent("wide.png is 5 MB.");
    expect(upload).not.toHaveBeenCalled();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Use it" })));
    expect(onPick).toHaveBeenCalledWith("images/x.png");
  });
});
