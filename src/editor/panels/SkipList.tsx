/** What Sync never reads (R-73): folders, files or patterns, on top of the ones it always skips. */
import { useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, Group, Hint } from "./fields";

export function SkipList({
  entries,
  onChange,
}: {
  entries: readonly string[];
  onChange: (entries: string[]) => void;
}) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const entry = draft.trim();
    if (!entry) return;
    if (!entries.includes(entry)) onChange([...entries, entry]);
    setDraft("");
  };
  return (
    <Group title="Never read">
      {entries.length > 0 && (
        <ul className="space-y-1">
          {entries.map((e) => (
            <li key={e} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 break-words">{e}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                aria-label={`Read ${e} again`}
                title="Take it off the list"
                onClick={() => onChange(entries.filter((x) => x !== e))}
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Field label="Folder or file to skip">
        {(id) => (
          <div className="flex gap-2">
            <Input
              id={id}
              className="h-9"
              value={draft}
              placeholder="Old ideas"
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") add();
              }}
            />
            <Button
              type="button"
              variant="secondary"
              className="h-9"
              disabled={!draft.trim()}
              onClick={add}
            >
              Skip it
            </Button>
          </div>
        )}
      </Field>
      <Hint>
        A name, or a pattern such as *draft*.md. Templates, drafts, the archive and your DM-only
        folders are always skipped.
      </Hint>
    </Group>
  );
}
