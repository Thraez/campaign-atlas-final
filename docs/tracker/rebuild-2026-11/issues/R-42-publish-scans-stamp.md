# R-42 Publish writes a scans-passed stamp the server requires

Status: done
Blocked by: -
Size: S
Branch: `rebuild-r42-scans-stamp`
Model: Opus (scripts/ and the security path)
Needs: the adversarial player-safety review

Found by the R-36 Phase 3 playtest (2026-11-11, `previews/r36/notes.md`, gitignored).

Follow-up from R-34's build notes. `atlas:serve:next` refuses sites older than the content, but that
proves the sites are newer than the content, not that the scans passed on them.

## Acceptance criteria

- `atlas:publish` (and `:next`) writes a stamp per campaign site only after every scan on it passed
  (the stamp names the scans' result and the `atlas.json` it covers); a failed or partial publish
  leaves no stamp, and removes an old one.
- `atlas:serve:next` refuses a site without a valid stamp for its current `atlas.json`.
- The stamp is not part of the shipped site (outside the site dir, or excluded; the scans must not
  count it as a leak).
- Tests for each refusal and for a clean publish. Related: R-19's "For H-01" note (a deploy must
  depend on publish's exit code).

## Touches

`scripts/atlas/publishPlan.ts` and the publish orchestrator, `scripts/atlas/serveCampaigns.ts`, tests.

## Done (2026-12-03)

`scripts/atlas/scansStamp.ts`: the stamp (`dist-campaigns/<id>.scans-passed.json`, beside the site,
never shipped) records the result, the scans and sha256s of `atlas/atlas.json` and of every file in
the site. `publishPlan` hashes each site right before the scans step (`digest`) and stamps last;
`runPlan` (extracted from `publish.ts`, tested with a fake spawn) calls `stampSites`, which removes
old stamps, refuses a site whose hashes changed while the scans ran or whose scan list (relisted from
the registry at stamp time) differs from the plan's, and writes all stamps or none.
`atlas:serve:next` refuses a site without a valid stamp at start (`planServe`) and rechecks it on
every request (`stampGuard`, cached until the stamp or site changes, full recheck every 30 s): 503
once it no longer matches. Docs: COMMANDS.md, README.md script table.
- Known limits (review, 2026-12-03): no lock across two concurrent publishes, so a
  byte-identical rebuild during another publish's scans could leave a stamp its scans only saw
  in part (local tool, needs both at once); the serve guard lstats every file per request and
  rehashes every 30 s on the request path, which large map sites will feel. Both are follow-ups.
