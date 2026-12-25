/**
 * Everything both entry points expose. `index.ts` (npm) adds the authoring helpers on top;
 * `browser.ts` (the CDN bundle) does not — see the note in each.
 */

// ── v6 API (new) ──────────────────────────────────────────────────────────────

export { guessStyle, guessSchema, inspectorStyle } from './api/index.js';
export type { GuessStyleOptions, InspectorStyleOptions, SchemaGuess, SchemaName, SchemaScore } from './api/index.js';

// ── v6 types ──────────────────────────────────────────────────────────────────

export type {
	// ── Core types ──
	FetchLike,
	Palette,
	SpriteEntries,
	TileSource,

	// ── Input option types ──
	ColorsOptions,
	FontName,
	ContoursOptions,
	HillshadeOptions,
	IconOptions,
	LabelStyle,
	LayerGroupOptions,
	LineStyle,
	OsmFeaturesOptions,
	OsmOptions,
	OsmOverlayOptions,
	OsmUrlsOptions,
	PitchAlignment,
	PoiStyle,
	ProjectionOptions,
	RecolorOptions,
	SatelliteFeaturesOptions,
	SatelliteOptions,
	SatelliteOverlayOptions,
	SatelliteRasterOptions,
	SatelliteUrlsOptions,
	LightOptions,
	SkyOptions,
	TerrainOptions,
	TextOptions,
	TextTopic,
	TextTransform,
	ThemeOptions,

	// ── Resolved option types ──
	ResolvedColors,
	ResolvedContours,
	ResolvedHillshade,
	ResolvedIcon,
	ResolvedLabelStyle,
	ResolvedLayerGroups,
	ResolvedLight,
	ResolvedLineStyle,
	ResolvedOsm,
	ResolvedOsmFeatures,
	ResolvedOsmOverlay,
	ResolvedOsmUrls,
	ResolvedPoiStyle,
	ResolvedProjection,
	ResolvedRecolor,
	ResolvedSatellite,
	ResolvedSatelliteFeatures,
	ResolvedSatelliteOverlay,
	ResolvedSatelliteRaster,
	ResolvedSatelliteUrls,
	ResolvedSky,
	// ── Validation (`validateOptions`) ──
	OptionIssue,
	ValidationResult,
	ResolvedTerrain,
	ResolvedText,
	ResolvedTheme,
} from './options/index.js';
export { isDarkMode, labelLanguage } from './options/index.js';

export type {
	StyleSpecification,
	TileJSONSpecification,
	TileJSONSpecificationRaster,
	TileJSONSpecificationVector,
	VectorLayer,
} from './types/index.js';

export type { TextGroupMap, LayerGroupMap } from './shortbread/index.js';
/**
 * The shape a schema function carries so `guessStyle` can recognise its tileset — exported so a caller
 * can inject a schema of their own (`guessStyle(tj, { schemas: [mySchema] })`), not only `omt`.
 */
export type { SchemaBuilder, SchemaDescriptor, SchemaUrls } from './api/index.js';
export { inlineSources, fetchTileJSON, clearTileSourceCache } from './lib/index.js';
/**
 * Recording the options a style was built from, and reading them back. Opt-in: the builders do not write
 * this themselves — see the note on `styleMetadata`. Free functions, so a bundle that never calls them
 * drops them.
 */
export {
	styleMetadata,
	readStyleOptions,
	METADATA_BUILDER_KEY,
	METADATA_OPTIONS_KEY,
	METADATA_VERSION_KEY,
	METADATA_VERSION,
} from './lib/index.js';
export type { StyleBuilder, StyleOptionsRecord } from './lib/index.js';
export { Color, ColorParseError } from './color/index.js';
export type { Channels, Coords, HueMethod, MixOptions, RandomColorOptions, Space } from './color/index.js';

export type { SpriteSpecification } from '@maplibre/maplibre-gl-style-spec';
