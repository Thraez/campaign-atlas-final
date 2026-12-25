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
