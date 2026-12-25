# R-119 "Hide the note too" in the Fog panel

Status: in progress
Blocked by: none
Size: S
Branch: `owner-decisions`

Isak chose this on 2026-12-25 (R-117, question 6). Fog over a map hides the maps inside it. When players have a note with the
same name as such a map, publishing stops (ADR-0004, rule 8), and the Fog panel says so (R-110). That rule stays.

## What to build

- A button **Hide the note too** next to that message. It sets the note to DM only, in one step that Undo takes back.
- When several notes are named, each has its own button.
- When the note can't be changed that way, no button: the message says what to do instead.
- Nothing is shown to players by this button, ever. The publish check doesn't change.

## Done when

After one click the message is gone, a player build passes, and neither the note nor its name is in it. Undo brings back both
the note and the message.
