# R-111 Private hosting, rehearsed

Status: done (merged 2026-12-25)
Blocked by: none
Size: S
Branch: `hosting-rehearsal`
Model: Opus

The switch to a private repository and a sign-in per campaign (H-02 to H-04, ADR-0007) is the owner's, by 22 January.
This went through [PRIVATE-HOSTING.md](../../../PRIVATE-HOSTING.md) without an account, on 2026-12-25: each step against the
workflows, the code and the official pages of GitHub and Cloudflare. Both worlds were built and scanned as the workflow
does it, and `check` ran for each campaign with invented project names.

## Found and fixed

- **A false alarm after sending.** A new upload has a new address, which may not answer at once. The check called that
  "strangers may be able to open it. Delete the project". Silence is now asked again for about half a minute, and then says
  "could not be checked, run `closed`". An address that does answer without the sign-in is still the alarm, at once.
- **A step nobody could do.** Part 8 asked for a sound of `sandbox`, which has none. It now names a picture of `sandbox`
  and a sound of `main`.
- **One policy for two campaigns.** Cloudflare's policies can be shared, and a change counts everywhere. The guide now asks
  for one of its own per campaign.
- **The old site could come back.** Turning Publish Atlas off doesn't stop a run that is going. The guide waits for it.
- **The order of the switch.** The real world goes to its new address first, then the old site closes. So there is no gap.
- **The address may differ** from the name when that was taken. The guide reads it from the run.
- Cloudflare has a newer screen for making a key. Both are described.
- New: times, costs, what a player sees, a text for players, what to do when a run isn't green, and what stays readable.

## Held as it should

- Before the sign-in is on, only an empty page is up. `send` refuses while any address is open.
- Built sites: test world 41 and 36 files, 2 MB each; real world 45 files, 16 MB, the biggest file 2.4 MB (limit 25 MB).
- The public repository has no forks. The packed Pages sites expire after a day. No synced note in the history.
- Wrangler 4.85.0 still asks for Node 20.3 or newer, which the repo has.

## Known limits

- Never run for real: the clicks, wrangler's upload, the Cloudflare API, and the installed app behind the sign-in on a phone.
- An atlas installed from the old `github.io` address keeps its stored copy. The guide asks players to delete it.
- The names of the picture and the sound in part 8 come from the test world's bytes. They change when those files change.
