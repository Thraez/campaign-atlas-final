import { useEffect } from "react";
import L from "leaflet";
import { useMap } from "react-leaflet";
import { FlatCRS } from "../map/flatCRS";

/**
 * The flat CRS turned clockwise on screen by `turn` degrees. Leaflet itself can't turn a map,
 * but everything it draws (shapes, pins, labels) goes through this projection.
 */
export function turnedCRS(turn: number): L.CRS {
  if (!turn) return FlatCRS;
  const rad = (turn * Math.PI) / 180;
  const [cos, sin] = [Math.cos(rad), Math.sin(rad)];
  return L.extend({}, FlatCRS, {
    projection: {
      ...L.Projection.LonLat,
      project: ({ lat, lng }: L.LatLng) =>
        new L.Point(cos * lng + sin * lat, cos * lat - sin * lng),
      unproject: ({ x, y }: L.Point) => new L.LatLng(sin * x + cos * y, cos * x - sin * y),
    },
  }) as L.CRS;
}

/**
 * Turns the map with the view (R-123): a map that lies turned in the world lies turned on
 * screen, so that a zoom handoff into it moves nothing. First of the canvas's parts: the
 * new view's camera is set right after, in the same go.
 *
 * PLAYER-SAFE: import nothing editor- or viewer-only.
 */
export function ViewTurn({ turn, viewHeight }: { turn: number; viewHeight: number }) {
  const map = useMap();
  useEffect(() => {
    if (!(map instanceof L.Map)) return;
    map.options.crs = turnedCRS(turn);
    if (!turn) return;
    // Leaflet takes two opposite corners of the screen, which don't hold a turned one.
    map.getBounds = () => {
      const { min, max } = map.getPixelBounds();
      const corners = [min!, new L.Point(max!.x, min!.y), max!, new L.Point(min!.x, max!.y)];
      return L.latLngBounds(corners.map((p) => map.unproject(p)));
    };
    return () => {
      delete (map as Partial<L.Map>).getBounds;
    };
  }, [map, turn, viewHeight]);
  return null;
}
