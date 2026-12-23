# R-80: other apps can use the atlas

Status: open, for after the switchover (R-67)

Asked for by Isak on 2026-12-24: other apps should easily fetch the atlas's data, link to it, connect to it through
connectors, and perhaps show the atlas inside themselves. It must stay usable and scalable alongside Obsidian, without
two to four systems to maintain.

## Fixed rules

- Obsidian stays where notes are written, and the content folder stays the one source. Nothing here adds a second
  database, or a server that has to be kept running.
- Other apps read what the build already writes for a campaign's site. There is one build and one set of scans.
- An app gets only what that campaign's players may see. DM data is never served, unless Isak deliberately decides on a
  separate, private way to do that.
- What is behind the private site's sign-in (ADR-0007) stays behind it for apps too.

## Proposal, in this order

1. **Links that last.** Write down the address of a map, note and place as a promise, and test it. A renamed note keeps
   its old address working.
2. **Data that lasts.** A small, documented file per campaign beside `atlas.json` (notes, maps, places, links), with a
   version number of its own and a published schema. `atlas.json` stays internal and free to change. It is written by
   the player build and searched by the same scans.
3. **Embedding.** A map or a single note without the menus, for an iframe, with a "Copy embed code" button. The private
   site needs a list of the sites that may embed it.
4. **Connectors.** A read-only MCP server that runs on the user's own computer and reads the same files, so AI apps can
   search and quote the atlas. Others, such as Discord or Foundry, only when there is a real need.

## To decide with Isak

- Which app comes first? That decides what goes into the data file.
- How does an app sign in to a private campaign site: a service token per app, or public campaigns only?
- May an app ever write? The proposal says no: writing goes through Obsidian or the editor.
