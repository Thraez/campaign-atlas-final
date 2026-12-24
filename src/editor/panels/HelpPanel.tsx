/** The keys that work in the editor, and the ways out of it (R-73). */
import type { ReactNode } from "react";
import { ExternalLink, History } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Group, Hint, Panel } from "./fields";

/** Keys to press together, or two ways to do the same. */
type Key = { keys: string[]; or?: string[]; does: string };

const EVERYWHERE: Key[] = [
  { keys: ["Ctrl", "K"], does: "Find a map, an area, a note, a secret or a task" },
  { keys: ["Ctrl", "Z"], does: "Undo" },
  { keys: ["Ctrl", "Y"], or: ["Ctrl", "Shift", "Z"], does: "Do it again" },
  { keys: ["Ctrl", "S"], does: "Save now. It also saves by itself" },
  { keys: ["Esc"], does: "Close what is open" },
  { keys: ["Delete"], does: "Delete what is picked on the map" },
  { keys: ["?"], does: "This list" },
];
const DRAWING: Key[] = [
  { keys: ["Enter"], does: "Finish the line or shape" },
  { keys: ["Space"], does: "On the map: put a point at the cross in the middle" },
  { keys: ["Ctrl", "Z"], does: "Take back the last point" },
  { keys: ["Space"], does: "Hold it and drag to move the map under the fog brush" },
];
const MAP: Key[] = [
  { keys: ["Arrows"], does: "Move the map" },
  { keys: ["+"], or: ["-"], does: "Zoom in and out" },
  { keys: ["Enter"], does: "Place the pin at the cross in the middle" },
];
const WRITING: Key[] = [
  { keys: ["Ctrl", "B"], does: "Bold" },
  { keys: ["Ctrl", "I"], does: "Italic" },
  { keys: ["Ctrl", "K"], does: "Link to a note" },
];

const Press = ({ keys }: { keys: string[] }) => (
  <span className="whitespace-nowrap">
    {keys.map((k, i) => (
      <span key={k}>
        {i > 0 && "+"}
        <kbd className="rounded border bg-background px-1.5 py-0.5 font-mono text-[11px]">{k}</kbd>
      </span>
    ))}
  </span>
);

const Keys = ({ title, list }: { title: string; list: Key[] }) => (
  <Group title={title}>
    <dl className="grid grid-cols-[7.5rem_1fr] items-baseline gap-x-3 gap-y-2">
      {list.map((k) => (
        <div key={k.does} className="contents">
          <dt>
            <Press keys={k.keys} />
            {k.or && (
              <>
                {" "}
                <span className="text-xs text-muted-foreground">or</span> <Press keys={k.or} />
              </>
            )}
          </dt>
          <dd>{k.does}</dd>
        </div>
      ))}
    </dl>
  </Group>
);

const Page = ({ to, children }: { to: string; children: ReactNode }) => (
  <a
    className="flex items-center gap-2 underline underline-offset-2"
    href={`${import.meta.env.BASE_URL}${to}`}
    target="_blank"
    rel="noopener"
  >
    <ExternalLink className="h-4 w-4 shrink-0" aria-hidden />
    {children}
  </a>
);

export function HelpPanel({
  testWorld,
  onHistory,
  onClose,
}: {
  testWorld: boolean;
  onHistory: () => void;
  onClose: () => void;
}) {
  return (
    <Panel title="Keys and help" onClose={onClose}>
      <Keys title="Everywhere" list={EVERYWHERE} />
      <Keys title="On the map" list={MAP} />
      <Keys title="While drawing" list={DRAWING} />
      <Keys title="In a note's text" list={WRITING} />
      <Hint>On a Mac, use Cmd for Ctrl.</Hint>
      <Group title="Something went wrong">
        <Button variant="secondary" size="sm" className="w-full" onClick={onHistory}>
          <History /> Earlier versions
        </Button>
      </Group>
      <Group title="The atlas to read">
        <Page to="atlas">Open the atlas pages</Page>
        <Page to="atlas/timeline">Open the timeline</Page>
        <Hint>
          {testWorld
            ? "These show the real atlas as it was last built, not the test world."
            : "These show the atlas as it was last built on this computer."}{" "}
          For exactly what players get, use Preview as players.
        </Hint>
      </Group>
      <Group title="The test world">
        <Hint>
          {testWorld
            ? "You are in the invented test world. Nothing you do here touches the real atlas."
            : "To try something without touching the atlas, stop the editor's server and start it with npm run dev:test-world."}
        </Hint>
      </Group>
    </Panel>
  );
}
