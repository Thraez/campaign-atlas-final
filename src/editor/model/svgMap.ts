/**
 * An SVG map, drawn once as a PNG when it is added (R-71). The SVG itself is
 * never stored: it can hold scripts, links to other files, and layers the
 * artist hid, which players could read in the file. The PNG holds only what is
 * seen. The browser draws an SVG in an <img> without running its scripts or
 * loading anything.
 */
export const DEFAULT_SVG_SIDE = 4096;
export const MAX_SVG_SIDE = 8192;

export const isSvg = (file: File) => file.type === "image/svg+xml" || /\.svg$/i.test(file.name);

const UNREADABLE = "This SVG can't be read. Export it as a PNG in your drawing program.";
const NO_SIZE = "This SVG doesn't say how large it is. Export it as a PNG in your drawing program.";
const OUTSIDE =
  "This SVG shows pictures or shapes from other files, and they would be missing. Export it as a PNG in your drawing program.";

/** `12`, `12px`, `12mm`: only the proportions matter. `100%` is no size. */
const length = (v: string | null) => {
  const m = /^\s*(\d*\.?\d+(?:e[+-]?\d+)?)\s*(?:px|pt|pc|mm|cm|in)?\s*$/i.exec(v ?? "");
  return m ? Number(m[1]) : NaN;
};

/** Whether it shows something from another file or the web, which isn't drawn. */
const isOutside = (el: Element) => {
  const href = el.getAttribute("href") ?? el.getAttributeNS("http://www.w3.org/1999/xlink", "href");
  return !!href && !/^\s*(data:|#)/i.test(href);
};

/** The SVG written to be `side` pixels along its longer side. Throws in words for the DM. */
export function sizedSvg(text: string, side: number) {
  const doc = new DOMParser().parseFromString(text, "image/svg+xml");
  const root = doc.documentElement;
  if (root.localName !== "svg" || doc.getElementsByTagName("parsererror").length > 0) {
    throw new Error(UNREADABLE);
  }
  const shown = ["image", "use", "feImage"].flatMap((n) => [...doc.getElementsByTagNameNS("*", n)]);
  if (shown.some(isOutside)) throw new Error(OUTSIDE);
  const box = (root.getAttribute("viewBox") ?? "")
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  const hasBox = box.length === 4 && box.every(Number.isFinite) && box[2] > 0 && box[3] > 0;
  let [w, h] = [length(root.getAttribute("width")), length(root.getAttribute("height"))];
  if (!(w > 0 && h > 0)) {
    if (!hasBox) throw new Error(NO_SIZE);
    [w, h] = [box[2], box[3]];
  }
  if (!hasBox) root.setAttribute("viewBox", `0 0 ${w} ${h}`);
  const k = side / Math.max(w, h);
  const [width, height] = [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
  root.setAttribute("width", String(width));
  root.setAttribute("height", String(height));
  return { svg: new XMLSerializer().serializeToString(doc), width, height };
}

/** Draw an SVG file as a PNG, `side` pixels along its longer side. */
export async function svgToPng(file: File, side: number): Promise<File> {
  const { svg, width, height } = sizedSvg(await file.text(), side);
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode().catch(() => {
    throw new Error(UNREADABLE);
  });
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d")?.drawImage(img, 0, 0, width, height);
  const png = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
  if (!png) throw new Error("That is too large to draw. Choose a smaller size.");
  return new File([png], file.name.replace(/(\.svg)?$/i, ".png"), { type: "image/png" });
}
