/** The DM's bar of the table window (R-123, part 5): whose table it is, what it does, how it stands. */
import { ExternalLink, MonitorPlay } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Choice, selectOf } from "../panels/fields";
import type { ShowInEditor } from "../publish/JobParts";
import type { Target } from "../publish/types";
import type { Blocked, TableInfo } from "./types";
import type { TableHere } from "./useTable";

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

interface Status {
  text: string;
  /** Something the DM has to do something about. */
  bad?: boolean;
  /** Where it can be put right. */
  at?: Target;
  /** The exact words. */
  detail?: string;
}

const whatOf = (b: Blocked, name: string) =>
  b.kind === "pin" || b.kind === "area" ? `the ${b.kind} of ${name}` : name;

/** It says so whenever the table is dark. */
function statusOf(t: TableInfo, unsaved: boolean, nameOf: (b: Blocked) => string): Status {
  if (t.failed) {
    const [first, ...more] = t.failed;
    const at = t.failed.find((f) => f.target)?.target;
    const still =
      t.shows && !t.dark
        ? `The table still shows the version from ${time(t.shows)}.`
        : "The table stays dark.";
    const rest = more.length > 0 ? ` And ${more.length} more.` : "";
    return {
      text: `${still} ${first?.message ?? ""}${rest}`,
      bad: true,
      at,
      detail: first?.detail,
    };
  }
  if (t.mode === "blank" && t.dark) {
    return { text: `The table is dark${t.ready ? ". A new version is ready" : ""}` };
  }
  if (t.ready && unsaved) {
    return { text: `Your last change isn't saved yet${t.dark ? ". The table is dark" : ""}` };
  }
  if (t.ready) {
    return { text: `Ready to show${t.dark ? ". The table is dark until then" : ""}` };
  }
  if (!t.shows && !t.hid) return { text: "Getting the table ready. It is dark until then" };
  if (t.dark) return { text: "The table is dark until the change is in" };
  if (t.windows === 0) return { text: "No table window is open" };
  if (t.late) return { text: "The table window hasn't drawn the new version", bad: true };
  if (t.blocked) {
    if (t.blocked.kind === "card") {
      const name = nameOf(t.blocked);
      return {
        text: `${name} has a pin or an area your players don't have. To show its card, pick one they have.`,
      };
    }
    const what = whatOf(t.blocked, nameOf(t.blocked));
    // It may be one that was only just placed or moved.
    if (what !== nameOf(t.blocked) && (t.building || unsaved)) {
      return { text: `The table doesn't have ${what}. Your change is on its way.` };
    }
    if (t.blocked.noNote) {
      const name = nameOf(t.blocked);
      return {
        text: `The note ${name} is hidden from players, and so is its ${t.blocked.kind}. The table stays where it was.`,
      };
    }
    const stays = t.blocked.kind === "note" ? "It shows no card." : "The table stays where it was.";
    return { text: `Players don't have ${what}. ${stays}` };
  }
  return { text: t.building ? "On the table. Your change is on its way" : "On the table" };
}

const MODES = [
  { value: "follow", label: "Follow me" },
  { value: "hold", label: "Hold still" },
  { value: "blank", label: "Blank" },
] as const;

export function TableBar({
  table,
  campaigns,
  nameOf,
  canShow,
  onShow,
}: {
  table: TableHere;
  campaigns: { id: string; name: string }[];
  /** What the DM calls a place the players don't have. */
  nameOf: (b: Blocked) => string;
} & ShowInEditor) {
  const { info, asking, problem } = table;
  if (!info && !asking && !problem) return null;
  const status = info && statusOf(info, table.unsaved, nameOf);
  const name = info && (campaigns.find((c) => c.id === info.campaign)?.name ?? info.campaign);
  return (
    <section
      aria-label="The table window"
      className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b bg-card px-3 py-1 text-sm"
    >
      <MonitorPlay className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      {asking ? (
        <label className="flex items-center gap-2">
          <span>Whose table is it?</span>
          <select
            className={selectOf("w-auto min-w-44 max-w-72")}
            value=""
            onChange={(e) => table.open(e.target.value)}
          >
            <option value="" disabled>
              Pick a campaign
            </option>
            {campaigns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <Button size="sm" variant="ghost" onClick={() => table.ask(false)}>
            Cancel
          </Button>
        </label>
      ) : (
        info && (
          <span className="flex min-w-0 items-center gap-1">
            <span className="truncate">
              Table: <strong>{name}</strong>
            </span>
            {campaigns.length > 1 && (
              <Button
                size="sm"
                variant="ghost"
                className="h-7 px-2"
                aria-label="Change the campaign on the table"
                onClick={() => table.ask(true)}
              >
                Change
              </Button>
            )}
          </span>
        )
      )}
      {info && (
        <>
          <div className="w-72 shrink-0">
            <Choice
              label="What the table does"
              value={info.mode}
              options={MODES}
              // Blank a second time ends it.
              onChange={(m) => table.mode(m === "blank" && info.mode === "blank" ? info.before : m)}
            />
          </div>
          {info.ready && !table.unsaved && (
            <Button size="sm" onClick={table.show}>
              Show now
            </Button>
          )}
        </>
      )}
      <p
        role={problem || status?.bad ? "alert" : "status"}
        title={problem ? undefined : status?.detail}
        className={`min-w-0 flex-1 basis-60 break-words text-xs ${problem || status?.bad ? "text-destructive-foreground" : "text-muted-foreground"}`}
      >
        {problem ?? status?.text}
      </p>
      {!problem && status?.at && canShow(status.at) && (
        <Button size="sm" variant="secondary" onClick={() => onShow(status.at!)}>
          Show in editor
        </Button>
      )}
      {info ? (
        <>
          <Button size="sm" variant="secondary" asChild>
            <a href={info.url} target="_blank" rel="noopener noreferrer">
              <ExternalLink /> Open the window
            </a>
          </Button>
          <Button size="sm" variant="ghost" onClick={table.close}>
            Close
          </Button>
        </>
      ) : (
        problem && (
          <Button size="sm" variant="ghost" onClick={table.close}>
            Close
          </Button>
        )
      )}
    </section>
  );
}
