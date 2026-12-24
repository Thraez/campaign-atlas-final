# Campaign Atlas

One atlas for all your D&D worlds. Your maps lie on one ocean; players zoom from a continent into a city,
click a place and read about it. You decide what each group of players has found. Your secrets stay with
you.

- **An editor for you**, on your own computer: maps, pins, areas, fog, routes, sound and notes.
- **A site for your players**, one per campaign, with only what that campaign knows. It works on a phone and
  offline.
- **Your files stay yours**: notes are plain Markdown, the rest is YAML, in one folder. Notes can come from
  your Obsidian vault.

> This page describes the atlas after the switch to the new editor (ticket R-67). Until then `/atlas/edit`
> opens the old editor on `content/`, and the new one is at `/atlas/edit-next`, on a test world.

## Start here

|                                                                              |                                                             |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------- |
| [docs/DM_GUIDE.md](docs/DM_GUIDE.md)                                         | Every task, step by step, for a DM who doesn't program      |
| [docs/QUICK_START.md](docs/QUICK_START.md)                                   | From nothing to a site your players can open                |
| [docs/WORKFLOWS.md](docs/WORKFLOWS.md)                                       | Your week as a DM, mistakes, backups, taking something back |
| [docs/PRIVATE-HOSTING.md](docs/PRIVATE-HOSTING.md)                           | A site only your players can open                           |
| [docs/VISIBILITY_AND_PLAYER_SAFETY.md](docs/VISIBILITY_AND_PLAYER_SAFETY.md) | How secrets stay out of the players' site                   |
| [docs/IMPORT_EXPORT.md](docs/IMPORT_EXPORT.md)                               | Notes from Obsidian                                         |
| [docs/KNOWN_LIMITATIONS.md](docs/KNOWN_LIMITATIONS.md)                       | What it can't do                                            |
| [COMMANDS.md](COMMANDS.md)                                                   | Every command                                               |
| [GLOSSARY.md](GLOSSARY.md)                                                   | What the words mean                                         |

In short: `npm install` once, then `npm run dev`, and open <http://127.0.0.1:8080/atlas/edit>.

## Where your secrets live

The players' site never contains what you hide: it is left out when the site is built, and a set of checks
looks for it before anything is published. **The repository is another matter.** In a public repository
anyone can read every file on GitHub, DM notes too. Keep real secrets only in a private one.

## What is where

```text
content/                     the atlas, all of it (player keys too, never sent to GitHub)
  _atlas/atlas.yaml          the ocean, the worlds and the campaigns
  _atlas/campaigns/<id>.yaml what one campaign has found, and its fog
  <world>/_atlas/world.yaml  the world's maps, pins, areas, routes and sounds
  <world>/_atlas/images/     its pictures
  <world>/_atlas/audio/      its sounds
  <world>/**/*.md            its notes
atlas.config.json            which folder is the atlas, and how it is hosted
```

The editor writes the files in `_atlas`. Notes in folders named `_dm`, `_drafts`, `archive` or
`deprecated` never reach players. The exact format is in
[docs/adr/0003](docs/adr/0003-schema-v2-ocean-map-tree-campaign-files.md).

What a note says about itself is at its top:

```yaml
---
title: The Salt Gate
aliases: [Old Gate]
tags: [harbour]
atlas:
  type: landmark
  visibility: player # player, rumor or dm; without it, dm
  summary: The gate the tide built.
---
The wardens sleep at noon. %% One of them is a spy. %% See [[Saltmeadow]].
```

A public repository's GitHub Pages site holds one campaign, the one `pagesCampaign` in
`atlas.config.json` names. Every other campaign needs a site of its own
([docs/PRIVATE-HOSTING.md](docs/PRIVATE-HOSTING.md)).

Made on every build, never by hand: `.atlas-campaigns/`, `dist-campaigns/`, `dist/` and `.local-atlas/`.

## Working on the code

React, TypeScript and Vite. Player code is in `src/`, the editor in `src/editor/`, the build and the
safety checks in `scripts/`.

- [AGENTS.md](AGENTS.md): the rules, and how a change gets merged.
- [docs/CODEBASE_MAP.md](docs/CODEBASE_MAP.md): what is where. [docs/adr/](docs/adr/): why.
- [docs/GOALS.md](docs/GOALS.md): what "working" means. [State.md](State.md) and
  [docs/TODO.md](docs/TODO.md): where it stands.

`npm run gate` runs every check a change needs before it is merged. The editor and its local save
addresses are left out of every player build (`__INCLUDE_EDITOR__` in `vite.config.ts`), and
`npm run atlas:check-secrets <folder>` proves it.
