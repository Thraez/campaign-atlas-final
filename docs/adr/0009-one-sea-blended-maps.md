# 0009. One sea: maps that blend into the ocean

Status: accepted in outline by Isak on 2026-12-25 ("how you do it is up to you, it has to be a rigid scalable system we
can use for a long time and add functionality to, tune a lot"). The choices below are provisional calls by Claude.

## Context

Isak wants every continent and map in one huge world map: the background looks like a real ocean, and the sea in each
picture runs over into it, colours included. Today a map is a rectangle with a hard edge on a flat blue.

A plain soft edge is not enough. Real map pictures have an ornamental frame, a title plate, a legend and a compass, and
land often runs up to the frame. A sketch on six real pictures (`docs/tracker/rebuild-2026-11/assets/R-122-sketch.mjs`)
showed what works: find the land, leave the frame and plates out, keep the picture's own sea and fade it only near its
edge, give cut-off land a rough coast, and let each picture's sea colour flow out into the shared sea.

## Decision

**The picture is never changed.** Blending is a recipe: a few settings per picture in `world.yaml`, and a few for the sea.
From picture and recipe the build works out the result. Change the recipe and it is worked out again.

**One engine, two users.** `scripts/atlas/ocean/` holds pure functions with no knowledge of files, campaigns or screens.
The build and the editor's preview call the same ones, so what the DM sees is what players get.

| Step        | In                                             | Out                                                        |
| ----------- | ---------------------------------------------- | ---------------------------------------------------------- |
| `landMask`  | pixels, recipe                                 | which pixels are land, sea or left out                     |
| `edgeAlpha` | mask, recipe                                   | how much of the picture shows at each pixel                |
| `coastGlow` | mask, recipe                                   | the light along the coast, only where land was cut         |
| `seaTint`   | the shown sea of every picture, its place, sea | one small picture of the sea's colour for the whole canvas |

Each step is one file with one job. A new effect (depth, currents, ice, another way to find land) is a new step or a new
value of a setting, not a change to the others. `engine: 1` is written with a recipe, so a later engine never changes how
an old map looks unasked.

**Settings.** All optional, checked by the strict schema, with a default for each. No `blend` means exactly today's look.

```yaml
# world.yaml, on a picture (layer)
blend:
  engine: 1
  trim: 0.05 # how much of each side is frame
  leaveOut: [] # shapes to drop: title, legend, compass (fractions of the picture)
  fade: 0.07 # how wide the sea fades at the edge
  coast: 0.5 # how rough the coast is where land was cut; 0 is a straight cut
  glow: 0.6 # light along that coast
  land: auto # or a number: how blue a pixel must be to count as sea

# atlas.yaml, on the ocean
ocean:
  sea: default # the style, as today
  color: auto # or a hex colour: the base far from every map. auto takes it from the maps
  reach: 0.5 # how far a map's sea colour flows out
  texture: 0.4 # how much the water shows
```

**What ships.** The blended picture goes out as lossless WebP with transparency, made from the original, at the size it
has. The sea's colour goes out as one small picture for each canvas (the ocean, and each map that holds several blended
pictures). The browser only stacks pictures: no masks, filters or canvas work while the player moves the map. The texture
is one small repeating tile for all.

**Works at both levels.** A map on the ocean, and several pictures inside one map, use the same recipe and engine. A map
that holds several continents today needs no moving.

**Results are kept** under a key made of the picture's hash, its recipe and the engine's number, so an unchanged map
costs nothing in the next build.

## Decided while building part 1

- **A tint for every canvas with a blended picture**, not only with several. It is clear where the base colour is alone,
  and the base colour goes out beside it as `ocean.color` or the map's `oceanColor`. A map's own `oceanColor` wins.
- **The light along the coast is baked into the picture**, in one fixed colour. `trim` and `fade` are parts of the
  longest side, and `leaveOut` holds polygons.
- **`land: auto` is a fixed number**, the same for all pictures.
- **A fogged picture stays PNG.** The fog scan reads `.fog.png`, and that rule was not loosened.
- **The edge of fog is not a coast.** It gets no rough line and no light, and the noise is seeded from the picture as it
  ships, after fog.
- **What a picture shows only in part keeps its own softness**: the soft edge of fog, or a picture with transparency. Such
  a pixel says nothing about land, sea or colour and gets no light, but it shows as much as it would without a recipe.
- **A picture without fog over 16383 px on a side can't be blended** (WebP's limit). The build stops and names the map.
- **`ocean.colorFromMaps` marks a base colour the DM didn't choose**, so the list of changes before publishing names the
  map that changed and not the ocean.
- **A picture with no sea to show changes nothing** in the tint, not even its size.
- **A new look needs a new engine number.** Kept results are keyed on it, so a changed engine with the old number would
  give old pictures.
- **Memory:** the engine works at 1536 px at most, but the lossless encoder needs about 1.5 GB for a picture of 8192 px.

## Player safety

- The engine runs per campaign, after fog, on the redacted picture and only on maps and pictures that ship to that
  campaign. A pixel under fog is neither land nor sea: it is left out of the mask, the coast and the sea's colour.
- So a hidden map or land under fog can't show through a coast line, a glow or a tint. A build test proves it: the output
  with a hidden map is byte for byte the output without it, and changing pixels under fog changes nothing that ships.
- The recipe itself does not ship. The fog scan reads the finished, blended files.
- A picture with fog stays PNG as today.

## Not chosen

- **Masks or shaders in the browser.** Heavy on phones, and the untrimmed picture would ship.
- **Changing the uploaded picture.** Can't be tuned later, and destroys the original.
- **One flattened world picture.** Must be made anew for each change, can't be sharp when zoomed in, and maps would no
  longer be things of their own with a name, a story and visibility.
- **A model that recognises maps.** Not repeatable, and a heavy dependency. Colour and shape are enough for the sketch's
  six pictures. Where they are not, the DM draws a shape.

## Addendum, 2026-12-26: engine 2, the water is painted anew

Isak looked at the first blend and wanted the sea "more consistent with the ocean", going evenly from the shore to the
deep, with no sharp lines. Engine 1 keeps each picture's own sea and fades it, so two painters' seas stay visible as two.
Engine 2 keeps only the land. The choices below are provisional calls by Claude.

**Engine 1 stays as it is, to the byte** (`engineOne.test.ts`). A recipe that names engine 1 keeps it. A recipe that names
none, and every new one, gets engine 2. The editor has a button that changes a picture over.

**How it works.** Lengths are in thousandths of a picture's longest side.

| File            | What it does                                                                                             |
| --------------- | -------------------------------------------------------------------------------------------------------- |
| `findSea.ts`    | which pixels are water, whatever its colour                                                              |
| `shore.ts`      | which land shows, how far each spot is from its coast, the names in the sea, the fine lines at the shore |
| `water.ts`      | the colours from shore to deep, from the maps' own sea by its distance to the coast                      |
| `grain.ts`      | a small repeating picture of ripples, made from numbers (see "calm water at every zoom" below)           |
| `paintShore.ts` | the picture: land, a sandy rim where land was cut, names, and the water close to the coast               |
| `softSea.ts`    | the one picture of the sea under all of them, down to the deep                                           |
| `softMaps.ts`   | (in `build/`) what the pictures of one map share: one set of colours, each other's coasts                |

- **No line at a picture's frame.** A picture holds water only up to 32 thousandths from its coast and is clear beyond, and
  always clear at its frame. Up to there both layers take their colours from the same scale. The canvas's own deep colour
  comes in only further out, in the sea under the pictures.
- **Both engines on one canvas.** The sea that engine 1 makes for its pictures lies under engine 2's. When no picture of
  engine 2 shows a coast there (only open sea is seen), engine 1's sea ships as it is, over engine 2's deep colour.
- **Several coasts add up softly**, so there is no crease in the middle of a strait.
- **The sea's picture is 2560 px at most** and ends in exactly the canvas's plain colour. The grain is a repeating
  background that Leaflet moves like any picture, so nothing is worked out while the map moves. With a grain the page draws
  no moving waves.
- **Two rounds in the build.** First the coasts of all pictures of a map, then the pictures. The key of a kept picture
  holds what its neighbours give it, so moving or changing one of them makes the other anew.

**Settings.** The same fields, and `sea` for clicks on water. In engine 2 `fade` is how far out the water is as deep as it gets (0.33), `glow`
is how light the shore is (0.6 is as painted), and `coast` is how rough a cut coast is. `ocean.color` is the deep colour,
`ocean.texture` how much grain shows. `ocean.reach` counts for engine 1 only. A map's own `oceanColor` is its deep, apart
from `#18313f`: the old editor wrote that into every map, so it is taken as no choice.

**A sea of any colour** (Isak: "it should adapt to the oceans in the image"). There is no colour to choose.

- `land: auto` learns the sea from the picture. The open sea is the calm colour that fills most of the picture's sides, and
  blue or cyan counts for more. Its shallows and glows are the tones that hug it and are of its hue. What has those colours
  and hangs together with no open sea is land: snow, a lake, a river. Colours are compared in OKLab.
- A sea the colour of sand or earth is never guessed, as most land is. There, or where the guess is wrong, the DM presses
  "Click on the sea": `sea` holds the clicks, the open sea first. A number for `land` still means "so much bluer than red".
- The deep is the painted open sea a little darker and fuller, in its own hue. A bright sea stays bright.
- Pictures on one map with like seas share one scale of colours. One with another sea has its own.
- Seas whose hues lie far apart, such as red and green, meet in blue: no middle one would suit them all. Half of the way there lies in the third nearest the coast.
- A canvas with several seas gets the middle one of their hues, of their light and of their fullness as its deep: a mean of
  blue and red would be grey. On the way there each sea turns its hue, and from red to green it goes by blue, not by brown.

**Player safety.** As above: per campaign, after fog, from what ships. Also:

- The sea's colours are learned from pixels that are seen whole. A click under the fog counts for nothing, and clicks never
  ship. `findSea.test.ts` compares the results byte for byte.
- Only seen land beside seen sea is a coast, or land cut at the frame or at a left-out shape. Where the fog begins there is
  none, so no pale water shows that land goes on.
- The place and size of the sea's picture come from coasts that are seen, and from the size of the canvas. Never from a
  picture's frame.
- A picture that shows nothing, or is drawn clear, gives nothing: no colour, no grain, no size.
- The grain is made from no picture at all, so nothing of one can be found in it.
- `softSea.test.ts` and `soft-sea.test.ts` compare whole outputs byte for byte with and without a hidden map, land under
  fog, a map nobody has seen, and an older build's kept results.

**Known limits.** A picture with see-through parts gets no coast there, as they can't be told from fog. A coast of another
map on the ocean that lies closer than 32 thousandths is not counted in the picture's own strip of water, only in the sea
under it.

## Addition: into the land (R-125)

A town's picture lies on land, not in the sea. `blend: { into: land }` fades its edge into the map it lies in. Without `into`, or with
`into: sea`, all is as above.

- **A second kind of the same recipe.** `trim`, `leaveOut`, `fade` (how wide the strip is, 0.12) and `coast` (how uneven it is, 0.5) keep
  their names. `sea`, `glow` and `land` are errors with it. The default `trim` is 0.
- **`landEdge.ts`** gives the opacity: exactly 0 at the outer pixel, 1 past the strip, uneven between them, round at the corners and
  round shapes left out. `applyBlend` lays it on. No light, sand or paint.
- **Which sides.** A picture alone on its map fades on all four. Several fade as one, by how far a spot lies from the map's own border,
  so no seam shows; one that is turned doesn't. `trim` cuts only the sides that fade. A map that goes round (`wrapX`) has no left and
  right edge to fade.
- **One strip and one unevenness for a map**, measured in the map's own pixels, whatever size the files have. The unevenness comes from
  the map's id.
- **Something always shows.** The strip is at most 0.4 of what `trim` leaves of the shorter side. A picture of which nothing would be left
  is an error in the build.
- **Not in the browser**, for the reasons above: masks are heavy on phones, and the whole picture would ship.

**Player safety.** As for the sea: made per campaign from the bytes that would have shipped, after the fog, and multiplied by the picture's
own transparency. The strip doesn't look at the picture at all, only at its size, its place on the map and the map's id, which ships. A pixel that
fades out whole is zeroed. A fogged picture stays a `.fog.png`, which the scans read, and the original of an open one is still looked
for. The recipe never ships. The picture gives no colour, tint or coast to any sea. `blended-maps.test.ts` compares the output
with other pixels under the fog, and with and without the recipe.

## Addition, 2026-12-31: calm water at every zoom

Isak: "when zoomed in it looks very grainy. Pixely", and "zooming in on empty water will just continue with the ocean". Two things were
blown up with the map: the repeating grain, one of whose pixels was 85 px on screen at the closest zoom, and the same grain painted into
each picture's strip of water. A painter's brushwork, taken from a picture of 1448 px, holds that picture's pixels.

- **The ripples are made from numbers** (`grain.ts`), low, lying and faint, alike at every size and never as fine as a pixel. They are the
  same for every map. The colours still come from the maps' own seas, the ripples no longer do. `ocean.texture` still says how much they show.
- **They keep about one size on screen** (`src/atlas/canvas/seaGrain.ts`). The one small picture lies on the sea in some twelve sizes, each
  twice the last. One or two show: the finer one fades in as the coarser one grows, together always as strong as one. Each lies fixed on the
  sea, so nothing is drawn or worked out while the map moves; only how visible they are follows the zoom, as with the maps' pictures. With
  reduced motion they go over at once with the zoom.
- **A picture's strip of water is smooth and thin.** It is at most 0.6 thick, over the same colours, so the ripples of the one sea show through
  it. Painted lines at the shore, names and islets are as thick as before.
- **`grain.size` in `atlas.json`** is now where the row of sizes starts, not how large the grain lies.
- **It is still engine 2.** No map on `main` had a recipe when this was made, so the change got new keys for the kept results (`shore 4`, `soft 4`)
  and no new engine. Engine 1 keeps its bytes.
- **Not chosen:** a shader or a drawn canvas (heavy on phones); one finer grain (it only moves the zoom at which it shows); ripples laid over the
  pictures with a mask (heavy, and it would have to know the land).

Known: right at a shore, at the closest zooms, the painted lines and the land are as soft as the picture is small.
