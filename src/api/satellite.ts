import type { StyleSpecification } from '../types/index.js';
import type { SatelliteOptions, ResolvedSatellite, TileSource, ResolvedSatelliteOverlay } from '../options/index.js';
import { colorOptionsKeys, OVERLAY_LABEL_STYLES, resolveSatellite, resolveText } from '../options/index.js';
import {
	SLOT_BELOW_FILLS,
	SLOT_BELOW_SYMBOLS,
	SLOT_BELOW_LABELS,
	getOverlayLayerGroupMap,
} from '../shortbread/index.js';
import {
	toOverlayLayers,
	addTerrain,
	addHillshade,
	addContours,
	configure3DLighting,
	applySky,
	applyProjection,
} from '../features/index.js';
import { buildSourceDescriptor, STYLE_METADATA } from '../lib/index.js';
import { osm } from './osm.js';
import { recolorColor } from '../color/index.js';

const OSM_SOURCE_NAME = 'versatiles-shortbread';

// Stable slot IDs for satellite styles
const SAT_SLOT_BELOW_RASTER = 'slot-below-raster';

export const SAT_SLOT_IDS = Object.freeze({
	belowRaster: SAT_SLOT_BELOW_RASTER,
	belowSymbols: SLOT_BELOW_SYMBOLS,
	belowLabels: SLOT_BELOW_LABELS,
} as const);

// ── Helpers ───────────────────────────────────────────────────────────────────

function slotLayer(id: string): StyleSpecification['layers'][number] {
	return { id, type: 'background', paint: { 'background-opacity': 0 } } as StyleSpecification['layers'][number];
}

function buildSatelliteSource(source: TileSource): Record<string, unknown> {
	return buildSourceDescriptor('raster', source);
}

function buildRasterPaint(raster: ResolvedSatellite['raster']): Record<string, number> {
	const paint: Record<string, number> = {};
	if (raster.opacity !== 1) paint['raster-opacity'] = raster.opacity;
	if (raster.hueRotate !== 0) paint['raster-hue-rotate'] = raster.hueRotate;
	if (raster.brightnessMin !== 0) paint['raster-brightness-min'] = raster.brightnessMin;
	if (raster.brightnessMax !== 1) paint['raster-brightness-max'] = raster.brightnessMax;
	if (raster.saturation !== 0) paint['raster-saturation'] = raster.saturation;
	if (raster.contrast !== 0) paint['raster-contrast'] = raster.contrast;
	return paint;
}

// Build OSM vector overlay layers for satellite context.
// Filters out background and all fill layers (they would obscure satellite imagery).
// Keeps slot anchors, roads, boundaries, and labels/symbols.
function buildOsmOverlayLayers(
	overlayResolved: ResolvedSatelliteOverlay,
	osmSource: TileSource
): StyleSpecification['layers'] {
	// Run the full OSM pipeline on the overlay's already-resolved options. Only the cartographic half —
	// theme, layers, text, icon, colors, recolor — goes to `osm()`, which fills in its own URL defaults
	// here; `layerOpacity` is the overlay's own and `osm()` would reject it. The style built from them is
	// used for its layers alone; `satelliteFn` attaches the real vector source afterwards, from the
	// satellite options' own `urls.osm`. Passing the source through lets label language matching see a
	// caller-supplied TileJSON's language list.
	const { layerOpacity, ...cartography } = overlayResolved;
	const overlayStyle = osm({ ...cartography, urls: { osm: osmSource } });

	// Filter: remove the opaque background layer and all fill layers.
	// Slot anchors (background type with opacity 0) are kept — they provide stable beforeId targets.
	// Slot anchors are background-type layers and must survive; the opaque base background and the
	// below-fills slot must not.
	const candidates = overlayStyle.layers.filter((layer) => layer.id !== 'background' && layer.id !== SLOT_BELOW_FILLS);
	// The halo is forced onto the layers after `osm()` has recoloured them, so it needs the same recolor,
	// or `osmOverlay.recolor` would leave every label halo untouched.
	return toOverlayLayers(
		candidates,
		recolorColor(overlayResolved.colors.labelHalo, overlayResolved.recolor),
		layerOpacity
	);
}

// ── Main satellite() function ─────────────────────────────────────────────────

function satelliteFn(options?: SatelliteOptions): StyleSpecification {
	const resolved = resolveSatellite(options);

	// Base style shell
	const style: StyleSpecification = {
		version: 8,
		name: 'versatiles-satellite',
		// Copied, not shared: `metadata` is the one part of a built style a caller is likely to annotate
		// (a name, an author), and the constant is module-level — writing through it rewrote the metadata
		// of every style the process built afterwards, in every schema.
		metadata: { ...STYLE_METADATA },
		sources: {},
		layers: [],
		glyphs: resolved.urls.glyphsPattern,
		sprite: resolved.urls.sprite as StyleSpecification['sprite'],
	};

	// Satellite raster source
	(style.sources as Record<string, unknown>)['satellite'] = buildSatelliteSource(resolved.urls.satellite);

	// Layer stack
	const rasterPaint = buildRasterPaint(resolved.raster);
	const layers: StyleSpecification['layers'] = [
		// Dark background visible before satellite tiles load
		{
			id: 'background',
			type: 'background',
			paint: { 'background-color': '#000' },
		} as StyleSpecification['layers'][number],

		// Slot: users can insert layers below the satellite raster (e.g. a basemap)
		slotLayer(SAT_SLOT_BELOW_RASTER),

		// Satellite raster imagery
		{
			id: 'satellite',
			type: 'raster',
			source: 'satellite',
			...(Object.keys(rasterPaint).length > 0 && { paint: rasterPaint }),
		} as StyleSpecification['layers'][number],
	];

	if (resolved.osmOverlay !== false) {
		// OSM vector overlay: roads, labels, boundaries on top of satellite
		const overlayLayers = buildOsmOverlayLayers(resolved.osmOverlay, resolved.urls.osm);
		layers.push(...overlayLayers);

		// Also add the OSM vector source (reusing the already-prefetched OSM source)
		(style.sources as Record<string, unknown>)[OSM_SOURCE_NAME] = buildOsmVectorSource(resolved.urls.osm);
	} else {
		// No overlay: still provide slot anchors so satellite.slots references are valid
		layers.push(slotLayer(SLOT_BELOW_SYMBOLS));
		layers.push(slotLayer(SLOT_BELOW_LABELS));
	}

	style.layers = layers;

	// Optional hillshade, then terrain: the terrain takes a source of its own when there is a hillshade.
	if (resolved.features.hillshade !== false) {
		addHillshade(style, resolved.features.hillshade, resolved.light, resolved.urls.elevation);
	}
	if (resolved.features.contours) {
		const { contours } = resolved.features;
		const overlay = resolved.osmOverlay || undefined;
		// Added after the overlay was recoloured, so the overlay's colours need its recolour here. Without an
		// overlay there is no palette, and light lines on a dark halo hold up on any imagery.
		const recolored = (color: string) => recolorColor(color, overlay!.recolor);
		addContours(style, {
			options: contours,
			color: contours.color ?? (overlay ? recolored(overlay.colors.contour) : '#fff'),
			halo: overlay ? recolored(overlay.colors.labelHalo) : '#000',
			text: overlay?.text ?? resolveText(undefined, 'text', OVERLAY_LABEL_STYLES),
			source: resolved.urls.contours,
			osm: overlay && { id: OSM_SOURCE_NAME, source: resolved.urls.osm },
			labelSlot: SLOT_BELOW_SYMBOLS,
			// at the basemap's opacity the minor lines are lost in a photo
			strength: 1.2,
		});
	}
	if (resolved.features.terrain !== false) {
		addTerrain(style, resolved.features.terrain, resolved.urls.elevation);
	}

	configure3DLighting(style, resolved.light, resolved.projection, resolved.sky);

	if (resolved.sky) {
		if (resolved.osmOverlay) {
			applySky(style, {
				skyColor: resolved.osmOverlay?.colors.water,
				...resolved.sky,
			});
		} else {
			applySky(style, resolved.sky);
		}
	}

	applyProjection(style, resolved.projection);

	return style;
}

// Build the OSM vector source descriptor for the overlay.
function buildOsmVectorSource(source: TileSource): Record<string, unknown> {
	return buildSourceDescriptor('vector', source);
}

// ── Static properties ─────────────────────────────────────────────────────────

export const satellite = Object.assign(satelliteFn, {
	/** Color key names accepted by osmOverlay.colors. */
	colorKeys: colorOptionsKeys,

	/** Fully resolved defaults. */
	get defaults() {
		return resolveSatellite();
	},

	/**
	 * Maps each group of `osmOverlay.layers` to the layer IDs it controls in the overlay: `osm.layerGroups`
	 * with only the layers the overlay draws. Groups it drops entirely (land, water, sites, airport,
	 * buildings) are absent, and tunnels are missing from `roads` and `transit.rail`.
	 */
	get layerGroups() {
		return getOverlayLayerGroupMap();
	},

	/**
	 * Maps each topic of `osmOverlay.text` to the text layer IDs its label style sets. The overlay is an
	 * `osm()` style and keeps every text layer, so these are `osm`'s.
	 */
	get textGroups() {
		return osm.textGroups;
	},

	/** Return language codes available in a given TileJSON. The overlay is an `osm()` style, so its labels read the same fields. */
	languages: osm.languages,

	/** Stable layer IDs for use as MapLibre `beforeId`. */
	slots: SAT_SLOT_IDS,

	/** Resolve raw SatelliteOptions to a fully validated ResolvedSatellite. */
	resolveOptions: resolveSatellite,
} as const);
