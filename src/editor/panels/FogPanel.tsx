/** Fog (E7): what one campaign has found of the map in view. */
import { Button } from "@/components/ui/button";
import type { Point } from "@/atlas/content/schema";
import type { CampaignFileV2, MapState, MapV2 } from "@/atlas/content/schemaV2";
import type { Mark } from "../canvas/MarkedShape";
import type { Command } from "../model/commands";
import { litShare, shareText } from "../model/fog";
import { hasScale } from "../model/scale";
import { FogAtOnce } from "./FogAtOnce";
import { FogShapeList } from "./FogShapeList";
import { Group, Hint, NumberField, Panel, SelectField } from "./fields";
import { MAP_STATE_OPTIONS } from "./WhoSees";

export interface FogTool {
  how: "reveal" | "cover";
  /** A round brush, or a shape drawn point by point. */
  by: "brush" | "shape";
  /** The brush's radius in map pixels. */
  radius: number;
}

function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="grid grid-cols-2 gap-2">
      {options.map((o) => (
        <Button
          key={o.value}
          size="sm"
          variant={o.value === value ? "default" : "secondary"}
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </Button>
      ))}
    </div>
  );
}

export function FogPanel({
  map,
  campaigns,
  campaign,
  tool,
  points,
  underFog,
  pinName,
  run,
  onMark,
  onLook,
  onPaint,
  onCampaign,
  onState,
  onTool,
  onEdge,
  onCoverAll,
  onFinish,
  onNewCampaign,
  onClose,
}: {
  map: MapV2;
  campaigns: { id: string; name: string }[];
  campaign: CampaignFileV2 | undefined;
  tool: FogTool;
  /** Points of the shape being drawn. */
  points: number;
  /** Names of what this campaign would see here if it weren't under fog. */
  underFog: string[];
  pinName: (index: number) => string;
  run: (label: string, c: Command) => boolean;
  /** Point a shape out on the map, or none. */
  onMark: (m: Mark | null) => void;
  /** Bring a shape into view. */
  onLook: (points: Point[]) => void;
  /** Reveal or cover a finished shape. */
  onPaint: (shape: Point[][]) => void;
  onCampaign: (id: string) => void;
  onState: (s: MapState) => void;
  onTool: (patch: Partial<FogTool>) => void;
  onEdge: (px: number) => boolean;
  onCoverAll: () => void;
  onFinish: () => void;
  onNewCampaign: () => void;
  onClose: () => void;
}) {
  const fog = campaign && Object.hasOwn(campaign.maps, map.id) ? campaign.maps[map.id] : undefined;
  const most = Math.max(map.width, map.height) / 4;
  const across = tool.radius * 2;
  return (
    <Panel title="Fog" onClose={onClose}>
      {campaigns.length === 0 ? (
        <>
          <Hint>Fog belongs to a campaign, and there is none yet.</Hint>
          <Button onClick={onNewCampaign}>New campaign</Button>
        </>
      ) : (
        <SelectField
          label="Campaign"
          value={campaign?.id ?? ""}
          options={[
            ...(campaign ? [] : [{ value: "", label: "Choose one" }]),
            ...campaigns.map((c) => ({ value: c.id, label: c.name })),
          ]}
          onChange={onCampaign}
        />
      )}
      {campaign && (
        <SelectField
          label={`${map.name}, for this campaign`}
          value={fog?.state ?? "unknown"}
          options={MAP_STATE_OPTIONS}
          onChange={(v) => onState(v as MapState)}
        />
      )}
      {campaign && fog?.state !== "fogged" && (
        <>
          <Hint>
            {fog?.state === "open"
              ? "The players see the whole map."
              : "The players don't know this map exists."}{" "}
            Choose "Found, with fog" to show only parts of it.
          </Hint>
          <Button className="w-full" onClick={() => onState("fogged")}>
            Put fog on it
          </Button>
        </>
      )}
      {campaign && fog?.state === "fogged" && (
        <>
          <p className="text-lg tabular-nums" aria-live="polite">
            {shareText(litShare(fog, map))} revealed
          </p>
          <Choice
            label="What painting does"
            value={tool.how}
            options={[
              { value: "reveal", label: "Reveal" },
              { value: "cover", label: "Cover again" },
            ]}
            onChange={(how) => onTool({ how })}
          />
          <Choice
            label="Paint with"
            value={tool.by}
            options={[
              { value: "brush", label: "Brush" },
              { value: "shape", label: "Shape" },
            ]}
            onChange={(by) => onTool({ by })}
          />
          {tool.by === "brush" ? (
            <Group title="Brush size">
              <input
                type="range"
                aria-label="Brush size"
                min={0}
                max={1}
                step={0.01}
                // By square root, so small brushes get most of the slider.
                value={Math.sqrt(tool.radius / most)}
                onChange={(e) =>
                  onTool({ radius: Math.max(2, Math.round(Number(e.target.value) ** 2 * most)) })
                }
                className="w-full accent-primary"
              />
              <NumberField
                label={`How far it reaches from the middle (${map.scale.unitLabel})`}
                value={tool.radius * map.scale.unitsPerPixel}
                onCommit={(v) => {
                  if (v === undefined || !(v > 0)) return false;
                  onTool({ radius: v / map.scale.unitsPerPixel });
                  return true;
                }}
              />
              <Hint>
                {hasScale(map.scale)
                  ? `${Number((across * map.scale.unitsPerPixel).toPrecision(2))} ${map.scale.unitLabel} across.`
                  : `${Math.round(across)} pixels across.`}{" "}
                Click for one circle, on a pin for example, or drag. Scroll to zoom; hold Space and
                drag to move the map.
              </Hint>
            </Group>
          ) : (
            <>
              <Hint>
                Click around the part to {tool.how === "reveal" ? "reveal" : "cover"}. Click the
                first point again, double-click or press Enter to finish.
              </Hint>
              <Button className="w-full" disabled={points < 3} onClick={onFinish}>
                {tool.how === "reveal" ? "Reveal this shape" : "Cover this shape"}
              </Button>
            </>
          )}
          <FogAtOnce
            map={map}
            pinName={pinName}
            how={tool.how}
            radius={tool.radius}
            onPaint={onPaint}
          />
          {underFog.length > 0 && (
            <Group title="Still under fog">
              <ul className="list-disc space-y-1 pl-4">
                {underFog.map((n, i) => (
                  <li key={`${i} ${n}`}>{n}</li>
                ))}
              </ul>
            </Group>
          )}
          <FogShapeList
            map={map}
            fog={fog}
            campaign={campaign.id}
            pinName={pinName}
            run={run}
            onMark={onMark}
            onLook={onLook}
          />
          <NumberField
            label="Soft edge (pixels)"
            value={fog.featherPx}
            placeholder="16"
            onCommit={(px) => px !== undefined && onEdge(px)}
          />
          <Button variant="outline" size="sm" className="w-full" onClick={onCoverAll}>
            Cover the whole map again
          </Button>
        </>
      )}
    </Panel>
  );
}
