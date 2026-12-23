import { describe, expect, it } from 'vitest';
import { satellite } from './satellite.js';
import { osm } from './osm.js';
import type { StyleSpecification, TileJSONSpecification } from '../types/index.js';
import { tileJSONFetch } from '../lib/load-tile-source.test.js';
import { inlineSources } from '../lib/index.js';

function layerIds(style: StyleSpecification): string[] {
	return style.layers.map((l) => l.id);
}

function layerById(style: StyleSpecification, id: string) {
	return style.layers.find((l) => l.id === id);
}

describe('satellite()', () => {
	// ── Basic validity ──────────────────────────────────────────────────────────

	it('returns a valid MapLibre style', () => {
		const style = satellite();
		expect(style.version).toBe(8);
		expect(style.sources).toBeDefined();
		expect(typeof style.glyphs).toBe('string');
		expect(style.sprite).toBeDefined();
	});

	it('includes satellite raster source', () => {
		const style = satellite();
		const src = style.sources['satellite'] as Record<string, unknown>;
		expect(src).toBeDefined();
		expect(src.type).toBe('raster');
	});

	it('includes satellite raster layer', () => {
		const style = satellite();
		const layer = layerById(style, 'satellite');
		expect(layer).toBeDefined();
		expect(layer?.type).toBe('raster');
	});

	it('has background layer before raster', () => {
		const style = satellite();
		const ids = layerIds(style);
		const bgIdx = ids.indexOf('background');
		const satIdx = ids.indexOf('satellite');
		expect(bgIdx).toBe(0);
		expect(satIdx).toBeGreaterThan(bgIdx);
	});

	it('always includes slot-below-raster before satellite layer', () => {
		const style = satellite();
		const ids = layerIds(style);
		const slotIdx = ids.indexOf('slot-below-raster');
		const satIdx = ids.indexOf('satellite');
		expect(slotIdx).toBeGreaterThan(-1);
		expect(slotIdx).toBeLessThan(satIdx);
	});

	it('includes slot-below-symbols and slot-below-labels without overlay', () => {
		const style = satellite();
		const ids = layerIds(style);
		expect(ids).toContain('slot-below-symbols');
		expect(ids).toContain('slot-below-labels');
	});

	// ── URL configuration ────────────────────────────────────────────────────────

	it('uses default versatiles satellite URL', () => {
		const style = satellite();
		const src = style.sources['satellite'] as { url: string };
		expect(src.url).toContain('satellite');
	});

	it('applies custom base URL to the satellite source', () => {
		const style = satellite({ urls: { base: 'https://my.cdn.com' } });
		const src = style.sources['satellite'] as { url: string };
		expect(src.url).toContain('my.cdn.com');
	});

	it('accepts explicit satellite URL string, resolved by inlineSources', async () => {
		const fetchFn = tileJSONFetch({
			'https://sat/': { tiles: ['https://sat/{z}/{x}/{y}'], minzoom: 0, maxzoom: 18 },
		});
		const built = satellite({ urls: { satellite: 'https://sat/tiles.json' } });
		expect(built.sources['satellite'] as { url: string }).toMatchObject({ url: 'https://sat/tiles.json' });

		const style = await inlineSources(built, { fetch: fetchFn });
		const src = style.sources['satellite'] as { tiles: string[]; minzoom: number };
		expect(src.tiles[0]).toBe('https://sat/{z}/{x}/{y}');
		expect(src.minzoom).toBe(0);
	});

	// ── Tile size ─────────────────────────────────────────────────────────────

	it('uses tile_size from the satellite TileJSON as the raster tileSize', async () => {
		const fetchFn = tileJSONFetch({ 'https://sat/': { tiles: ['https://sat/{z}/{x}/{y}'], tile_size: 512 } });
		const style = await inlineSources(satellite({ urls: { satellite: 'https://sat/tiles.json' } }), {
			fetch: fetchFn,
		});
		const src = style.sources['satellite'] as { tileSize: number };
		expect(src.tileSize).toBe(512);
	});

	it('omits raster tileSize when the TileJSON omits tile_size', async () => {
		// Declaring a guessed tileSize would silently override MapLibre's own default.
		const fetchFn = tileJSONFetch({ 'https://sat/': { tiles: ['https://sat/{z}/{x}/{y}'] } });
		const style = await inlineSources(satellite({ urls: { satellite: 'https://sat/tiles.json' } }), {
			fetch: fetchFn,
		});
		const src = style.sources['satellite'] as Record<string, unknown>;
		expect(src).not.toHaveProperty('tileSize');
	});

	// ── Raster paint options ────────────────────────────────────────────────────

	it('applies raster opacity', () => {
		const style = satellite({ raster: { opacity: 0.8 } });
		const sat = layerById(style, 'satellite');
		expect((sat?.paint as Record<string, unknown>)?.['raster-opacity']).toBe(0.8);
	});

	it('applies raster saturation', () => {
		const style = satellite({ raster: { saturation: -0.5 } });
		const sat = layerById(style, 'satellite');
		expect((sat?.paint as Record<string, unknown>)?.['raster-saturation']).toBe(-0.5);
	});

	it('omits raster paint when all values are default', () => {
		const style = satellite();
		const sat = layerById(style, 'satellite');
		// Default values: opacity=1, hueRotate=0, etc. — paint should be absent or empty
		const paint = sat?.paint as Record<string, unknown> | undefined;
		expect(!paint || Object.keys(paint).length === 0).toBe(true);
	});

	// ── No osmOverlay ─────────────────────────────────────────────────────────

	it('has no vector source when osmOverlay is false', () => {
		const style = satellite({ osmOverlay: false });
		expect(style.sources).not.toHaveProperty('versatiles-shortbread');
	});

	it('has no fill layers when osmOverlay is false', () => {
		const style = satellite({ osmOverlay: false });
		const fills = style.layers.filter((l) => l.type === 'fill');
		expect(fills).toHaveLength(0);
	});

	// ── osmOverlay ────────────────────────────────────────────────────────────

	it('adds vector source when osmOverlay is set', () => {
		const style = satellite({ osmOverlay: {} });
		expect(style.sources).toHaveProperty('versatiles-shortbread');
	});

	it('osmOverlay adds symbol layers (labels)', () => {
		const style = satellite({ osmOverlay: {} });
		const symbols = style.layers.filter((l) => l.type === 'symbol');
		expect(symbols.length).toBeGreaterThan(0);
	});

	// A translucent line whose caps and joins are round covers some pixels twice, and MapLibre blends
	// each overlapping triangle in turn — so every vertex and every seam between features composites to
	// 1 − 0.8² = 0.36 against 0.2 elsewhere, which reads as a bright bead. Free in the opaque basemap,
	// which is why the cartography asks for round; not free once the overlay dims every line.
	describe('overlay lines do not overlap themselves', () => {
		const lines = (style: StyleSpecification) => style.layers.filter((l) => l.type === 'line');
		const rounded = (layer: StyleSpecification['layers'][number]) => {
			const layout = (layer as { layout?: Record<string, unknown> }).layout ?? {};
			return layout['line-cap'] === 'round' || layout['line-join'] === 'round';
		};

		it('leaves no round cap or join on any overlay line', () => {
			// every line is dimmed per feature, so every round cap or join would blend twice
			const overlay = lines(satellite({ osmOverlay: {} }));
			expect(overlay.length).toBeGreaterThan(50);
			expect(overlay.filter(rounded).map((l) => l.id)).toEqual([]);
		});

		it('unrounds boundaries too, which are dimmed per feature like everything else', () => {
			const boundaries = lines(satellite({ osmOverlay: {} })).filter((l) => l.id.startsWith('boundary-'));
			expect(boundaries.length).toBeGreaterThan(0);
			expect(boundaries.some(rounded)).toBe(false);
		});

		it('keeps the basemap rounded, where the lines are opaque and it costs nothing', () => {
			expect(lines(osm()).filter(rounded).length).toBeGreaterThan(100);
		});

		it('leaves a cap the cartography chose deliberately', () => {
			// only `round` is dropped: a layer that asked for `butt` meant it
			const butt = lines(osm()).filter(
				(l) => ((l as { layout?: Record<string, unknown> }).layout ?? {})['line-cap'] === 'butt'
			);
			const overlay = new Map(lines(satellite({ osmOverlay: {} })).map((l) => [l.id, l]));
			const kept = butt.filter((l) => overlay.has(l.id));
			expect(kept.length).toBeGreaterThan(0);
			for (const layer of kept) {
				expect(((overlay.get(layer.id) as { layout?: Record<string, unknown> }).layout ?? {})['line-cap']).toBe('butt');
			}
		});

		it('does not leave an empty layout behind', () => {
			// the basemap emits none, so the overlay should not start
			const empty = (style: StyleSpecification) =>
				style.layers.filter((l) => {
					const layout = (l as { layout?: Record<string, unknown> }).layout;
					return layout !== undefined && Object.keys(layout).length === 0;
				});
			expect(empty(osm())).toEqual([]);
			expect(empty(satellite({ osmOverlay: {} }))).toEqual([]);
		});
	});

	// Over a photo a casing is only a second translucent line under the first, and a bridge deck has no
	// opaque road to lift off; rail and aerialways are the other way round — their `:outline` is the line
	// and the layer on top a dashed decoration. See `CASING` and `BASE_LINE` in `features/satellite-overlay.ts`.
	describe('overlay lines are drawn once', () => {
		const ids = (style: StyleSpecification) => style.layers.filter((l) => l.type === 'line').map((l) => l.id);
		const overlay = ids(satellite({ osmOverlay: {} }));
		const basemap = ids(osm());
		const isBase = (id: string) => /^(bridge-)?(transport-(rail|subway)|aerialway)/.test(id);

		it('drops every casing and bridge deck', () => {
			const casings = overlay.filter((id) => /:(outline|bridge)$/.test(id) && !isBase(id));
			expect(casings).toEqual([]);
			expect(overlay).not.toContain('boundary-country:outline');
			expect(overlay).not.toContain('street-motorway:outline');
			expect(overlay).not.toContain('bridge-street-motorway:bridge');
		});

		it('keeps the line each casing belonged to', () => {
			for (const id of ['boundary-country', 'boundary-state', 'street-motorway', 'bridge-street-motorway']) {
				expect(overlay).toContain(id);
			}
		});

		it('keeps the rail and aerialway base lines and drops their dashed decoration', () => {
			const bases = basemap.filter((id) => isBase(id) && !/^tunnel-/.test(id));
			expect(bases.length).toBeGreaterThan(0);
			for (const id of bases) {
				if (id.endsWith(':outline')) expect(overlay).toContain(id);
				else expect(overlay).not.toContain(id);
			}
		});

		it('keeps a minor railway, whose `:outline` is a casing, as its line', () => {
			expect(overlay).toContain('transport-minorrail');
			expect(overlay).not.toContain('transport-minorrail:outline');
		});

		it('weights each line class to make up for what it lost', () => {
			const style = satellite({ osmOverlay: {} });
			const base = new Map(osm().layers.map((l) => [l.id, l]));
			const factor = (id: string) => {
				const opacity = (layer: StyleSpecification['layers'][number] | undefined) =>
					((layer as { paint?: Record<string, unknown> } | undefined)?.paint ?? {})['line-opacity'] ?? 1;
				const before = opacity(base.get(id));
				const after = opacity(style.layers.find((l) => l.id === id));
				return typeof before === 'number' && typeof after === 'number' ? after / before : undefined;
			};
			expect(factor('boundary-country')).toBeCloseTo(0.4, 10);
			expect(factor('boundary-country-maritime')).toBeUndefined(); // a fade-in, checked below
			// a dashed line draws two thirds of itself, and is given the rest back: 0.4 × 3/2
			expect(factor('boundary-country-disputed')).toBeCloseTo(0.6, 10);
		});

		it('weights a footway, which fades in, at the end of its fade, with its dash given back', () => {
			const layer = satellite({ osmOverlay: {} }).layers.find((l) => l.id === 'way-footway');
			const opacity = (layer as { paint?: Record<string, unknown> } | undefined)?.paint?.['line-opacity'];
			expect(opacity).toStrictEqual(['interpolate', ['linear'], ['zoom'], 13, 0, 14, 0.6]);
		});

		it('weights a service track, which fades in, at the end of its fade', () => {
			const layer = satellite({ osmOverlay: {} }).layers.find((l) => l.id === 'transport-rail-service:outline');
			const opacity = (layer as { paint?: Record<string, unknown> } | undefined)?.paint?.['line-opacity'];
			const stops = (opacity as unknown[]).slice(3) as number[];
			expect(stops.filter((_, i) => i % 2 === 0)).toStrictEqual([10, 11, 13]);
			[0, 0.08, 0.2].forEach((value, i) => expect(stops[2 * i + 1]).toBeCloseTo(value, 10));
		});

		it('weights an aerialway, which fades in, at the end of its fade', () => {
			const layer = satellite({ osmOverlay: {} }).layers.find((l) => l.id === 'aerialway:outline');
			const opacity = (layer as { paint?: Record<string, unknown> } | undefined)?.paint?.['line-opacity'];
			expect(opacity).toStrictEqual(['interpolate', ['linear'], ['zoom'], 13, 0, 14, 0.4]);
		});
	});

	// `line-layer-opacity` would composite a self-overlapping layer once and remove the noise a border
	// drawn over itself produces — but MapLibre Native does not implement it (maplibre-native#4298) and
	// drops any layer carrying it, so boundaries vanished on Android and iOS. So by default no layer sets
	// it; `osmOverlay.layerOpacity` opts in. See the note in `features/satellite-overlay.ts`.
	describe('every overlay line is dimmed per feature', () => {
		const boundaries = (style: StyleSpecification) =>
			style.layers.filter((l) => l.type === 'line' && l.id.startsWith('boundary-'));
		const paintOf = (layer: StyleSpecification['layers'][number]) =>
			(layer as { paint?: Record<string, unknown> }).paint ?? {};

		it('sets no *-layer-opacity anywhere, which MapLibre Native would drop the layer over', () => {
			for (const style of [satellite({ osmOverlay: {} }), satellite(), osm()]) {
				const offenders = style.layers.filter((l) => Object.keys(paintOf(l)).some((k) => k.endsWith('-layer-opacity')));
				expect(offenders.map((l) => l.id)).toEqual([]);
			}
		});

		it('dims boundaries through line-opacity, like every other line', () => {
			const overlay = boundaries(satellite({ osmOverlay: {} }));
			expect(overlay.length).toBeGreaterThan(0);
			for (const layer of overlay) expect(paintOf(layer)).toHaveProperty('line-opacity');
		});

		it('scales the basemap opacity rather than replacing it', () => {
			// the basemap's own opacity times the overlay's boundary factor: 0.4, and 0.6 for a dashed
			// border, which gets back the third of itself its dash leaves out
			const base = new Map(boundaries(osm()).map((l) => [l.id, paintOf(l)['line-opacity'] ?? 1]));
			for (const layer of boundaries(satellite({ osmOverlay: {} }))) {
				const before = base.get(layer.id);
				if (typeof before !== 'number') continue;
				const factor = paintOf(layer)['line-dasharray'] === undefined ? 0.4 : 0.6;
				expect(paintOf(layer)['line-opacity'], layer.id).toBeCloseTo(before * factor, 10);
			}
		});

		it('draws the borders that had a casing in the casing colour', () => {
			// the casing was the light background colour; the line keeps the border light without it
			const casing = paintOf(osm({ theme: 'gray' }).layers.find((l) => l.id === 'boundary-country:outline')!)[
				'line-color'
			];
			const overlay = new Map(boundaries(satellite({ osmOverlay: {} })).map((l) => [l.id, paintOf(l)]));
			for (const id of ['boundary-country', 'boundary-country-disputed', 'boundary-state']) {
				expect(overlay.get(id)?.['line-color']).toBe(casing);
			}
		});

		it('leaves the maritime border, which never had a casing, as it was', () => {
			const base = paintOf(osm({ theme: 'gray' }).layers.find((l) => l.id === 'boundary-country-maritime')!);
			const overlay = paintOf(
				boundaries(satellite({ osmOverlay: {} })).find((l) => l.id === 'boundary-country-maritime')!
			);
			expect(overlay['line-color']).toBe(base['line-color']);
			expect(overlay['line-opacity']).toEqual(['interpolate', ['linear'], ['zoom'], 4, 0, 5, expect.closeTo(0.2, 10)]);
		});

		it('follows a recoloured theme', () => {
			const recolor = { invertBrightness: true };
			const casing = paintOf(osm({ theme: 'gray', recolor }).layers.find((l) => l.id === 'boundary-country:outline')!)[
				'line-color'
			];
			const border = boundaries(satellite({ osmOverlay: { recolor } })).find((l) => l.id === 'boundary-country')!;
			expect(paintOf(border)['line-color']).toBe(casing);
		});

		it('carries an appear fade across rather than flattening it to a constant', () => {
			// `boundary-state` ramps 0 → 0.6 over z7→8 (0.4, and half as much again for its dash); that
			// has to survive
			const state = boundaries(satellite({ osmOverlay: {} })).find((l) => l.id === 'boundary-state');
			expect(state).toBeDefined();
			expect(paintOf(state!)['line-opacity']).toEqual([
				'interpolate',
				['linear'],
				['zoom'],
				7,
				0,
				8,
				expect.closeTo(0.6, 10),
			]);
		});
	});

	describe('osmOverlay.layerOpacity', () => {
		const LISTED = ['boundary-country', 'boundary-state', 'street-motorway'];
		const paintOf = (layer: StyleSpecification['layers'][number] | undefined) =>
			(layer as { paint?: Record<string, unknown> } | undefined)?.paint ?? {};
		const layoutOf = (layer: StyleSpecification['layers'][number] | undefined) =>
			(layer as { layout?: Record<string, unknown> } | undefined)?.layout ?? {};
		const on = satellite({ osmOverlay: { layerOpacity: true } });
		const off = satellite({ osmOverlay: {} });
		const byId = (style: StyleSpecification) => new Map(style.layers.map((l) => [l.id, l]));

		it('sets line-layer-opacity on exactly the listed layers', () => {
			const carrying = on.layers.filter((l) => Object.keys(paintOf(l)).some((k) => k.endsWith('-layer-opacity')));
			expect(carrying.map((l) => l.id).sort()).toEqual([...LISTED].sort());
		});

		it('replaces line-opacity on them rather than adding to it', () => {
			const layers = byId(on);
			for (const id of LISTED) expect(paintOf(layers.get(id))).not.toHaveProperty('line-opacity');
		});

		it('carries the state border over with the opacity, fade included, that line-opacity had', () => {
			const id = 'boundary-state';
			expect(paintOf(byId(on).get(id))['line-layer-opacity']).toEqual(paintOf(byId(off).get(id))['line-opacity']);
		});

		it('raises the country border where it no longer adds up over itself', () => {
			// the overlap measured in GL JS: ×1.13 at low zoom, ×1.02 by z12
			expect(paintOf(byId(on).get('boundary-country'))['line-layer-opacity']).toEqual([
				'interpolate',
				['linear'],
				['zoom'],
				0,
				0.452,
				4,
				0.452,
				7,
				0.452,
				8,
				0.444,
				9,
				0.44,
				10,
				0.436,
				11,
				0.42,
				12,
				0.408,
			]);
		});

		it('raises the motorway where its carriageways no longer add up, and keeps its fade-in', () => {
			// the overlap measured in GL JS: up to ×1.6 around z10, none from z14
			expect(paintOf(byId(on).get('street-motorway'))['line-layer-opacity']).toEqual([
				'interpolate',
				['linear'],
				['zoom'],
				5,
				0,
				6,
				0.46,
				7,
				0.54,
				8,
				0.6,
				10,
				0.64,
				11,
				0.54,
				12,
				0.5,
				13,
				0.44,
				14,
				0.4,
			]);
		});

		it('keeps the round caps and joins of the listed layers, which no longer overlap themselves', () => {
			const layers = byId(on);
			for (const id of LISTED) {
				expect(layoutOf(layers.get(id))['line-join']).toBe('round');
				// a dashed line — the state border — has butt caps on the basemap already, or its dash
				// would not render; there was no round cap to keep
				const dashed = paintOf(layers.get(id))['line-dasharray'] !== undefined;
				expect(layoutOf(layers.get(id))['line-cap']).toBe(dashed ? undefined : 'round');
			}
		});

		it('leaves every other layer as it is without the option', () => {
			const before = byId(off);
			expect(on.layers.map((l) => l.id)).toEqual(off.layers.map((l) => l.id));
			for (const layer of on.layers) {
				if (!LISTED.includes(layer.id)) expect(layer).toEqual(before.get(layer.id));
			}
			// trunk roads in particular are not listed
			expect(paintOf(byId(on).get('street-trunk'))).toHaveProperty('line-opacity');
		});

		it('is off by default and when false', () => {
			for (const style of [satellite(), satellite({ osmOverlay: { layerOpacity: false } })]) {
				expect(style).toEqual(off);
			}
		});

		it('resolves to a boolean and rejects anything else', () => {
			expect(satellite.resolveOptions({}).osmOverlay).toHaveProperty('layerOpacity', false);
			expect(satellite.resolveOptions({ osmOverlay: { layerOpacity: true } }).osmOverlay).toHaveProperty(
				'layerOpacity',
				true
			);
			expect(() => satellite({ osmOverlay: { layerOpacity: 'yes' as unknown as boolean } })).toThrow(
				'satellite.osmOverlay.layerOpacity: expected a boolean, got "yes"'
			);
		});

		it('lists layerOpacity among the overlay keys an unknown key is told about', () => {
			expect(() => satellite({ osmOverlay: { layerOpasity: true } as never })).toThrow(
				/known keys here: .*layerOpacity/
			);
		});

		it('is not an osm() option', () => {
			expect(() => osm({ layerOpacity: true } as never)).toThrow(/unknown option/);
		});
	});

	it('osmOverlay does not add fill layers (land/water obscure satellite)', () => {
		const style = satellite({ osmOverlay: {} });
		const fills = style.layers.filter((l) => l.type === 'fill');
		expect(fills).toHaveLength(0);
	});

	it('osmOverlay does not include opaque background layer', () => {
		const style = satellite({ osmOverlay: {} });
		// Should have exactly one background layer (our own dark background)
		const bgs = style.layers.filter((l) => l.type === 'background' && l.id === 'background');
		expect(bgs).toHaveLength(1);
	});

	it('osmOverlay respects theme', () => {
		const tonerStyle = satellite({ osmOverlay: { theme: 'toner' } });
		const grayStyle = satellite({ osmOverlay: { theme: 'gray' } });
		// Both should have symbol layers
		expect(tonerStyle.layers.filter((l) => l.type === 'symbol').length).toBeGreaterThan(0);
		expect(grayStyle.layers.filter((l) => l.type === 'symbol').length).toBeGreaterThan(0);
	});

	it('osmOverlay slot-below-symbols appears after satellite raster', () => {
		const style = satellite({ osmOverlay: {} });
		const ids = layerIds(style);
		const satIdx = ids.indexOf('satellite');
		const slotIdx = ids.indexOf('slot-below-symbols');
		expect(slotIdx).toBeGreaterThan(satIdx);
	});

	it('osmOverlay layer group hiding works', () => {
		const style = satellite({ osmOverlay: { layers: { labels: false } } });
		// Hidden layer groups are dropped from the overlay entirely.
		expect(layerById(style, 'label-place-village')).toBeUndefined();
	});

	// ── Features ─────────────────────────────────────────────────────────────

	it('adds terrain when features.terrain = true', () => {
		const style = satellite({ features: { terrain: true } });
		expect(style.terrain).toBeDefined();
		expect(style.sources).toHaveProperty('elevation');
	});

	it('adds hillshade when features.hillshade = true', () => {
		const style = satellite({ features: { hillshade: true } });
		const ids = layerIds(style);
		expect(ids).toContain('hillshade');
		expect(style.sources).toHaveProperty('elevation');
	});

	// ── Static properties ─────────────────────────────────────────────────────

	it('satellite.colorKeys has all color key names', () => {
		expect(satellite.colorKeys.length).toBeGreaterThanOrEqual(41);
		expect(satellite.colorKeys).toContain('water');
	});

	it('satellite.slots has expected keys', () => {
		expect(satellite.slots.belowRaster).toBe('slot-below-raster');
		expect(satellite.slots.belowSymbols).toBe('slot-below-symbols');
		expect(satellite.slots.belowLabels).toBe('slot-below-labels');
	});

	it('satellite.defaults returns ResolvedSatellite', () => {
		const d = satellite.defaults;
		expect(d.osmOverlay).not.toBe(false);
		expect(d.features.terrain).toBe(false);
		expect(typeof d.urls.satellite).toBe('string');
	});

	it('satellite.resolveOptions resolves options', () => {
		const r = satellite.resolveOptions({ raster: { saturation: -0.3 } });
		expect(r.raster.saturation).toBe(-0.3);
	});

	it('satellite.languages returns language codes from TileJSON', () => {
		const tileJSON = {
			tiles: ['https://tiles/{z}/{x}/{y}'],
			vector_layers: [{ id: 'place_labels', fields: { name: 'String', name_de: 'String', name_en: 'String' } }],
		} as TileJSONSpecification;
		const langs = satellite.languages(tileJSON);
		expect(langs).toContain('de');
		expect(langs).toContain('en');
	});
});

describe('satellite() — the tile scheme', () => {
	const sources = (urls: object) => satellite({ osmOverlay: {}, urls }).sources;
	const tms = { tiles: ['https://t/{z}/{x}/{y}'], scheme: 'tms' as const };

	it('is taken from a TileJSON object, for the imagery and the overlay', () => {
		expect(sources({ satellite: tms, osm: { ...tms, vector_layers: [] } })).toMatchObject({
			satellite: { scheme: 'tms' },
			'versatiles-shortbread': { scheme: 'tms' },
		});
	});

	// MapLibre prefers what the style states over the document it references.
	it('is not stated for a URL, which would override the document', () => {
		expect(sources({ osm: 'https://t/tiles.json' })['versatiles-shortbread']).not.toHaveProperty('scheme');
	});
});
