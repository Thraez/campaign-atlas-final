# DM guide

From an empty atlas to a site your players open, and through your first session. No programming. The words
in **bold** are the words on the screen.

## Before you start

Read this once. It matters more than anything else here.

- The editor runs on your computer only. Players never see it. They get a separate site.
- Everything new is hidden from players. Nothing reaches them until you publish.
- **If the atlas's repository on GitHub is public, anyone can read its files there, your DM notes too.**
  The players' site leaves secrets out, but the files don't. For real secrets, make the repository private
  and give players a [site with a sign-in](PRIVATE-HOSTING.md).

Someone has to set the computer up once: [QUICK_START.md](QUICK_START.md), step 1.

## Start the editor

1. Open the project folder. On Windows, double-click `bin/dev.cmd`. Otherwise type `npm run dev` in a
   terminal.
2. Leave that window open.
3. Open <http://127.0.0.1:8080/atlas/edit> in your browser.

To stop, close the window. Your work is already saved.

## Know the screen

- The buttons on the left are the things you can do. What you pick opens on the right.
- At the top: **Saved**, undo and redo, **Find**, the list that says whose eyes you look through,
  **Preview as players**, **Publish**, and **Keys and help**.
- **Find** (Ctrl+K) goes to any map, note, route or task by name.
- **Map tree** lists every map under the one it lies in, and the notes on no map yet.
- **Ruler**, on the corner of the map, measures between two points. **View** beside it chooses what is drawn while you work.
- Lost? Press **Ocean** at the top left.
- There is no save button. **Not saved yet** means that a field is saved when you leave it.
- **Ctrl+Z** takes back a step, as far back as when you opened the page. After a reload, use **Earlier versions**.
- The editor writes the files in `_atlas` itself, so a comment you put in one by hand goes at the next save.

## Start a new atlas

When there is no atlas yet, the page says **Start your atlas**.

1. Under **Name of your campaign**, type the name of your group of players, such as "Friday Table".
2. Press **Start**. You get an empty ocean and a list of first steps.

Use the group's name, not the name of a place. A campaign's name must not turn up in another campaign's
site.

To begin again when there is an atlas already, stop the editor and run
`npm run atlas:new -- --name "Friday Table" --replace`. The old atlas moves to `backups/`.

## Add a map

A world is a setting. Its maps lie on one ocean.

1. Press **Add map**.
2. Press **Drop map images here, or click to choose**. Use a PNG, JPEG, WebP or SVG.
3. Write a **Name**.
4. Leave **Where does it go?** at **On the ocean**. For your first map, type the **Name of the new world**.
   Later, choose under **World** which one it belongs to, or **A new world**.
5. Under **How wide is the whole map?**, type a number and pick the unit. You need this for distances. You
   can fill it in later.
6. Press **Add map**.
7. Drag the map to its place. A corner resizes it and the round handle turns it.
8. Press **Done**.

## Add a map inside a map

A city inside a continent, or a cellar inside a city.

1. Press **Add map** and choose the picture.
2. Under **Where does it go?**, choose **Inside** and the bigger map.
3. Press **Add map**, drag it to where it lies, and press **Done**. Zooming in there opens it.

To move a map later, press **Map tree** and drag it onto another map, or onto **Ocean** to take it out. With the
keyboard: press Enter on the map there, then choose under **Where it sits**.

For a place you can't see from above, such as a cellar or a portal, you can also let a pin open it: pick the
pin and choose the map under **Opens a map**.

## Put a pin on a map

1. Click the map to open it.
2. Press **Place pin**.
3. Pick a note, or press **New note**. Type a **Title**, choose **What is it about?** and press **Write it,
   then place it**.
4. Click the spot on the map. Or move the map under the cross with the arrow keys and press Enter.

A new note and its pin are two steps, so **Ctrl+Z** takes back the pin first, then the note.

Press **Settings of this pin** to change its name, who sees it or how it looks. Drag a pin to move it.

**A name of its own.** Under **Name on the map** a pin can have another name than its note, for a place in
disguise, say. Players see that name on the map, on the small card when they point at the pin, and on the story it
opens, also when they come to it by a link. If a note has pins with different names, the story has the name of the pin
they pressed; come to in another way, it has the note's title.

The search, **Browse** and the timeline find the pin's name too, and show it beside the title: **on the map: Quiet Inn**.

This doesn't keep the note's title secret. Players who may read the note still find the title in the search, in **Browse**,
in the timeline, in lists such as **Inside**, in links from other notes and in the note's own text. The page's address
often holds it too. The note's other names stand on the card under **aka**. Is the real name a secret? Then make a note
titled with the name players may know, and write the real one in a second note that stays on **DM only**.

**How early it shows**, under **Look**, says from how far out players see a pin. An **Early** pin shows from
furthest out, then **Medium**, then **Late**. The pin itself stays the same size. Where names crowd each other the earlier pin
keeps its name; the others show theirs when you zoom in or point at them. **Automatic** goes by what the pin is about, one step
earlier when it leads to a map.

## A town you can zoom into

You need a pin on the town, seen by your players, and a picture of the town.

1. Click the pin and press **Add a map of this place…**.
2. Choose the picture and press **Add map**. It lies at the pin, named after it, and the pin opens it.
3. Drag it or a corner until it fits, and press **Done**.
4. Press **Show the map to** and your campaign. Read what comes out with it, and press **Show it to**.

Players get it the next time you publish: they zoom in on the town or click its pin.

If there is no such button, a line says what else hides the map, such as fog or a hidden area.

**To show or hide the town later, or without a pin:** pick the map round it. Under **Maps inside it** each town has a box,
such as **Players see Saltmeadow**. With more campaigns there is one for each. Tick it to show the town, clear it to hide it. The town's
own panel has the same box.

While you place it, a line warns you when the town is small. A small town still opens, but the map round it is blurred by then.
Make it bigger than it really is, or put a map of the region between the two.

Players see one name for the town: the pin's. It stands there from far out, until they are in the town. If the pin lies outside the
picture, or players don't get the pin, the map shows its own name.

The map's own name stands over the middle of its picture. If it covers a name painted on the map round it, choose **Above it**, **Below it**,
**Left of it** or **Right of it** under **Its name**, in the panel where you place the map. You see it once
you press **Done** and zoom out. The name of a pin stays at its pin.

The picture's edge fades into the map round it. To change that, open the town and press **Its picture**: under **More** are
**How wide**, **How uneven** and **Cut off the border**, and you can leave out a title or a legend. Maps you had before don't fade until
you tick **Fade its edge into the map round it**.

## Write a note

1. Press **Write note**, or open one from its pin with **Open the note**.
2. Type in the big box. The buttons above it make text bold, make a heading or a list, link to another note
   and add a picture.
3. Fill in a **Summary** if you like, and choose a **Main picture**.
4. To put it on the timeline, write the year, month and day in numbers under **When it happened**, such as `212-04-09`.

To keep a line to yourself inside a note that players read, select it and press **DM only**. It gets `%%`
marks around it, and players don't get it unless you tick it in the list of hidden parts.

A link to another note is written `[[Note name]]`. A link to a note that players don't get doesn't show
them its name.

Ties between notes that are written in a note's file (`relationships`, such as `lives_in`) stay as they are. You can't see
or change them here yet.

One Enter doesn't start a new line: the two lines are joined. Leave an empty line for a new paragraph. For a break within one,
end the line with two spaces or a `\`.

## Show things to your players

Nothing is shown until you say so, and there are up to three places to say it.

**The quickest way for a pin and its note:** pick the pin and press **Show to** with your campaign's name. A window
says first what they will get. Nothing changes for your other campaigns.

**The map.** Pick it (click an empty part of it). Under **Who sees it**, choose your campaign's row:

1. Set the first box to **Players**, or **Players, as a rumour** (they are told it isn't certain).
2. Set the second box to **Found**, or **Found, with fog**.

A map inside another, such as a city, has one tick for both boxes: see [A town you can zoom into](#a-town-you-can-zoom-into). When
pins, notes or other maps come out with it, a window lists them first. A box you can't tick has a line that says what else hides the map.
A box with a dash is set to be seen but something else still hides the map: players get it once that is gone, unless you clear the box.
When you take the fog off it, a message names the map, with an Undo.

Clear the box and the map goes, with its pins, routes and areas. Their settings and its fog stay, for when you tick it again. **Notes are not
hidden with it:** one set to **Players** can still be found by search or a link. A message names those, so you can set them to **DM only**.

**The pin.** Pick it, press **Settings of this pin**, and set **Who sees the pin** to **Players**.

**The note.** Open it and go to **Who sees the note**:

1. Set **The note itself** to **Players**.
2. Set your campaign's box below it to **Players** too.

A pin, route, area or sound stays hidden while its map is hidden, while it is under fog, or while it is inside
a hidden area. A pin or area also stays hidden while its note is. The panel says which.

**A note is separate.** Once it is set to **Players** for a campaign that sees any map of its world, players can
find it by search, even when its pin or its map is hidden. Leave the note on **DM only** until they may read it.
A campaign can hide a note, but never show more than **The note itself** allows.

## See what your players see

At the top, change **Everything (DM)** to **Seen by** and your campaign. Faded or striped things are hidden
from them. Under **Everything (DM)**, stripes mean that no campaign sees it. **Show everything** goes back.

## Cover a map with fog

Fog hides parts of the map picture. Each campaign has its own.

1. Open the map and press **Fog**. Check **Campaign** at the top.
2. Press **Put fog on it**.
3. Choose **Reveal**, then paint with the **Brush**, or draw a **Shape**.
4. **Reveal at once** opens the ground around a pin, along a route, or a whole area: choose it under
   **What** and press **Reveal it**. It is only there when the map has a pin, a route or an area.
5. **Cover again** takes back what you painted.

Fog hides pins, not notes. A note set to **Players** can still be found by search or a link. The panel names
such notes under **Still under fog**. Set them to **DM only** if players shouldn't read them yet.

A map under fog can have the same name as a note these players see. The panel then says that publishing stops,
and what to do. **Hide the note too** sets that note to **DM only** for this campaign, and **Undo** takes it
back. An area linked to the note is then hidden too, with the maps and pins inside it: the panel names what else
goes. When hiding the note is not enough, for example because another note or a map still says the name, there is
no button and the panel says where to look.

## Hide an area

An area is a shape on a map. Use it to hide the pins and routes in part of a map players already know.

1. Open the map and press **Hide area**.
2. Type a **Name**. Under **Hidden from**, leave the campaigns ticked that shouldn't see inside it.
3. Click around the area. Click the first point again, or press **Finish area**.

With the keyboard, go to the map with Tab, move it under the cross with the arrow keys, press Space for each point,
and Enter when it is done. Routes and fog shapes work the same way.

An area doesn't paint over the picture. What is drawn there can still be seen. Use fog for that.

An area hides pins, not their notes. A note set to **Players** can still be found by search or a link. Set it to
**DM only** if players shouldn't read it yet.

A campaign that isn't hidden from the area sees it on the map, with its name. An area can have a note, which
players open by clicking it.

## Draw a route

1. Open the map and press **Draw route**.
2. Click along the way. Click a pin to stop there. It shows the distance and time. Without a **Width of the map** it
   says **No distance yet**, and you can type the width there.
3. Type a **Name** and choose how they **Travel**.
4. Press **Finish route**.
5. To show it, set **Who sees it** to **Players**.

## Add a sound

A sound plays while players look at a part of a map: when it fills at least half of their screen, or when they
zoom in on it as far as they can.

1. Put the file in the world's folder, in `_atlas/audio/`. The **Sound** panel says which folder.
2. Open the map, press **Sound** and choose the **Sound file**.
3. Under **Where it plays**, choose a shape you draw, or an area that is there already.
4. Press **Add sound**.

A new sound is hidden. A sound in an area goes with its area. Players hear nothing until they click
somewhere, and can turn it off. With an `.ogg` file, add an `.m4a` or `.mp3` under **Second file**, for
browsers that can't play it.

Where two sounds lie over each other, the smallest place wins. A place inside another keeps the music round it
until it has its own.

The sea can have a sound too. Open the ocean, unfold **Sound of the sea** and choose a **Sound file**. It plays
wherever no other sound does, on land too, stops where a place has its own, and comes back after. It starts
hidden: set **Who hears it** to **Players**.

## Keep a secret behind a password

The players' site holds the text locked. Anyone who knows the password can open it.

**While the repository is public, anyone can read the hidden text and the password in its files on GitHub.**
Make the repository private before you use this for a real secret
([PRIVATE-HOSTING.md](PRIVATE-HOSTING.md)).

1. Open the note and go to **Secrets for players**.
2. Press **Behind a password**.
3. Type the **Password**, a hint if you want one, and the **Hidden text**.

Capitals and spaces count. A few words are safer than one. Your own files keep the text and password as you
type them.

## Show a hidden part to players

Everything between `%%` marks is hidden. The list of hidden parts lets you show one of them, without changing the
note or your vault.

1. Press **Hidden parts** for a whole world, or open a note and scroll to **Hidden parts**.
2. Find the part. Search for a word, or choose a note.
3. Beside **Players see this**, choose who: everyone, or one character. Then tick it.
4. Publish.

**Everyone** means the players of every campaign that gets the note. In a note they don't get, a tick does nothing.

If the text of a part changes, its tick goes off and the part is hidden again. The list says so. Tick the new text,
and press **Forget the old tick**. While the repository is public, you can't publish before you do.

One character needs a player key, and a private repository (see the next part). Only that character sees the text.

Some parts can't be ticked, and the list says why: a `%%` that isn't closed or stands in code, a part inside another
hidden part, two parts of one note with the same text. A link in a shown part to a note players don't get becomes "…".

## Keep a secret for one character

The players' site holds the text locked. Only that character's key opens it.

**While the repository is public, anyone can read the hidden text in its files on GitHub.** The keys don't
change that. Make the repository private before you use this for a real secret
([PRIVATE-HOSTING.md](PRIVATE-HOSTING.md)).

1. Open a map of the world. In its panel press **Settings of the world**, then **Player keys**.
2. Press **Add character**, type the name, and press **Save keys**. Every character needs a name of its own. Capitals don't count as a difference.
3. In the note, press **For one character** and choose the name.

Keys are saved on this computer only, and in your full copies. Send a key to its player alone.

**Then give GitHub the keys.** GitHub builds the site, and without the keys it leaves these secrets out.

1. In **Player keys**, open **For a site that GitHub builds** and press **Copy for GitHub**. It copies the
   saved keys of every world.
2. On GitHub open the repository, then **Settings > Secrets and variables > Actions**.
3. Press **New repository secret**. Type the name `ATLAS_CHARACTER_KEYS`, paste, and press **Add secret**.
4. **Publish**. If it says there is nothing to send, on GitHub open **Actions > Publish Atlas > Run workflow** and run it on `main`.

- **After you add, change or remove a key**, copy again and replace the secret on GitHub. Then
  on GitHub open **Actions > Publish Atlas > Run workflow** and run it on `main`: **Publish** in the editor sends nothing when only a key changed.
  Until then the site keeps the old key.
- **Publish** reminds you under **Worth a look**. It can't see whether GitHub has the keys, so it says this
  even when they are there. To be sure, open the secret on the real site with the key.
- **Paste the text nowhere else.** Whoever has it can open every one of these secrets. GitHub never shows it
  again.
- **Once your sites are private**, run **Send a private site** instead of **Publish Atlas**, with **send**.
- **To stop:** delete the secret on GitHub, then run **Publish Atlas** there in the same way. The site then leaves these texts out again.
- **The build is red and names `ATLAS_CHARACTER_KEYS`:** something else was pasted. Copy again and replace it.

## Add another campaign

1. Press **Campaigns**.
2. Under **New campaign**, type the **Name**.
3. Under **Its players start with**, choose **Everything hidden** or what another campaign sees.
4. Press **Add campaign**.

With two campaigns, neither may have a name that the other's site says, such as the name of your world: you couldn't publish. If your
first campaign has such a name, the form says so while you type the second's. Give the first one another name right there.

Each campaign has its own visibility and fog. **Notes start** decides what a note does that you haven't set
for them: hidden until you show it, or shown when the note says players.

A public GitHub site holds one campaign, your first. Every other campaign needs a site of its own:
[PRIVATE-HOSTING.md](PRIVATE-HOSTING.md). Deleting a campaign doesn't take its site offline.

## Bring in notes from Obsidian

**Sync is off while the atlas's files are public on GitHub**, because your vault's notes would be public
too. **Check** still works. The panel says how to turn Sync on: make the repository private, then set
`"hosting"` to `"private"` in `atlas.config.json` and `atlas.next.config.json`. After that, players need a
[site with a sign-in](PRIVATE-HOSTING.md).

1. Press **Sync**.
2. Type the **Vault folder on this computer** and choose **Goes to the world**. The atlas remembers both.
3. Under **Who gets the notes of each folder**, choose **Players**, **DM only** or **Don't read**. They start on **DM only**, but
   `01_Lore` and `02_Regions` start on **Players**. **Folders inside**
   lets a folder deeper down have its own. The atlas remembers it, so you do this once. Press **Check**.
4. Read the list. For each note you can **Read the text**, or change the type, who sees it or the folder.
   In a text, what players don't get is marked **Hidden from players**. The first line says what it does, such as "3 new for players, 1 taken away. 5 for you only."
5. Press **Sync** with the number of notes. **Undo this sync** takes it back.
6. Press **Place them** to put the new notes on a map.

**The folder decides, so most notes need no click.** A note you move to a folder for players goes to them at the next
publish. One you delete, or move to a folder for the DM, is taken from them. If you changed that note in the atlas, your text
stays and only the players lose it. A new folder is DM only until you choose for it. One inside another goes by the folder it is in.

Sync remembers which folders were hidden at the last **Check**, by your choice or under **Never read**. If one of them is gone, it may have another
name. So new folders inside one for players are DM only until you choose for them. If you renamed the folder, choose **DM only** for the
new name. Press **Forget** only if you deleted it. If notes would go to players then, it says how many and asks first.

A note that was DM only and moves into a folder you never chose for stands first in the list, without a tick. Tick it if players may read it.

If a note for players says the name of something hidden, the list says which name. You can't publish while that name is hidden:
change the sentence in Obsidian and sync again, or let players see what has that name. **Hidden parts** says the same beside a part you ticked.

After you change who gets a folder, press **Check** before you publish: Publish asks for it. If notes that only you have are missing
then, or empty, Sync names them. Wait until your vault has finished downloading and check again. If you deleted them, press **Yes, it's gone**
(**This is my whole vault** when there are many). Until then their names stay hidden from players. After a check of another
vault by mistake, Sync asks the same about the notes in that one, once. A note you only renamed stands under
**Renamed**, and its old name stays hidden too. Sync asks about it only when a note for players still says the old name, or when it can't
tell which note it was.

Sync leaves a note unticked and says why when:

- many notes are gone at once: your vault may still be downloading;
- a note is gone, and it may only have been renamed, was synced on another computer, or you changed it in the atlas;
- a note is gone, and has settings of its own in the atlas, such as who sees it in each campaign;
- you changed a note in Obsidian and in the atlas;
- a picture in a note for players has a name that another picture in your vault has too, and one of them is yours only. Write
  the one for players with its folder in Obsidian, such as `![[01_Lore/Images/map.png]]`;
- a note is now in a folder for players, but the atlas can't tell whether you hid it yourself.

A note you untick stays unticked until it changes in your vault. When that leaves players with a note your vault hides, it
stands first in the list each time, under **Players still have these**.

If a tie, an area or a route that players see points at a note they lose, you can't publish until you change that. The
list says so before you sync, and what to change.

To hide a part of a note, put `%%` before and after it. You can show it later with
[Hidden parts](#show-a-hidden-part-to-players). `#dm-only` or a `[!dm]` callout hides nothing here: Sync
asks you to look at such a note first. **Paste notes**, the note itself and **Publish** warn you too.

When you rename a note in Obsidian, its web address gets the new name too, unless it was published before, your maps use it, or GitHub can't be reached.
The list then says that the address keeps the old name. Players can find it there, so change it if the old name gives something away.

A note from your vault is changed in Obsidian and synced again. Sync never changes your vault. Its place and
which campaigns see it stay yours to choose here.

## Paste notes in

For text that isn't in a vault.

1. Press **Paste notes**.
2. With more than one world, choose the world they go to.
3. Paste the text and press **Add this text**, or drop `.md` files.
4. Check each **Title**, **Type**, **Who sees it** and **Folder**.
5. Press **Import** with the number of notes.

In a public repository these files are public too. Paste only what anyone may read.

## Preview as players

1. Press **Preview as players**, and pick the campaign if it asks.
2. Wait. It builds their real site and checks it. This takes a few seconds. The first time it takes
   about a minute.
3. Click around as a player would. Try **Secrets**.
4. Press **Back to editing**.

Do this before every first publish of something you are unsure about.

## Show the map on a big screen

The table window is a second window with what one campaign's players may see, for a TV or a projector. It
follows you while you work in the editor.

1. Press **Table** in the top bar, and pick the campaign if it asks.
2. Press **Open the window**. Drag that window to the big screen and click it once for full screen.
3. Wait until the map is there. The first time takes about half a minute, and the big screen says so; after that, a
   few seconds.

A bar in the editor says what the table shows, and has:

- **Follow me**: the table goes where you go and opens the card of the place you pick. What you change comes by
  itself, after the safety checks. That takes some seconds. Change a note whose card is open, and the card closes
  and comes back with the new text.
- **Hold still**: the table stays where it is while you look around or prepare. When a change is ready, the bar
  says **Ready to show**. Press **Show now** and it is there in about a second.
- **Blank**: the table is dark at once. Press it again to go back.
- **Close**: you are done. The window goes dark and shows nothing more. Leave it open, press **Table** next time,
  and it carries on by itself.

The card has a name and the note's summary, no more. The name is the one on the pin, as in **A name of its own** under
**Put a pin on a map**.

Go to a place your players don't have, and the table stays where it was. Only you are told. The same goes for a pin or
an area you hid, also when its note is one they may read. Open such a note from a list and its card stays away too: pick
a pin they have.

**Blank first when it matters.** When you hide something, or change a name or a picture, the table goes dark
by itself until the new version is ready. But that comes just after your change, not before it. So press
**Blank**, make the change, look at **Seen by** yourself, and only then end **Blank**.

On **Hold still**, a new name or picture leaves the table dark until you press **Show now**. After a hide it comes
back by itself, unless something new is waiting too. The bar always says when the table is dark.

When you change a note's text, the map stays and that note's card closes. A window you open or reload then is dark
until the new version is up. On **Hold still**, that is when you press **Show now**.

To have a reveal ready in time, press **Hold still** beforehand, make it, and press **Show now** when the moment comes.

If the editor's server stops and starts again, the window finds it by itself. It is dark while the map is made anew, and
on **Hold still** until you press **Show now**.

## Publish

Once, on GitHub: open **Settings**, then **Pages**, and set **Source** to **GitHub Actions**.

Then each time:

1. Press **Publish**. It builds every campaign's site and runs the safety checks. This takes a few minutes.
2. Read **What changes for players**. Open each campaign. If something is there that you didn't mean, press
   **Back to editing**. It also says which campaign needs a site of its own.
3. Read **Worth a look**. None of it stops you.
4. When it says **Every check passed**, press **Send to GitHub**. It sends your atlas and nothing else. Players don't see it yet.
5. Press **Open it on GitHub**. There press **Create pull request**, **Merge pull request** and **Confirm merge**.
6. Wait about ten minutes. Most of that is GitHub running the app's tests again. **Actions** on GitHub shows when it is done.

For a site with a sign-in, also run **Send a private site** on GitHub
([PRIVATE-HOSTING.md](PRIVATE-HOSTING.md), part 10).

## Send your players the link

A public site is at `https://<your GitHub name>.github.io/<repository name>/`. Open it yourself first, on a
phone too. Then send the link, with [the players' page](PLAYER_GUIDE.md) if you like. With a sign-in, send the address of that campaign's site.

Players need no account for a public site. It works on a phone, and offline after the first visit. After
you publish again, a player gets the new version by itself when they next open the atlas. One who is already
reading is asked, **The atlas has changed. Refresh to see it.**, and stays on their page until they press
**Refresh**.

## Your first session

**The day before**

1. Show the starting map, its pins and their notes to your campaign.
2. Run **Preview as players** and click through it.
3. **Publish**, and merge.
4. Open the live link. Send it to your players.

**At the table**

- Players open the link on their own screen. They pick a pin or search.
- You need nothing running for that. With a big screen, start the editor and
  [open the table window](#show-the-map-on-a-big-screen): there a reveal shows within seconds.
- On the players' own screens a reveal shows only after you publish and merge. That takes some minutes, so it is
  better done after the session.

**After the session**

1. Choose **Seen by** and your campaign.
2. Show what they found: pins, notes, areas. Paint the fog back.
3. If a change shows more than you may expect, a message names it, with **Undo**. It goes when you do something else,
   though never within ten seconds.
4. **Preview as players**, then **Publish**.

## Back up your atlas

1. Press **Earlier versions**.
2. Press **Make a full copy (zip)**. The zip is in the `backups` folder, with pictures and sounds.
3. Keep a copy on another disk. It holds your secrets, so don't share it.

To use a copy, run `npm run atlas:restore`. It lists your copies and shows the command that unpacks the newest
one into a new folder. Run that, and it tells you what to copy where. Your atlas is left alone.

## Go back

- **Just now:** **Undo** (Ctrl+Z).
- **Earlier:** **Earlier versions**. Pick a time, open **See what differs**, tick what you want back, and press
  **Bring back what is ticked**. What was added since then is removed when you tick it. You can undo that too. Earlier versions are on this computer only and hold no
  pictures.
- **Kept at a conflict** in that list means that two texts of one thing met. This is the one you didn't take.
- **To delete a map:** pick it and press **Delete map** at the bottom of its panel. An empty map goes at once.
- **To delete a world:** first delete its maps and notes. Then open **Settings** of the world and press **Delete world**.
  For both, **Undo** brings it back.
- **A deleted note** is also in the `archive` folder of its world.
- **Something is already online:** set it to **DM only** and publish again. In a hurry, on GitHub go to
  **Settings**, **Pages**, **Unpublish site**. To return the whole atlas to how it was, open the merged pull
  request and press **Revert**.

A player may still have what they already saw, and it stays in the history of a public repository.

## When something is refused

| What you see                                           | What to do                                                                                                                                                                                                 |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Not saved**                                          | Is the window with `npm run dev` still open? Then press **Retry**.                                                                                                                                         |
| A note or map **changed in another window or program** | **Reload** takes that version. **Keep mine** puts yours in its place. The other one is under **Earlier versions**.                                                                                         |
| **The editor can't open the atlas**                    | It names the file. Undo your last change to it, or take the file from a full copy.                                                                                                                         |
| **This can't be published yet**                        | Read the first problem. **Show in editor** takes you there. Fix it and press **Check again**.                                                                                                              |
| A tick for a hidden part blocks publishing             | Its text changed or its note is gone. Open **Hidden parts** and press **Forget**.                                                                                                                          |
| Notes from your vault block publishing                 | The atlas is public. Make it private, or press **Remove** under the message. Your vault stays as it is. Once the atlas is private, **Sync** can bring the notes back. **Earlier versions** has their pins. |
| **Sync is off for now**                                | See [Bring in notes from Obsidian](#bring-in-notes-from-obsidian).                                                                                                                                         |
| Sending to GitHub fails                                | The message says why: no network, not signed in to git, or other changes on this computer. Nothing is lost.                                                                                                |
| A button is greyed out                                 | Something is missing above it, such as a name.                                                                                                                                                             |
| The site is still the old one                          | Look at **Actions** on GitHub. A red run published nothing, and the old site stays. Then reload the site.                                                                                                  |

If a message stays unclear, copy it, or use **Copy report** on the Publish page, and give it to whoever helps
you. The report can name hidden things, so don't send it to players.
