# Using the atlas

What you do as a DM, week by week. Setting it up is in [QUICK_START.md](QUICK_START.md), and each task step
by step in [DM_GUIDE.md](DM_GUIDE.md).

Start with `npm run dev` and open <http://127.0.0.1:8080/atlas/edit>.

- The buttons on the left are the things you can do. What you picked opens on the right.
- **Find** (Ctrl+K) goes to any map, note or task by name. Lost? Press **Ocean** at the top left.
- Everything is saved as you go. Nothing reaches your players until you publish.
- Everything new starts hidden from players.

## Before a session

1. **A new place:** **Add map**. Choose **On the ocean**, or the map it lies inside. Drag it to its place
   and press **Done**. Zooming in on it opens it.
2. **People and places:** **Place pin**, **New note**. The note opens from its pin.
   For a cellar, a cave or a portal, pick the pin and choose a map under **Opens a map**: one click on it
   takes players there. Players who don't get that map see a plain pin.
3. **A note without a place:** **Write note**. **On this map** can list the notes with
   no pin.
4. **A line only you may read:** put it between `%%` marks in the text. Players never get it.
5. **A hidden place on a map they know:** **Hide area**, and click around it. That hides the pins in it,
   not their notes, and not what is drawn on the map picture. Leave a note on **DM only** until they may read
   it. For the picture, use **Fog**.
6. **A road:** **Draw route**, and click along it. With a scale on the map it shows the travel time.

## After a session

1. Choose **Seen by** and the campaign at the top. What its players don't get is dimmed.
2. Pick what they found. Under **Who sees it**, set it for that campaign:
   - **DM only**, **Players**, or **Players, as a rumour** (they are told it isn't certain).
   - A map is also **Not found yet**, **Found**, or **Found, with fog**.
3. **Fog:** choose the campaign, then paint what they have seen. **Cover again** takes it back.
4. If a change shows them more than you may expect, a message names it, with **Undo**.
5. **Preview as players** shows their real site, checked like the one you publish.
6. Publish.

A pin stays hidden while its map is hidden, while its note is, while it is under fog, or while it is in a
hidden area. The panel says which. A note is separate: once it is set to **Players** for a campaign that sees
any map of its world, players can find it by search, even when its pin or its map is hidden. Leave it on
**DM only** until they may read it.

## Publish

1. **Publish** builds the site of every campaign and checks it. This takes a minute or more.
2. Read **What changes for players**. Is something there you didn't mean? **Back to editing**.
3. Red means nothing was published. Each problem says what to change, most with a button that takes you there.
4. **Send to GitHub** sends your atlas there. Follow the steps it shows to merge it.
5. Your public site follows by itself. A site with a sign-in goes online when you run
   **Send a private site** on GitHub ([PRIVATE-HOSTING.md](PRIVATE-HOSTING.md), part 10).

## Notes from Obsidian

**Sync** reads the folders you tick in your vault. **Check** lists what is new, changed or gone. Tick
what you want and press **Sync**. **Undo this sync** takes it all back.

A note from your vault is changed in Obsidian, then synced again. In the atlas you still choose its place
and which campaigns see it. **Paste notes** takes text or `.md` files, once; after that they are the
atlas's own.

Sync is off while the atlas's files are public on GitHub, because your vault's notes would be too. The
panel says how to turn it on.

## A secret for one player

1. In a note, under **Secrets for players**, choose **Behind a password**.
2. Type the password and the hidden text, and tell the password to that player alone. Anyone who knows it
   can open the text.
3. Publish. The site holds only the locked text.

**While the repository is public, anyone can read the hidden text and the password in its files on GitHub.**
Make the repository private before you use this for a real secret ([PRIVATE-HOSTING.md](PRIVATE-HOSTING.md)).

**For one character** uses a key from **Player keys** in the world's settings. GitHub needs the keys too, or it
leaves the text out: press **Copy for GitHub** there and paste it on GitHub as the secret
`ATLAS_CHARACTER_KEYS`. After each change of a key do it again, then run
**Actions > Publish Atlas** on GitHub: the editor sends nothing when only a key changed. The steps are in
[DM_GUIDE.md](DM_GUIDE.md#keep-a-secret-for-one-character).

## Another campaign

**Campaigns**, **New campaign**. Its players start with nothing, or with what another campaign sees. Each
campaign has its own fog, and its own site if you
[give it an address](PRIVATE-HOSTING.md).

- Give it the name of the group, not of a world or place. No campaign's site may name another campaign,
  so a shared name can stop you from publishing. The panel warns you.
- Deleting a campaign doesn't take its site offline. Do that where the site is hosted.

## Another world

**Add map**, **On the ocean**, and choose **A new world**. The name of the world, its calendar and the
water around its maps are in its settings: click the ocean, then **Settings of** that world.

## Ambient sound

**Sound** lets a sound play while players look at a part of a map. First put the file in the world's
folder, in `_atlas/audio/`. Then pick it in the panel and click around the place, or choose an area that is
there already. It starts hidden, like everything else.

With an `.ogg`, give a second file (`.m4a` or `.mp3`) for browsers that can't play it. Players hear nothing until they first click, and can always turn it off.

## You made a mistake

- **Just now:** **Undo** (Ctrl+Z).
- **Earlier today, or last week:** **Earlier versions**. The editor keeps your maps, pins, fog and notes
  as they were, about every ten minutes while you work: every one for two days, then one a day for two
  months, then one a month. The last seven texts of each file stay longer. **Saved** in the top bar opens
  the list too. Pick a time, see what differs, tick what you want back and press **Bring back what is ticked**.
  It says what your players would see because of it. You can undo that too.
- **A deleted note** is also in the `archive` folder of its world.

Earlier versions are on this computer only, and hold no pictures.

### A copy of everything

**Earlier versions** has **Make a full copy (zip)**; `npm run atlas:backup` does the same. The zip is in
the `backups` folder and holds your pictures and sounds too. Make one before a big change, and keep one on
another disk. It holds your secrets.

To use one, run `npm run atlas:restore`. It lists your copies and says what to type. It unpacks into a new
folder, leaves your atlas alone, and tells you what to copy where.

### Back to the old editor

Only if the new editor disappoints. Your edits come along. The two merges are in
`git log --merges --first-parent`. Have no unsaved changes in git, and do it on a new branch.

1. `npm run atlas:backup`
2. `git revert --no-edit -m 1 <merge that removed the old editor>`
3. `npm run atlas:migrate-v2 -- --down --out ../v1-content`

   It checks that players get the same as now. If it stops, it names the note, pin, area or picture and
   says what to do: do that in the new editor and run it again. If it passes, read its warnings: they
   list what the old editor can't hold, and the picture file names players will see. The new editor hid
   those names. Pictures the old editor needs are put in `public/`. If a name gives something away:
   delete `../v1-content` and that picture in `public/atlas/assets/`, give the picture another name in the
   new editor, and run it again.

4. `git revert --no-edit -m 1 <merge of the switch>`. It stops on a conflict in `world.yaml`; that is right.
5. `mv content ../v2-content`, then `cp -r ../v1-content content`
6. `git add -A content public/atlas/assets`, then `git revert --continue`
7. `npm run atlas:build:player`, then commit `public/atlas`

Don't publish before step 7: until then `public/atlas` holds what players could see before the switch,
also what you have hidden since. Keep `../v2-content` until you are sure.

## You published something you shouldn't have

1. Make it **DM only** in the editor, and publish again. That is the normal way, and it takes some minutes.
2. In a hurry, with a public site: on GitHub, **Settings**, **Pages**, **Unpublish site**. With a sign-in,
   take the players off the list ([PRIVATE-HOSTING.md](PRIVATE-HOSTING.md), part 10).
3. To go back to the atlas as it was, open the merged pull request on GitHub and press **Revert**.

What a player has already seen, they may still have. It also stays in the history of a public repository.

## Cache invalidation

The site works offline, so a player's browser keeps a copy. After you publish, a player usually gets the new
version by itself when they next open the atlas. One who is already reading is asked, **The atlas has changed.
Refresh to see it.**, and stays on their page until they press **Refresh**. A player who is offline keeps the old copy until
they are online again. You can't delete it from their device.

## When something is wrong

| What you see                          | What to do                                                                                       |
| ------------------------------------- | ------------------------------------------------------------------------------------------------ |
| **Not saved**                         | The editor can't write. Is the window with `npm run dev` still open? Then press **Retry**.       |
| **Changed on disk by something else** | Another program changed the same file. **Reload** takes that version, **Keep mine** takes yours. |
| **The editor can't open the atlas**   | It names the file. Undo your last change to that file, or take the file from a full copy.        |
| **This can't be published yet**       | Read the first problem, fix it and press **Check again**.                                        |
| The site is still the old one         | Look at **Actions** on GitHub. A red run published nothing; the old site stays.                  |

## Good habits

- Publish before the session, not during it.
- Look at **What changes for players** each time. It is the last look anyone takes.
- Let the editor write the files in `_atlas`. Change notes that aren't from your vault in the editor or in
  a text editor, not in both at once.
- Never change anything in `dist`, `.atlas-campaigns` or `dist-campaigns`. They are made again each time.
