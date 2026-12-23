/** Reveal (or cover) a pin's surroundings, an area or a route in one go (R-66). */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { Point } from "@/atlas/content/schema";
import type { MapV2 } from "@/atlas/content/schemaV2";
import { shapeAround, type FogTarget } from "../model/fogAround";
import { Group, Hint, SelectField } from "./fields";

export function FogAtOnce({
  map,
  pinName,
  how,
  radius,
  onPaint,
}: {
  map: MapV2;
  pinName: (index: number) => string;
  how: "reveal" | "cover";
  /** The brush's, in map pixels. */
  radius: number;
  onPaint: (shape: Point[][]) => void;
}) {
  const [chosen, setChosen] = useState("");
  const targets: { key: string; label: string; target: FogTarget }[] = [
    ...(map.pins ?? []).map((_, index) => ({
      key: `pin ${index}`,
      label: `Around ${pinName(index)}`,
      target: { kind: "pin", index } as const,
    })),
    ...(map.regions ?? []).map((r) => ({
      key: `region ${r.id}`,
      label: `The area ${r.name}`,
      target: { kind: "region", id: r.id } as const,
    })),
    ...(map.routes ?? []).map((r) => ({
      key: `route ${r.id}`,
      label: `Along ${r.name}`,
      target: { kind: "route", id: r.id } as const,
    })),
  ];
  const picked = targets.find((t) => t.key === chosen);
  if (targets.length === 0) return null;
  const word = how === "reveal" ? "Reveal" : "Cover";
  return (
    <Group title={`${word} at once`}>
      <SelectField
        label="What"
        value={picked?.key ?? ""}
        options={[
          ...(picked ? [] : [{ value: "", label: "Choose one" }]),
          ...targets.map((t) => ({ value: t.key, label: t.label })),
        ]}
        onChange={setChosen}
      />
      <Button
        size="sm"
        variant="secondary"
        className="w-full"
        disabled={!picked}
        onClick={() => picked && onPaint(shapeAround(map, picked.target, radius))}
      >
        {word} it
      </Button>
      <Hint>Around a pin and along a route it goes as far as the brush is wide.</Hint>
    </Group>
  );
}
