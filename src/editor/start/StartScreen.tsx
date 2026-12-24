/** The first screen of an atlas that isn't there yet: name a campaign and start. */
import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DEV_EDITOR_V2_PATHS as PATHS } from "../../../scripts/atlas/devRoutes";
import { post } from "../api";
import { Field, Hint, Problem } from "../panels/fields";

/** `onStarted` opens the new atlas. */
export function StartScreen({ onStarted }: { onStarted: () => Promise<void> }) {
  const hint = useId();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const start = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setProblem(null);
    try {
      await post(PATHS.start, JSON.stringify({ name }));
      await onStarted();
    } catch (err) {
      setProblem(err instanceof Error ? err.message : String(err));
    }
    setBusy(false);
  };
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <form className="w-full max-w-sm space-y-4" onSubmit={(e) => void start(e)}>
        <h1 className="font-display text-2xl">Start your atlas</h1>
        <p className="text-sm text-muted-foreground">
          Your atlas begins as an empty ocean. Next you add your first map. Players see nothing
          until you show it to them.
        </p>
        <div className="space-y-1">
          <Field label="Name of your campaign">
            {(id) => (
              <Input
                id={id}
                className="h-9"
                value={name}
                autoFocus
                aria-describedby={hint}
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </Field>
          <div id={hint}>
            <Hint>A campaign is one group of players. You can change the name later.</Hint>
          </div>
        </div>
        {problem && <Problem>{problem}</Problem>}
        <Button type="submit" className="w-full" disabled={busy || !name.trim()}>
          {busy ? "Starting" : "Start"}
        </Button>
      </form>
    </main>
  );
}
