/** Where a list for what is being typed goes: right under the caret's line. */

/** Every property that decides where the text of a box wraps. */
const SAME = [
  "boxSizing",
  "width",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
  "borderTopWidth",
  "borderRightWidth",
  "borderBottomWidth",
  "borderLeftWidth",
  "borderStyle",
  "fontFamily",
  "fontSize",
  "fontWeight",
  "fontStyle",
  "letterSpacing",
  "lineHeight",
  "tabSize",
] as const;

/** How far below the top of a text box the line of `at` ends, as it is scrolled now. */
export function caretBottom(box: HTMLTextAreaElement, at: number): number {
  const style = getComputedStyle(box);
  const copy = document.createElement("div");
  for (const p of SAME) copy.style[p] = style[p];
  // The box is narrower by its own scrollbar.
  copy.style.width = `${box.clientWidth + parseFloat(style.borderLeftWidth || "0") * 2}px`;
  Object.assign(copy.style, {
    position: "absolute",
    visibility: "hidden",
    whiteSpace: "pre-wrap",
    overflowWrap: "break-word",
  });
  copy.textContent = box.value.slice(0, at);
  const mark = document.createElement("span");
  mark.textContent = "\u200b";
  copy.append(mark);
  document.body.append(copy);
  const bottom = mark.offsetTop + mark.offsetHeight - box.scrollTop;
  copy.remove();
  return Math.min(Math.max(bottom, 0), box.offsetHeight);
}
