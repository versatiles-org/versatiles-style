import { applyRecolor } from '../color/index.js';
import { buildSourceDescriptor, STYLE_METADATA, styleName } from '../lib/index.js';
import type {
	ResolvedHillshade,
	ResolvedLight,
	ResolvedOsmOverlay,
	ResolvedOsmUrls,
	ResolvedProjection,
	ResolvedSky,
	ResolvedTerrain,
	TileSource,
} from '../options/index.js';
import type { MaplibreLayer, StyleSpecification } from '../types/index.js';
import { addHillshade } from './hillshade.js';
import { applyIcon } from './icon.js';
import { configure3DLighting } from './light.js';
import { applyProjection } from './projection.js';
import { applySky } from './sky.js';
import { addTerrain } from './terrain.js';

/** What every schema's resolved options have in common. */
type ResolvedVectorStyle = ResolvedOsmOverlay & {
	urls: Pick<ResolvedOsmUrls, 'elevation' | 'glyphsPattern' | 'sprite'>;
	features: { hillshade: ResolvedHillshade; terrain: ResolvedTerrain };
	light: ResolvedLight;
	sky: ResolvedSky;
	projection: ResolvedProjection;
};

/**
 * Build a style from one schema's layers: the part `osm()`, `omt()` and `protomaps()` share.
 *
 * No I/O: a URL becomes a source `url` that MapLibre resolves at map load, a pre-fetched TileJSON is
 * inlined as it is. The layers come with their options applied — invisible ones dropped, opacity and
 * text sizes baked in — and are changed in place.
 *
 * `addFeatures` adds what only one schema has. It runs after terrain and hillshade, and before the
 * lighting and the recolouring, which apply to its layers too.
 */
export function buildVectorStyle(
	resolved: ResolvedVectorStyle,
	source: { id: string; tiles: TileSource },
	layers: MaplibreLayer[],
	addFeatures?: (style: StyleSpecification) => void
): StyleSpecification {
	const { urls, features, light, sky, projection } = resolved;
	const style: StyleSpecification = {
		version: 8,
		name: styleName(resolved.theme),
		// Copied, not shared: `metadata` is the one part of a built style a caller is likely to annotate
		// (a name, an author), and the constant is module-level — writing through it rewrote the metadata
		// of every style the process built afterwards, in every schema.
		metadata: { ...STYLE_METADATA },
		glyphs: urls.glyphsPattern,
		sprite: urls.sprite as StyleSpecification['sprite'],
		sources: {
			[source.id]: buildSourceDescriptor('vector', source.tiles) as StyleSpecification['sources'][string],
		},
		layers: layers as StyleSpecification['layers'],
	};

	// Icon size scaling and symbol spacing. Text is per topic, and already applied to the layers.
	applyIcon(style, resolved.icon);

	// Hillshade before terrain: the terrain takes a source of its own when there is a hillshade.
	if (features.hillshade !== false) addHillshade(style, features.hillshade, light, urls.elevation);
	if (features.terrain !== false) addTerrain(style, features.terrain, urls.elevation);
	addFeatures?.(style);

	configure3DLighting(style, light, projection, sky);
	// The sky colour follows the palette's `water` unless set; the other sky values are resolved.
	if (sky) applySky(style, { skyColor: resolved.colors.water, ...sky });
	applyProjection(style, projection);

	if (resolved.recolor) applyRecolor(style, resolved.recolor);

	return style;
}
