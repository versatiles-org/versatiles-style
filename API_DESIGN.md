# API Design

## Table of Contents

- [API Design](#api-design)
  - [Core Principles](#core-principles)
  - [Shared Types](#shared-types)
    - [Layer visibility](#layer-visibility)
    - [Text & icons](#text--icons)
    - [Colors](#colors)
    - [Atmosphere & lighting](#atmosphere--lighting)
    - [Function options](#function-options)
  - [`osm(options?): StyleSpecification`](#osmoptions-stylespecification)
  - [`satellite(options?): StyleSpecification`](#satelliteoptions-stylespecification)
  - [Other tile schemas: `omt()` and `protomaps()`](#other-tile-schemas-omt-and-protomaps)
  - [`guessStyle(source, options?): Promise<StyleSpecification>`](#guessstylesource-options-promisestylespecification)
  - [`guessSchema(tileJSON): SchemaGuess`](#guessschematilejson-schemaguess)
  - [`inspectorStyle(tileJSON, options?): StyleSpecification`](#inspectorstyletilejson-options-stylespecification)
  - [`guessOptions(style, options?): Promise<OptionsGuess>`](#guessoptionsstyle-options-promiseoptionsguess)
  - [`styleMetadata(builder, options)` / `readStyleOptions(style)`](#stylemetadatabuilder-options--readstyleoptionsstyle)
  - [Swapping a style at runtime](#swapping-a-style-at-runtime)
  - [Projection](#projection)
  - [`isDarkMode(): boolean`](#isdarkmode-boolean)
  - [`labelLanguage(language): string`](#labellanguagelanguage-string)
  - [`fetchTileJSON(url, options?): Promise<TileJSONSpecification>`](#fetchtilejsonurl-options-promisetilejsonspecification)
  - [`clearTileSourceCache(): void`](#cleartilesourcecache-void)
  - [`fetchFontFaces(urls?, options?): Promise<FontFaceInfo[] | undefined>`](#fetchfontfacesurls-options-promisefontfaceinfo--undefined)
    - [`fontCovers(face, language): boolean | undefined`](#fontcoversface-language-boolean--undefined)
    - [`fontScripts(face): string[]`, `languageScript(language): string | undefined`, `textScripts(text): string[]` and `FONT_SCRIPTS`](#fontscriptsface-string-languagescriptlanguage-string--undefined-textscriptstext-string-and-font_scripts)
  - [`inlineSources(style, options?): Promise<StyleSpecification>`](#inlinesourcesstyle-options-promisestylespecification)
  - [`Color`](#color)
    - [What it reads](#what-it-reads)
    - [What it writes](#what-it-writes)
  - [Other exports](#other-exports)
  - [Migration from v8](#migration-from-v8)
  - [Migration from v7](#migration-from-v7)
  - [Migration from v6](#migration-from-v6)
  - [Migration from v5](#migration-from-v5)
    - [Removed types](#removed-types)
  - [Migration from v5: colours](#migration-from-v5-colours)

## Core Principles

- `osm()`, `satellite()` and `guessSchema()` are **synchronous** — no hidden I/O. Only `guessStyle()` is async, because it must read a TileJSON before it can decide what to build.
- All URL configuration lives in a `urls` object; everything else in options is about rendering
- In `urls`, each key accepts a URL string (MapLibre fetches the TileJSON at map load time) or a pre-fetched `TileJSONSpecification` object. A string containing `{z}` is treated as a raw tile template rather than a TileJSON URL.
- A source is emitted with **either** `url` **or** `tiles`, never both — MapLibre gives explicit source options precedence over the document it fetches, so emitting both means fetching a TileJSON and then discarding it.
- `fetchTileJSON` gets a TileJSON when you need one at build time; `inlineSources` resolves an already-built style into a self-contained one.

**Unknown option keys are rejected.** Every options object is checked against the option types, and
a key they do not have throws an error naming its full path — and, for a v5 name, its v6 replacement:
`osm: unknown option "textScale" — in v6 this is "text.scale"`. The unknown keys of one
options object are reported together. Keys set to `undefined` are ignored, and the contents of a pre-fetched TileJSON
passed in `urls` are not options, so they are not checked. `guessStyle()` keeps its never-throws
contract: unknown keys in its options count as an invalid argument and yield the blank style.

---

## Shared Types

### Layer visibility

Each key in `LayerGroupOptions` accepts `true`/`false` to show or hide, a `number` (0–1) to set opacity, or — for grouped keys — an object to configure sub-groups individually.

A number scales the layer's own opacity rather than replacing it, so a zoom fade keeps its shape: a
ramp of `{14: 0, 15: 0.8}` at `0.5` becomes `{14: 0, 15: 0.4}`. `0` hides the group outright (the
layers are dropped, not emitted at zero opacity) and anything above `1` is clamped.

`true` and `1` differ for one group. `true` means "as the cartography drew it", while `1` asks for
full opacity — the same thing everywhere except `layers.buildings` in `features.buildings: 'extruded'`
mode, where `building-3d` is drawn at 0.7 so the streets and labels under a dense downtown stay
readable. There `layers.buildings` sets the extrusion opacity outright: `0.5` gives 0.5 and `1` gives
an opaque block, where `true` and an unset option both leave the 0.7. It is the only layer in its
group in that mode (flat footprints emit nothing), so the group's opacity and the building opacity
are the same number.

```ts
// `layers` also accepts a scalar in place of the object, cascading to every group:
//   osm({ layers: false })  — no data layers at all (the v5 `empty` style)
//   osm({ layers: 0.5 })    — the whole map at half opacity
type LayerGroupOptions = {
  land?:
    | boolean
    | number
    | {
        forest?: boolean | number; // land-forest
        vegetation?: boolean | number; // land-grass (grass, grassland, meadow, wet_meadow), land-vegetation (heath, scrub)
        rock?: boolean | number; // land-rock (bare_rock, scree, shingle)
        wetland?: boolean | number; // land-wetland (bog, marsh, string_bog, swamp)
        sand?: boolean | number; // land-sand (beach, sand)
        glacier?: boolean | number; // land-glacier
        agriculture?: boolean | number; // land-agriculture (farmland, orchards, vineyards)
        urban?: boolean | number; // land-commercial, land-industrial, land-residential, land-park, land-garden, land-burial, land-leisure, land-waste
      };
  water?:
    | boolean
    | number
    | {
        ocean?: boolean | number; // water-ocean
        rivers?: boolean | number; // river/canal/stream/ditch lines and wide river polygons
        lakes?: boolean | number; // lakes, reservoirs, basins, docks
        piers?: boolean | number; // piers, dams, breakwaters, groynes
      };
  roads?:
    | boolean
    | number
    | {
        motorways?: boolean | number; // motorway + trunk (surface, tunnel, bridge, links, outlines)
        highways?: boolean | number; // primary, secondary, tertiary (all variants)
        streets?:
          | boolean
          | number
          | {
              residential?: boolean | number; // street-minor (residential + unclassified), street-livingstreet
              service?: boolean | number; // street-service (driveways, parking aisles, access roads)
              pedestrian?: boolean | number; // street-pedestrian, street-pedestrian-zone
              track?: boolean | number; // street-track
              bus?: boolean | number; // street-bus (busway + bus_guideway)
            };
        paths?: boolean | number | LineStyle; // path, cycleway
        footway?: boolean | number | LineStyle; // footways and pedestrian paths
        steps?: boolean | number | LineStyle; // stairs
      };
  transit?:
    | boolean
    | number
    | {
        rail?: boolean | number; // rail, light_rail, subway, tram, narrow_gauge, monorail, funicular
        aerialways?: boolean | number; // cable car, gondola, chair lift, drag lift, etc.
        ferries?: boolean | number; // ferry routes
        stops?: boolean | number; // bus stops, tram stops, train stations, airports as symbols
      };
  buildings?: boolean | number; // in `features.buildings: 'extruded'` mode this is the extrusion opacity (default 0.7)
  sites?: boolean | number; // schools, hospitals, parking, construction, etc.
  airport?: boolean | number; // runways, taxiways
  pois?: boolean | number | PoiStyle; // points of interest symbols
  boundaries?:
    | boolean
    | number
    | {
        country?: boolean | number | LineStyle; // boundary-country, -maritime (admin_level=2)
        state?: boolean | number | LineStyle; // boundary-state (admin_level=4)
        disputed?: boolean | number | LineStyle; // boundary-country-disputed (admin_level=2, disputed)
      };
  markings?: boolean | number; // oneway arrows
  labels?:
    | boolean
    | number
    | {
        boundaries?:
          | boolean
          | number
          | {
              countries?: boolean | number; // label-boundary-country-small/medium/large
              states?: boolean | number; // label-boundary-state
            };
        places?:
          | boolean
          | number
          | {
              capitals?: boolean | number; // label-place-capital
              statecapitals?: boolean | number; // label-place-statecapital
              cities?: boolean | number; // label-place-city
              towns?: boolean | number; // label-place-town
              villages?: boolean | number; // label-place-village
              hamlets?: boolean | number; // label-place-hamlet
              districts?: boolean | number; // label-place-suburb, -quarter, -neighbourhood
            };
        streets?:
          | boolean
          | number
          | {
              names?: boolean | number; // label-street-*
              refs?: boolean | number; // label-motorway-shield
              exits?: boolean | number; // label-motorway-exit
            };
        water?:
          | boolean
          | number
          | {
              lakes?: boolean | number; // label-water-area-*
              rivers?: boolean | number; // label-water-river, -stream
            };
        addresses?: boolean | number; // label-address-housenumber
      };
  icons?: boolean | number; // convenience alias for { pois, transit.stops, markings } together
};
```

Every kind of settlement is a group of its own: `labels.places.cities: false` leaves the names of
capitals, state capitals and towns visible, and `labels.places.villages: false` leaves hamlet names
visible. Hiding several takes each of them, or `places: false` for every settlement name. The same split
applies to their label style in `text.places`.

`boundaries.disputed` is a group of its own as well: disputed country borders, with their casing, stay
when `boundaries.country` is hidden.

#### Line styles

Six groups are a line — the three borders and the three kinds of path — and take a `LineStyle` in place
of the plain value:

```ts
type LineStyle = {
  opacity?: boolean | number; // as the plain value: false hides, a number in (0, 1] is the opacity
  dashed?: boolean | number[]; // true: the style's own dash; false: solid; or a pattern of your own
  width?: number; // multiplies the line's width at every zoom; default 1
};
```

```ts
osm({ layers: { boundaries: { state: { dashed: false } } } }); // solid state borders
osm({ layers: { roads: { footway: { opacity: 0.5, dashed: [4, 2] } } } }); // your own dash, half as strong
osm({ layers: { boundaries: { state: { width: 0.5 } } } }); // state borders half as wide
osm({ layers: { boundaries: { state: 0.5 } } }); // the plain value still works: opacity only
```

A pattern is the lengths of dashes and gaps in turn, in multiples of the line width, as MapLibre's
`line-dasharray` takes them: an even number of them, none negative, not all zero. `dashed: true` draws
the pattern the style has for that line:

| Group                                         | Default | Pattern for `true` |
| --------------------------------------------- | ------- | ------------------ |
| `boundaries.country`                          | solid   | `[4, 2]`           |
| `boundaries.state`                            | dashed  | `[3, 1, 1, 1]`     |
| `boundaries.disputed`                         | dashed  | `[2, 1]`           |
| `roads.footway`, `roads.paths` (and cycleway) | dashed  | `[1.5, 0.75]`      |
| `roads.steps`                                 | dashed  | `[0.5, 0.25]`      |

`width` is a multiplier, any number above 0, not a width in pixels: a line's width is a ramp over the
zooms, and the whole ramp is scaled. Everything drawn for the group grows together — the line, the
casing under a border, the deck under a path on a bridge, the same line in a tunnel — and the dash
follows, since a pattern is in multiples of the width. A width ramp that starts at 0 still does, so the
line appears at the zoom it always did.

A scalar on a group above — `boundaries: 0.5`, `roads: false` — cascades to these as their opacity, as
to every other group. `dashed` and `width` do not cascade; they are set on the line they belong to. A
solid line has round caps and a dashed one butt caps, whatever its pattern: a round cap extends every
dash by half a line width at both ends and would close the gaps. A `LineStyle` on any other group is an
error, and so is a key it does not have — a border's casing is not a setting.

#### POIs from an earlier zoom

`pois` takes a `PoiStyle` in place of the plain value, to show the icons earlier or later than usual:

```ts
type PoiStyle = {
  opacity?: boolean | number; // as the plain value: false hides, a number in (0, 1] is the opacity
  minZoom?: number; // the zoom at which the icons start to fade in, 0–22; default 16
};
```

```ts
osm({ layers: { pois: { minZoom: 14 } } }); // icons fade in over z14–15 instead of z16–17
```

- The styles draw POIs from z14, so `minZoom: 13` shows them fully from there on, and lower values change
  nothing more.
- MapLibre leaves out icons that would overlap, so in a dense city many of them only appear on zooming in.
- The names still fade in at z18, because they take far more room, or two zooms after the icons if that is later.
- It works in `osm()`, `omt()`, `protomaps()` and the overlay of `satellite()`. A scalar above it, such as
  `layers: 0.5` or `icons: false`, sets the opacity only.
- `osm.resolveOptions()` writes `pois` as `{ opacity, minZoom }` only where `minZoom` isn't 16, and as the plain
  value otherwise.

#### Resolved line styles

`osm.resolveOptions()` writes the six line groups out as `{ opacity, dashed, width }`, where every other group
resolves to a `boolean | number`. A UI that reads the resolved tree to show a switch or a slider per
group reads `.opacity` for these.

A lookalike theme may draw its lines its own way — `positrino` has solid, wider paths, `protocol` dashes
its country borders, `bingo` draws its state borders half as wide — because the map it resembles does.
That is the theme's default for `dashed` and `width`, between the style's default above and your own
`layers`, and it is merged per field: on `bingo`, `boundaries: { state: 0.5 }` keeps the theme's dash and
width, and `boundaries: { state: { width: 1 } }` replaces the width and keeps the dash.
`resolveOptions({ theme })` shows what a theme draws; `minimizeOptions` writes a `dashed` or a `width`
only where it differs from the theme's own.

Over imagery, `satellite()` gives a dashed border or path back in opacity what its dash leaves out, so it
weighs what the solid line would: a pattern that is two thirds dash is drawn at 0.6 where a solid line
is drawn at 0.4. A `width` is not made up for: a thinner line is meant to weigh less.

### Text & icons

`TextOptions` sets the label language and the typography of every label, globally, for a group or for
a single topic. `IconOptions` sets the size and spacing of icons.

```ts
// Every node of the text tree — the root, a group, a topic — takes the same properties.
type LabelStyle = {
  font?: string; // glyph name, e.g. 'noto_sans_regular'
  scale?: number; // multiplies the layer's own text size; default: 1
  spacing?: number; // distance between labels, see below; default: 1
  maxWidth?: number; // wrap width in ems; default: 10
  lineHeight?: number; // line height in ems; default: 1.2
  letterSpacing?: number; // letter spacing in ems; default: 0
  transform?: 'none' | 'uppercase' | 'lowercase'; // default: 'none', see below
  haloWidth?: number; // px; default: 2, see below
  haloBlur?: number; // px; default: 1, see below
};

type TextOptions = LabelStyle & {
  language?: string; // 'local', 'user', 'de', 'en', …; default: 'local'           — root only
  languageStrict?: boolean; // omit labels with no translation; default: false   — root only
  pitchAlignment?: 'map' | 'viewport'; // line labels in a tilted map; default: 'map' — root only
  boundaries?: LabelStyle & { countries?: LabelStyle; states?: LabelStyle };
  places?: LabelStyle & {
    capitals?: LabelStyle;
    statecapitals?: LabelStyle;
    cities?: LabelStyle;
    towns?: LabelStyle;
    villages?: LabelStyle;
    hamlets?: LabelStyle;
    districts?: LabelStyle;
  };
  streets?: LabelStyle & { names?: LabelStyle; refs?: LabelStyle; exits?: LabelStyle };
  water?: LabelStyle & { lakes?: LabelStyle; rivers?: LabelStyle };
  pois?: LabelStyle & { general?: LabelStyle; transit?: LabelStyle }; // POI names, transit stop names
  addresses?: LabelStyle;
};

type IconOptions = {
  scale?: number; // multiplies each icon's own size; default: 1
  spacing?: number; // distance between icons, see below; default: 1
};
```

Each topic takes each property from the nearest node that sets it — the topic, its group, the root —
and otherwise keeps the style's default for that topic. Values never add up: `scale: 2` on `streets`
below `scale: 1.5` on the root gives street names 2. The topics are the groups of `layers.labels`, plus
`pois.general` (POI names) and `pois.transit` (transit stop names); `osm.textGroups` lists the layers
each one sets. `language`, `languageStrict` and `pitchAlignment` apply to every label and are set on the
root only.

```ts
osm({ text: { font: 'fira_sans_regular' } }); // every label
osm({ text: { water: { font: 'fira_sans_regular_italic' } } }); // lake and river names only
osm({
  text: {
    scale: 1.1,
    streets: { letterSpacing: 0.05, refs: { font: 'fira_sans_bold' } },
    addresses: { scale: 0.8, haloWidth: 1 },
  },
  icon: { scale: 1.2 },
});
```

The defaults differ between topics. Every label is set in `noto_sans_regular` with a 2 px halo and a
1 px blur, except:

| Topic                                                                             | Default                                                     |
| --------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `streets.refs`                                                                    | `font: 'noto_sans_bold'`, `haloWidth: 0.1`                  |
| `pois.general`                                                                    | `font: 'noto_sans_bold'`, `haloWidth: 0.5`, `haloBlur: 0.5` |
| `streets.exits`                                                                   | `haloWidth: 1`                                              |
| `addresses`                                                                       | `haloWidth: 0`, `haloBlur: 0`                               |
| `boundaries.countries`, `boundaries.states`, `places.hamlets`, `places.districts` | `transform: 'uppercase'`                                    |

The satellite overlay sets every topic in `noto_sans_bold` with a 1 px halo and no blur (house numbers
keep no halo), and setting one overlay topic keeps the others. Font names are not checked, since `osm()`
cannot know which faces a glyph server has; `fetchFontFaces()` lists the faces a server publishes.
`osm.resolveOptions()` spells out every property of every topic, so a UI can show each topic's value.

`spacing` works in two ways, because MapLibre separates symbols by placement. Labels and markings
along a line (street and river names, oneway arrows) repeat at `symbol-spacing`, which is multiplied.
Symbols at a point (places, POIs, house numbers) keep their distance through collision padding, and
MapLibre's 2 px default is too small to multiply, so each step above 1 adds 14 px: `spacing: 2` pads
point labels by 16 px, `spacing: 3` by 30 px. Below 1 the padding shrinks to at most 0 px, which cannot
place labels closer than their own boxes — MapLibre never overlaps them. A POI carries both a name and
an icon: its name takes the text spacing, its icon `icon.spacing`.

`pitchAlignment` decides how labels that follow a line — street, river and motorway names — sit
when the map is tilted: lying on the ground (`'map'`, MapLibre's own behaviour) or standing up facing
the viewer (`'viewport'`), which keeps them readable at high pitch and with terrain. Point labels face
the viewer either way.

`'local'` uses the feature's native name (`name` field); `'user'` reads `navigator.language` when the style is built, falling back to `'local'` where there is no `navigator`. `resolveOptions`, `minimizeOptions` and `toCode` keep `'user'` as it is, so stored options follow each viewer's browser. Use `osm.languages(tileJSON)` / `satellite.languages(tileJSON)` to discover which language codes are available in a given tileset.

Apps can pass on the language code of the device, because codes are matched to those in the tiles, for `'user'` too:

| Requested                               | Used                           |
| --------------------------------------- | ------------------------------ |
| old codes `iw`, `in`, `ji`, `nb`        | `he`, `id`, `yi`, `no`         |
| `zh-TW`, `zh-HK`, `zh-MO`               | `zh-Hant`                      |
| `zh-CN`, `zh-SG`                        | `zh-Hans`                      |
| other regions, such as `de-AT`, `pt-BR` | without the region: `de`, `pt` |
| scripts, such as `sr-Latn`              | unchanged                      |

If the tiles are given as a TileJSON, a code they contain is used unchanged. If they contain neither it nor the code from the table, the plain language is used where they have it: `zh-TW` finds `zh`. Only a Latin script never falls back this way, so `sr-Latn` doesn't become the Cyrillic `sr`.

### Colors

`ColorsOptions` sets named color values for the palette. `RecolorOptions` applies post-processing transforms on top of the resolved palette — useful for tinting, grayscale, or contrast adjustments without redefining individual colors.

```ts
type ColorsOptions = {
  // base
  background?: string; // canvas color behind all layers
  land?: string; // land surface
  water?: string; // water bodies (lakes, rivers, ocean)
  glacier?: string; // glaciers

  // natural land cover  (nature*)
  natureWood?: string; // forests
  natureGrass?: string; // grassland, meadow, wet meadow
  naturePark?: string; // parks, gardens, heath, scrub
  natureAgriculture?: string; // farmland, orchards, vineyards
  natureSand?: string; // beaches and sand
  natureRock?: string; // bare rock, scree, shingle
  natureWetland?: string; // marshes, bogs, swamps
  natureLeisure?: string; // playgrounds, golf courses

  // urban land use  (area*)
  areaResidential?: string; // residential areas
  areaCommercial?: string; // commercial and retail areas
  areaIndustrial?: string; // industrial areas, quarries
  areaWaste?: string; // landfill
  areaBurial?: string; // cemeteries

  // sites  (site*)
  siteConstruction?: string; // construction sites
  siteEducation?: string; // schools, colleges, universities
  siteHospital?: string; // hospitals
  siteDanger?: string; // danger areas
  sitePrison?: string; // prisons
  siteParking?: string; // parking areas
  siteSports?: string; // sports centres and pitches

  // buildings  (building*)
  building?: string; // building fill
  buildingBg?: string; // building outline / shadow

  // roads  (road*)
  roadStreet?: string; // local street fill
  roadStreetBg?: string; // local street casing
  roadMotorway?: string; // motorway fill
  roadMotorwayBg?: string; // motorway casing
  roadTrunk?: string; // trunk fill
  roadTrunkBg?: string; // trunk casing
  roadPrimary?: string; // primary fill; follows roadTrunk
  roadPrimaryBg?: string; // primary casing; follows roadTrunkBg
  roadSecondary?: string; // secondary fill; follows roadTrunk
  roadSecondaryBg?: string; // secondary casing; follows roadTrunkBg
  roadTertiary?: string; // tertiary fill; follows roadStreet
  roadTertiaryBg?: string; // tertiary casing; follows roadStreetBg

  // transit  (transit*)
  transitRail?: string; // railways (main, light rail, tram)
  transitSubway?: string; // subways
  transitCycle?: string; // cycle streets
  transitFoot?: string; // pedestrian streets and plazas

  // paths  (path*)
  pathFoot?: string; // the line of footways, paths and steps; follows transitFoot, a little stronger
  pathCycle?: string; // the line of cycleways; follows transitCycle, a little stronger

  // boundaries  (boundary*)
  boundary?: string; // country and state boundaries
  boundaryDisputed?: string; // disputed boundaries

  // relief
  contour?: string; // contour lines and their heights, drawn translucent; only with `features.contours`

  // labels & symbols  (label*)
  label?: string; // label text
  labelHalo?: string; // label halo
  labelShield?: string; // motorway shield background
  labelSymbol?: string; // transit icon tint
  labelPoi?: string; // POI icons and names; the next five follow it
  labelPoiFood?: string; // restaurants, cafés, bars
  labelPoiShop?: string; // shops and marketplaces
  labelPoiHealth?: string; // doctors, hospitals, pharmacies
  labelPoiCulture?: string; // museums, theatres, libraries, monuments and other sights
  labelPoiNature?: string; // parks, playgrounds, sports, camp sites
  labelHousenumber?: string; // house-number labels
  labelWater?: string; // lake, sea and river names
};

type RecolorOptions = {
  // mode-independent (same visual effect on light and dark palettes):
  invertBrightness?: boolean; // flip lightness of all colors
  rotateHue?: number; // hue rotation in degrees; 0 = no change
  saturate?: number; // -1 = grayscale, 0 = no change, +1 = double
  tint?: { color?: string; amount?: number }; // amount 0–1; default: 0.5; color default: #ff0000
  // mode-dependent (absolute operations; effect differs between light and dark palettes):
  gamma?: number; // > 0; 1 = no change, < 1 = brighten midtones, > 1 = darken
  contrast?: number; // > 0; 1 = no change, < 1 = flatten, > 1 = increase
  brightness?: number; // 0 = no change; positive = brighter, negative = darker
  blend?: { color?: string; amount?: number }; // amount 0–1; default: 0.5; color default: #ff0000
};
```

**Keys that follow another one.** Thirteen keys were split off from an older one and follow it until you set them:
`colors: { roadTrunk: 'red' }` also colours primary and secondary roads, and `transitFoot` also colours the lines of
footways. A path's line is then drawn 15% darker than the key it follows (lighter in a dark theme), because that key is
the pale fill of a pedestrian street. A key you set is drawn exactly as given. Where a theme has a colour of its own
for such a key, it keeps it only as long as the key it follows has the theme's colour too.

```ts
osm({ colors: { roadTrunk: '#C00' } }); // trunk, primary and secondary roads
osm({ colors: { roadTrunk: '#C00', roadPrimary: '#FA0' } }); // primary roads apart
osm({ colors: { pathFoot: '#FA8072' } }); // salmon footpaths, pedestrian streets as they were
osm({ colors: { labelPoi: '#777' } }); // every POI grey
osm({ colors: { labelPoi: '#777', labelPoiFood: '#C60' } }); // every POI grey, except orange restaurants and cafés
```

In Shortbread tiles, primary and secondary ramps share a layer, which takes the primary colours.

### Atmosphere & lighting

Used by both `osm()` and `satellite()`.

`sky` is **on by default** and needs no terrain — MapLibre draws it whenever the map is pitched or in
globe projection, which is the default. `light` is **on by default**; `light: false` writes none, and
MapLibre uses its own. `hillshade` needs an elevation source, and its effect is only visible where
there is terrain to shade.

**One light for everything.** `light` is the single light of the map. It shades the terrain
(`features.hillshade`), lights 3D buildings (`features.buildings: 'extruded'`) and, on a globe with a
visible atmosphere (`sky.atmosphereBlend` > 0), decides which side of the atmosphere glows. Set once,
all three are lit from the same side. With `light: false` they fall back to MapLibre's own lights, which
disagree: buildings lit from the south-south-west, terrain from the north-north-west.

The hillshade carries the light in its own paint properties. The style's root `light` is read only by
3D buildings and the atmosphere, so it is written only where one of them is in the style: with
`features.buildings: 'extruded'`, or on a globe with `sky.atmosphereBlend` other than 0. A style
without either gets no root `light`. If you turn the `building-3d` layer on at runtime in such a style,
set the light too, or the buildings take MapLibre's.

Terrain is shaded only by `features.hillshade`. MapLibre never lights the 3D surface of
`features.terrain` itself, so terrain without hillshade looks the same whatever `light` says.

```ts
// `light` accepts `true` (all defaults below, also when unset), `false` (no `light` is written), or an object.
type LightOptions =
  | boolean
  | {
      direction?: number; // where the light comes from, clockwise; 0 = north, 90 = east; default: 315 (north-west)
      altitude?: number; // elevation in degrees; 0 = horizon, 90 = zenith; default: 45
      fixedToScreen?: boolean; // whether the light stays fixed to the screen; default: false (turns with the map)
      color?: string; // light color, 3D buildings only; default: '#ffffff'
      intensity?: number; // 0–1, 3D buildings only; default: 0.5
    };
```

By default the light turns with the map: `direction` is a compass bearing (0 = north), and `315` comes
from the north-west, the top left while the map points north. Rotating the map then leaves the
shading as it is, which is much faster than relighting the hillshade on every frame. With
`fixedToScreen: true` the light stays on screen instead: `direction: 315` comes from the top
left however the map is rotated — the cartographic convention, under which relief never reads
inverted — but the hillshade is redrawn while the map rotates.

On a globe, the library writes `light.position` as a zoom `step`: MapLibre's atmosphere reads the light
mirrored top to bottom and places the sun behind the globe, so below the zoom at which buildings appear
(z14) the position is corrected for the atmosphere, and from there on it is the true one. A light that
turns with the map steps its anchor at the same zoom: turned with the map, the atmosphere would fix
the sun over one point on Earth, unrelated to `direction`. So below z14 the light stays fixed to the
screen, and the atmosphere glows from `direction` on screen. That matches the terrain while the map
points north; as the map rotates, the terrain's light turns with it and the glow stays where it is.

With `light`, the hillshade uses MapLibre's `combined` method instead of its default, `standard`:
`standard` ignores the light's altitude, `combined` takes it — a low light deepens the shadows and a
high one flattens the relief — and leaves flat ground clear. `combined` draws no accent colour, so
`hillshade.accentColor` applies only with `light: false`. `combined` needs MapLibre GL JS 5.5.0, the
version this package requires.

In v6 this option was called `sun`, and was off by default — see [Migration from v6](#migration-from-v6).

```ts
// `sky` accepts `true` (defaults), `false` (omit the sky block entirely), or an object.
// MapLibre only draws the sky when pitched or in globe projection.
type SkyOptions = {
  skyColor?: string; // color of the sky above the horizon; default: the palette's `colors.water`
  horizonColor?: string; // color at the horizon; default: '#ffffff'
  fogColor?: string; // color of the fog; default: '#ffffff'
  skyHorizonBlend?: number; // 0–1; blend between sky and horizon; default: 0.8
  horizonFogBlend?: number; // 0–1; blend between horizon and fog; default: 0.8
  fogGroundBlend?: number; // 0–1; blend between fog and ground; default: 0.5
  atmosphereBlend?: number; // 0–1; atmospheric haze intensity, lit from `light`; default: 0
};

type HillshadeOptions =
  | boolean
  | {
      exaggeration?: number; // default: 0.1
      shadowColor?: string; // default: '#000000'
      highlightColor?: string; // default: '#ffffff'
      accentColor?: string; // only with `light: false`; a light switches to a method with no accent; default: '#000000'
    };
```

### Function options

`OsmOverlayOptions` is the shared base used by both `osm()` and `satellite({ osmOverlay })`. `OsmOptions` and `SatelliteOptions` extend it with their respective URL and feature configurations.

Each palette is a light theme and has a dark theme of its own, named with a `-dark` suffix (`colorful-dark`, …). To follow the system setting, pick between them with [`isDarkMode()`](#isdarkmode-boolean).

The names after those ten are lookalikes: themes whose colour scheme resembles another project's map — `positrino` and `positrino-dark` resemble Positron and Dark Matter, `fnord` resembles Fiord Color, and `protocol`, `protostar` and `protozoa` resemble the Protomaps flavours (Light and Dark, White and Black, Grayscale), `classic` resembles OpenStreetMap's standard map (Carto), `classic2` its vector map (the Shortbread layer, SVWD03), `googol` resembles Google Maps, `freedom` OSM Liberty, `macbob` Mapbox Streets, `mactaylor` MapTiler Streets and `bingo` Bing Maps. A lookalike has a dark theme only where that map has one, so `fnord` is a dark theme with no light partner and no `-dark` suffix.

```ts
type Palette =
  | 'colorful'
  | 'colorful-dark'
  | 'natural'
  | 'natural-dark'
  | 'muted'
  | 'muted-dark'
  | 'gray'
  | 'gray-dark'
  | 'toner'
  | 'toner-dark'
  | 'positrino'
  | 'positrino-dark'
  | 'fnord'
  | 'protocol'
  | 'protocol-dark'
  | 'protostar'
  | 'protostar-dark'
  | 'protozoa'
  | 'classic'
  | 'classic2'
  | 'googol'
  | 'freedom'
  | 'macbob'
  | 'mactaylor'
  | 'bingo';

type OsmOverlayOptions = {
  theme?: ThemeOptions; // = Palette, the name this option is declared with; default: 'colorful'
  layers?: boolean | number | LayerGroupOptions; // a scalar cascades to every group
  text?: TextOptions;
  icon?: IconOptions;
  colors?: ColorsOptions;
  recolor?: RecolorOptions;
};

type OsmOptions = OsmOverlayOptions & {
  urls?: {
    base?: string; // default: the page origin, or 'https://tiles.versatiles.org' if unusable
    osm?: string | TileJSONSpecification; // defaults to "/tiles/osm-vector/tiles.json"
    landcover?: string | TileJSONSpecification; // defaults to "/tiles/landcover-vector/tiles.json"
    contours?: string | TileJSONSpecification; // defaults to "/tiles/contour-vector/tiles.json"
    bathymetry?: string | TileJSONSpecification; // defaults to "/tiles/bathymetry-vector/tiles.json"
    elevation?: string | TileJSONSpecification; // defaults to "/tiles/elevation-raster/tiles.json"
    glyphsPattern?: string; // defaults to "/assets/glyphs/{fontstack}/{range}.pbf"
    sprite?: string | Array<{ id: string; url: string }>; // defaults to [{ id: "base", url: "/assets/sprites/base" }]
  };
  features?: {
    terrain?: boolean | { exaggeration?: number }; // exaggeration default: 1
    hillshade?: HillshadeOptions;
    contours?: boolean | { color?: string; opacity?: number; labels?: boolean }; // contour lines; default: false
    bathymetry?: boolean; // the water depths of `urls.bathymetry`, in the ocean; default: false
    landcover?: boolean; // the land cover of `urls.landcover`, under OSM; default: false
    buildings?: 'flat' | 'extruded'; // default: 'flat'; extrusion opacity comes from `layers.buildings`
  };
  light?: LightOptions; // default: on (`true`); `false` writes no `light`
  sky?: boolean | SkyOptions; // default: true
  projection?: 'globe' | 'mercator' | 'vertical-perspective'; // default: 'globe'
};

type SatelliteOptions = {
  urls?: {
    base?: string; // default: the page origin, or 'https://tiles.versatiles.org' if unusable
    satellite?: string | TileJSONSpecification; // defaults to "/tiles/satellite-raster/tiles.json"
    osm?: string | TileJSONSpecification; // defaults to "/tiles/osm-vector/tiles.json"
    contours?: string | TileJSONSpecification; // defaults to "/tiles/contour-vector/tiles.json"
    elevation?: string | TileJSONSpecification; // defaults to "/tiles/elevation-raster/tiles.json"
    glyphsPattern?: string; // defaults to "/assets/glyphs/{fontstack}/{range}.pbf"
    sprite?: string | Array<{ id: string; url: string }>; // defaults to [{ id: "base", url: "/assets/sprites/base" }]
  };
  osmOverlay?: boolean | (OsmOverlayOptions & { layerOpacity?: boolean }); // default: true (palette 'gray'); false for bare imagery
  raster?: {
    // keys mirror MapLibre's raster-* paint properties
    opacity?: number;
    hueRotate?: number;
    brightnessMin?: number;
    brightnessMax?: number;
    saturation?: number;
    contrast?: number;
  };
  features?: {
    terrain?: boolean | { exaggeration?: number }; // exaggeration default: 1
    hillshade?: HillshadeOptions;
    contours?: boolean | { color?: string; opacity?: number; labels?: boolean }; // contour lines; default: false
  };
  light?: LightOptions; // default: on (`true`); `false` writes no `light`
  sky?: boolean | SkyOptions; // default: true
  projection?: 'globe' | 'mercator' | 'vertical-perspective'; // default: 'globe'
};
```

---

## `osm(options?): StyleSpecification`

```ts
osm(options?: OsmOptions)
```

Static properties for introspection:

```ts
osm.palettes:     Palette[]           // ['colorful', 'colorful-dark', 'natural', …, 'toner-dark', 'positrino', …]
osm.colorKeys:    (keyof ColorsOptions)[]  // all color key names
osm.layerGroups:  LayerGroupMap       // maps each LayerGroupOptions key to the layer IDs it controls
osm.textGroups:   TextGroupMap        // maps each text topic to the text layer IDs its label style sets
osm.defaults:     ResolvedOsm  // fully resolved defaults (theme: 'colorful')
osm.colors(palette: Palette): ResolvedColors
osm.languages(tileJSON: TileJSONSpecification): string[]
osm.supportsLandcover(tileJSON: TileJSONSpecification): boolean
osm.supportsContours(tileJSON: TileJSONSpecification): boolean
osm.supportsBathymetry(tileJSON: TileJSONSpecification): boolean
osm.slots: {
  belowLabels:  string  // below text labels, above icons/symbols
  belowSymbols: string  // below all symbols, above streets
  belowStreets: string  // below streets, above fill layers
  belowFills:   string  // below all fill layers
} // stable layer IDs for use as MapLibre `beforeId`; omit beforeId to place above everything
osm.resolveOptions(options?: OsmOptions): ResolvedOsm
osm.minimizeOptions(options?: OsmOptions): OsmOptions
osm.toCode(options?: OsmOptions): string
osm.validateOptions(options?: OsmOptions):
  | { ok: true;  issues: readonly []; options: ResolvedOsm }
  | { ok: false; issues: readonly OptionIssue[] }
```

`osm.defaults` and `osm.resolveOptions()` fill in every `sky` value except `sky.skyColor`, which stays
unset unless you set it: `osm()` takes it from the palette's `colors.water` when it builds. So a
resolved object can be fed straight back in as options — edit `colors.water` on top of it and the sky
still follows. A UI shows `colors.water` for the sky colour while it is unset.

`features.landcover` draws the [land cover](https://github.com/versatiles-org/landcover-vectors#using-it-with-osm)
below everything else: `osm.slots.belowFills` gets a copy of each fill that has kinds in it, reading its
`landcover` layer. OSM paints over it wherever it has data, and the stock layers don't change. It comes
in one of two ways:

- **A source of its own** (the default): `urls.landcover`. MapLibre overzooms it past its last zoom, so it
  shows at every zoom: opaque up to z12, and fading to 25 % by z14. A `{z}` template is assumed to end at
  z10, or at what its TileJSON's `landcover` layer states if it is an object.
- **Merged into OSM's source**: pass `urls.osm` a TileJSON that provides the land cover (see below), or the
  same URL as `urls.osm` and `urls.landcover`. Only one source is loaded, but MapLibre can't
  overzoom one layer of it, so the land cover ends with its data: opaque up to its last zoom, gone one
  zoom later, and land OSM doesn't map shows the background above that. The last zoom is the `maxzoom` of
  the `landcover` layer in `vector_layers`, and z10 when only a URL is given, so pass the TileJSON if
  yours ends elsewhere. A layer reaching the source's last zoom overzooms like a source of its own.

`osm.supportsLandcover(tileJSON)` tells whether a tileset can back `features.landcover`: it has the land
cover on its own or with other features, for `urls.landcover`, or merged into Shortbread, for `urls.osm`.
Plain Shortbread and missing metadata count as `false`. The rule is the same for every feature and comes from
the [feature tileset spec](https://docs.versatiles.org/compendium/specification_feature_tilesets#detecting-a-feature):

- `vector_layers` has the feature's layer with all its required fields: `landcover` with `kind`,
  `contours` with `ele` and `level`, or `bathymetry` with `min_depth`; and
- `tile_schema` is the feature's own (`versatiles/landcover@1.x`, for example) or Shortbread's.
  If it is `other` or missing, the tileset needs Shortbread's `land` layer, or no layers but features.

A source you name in `urls.landcover`, `urls.contours` or `urls.bathymetry` is used as it is, without this check.

`inlineSources` rejects when a source can't be fetched, so a server without the land cover needs
`features.landcover: false`, or a `urls.landcover` that points elsewhere.

`features.contours` draws contour lines, on `osm()` and `satellite()`: above the hillshade and below rivers,
buildings and roads, with the height in metres on the major lines. They fade in over z8–9. The colour is
the palette's `contour`, or `features.contours.color`; `satellite()` without an overlay has no palette and
draws them white. `opacity` multiplies the default opacity, and `labels: false` leaves the heights out. The
heights take the font and size scale of river names (`text.water.rivers`), but always face the viewer.

The tiles need a layer `contours` with the height as `ele` and `level` 1 on major lines, as `dem_contour` of
versatiles-rs writes it. Like the land cover it is a source of its own, `urls.contours`, or merged into OSM's:
pass `urls.osm` a TileJSON that provides them, or the same URL twice. Merged lines
fade out within one zoom after the last zoom of their layer, z13 if only a URL is given, unless that is the
source's last zoom too. `osm.supportsContours(tileJSON)` tells whether a tileset has them either way.

`features.bathymetry` shades the ocean by depth, on `osm()` only: one fill, `water-bathymetry`, right above
`water-ocean` and below everything else. It starts from the ocean's colour, so theme, `colors.water`, opacity
and recolouring carry over, and hiding `layers.water.ocean` hides it. Deeper water is darker, or lighter in dark themes
whose water is lighter than the land, or black: it always moves away from the land, so that the coast stays visible.

The tiles need a layer `bathymetry` with the shallow edge of each depth range as `min_depth`, in metres. Like the
land cover it is a source of its own, `urls.bathymetry`, or merged into OSM's. The data is coarse, about 450 m, so
the depths fade out over z12–14. Merged ones fade out within one zoom after the last zoom of their layer, z10 if
only a URL is given. `osm.supportsBathymetry(tileJSON)` tells whether a tileset has them either way.

Main-line rail fades in over z10–11, because the VersaTiles tiles mark service tracks with `service` from z10.
They are built with the `early_attributes` experiment of planetiler-shortbread. Shortbread tiles built without it
have `service` from z11, so on those a marshalling yard looks like main line during that fade.

`osm.validateOptions(options)` checks options **without throwing**, and reports every problem at once
rather than the first. `resolveOptions` stays the call for a program that cannot proceed — it throws,
with the same message it always did. This is for a tool handing back input someone else typed: a pasted
options object, a URL, a form.

```ts
osm.validateOptions({ textScale: 2, colors: { streetbg: '#f00' } });
// { ok: false, issues: [
//     { path: 'textScale',       message: '"textScale" — in v6 this is "text.scale"',
//       suggestion: 'text.scale' },
//     { path: 'colors.streetbg', message: '"colors.streetbg" — in v6 this is "colors.roadStreetBg"',
//       suggestion: 'colors.roadStreetBg' },
//   ] }
```

Each `path` is relative to the options object, so a UI can mark the control it names; `message`
describes that one node without the path prefixed; and `suggestion` carries the v6 key where the
migration tables know one, so "rename it for me" needs no parsing of English. Resolution runs once with
the validators collecting instead of throwing, so the list is what a single pass reached — it is not
guaranteed exhaustive, since a subtree that could not be read at all (`text: 42`) has nothing below it
to check. Fix what is reported and validate again, as with a compiler.

> **npm only.** `minimizeOptions`, `toCode`, `validateOptions` and the font-discovery helpers
> (`fetchFontFaces`, `fontCovers`, `fontScripts`, `languageScript`, `textScripts`, `FONT_SCRIPTS`) are
> not in the browser bundle served from the CDN.
> They exist to store options compactly or print a snippet — work for a style _editor_, which is an npm
> consumer with its own bundler. A page that loads `versatiles-style.js` builds a style and hands it to
> MapLibre, and attaching these to the exported function object would make them unremovable for every
> such page. Everything else documented here is in both. See `src/browser.ts`.

`osm.minimizeOptions(options)` returns the smallest options object that builds the same style: every
value equal to its default is dropped, with colours compared against the chosen palette's own
defaults. `osm(osm.minimizeOptions(x))` builds the same style as `osm(x)` — including for a full
`osm.resolveOptions()` object that a UI has edited — so it is the thing to store in a URL or a config
file. A resolved object comes back as small as the options that made it:

- `text` is written as the smallest tree that resolves to the same label styles, one property at a
  time: every topic in `fira_sans_regular` becomes `text: { font: 'fira_sans_regular' }`, and a value
  equal to a topic's own default is left out.
- `layers` collapses every group whose sub-groups all hold the same value: twelve `false` labels
  become `labels: false`. `icons` is never written — a resolved object sets `pois`, `markings` and
  `transit.stops` itself, so the alias has no effect there.
- `features.terrain` and `features.hillshade` become `true` when they equal what `true` resolves to.
- `light` is left out when it equals the default light; `light: false` is kept.
- `urls` goes back to `urls.base` when the URLs are its default paths, and is left out on the default base.
- Colours compare by value, so `#bfd9f2` from an `<input type="color">` equals the palette's `#BFD9F2`.
- `recolor.tint` and `recolor.blend` are removed at an amount of 0, and otherwise always carry their amount.

`osm.toCode(options)` returns a runnable snippet for those options, minimised first:

```ts
osm.toCode({ theme: 'gray', text: { scale: 1.5 } });
// returns:
// import { osm, inlineSources } from '@versatiles/style';
//
// const style = await inlineSources(osm({
//   theme: "gray",
//   text: {
//     scale: 1.5
//   },
//   urls: {
//     base: "https://tiles.versatiles.org"
//   }
// }));
```

It always goes through `inlineSources`, because the VersaTiles tile server publishes relative tile
URLs that MapLibre cannot resolve on its own. It always sets `urls.base` too, even where
`minimizeOptions` leaves it out as the default: the default base is the page origin, and a snippet
runs on another page or a server, where it would load tiles, glyphs and sprites from somewhere else.

`toCode(options, { target })` chooses the form. The default, `'npm'`, is the ES module above — for a
project with a bundler. `'browser'` writes what a plain HTML page needs instead: the CDN bundle in a
`<script>` tag and the `VersaTilesStyle` global, with the `await` wrapped in an async IIFE, because a
classic script is not a module and has no top-level await.

```ts
osm.toCode({ theme: 'gray' }, { target: 'browser' });
// returns:
// <script src="https://tiles.versatiles.org/assets/lib/versatiles-style/versatiles-style.js"></script>
// <script>
//   (async () => {
//     const style = await VersaTilesStyle.inlineSources(VersaTilesStyle.osm({
//       theme: "gray",
//       urls: {
//         base: "https://tiles.versatiles.org"
//       }
//     }));
//   })();
// </script>
```

Only `osm()` and `satellite()` have a `'browser'` form. The CDN bundle's entry is `src/browser.ts`, which
carries those two and nothing else, so `omt.toCode(…, { target: 'browser' })` would print a snippet calling
a global that does not exist; it throws instead, naming the default target.

`osm.layerGroups` mirrors the shape of `LayerGroupOptions`, with the layer IDs each group controls
at the leaves — useful for building a UI over the options, or for finding a layer to target with
`beforeId`. It is derived from the layers themselves, so it cannot drift from what the options
actually control.

```ts
osm.layerGroups.land.glacier; // ['land-glacier']
osm.layerGroups.buildings; // ['building:outline', 'building', 'building-3d']
Object.keys(osm.layerGroups.roads.streets); // ['pedestrian', 'track', 'service', …]
```

`buildings` lists all three footprint layers even though `features.buildings: 'flat'` and
`'extruded'` are mutually exclusive in any one style — the group controls whichever is generated.
`icons` is a cross-cutting alias, so it is listed as the union of `pois`, `markings` and
`transit.stops`.

`osm.textGroups` does the same for the text tree: each topic of `text` with the text layers its label
style sets. The topics are the label groups of `layers.labels`, plus `pois.general` and `pois.transit`
for the names drawn with POI and transit-stop icons. It is built from the same group tags, so the two
maps always agree. For a single layer that needs a value no topic gives, these are the IDs for
`map.setLayoutProperty`.

```ts
osm.textGroups.water.rivers; // ['label-water-river', 'label-water-stream']
osm.textGroups.pois.transit; // ['symbol-transit-bus', 'symbol-transit-tram', …]
```

The v5 palette builders (`colorful`, `shadow`, `graybeard`, `eclipse`, `neutrino`) have been removed in v6. Use `osm()` with a `theme` instead — see [Migration from v5](#migration-from-v5) below.

---

## `satellite(options?): StyleSpecification`

```ts
satellite(options?: SatelliteOptions)
```

Static properties for introspection:

```ts
satellite.colorKeys: string[] // color keys available in osmOverlay.colors
satellite.defaults:  ResolvedSatellite
satellite.languages(tileJSON: TileJSONSpecification): string[]
satellite.layerGroups: LayerGroupMap // osm.layerGroups, limited to the layers the overlay draws
satellite.textGroups: TextGroupMap // osm.textGroups: the overlay keeps every text layer
satellite.slots: {
  belowLabels:  string // below text labels, above icons/symbols
  belowSymbols: string // below all symbols, above the raster layer
  belowRaster:  string // below the satellite raster layer
} // stable layer IDs for use as MapLibre `beforeId`; omit beforeId to place above everything
satellite.resolveOptions(options?: SatelliteOptions): ResolvedSatellite
satellite.minimizeOptions(options?: SatelliteOptions): SatelliteOptions
satellite.toCode(options?: SatelliteOptions): string
```

Likewise `satellite.defaults` and `satellite.resolveOptions()` leave `sky.skyColor` unset;
`satellite()` takes it from the overlay's `colors.water`, or leaves it to MapLibre's own sky blue
(`#88C6FC`) when `osmOverlay` is `false`.

`satellite.minimizeOptions` and `satellite.toCode` work the same way. Overlay colours are compared
against the overlay's palette — `gray` unless `osmOverlay.theme` says otherwise — and an overlay
left at its defaults minimises away entirely, since the overlay is on by default.

`osmOverlay.layers` takes the same `LayerGroupOptions` as `osm()`, but the overlay drops every fill and
every land, water, site, airport and tunnel layer, so the imagery stays visible. `satellite.layerGroups`
is `osm.layerGroups` with only what is left: `land`, `water`, `sites`, `airport` and `buildings` are
absent, and `roads` and `transit.rail` have no tunnel layers. A UI over the overlay's layers should
use this map, so that it does not offer switches that change nothing. Those groups are still accepted
in `osmOverlay.layers`, and `satellite.minimizeOptions` removes them.

The OSM vector overlay (roads, boundaries, labels and POIs over the imagery) is rendered by default.
`true` uses the overlay's own defaults, `false` gives bare imagery with no vector layers, and an
object configures it — the same `boolean | object` shape as `features.terrain` and
`features.hillshade`.

The overlay defaults to the `gray` palette rather than `osm()`'s `colorful`: it is drawn over
imagery, so the least saturated palette keeps roads and labels from competing with the photo.
Pass `osmOverlay: { theme: … }` to choose another. Slot anchors are emitted either way,
so `satellite.slots` references stay valid.

Over imagery the overlay draws each line once: casings and bridge decks are dropped (for rail and
aerialways the solid base line stays and the dashed decoration goes), and each line class is dimmed
by its own factor to make up for the weight its casing carried.

`osmOverlay.layerOpacity: true` dims `boundary-country`, `boundary-state` and `street-motorway` with
`line-layer-opacity` in place of `line-opacity`, so a line that crosses itself (a border winding along
a river, a motorway's two carriageways) is composited once and reads evenly instead of brightening
where it overlaps. The motorway's opacity is raised where its two carriageways used to overlap (up
to ×1.6 around z10), so it keeps the weight it has without the option. It is off by default and only for **MapLibre GL JS 6.0 or newer**: MapLibre Native
(Android, iOS) does not implement the property and drops every layer that carries it
([maplibre-native#4298](https://github.com/maplibre/maplibre-native/issues/4298)). It is an overlay
option only — `osm()` rejects it.

---

## Other tile schemas: `omt()` and `protomaps()`

`osm()` draws [Shortbread](https://shortbread-tiles.org/) tiles, which is what VersaTiles serves. Two
other vector schemas have builders of their own, each on its own subpath:

```ts
import { omt } from '@versatiles/style/omt'; // OpenMapTiles
import { protomaps } from '@versatiles/style/protomaps'; // Protomaps Basemap

const a = omt({ theme: 'muted' });
const b = protomaps({ urls: { protomaps: 'pmtiles://https://example.org/planet.pmtiles' } });
```

**One function per schema, one subpath each, no registry.** The reason is the bundle: anything
reachable from the root entry is in the CDN build, so a page that only draws Shortbread would
otherwise download three schemas' worth of cartography. Importing a subpath is what decides that, not
a build flag — and nothing schema-neutral lives on these subpaths, so a caller using two schemas still
imports `Color`, `inlineSources`, `guessStyle` and the palettes once, from the root.

Each builder takes the **same option vocabulary** as `osm()` — `theme`, `colors`, `recolor`, `layers`,
`text`, `icon`, `light`, `sky`, `projection` — and carries the same statics (`palettes`, `colorKeys`,
`layerGroups`, `textGroups`, `defaults`, `colors`, `languages`, `slots`, `resolveOptions`,
`minimizeOptions`, `toCode`, `validateOptions`, `tileset`). The option names describe concepts rather than layers, so they
survive the change of tileset. What differs is only what the tiles themselves can express:

|                       | `osm()`                | `omt()`               | `protomaps()`                   |
| --------------------- | ---------------------- | --------------------- | ------------------------------- |
| tile source option    | `urls.osm`             | `urls.omt`            | `urls.protomaps` — **required** |
| default tileset       | tiles.versatiles.org   | tiles.openfreemap.org | none                            |
| `features.landcover`  | ✅ (`urls.landcover`)  | ✗ rejected            | ✅ (its own `landcover` layer)  |
| `features.contours`   | ✅ (`urls.contours`)   | ✗ rejected            | ✗ rejected                      |
| `features.bathymetry` | ✅ (`urls.bathymetry`) | ✗ rejected            | ✗ rejected                      |
| `supportsLandcover`   | ✅                     | ✗                     | ✗                               |
| max zoom              | 14                     | 14                    | 15                              |

A concept a schema cannot express is an **unknown option key that throws**, never an option that
silently does nothing — `omt({ features: { landcover: true } })` is an error naming the key.

**`protomaps()` requires `urls.protomaps`.** Protomaps publishes a PMTiles archive rather than a hosted
tile endpoint, and its docs discourage hotlinking the daily planet builds, so there is no sensible
default and a placeholder would 404 at the first tile request. The error names the fix. `defaults`,
`resolveOptions()` and `minimizeOptions()` still work without one, so a style editor can show the
defaults before an archive has been chosen.

`toCode()` on these builders emits the **subpath** import, so its output runs where it is pasted:

```ts
import { protomaps } from '@versatiles/style/protomaps';
import { inlineSources } from '@versatiles/style';
```

To have [`guessStyle()`](#guessstylesource-options-promisestylespecification) build one of these for a
tileset it recognises, pass the builder in `schemas` — see that section.

---

## `guessStyle(source, options?): Promise<StyleSpecification>`

```ts
guessStyle(
  source: string | TileJSONSpecification,
  options?: {
    urls?: {                          // the same shape as for osm() and satellite()
      base?:          string          // resolves relative URLs; the page origin, or tiles.versatiles.org outside a browser
      glyphsPattern?: string          // where the guessed style loads fonts from
      sprite?:        string | Array<{ id: string; url: string }>
    }
    fetch?: typeof globalThis.fetch   // used when `source` is a URL, as for inlineSources()
    schemas?: readonly SchemaBuilder[] // additional schemas to build for — see below
  }
)
```

Picks an appropriate style for a tileset: Shortbread vector tiles get a full `osm()` style; unknown
vector tiles get an auto-colored inspector style (one color per source-layer); raster tiles get a basic
raster layer, or a `satellite()` style when the TileJSON's `name` suggests imagery.

**OpenMapTiles and Protomaps tilesets need their schema passed in.** `guessSchema()` recognises every
schema without importing any of them, but building a style means importing the builder — and
`guessStyle` lives in the root entry, so importing every schema here would put all of them in the CDN
bundle. Inject instead, and pay only for what you import:

```ts
import { guessStyle } from '@versatiles/style';
import { omt } from '@versatiles/style/omt';

const style = await guessStyle(tileJSON, { schemas: [omt] });
```

Without it, an OpenMapTiles tileset falls back to the inspector style. The list is **additive**:
Shortbread still wins for Shortbread tiles, and injecting `omt` only decides whether a tileset already
detected as OpenMapTiles gets its real style. A schema of your own — any other `tileset.id` — is tried
after the built-in three, matched by its `sourceLayers`, in the order given.

`source` is either the **URL** of a TileJSON document, which is downloaded (relative `tiles` resolve
against the document), or a **TileJSON object** you already hold — a tile server has one from its
container's metadata — which is used without any network access (relative `tiles` resolve against `urls.base`). The object is not modified.

It never throws: an invalid `source`, an unknown option key, a failed download or a malformed document
each yield a blank but valid style. It returns a Promise in both forms, so callers need not tell them
apart.

From a URL, a Shortbread or satellite style still _references_ the document; pass it through
[`inlineSources()`](#inlinesourcesstyle-options-promisestylespecification) to make it self-contained.
From an object, the source is inlined already. `urls.glyphsPattern` and `urls.sprite` apply to the
Shortbread, satellite and inspector styles alike.

---

## `guessSchema(tileJSON): SchemaGuess`

```ts
guessSchema(tileJSON: TileJSONSpecification): SchemaGuess

type SchemaName = 'shortbread' | 'openmaptiles' | 'protomaps' | 'mapbox' | 'landcover'

type SchemaGuess =
  | { type: 'vector'; schema: SchemaName | undefined; candidates: SchemaScore[] }
  | { type: 'raster' }
  | { type: 'unknown' }                // not a TileJSON

type SchemaScore = {
  schema:  SchemaName
  matched: string[]                    // tileset source-layers counted as this schema's
  missing: string[]                    // this schema's source-layers the tileset lacks
  extra:   string[]                    // tileset source-layers not counted as this schema's
  score:   number                      // matched / all tileset source-layers, 0–1
}
```

Recognises the vector schema of a tileset. Synchronous and free of I/O, and takes only a TileJSON
object — download one with [`fetchTileJSON()`](#fetchtilejsonurl-options-promisetilejsonspecification)
first. It never throws.

It reads `vector_layers` and nothing else; `name` and `attribution` describe who built a tileset, not
what is in it. A source-layer id only one schema uses counts for that schema, except a `hillshade` with a `shade`: that is
VersaTiles' `hillshade-vector`, not Mapbox's. The ids several schemas
share — `boundaries`, `buildings` and `pois` (Shortbread and Protomaps), `landcover`, `landuse` and
`water` (OpenMapTiles, Protomaps and Mapbox), `aeroway`, `building` and `waterway` (OpenMapTiles and
Mapbox) — are decided by their `fields`: `class` against `kind`, `admin_level` against `kind_detail`,
`render_height` against `extrude`. Where the fields tell nothing they count for every schema that uses
them. A schema is recognised when at least half the tileset's source-layers are its, or at least eight
are, and it scores strictly higher than every other schema, or as high and the tileset has all of it;
otherwise `schema` is `undefined`. `candidates` lists all five, best first.

It knows the schemas without importing their styles, so it adds a small table to the root entry rather
than two schemas. `guessStyle()` uses it, and builds OpenMapTiles or Protomaps only when that schema's
function is passed in `schemas`.

**`'mapbox'` is recognised, not built.** It stands for Mapbox Streets v8 with the two tilesets Mapbox's
styles load beside it (Terrain v2 and Bathymetry v2). The package has no function that styles such
tiles, so `guessStyle()` answers them with the inspector style, like any vector tiles it cannot style.
What the recognition is for is reading: [`guessOptions`](#guessoptionsstyle-options-promiseoptionsguess)
takes a style built on Mapbox tiles.

**`'landcover'` is recognised, not built, either.** It is the landcover-vector tileset on its own, which
`osm()` draws under OSM with `features.landcover`. `guessStyle()` answers it with the inspector style.
Shortbread with the land cover merged in is `'shortbread'`, and `guessStyle()` draws its land cover.

---

## `inspectorStyle(tileJSON, options?): StyleSpecification`

```ts
inspectorStyle(
  tileJSON: TileJSONSpecification,   // must carry `vector_layers`
  options?: {
    urls?: {
      base?:          string         // resolves relative tile URLs
      glyphsPattern?: string         // where the labels load fonts from
    }
  }
)
```

A colour-coded style that draws **every source-layer** of a vector tileset, whatever it contains: a
translucent fill, a line and a `name` label per layer, each in one hue derived from the layer's name,
over a neutral background. Only the fill is filtered, to polygons, since MapLibre would fill a line as
if it were closed; nothing is hidden, so geometry shows up whichever type it turns out to be.

This is what you want when the tiles are unfamiliar, or when you are checking what a tileset actually
carries rather than how it is meant to look.

```ts
import { inspectorStyle } from '@versatiles/style';
const style = inspectorStyle(tileJSON);
```

It is the style [`guessStyle()`](#guessstylesource-options-promisestylespecification) falls back to
for vector tiles whose schema it cannot build — so if an OpenMapTiles tileset renders as flat
translucent blobs, you forgot `{ schemas: [omt] }`. Exporting it separately means you can also ask for
it deliberately, including for a tileset `guessStyle` _does_ recognise and would otherwise give real
cartography:

```ts
const real = await guessStyle(shortbreadTileJSON); // 200+ layers of cartography
const raw = inspectorStyle(shortbreadTileJSON); // 4 source-layers × 3 + background
```

Synchronous and performs no I/O, like `osm()` and `guessSchema()`: it takes a TileJSON **object**, so
pass a URL through [`fetchTileJSON()`](#fetchtilejsonurl-options-promisetilejsonspecification) first.

Unlike `guessStyle`, it **throws** — on a raster tileset (there are no named layers to inspect), on a
malformed TileJSON, or on an unknown option key. It is a builder, and you asked for this style
specifically, so bad input is an error rather than something to paper over.

The hue is keyed on the source-layer _name_, not on the tileset, so `water` is the same colour in
every style this builds and two tilesets can be compared side by side. With 360 hues, unrelated layers
start colliding at around 25 of them.

---

## `guessOptions(style, options?): Promise<OptionsGuess>`

```ts
import { guessOptions, deriveOptions } from '@versatiles/style/migrate';

guessOptions(
  style: string | StyleSpecification,   // the URL of a style document, or the style itself
  options?: {
    fetch?: typeof globalThis.fetch     // for the style, every TileJSON and the font list
    base?:  string                      // resolves a relative style URL
  }
): Promise<OptionsGuess>

deriveOptions(
  style: StyleSpecification,
  tileJSONs?: Record<string, TileJSONSpecification>,  // per source id, when already at hand
  fontNames?: string[]                                 // glyph names the target glyph server publishes
): OptionsGuess

type OptionsGuess =
  | { kind: 'osm';       options: OsmOptions;       report: GuessReport }
  | { kind: 'satellite'; options: SatelliteOptions; report: GuessReport }
  | { kind: 'unknown';                              report: GuessReport }

type GuessReport = {
  diagnostics: Diagnostic[]                                       // what was lost, guessed at, or chosen between
  provenance:  ProvenanceMap                                      // where each option came from, by option path
  sources:     { id: string; type: string; guess: SchemaGuess }[]
  evidence:    { probe: string; zoom: number; layers: string[] }[] // what was read, from which layers
}
```

For moving a map onto VersaTiles: reads a MapLibre or Mapbox style built for **OpenMapTiles, Protomaps,
Shortbread or Mapbox Streets** tiles and returns the options for `osm()` — or `satellite()`, when the
style draws imagery that its vector fills do not cover — whose style looks most like it. The options
are minimised, so they can go straight into `osm.toCode()`.

**Mapbox styles.** A style on Mapbox Streets v8 tiles is read like any other. Its `mapbox://` sources
have no TileJSON to fetch, so the schema is recognised from the source-layers the style reads, and
nothing has to be downloaded from Mapbox but the style itself. Checked against Mapbox Streets v12, whose
every filter and every property read here evaluates with MapLibre's expression engine. Two limits:
Mapbox's tiles have no feature for landfill, military areas, prisons or construction sites, so those
settings stay the theme's own; and a property written with an expression MapLibre does not have cannot
be evaluated, and is read as not set.

It lives in its own subpath because it carries the style spec's expression engine, which a caller who
only builds styles should not download. `guessOptions` downloads the style when given a URL, the
TileJSON of every vector source, and the font list of `osm()`'s default glyph server (`fetchFontFaces()`);
`deriveOptions` is the synchronous core and does no I/O. Neither
throws: what cannot be read yields `kind: 'unknown'` with the reason in `report.diagnostics`.

**How it reads a style.** Nothing is rendered. For each of 64 _probes_ — a motorway, a forest,
a city label, each with the feature that stands for it in each schema — the style's filters and paint
properties are evaluated with the style spec's own expression engine. That gives, per probe, the fill
colour, the casing, the label colour, halo and size, or the fact that the style draws nothing for it.
A source's schema comes from its TileJSON (`guessSchema`), or from the source-layers the style reads
when there is no TileJSON — as for a `mapbox://` URL.

**How it finds the colours.** `osm()` rarely paints a palette colour as it is: a river is the water
colour saturated and blended, a halo carries the halo colour's alpha. Rather than restating those
derivations, `osm()` is built with perturbed and random palettes, and each probe's colour is fitted
as an affine function of the palette keys it depends on. The foreign style's colours are then inverted
through that model in one least-squares solve. The nearest palette becomes `theme`, and a colour
becomes a `colors` override only where it clearly differs from the palette. The calibration takes
about half a second the first time, once per target and light or dark mode.

**What else it reads:** layer groups the style does not draw (`layers: { pois: false }`), the zoom its POI
icons start to show at (`layers.pois.minZoom`, where it isn't this style's 16), how the
borders and paths are dashed and how wide they are (`dashed` and `width` on the six
[line groups](#line-styles), where the style differs from what the chosen theme draws: its pattern at
the zoom read, or `false` for a solid line; its width as a multiple of this style's, compared at three
zooms and written only where it differs by more than a fifth), the label
language (`text.language`, `text.languageStrict`), the label size (`text.scale`), whether
street and river names stand up in a tilted map (`text.pitchAlignment`), the fonts
labels are set in (`font` per topic of `text`: a font the glyph server's font list also has as it is —
`Open Sans Bold` → `open_sans_bold` — otherwise its weight on Noto Sans; topics no probe reads follow
their group, then the style's family; without a font list, weights only), extruded
buildings, terrain, hillshade, the style's `light` as `light` (read from a lit hillshade where the style has no root `light`, and `false` where nothing is lit that a light would change), `sky` where it differs from what `osm()` derives, and
the projection — `mercator` when the style names none. For a satellite style, its `raster-*` paint
properties become `raster`, and its vector layers `osmOverlay`.

**What it does not carry over**, and says so in `report.diagnostics`: fonts the VersaTiles glyph server
does not publish, beyond their weight, and icons (the VersaTiles sprite is used), zoom-dependent styling
beyond the probe's zoom, and anything no probe covers. Tile URLs are not copied: the options build a
style on VersaTiles tiles.

### The report

```ts
type GuessReport = {
  diagnostics: Diagnostic[];          // what was lost, guessed at, or chosen between
  provenance: ProvenanceMap;          // where each option came from, by option path
  sources: { id; type; guess }[];     // the schema recognised for each source
  evidence: { probe; zoom; layers }[]; // what each probe read, and from which layers
};

type Diagnostic = {
  code: DiagnosticCode;   // stable and machine-readable: what to switch on, filter by and translate
  severity: 'error' | 'warning' | 'info';
  message: string;        // plain English, for a consumer that only prints strings
  optionPath?: string;    // the setting it concerns, in the *output* vocabulary: 'colors.water'
  origin?: { sourceId?; sourceLayer?; probe?; layers? }; // where it came from, in the *input* vocabulary
  data: …;                // typed per code — see below
};
```

A migration is best-effort, so it reports rather than throws, and a style editor needs more than prose:
it wants to mark _which setting_ is a guess, offer the alternatives a choice discarded, and block only
on what is actually wrong. Hence `code` rather than a sentence, and `optionPath` — the field that lets a
UI put a marker beside the control a person would use to fix the thing, instead of printing a list.

`data` is typed per code, so `switch (d.code)` narrows it with no cast; `is(d, code)` and
`byCode(diagnostics, code)` narrow it outside a switch. That matters most for the codes whose payload
_is_ the diagnostic: `color.conflict` carries the colours it passed over, grouped by colour with the
layers that drew each, which is the list a consumer offers back as a choice.

Severity belongs to the code, not to the call site, so one code cannot be blocking in one place and
incidental in another. Anything that fires on every import is `info` however unfortunate — `icons.replaced`
is true of every style with a sprite, and as a warning it would only teach people to stop reading the
list. `sortDiagnostics` orders them most severe first, then by code, then by option; `worst()` gives the
level to act on.

`line.dashByZoom` (info) says that a border's or a path's dash is an expression: `dashed` then holds the
pattern at the zoom the probe read (`data.zoom`), and what the style draws at other zooms is not carried
over.

Two kinds of loss are named separately because they are different: **`color.conflict`** is several layers
drawing the _same_ feature, where z-order picked a winner, and **`color.collapsed`** is the source telling
features apart that the target draws as one — Shortbread's POI layer is coarser than OpenMapTiles' by
design, so an OMT style that colours shops differently from restaurants loses that distinction
systematically, not incidentally.

### Provenance

`provenance` answers a question the options object structurally cannot. `minimizeOptions` deletes every
derived value that equals the target's default, so "read from the style, and it happened to match the
default" and "never derived at all" both come out as an absent key. Provenance records `observed` for the
first and `default` for the second — the difference between "this is what your style says" and "we had
nothing to go on". It is keyed by option path, and an entry may exist for an option that is absent from
`options`.

```ts
type Provenance = {
  origin: 'observed' | 'pooled' | 'inherited' | 'default';
  confidence?: number; // 0..1, only where a number was genuinely computed
  from?: string[]; // the probes that fed it
};
```

`pooled` is why the annotation is worth having: a topic no probe reads takes its value from a topic the
target styles the same way — lake names follow river names — and writes an option indistinguishable from
a first-hand reading. `inherited` means the chosen palette's value stands. `confidence` is present only
where something real was measured (a colour's evidence share); it is absent rather than invented for a
font, which has no such measure.

**Absence does not mean "nothing is known".** Provenance is recorded for the options under
`PROVENANCE_COVERS` — currently `theme`, `colors`, `text` and `icon` — and is simply not reported yet for
the rest, `layers` and `features` among them. A consumer that reads a missing entry as "nothing spoke for
this" would be wrong for every option outside that set, so `isCovered(optionPath)` tells the two apart:

```ts
import { isCovered } from '@versatiles/style/migrate';

const note = report.provenance[path];
if (note) showMarker(note.origin);
else if (isCovered(path)) showMarker('default'); // covered, and nothing spoke for it
// otherwise: not annotated yet — say nothing rather than guess
```

To judge a migration by eye, `npm run migrate-compare -- <style URL> …` renders each style next to its
migration at a few places, with live tiles on both sides, into `.cache/migrate-compare/index.html`.

---

## `styleMetadata(builder, options)` / `readStyleOptions(style)`

```ts
styleMetadata(builder: StyleBuilder, options: object, base?: StyleSpecification['metadata']): StyleSpecification['metadata']
readStyleOptions(style: StyleSpecification): StyleOptionsRecord | undefined

type StyleBuilder = 'osm' | 'satellite' | 'omt' | 'protomaps'
type StyleOptionsRecord = { builder: StyleBuilder; options: Record<string, unknown>; version: number }
```

Record the options a style was built from in its `metadata`, and read them back. This is the exact
round-trip a style **editor** wants: reopen a style.json it wrote earlier and get its options back, instead
of reconstructing them with [`guessOptions`](#guessoptionsstyle-options-promiseoptionsguess), which
evaluates probes and fits colours and is necessarily approximate. Foreign styles still need that; a style
this library wrote should not have to be guessed at.

```ts
const options = osm.minimizeOptions(edited);
const style = { ...osm(edited), metadata: styleMetadata('osm', options) };

// later, wherever that style.json turns up again
const record = readStyleOptions(style); // { builder: 'osm', options, version: 1 }
```

**Opt-in — the builders never write it themselves.** Two reasons. `osm(osm.minimizeOptions(x))` is
guaranteed to build the _identical_ style to `osm(x)`, and minimising drops representations that resolve
differently but render the same (a tint at amount 0, the `icons` alias); writing the resolved options into
the style would make those two styles differ in their metadata and break that guarantee. And every
consumer would carry a copy of every option in every style, for a field almost none of them read back. So
the caller that wants a round-trip asks for one, passing the minimised options it already holds.

`readStyleOptions` never throws: anything missing or malformed reads as `undefined`. `version` is the shape
of the record, not the package version — a reader branches on it; a record written before versions were
stamped reads as `0`.

`urls` is never recorded. It may hold a whole pre-fetched TileJSON, and it pins the style to the host that
built it. URLs are environment, not style, so the reader supplies its own.

---

## Swapping a style at runtime

Rebuilding a style and handing it to an existing map needs a full reload:

```ts
map.setStyle(osm({ features: { buildings: 'extruded' } }), { diff: false });
```

MapLibre's default diffing applies the new style to its model — `map.getStyle()` returns the right
thing — but tiles already parsed keep the buckets they were built with. A layer that was outside its
zoom range, or absent, when those tiles loaded stays invisible until something forces a re-parse.
Toggling `features.buildings` is exactly that case: it adds layers, and the loaded tiles carry no bucket
for them, so they appear only after a page reload.

---

## Projection

```ts
osm({ projection: 'globe' }); // default
osm({ projection: 'mercator' }); // pre-v6 behaviour
```

Web Mercator exaggerates area away from the equator — Greenland reads as the size of Africa — and
that distortion is worst at exactly the low zooms where the whole world is visible. `globe` is
correct there, and MapLibre transitions back to Mercator as you zoom in.

**Requires MapLibre GL JS 5.0+**; the package as a whole requires 5.5, declared as an optional peer
dependency so npm flags a mismatch without forcing an install. Renderers without projection support ignore the property and draw
Mercator, which is the pre-v6 behaviour: MapLibre GL JS 4.x, and the native/server renderers, which
are Mercator-only. A style therefore renders as a globe in a current browser and flat server-side —
worth knowing if you compare the two.

On a globe, `light` also decides which side of the atmosphere glows; see
[Atmosphere & lighting](#atmosphere--lighting) for how it stays in line with terrain and buildings.

Note the style spec accepts _any_ string for `projection.type`, so an unsupported value (`equal-earth`,
say) passes validation and then silently does nothing. The three values above are the ones MapLibre
implements.

---

## `isDarkMode(): boolean`

Returns `true` if the system preference is dark mode. In Node.js, always returns `false`. Use it to
pick a dark theme when the system asks for one:

```ts
const style = osm({ theme: isDarkMode() ? 'colorful-dark' : 'colorful' });
```

It is read when called, so to follow a later change, listen to the `prefers-color-scheme` media query
and rebuild the style.

---

## `labelLanguage(language): string`

The language labels are drawn in for a `text.language`, when the languages of the tiles aren't known:
`'user'` becomes the browser's language, or `'local'` where there is no browser, and codes are converted
as described under [Text & icons](#text--icons). `fontCovers()` and `languageScript()` read a language the
same way, so a UI can name the language a font warning is about:

```ts
labelLanguage('user'); // 'de' in a German browser, 'local' in Node.js
labelLanguage('zh-TW'); // 'zh-Hant'
labelLanguage('fr'); // 'fr'
```

---

## `fetchTileJSON(url, options?): Promise<TileJSONSpecification>`

```ts
fetchTileJSON(
  url: string,
  { fetch?: typeof globalThis.fetch }  // custom implementation; defaults to globalThis.fetch
)
```

Only needed when TileJSON metadata must be available at style-build time: to inline a source via `urls`, or to inspect a tileset with `osm.languages(tileJSON)`. For `osm` and `satellite`, passing a URL string in `urls` is simpler — the call stays synchronous and MapLibre resolves the document at map load.

To resolve an already-built style rather than a single document, use [`inlineSources()`](#inlinesourcesstyle-options-promisestylespecification).

---

## `clearTileSourceCache(): void`

`inlineSources()`, `fetchTileJSON()` and `guessStyle()` keep the TileJSON documents they download with
the default `fetch` in memory, for as long as the process or page lives. Call this to have them fetched
again, for example on a long-running server after a tileset was updated. A `fetch` passed as an option is
never cached.

---

## `fetchFontFaces(urls?, options?): Promise<FontFaceInfo[] | undefined>`

> **npm only**, with `fontCovers`, `fontScripts`, `languageScript`, `textScripts` and `FONT_SCRIPTS`
> below it: these answer which faces a glyph server has and which of them can write a given language —
> the question a font picker asks. Nothing in the style-building path uses them, so the CDN bundle
> leaves them out rather than have every page carry 4 KB it never calls.

```ts
fetchFontFaces(
  urls?: { base?: string; glyphsPattern?: string },  // resolved as in osm()
  options?: { fetch?: typeof globalThis.fetch }
)

type FontFaceInfo = {
  id: string          // 'fira_sans_condensed_light_italic' — a value for a `font` in `text`
  family: string      // 'Fira Sans'
  title: string       // 'Fira Sans Condensed Light Italic'
  weight: number      // 300
  italic: boolean
  width: string       // 'normal' | 'condensed' | 'extra-condensed' | …
  codeblocks: string  // the Unicode blocks the face covers, as the server publishes them
}
```

The faces a glyph server publishes, for a font picker over the `font` of each `text` topic. It reads
`font_families.json` from the directory that holds the `{fontstack}` folders of `glyphsPattern`
(default `/assets/glyphs/{fontstack}/{range}.pbf` on `base`), which VersaTiles glyph servers publish,
and returns the faces sorted by family, width, weight and italic.

It resolves to `undefined` when there is no list to read — a pattern without a `{fontstack}` path
segment, a server that does not publish the file, or a document that is not a face list — so a UI can
fall back to a free text field. It rejects only when the request itself fails.

### `fontCovers(face, language): boolean | undefined`

Whether a face from `fetchFontFaces()` has the glyphs to write labels in `language` — for a warning in
a font picker, not a guarantee. `language` is any `text.language`: `'user'` is the browser's language
first. Its script comes from `languageScript()`, and a few sample letters of it are checked against the
`codeblocks` the glyph server lists for the face in its `font_families.json`. A language written with
letters beyond its script's basic alphabet is checked for those letters too — Polish `ł`, Turkish `ğ`,
Vietnamese `ơ ư ạ ệ`, Yoruba `ẹ ọ ṣ`, Serbian `ђ џ` or `ć đ`, and 22 more languages. On
tiles.versatiles.org, Open Sans covers `'de'` but not `'az'`, `'ha'` or `'yo'`, Roboto not `'yo'`, and PT
Sans not `'vi'`. Those blocks are coarse, and a server's list can be incomplete, so coverage is a hint. It
is `undefined` when nothing can be checked: for `local` (names in every script), for a language `Intl`
cannot place, for a script it has no sample letters for, and for a face that lists no blocks at all.
MapLibre GL JS draws CJK ideographs, Hangul and kana with a local browser font by default, so a `false`
for Chinese, Japanese or Korean matters to MapLibre Native only.

```ts
const faces = await fetchFontFaces({ base: 'https://tiles.versatiles.org' });
fontCovers(
  faces!.find((f) => f.id === 'libre_baskerville_regular')!,
  'ru'
); // false
```

### `fontScripts(face): string[]`, `languageScript(language): string | undefined`, `textScripts(text): string[]` and `FONT_SCRIPTS`

For filtering a font picker by writing system. `FONT_SCRIPTS` lists the scripts that can be checked, as
ISO 15924 codes in a fixed order, Latin first: `'Latn'`, `'Cyrl'`, `'Grek'`, `'Armn'`, `'Hebr'`, `'Arab'`,
…, `'Hang'`, `'Hani'`, `'Jpan'`. `fontScripts(face)` returns the ones a face covers, in that order, with the
same sample-letter check against `codeblocks` as `fontCovers()` — `[]` for a face with no blocks.
`languageScript(language)` returns the script labels in a language are written in, as `fontCovers()`
determines it: from `Intl.Locale`, with simplified and traditional Chinese as `'Hani'` and Korean as
`'Hang'`, and `'user'` as the browser's language. It is `undefined` for `'local'`, for a language `Intl`
cannot place, and for a script outside `FONT_SCRIPTS`. So `fontCovers(face, language)` is
`fontScripts(face).includes(languageScript(language))` whenever the script is known — except for a
language with letters of its own, such as Vietnamese, which a face can lack while covering its script.

`textScripts(text)` returns the scripts of `FONT_SCRIPTS` that occur in a string — the labels a map shows,
say — in the same order. It reads each character's Unicode script, so digits, punctuation and spaces count
as none. Japanese is not a Unicode script: kana count as `'Jpan'` and kanji as `'Hani'`, so `'東京タワー'`
is `['Hani', 'Jpan']`, which is what a face needs to cover, since `'Jpan'` in `fontScripts()` checks kana
and an ideograph.

```ts
const faces = (await fetchFontFaces())!;
const latinGreekCyrillic = faces.filter((face) =>
  ['Latn', 'Grek', 'Cyrl'].every((script) => fontScripts(face).includes(script))
);
languageScript('uk'); // 'Cyrl'
languageScript('zh-TW'); // 'Hani'
textScripts('Αθήνα / Athens'); // ['Latn', 'Grek']
```

---

## `inlineSources(style, options?): Promise<StyleSpecification>`

```ts
inlineSources(
  style: StyleSpecification,
  { fetch?: typeof globalThis.fetch }
)
```

Resolves every `url`-referencing source in a style into a self-contained one: fetches the
TileJSON, inlines `tiles`, `minzoom`, `maxzoom`, `bounds`, `scheme`, `attribution` and, for vector tiles,
`vector_layers`, and removes the `url`. Returns a new style; the input is not mutated. Sources
without a `url` are left alone.

`vector_layers` is kept whole, `fields` included, as the TileJSON lists it. Without a `url`, it is
the only record of the layers the tiles hold, rather than the ones the style draws: MapLibre reads it
into the source's `vectorLayerIds`, and tools that inspect or edit a style list the layers from it.
The `osm()`, `satellite()` and `inspectorStyle()` sources built from a TileJSON object carry it too.
It adds the size of that list to the style, about 21 KB for the VersaTiles OSM tiles. An empty
`vector_layers` is left out: it names no layers, and MapLibre would report every style layer of the
source as missing.

So is a `url` with a scheme other than `http(s)`. A `pmtiles://…` source is not a TileJSON
reference: MapLibre reads the archive through a registered protocol, so it stays as it is while
the style's other sources are inlined.

A fetched document is checked for what the style needs: `tiles`, zooms, `bounds`, `attribution`,
`scheme` and `vector_layers`. The check is more lenient than `assertTileJSONSpecification()`, so
TileJSON 2.x documents work too. `bounds` that cross the antimeridian (west greater than east) are left
out, because MapLibre would draw nothing with them. `guessStyle()` and `inspectorStyle()` do the same.

This is the asynchronous half of the API. `osm()` and `satellite()` build a style with no I/O;
this fetches whatever they left as a reference. It is orthogonal to style building, so it also
works on `guessStyle()` output and on hand-written styles.

Use it when the style must stand on its own:

- published `style.json` artifacts,
- offline or air-gapped deployments,
- anywhere the first tile request should not wait for a TileJSON round-trip.

It is also the only place that can set the two source properties MapLibre cannot infer from a
TileJSON: raster `tileSize` (from `tile_size`) and raster-dem `encoding` (from `tile_schema`).
The `encoding` the TileJSON states wins over the source's own, because the builders write `terrarium` on
every elevation source. The source's own stands only where the TileJSON states none.

```ts
import { osm, inlineSources } from '@versatiles/style';

const style = osm({ theme: 'colorful' }); // { type: 'vector', url: '…/tiles.json' }
const standalone = await inlineSources(style); // { type: 'vector', tiles: [...], bounds, … }
```

---

## `Color`

An immutable colour, in any of six spaces. Every method returns a new instance; nothing mutates.

```ts
type Space = 'srgb' | 'hsl' | 'hwb' | 'hsv' | 'oklab' | 'oklch';

// Reading
Color.parse(input: string | Color): Color    // a Color is returned unchanged
Color.srgb(r, g, b, alpha?): Color           // 0–255
Color.hsl(h, s, l, alpha?): Color            // degrees, 0–100, 0–100
Color.hwb(h, w, b, alpha?): Color
Color.hsv(h, s, v, alpha?): Color
Color.oklab(l, a, b, alpha?): Color          // 0–1, ±0.4
Color.oklch(l, c, h, alpha?): Color          // 0–1, 0+, degrees
Color.from(space, coords, alpha?): Color
Color.mix(a, b, t?, options?): Color

// Where it is
color.space: Space
color.coords: readonly [number, number, number]
color.alpha: number
color.to(space): Color
color.srgb  // { r, g, b, alpha } — and .hsl, .hwb, .hsv, .oklab, .oklch, each named as CSS names it
color.with({ l: 0.8 }): Color                // replace channels of the current space, or alpha
color.round(digits?): Color

// Writing
color.asHex(): string                        // '#RRGGBB' / '#RRGGBBAA'
color.asString(): string                     // 'rgb(r,g,b)' / 'rgba(r,g,b,a)' — what styles contain
color.toCSS(space?, precision?): string      // 'oklch(0.7 0.15 45)' — for people, not for MapLibre
color.asArray(): [number, number, number, number]

// Measuring
color.luminance(): number                    // WCAG 2.1 relative luminance, 0–1
color.contrastRatio(other): number           // WCAG 2.1, 1–21
color.deltaEOK(other): number                // perceptual distance; 0.02 is one JND
color.inGamut(): boolean
color.toGamut(): Color                       // CSS Color 4 §14.2.1 — holds lightness and hue
color.hasPowerlessHue(): boolean             // true for grey, white and black in a polar space

// Transforming (all return a new Color)
color.mix(other, t?, { space, hue }): Color  // default space 'oklab', default hue 'shorter'
color.fade(amount): Color                    // 0–1; reduce alpha
color.opaque(): Color
color.over(top): Color                       // source-over composite
color.colorize(top): Color                   // top's hue and saturation, this lightness
color.blend(amount, other): Color            // 0–1; linear mix in sRGB, alpha included
color.tint(amount, other): Color             // 0–1; shift hue toward other
color.lighten(amount) / darken(amount): Color
color.brightness(value) / contrast(value) / gamma(value): Color
color.invert() / invertLuminosity(): Color
color.saturate(ratio) / rotateHue(degrees) / setHue(degrees): Color
```

### What it reads

Hex (3, 4, 6 or 8 digits), `transparent`, and `rgb()` `rgba()` `hsl()` `hsla()` `hwb()` `hsv()`
`oklab()` `oklch()` — in both CSS grammars, with `%` resolved against each channel's own reference,
all four angle units, and `/` alpha. Two relaxations accept more than CSS and never less: every
function takes commas _or_ spaces, and a bare number is allowed where CSS's legacy form demands a
percentage, so `hsl(120, 50, 50)` is a colour rather than an error.

`hsv()` is this library's own, not CSS.

Not supported, each rejected with an error that names it rather than a generic parse failure: named
colours (write the hex), `calc()`, `color-mix()`, relative colour syntax, `color()`, `light-dark()`,
`currentColor` and `none` components. Errors are `ColorParseError` and carry the original input.

### What it writes

**Any space in, sRGB out.** A colour may be authored in OKLCh, but `asString()` — the form every colour
in an emitted style takes — always produces `rgb()`/`rgba()`, converting and, if necessary, gamut-mapping
on the way.

That is not tidiness. MapLibre has two colour parsers and they disagree: the JS one in
`@maplibre/maplibre-gl-style-spec` reads CSS Color 4's space-separated syntax and all 148 named colours,
while the C++ one in `@maplibre/maplibre-gl-native` reads neither. A colour only the first understands
renders correctly in a browser, passes `validateStyleMin`, and draws as a **fully transparent layer** in
the native renderer, announced by nothing but a log line. `toCSS()` is where the other spaces can be
written, for reading and debugging.

---

## Other exports

These are exported from the package but are not part of the main API surface above.

```ts

// Validation — a predicate and an assertion for each shape.
isTileJSONSpecification(spec): spec is TileJSONSpecification
isRasterTileJSONSpecification(spec): spec is TileJSONSpecificationRaster
assertTileJSONSpecification(spec): asserts spec is TileJSONSpecification
assertRasterTileJSONSpecification(spec): asserts spec is TileJSONSpecificationRaster
```

The `is…` functions return a boolean and never throw, so they read as predicates:

```ts
if (isTileJSONSpecification(x)) {
  /* x is a TileJSONSpecification */
}
```

The `assert…` functions throw an `Error` naming the offending field — `spec.tilejson must be
"3.0.0", but got "2.2"` — which is what you want when validating input you expected to be valid.
They were previously one function whose `spec is T` signature promised the first behaviour while
delivering the second.

---

## Migration from v8

v9 points the default tile URLs at the renamed VersaTiles tilesets, whose names end with their format. The
option keys stay the same, and so does everything else.

| `urls.*`    | v8 default                            | v9 default                           |
| ----------- | ------------------------------------- | ------------------------------------ |
| `osm`       | `/tiles/osm/tiles.json`               | `/tiles/osm-vector/tiles.json`       |
| `landcover` | `/tiles/landcover-vectors/tiles.json` | `/tiles/landcover-vector/tiles.json` |
| `elevation` | `/tiles/elevation/tiles.json`         | `/tiles/elevation-raster/tiles.json` |
| `satellite` | `/tiles/satellite/tiles.json`         | `/tiles/satellite-raster/tiles.json` |

What to check when upgrading:

- **Tiles from tiles.versatiles.org.** Nothing to do. The server answers to both names.
- **A server of your own that serves the old names.** Rename the tilesets, or set the old paths
  explicitly, for every default you rely on:

  ```ts
  osm({ urls: { base, osm: '/tiles/osm/tiles.json', elevation: '/tiles/elevation/tiles.json' } });
  ```

  Without that, `inlineSources` rejects because it can't fetch the TileJSON, and a style handed to MapLibre
  without inlining draws nothing.

---

## Migration from v7

v8 changes how land cover reaches the map. It used to be merged into OSM's `land` and `water_polygons`,
and `features.landcover` only removed the fade-in of those fills. Now it is a tileset of its own, drawn
under OSM. A style without `features.landcover` keeps its layers and sources.

| v7                                                                        | v8                                                                                                                                                      |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `features.landcover` removes the fade-in of the stock fills               | It adds a source, `versatiles-landcover`, and 9 `landcover-*` fills below everything else. The stock fills keep their fade-in                           |
| The land cover comes with `urls.osm`                                      | It comes from `urls.landcover`, by default `/tiles/landcover-vectors/tiles.json`, or from `urls.osm` if that has a `landcover` layer                    |
| `osm.supportsLandcover(tileJSON)`: is `land` served below z7?             | Is this the land cover alone, or Shortbread with a `landcover` layer? The older merged tilesets, with no such layer, now answer `false`                 |
| `guessSchema` calls a tileset with only a `landcover` layer `'protomaps'` | It calls that `'landcover'`, a new `SchemaName`, so code that handles every name needs a case for it. `guessStyle` still gives it the inspector style   |
| `ResolvedOsmUrls` has `osm`, `elevation`, `glyphsPattern`, `sprite`       | It also has `landcover`, which `SatelliteUrlsOptions` and `ResolvedSatelliteUrls` don't: `satellite()` draws no land cover and rejects `urls.landcover` |
| `guessStyle` ignores a `landcover` layer beside Shortbread's              | It draws the land cover, and inlines the source so that it can read the last zoom                                                                       |

What to check when upgrading:

- **A server of your own.** `features.landcover: true` now needs the land cover tileset there, or a
  `urls.landcover` that points elsewhere. Without it, `inlineSources` rejects, because it can't fetch the
  source. If you only have a tileset with the older merge, turn the feature off: its low-zoom land cover
  no longer shows.
- **Deciding whether to turn it on.** Ask `osm.supportsLandcover` about the land cover's TileJSON, not about
  OSM's, unless your OSM tileset has the land cover merged in.
- **`osm.layerGroups`.** It doesn't list the `landcover-*` fills, because most styles don't have them.
  Rebuilding the style follows `layers`; changing a group's layers at runtime doesn't reach these.
- **Reading a fill's opacity.** `land-forest`, `water-area` and the other covered fills no longer become a
  constant with the feature on.

Some layers also look a little different, with no option to change. These fade in over one zoom now, rather
than appearing all at once (see [`npm run zoom-compare`](scripts/README.md)): `water-river`, `water-canal`,
`water-stream`, `water-ditch`, `water-drain`, `aerialway`, `aerialway:outline`, `bridge`, the bridge decks of
links, and `land-glacier` in `protomaps()`. In `omt()`, `water-canal` now starts at z12 and `bridge` at z13,
where its tiles begin. Code that sets `line-opacity` or `fill-opacity` on these layers replaces the fade.

---

## Migration from v6

v7 gives the map one light, on by default, and removes the two options it replaces. Everything not
listed here is unchanged.

| v6                                             | v7                                                                                                      |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `osm({ sun: true })`                           | `osm({ light: { direction: 210, altitude: 60, fixedToScreen: true } })`, or `osm()` for the new default |
| `osm({ sun: { direction, altitude } })`        | `osm({ light: { direction, altitude, fixedToScreen: true } })`                                          |
| `osm({ sun: { anchor: 'map' } })`              | `osm({ light: true })`                                                                                  |
| `osm({ sun: { color, intensity } })`           | `osm({ light: { color, intensity } })`                                                                  |
| `osm({ features: { hillshade: { anchor } } })` | `osm({ light: { fixedToScreen: anchor === 'viewport' } })`                                              |
| `osm()` — no light                             | `osm({ light: false })`                                                                                 |
| `SunOptions`, `ResolvedSun`                    | `LightOptions`, `ResolvedLight`                                                                         |

`light` defaults differ from `sun`'s: what `sun` left unset was 210° and 60°, what `light` leaves unset
is 315° and 45°. To keep a v6 look, write the v6 values out.

The same applies to `satellite()`, `omt()` and `protomaps()`. Passing `sun` or `hillshade.anchor` throws
an error that names the replacement: `osm: unknown option "sun" was removed in v7 — use "light"`.

**What changes without any change to your code:**

- **3D buildings and the atmosphere are lit by default.** A style with `features.buildings: 'extruded'`
  or a visible atmosphere gets a root `light`, from the north-west at 45°, turning with the map
  (`direction: 315`, `altitude: 45`). v6 wrote none unless `sun` was set, so buildings took MapLibre's
  own light, from the south-south-west.
- **Hillshade looks different.** Lit, it uses MapLibre's `combined` method, which takes the light's
  altitude and leaves flat ground clear; it no longer draws `hillshade.accentColor`. It is lit from the
  north-west (v6: from the north-north-west), turning with the map as in v6, from the same side as the
  buildings. `light: false` restores the v6 hillshade.
- **MapLibre GL JS 5.5.0 or newer is required** (v6: 5.0.0), and declared as the peer range. The lit
  hillshade writes `hillshade-method` and `hillshade-illumination-altitude`, which older versions
  reject. Styles without hillshade still load on 5.0, but that is no longer tested.
- **Out-of-range numbers throw.** `light.altitude` outside 0–90, `light.intensity`,
  `hillshade.exaggeration` and the `sky` blends outside 0–1, and a negative `terrain.exaggeration` used
  to build a style that MapLibre rejected or rendered nonsense from; now they throw an error naming the
  option. `light.direction` takes any angle and wraps it.
- **`guessOptions` writes `light: false`** for a style that has a hillshade, 3D buildings or a visible
  atmosphere but no light, so the options rebuild the style it read rather than lighting it.

---

## Migration from v5

| v5                                                                                                        | v6                                                                                                       |
| --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `colorful(options)`                                                                                       | `osm(options)`                                                                                           |
| `colorful({ baseUrl: 'https://…' })`                                                                      | `osm({ urls: { base: 'https://…' } })`                                                                   |
| `colorful({ tiles: ['https://…'] })`                                                                      | `osm({ urls: { osm: { tiles: ['https://…'] } } })`                                                       |
| `colorful({ hideLabels: true })`                                                                          | `osm({ layers: { labels: false } })`                                                                     |
| `colorful({ textScale: 1.2 })`                                                                            | `osm({ text: { scale: 1.2 } })`                                                                          |
| `colorful({ iconScale: 1.2 })`                                                                            | `osm({ icon: { scale: 1.2 } })`                                                                          |
| `colorful({ fonts: { regular, bold } })`                                                                  | `osm({ text: { font: regular, streets: { refs: { font: bold } }, pois: { general: { font: bold } } } })` |
| `colorful({ language: null })`                                                                            | `osm({ text: { language: 'local' } })`                                                                   |
| `colorful({ language: 'de', languageStrict: true })`                                                      | `osm({ text: { language: 'de', languageStrict: true } })`                                                |
| `await colorful({ terrain: true })`                                                                       | `osm({ features: { terrain: true } })`                                                                   |
| `colorful({ hillshade: true })`                                                                           | `osm({ features: { hillshade: true } })`                                                                 |
| `colorful({ experimental: { buildingHeights: true } })`                                                   | `osm({ features: { buildings: 'extruded' } })`                                                           |
| `colorful({ elevationTilejson: '…' })`                                                                    | `osm({ urls: { elevation: '…' }, features: { terrain: true } })`                                         |
| `colorful({ recolor: { rotate } })`                                                                       | `osm({ recolor: { rotateHue } })`                                                                        |
| `colorful({ recolor: { tintColor } })`                                                                    | `osm({ recolor: { tint: { color } } })`                                                                  |
| `colorful({ recolor: { blendColor } })`                                                                   | `osm({ recolor: { blend: { color } } })`                                                                 |
| `colorful({ bounds: […] })`                                                                               | — removed, no replacement                                                                                |
| `shadow(options)`                                                                                         | `osm({ ...options, theme: 'gray-dark' })`                                                                |
| `graybeard(options)`                                                                                      | `osm({ ...options, theme: 'gray' })`                                                                     |
| `eclipse(options)`                                                                                        | `osm({ ...options, theme: 'colorful-dark' })`                                                            |
| `neutrino(options)`                                                                                       | `osm({ ...options, theme: 'muted' })` _(closest match)_                                                  |
| `satellite({ rasterTilejson: '…' })`                                                                      | `satellite({ urls: { satellite: '…' } })`                                                                |
| `satellite({ overlayTiles: ['https://…'] })`                                                              | `satellite({ urls: { osm: { tiles: ['https://…'] } } })`                                                 |
| `satellite({ rasterSaturation: -0.3 })`                                                                   | `satellite({ raster: { saturation: -0.3 } })`                                                            |
| `satellite({ rasterOpacity, rasterHueRotate, rasterBrightnessMin, rasterBrightnessMax, rasterContrast })` | the same names, uncapitalized, under `satellite({ raster: {…} })`                                        |
| `satellite({ overlay: false })`                                                                           | `satellite({ osmOverlay: false })`                                                                       |
| `satellite({ language, textScale, iconScale })`                                                           | the overlay's own options, under `satellite({ osmOverlay: {…} })`                                        |
| `await guessStyle(tileJSON, options)`                                                                     | `await guessStyle(tileJSON, { urls: { base } })` — see note below                                        |
| `'basics:icon-cafe'` (sprite id)                                                                          | `'base:icon-cafe'` — but see below                                                                       |
| `'markers:icon-bicycle'` (sprite id)                                                                      | `'icons:bicycle'` — but see below                                                                        |

`bounds` is the only v5 option with no v6 equivalent: it is rejected with `"bounds" was removed in v6`.
Set the bounds on the map instead of in the style.

v5 shipped **two** sprite sheets, and both changed. `basics` was renamed `base`, and the old path is no
longer published; most ids only need the new prefix, but **22 were renamed or split**
(`icon-pharmacy` → `icon-pill`, `icon-place_of_worship` → one of seven religion icons, …). `markers`
was split into `extras` and `icons`, whose ids drop the group prefix — and watch the arrows, because
`symbol-arrow1` and `symbol-arrow2` each shift by one. `SPRITES.md` has the full mapping for both
sheets, under "Migrating sprite ids from v5".

`guessStyle` still accepts the TileJSON object v5 took, and now also a URL, which it downloads. Its options now use the same `urls` shape as `osm()`: v5's `baseUrl`, `glyphs` and `sprite` are
`urls.base`, `urls.glyphsPattern` and `urls.sprite`. Because
`guessStyle` never throws, the old option names do not fail loudly — they are unknown keys, which yield
a blank style — so this is one to grep for. It returns a Promise in both forms.

The palette mappings above name the closest v6 theme in character. They were chosen by per-colour RGB
distance against the published v5 styles, but the v6 themes have since been retuned against `colorful`,
so none of the four reproduces its v5 style exactly. A v5 style name passed as `theme` is rejected with
an error naming its v6 theme.

**Colour keys were renamed.** v5's 41 `colors` keys became 45: 7 kept their name
(`boundary`, `building`, `glacier`, `label`, `labelHalo`, `land`, `water`), 34 gained a group prefix, and 4 are new
(`background`, `siteSports`, `labelHousenumber`, `labelWater`). Fourteen more have been added since, `roadPrimary`, `roadSecondary` and `roadTertiary` with their `Bg` keys, `pathFoot`, `pathCycle`, `contour` and the five `labelPoi…` categories, for 59 in all. A v5 colour key that is not renamed is rejected with an error naming its v6 key.

| v5             | v6                  |
| -------------- | ------------------- |
| `agriculture`  | `natureAgriculture` |
| `buildingbg`   | `buildingBg`        |
| `burial`       | `areaBurial`        |
| `commercial`   | `areaCommercial`    |
| `construction` | `siteConstruction`  |
| `cycle`        | `transitCycle`      |
| `danger`       | `siteDanger`        |
| `disputed`     | `boundaryDisputed`  |
| `education`    | `siteEducation`     |
| `foot`         | `transitFoot`       |
| `grass`        | `natureGrass`       |
| `hospital`     | `siteHospital`      |
| `industrial`   | `areaIndustrial`    |
| `leisure`      | `natureLeisure`     |
| `motorway`     | `roadMotorway`      |
| `motorwaybg`   | `roadMotorwayBg`    |
| `park`         | `naturePark`        |
| `parking`      | `siteParking`       |
| `poi`          | `labelPoi`          |
| `prison`       | `sitePrison`        |
| `rail`         | `transitRail`       |
| `residential`  | `areaResidential`   |
| `rock`         | `natureRock`        |
| `sand`         | `natureSand`        |
| `shield`       | `labelShield`       |
| `street`       | `roadStreet`        |
| `streetbg`     | `roadStreetBg`      |
| `subway`       | `transitSubway`     |
| `symbol`       | `labelSymbol`       |
| `trunk`        | `roadTrunk`         |
| `trunkbg`      | `roadTrunkBg`       |
| `waste`        | `areaWaste`         |
| `wetland`      | `natureWetland`     |
| `wood`         | `natureWood`        |

### Removed types

Every other v5 export still resolves — `Color`, `randomColor`, `RandomColorOptions`,
`TileJSONSpecification*`, `VectorLayer`, `RecolorOptions`, `GuessStyleOptions`,
`SpriteSpecification`, `guessStyle` and `satellite` — with one exception besides the table below:
`getStyleVariants()` and the `StyleVariant` type were removed outright. They enumerated the styles
this project publishes to its CDN, which is release tooling rather than library API.

| v5 type                 | v6                                                                                     |
| ----------------------- | -------------------------------------------------------------------------------------- |
| `StyleBuilderOptions`   | `OsmOptions`                                                                           |
| `StyleBuilderColors`    | `ColorsOptions`                                                                        |
| `StyleBuilderColorKey`  | `keyof ColorsOptions` (or the `osm.colorKeys` array)                                   |
| `StyleBuilderFonts`     | `LabelStyle` (`font` on each node of `text`)                                           |
| `StyleBuilderFunction`  | — the palette builders are gone; use `osm()`                                           |
| `SatelliteStyleOptions` | `SatelliteOptions`                                                                     |
| `Language`              | — it was just `string \| null`; use `text.language`, with `'local'` in place of `null` |
| `styles` (object)       | — use `osm({ theme })`; the published set is built by this repo, not exported          |

---

## Migration from v5: colours

`Color` was rebuilt as a single immutable class over six colour spaces. `RGB`, `HSL` and `HSV` are gone
— they were type-only exports, so no runtime value disappeared with them.

| v5                                      | v6                                                  |
| --------------------------------------- | --------------------------------------------------- |
| `new RGB(255, 0, 0)`                    | `Color.srgb(255, 0, 0)`                             |
| `new HSL(120, 50, 50)`                  | `Color.hsl(120, 50, 50)`                            |
| `color.asRGB().r`                       | `color.srgb.r`                                      |
| `color.asHSL()` / `asHSV()`             | `color.hsl` / `color.hsv` (or `color.to('hsl')`)    |
| `color.toHSV()`                         | `color.hsv`                                         |
| `Color.RGB` / `Color.HSL` / `Color.HSV` | the static constructors above                       |
| `HSV.randomColor(options)`              | `randomColor(options)`, which now returns a `Color` |
| a transform returning `RGB`/`HSL`/`HSV` | every transform returns `Color`                     |

`asHex()`, `asString()`, `alpha`, `clone()` and the whole transform vocabulary keep their names and
meaning. Four behaviours changed on purpose:

- **Parsing is strict.** What v5 silently mangled now throws, naming the problem: `rgb(100%,0%,0%)` was
  read as `rgb(100,0,0)`, `rgba(255,0,0,50%)` came out opaque, `rgb(-5,0,0)` became `rgb(5,0,0)`, and a
  trailing `;` was accepted. Percentages, signs and decimals now mean what CSS says they mean.
- **`tint()` toward a colour with no hue leaves the colour alone.** v5 read white, black and grey as
  hue 0°, so tinting toward any of them turned everything red.
- **`blend()` interpolates alpha** instead of keeping the base's.
- **`lighten()` and `darken()` clamp their ratio** to 0–1, as `blend()` and `tint()` already did.

Colours written into a style are unchanged except that the four `marking-*` layers that used to be
`hsl(0,0%,0%)` — an accident of which class a transform returned — are now `rgb(0,0,0)`.
