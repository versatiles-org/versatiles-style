import type { StyleSpecification, TileJSONSpecification, TileJSONSpecificationVector } from '../types/index.js';
import { assertUsableTileJSON } from '../types/index.js';
import type { FetchLike, OsmUrlsOptions } from '../options/index.js';
import { DEFAULT_BASE, resolveHillshade, resolveLight, resolveTerrain } from '../options/index.js';
import { demEncoding, inlinedFields, loadTileSource, resolveTileJSONTiles } from '../lib/index.js';
import { addHillshade, addTerrain } from '../features/index.js';
import { resolveUrl } from '../options/index.js';
import { osm } from './osm.js';
import { checkKeys } from '../options/index.js';
import { satellite } from './satellite.js';
import type { SchemaBuilder } from './schema-builder.js';
import { guessSchema, qualifies } from './guess-schema.js';
import { inspectorStyle, isVectorTileJSON } from './inspector-style.js';
import { SCHEMA_NAMES } from './schema-signatures.js';

/**
 * Options for {@link guessStyle}.
 *
 * - `urls` — the same shape as for `osm()` and `satellite()`: `base` resolves relative URLs (`tiles`,
 *   glyphs, sprites) and defaults to the page origin, or tiles.versatiles.org outside a browser;
 *   `glyphsPattern` and `sprite` set where the guessed style loads fonts and icons from.
 * - `fetch` — used when `source` is a URL, as for `inlineSources()` and `fetchTileJSON()`.
 * - `schemas` — additional schemas to recognise, each the builder from its own subpath.
 *
 * ── Why `schemas` is an option and a registry was not ─────────────────────────
 *
 * Auto-dispatch is the one thing one-function-per-subpath does not
 * get for free. `guessStyle` lives in the root entry, so importing every schema here would reintroduce
 * exactly the bundle cost that design avoids — a CDN user who never touches OpenMapTiles would still
 * download it. Injection keeps the cost with the caller who asked for it:
 *
 * ```ts
 * import { guessStyle } from '@versatiles/style';
 * import { omt } from '@versatiles/style/omt';
 * await guessStyle(tileJSON, { schemas: [omt] });
 * ```
 *
 * This is acceptable here precisely where a global registry was not: `guessStyle` is already
 * async, already does runtime detection, already takes a function-valued option (`fetch`), and its
 * options never pass through `minimizeOptions`/`toCode`, so nothing here has to round-trip.
 *
 * The list is **additive**: which built-in schema a tileset is comes from `guessSchema`, which does not
 * depend on `schemas` at all — injecting `omt` only decides whether a tileset already detected as
 * OpenMapTiles gets its style or the inspector style. A schema of the caller's own (any other
 * `tileset.id`) is tried after that, by its `sourceLayers`, in the order given.
 */
export type GuessStyleOptions = {
	urls?: Pick<OsmUrlsOptions, 'base' | 'glyphsPattern' | 'sprite'>;
	fetch?: FetchLike;
	schemas?: readonly SchemaBuilder[];
};

/**
 * Words in a tileset's name that mean imagery. Whole words, since "Aerialways" and "Northolt" contain
 * "aerial" and "ortho" too. Anything but a letter ends a word, so `swiss_ortho_2024` counts. "satellite"
 * may go on, as in the German "Satellitenbilder".
 */
const SATELLITE_HINT =
	/(?<!\p{L})(satellite\p{L}*|aerials?|imagery|ortho((ph|f)otos?|photography|images?|imagery|mosaics?)?)(?!\p{L})/iu;

/** Whether a caller's own schema — one `guessSchema` does not know — looks like this tileset. */
function looksLike(tj: TileJSONSpecificationVector, sourceLayers: readonly string[]): boolean {
	const known = new Set(sourceLayers);
	return qualifies(tj.vector_layers.filter((l) => known.has(l.id)).length, tj.vector_layers.length);
}

// Build a minimal raster style for a raster TileJSON.
async function buildRasterStyle(
	source: string | TileJSONSpecification,
	tj: TileJSONSpecification,
	urls: GuessStyleOptions['urls']
): Promise<StyleSpecification> {
	if (isSatelliteHint(tj)) {
		return satellite({ urls: { ...urls, satellite: source } });
	}

	const base = urls?.base ?? DEFAULT_BASE;
	const sourceName = 'raster';
	// The same fields `inlineSources` and `satellite()` inline, so a tileset comes out the same either
	// way: `tileSize` only when the TileJSON states `tile_size`, and a normalised attribution.
	const sourceSpec = { type: 'raster', ...inlinedFields(resolveTileJSONTiles(tj, base)) };

	return {
		version: 8,
		sources: { [sourceName]: sourceSpec } as unknown as StyleSpecification['sources'],
		layers: [
			{
				id: 'background',
				type: 'background',
				paint: { 'background-color': '#000' },
			} as StyleSpecification['layers'][number],
			{
				id: sourceName,
				type: 'raster',
				source: sourceName,
			} as StyleSpecification['layers'][number],
		],
	};
}

// Build a relief style for an elevation TileJSON: a hillshade on 3D terrain over a plain background.
// Drawn as a plain raster instead, the encoded heights would show as colour noise. The hillshade is
// stronger than the 0.1 `osm()` and `satellite()` use under their map content: here it is the only
// content, and at 0.1 the relief looks washed out.
function buildElevationStyle(tj: TileJSONSpecification, base: string): StyleSpecification {
	const elevation = resolveTileJSONTiles(tj, base);
	const style: StyleSpecification = {
		version: 8,
		sources: {},
		layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#ccc' } }],
	};
	const hillshade = resolveHillshade({ exaggeration: 0.3 }) as Exclude<ReturnType<typeof resolveHillshade>, false>;
	const terrain = resolveTerrain(true) as Exclude<ReturnType<typeof resolveTerrain>, false>;
	addHillshade(style, hillshade, resolveLight(undefined, 'guessStyle'), elevation);
	addTerrain(style, terrain, elevation);
	return style;
}

function isSatelliteHint(tj: TileJSONSpecification): boolean {
	return SATELLITE_HINT.test(String((tj as { name?: unknown }).name ?? ''));
}

/**
 * Inspect a tileset and return the most appropriate MapLibre style.
 *
 * `source` is either the URL of a TileJSON document, which is downloaded (relative `tiles` are
 * resolved against the document), or a TileJSON object the caller already holds — a tile server has
 * one in memory from its container's metadata — which is used without any network access (relative
 * `tiles` are resolved against `options.urls.base`). The caller's object is not modified.
 *
 * Styles by tileset:
 * - Shortbread vector tiles → full `osm()` style
 * - OpenMapTiles or Protomaps vector tiles, with that schema injected (`options.schemas`) → its style
 * - Vector tiles matching a caller's own injected schema → that schema's style
 * - Unknown vector tiles → inspector style (one color-coded fill+line+label per source-layer)
 * - Elevation tiles (`tile_schema: dem/terrarium` or `dem/mapbox`) → hillshade on 3D terrain
 * - Raster tiles with satellite name hint → `satellite()` style
 * - Other raster tiles → minimal single-layer raster style
 *
 * Never throws — an invalid argument, a failed download or a malformed document all yield a
 * blank (but valid) StyleSpecification.
 */
export async function guessStyle(
	source: string | TileJSONSpecification,
	options?: GuessStyleOptions
): Promise<StyleSpecification> {
	// Everything is inside the try: the point of guessStyle is that it always yields a usable
	// style. A bad argument, an unreachable host, a malformed document — each falls back to a blank
	// style rather than surfacing. Previously the argument check and the download sat outside, so
	// the documented "never throws" contract was false for both.
	try {
		// An unknown option key is an invalid argument like any other: blank style, and no download.
		checkKeys(options, { urls: true, fetch: true, schemas: true }, 'guessStyle');
		checkKeys(options?.urls, { base: true, glyphsPattern: true, sprite: true }, 'guessStyle.urls');
		const urls = options?.urls;
		const base = urls?.base ?? DEFAULT_BASE;
		let tileJSON: TileJSONSpecification;
		// What osm()/satellite() receive: the URL, so the style references the document, or the resolved
		// object, so it is inlined — either way without a second download.
		let osmSource: string | TileJSONSpecification;

		if (typeof source === 'string') {
			if (!source) throw new TypeError('guessStyle: source must be a non-empty URL or a TileJSON object');
			const url = resolveUrl(base, source);
			tileJSON = await loadTileSource(url, options?.fetch);
			osmSource = url;
		} else if (source !== null && typeof source === 'object' && !Array.isArray(source)) {
			// resolve relative tiles against `base` on a copy, so the caller's object stays untouched
			tileJSON = resolveTileJSONTiles(source, base);
			osmSource = tileJSON;
		} else {
			throw new TypeError('guessStyle: source must be a non-empty URL or a TileJSON object');
		}

		assertUsableTileJSON(tileJSON);
		if (isVectorTileJSON(tileJSON)) {
			const builders = [osm, ...(options?.schemas ?? [])];
			// A built-in schema is recognised by `guessSchema`, and built only if its builder is at hand:
			// Shortbread always, the others when injected.
			const guess = guessSchema(tileJSON);
			const detected = guess.type === 'vector' && builders.find((b) => b.tileset.id === guess.schema);
			if (detected) return detected.tileset.build(osmSource, urls, tileJSON);
			// A caller's own schema, in the order given.
			for (const builder of builders) {
				if ((SCHEMA_NAMES as readonly string[]).includes(builder.tileset.id)) continue;
				if (looksLike(tileJSON, builder.tileset.sourceLayers)) return builder.tileset.build(osmSource, urls);
			}
			// Only the two keys `inspectorStyle` accepts. `urls` may also carry `sprite`, which it rejects
			// as unknown — and `guessStyle` never throws, so that rejection would surface as a *blank*
			// style rather than an error. Nothing in the inspector places an icon, so there is nothing
			// for a sprite to do here.
			return inspectorStyle(tileJSON, { urls: { base: urls?.base, glyphsPattern: urls?.glyphsPattern } });
		}
		// An elevation tileset is recognised by the encoding its TileJSON states (`tile_schema: dem/…`).
		if (demEncoding(tileJSON)) return buildElevationStyle(tileJSON, base);
		return await buildRasterStyle(osmSource, tileJSON, urls);
	} catch {
		// A blank style is still a valid style: the map loads, and the caller sees an empty map
		// rather than an exception at style-build time.
		return { version: 8, sources: {}, layers: [] };
	}
}
