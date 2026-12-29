import { describe, expect, it } from 'vitest';
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { getStyleIndex, getStyleVariants, PUBLISHED_FEATURES, type StyleVariant } from './variants.js';
import type { StyleSpecification } from '../../src/types/index.js';
import type { OsmFeaturesOptions } from '../../src/options/index.js';

function byName(variants: StyleVariant[], name: string): StyleVariant {
	const v = variants.find((x) => x.name === name);
	if (!v) throw new Error(`variant "${name}" not found`);
	return v;
}

function layerIds(style: StyleSpecification): string[] {
	return style.layers.map((l) => l.id);
}

function build(features: OsmFeaturesOptions | undefined, name: string): StyleSpecification {
	return byName(getStyleVariants(features), name).build();
}

// What `build-styles` publishes. The rest of this file, and the style-wide tests, build without these features.
describe('getStyleVariants(PUBLISHED_FEATURES)', () => {
	const published = getStyleVariants(PUBLISHED_FEATURES);
	const landcoverFills = (style: StyleSpecification) => layerIds(style).filter((id) => id.startsWith('landcover-'));

	it('publishes the same names', () => {
		expect(published.map((v) => v.name)).toStrictEqual(getStyleVariants().map((v) => v.name));
	});

	it('draws the land cover in every vector style', () => {
		const vector = published.filter((v) => !/^(satellite|terrain|empty)\//.test(v.name));
		expect(vector.length).toBeGreaterThan(90);
		for (const { name, build } of vector) {
			const style = build();
			expect(landcoverFills(style), name).toHaveLength(9);
			expect(style.sources, name).toHaveProperty('versatiles-landcover');
		}
	});

	it('adds nothing to the styles that draw no OSM fills', () => {
		for (const { name, build } of published.filter((v) => /^(satellite|terrain|empty)\//.test(v.name))) {
			const style = build();
			expect(landcoverFills(style), name).toStrictEqual([]);
			expect(style.sources, name).not.toHaveProperty('versatiles-landcover');
		}
	});

	// One test per style: validating all of them in one test passed the 5 s timeout on a CI runner with coverage on.
	it.each(published.map((v) => [v.name, v] as const))('keeps %s valid', (_name, variant) => {
		expect(validateStyleMin(variant.build())).toStrictEqual([]);
	});
});

describe('getStyleVariants()', () => {
	// A1: `satellite/style` shipped byte-identical to `satellite/nooverlay` because it was built
	// with a bare `satellite()`, whose `osmOverlay` defaults to false. Nothing caught it, because
	// the satellite tests only ever passed `osmOverlay` explicitly.
	it('every published variant that is not */nooverlay renders vector layers', () => {
		for (const { name, build } of getStyleVariants()) {
			// Deliberately layer-free published styles: bare satellite imagery and the v5 blank canvas.
			if (name.endsWith('/nooverlay')) continue;
			if (name.startsWith('empty/')) continue;
			const style = build();
			const symbols = style.layers.filter((l) => l.type === 'symbol');
			expect(Object.keys(style.sources), `${name} has no vector source`).toContain('versatiles-shortbread');
			expect(symbols.length, `${name} renders no labels`).toBeGreaterThan(0);
		}
	});

	it('the published satellite styles split bare imagery from the overlay', () => {
		// Only `/nooverlay` is bare imagery. The guard is that no other file can silently lose its
		// overlay — the defect that shipped `satellite/style` identical to the bare style (A1).
		const byName = new Map(getStyleVariants().map((v) => [v.name, v]));
		for (const base of ['satellite', 'terrain']) {
			const bare = byName.get(`${base}/nooverlay`)!.build();
			expect(Object.keys(bare.sources), `${base}/nooverlay must be bare imagery`).not.toContain(
				'versatiles-shortbread'
			);
			expect(
				bare.layers.some((l) => l.type === 'symbol'),
				`${base}/nooverlay must have no labels`
			).toBe(false);

			for (const suffix of ['style', 'overlay', 'en', 'de', 'nolabel']) {
				const withOverlay = byName.get(`${base}/${suffix}`)!.build();
				expect(Object.keys(withOverlay.sources), `${base}/${suffix} lost its vector source`).toContain(
					'versatiles-shortbread'
				);
				expect(
					JSON.stringify(withOverlay) === JSON.stringify(bare),
					`${base}/${suffix} is identical to the bare ${base}/nooverlay`
				).toBe(false);
			}
		}
	});

	it('the languages of a satellite style differ from its style.json only in the label text', () => {
		const withoutText = (name: string) => {
			const style = build(undefined, name);
			for (const layer of style.layers) delete (layer.layout as Record<string, unknown> | undefined)?.['text-field'];
			return style;
		};
		for (const base of ['satellite', 'terrain']) {
			expect(build(undefined, `${base}/overlay`)).toStrictEqual(build(undefined, `${base}/style`));
			for (const language of ['en', 'de']) {
				expect(build(undefined, `${base}/${language}`)).not.toStrictEqual(build(undefined, `${base}/style`));
				expect(withoutText(`${base}/${language}`)).toStrictEqual(withoutText(`${base}/style`));
			}
		}
	});

	// ── Structure ─────────────────────────────────────────────────────────────

	it('returns the expected set of variant names', () => {
		const names = getStyleVariants().map((v) => v.name);
		// 10 themes (5 palettes, light and dark) × 7 osm variants + 2 satellite styles × 6 variants
		// + 4 legacy v5 palettes × 7 + `empty/style` (see the deprecation block below)
		expect(names).toHaveLength(10 * 7 + 2 * 6 + 4 * 7 + 1);
		expect(new Set(names).size).toBe(names.length); // all unique

		const paired = ['colorful', 'natural', 'muted', 'gray', 'toner'].flatMap((p) => [p, `${p}-dark`]);
		for (const palette of paired) {
			expect(names).toContain(`${palette}/style`);
			expect(names).toContain(`${palette}/en`);
			expect(names).toContain(`${palette}/de`);
			expect(names).toContain(`${palette}/nolabel`);
			expect(names).toContain(`${palette}-terrain/style`);
		}
		// the lookalike themes are built on demand, not published
		for (const palette of ['positrino', 'fnord', 'classic', 'googol']) {
			expect(names).not.toContain(`${palette}/style`);
		}
		expect(names).toContain('satellite/style');
		expect(names).toContain('satellite/overlay');
		expect(names).toContain('terrain/overlay');
	});

	it('every variant builds a valid MapLibre style', () => {
		const variants = getStyleVariants();
		const styles = variants.map((v) => v.build());
		for (const style of styles) {
			expect(style.version).toBe(8);
			expect(style.layers.length).toBeGreaterThan(0);
		}
	});

	// ── Built-in terrain variants (independent of the features argument) ────────

	it('*-terrain variants add terrain + hillshade', () => {
		const style = build(undefined, 'colorful-terrain/style');
		expect(style.terrain).toBeDefined();
		expect(style.sources).toHaveProperty('elevation');
		expect(layerIds(style)).toContain('hillshade');
	});

	it('plain variants have no terrain', () => {
		const style = build(undefined, 'colorful/style');
		expect(style.terrain).toBeUndefined();
		expect(layerIds(style)).not.toContain('hillshade');
	});

	it('language variants set the label language', () => {
		const de = build(undefined, 'colorful/de');
		const layout = de.layers.find((l) => l.id === 'label-place-village')?.layout as Record<string, unknown>;
		expect(JSON.stringify(layout['text-field'])).toContain('name_de');
	});

	it.each(['colorful', 'satellite', 'terrain'])('%s/nolabel drops the labels and keeps the roads', (id) => {
		const labelled = layerIds(build(undefined, `${id}/style`));
		const style = build(undefined, `${id}/nolabel`);
		expect(layerIds(style)).not.toContain('label-place-village');
		expect(layerIds(style)).toContain('street-motorway');
		expect(labelled).toEqual(expect.arrayContaining(layerIds(style)));
	});

	// ── The `features` argument must actually be applied ────────────────────────

	it('default (no features) renders flat buildings', () => {
		const ids = layerIds(build(undefined, 'colorful/style'));
		expect(ids).toContain('building');
		expect(ids).not.toContain('building-3d');
	});

	it('applies an activated feature (buildings: extruded) to a plain variant', () => {
		const ids = layerIds(build({ buildings: 'extruded' }, 'colorful/style'));
		expect(ids).toContain('building-3d');
		expect(ids).not.toContain('building');
	});

	it('applies an activated feature to language / nolabel variants too', () => {
		for (const name of ['colorful/en', 'colorful/de', 'colorful/nolabel']) {
			const ids = layerIds(build({ buildings: 'extruded' }, name));
			expect(ids, `${name} should honour buildings:extruded`).toContain('building-3d');
		}
	});

	it('activates landcover when requested', () => {
		expect(layerIds(build({ landcover: true }, 'colorful/style'))).toContain('landcover-land-forest');
		expect(layerIds(build(undefined, 'colorful/style'))).not.toContain('landcover-land-forest');
	});

	it('merges the features argument into *-terrain variants (keeps terrain, adds the feature)', () => {
		const style = build({ buildings: 'extruded' }, 'colorful-terrain/style');
		// terrain still present …
		expect(style.terrain).toBeDefined();
		// … and the extra feature applied.
		expect(layerIds(style)).toContain('building-3d');
	});

	it('lets the features argument override a terrain-variant default (hillshade off)', () => {
		const style = build({ hillshade: false }, 'colorful-terrain/style');
		expect(layerIds(style)).not.toContain('hillshade');
	});
});

describe('getStyleIndex()', () => {
	const index = getStyleIndex(getStyleVariants());
	const entry = (id: string) => index.find((style) => style.id === id);

	it('lists the languages and variants of a style, as the frontend specification defines it', () => {
		expect(entry('colorful')).toStrictEqual({ id: 'colorful', languages: ['de', 'en'], variants: ['nolabel'] });
		expect(entry('colorful-terrain')).toStrictEqual({ id: 'colorful-terrain', languages: ['de', 'en'] });
		for (const id of ['satellite', 'terrain']) {
			expect(entry(id)).toStrictEqual({ id, languages: ['de', 'en'], variants: ['nolabel', 'nooverlay'] });
		}
	});

	it('lists each style once, and leaves out the v5 names', () => {
		const palettes = ['colorful', 'natural', 'muted', 'gray', 'toner'].flatMap((p) => [p, `${p}-dark`]);
		const expected = [...palettes.flatMap((p) => [p, `${p}-terrain`]), 'satellite', 'terrain'];
		expect(index.map((style) => style.id).sort()).toStrictEqual(expected.sort());
	});

	it('lists only styles that have a style.json', () => {
		const names = getStyleVariants().map((v) => v.name);
		for (const { id } of index) expect(names).toContain(`${id}/style`);
	});
});

// tiles.versatiles.org serves these v5 URLs today. v6 removed the palettes, so without aliases
// every one of them would 404 for anyone pointing MapLibre at a URL instead of installing the
// package (B1). Deprecated — drop in 7.0, not before.
describe('v5 style names are still published', () => {
	const LEGACY_SIBLINGS = ['style', 'en', 'de', 'nolabel'];
	const LEGACY_PALETTES = ['eclipse', 'graybeard', 'neutrino', 'shadow'];

	it('publishes every legacy URL that is currently served', () => {
		const names = new Set(getStyleVariants().map((v) => v.name));
		const expected: string[] = [];
		for (const p of LEGACY_PALETTES) {
			for (const s of LEGACY_SIBLINGS) expected.push(`${p}/${s}`);
			for (const s of ['style', 'en', 'de']) expected.push(`${p}-terrain/${s}`);
		}
		// v5 published `empty` as a single style, with no language or terrain siblings.
		expected.push('empty/style');
		expect(expected.filter((n) => !names.has(n))).toEqual([]);
	});

	it('each legacy alias renders a real style', () => {
		for (const p of LEGACY_PALETTES) {
			const style = byName(getStyleVariants(), `${p}/style`).build();
			// A smoke floor, not a spec: it only has to catch an alias that renders an empty or
			// stub style. The exact count moves whenever layers are added or merged (#51).
			expect(style.layers.length, `${p} layer count`).toBeGreaterThan(250);
			expect(Object.keys(style.sources)).toContain('versatiles-shortbread');
		}
	});

	it('the aliases are visually distinct from each other', () => {
		const seen = new Map<string, string>();
		for (const p of LEGACY_PALETTES) {
			const json = JSON.stringify(byName(getStyleVariants(), `${p}/style`).build());
			const clash = [...seen.entries()].find(([, v]) => v === json);
			expect(clash?.[0], `${p} is identical to ${clash?.[0]}`).toBeUndefined();
			seen.set(p, json);
		}
	});

	it('empty/style has no data layers, matching v5', () => {
		const style = byName(getStyleVariants(), 'empty/style').build();
		expect(style.layers.every((l) => l.type === 'background')).toBe(true);
		expect(Object.keys(style.sources)).toContain('versatiles-shortbread');
	});
});
