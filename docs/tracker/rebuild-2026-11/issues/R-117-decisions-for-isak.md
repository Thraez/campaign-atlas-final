# R-117 Nine decisions for Isak

Status: done (all nine answered, 2026-12-25)
Blocked by: none
Size: S (the answers; what each one costs to build stands with it)
Branch: `decisions` (a suggestion)
Model: Opus

**Answered by Isak, 2026-12-25: 1 a, 2 a, 3 b, 4 b, 5 a, 6 b, 7 b, 8 b, 9 a.** To build: 2 and 4 in R-118, 3 in R-121, 6 in R-119,
8 in R-120. Small is under a day, middle one to three, large more
(guesses). Dates are from [`RELEASE.md`](../../../RELEASE.md). 2 and 4 are built in [R-118](R-118-sync-by-folder-and-hidden-parts.md), before the first real Sync.

## Why it matters

Each of these changes what players can see, or what the DM has to do. Until there is an answer, all stays as it is.

## 1. Should `#dm-only` and `> [!dm]` in the vault hide text by themselves? By 22 January

- **Today:** they hide nothing. Sync leaves such a note unticked and says why (`importPlan.ts:641`,
  `unknownDmMarks.ts`). If the DM ticks it as it is, players can read that text after the next publish.
- **a. No, as now.** The DM changes the marks in the vault, or lets the note in as DM only. Nothing to build.
- **b. Yes.** `> [!dm]` hides its own box. `#dm-only` hides the whole note. A heading "DM notes" still only leaves the note
  unticked, because nobody can tell where that part ends.
- **Answered: a, stays as now** (Isak, 2026-12-25): the way the vault marks hidden text is the way it has to be. The vault
  uses `%% ... %%`, which the atlas already hides, and neither of these two marks. b was recommended before that was checked.
- **Cost:** middle. Sync, the build and the scans must all read the marks the same way.

## 2. A vault note moves to a DM-only folder. Do players lose their copy by itself? By 22 January

- **Today:** no. If Sync reads the new folder, the note is held, unticked (`stagingState.ts:375`). If it doesn't, the note is
  listed as gone, unticked (`importPlan.ts:706`). Players keep the old copy until the DM ticks it.
- **a. Yes, ticked from the start.** A held one becomes DM only. A gone one goes to the archive, as a tick does now. The
  DM can untick it. Players lose it at the next publish.
- **b. No, as now.** The DM has to notice the line.
- **Answered: a, and without any tick** (Isak, 2026-12-25), see R-118. Moving a note there most likely means "hide this". Sync can't see why a note is gone, so deleted notes
  would be ticked too. A vault that has only partly downloaded could tick many: above some number, leave them unticked and ask.
- **Cost:** small.

## 3. May the picture of a fogged map lose a little quality? By 22 January if phones should have it, else 21 February

- **Today:** no. The picture is a PNG without loss (`redactFogMap.ts:138`). One of 8192 x 6144 is 20 MB, about 17 seconds on
  the slow line of R-108. A small copy shows meanwhile. Maps without fog aren't part of this question.
- **a. No.** Sharp labels, long wait.
- **b. Yes, but only with fewer colours, still as a PNG.** The small copy is made like that already. Players may see slightly
  rougher colours. What is under the fog is wiped again afterwards, and the scans check it.
- **c. Yes, as WebP or JPEG.** Probably the smallest. But WebP put colour under the fog when R-108 tried it.
- **Answered: b, once Isak has seen both pictures** (Isak, 2026-12-25: "all as recommended"). See [R-121](R-121-smaller-fog-pictures.md).
- **Why:** b, after Isak has looked at one real map both ways. Never c. How much b saves on a full picture is not
  measured. The small copy went from 2.2 to 0.6 MB, and from 7.8 to 1.5 MB.
- **Cost:** small to middle.

## 4. New text in a note that is DM only in the vault, but set to Players in the atlas: wait for a tick? By 22 January

- **Today:** no. It comes in ticked, also with the command (R-73, call 15; `stagingState.ts:365`). A secret written into such
  a note, without `%%` around it, reaches players at the next publish.
- **a. Yes, wait.** The line shows the new text, and the DM ticks it. One more click each time such a note changes.
- **b. No, as now.** Fewer clicks, and the DM has to remember which notes these are.
- **Answered: b, no tick** (Isak, 2026-12-25). The folder says who sees a note, and `%%` hides a part of it. See R-118.
- **Cost:** small. It was held before R-73, and one test has to change back.

## 5. Two additions to the world file: a note's own picture, and a name for a map's picture. By 21 February

- **Today:** both work already, and wait for a yes in ADR-0003. The first gives a picture to a note that came from the
  vault. Players see it only where they see the note. The second is a label for the DM, and is never built into a site.
- **a. Yes to both.** Nothing changes on screen. The two addenda become "accepted".
- **b. No to one or both.** It is taken out again, and the DM loses that field.
- **Answered: a, for the two named here** (Isak, 2026-12-25: "all as recommended"). The third addendum (R-83) stays "proposed".
- **Why:** neither shows players something new by itself.
- **Cost:** none for a, small for b. A third addendum, pins that open a map (R-83), is also still "proposed". Say "5 a, all three"
  to accept it too.

## 6. A map and its own note share a name, and fog hides the map. Should publishing still stop? By 1 February

- **Today:** yes. Fog over a bigger map hides the maps inside it. If players have a note with the name of such a map,
  publishing stops (ADR-0004, rule 8). The Fog panel says so at once (R-110). The DM renames one, hides the note or moves the fog.
- **a. Stay as strict.** Safe, but in the way during a session.
- **b. Stay as strict, and add a button "Hide the note too"** next to that message in the Fog panel.
- **c. Let it through** when the note belongs to the map. Players can then read the name of a place they haven't found.
- **Answered: b** (Isak, 2026-12-25: "all as recommended"). See [R-119](R-119-hide-the-note-too.md).
- **Why:** the rule keeps its promise, and the way out is one click.
- **Cost:** small for b, middle for c, because the scans would need an exception.

## 7. A "we moved" page at the old address, once the site is private? By 22 January

- **Today:** none. The guide closes the old site, and its address then says 404 (`PRIVATE-HOSTING.md`, part 9).
- **a. Yes.** One empty page: "The atlas has moved. Ask your DM for the new address." No link, no names. It needs a public
  place of its own, since the atlas's repository becomes private. The guide's check for a 404 has to change with it.
- **b. No.** The DM sends players the new address, with the text that is in the guide.
- **Answered: b, no page** (Isak, 2026-12-25: "all as recommended").
- **Why:** it is one group, and they get a message anyway. Nothing public is left to look after.
- **Cost:** none for b. Small for a, plus some clicks for Isak.

## 8. Should the installed app update itself, or ask first? By 21 February

- **Today:** it asks: "The atlas has changed. Refresh to see it." (`OfflineStatus.tsx`, `vite.config.ts:113`). "Later" closes the message.
- **a. Ask, as now.** A player who keeps pressing "Later" can stay on an old version for a while.
- **b. By itself when the app is opened, ask while somebody is reading.** Nobody loses their place.
- **c. Always by itself.** The page may reload in the middle of a sentence.
- **Answered: b** (Isak, 2026-12-25: "all as recommended"). See [R-120](R-120-updates-by-itself.md).
- **Why:** players get what the DM changed, also when something was taken away.
- **Cost:** small. It needs a try on a real iPhone and a real Android phone.

## 9. What may GitHub do on a schedule, by itself? By 22 January

- **Today:** one thing: every Monday it looks for known holes in the packages (`npm-audit.yml`). Publishing also runs all tests
  at each merge, but the guide turns that workflow off at the switch. The guide counts about 2,000 free minutes a month for a
  private repository.
- **a. Keep the Monday check, and nothing else on a schedule.** A few minutes each month (a guess).
- **b. Only by hand.** Costs nothing, and is easily forgotten.
- **c. Remove it.** Then the local check has to do it.
- **Answered: a** (Isak, 2026-12-25: "all as recommended").
- **How:** keep the Monday check, and keep the tests at publishing until the switch. After it, **send** builds and scans but doesn't run
  the tests. They run on the DM's computer before a merge.
- **Cost:** none.

## Out of scope, steps and tests

- Out of scope: building any of this here, and the other open choices in `docs/TODO.md` (the world's name, player keys).
- Steps: 1. Isak answers. 2. Write the answers below, with the date. 3. Update ADR-0003 for 5, close agent-retro/03 for 9, and
  take the answered lines out of `docs/TODO.md`. 4. One ticket for 2 and 4 together, since both are Sync. Small ones for the rest.
- Tests, in those tickets: 1, 2 and 4 in the rehearsed first Sync (R-106), with a player build and the scans. 3 with the fog scan.
- Done when: all nine have an answer here, and each "yes" that needs building has a ticket.

## Checked and guessed

Read on 2026-12-25: the files named above, the workflows, R-73, R-106, R-108, R-110 and R-111. Nothing was run. Guesses: the
costs, the minutes in 9, what b saves in 3, and how phones behave in 8.
