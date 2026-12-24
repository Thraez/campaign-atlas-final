# Quick start

From nothing to a site your players can open. No code, a few commands. Words like world, map, campaign
and fog are explained in [GLOSSARY.md](../GLOSSARY.md). Every task in full is in [DM_GUIDE.md](DM_GUIDE.md).

> These pages describe the atlas after the switch to the new editor (ticket R-67). Until then
> `/atlas/edit` opens the old editor, and the new one is at `/atlas/edit-next`, on a test world.

## 1. Set it up once

You need [Node](https://nodejs.org) (the version in `.nvmrc`) and [Git](https://git-scm.com), and an
account on GitHub to put the site online. Then, in a terminal:

```bash
git clone <the address of the repository>
cd campaign-atlas-final
npm install
```

On Windows you can double-click `bin/install.cmd` in place of the last line.

## 2. Open the editor

```bash
npm run dev
```

Leave that window open and go to <http://127.0.0.1:8080/atlas/edit>. The editor is only on your own
computer. The site your players get doesn't contain it.

## 3. Start your atlas

- **There is an atlas already:** it opens. Go on with step 4.
- **There is none yet:** the page says **Start your atlas**. Type the name of your campaign (one group
  of players, like "Friday Table") and press **Start**. You get an empty ocean.
- **You want to begin again:** stop the editor (Ctrl+C in its window) and run
  `npm run atlas:new -- --name "Friday Table" --replace`. The old atlas moves to `backups/`; nothing is
  deleted.

## 4. Add your first map

1. Press **Add map** on the left and drop your picture in (PNG, JPEG, WebP or SVG).
2. Give the map a name, and the world it is in. Say how wide it is, or leave that for later.
3. Press **Add map**, drag it to its place on the ocean and press **Done**.

A new map is hidden from players. So is everything else you make.

## 5. Put something on it

1. Click the map to open it.
2. Press **Place pin**, then **New note**. Write a title, say what it is about, and press **Write it,
   then place it**.
3. Click the spot on the map. The pin and its note are there.

There is no save button. The top of the screen says **Saved**. **Undo** takes back any step.

## 6. Show it to your players

1. Pick the map. Under **Who sees it**, set it to **Players**, and to **Found** or **Found, with fog**.
2. Pick the pin, and set it to **Players**.
3. Open its note, set **The note itself** to **Players**, and choose the campaign below it.

To see what they see, choose **Seen by** and your campaign's name at the top. **Preview as players**
builds their real site and shows it to you.

## 7. Put it online

Once, on GitHub: **Settings**, **Pages**, and set **Source** to **GitHub Actions**.

Then, each time:

1. Press **Publish** in the editor. It lists what changes for your players and runs every safety check.
2. When it says **Every check passed**, press **Commit and push for publishing**.
3. Follow the link to GitHub, make the pull request and merge it. The site is live some minutes later,
   at `https://<you>.github.io/<repository>/`. That site is your first campaign's; every other campaign
   needs [a site of its own](PRIVATE-HOSTING.md).

**Is your repository public? Then anyone can read its files on GitHub, your DM notes too.** The site
hides them; the repository doesn't. For real secrets, make the repository private and use
[a site with a sign-in](PRIVATE-HOSTING.md).

## Next

- [DM_GUIDE.md](DM_GUIDE.md): maps inside maps, areas, fog, routes, sound, secrets, campaigns and more.
- [WORKFLOWS.md](WORKFLOWS.md): your week with the atlas, and what to do when something goes wrong.
- [VISIBILITY_AND_PLAYER_SAFETY.md](VISIBILITY_AND_PLAYER_SAFETY.md): how secrets stay secret.
- [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md): what it can't do.
- [COMMANDS.md](../COMMANDS.md): every command.
