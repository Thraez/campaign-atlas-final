/** Takes the synced notes out of an atlas that is public: a vault note has no Delete of its own. */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Problem } from "../panels/fields";
import { ConfirmDelete } from "../shell/ConfirmDelete";
import type { Finding } from "./types";

export function RemoveVaultNotes({
  notes,
  onRemove,
}: {
  notes: NonNullable<Finding["vaultNotes"]>;
  /** Why they couldn't be removed, or null. Null while something runs. */
  onRemove: (() => Promise<string | null>) | null;
}) {
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const count = notes.length === 1 ? "1 synced note" : `${notes.length} synced notes`;
  return (
    <div className="space-y-2 pt-1">
      <Button
        size="sm"
        variant="secondary"
        disabled={!onRemove}
        onClick={() => {
          setProblem(null);
          setAsking(true);
        }}
      >
        Remove {count}
      </Button>
      {problem && <Problem>{problem}</Problem>}
      {asking && (
        <ConfirmDelete
          name={count}
          what="Their pins and settings in the atlas go too. Your vault stays as it is. Their pictures stay: look in Pictures for any that nobody should see."
          undo="Undo can't bring them back. Once the atlas is private again, Sync has a button that does. Their pins and settings are in Earlier versions."
          submit={`Remove ${count}`}
          onDelete={() => {
            setAsking(false);
            void onRemove?.().then(setProblem);
          }}
          onClose={() => setAsking(false)}
        />
      )}
    </div>
  );
}
