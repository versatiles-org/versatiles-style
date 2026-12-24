import type { StyleSpecification, TileJSONSpecification } from '../types/index.js';
import type { OsmOptions } from '../options/index.js';
import { colorOptionsKeys, providesFeature, resolveOsm } from '../options/index.js';
import {
	buildContext,
	buildStyleLayers,
	SLOT_IDS,
	getTextGroupMap,
	getLayerGroupMap,
	SHORTBREAD_DATA_FLOORS,
	LANDCOVER_KINDS,
} from '../shortbread/index.js';
import { PALETTES, getPaletteColors } from '../themes/index.js';
import { addBathymetry, addContours, addLandcover, buildVectorStyle } from '../features/index.js';
import { getLanguages } from '../lib/index.js';
import type { SchemaDescriptor } from './schema-builder.js';

const SOURCE_NAME = 'versatiles-shortbread';

// ── Main osm() function ───────────────────────────────────────────────────────

function osmFn(options?: OsmOptions): StyleSpecification {
	const resolved = resolveOsm(options);
	const source = { id: SOURCE_NAME, tiles: resolved.urls.osm };
	return buildVectorStyle(resolved, source, buildStyleLayers(buildContext(resolved)), (style) => {
		const { features, urls, colors, text } = resolved;
		const osm = { id: SOURCE_NAME, source: urls.osm };
		if (features.bathymetry) {
			addBathymetry(style, { oceanId: 'water-ocean', land: colors.land, source: urls.bathymetry, osm });
		}
		if (features.landcover) {
			addLandcover(style, {
				kinds: LANDCOVER_KINDS,
				beforeId: SLOT_IDS.belowFills,
				source: urls.landcover,
				osm,
			});
		}
		if (features.contours) {
			addContours(style, {
				options: features.contours,
				color: features.contours.color ?? colors.contour,
				halo: colors.labelHalo,
				text,
				source: urls.contours,
				osm,
				labelSlot: SLOT_IDS.belowSymbols,
			});
		}
	});
}

// ── Static properties ─────────────────────────────────────────────────────────

export const osm = Object.assign(osmFn, {
	/** All available palette names: five light themes, each followed by its `-dark` theme. */
	palettes: PALETTES,

	/** All color key names accepted by ColorsOptions. */
	colorKeys: colorOptionsKeys,

	/** Maps each `LayerGroupOptions` key to the layer IDs it controls. */
	get layerGroups() {
		return getLayerGroupMap();
	},

	/**
	 * Maps each topic of `text` (`water.rivers`, `pois.transit`, …) to the text layer IDs its label style
	 * sets. Built from the same group tags as `layerGroups`.
	 */
	get textGroups() {
		return getTextGroupMap();
	},

	/** Fully resolved defaults (theme: 'colorful'). */
	get defaults() {
		return resolveOsm();
	},

	/** Return a palette's resolved colors. */
	colors: getPaletteColors,

	/** Return the language codes available in a given TileJSON. */
	languages: getLanguages,

	/**
	 * Whether a tileset can back `features.landcover`: it has the land cover on its own or with other
	 * features, for `urls.landcover`, or merged into Shortbread, for `urls.osm`.
	 */
	supportsLandcover: (tileJSON: TileJSONSpecification): boolean => providesFeature(tileJSON, 'landcover'),

	/**
	 * Whether a tileset can back `features.contours`: it has the contour lines on their own or with other
	 * features, for `urls.contours`, or merged into Shortbread, for `urls.osm`.
	 */
	supportsContours: (tileJSON: TileJSONSpecification): boolean => providesFeature(tileJSON, 'contours'),

	/**
	 * Whether a tileset can back `features.bathymetry`: it has the water depths on their own or with
	 * other features, for `urls.bathymetry`, or merged into Shortbread, for `urls.osm`.
	 */
	supportsBathymetry: (tileJSON: TileJSONSpecification): boolean => providesFeature(tileJSON, 'bathymetry'),

	/** Stable layer IDs for use as MapLibre `beforeId`. */
	slots: SLOT_IDS,

	/** How `guessStyle` recognises a Shortbread tileset and builds a style for it. */
	tileset: {
		id: 'shortbread',
		sourceLayers: Object.keys(SHORTBREAD_DATA_FLOORS),
		// `osmFn`, not `osm`: referring to the exported const inside its own initialiser makes its type
		// circular, which TypeScript resolves by widening the whole statics object to `any`.
		// A tileset with the land cover merged in gets it drawn. Inlined, because the land cover's last zoom
		// is in the document, which a style that only references it can't read.
		build: (source, urls, tileJSON) =>
			tileJSON && providesFeature(tileJSON, 'landcover')
				? osmFn({ features: { landcover: true }, urls: { ...urls, osm: tileJSON } })
				: osmFn({ urls: { ...urls, osm: source } }),
	} satisfies SchemaDescriptor,

	/** Resolve raw OsmOptions to a fully validated ResolvedOsm. */
	resolveOptions: resolveOsm,
} as const);
