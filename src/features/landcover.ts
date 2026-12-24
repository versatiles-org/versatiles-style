import type { StyleSpecification } from '../types/index.js';
import { landcoverLayerOf, type TileSource } from '../options/index.js';
import { buildSourceDescriptor, scaleValue } from '../lib/index.js';
import { ownLayerOf } from './own-layer.js';

// Land cover under OSM (https://github.com/versatiles-org/landcover-vectors#using-it-with-osm).
//
// The land cover is a layer of its own, `landcover`, with one attribute, `kind`, and is drawn below all
// of OSM: OSM paints over it wherever it has data, and it shows wherever OSM has none. Each of its fills
// is a copy of the finished style's fill for the same kinds, so theme, recolouring and hidden groups
// carry over. The stock layers are not touched.
//
// It comes either as a source of its own or merged into OSM's; `ownLayerOf` says what happens above its
// last zoom.

const SOURCE_NAME = 'versatiles-landcover';
const SOURCE_LAYER = 'landcover';
/** The land cover's last zoom where no TileJSON says otherwise: landcover-vector ends there. */
const DEFAULT_MAXZOOM = 10;

// Opaque up to z12, where the overzoomed outlines grow coarse, and 25 % from z14 on, so land OSM doesn't
// map keeps a hint of colour.
const overzoomedOpacity = () => ['interpolate', ['linear'], ['zoom'], 12, 1, 14, 0.25];
const endingOpacity = (maxzoom: number) => ['interpolate', ['linear'], ['zoom'], maxzoom, 1, maxzoom + 1, 0];

// The fully-faded-in opacity of a fill-opacity value that may be a constant number or a
// ['interpolate', ['linear'], ['zoom'], z0, v0, …] zoom ramp. It carries a group's opacity from `layers`.
function fadedInOpacity(value: unknown): number {
	if (typeof value === 'number') return value;
	if (Array.isArray(value) && value[0] === 'interpolate') {
		let max = 0;
		for (let i = 4; i < value.length; i += 2) {
			if (typeof value[i] === 'number') max = Math.max(max, value[i] as number);
		}
		return max;
	}
	return 1; // no opacity set → fully opaque
}

export type LandcoverPlacement = {
	/** Per stock fill layer id, the land cover's kinds it draws. The schema's own dialect. */
	kinds: ReadonlyMap<string, readonly string[]>;
	/** The layer to insert the land cover's fills before. */
	beforeId: string;
	/** Where the land cover comes from: another source than `osm`, or the same one if it is merged. */
	source: TileSource;
	/** The style's vector source, under its id in `style.sources`. */
	osm: { id: string; source: TileSource };
};

export function addLandcover(style: StyleSpecification, placement: LandcoverPlacement): void {
	const { kinds, beforeId, source, osm } = placement;
	const { id, extra, endsAt } = ownLayerOf(source, osm, landcoverLayerOf, SOURCE_NAME, DEFAULT_MAXZOOM);

	const fills = style.layers.flatMap((layer) => {
		const layerKinds = kinds.get(layer.id);
		if (layerKinds === undefined || layer.type !== 'fill') return [];
		const { minzoom: _, ...rest } = layer;
		const ramp = endsAt === undefined ? overzoomedOpacity() : endingOpacity(endsAt);
		return [
			{
				...rest,
				id: `landcover-${layer.id}`,
				source: id,
				'source-layer': SOURCE_LAYER,
				filter: ['in', ['get', 'kind'], ['literal', [...layerKinds]]],
				paint: { ...layer.paint, 'fill-opacity': scaleValue(ramp, fadedInOpacity(layer.paint?.['fill-opacity'])) },
			} as typeof layer,
		];
	});
	// every group hidden: nothing reads the source, so a server without it shouldn't be asked for it
	if (fills.length === 0) return;

	if (extra) {
		style.sources[id] = buildSourceDescriptor('vector', source, extra) as StyleSpecification['sources'][string];
	}
	style.layers.splice(
		style.layers.findIndex((layer) => layer.id === beforeId),
		0,
		...fills
	);
}
