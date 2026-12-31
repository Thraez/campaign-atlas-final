/** Sound (R-66): add a sound to the map in view, and the settings of one that is picked. */
import { useState } from "react";
import { Trash2, Volume2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { SoundBed } from "@/atlas/content/schema";
import type { MapV2, OceanSoundV2, SoundAreaV2 } from "@/atlas/content/schemaV2";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import type { Command } from "../model/commands";
import {
  moveSound,
  setOceanSound,
  setOceanSoundVisibility,
  setSoundVisibility,
  soundName,
  updateSound,
} from "../model/sound";
import { typedSound } from "../model/soundFile";
import type { Verdicts } from "../model/verdicts";
import { useWorldFiles, type WorldFiles } from "../useWorldFiles";
import {
  DrawByKeyboard,
  Fold,
  Group,
  Hint,
  Panel,
  Problem,
  RangeField,
  SelectField,
  TextField,
} from "./fields";
import { ListenButton } from "./ListenButton";
import { DEFAULT_VOLUME } from "./MapSettings";
import { WhoSees } from "./WhoSees";

const DEFAULT_LOUDNESS = 0.7;
const OWN_SHAPE = "";

export interface SoundTool {
  src: string;
  /** The area it will follow, or "" for a shape that is drawn. */
  regionId: string;
}

const volumeOf = (map: MapV2) => map.soundscape?.masterGain ?? DEFAULT_VOLUME;

function FileField({
  label,
  files,
  value,
  none,
  typeLabel = "Or type its name or web address",
  onChange,
}: {
  label: string;
  /** The label of the box to type a file's name in. */
  typeLabel?: string;
  files: WorldFiles | null;
  value: string;
  /** The choice for no file, if there may be none. */
  none?: string;
  onChange: (src: string) => void;
}) {
  const [refused, setRefused] = useState<string | null>(null);
  const known = files?.audio ?? [];
  const pick = (src: string) => {
    setRefused(null);
    onChange(src);
  };
  // Not known yet, or on the web: neither is missing.
  const missing = !!files && !!value && !known.includes(value) && !/^https?:/i.test(value);
  return (
    <>
      <SelectField
        label={label}
        value={value}
        options={[
          ...(none !== undefined || !value ? [{ value: "", label: none ?? "Choose one" }] : []),
          ...(value && !known.includes(value)
            ? [{ value, label: missing ? `${value} (missing)` : value }]
            : []),
          ...known.map((a) => ({ value: a, label: a.replace(/^audio\//, "") })),
        ]}
        onChange={(v) => {
          if (v || none !== undefined) pick(v);
        }}
      />
      {missing && <Problem>This file isn't there, so players won't hear it.</Problem>}
      <TextField
        label={typeLabel}
        value=""
        placeholder="frog-chorus"
        onCommit={(text) => {
          if (!text.trim()) return false;
          const read = files
            ? typedSound(text, known)
            : { problem: "The list of sound files isn't here yet. Try again in a moment." };
          if ("src" in read) pick(read.src);
          else setRefused(read.problem);
          return "src" in read;
        }}
      />
      {refused && <Problem>{refused}</Problem>}
    </>
  );
}

/** Only where the first file is one that some browsers can't play. */
function SecondFile({
  files,
  bed,
  onChange,
}: {
  files: WorldFiles | null;
  bed: SoundBed;
  onChange: (src: string | undefined) => void;
}) {
  if (!bed.srcFallback && !bed.src.endsWith(".ogg")) return null;
  return (
    <FileField
      label="Second file, for browsers that can't play ogg"
      files={files}
      value={bed.srcFallback ?? ""}
      none="None"
      typeLabel="Or type the second file's name or web address"
      onChange={(v) => onChange(v || undefined)}
    />
  );
}

function FolderHint({ world, files }: { world: string; files: WorldFiles | null }) {
  return (
    <>
      <Hint>
        Put sound files (ogg, mp3, m4a, aac or wav) in the folder {world}/_atlas/audio. They show up
        here when you come back to this window.
      </Hint>
      {!!files?.unusableAudio.length && (
        <Problem>
          Can't be used: {files.unusableAudio.join(", ")}. A name may only have letters, digits,
          dots, - and _, with no spaces, and a small-letter ending such as .ogg.
        </Problem>
      )}
    </>
  );
}

export function SoundPanel({
  map,
  world,
  tool,
  points,
  seenBy,
  onTool,
  onPick,
  onFinish,
  onUndoPoint,
  onClose,
}: {
  map: MapV2;
  world: string;
  tool: SoundTool;
  /** How many points of a new shape are drawn. */
  points: number;
  /** Names of the campaigns that see an area of this map. */
  seenBy: (regionId: string) => string[];
  onTool: (patch: Partial<SoundTool>) => void;
  onPick: (soundId: string) => void;
  onFinish: () => void;
  onUndoPoint: () => void;
  onClose: () => void;
}) {
  const { files, problem } = useWorldFiles(world);
  const own = tool.regionId === OWN_SHAPE;
  const hearers = own ? [] : seenBy(tool.regionId);
  return (
    <Panel title="Sound" onClose={onClose}>
      {problem && <Problem>{problem}</Problem>}
      {map.soundscape?.enabled === false && (
        <Hint>The sounds of this map are turned off in the map's settings.</Hint>
      )}
      {!!map.sound?.length && (
        <Group title={`On ${map.name}`}>
          <ul className="space-y-1">
            {map.sound.map((s) => (
              <li key={s.id}>
                <Button
                  variant="ghost"
                  size="sm"
                  className="w-full justify-start px-2"
                  onClick={() => onPick(s.id)}
                >
                  <Volume2 /> <span className="truncate">{soundName(map, s)}</span>
                </Button>
              </li>
            ))}
          </ul>
        </Group>
      )}
      <Group title="New sound">
        <FileField
          label="Sound file"
          files={files}
          value={tool.src}
          onChange={(src) => onTool({ src })}
        />
        <FolderHint world={world} files={files} />
        {tool.src && (
          <>
            <ListenButton
              key={tool.src}
              world={world}
              bed={{ src: tool.src }}
              volume={volumeOf(map)}
            />
            <SelectField
              label="Where it plays"
              value={tool.regionId}
              options={[
                { value: OWN_SHAPE, label: "In a shape I draw" },
                ...(map.regions ?? []).map((r) => ({ value: r.id, label: `In ${r.name}` })),
              ]}
              onChange={(regionId) => onTool({ regionId })}
            />
            <p aria-live="polite" className="text-xs">
              {own
                ? "Click around the place on the map. It starts hidden from players."
                : hearers.length > 0
                  ? `It goes with the area: players of ${hearers.join(" and ")} hear it too.`
                  : "It goes with the area, which no players see yet."}
            </p>
            {own && <DrawByKeyboard />}
            <div className="flex gap-2">
              <Button className="flex-1" disabled={own && points < 3} onClick={onFinish}>
                Add sound
              </Button>
              {own && (
                <Button variant="secondary" disabled={points === 0} onClick={onUndoPoint}>
                  Remove last point
                </Button>
              )}
            </div>
          </>
        )}
      </Group>
    </Panel>
  );
}

export function SoundInspector({
  set,
  map,
  world,
  sound,
  verdictsFor,
  run,
  onClose,
  children,
}: {
  set: SourceSet;
  map: MapV2;
  world: string;
  sound: SoundAreaV2;
  verdictsFor: (campaign: string) => Verdicts;
  run: (label: string, c: Command) => boolean;
  onClose: () => void;
  /** The delete button. */
  children: React.ReactNode;
}) {
  const { files, problem } = useWorldFiles(world);
  const { id, bed, regionId } = sound;
  const update = (label: string, patch: Parameters<typeof updateSound>[2]) =>
    run(label, updateSound(map.id, id, patch));
  const area = map.regions?.find((r) => r.id === regionId);
  const hearers = set.atlas.campaigns
    .filter((c) => verdictsFor(c).sound(map.id, id) === null)
    .map((c) => set.campaigns.get(c)?.name ?? c);
  return (
    <Panel title={soundName(map, sound)} onClose={onClose}>
      {problem && <Problem>{problem}</Problem>}
      <Hint>
        A sound on {map.name}. It plays when the place fills at least half of the screen, or when
        players zoom in on it as far as they can. Where two lie over each other, the smallest place
        wins.
        {regionId === undefined &&
          " Drag a corner to move it, a small dot to add one; right-click a corner to remove it. The handle in the middle moves it all."}
      </Hint>
      <TextField
        label="Name (not on the players' site)"
        value={sound.name ?? ""}
        placeholder={soundName(map, sound)}
        onCommit={(name) => update("Name sound", { name })}
      />
      <FileField
        label="Sound file"
        files={files}
        value={bed.src}
        onChange={(src) => update("Change the sound", { bed: { src } })}
      />
      <SecondFile
        files={files}
        bed={bed}
        onChange={(srcFallback) => update("Change the sound", { bed: { srcFallback } })}
      />
      <FolderHint world={world} files={files} />
      <RangeField
        label="Loudness"
        value={bed.gain ?? DEFAULT_LOUDNESS}
        onCommit={(gain) => update("Change the loudness", { bed: { gain } })}
      />
      <ListenButton
        key={JSON.stringify([id, bed, volumeOf(map)])}
        world={world}
        bed={bed}
        volume={volumeOf(map)}
      />
      <SelectField
        label="Where it plays"
        value={regionId ?? OWN_SHAPE}
        options={[
          { value: OWN_SHAPE, label: "In a shape of its own" },
          ...(map.regions ?? []).map((r) => ({ value: r.id, label: `In ${r.name}` })),
        ]}
        onChange={(v) => run("Move sound", moveSound(map.id, id, v || null))}
      />
      {regionId === undefined ? (
        <WhoSees
          title="Who hears it"
          set={set}
          visibility={sound.visibility}
          whyHidden={(c) => verdictsFor(c).sound(map.id, id)}
          onVisibility={(c, v) =>
            run("Change who hears the sound", setSoundVisibility(map.id, id, c, v))
          }
        />
      ) : (
        <Group title="Who hears it">
          <p>
            {hearers.length > 0
              ? `Players of ${hearers.join(" and ")}, who see ${area?.name}.`
              : `No players: none see ${area?.name}.`}
          </p>
          <Hint>It goes with its area. Give it a shape of its own to choose for yourself.</Hint>
        </Group>
      )}
      {children}
    </Panel>
  );
}

/** What plays wherever no map's own sound does (R-123). */
export function OceanSoundFold({
  set,
  run,
}: {
  set: SourceSet;
  run: (label: string, c: Command) => boolean;
}) {
  return (
    <Fold title="Sound of the sea" lazy>
      <Hint>
        It plays wherever no other sound does, on land too. Where a place has its own, that one
        plays instead.
      </Hint>
      {set.atlas.worlds.length > 0 ? (
        <OceanSound set={set} run={run} />
      ) : (
        <Hint>Add a map first. The file lies in the folder of its world.</Hint>
      )}
    </Fold>
  );
}

function OceanSound({ set, run }: Parameters<typeof OceanSoundFold>[0]) {
  const { sound } = set.atlas.ocean;
  /** Another world than the sound's, until a file is chosen there. */
  const [picked, setPicked] = useState<string | null>(null);
  const gone = !!sound && !set.worlds.has(sound.world);
  const world =
    picked && set.worlds.has(picked) ? picked : sound && !gone ? sound.world : set.atlas.worlds[0];
  const { files, problem } = useWorldFiles(world);
  const here = sound?.world === world ? sound : undefined;
  const change = (label: string, bed: OceanSoundV2["bed"]) =>
    run(label, setOceanSound({ world, bed }));
  return (
    <>
      {problem && <Problem>{problem}</Problem>}
      {(gone || set.atlas.worlds.length > 1) && (
        <SelectField
          label="From the folder of"
          value={world}
          options={set.atlas.worlds.map((id) => ({
            value: id,
            label: set.worlds.get(id)?.world.name ?? id,
          }))}
          onChange={setPicked}
        />
      )}
      {gone ? (
        <Problem>
          The world its file was in is gone, so it can't be heard. Choose a file here.
        </Problem>
      ) : (
        sound &&
        !here && <Hint>The sound from the other folder plays until you choose a file here.</Hint>
      )}
      <FileField
        label="Sound file"
        files={files}
        value={here?.bed.src ?? ""}
        onChange={(src) =>
          change(here ? "Change the sound of the sea" : "Give the sea a sound", {
            // The other folder's second file isn't here.
            ...(here ? here.bed : { gain: sound?.bed.gain }),
            src,
          })
        }
      />
      {here && (
        <SecondFile
          files={files}
          bed={here.bed}
          onChange={(srcFallback) =>
            change("Change the sound of the sea", { ...here.bed, srcFallback })
          }
        />
      )}
      <FolderHint world={world} files={files} />
      {here && (
        <>
          <RangeField
            label="Loudness"
            value={here.bed.gain ?? DEFAULT_LOUDNESS}
            onCommit={(gain) => change("Change the loudness", { ...here.bed, gain })}
          />
          <ListenButton
            key={JSON.stringify([world, here.bed])}
            world={world}
            bed={here.bed}
            volume={DEFAULT_VOLUME}
          />
        </>
      )}
      {sound && (
        <>
          <WhoSees
            title="Who hears it"
            set={set}
            visibility={sound.visibility ?? "dm"}
            whyHidden={() => null}
            onVisibility={(c, v) => run("Change who hears the sea", setOceanSoundVisibility(c, v))}
          />
          <Button
            variant="outline"
            size="sm"
            className="w-full"
            onClick={() => run("Remove the sound of the sea", setOceanSound(null))}
          >
            <Trash2 /> Remove the sound of the sea
          </Button>
        </>
      )}
    </>
  );
}
