# H-04 The switch

Status: open
Blocked by: H-03, R-67 (the real world on v2)
Size: S

Unblocks `tidemarrow/01`. One way once real content is in.

## Left for the owner

Step 9 of [PRIVATE-HOSTING.md](../../../PRIVATE-HOSTING.md): Publish Atlas off, the Pages site
unpublished, the repo Private.

## Left for a session, after the owner says so

1. Check that the repo is private (`gh repo view --json visibility`) before anything else.
2. `atlas.config.json`: `"hosting": "private"`. Leave `pagesCampaign`.
3. The docs that say the site and repo are public: `docs/KNOWN_LIMITATIONS.md`, `docs/IMPORT_EXPORT.md`
   ("Hosting guard"), `README.md` ("public source" section), `AGENTS.md` ("A merge into `main` publishes the site"),
   and the new addresses.
4. The editor's Publish screen: merging no longer publishes (H-01, "How the pieces fit").
