import type { DataDrivenPropertyValueSpecification, FormattedSpecification } from '@maplibre/maplibre-gl-style-spec';
import { Color } from '../color/index.js';
import { getLanguages } from '../lib/index.js';
import { colorOptionsKeys, matchLanguage } from '../options/index.js';
import type {
	ColorsOptions,
	ResolvedColors,
	ResolvedLayerGroups,
	ResolvedText,
	Palette,
	TileSource,
} from '../options/index.js';
import { isDarkPalette } from '../themes/index.js';

export type ColorSet = Record<keyof ColorsOptions, Color>;

// Everything a layer-group module needs to build its layers' structure AND style.
// Built once per style; passed to every group generator.
export type LayerContext = {
	/** MapLibre source name added to every non-background layer. */
	source: string;
	/** Resolved palette colors, parsed to Color instances and keyed by ColorsOptions key. */
	c: ColorSet;
	/** Reference "background" color: ≈ white in light mode, black in dark mode. */
	bg: Color;
	/** Inverse of `bg`: ≈ black in light mode, white in dark mode. */
	fg: Color;
	/** The resolved text options: the label style of every topic, which `buildLayers` applies (`applyText`). */
	text: ResolvedText;
	/** The resolved feature flags a layer module may read. Deliberately narrower than any schema's
	 *  `features` option: only these change which layers are emitted. `landcover` is read by Protomaps,
	 *  whose coarse low-zoom band is its own layers; Shortbread copies fills of the finished style instead
	 *  (`addLandcover`), and OpenMapTiles has no such data. */
	features: { buildings: 'flat' | 'extruded'; landcover: boolean };
	/** Fully-resolved per-group visibility/opacity. Each layer gates itself on its own group. */
	layers: ResolvedLayerGroups;
	/** Language-aware `text-field` expression for label/symbol layers. */
	nameField: DataDrivenPropertyValueSpecification<FormattedSpecification>;
};

/**
 * The things about a context that only the schema knows.
 *
 * Everything else a context carries — colours, bg/fg, fonts, features, group visibility — is derived
 * from the resolved options and means the same thing for any tileset. These do not: the source
 * name and the tiles are the tileset's, and the field a localised label reads is a naming convention that
 * differs per schema (Shortbread and OpenMapTiles carry `name_de`, Protomaps `name:de`, OpenMapTiles both).
 */
export type ContextSeam = {
	/** MapLibre source name this schema's layers read from. */
	source: string;
	/** The tiles: a TileJSON says which languages they contain, a URL doesn't. */
	tiles: TileSource;
	/** Builds the `text-field` expression for the resolved language settings. */
	nameField: (
		language: string,
		languageStrict: boolean
	) => DataDrivenPropertyValueSpecification<FormattedSpecification>;
};

/**
 * The resolved options a context is derived from — structurally what every schema's resolver returns,
 * narrowed to what the derivation reads. `ResolvedOsm` and `ResolvedOmt` both satisfy it, which is what
 * lets one derivation serve both without either schema's type leaking into the DSL.
 */
export type ContextOptions = {
	theme: Palette;
	colors: ResolvedColors;
	features: { buildings: 'flat' | 'extruded'; landcover?: boolean };
	layers: ResolvedLayerGroups;
	text: ResolvedText;
};

/** Build the schema-neutral part of a layer context, given the parts only the schema can supply. */
export function buildLayerContext(resolved: ContextOptions, seam: ContextSeam): LayerContext {
	const c = Object.fromEntries(colorOptionsKeys.map((key) => [key, Color.parse(resolved.colors[key])])) as ColorSet;

	// `bg` is the pure "background" reference — fully white in light mode, fully black in dark mode —
	// and `fg` is its inverse. Derived colors blend toward bg/fg (instead of absolute lighten/darken)
	// so they adapt to both light and dark palettes; keeping bg/fg pure makes those blends predictable.
	const bg = Color.parse(isDarkPalette(resolved.theme) ? '#000000' : '#ffffff');
	const fg = bg.invertLuminosity();

	const languages = typeof seam.tiles === 'string' ? undefined : getLanguages(seam.tiles);

	return {
		source: seam.source,
		c,
		bg,
		fg,
		features: { buildings: resolved.features.buildings, landcover: resolved.features.landcover ?? false },
		layers: resolved.layers,
		text: resolved.text,
		nameField: seam.nameField(matchLanguage(resolved.text.language, languages), resolved.text.languageStrict),
	};
}
