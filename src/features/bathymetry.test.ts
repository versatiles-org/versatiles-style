import { describe, expect, it } from 'vitest';
import { Color } from '../color/index.js';
import { inlineSources, osm, satellite, type OsmOptions } from '../index.js';
import { deriveOptions } from '../migrate/index.js';
import type { StyleSpecification, TileJSONSpecification } from '../types/index.js';

const URL = 'https://example.com/depths/tiles.json';

function tileJSON(layers: { id: string; maxzoom?: number }[], maxzoom?: number): TileJSONSpecification {
	return {
		tilejson: '3.0.0',
		tiles: ['https://example.com/x/{z}/{x}/{y}'],
		...(maxzoom !== undefined && { maxzoom }),
		vector_layers: layers.map((layer) => ({ fields: { min_depth: 'Number' }, ...layer })),
	} as TileJSONSpecification;
}
const alone = (maxzoom?: number) => tileJSON([{ id: 'bathymetry', maxzoom }], maxzoom);
const merged = (maxzoom?: number) => tileJSON([{ id: 'land' }, { id: 'bathymetry', maxzoom }], 14);

const build = (options: OsmOptions = {}) => osm({ ...options, features: { bathymetry: true } });
type Layer = { source: string; maxzoom?: number; paint: Record<string, unknown[]> };
const depths = (style: StyleSpecification) =>
	style.layers.find((l) => l.id === 'water-bathymetry') as unknown as Layer | undefined;
const opacity = (style: StyleSpecification) => depths(style)?.paint['fill-opacity'];
const fade = (from: number, to: number, value = 1) => ['interpolate', ['linear'], ['zoom'], from, value, to, 0];

describe('features.bathymetry', () => {
	it('is off by default, and adds one fill right above the ocean', () => {
		expect(depths(osm())).toBeUndefined();
		const style = build();
		const ids = style.layers.map((l) => l.id);
		expect(ids.indexOf('water-bathymetry')).toBe(ids.indexOf('water-ocean') + 1);
		expect(style.layers.filter((l) => l.id !== 'water-bathymetry')).toStrictEqual(osm().layers);
		expect(Object.keys(style.sources)).toStrictEqual(['versatiles-shortbread', 'versatiles-bathymetry']);
	});

	describe('the colours', () => {
		const range = (options: OsmOptions) => {
			const color = depths(build(options))!.paint['fill-color'];
			return [Color.parse(color[4] as string), Color.parse(color[6] as string)];
		};

		it('start at the ocean, and follow `colors.water`', () => {
			expect(
				range({ colors: { water: '#336699' } })[0]
					.asHex()
					.toLowerCase()
			).toBe('#336699');
		});

		it.each(osm.palettes)('%s: move away from the land, visibly', (theme) => {
			const land = Color.parse(osm.colors(theme).land).oklch.l;
			const [shallow, deep] = range({ theme }).map((color) => color.oklch.l);
			expect(Math.abs(deep - shallow)).toBeGreaterThan(0.04);
			// black water can only get lighter, but never as light as the land
			if (shallow < 0.1) expect(deep).toBeLessThan(land - 0.05);
			else expect(Math.abs(deep - land)).toBeGreaterThan(Math.abs(shallow - land));
		});

		it('are recoloured with the map', () => {
			const recolored = depths(build({ recolor: { invertBrightness: true } }))!.paint['fill-color'];
			expect(recolored[6]).not.toBe(depths(build())!.paint['fill-color'][6]);
		});
	});

	it("keeps the ocean's opacity, and is hidden with it", () => {
		expect(opacity(build({ layers: { water: { ocean: 0.5 } } }))).toStrictEqual(fade(12, 14, 0.5));
		const hidden = build({ layers: { water: { ocean: false } } });
		expect(depths(hidden)).toBeUndefined();
		expect(hidden.sources).not.toHaveProperty('versatiles-bathymetry');
	});

	describe('a source of its own', () => {
		it.each([
			['the default', undefined, { url: expect.stringMatching(/\/tiles\/bathymetry-vector\/tiles\.json$/) }],
			['a URL', URL, { url: URL }],
			['a template', 'https://x.org/{z}/{x}/{y}', { tiles: ['https://x.org/{z}/{x}/{y}'], maxzoom: 10 }],
			['a TileJSON', alone(9), { maxzoom: 9 }],
		])('reads %s, and fades out over z12–14', (_, bathymetry, expected) => {
			const style = build({ urls: { bathymetry } });
			expect(style.sources['versatiles-bathymetry']).toMatchObject({ type: 'vector', ...expected });
			expect(depths(style)).toMatchObject({ source: 'versatiles-bathymetry', maxzoom: 14 });
			expect(opacity(style)).toStrictEqual(fade(12, 14));
		});

		it('can be inlined', async () => {
			const style = await inlineSources(build());
			expect(style.sources['versatiles-bathymetry']).toMatchObject({ maxzoom: 10, tiles: [expect.any(String)] });
		});
	});

	it.each([
		['a TileJSON that has the depths', { osm: merged(9) }, 9],
		['the same URL', { osm: URL, bathymetry: URL }, 10],
	])("reads OSM's source for %s, and fades out after its last zoom", (_, urls, last) => {
		const style = build({ urls });
		expect(style.sources).not.toHaveProperty('versatiles-bathymetry');
		expect(depths(style)).toMatchObject({ source: 'versatiles-shortbread', maxzoom: last + 1 });
		expect(opacity(style)).toStrictEqual(fade(last, last + 1));
	});

	it('is an option of osm() only', () => {
		expect(() => satellite({ features: { bathymetry: true } } as never)).toThrow(/bathymetry/);
		expect(() => satellite({ urls: { bathymetry: URL } } as never)).toThrow(/bathymetry/);
	});

	it('osm.supportsBathymetry knows the depths alone and merged, but not plain Shortbread', () => {
		expect(osm.supportsBathymetry(alone())).toBe(true);
		expect(osm.supportsBathymetry(merged())).toBe(true);
		expect(osm.supportsBathymetry(tileJSON([{ id: 'land' }]))).toBe(false);
	});

	it.each([
		['its own source', {}],
		['merged tiles', { osm: merged(10) }],
	])('is read back from a style with %s', (_, urls) => {
		const guess = deriveOptions(build({ urls }));
		expect(guess.kind === 'unknown' ? undefined : guess.options.features).toStrictEqual({ bathymetry: true });
	});
});
