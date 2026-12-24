import { Color } from '../color/index.js';
import type { TileSource } from '../options/index.js';
import type { StyleSpecification } from '../types/index.js';
import { addOwnSource, ownLayerOf } from './own-layer.js';

// Water depth: a layer `bathymetry` with one polygon class per depth range, whose shallow edge is
// `min_depth` in metres. Like the land cover it is a source of its own or merged into OSM's;
// `ownLayerOf` says what happens above its last zoom.

const SOURCE_NAME = 'versatiles-bathymetry';
const SOURCE_LAYER = 'bathymetry';
/** The last zoom where no TileJSON says otherwise: bathymetry-vector ends there. */
const DEFAULT_MAXZOOM = 10;

/**
 * The colour of the deepest water: darker than the ocean, or lighter where the ocean is already lighter
 * than the land, or black. So it never comes close to the land, which would hide steep coasts.
 */
function deepest(water: Color, land: Color): string {
	const { l, c, h } = water.oklch;
	const deep = l > land.oklch.l || l < 0.1 ? Math.max(l + 0.1, 0.18) : l * 0.75;
	return Color.oklch(deep, c, h || 0)
		.toGamut()
		.asString();
}

export type BathymetryPlacement = {
	/** The ocean's fill, which the depths are a copy of and go right above. */
	oceanId: string;
	land: string;
	/** Where the depths come from: another source than `osm`, or the same one if they are merged. */
	source: TileSource;
	/** The style's vector source, under its id in `style.sources`. */
	osm: { id: string; source: TileSource };
};

export function addBathymetry(style: StyleSpecification, placement: BathymetryPlacement): void {
	const { oceanId, land, source, osm } = placement;
	const at = style.layers.findIndex((layer) => layer.id === oceanId);
	const ocean = style.layers[at];
	if (ocean?.type !== 'fill') return; // the ocean is hidden
	const own = ownLayerOf(source, osm, SOURCE_LAYER, SOURCE_NAME, DEFAULT_MAXZOOM);
	const { id, endsAt } = own;
	addOwnSource(style, own, source);
	// Overzoomed, the shapes say little about a harbour, so they are gone at z14.
	const [from, to] = endsAt === undefined ? [12, 14] : [endsAt, endsAt + 1];
	const color = ocean.paint?.['fill-color'] as string;
	const opacity = (ocean.paint?.['fill-opacity'] as number | undefined) ?? 1;
	style.layers.splice(at + 1, 0, {
		...ocean,
		id: 'water-bathymetry',
		source: id,
		'source-layer': SOURCE_LAYER,
		maxzoom: to,
		paint: {
			...ocean.paint,
			// The square root gives the shelves, where most of the detail is, a large part of the range.
			'fill-color': [
				...['interpolate', ['linear'], ['sqrt', ['get', 'min_depth']]],
				...[0, color, 95, deepest(Color.parse(color), Color.parse(land))],
			],
			'fill-opacity': ['interpolate', ['linear'], ['zoom'], from, opacity, to, 0],
		},
	} as unknown as typeof ocean);
}
