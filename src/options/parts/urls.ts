import { checkKeys } from './keys.js';
import { resolveUrl } from './resolve-url.js';
import type { TileJSONSpecification } from '../../types/index.js';
import { type SpriteEntries, resolveSprite } from './sprite.js';

/**
 * A tile source: a URL string, or a TileJSON document the caller already holds.
 *
 * A string is a TileJSON URL unless it contains a `{z}` placeholder, in which case it
 * is a raw tile template. Pass an object (see `fetchTileJSON`) when the style must be
 * self-contained at build time, or when the source needs fields MapLibre cannot infer.
 */
export type TileSource = string | TileJSONSpecification;

/** A `fetch`-compatible function, used to download TileJSON documents. */
export type FetchLike = typeof fetch;

export type OsmUrlsOptions = {
	base?: string;
	osm?: TileSource;
	/**
	 * The land cover `features.landcover` draws. The same source as `osm` means it is merged into OSM's
	 * tiles. A TileJSON in `osm` that carries the land cover says so itself, and needs no `landcover`.
	 */
	landcover?: TileSource;
	/** The contour lines `features.contours` draws: a source of their own or `osm`'s, like `landcover`. */
	contours?: TileSource;
	elevation?: TileSource;
	glyphsPattern?: string;
	sprite?: SpriteEntries;
};

export type SatelliteUrlsOptions = Omit<OsmUrlsOptions, 'landcover'> & {
	satellite?: TileSource;
};

export type ResolvedOsmUrls = {
	osm: TileSource;
	landcover: TileSource;
	contours: TileSource;
	elevation: TileSource;
	glyphsPattern: string;
	sprite: SpriteEntries;
};

export type ResolvedSatelliteUrls = Omit<ResolvedOsmUrls, 'landcover'> & {
	satellite: TileSource;
};

type VectorLayerEntry = { id?: unknown; fields?: unknown; maxzoom?: number };

function vectorLayersOf(tileJSON: TileJSONSpecification): VectorLayerEntry[] {
	const layers = (tileJSON as { vector_layers?: unknown }).vector_layers;
	return Array.isArray(layers) ? (layers as VectorLayerEntry[]) : [];
}

/**
 * A tileset's land cover layer: `landcover`, with a `kind`. OpenMapTiles and Mapbox have a `landcover`
 * with a `class`, which isn't this, and Protomaps one with a `kind`, which `isMergedLandcover` and
 * `osm.supportsLandcover` tell apart by the layers around it.
 */
export function landcoverLayerOf(tileJSON: TileJSONSpecification): VectorLayerEntry | undefined {
	return vectorLayersOf(tileJSON).find(
		({ id, fields }) => id === 'landcover' && fields !== null && typeof fields === 'object' && 'kind' in fields
	);
}

/** Whether a tileset is the land cover on its own: its only layer. */
export function isLandcoverTileset(tileJSON: TileJSONSpecification): boolean {
	return landcoverLayerOf(tileJSON) !== undefined && vectorLayersOf(tileJSON).length === 1;
}

/** Whether a tileset is Shortbread with the land cover merged in. Protomaps has no `land` layer. */
export function isMergedLandcover(tileJSON: TileJSONSpecification): boolean {
	return landcoverLayerOf(tileJSON) !== undefined && vectorLayersOf(tileJSON).some(({ id }) => id === 'land');
}

/** A tileset's contour lines: a layer `contours` with the height as `ele`, as `dem_contour` writes it. */
export function contoursLayerOf(tileJSON: TileJSONSpecification): VectorLayerEntry | undefined {
	return vectorLayersOf(tileJSON).find(
		({ id, fields }) => id === 'contours' && fields !== null && typeof fields === 'object' && 'ele' in fields
	);
}

/** Whether a tileset can back `features.contours`: the contour lines alone, or Shortbread with them merged in. */
export function hasContours(tileJSON: TileJSONSpecification): boolean {
	const layers = vectorLayersOf(tileJSON);
	return contoursLayerOf(tileJSON) !== undefined && (layers.length === 1 || layers.some(({ id }) => id === 'land'));
}

/** `urls.contours`, or `osm` if its TileJSON says the lines are merged in. */
function resolveContoursSource(base: string, contours: TileSource | undefined, osm: TileSource): TileSource {
	const merged = contours === undefined && typeof osm === 'object' && hasContours(osm);
	return merged ? osm : resolveTileSource(base, contours, '/tiles/contour-vector/tiles.json');
}

/** Host that serves the default `/tiles/...` and `/assets/...` paths. */
const VERSATILES_HOST = 'https://tiles.versatiles.org';

/**
 * Base URL for every relative path in `urls`: the page origin when there is a usable one,
 * otherwise the VersaTiles host.
 *
 * `location.origin` cannot be trusted blindly. In a `srcdoc` or sandboxed iframe, a `data:`
 * document or a `file://` page it is the *string* `"null"` — not `null` — so a plain `??` never
 * reaches its fallback, and every `new URL(path, "null")` then throws
 * `TypeError: Invalid base URL`, killing the whole style build. Validate it instead of
 * defaulting on it. See issue #127.
 */
function resolveDefaultBase(): string {
	const origin = globalThis?.document?.location?.origin;
	if (!origin || origin === 'null') return VERSATILES_HOST;
	try {
		new URL(origin);
		return origin;
	} catch {
		return VERSATILES_HOST;
	}
}

export const DEFAULT_BASE = resolveDefaultBase();

/**
 * Whether a URL has a scheme other than `http(s)`, such as `pmtiles://`, which belongs to a protocol
 * registered with `maplibregl.addProtocol()`. `inlineSources` draws the same line.
 */
function hasCustomScheme(url: string): boolean {
	const scheme = /^([a-z][a-z\d+.-]*):/i.exec(url)?.[1].toLowerCase();
	return scheme !== undefined && scheme !== 'http' && scheme !== 'https';
}

/**
 * Resolve a tile source: a pre-fetched TileJSON object passes through, a URL (or the fallback) is made
 * absolute against `base`. Style building stays free of I/O.
 *
 * A URL with a custom scheme is left as written. It is absolute already, and `new URL()` would mangle
 * the usual `pmtiles://https://host/x.pmtiles`: for a non-special scheme it reads `https:` as a host
 * with an empty port and drops the colon, giving `pmtiles://https//host/x.pmtiles` (issue #152).
 *
 * Exported because each schema resolves its own URLs in its own directory — see the note on
 * `src/options/index.ts` about why per-schema option code does not live here.
 */
export function resolveTileSource(base: string, value: TileSource | undefined, fallback: string): TileSource {
	if (typeof value === 'object') return value;
	const url = value ?? fallback;
	return hasCustomScheme(url) ? url : resolveUrl(base, url);
}

export function resolveOsmUrls(urls?: OsmUrlsOptions, path = 'urls'): ResolvedOsmUrls {
	checkKeys(
		urls,
		{ base: true, osm: true, landcover: true, contours: true, elevation: true, glyphsPattern: true, sprite: true },
		path
	);
	const base = urls?.base ?? DEFAULT_BASE;
	const osm = resolveTileSource(base, urls?.osm, '/tiles/osm-vector/tiles.json');
	const merged = urls?.landcover === undefined && typeof osm === 'object' && isMergedLandcover(osm);
	return {
		osm,
		landcover: merged ? osm : resolveTileSource(base, urls?.landcover, '/tiles/landcover-vector/tiles.json'),
		contours: resolveContoursSource(base, urls?.contours, osm),
		elevation: resolveTileSource(base, urls?.elevation, '/tiles/elevation-raster/tiles.json'),
		glyphsPattern: resolveUrl(base, urls?.glyphsPattern ?? '/assets/glyphs/{fontstack}/{range}.pbf'),
		sprite: resolveSprite(base, urls?.sprite ?? [{ id: 'base', url: '/assets/sprites/base' }]),
	};
}

export function resolveSatelliteUrls(urls?: SatelliteUrlsOptions, path = 'urls'): ResolvedSatelliteUrls {
	checkKeys(
		urls,
		{ base: true, satellite: true, osm: true, contours: true, elevation: true, glyphsPattern: true, sprite: true },
		path
	);
	const base = urls?.base ?? DEFAULT_BASE;
	const osm = resolveTileSource(base, urls?.osm, '/tiles/osm-vector/tiles.json');
	return {
		satellite: resolveTileSource(base, urls?.satellite, '/tiles/satellite-raster/tiles.json'),
		osm,
		contours: resolveContoursSource(base, urls?.contours, osm),
		elevation: resolveTileSource(base, urls?.elevation, '/tiles/elevation-raster/tiles.json'),
		glyphsPattern: resolveUrl(base, urls?.glyphsPattern ?? '/assets/glyphs/{fontstack}/{range}.pbf'),
		sprite: resolveSprite(base, urls?.sprite ?? [{ id: 'base', url: '/assets/sprites/base' }]),
	};
}

export function convertSatelliteUrlsToOsmUrls(urls: undefined | SatelliteUrlsOptions): undefined | OsmUrlsOptions {
	if (!urls) return undefined;
	return {
		base: urls.base,
		osm: urls.osm,
		contours: urls.contours,
		elevation: urls.elevation,
		glyphsPattern: urls.glyphsPattern,
		sprite: urls.sprite,
	};
}
