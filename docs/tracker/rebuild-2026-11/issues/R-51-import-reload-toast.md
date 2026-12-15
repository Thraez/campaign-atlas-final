# R-51 Import reload toast

Status: done (#179, 2026-12-03)
Blocked by: -
Size: XS
Branch: `fix-import-reload-toast`
Model: Opus

From the Opus review of PR #178 (R-49): in `useMdImportFlow.ts`, the success path of `commit`
calls `await onImported()` unguarded. If the reload after a clean import throws, the catch shows
"Import failed" though the notes were saved. R-49 already guards the reload in the
`SyncMapNotSavedError` branch; mirror that.

## Acceptance criteria

- A reload that fails after a clean import shows "Reload failed: <first line>" (the wording R-49
  uses), not "Import failed". The success toast still shows, the modal closes, and `commit`
  resolves.
- Nothing else in the import flow changes.

## Touches

`src/atlas/import/useMdImportFlow.ts`, `src/test/import/useMdImportFlow-failed-toast.test.ts`.

No adversarial player-safety review needed: nothing here changes what Sync writes or what players see.

## Done (2026-12-03)

- The success path wraps `onImported()` in the same try/catch as the `SyncMapNotSavedError`
  branch: a failed reload shows "Reload failed: <first line>".
- Test: `useMdImportFlow-failed-toast.test.ts` ("a reload that fails after a clean import ...");
  it failed before the change ("Import failed: canon reload failed").
- Not checked in a real browser.
