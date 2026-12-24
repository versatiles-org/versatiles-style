import { Color } from '../color/index.js';
import type { StyleSpecification, TileJSONSpecification } from '../types/index.js';
import type { ResolvedLight } from '../options/index.js';
import { buildElevationSource } from './elevation-source.js';

// Where the ground ends: after the leading fill, raster and background layers. What is drawn there, the
// hillshade and the contour lines, renders on top of land fills but below streets, buildings, and labels.
export function groundEndIndex(layers: StyleSpecification['layers']): number {
	let index = 0;
	for (let i = 0; i < layers.length; i++) {
		const t = layers[i].type;
		if (t === 'background' || t === 'fill' || t === 'raster') index = i + 1;
		else break;
	}
	return index;
}

// Adds a raster-dem elevation source and a hillshade layer to the style. With a `light`, the hillshade
// takes its direction, altitude and whether it is fixed to the screen, so it is lit from the same side as
// the fill-extrusion buildings, which `configure3DLighting` lights from `style.light`.
export function addHillshade(
	style: StyleSpecification,
	options: {
		exaggeration: number;
		shadowColor: string;
		highlightColor: string;
		accentColor: string;
	},
	light: ResolvedLight,
	elevation: string | TileJSONSpecification
) {
	style.sources ??= {};
	style.sources['elevation'] = buildElevationSource(elevation) as StyleSpecification['sources'][string];

	const layer = {
		id: 'hillshade',
		type: 'hillshade' as const,
		source: 'elevation',
		paint: {
			'hillshade-exaggeration': options.exaggeration,
			'hillshade-shadow-color': Color.parse(options.shadowColor).asString(),
			'hillshade-highlight-color': Color.parse(options.highlightColor).asString(),
			// Without a light, 'map', MapLibre's own light for hillshade.
			'hillshade-illumination-anchor': light && light.fixedToScreen ? 'viewport' : 'map',
			// With a light, 'combined' — the one method that takes the light's altitude and leaves flat ground
			// clear. It and 'hillshade-illumination-altitude' are why this package needs MapLibre 5.5.0.
			// Without a light, 'standard', the default and not written; only it draws the accent colour.
			...(light
				? {
						'hillshade-method': 'combined',
						// Whole degrees in 0–359, the range the spec documents, so 359.6 becomes 0.
						'hillshade-illumination-direction': Math.round(light.direction) % 360,
						'hillshade-illumination-altitude': light.altitude,
					}
				: { 'hillshade-accent-color': Color.parse(options.accentColor).asString() }),
		},
	};

	const insertAt = groundEndIndex(style.layers);
	style.layers.splice(insertAt, 0, layer as StyleSpecification['layers'][number]);
}
