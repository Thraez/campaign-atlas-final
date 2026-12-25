# R-121 Smaller pictures for fogged maps

Status: in progress (the comparison; then Isak looks)
Blocked by: Isak, after the comparison
Size: S to M
Branch: `fog-picture`
Model: Opus for the build, since it writes pictures players receive

Isak chose this on 2026-12-25 (R-117, question 3): the picture of a fogged map may be a PNG with fewer colours, once Isak has
looked at one real map both ways. Never WebP or JPEG. Maps without fog stay as they are.

**Built already (2026-12-25), whatever Isak chooses:** the sharp picture is packed tighter, every pixel the same. Measured in the
comparison: 2.46 MB instead of 2.89 for a real map, 35 instead of 78 MB for the same one stretched to 8192 wide.

## Steps

1. Make a comparison: one real map with fog, as now and with fewer colours, with the sizes. Outside the repository. **Isak looks.**
2. Build it in `redactFogMap.ts`. After the colours are reduced, what is under the fog is wiped again.
3. Tests: no pixel under the fog has anything of the map in it, also at the edge of the fog. The fog scan runs on the finished file.

## Done when

The published picture is clearly smaller, Isak finds it good enough, and the scans pass.
