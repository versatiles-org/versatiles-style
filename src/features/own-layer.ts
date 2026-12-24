import { buildSourceDescriptor } from '../lib/index.js';
import { type FeatureLayerName, layerMaxzoomOf, type TileSource } from '../options/index.js';
import type { StyleSpecification } from '../types/index.js';

// Data drawn with OSM that comes either as a source of its own or merged into OSM's tiles, as one more
// layer. The difference is what happens above its last zoom. MapLibre overzooms a whole source, not a
// layer:
//   - A source of its own ends with the data, so its tiles overzoom at every zoom above that.
//   - In a merged source the tiles go on, without the data. MapLibre floors the zoom to pick a vector
//     tile, so the data lasts until one zoom above the layer's last, and has to be faded out by then
//     instead of disappearing at once. Only when the layer reaches the source's last zoom does it
//     overzoom like a source of its own.

export type OwnLayer = {
	/** The id of the source to read. */
	id: string;
	/** What to add to the descriptor of a source of its own; unset if merged, when there is none to add. */
	extra?: { maxzoom?: number };
	/** The last zoom with data, if the tiles go on without it. */
	endsAt?: number;
};

// By content, not identity: options that went through `toCode` or JSON hold two equal objects.
function sameSource(a: TileSource, b: TileSource): boolean {
	return a === b || (typeof a === 'object' && typeof b === 'object' && JSON.stringify(a) === JSON.stringify(b));
}

export function ownLayerOf(
	source: TileSource,
	osm: { id: string; source: TileSource } | undefined,
	layer: FeatureLayerName,
	id: string,
	defaultMaxzoom: number
): OwnLayer {
	const tileJSON = typeof source === 'object' ? source : undefined;
	const layerMaxzoom = tileJSON && layerMaxzoomOf(tileJSON, layer);
	if (osm && sameSource(source, osm.source)) {
		const overzooms = layerMaxzoom !== undefined && layerMaxzoom >= (tileJSON?.maxzoom ?? Infinity);
		return { id: osm.id, ...(!overzooms && { endsAt: layerMaxzoom ?? defaultMaxzoom }) };
	}
	// A TileJSON behind a URL states its own `maxzoom`. Without one MapLibre would assume z22, and ask
	// for tiles that don't exist instead of overzooming.
	const stated = typeof source === 'string' && !source.includes('{z}');
	return { id, extra: stated ? {} : { maxzoom: layerMaxzoom ?? tileJSON?.maxzoom ?? defaultMaxzoom } };
}

/** Adds the source of an `OwnLayer`, unless it is merged into OSM's, which the style has already. */
export function addOwnSource(style: StyleSpecification, { id, extra }: OwnLayer, source: TileSource): void {
	if (!extra) return;
	style.sources[id] = buildSourceDescriptor('vector', source, extra) as StyleSpecification['sources'][string];
}
