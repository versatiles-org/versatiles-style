import type { TileJSONSpecification } from '../types/index.js';
import { boundsField, demEncoding, normalizeAttribution } from '../lib/index.js';

// Builds a MapLibre raster-dem source descriptor from either a tile URL pattern string
// or a fully resolved TileJSONSpecification. Shared by addTerrain and addHillshade.
export function buildElevationSource(elevation: string | TileJSONSpecification): {
	type: 'raster-dem';
	tiles?: string[];
	url?: string;
	tileSize?: number;
	encoding: 'terrarium' | 'mapbox';
	minzoom?: number;
	maxzoom?: number;
	bounds?: [number, number, number, number];
	scheme?: 'tms' | 'xyz';
	attribution?: string;
} {
	if (typeof elevation === 'string') {
		// A `{z}` placeholder marks a raw tile template; anything else is a TileJSON URL, which
		// MapLibre resolves at map load. `encoding` is a MapLibre source property rather than a
		// TileJSON field, so state the VersaTiles default here — `inlineSources` corrects it if
		// the fetched document says otherwise.
		return elevation.includes('{z}')
			? { type: 'raster-dem', tiles: [elevation], encoding: 'terrarium' }
			: { type: 'raster-dem', url: elevation, encoding: 'terrarium' };
	}

	const encoding = demEncoding(elevation) ?? 'terrarium';

	return {
		type: 'raster-dem',
		tiles: elevation.tiles,
		// Only declare `tileSize` when the TileJSON actually states one.
		...(elevation.tile_size !== undefined && { tileSize: elevation.tile_size }),
		encoding,
		...(elevation.minzoom !== undefined && { minzoom: elevation.minzoom }),
		...(elevation.maxzoom !== undefined && { maxzoom: elevation.maxzoom }),
		...boundsField(elevation),
		...(elevation.scheme && { scheme: elevation.scheme }),
		...(elevation.attribution && { attribution: normalizeAttribution(elevation.attribution) }),
	};
}
