import { useEffect } from "react";
import { useMap } from "react-leaflet";

/**
 * Closes the hover card when the map zooms: the card stands still on screen, and its place no
 * longer lies under it. Render it in the map while a card is open.
 */
export function ClosePeekOnZoom({ onClose }: { onClose: () => void }) {
  const map = useMap();
  useEffect(() => {
    // `zoom` too: the card may open while the map is zooming.
    map.on("zoomstart zoom", onClose);
    return () => void map.off("zoomstart zoom", onClose);
  }, [map, onClose]);
  return null;
}
