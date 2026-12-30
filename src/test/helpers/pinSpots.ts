/** Where a pin or name of the canvas (`PinLayer`) is on screen, from the places written on the page. */
const shift = (el: HTMLElement): [number, number] => {
  const [, x, y] = el.style.transform.match(/translate3d\((-?[\d.]+)px, ?(-?[\d.]+)px/)!;
  return [Number(x), Number(y)];
};

/** `el`: the element that holds a pin or name at its spot. */
export function screenSpot(el: HTMLElement): [number, number] {
  let [x, y] = shift(el);
  for (const sel of [".atlas-pins", ".leaflet-map-pane"]) {
    const by = shift(el.closest<HTMLElement>(sel)!);
    [x, y] = [x + by[0], y + by[1]];
  }
  return [x, y];
}
