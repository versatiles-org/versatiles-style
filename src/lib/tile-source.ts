import type { TileJSONSpecification } from '../types/index.js';
import type { TileSource } from '../options/index.js';
import { normalizeAttribution } from './utils.js';

/**
 * Build a MapLibre source descriptor from a tile source, without any I/O.
 *
 * Three input shapes, three outputs:
 *
 * - a **TileJSON URL** → `{ url }`. MapLibre fetches it at map load and fills in
 *   `tiles`, zooms, `bounds` and `attribution` itself, but neither resolves relative tile
 *   URLs nor reads the VersaTiles extensions (`tile_format`, `tile_schema`, `tile_size`).
 *   {@link inlineSources} does both, so the style should go through it before MapLibre.
 * - a **raw tile template** (contains `{z}`) → `{ tiles: [template] }`. There is no
 *   document to read, so nothing else can be stated.
 * - a **pre-fetched TileJSON** → every field inlined, no `url`.
 *
 * Never emit both `url` and `tiles`: MapLibre would fetch the TileJSON and then discard
 * it, because explicit source options take precedence over the fetched document.
 */
export function buildSourceDescriptor(
	type: 'vector' | 'raster' | 'raster-dem',
	source: TileSource,
	extra: Record<string, unknown> = {}
): Record<string, unknown> {
	if (typeof source === 'string') {
		return source.includes('{z}') ? { type, tiles: [source], ...extra } : { type, url: source, ...extra };
	}
	return { type, ...inlinedFields(source), ...extra };
}

/**
 * The subset of a TileJSON that belongs in a MapLibre source descriptor.
 *
 * `vector_layers` is kept whole, as the TileJSON lists them: a source without a `url` has no other
 * record of the layers its tiles hold, only of those its style draws. MapLibre reads them into the
 * source's `vectorLayerIds`, `map.getStyle()` returns them, and tools that inspect or edit a style
 * list the layers from them (issue #153). Whole entries, `fields` included, keep it valid TileJSON.
 *
 * An empty list is left out. It says nothing about the tiles: it only marks a TileJSON as vector
 * whose layers aren't known, which is how apps declare an inline OSM source. MapLibre would read it
 * as "no layers" and report every style layer of that source as missing.
 */
export function inlinedFields(tj: TileJSONSpecification & { tile_size?: number }): Record<string, unknown> {
	return {
		...(tj.tiles && { tiles: tj.tiles }),
		...(tj.minzoom !== undefined && { minzoom: tj.minzoom }),
		...(tj.maxzoom !== undefined && { maxzoom: tj.maxzoom }),
		...boundsField(tj),
		// MapLibre assumes `xyz`, and would ask a `tms` tileset for vertically flipped rows.
		...(tj.scheme && { scheme: tj.scheme }),
		...(tj.attribution && { attribution: normalizeAttribution(tj.attribution) }),
		// Only declare tileSize when the document states one (see the tile_size fix).
		...(tj.tile_size !== undefined && { tileSize: tj.tile_size }),
		...encodingField(tj),
		...('vector_layers' in tj &&
			Array.isArray(tj.vector_layers) &&
			tj.vector_layers.length > 0 && { vector_layers: tj.vector_layers }),
	};
}

/**
 * The `bounds` of a TileJSON, unless they cross the antimeridian (west greater than east). MapLibre
 * would match no tile against those and draw nothing. Without bounds it asks for tiles everywhere.
 */
export function boundsField(tj: TileJSONSpecification): { bounds?: [number, number, number, number] } {
	return tj.bounds && tj.bounds[0] <= tj.bounds[2] ? { bounds: tj.bounds } : {};
}

/**
 * The vector tile encoding a TileJSON declares: `encoding` when it is `mvt` or `mlt`, otherwise `mlt`
 * when `tile_format` is the MapLibre Tile media type. MapLibre decodes every vector source as MVT
 * unless told otherwise, so an MLT source without this renders nothing.
 *
 * Raster-dem encodings are not returned here, but by {@link demEncoding}: MapLibre cannot infer those
 * either, but a raster-dem source needs one even when its TileJSON states none.
 */
export function vectorEncoding(tj: TileJSONSpecification): 'mvt' | 'mlt' | undefined {
	if (tj.encoding === 'mvt' || tj.encoding === 'mlt') return tj.encoding;
	// MapLibre has not registered a media type for MLT yet; older tools use `vnd.maplibre-vector-tile`.
	if (tj.tile_format && /^(application\/)?vnd\.maplibre(-vector)?-tile$/i.test(tj.tile_format)) return 'mlt';
	return undefined;
}

function encodingField(tj: TileJSONSpecification): { encoding?: 'mvt' | 'mlt' } {
	const encoding = vectorEncoding(tj);
	return encoding ? { encoding } : {};
}

/**
 * The raster-dem encoding a TileJSON states: `encoding` when it is `terrarium` or `mapbox`, otherwise the
 * one its `tile_schema` names (`dem/terrarium`, `dem/mapbox`). Undefined when it states none.
 */
export function demEncoding(tj: TileJSONSpecification): 'terrarium' | 'mapbox' | undefined {
	if (tj.encoding === 'terrarium' || tj.encoding === 'mapbox') return tj.encoding;
	if (tj.tile_schema === 'dem/terrarium') return 'terrarium';
	if (tj.tile_schema === 'dem/mapbox') return 'mapbox';
	return undefined;
}
