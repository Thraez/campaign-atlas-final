/** Campaigns (E13): one per group of players, each with its own view of the atlas. */
import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { CampaignFileV2, CampaignNotesMode } from "@/atlas/content/schemaV2";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import * as cmd from "../model/commands";
import type { Verdicts } from "../model/verdicts";
import { Field, Group, Hint, Panel, SelectField, TextField } from "./fields";
import { Input } from "@/components/ui/input";

const NOTES: { value: CampaignNotesMode; label: string }[] = [
  { value: "hidden", label: "Hidden until you show them" },
  { value: "vault", label: "Shown if the note says players" },
];

function sees(set: SourceSet, c: CampaignFileV2, v: Verdicts): string {
  const maps = cmd.allMaps(set).map(({ map }) => map.id);
  const shown = maps.filter((id) => v.map(id) === null);
  // What they see can be a step behind (R-68): undo may have taken the map from the list.
  const fogged = shown.filter((id) => c.maps[id]?.state === "fogged").length;
  return `Sees ${shown.length} of ${maps.length} maps${fogged ? `, ${fogged} with fog` : ""}.`;
}

export function CampaignsPanel({
  set,
  verdictsFor,
  run,
  onShow,
  onDelete,
  onClose,
}: {
  set: SourceSet;
  verdictsFor: (campaign: string) => Verdicts;
  run: (label: string, c: cmd.Command) => boolean;
  /** Look at the atlas as this campaign. */
  onShow: (id: string) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [copyFrom, setCopyFrom] = useState("");
  const list = set.atlas.campaigns.flatMap((id) => set.campaigns.get(id) ?? []);
  const add = () => {
    const id = cmd.newCampaignId(set, name);
    if (run(`Add ${name.trim()}`, cmd.addCampaign(id, name, copyFrom || null))) {
      setName("");
      onShow(id);
    }
  };
  return (
    <Panel title="Campaigns" onClose={onClose}>
      <Hint>
        One campaign for each group of players. They share the maps and notes; each sees only what
        you show it.
      </Hint>
      {list.map((c) => (
        <section key={c.id} aria-label={c.name} className="space-y-3 rounded-md border p-3">
          <TextField
            label="Name"
            value={c.name}
            onCommit={(v) => run("Rename campaign", cmd.updateCampaign(c.id, { name: v }))}
          />
          <SelectField
            label="Notes start"
            value={c.notes}
            options={NOTES}
            onChange={(v) =>
              run(
                "Change how notes start",
                cmd.updateCampaign(c.id, { notes: v as CampaignNotesMode }),
              )
            }
          />
          <Hint>{sees(set, c, verdictsFor(c.id))}</Hint>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" className="flex-1" onClick={() => onShow(c.id)}>
              Show what they see
            </Button>
            <Button
              variant="outline"
              size="icon"
              className="h-9 w-9"
              disabled={list.length < 2}
              title={list.length < 2 ? "Keep at least one campaign" : undefined}
              aria-label={`Delete ${c.name}`}
              onClick={() => onDelete(c.id)}
            >
              <Trash2 />
            </Button>
          </div>
        </section>
      ))}
      <Group title="New campaign">
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <Field label="Name">
            {(id) => (
              <Input
                id={id}
                className="h-9"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </Field>
          <SelectField
            label="Its players start with"
            value={copyFrom}
            options={[
              { value: "", label: "Everything hidden" },
              ...list.map((c) => ({ value: c.id, label: `What ${c.name} sees` })),
            ]}
            onChange={setCopyFrom}
          />
          <Button type="submit" className="w-full" disabled={!name.trim()}>
            Add campaign
          </Button>
        </form>
      </Group>
    </Panel>
  );
}
