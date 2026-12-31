# Release plan

Written 2026-12-25 by the Atlas owner session. Isak set the dates the same day; the cuts are Isak's to change too. What "working"
means is in [`GOALS.md`](GOALS.md); the order of daily work is in [`TODO.md`](TODO.md), which follows this file.

- **MVP, 1 February 2027:** a first session at the table with the real world. The site is private, one
  campaign's players sign in, and the real notes and the Tidemarrow map are in it.
- **Release 1.0, 28 February 2027:** the atlas has held up in at least two sessions, the old editor is gone,
  and nothing on a player's screen looks unfinished.

The MVP hangs on the owner's part of private hosting (H-02), which Isak does later. It should be done by about
22 January, so that ten days are left for the switch, the first Sync, the map and the phones.

If time gets short, this gives way first, in this order (Isak, 2026-12-25): extra polish for phones, removing the old
editor, moving water.

Scores: how much it is needed, 5 is "no release without it", 0 is "not at all".

## Must

| What                                                                  | Ticket           | Team          | MVP | 1.0 |
| --------------------------------------------------------------------- | ---------------- | ------------- | --- | --- |
| Follow-ups of the switch: names with odd spacing, state documents     | R-102, R-103     | Safety        | 5   | 5   |
| Private hosting: accounts, sign-in, test as a player, repo private    | H-02, H-03, H-04 | Hosting       | 5   | 5   |
| First real Sync of four vault folders, looked over before it is saved | tidemarrow/01    | Content       | 5   | 5   |
| One endless canvas: zoom from the ocean into cities and taverns       | R-123            | Player polish | 5   | 5   |
| Maps blend into one sea                                               | R-122            | Player polish | 5   | 5   |
| Tidemarrow map with its 16 pins                                       | tidemarrow/02    | Content       | 5   | 5   |
| Try on real phones: iPhone and Android, sound, offline, sign-in       | H-02             | Player polish | 5   | 5   |
| Remove the sample content                                             | tidemarrow/03    | Content       | 4   | 5   |
| The world's name, in the site, the icon's label and the addresses     | audit-2026-10/05 | Content       | 3   | 5   |
| Remove the old editor (steps 1 and 2 done, 2026-12-31)                | R-70             | Editor        | 1   | 5   |
| Fix what the first sessions show                                      | new, after MVP   | Editor        | 0   | 5   |

## Should

| What                                                                 | Ticket         | Team          | MVP | 1.0 |
| -------------------------------------------------------------------- | -------------- | ------------- | --- | --- |
| Release polish round (list below)                                    | new            | Player polish | 2   | 4   |
| A backup put back once, for real, with the owner watching            | new            | Safety        | 3   | 4   |
| Package updates                                                      | R-95           | Tooling       | 2   | 4   |
| What GitHub may spend on checks (private repos have a monthly limit) | agent-retro/03 | Tooling       | 3   | 3   |

## Could

| What                                                   | Ticket            | Team          | MVP | 1.0 |
| ------------------------------------------------------ | ----------------- | ------------- | --- | --- |
| Take out the old content format's code                 | R-70 steps 2 to 4 | Tooling       | 0   | 2   |
| A map reveals itself the first time a player enters it | R-115 (built)     | Player polish | 0   | 2   |

## Won't, for 1.0

- Data file, embedding and connectors for other apps (R-80 parts 2 to 4): first a real app that needs them.
- Tiles for huge maps (ADR-0008), unless a real map is slow on a phone.
- Vite 8 with Vitest 5, story tours.
- The editor on Linux (Isak, 2026-12-25). GitHub publishes from Linux, so the tests do have to pass there.
- One client for reading and saving (eval-2026-10/39) and the old editor's player lens (arch-2026-11/03): both go
  went away with the old editor and are closed.

## Release polish round

1. The first ten seconds of a new player: what they see, what they may do, on a phone and on a computer.
2. Every empty, loading, offline and error screen says what happened and what to do.
3. Speed on a middling phone with the real maps, measured.
4. Keyboard, zoomed text and a screen reader, on the player site.
5. One page for players: written, `PLAYER_GUIDE.md`. To read once more after the sign-in exists.
6. A version number and a short list of what is new.

Left out: a picture when a link is sent in a chat. Chat apps can't read a page behind the sign-in.

## Order

1. Now to 22 January, nothing here waits for the owner: what in the tables needs nobody. Done on 25 December:
   the polish round, R-105, links that last (R-107), a rehearsed first Sync (R-106), big worlds on a phone (R-108).
2. By 22 January, the owner: the hosting steps and the world's name.
3. 22 January to 1 February: the switch to private, the first Sync, the Tidemarrow map, phones. MVP.
4. 1 to 21 February: two sessions and the fixes from them. The old editor goes once it is no longer missed.
5. 21 to 28 February: only fixes. A last safety review and full gate, then 1.0.
