import { Color } from '../color/index.js';
import { applyText } from '../dsl/index.js';
import { buildSourceDescriptor } from '../lib/index.js';
import type { ResolvedContours, ResolvedText, TileSource } from '../options/index.js';
import type { MaplibreLayer, StyleSpecification } from '../types/index.js';
import { groundEndIndex } from './hillshade.js';
import { ownLayerOf } from './own-layer.js';

// Contour lines: a layer `contours` with the height in metres (`ele`) and, for major lines, a `level` of
// 1. Like the land cover it is a source of its own or merged into OSM's; `ownLayerOf` says what
// happens above its last zoom.

const SOURCE_NAME = 'versatiles-contours';
const SOURCE_LAYER = 'contours';
/** The last zoom where no TileJSON says otherwise: contour-vector ends there. */
const DEFAULT_MAXZOOM = 13;
/** Below this the tiles only have lines 1000 m apart, which clot in the mountains. */
const APPEAR = 8;

const MAJOR = ['>=', ['get', 'level'], 1];

export type ContoursPlacement = {
	options: Exclude<ResolvedContours, false>;
	color: string;
	halo: string;
	text: ResolvedText;
	/** Where the lines come from: another source than `osm`, or the same one if they are merged. */
	source: TileSource;
	/** The style's vector source, under its id in `style.sources`; unset if the style has none. */
	osm?: { id: string; source: TileSource };
	/** Multiplies the opacity, for ground busier than a basemap. Default: 1. */
	strength?: number;
	/** The slot the heights go above, so every other label is placed first. */
	labelSlot: string;
};

/**
 * Adds contour lines above the hillshade, and so below rivers, buildings and roads. Call it after
 * `addHillshade`.
 */
export function addContours(style: StyleSpecification, placement: ContoursPlacement): void {
	const { options, color, halo, text, source, osm, labelSlot, strength = 1 } = placement;
	const { id, extra, endsAt } = ownLayerOf(source, osm, SOURCE_LAYER, SOURCE_NAME, DEFAULT_MAXZOOM);
	if (endsAt !== undefined && endsAt <= APPEAR) return;
	if (extra) {
		style.sources[id] = buildSourceDescriptor('vector', source, extra) as StyleSpecification['sources'][string];
	}

	const alpha = (value: number) => Math.min(1, value * options.opacity * strength);
	// Faded in, and out again where merged tiles go on without the lines.
	const opacity = (value: unknown): unknown => [
		...['interpolate', ['linear'], ['zoom'], APPEAR, 0, APPEAR + 1, value],
		...(endsAt !== undefined ? [...(endsAt > APPEAR + 1 ? [endsAt, value] : []), endsAt + 1, 0] : []),
	];
	const base = { source: id, 'source-layer': SOURCE_LAYER, minzoom: APPEAR };
	const css = Color.parse(color).asString();

	const line = {
		id: 'contour',
		type: 'line',
		...base,
		paint: {
			'line-color': css,
			'line-width': ['case', MAJOR, 1.1, 0.6],
			'line-opacity': opacity(['case', MAJOR, alpha(0.45), alpha(0.25)]),
		},
	} as unknown as MaplibreLayer;
	const hillshade = style.layers.findIndex((layer) => layer.type === 'hillshade');
	const at = hillshade < 0 ? groundEndIndex(style.layers) : hillshade + 1;
	style.layers.splice(at, 0, line);

	if (!options.labels) return;
	const label = {
		id: 'contour-label',
		type: 'symbol',
		...base,
		filter: MAJOR,
		layout: {
			'text-field': ['concat', ['to-string', ['get', 'ele']], ' m'],
			'text-size': 10,
			'symbol-placement': 'line',
		},
		paint: {
			'text-color': css,
			'text-halo-color': Color.parse(halo).asString(),
			'text-opacity': opacity(alpha(0.7)),
		},
	} as unknown as MaplibreLayer;
	// The typography of river names, the other labels of nature that follow a line.
	applyText(label, 'labels.water.rivers', text);
	// Heights lying on a slope can't be read in 3D, whatever the other labels do.
	(label.layout as Record<string, unknown>)['text-pitch-alignment'] = 'viewport';
	const slot = style.layers.findIndex((layer) => layer.id === labelSlot);
	style.layers.splice(Math.max(slot, at) + 1, 0, label);
}
