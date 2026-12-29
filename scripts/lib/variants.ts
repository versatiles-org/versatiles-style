/**
 * The styles this project publishes to `/assets/styles/`.
 *
 * Build tooling, not library API: it says what *this repo releases*, which is `build-styles.ts`'s
 * business and no consumer's — the same reason `theme-generator.ts` sits here rather than in `src`,
 * though it too is built out of library pieces. It was exported from the package until v6.
 */
import type { StyleSpecification } from '@maplibre/maplibre-gl-style-spec';
import { osm, satellite as satelliteFn } from '../../src/api/index.js';
import {
	V5_STYLE_THEMES,
	type OsmFeaturesOptions,
	type OsmOptions,
	type Palette,
	type SatelliteOptions,
} from '../../src/options/index.js';
import { LOOKALIKES } from '../config/lookalikes.js';

export interface StyleVariant {
	/** The file, without `.json`: `<style id>/<style, language or variant>`. */
	name: string;
	build: () => StyleSpecification;
	/** Published only to keep an old URL working, so `index.json` leaves it out. */
	unlisted?: true;
}

/** One style in `/assets/styles/index.json`, as the VersaTiles frontend specification defines it. */
export interface StyleIndexEntry {
	/** `<id>/style.json` always exists, so it isn't listed. */
	id: string;
	/** `<id>/<language>.json`: the same style, with labels in that language. */
	languages?: string[];
	/** `<id>/<variant>.json`: every other file. */
	variants?: string[];
}

/** The languages every labelled style is published in, besides the local names of `style.json`. */
const LANGUAGES = ['en', 'de'];

/** v5 style names, each built from its closest v6 theme (see `V5_STYLE_THEMES`). */
const LEGACY_ALIASES = Object.entries(V5_STYLE_THEMES).map(([name, theme]) => ({ name, theme }));

/**
 * The features the published styles turn on, beyond what `osm()` does by default. Land cover, because OSM's
 * tiles have nothing on most land at low zoom: without it, 80–99 % of a z5 view of the outback, the Sahel, the
 * Ganges plain or northern Canada is plain background. It needs the land cover tileset, which the host these
 * styles point at serves.
 */
export const PUBLISHED_FEATURES: OsmFeaturesOptions = { landcover: true };

export function getStyleVariants(features?: OsmFeaturesOptions): StyleVariant[] {
	const variants: StyleVariant[] = [];

	// The five palettes, light and dark. The lookalike themes are not published as prebuilt styles:
	// each theme costs seven files here, and `osm({ theme })` builds any of them on demand.
	const palettes = osm.palettes.filter((palette) => !(palette in LOOKALIKES));

	// Terrain variants enable terrain + hillshade, but let the caller's `features`
	// override those defaults (and add landcover / buildings on top).
	const terrainFeatures: OsmFeaturesOptions = { terrain: true, hillshade: true, ...features };

	/** The seven files of a theme: with and without terrain, in every language, and without labels. */
	const addTheme = (id: string, theme: Palette, unlisted?: true): void => {
		const add = (name: string, options: OsmOptions) =>
			variants.push({ name, build: () => osm({ theme, features, ...options }), ...(unlisted && { unlisted }) });

		add(`${id}/style`, {});
		for (const language of LANGUAGES) add(`${id}/${language}`, { text: { language } });
		add(`${id}/nolabel`, { layers: { labels: false } });

		add(`${id}-terrain/style`, { features: terrainFeatures });
		for (const language of LANGUAGES) {
			add(`${id}-terrain/${language}`, { text: { language }, features: terrainFeatures });
		}
	};

	for (const palette of palettes) addTheme(palette, palette);

	// ── v5 style names ────────────────────────────────────────────────────────────
	//
	// The v5 palettes were removed in v6, but `tiles.versatiles.org/assets/styles/<name>/…` still
	// serves them and anyone pointing MapLibre at a URL (rather than installing the package) would
	// get a 404 on upgrade. These regenerate the old names from their closest v6 theme — see the
	// migration table in API_DESIGN.md. Deprecated: drop them in 7.0.
	for (const { name, theme } of LEGACY_ALIASES) addTheme(name, theme, true);

	// v5 published `empty` as a single style with no language or terrain siblings.
	variants.push({ name: 'empty/style', build: () => osm({ layers: false, features }), unlisted: true });

	// The published `/style` is bare imagery: a satellite basemap people compose on top of. The
	// overlay lives at its own name, with `/en` and `/de` as its language variants. Note this is the
	// opposite of the library default, where `satellite()` includes the overlay — a bare published
	// style is the more useful starting point, but a bare API default would be the less useful one.
	const addSatellite = (id: string, options: SatelliteOptions): void => {
		const add = (file: string, osmOverlay: SatelliteOptions['osmOverlay'], unlisted?: true) =>
			variants.push({
				name: `${id}/${file}`,
				build: () => satelliteFn({ osmOverlay, ...options }),
				...(unlisted && { unlisted }),
			});

		add('style', false);
		add('overlay', undefined, true);
		for (const language of LANGUAGES) add(language, { text: { language } });
		add('nolabel', { layers: { labels: false } });
		add('nooverlay', false);
	};

	addSatellite('satellite', {});
	addSatellite('terrain', { features: { terrain: true, hillshade: true } });

	return variants;
}

/** The content of `/assets/styles/index.json`: what an app can offer its users. */
export function getStyleIndex(variants: readonly StyleVariant[]): StyleIndexEntry[] {
	const files = new Map<string, string[]>();
	for (const { name, unlisted } of variants) {
		if (unlisted) continue;
		const [id, file] = name.split('/');
		files.set(id, [...(files.get(id) ?? []), file]);
	}

	return [...files].map(([id, names]) => {
		const languages = names.filter((name) => LANGUAGES.includes(name)).sort();
		const others = names.filter((name) => name !== 'style' && !LANGUAGES.includes(name)).sort();
		return { id, ...(languages.length > 0 && { languages }), ...(others.length > 0 && { variants: others }) };
	});
}
