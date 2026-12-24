import type { TileJSONSpecification } from '../../types/index.js';

// Features beyond Shortbread come as one vector layer each, in a tileset of their own or merged into
// another. Names and rules: https://docs.versatiles.org/compendium/specification_feature_tilesets

/** Every feature's layer, which its `tile_schema` is named after too, and the fields it must have. */
const FEATURES = {
	landcover: ['kind'],
	contours: ['ele', 'level'],
	bathymetry: ['min_depth'],
	hillshade: ['shade'],
	mountain_peaks: ['kind'],
};

export type FeatureLayerName = keyof typeof FEATURES;

type VectorLayerEntry = { id?: unknown; fields?: unknown; maxzoom?: number };

function vectorLayersOf(tileJSON: TileJSONSpecification): VectorLayerEntry[] {
	const layers = (tileJSON as { vector_layers?: unknown }).vector_layers;
	return Array.isArray(layers) ? (layers as VectorLayerEntry[]) : [];
}

/** The last zoom a tileset states for one of its layers. */
export function layerMaxzoomOf(tileJSON: TileJSONSpecification, name: FeatureLayerName): number | undefined {
	return vectorLayersOf(tileJSON).find(({ id }) => id === name)?.maxzoom;
}

/**
 * Whether a tileset provides a feature, on its own or merged with others.
 *
 * The layer isn't proof enough: OpenMapTiles, Protomaps and Mapbox have a `landcover` as well. So the
 * tileset must also state the feature's schema or Shortbread's, or, if it states none, have Shortbread's
 * `land` layer or nothing but features.
 */
export function providesFeature(tileJSON: TileJSONSpecification, name: FeatureLayerName): boolean {
	const layers = vectorLayersOf(tileJSON);
	const fields = layers.find(({ id }) => id === name)?.fields;
	if (!fields || typeof fields !== 'object' || !FEATURES[name].every((field) => field in fields)) return false;

	const schema = tileJSON.tile_schema ?? 'other';
	if (schema !== 'other') return new RegExp(`^(shortbread|versatiles/${name}(@1(\\.|$)|$))`).test(schema);
	return (
		layers.some(({ id }) => id === 'land') || layers.every(({ id }) => Object.keys(FEATURES).includes(id as string))
	);
}
