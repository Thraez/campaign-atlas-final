# R-98 The guide and documents that match the atlas

Status: done (merged 2026-12-25)
Blocked by: nothing. Merge with or right after the switch (R-67).
Size: M
Branch: `phase6-guide`
Model: Sonnet

The atlas is about to go live on schema v2 with the new editor. The documents must say what it does.

## What was built

- `docs/DM_GUIDE.md`: for a DM who doesn't program. From an empty atlas to a published site and the first
  session, one task per heading, with the words on the screen. Ends with "When something is refused".
- `README.md`, `docs/README.md`, `QUICK_START`, `WORKFLOWS`: point at the guide; say which campaign GitHub
  Pages serves; the secret-for-one-player steps now use a password.
- `IMPORT_EXPORT`, `KNOWN_LIMITATIONS`, `PRODUCT_SPEC`, `GOALS`, `CODEBASE_MAP`: brought up to the code. Gone:
  the old editor's import wizard and Staging, "one map at a time", "`aliases:` is not read", "undo is git".
  The codebase map's editor section is about `src/editor/`.
- `State.md`, `docs/TODO.md`, the tracker README: short, current. Earlier history is in git.

The switch branch (`phase6-switchover`) already rewords parts of `CODEBASE_MAP`, `IMPORT_EXPORT`,
`KNOWN_LIMITATIONS`, `PRODUCT_SPEC` and `docs/README.md`. Those same words are taken in here.

## Found while writing

- **A secret for one character does not reach a site GitHub builds.** The players' keys are never sent to
  GitHub, so the build there leaves the secret out. Publish says so under "Worth a look". Nothing leaks; the
  player just can't read it. The old documents said it worked. Now written down in the guide, the
  limitations and `State.md`, and a decision for the owner in `docs/TODO.md`.
- A public GitHub Pages site holds one campaign only (`pagesCampaign`).

## Checked in headless Chrome

The editor at `/atlas/edit-next` on an empty content folder with invented maps and notes: start an atlas, add
a map and one inside it, a pin that opens a map, a note with a `%%` line, visibility, fog, a hidden area, a
route, a sound, player keys, both kinds of secret, a second campaign, Paste notes, Sync (refused while public,
then run with hosting set to private for the test), Earlier versions, a save conflict, Publish (refused, then
every check passed) and Preview as players, where the password and the character key opened their secrets and
the `%%` line was not there. The test world and the settings were put back. "Commit and push for publishing"
was not pressed.

## Provisional calls

- The guide and docs describe the atlas after the switch. A note at the top of the guide, the README and the
  quick start says what to open before it. The switch removes the README and quick start notes; remove the
  guide's note in the same pull request.
- The guide writes `/atlas/edit`.
- `docs/GOALS.md`: the goals themselves are unchanged, only a pointer to where it stands and one screen name.
- `State.md`, `docs/TODO.md` and the tracker README were rewritten rather than added to.

## After the review

- The guide and WORKFLOWS said a note stays hidden while its map, fog or a hidden area hides it. That is only
  true for pins, routes, areas and sounds. A note set to **Players** can be found by search. Checked against
  `resolveCampaign`; now said in "Show things to your players", "Hide an area" and WORKFLOWS.
- The password advice (guide, WORKFLOWS, KNOWN_LIMITATIONS) now says that a public repository shows the
  password and the hidden text to anyone, and to make it private first.
- `atlas:restore` first lists the copies and shows the command that unpacks one. The guide now says so.
- No test for these: only words changed, and `docs/agents/testing.md` wants no tests on text. That a note
  stays on the site when an area hides its pin is tested in `resolveCampaign.test.ts`.
- Tried since: the message with **Undo** when a deleted area shows what it hid, **Bring back what is ticked**
  and undoing it, **Make a full copy (zip)**, `atlas:restore` on that zip, and `atlas:new` with and without
  `--replace` on a scratch folder.

## Known limits

- Not tried: "Commit and push for publishing", the pull request and the live site, "Send a private site", a
  real phone. Some steps come from the code, not from seeing them: "Open the pull request on GitHub",
  **Retry**, "The editor can't open the atlas".
- In **Earlier versions**, bringing back only "The ocean, and where maps lie on it" says "Done", but changes
  nothing when the maps it placed then are gone. Seen after the whole test world was swapped; not fixed here.
- `COMMANDS.md`, `docs/VISIBILITY_AND_PLAYER_SAFETY.md`, `docs/PRIVATE-HOSTING.md` and `docs/GLOSSARY.md`
  were not checked; the switch branch changes them. `CODEBASE_MAP`, `KNOWN_LIMITATIONS` and `PRODUCT_SPEC`
  were checked in part.
