import { describe, expect, it } from 'vitest';
import { inlineSources, osm, satellite, type OsmOptions, type SatelliteOptions } from '../index.js';
import { deriveOptions } from '../migrate/index.js';
import type { StyleSpecification, TileJSONSpecification } from '../types/index.js';

const CONTOURS_URL = 'https://example.com/contours/tiles.json';

function tileJSON(layers: { id: string; maxzoom?: number }[], maxzoom?: number): TileJSONSpecification {
	return {
		tilejson: '3.0.0',
		tiles: ['https://example.com/x/{z}/{x}/{y}'],
		...(maxzoom !== undefined && { maxzoom }),
		vector_layers: layers.map((layer) => ({ fields: { kind: 'String', ele: 'Number', level: 'Number' }, ...layer })),
	} as TileJSONSpecification;
}
const alone = (maxzoom?: number) => tileJSON([{ id: 'contours', maxzoom }], maxzoom);
const merged = (contours?: number) => tileJSON([{ id: 'land' }, { id: 'contours', maxzoom: contours }], 14);

const build = (options: OsmOptions = {}) => osm({ ...options, features: { contours: true, ...options.features } });
const sat = (options: SatelliteOptions = {}) =>
	satellite({ ...options, features: { contours: true, ...options.features } });
type Layer = { id: string; source: string; paint: Record<string, unknown>; layout: Record<string, unknown> };
const layer = (style: StyleSpecification, id: string) => style.layers.find((l) => l.id === id) as unknown as Layer;
const ids = (style: StyleSpecification) => style.layers.map((l) => l.id);
const MAJOR = ['>=', ['get', 'level'], 1];
const lines = ['case', MAJOR, 0.6, 0.35];
const lineOpacity = (style: StyleSpecification) => layer(style, 'contour').paint['line-opacity'];

describe('features.contours', () => {
	it('is off by default, and leaves every other layer unchanged when on', () => {
		expect(ids(osm()).filter((id) => id.startsWith('contour'))).toStrictEqual([]);
		const on = build();
		expect(on.layers.filter((l) => !l.id.startsWith('contour'))).toStrictEqual(osm().layers);
		expect(Object.keys(on.sources)).toStrictEqual(['versatiles-shortbread', 'versatiles-contours']);
	});

	it.each([
		['osm', () => build({ features: { hillshade: true } })],
		['satellite', () => sat({ features: { hillshade: true } })],
	])('%s: draws the lines above the hillshade and below the roads, the heights below all other labels', (_, make) => {
		const order = ids(make());
		expect(order[order.indexOf('hillshade') + 1]).toBe('contour');
		expect(order.indexOf('contour')).toBeLessThan(order.findIndex((id) => /^(way|street)-/.test(id)));
		expect(order.indexOf('contour-label')).toBe(order.indexOf('slot-below-symbols') + 1);
	});

	it('draws them on bare imagery, the heights above the lines', () => {
		const style = sat({ osmOverlay: false });
		expect(ids(style).slice(-2)).toStrictEqual(['contour', 'contour-label']);
		expect(layer(style, 'contour').paint['line-color']).toBe('rgb(255,255,255)');
		expect(layer(style, 'contour-label').layout['text-font']).toStrictEqual(['noto_sans_bold']);
	});

	describe('the options', () => {
		it('takes the colour from the option, else from the palette', () => {
			const color = (options: OsmOptions) => layer(build(options), 'contour').paint['line-color'];
			expect(color({})).toBe('rgb(122,75,32)');
			expect(color({ theme: 'colorful-dark' })).toBe('rgb(208,165,131)');
			expect(color({ colors: { contour: '#ff0000' } })).toBe('rgb(255,0,0)');
			expect(color({ colors: { contour: '#ff0000' }, features: { contours: { color: '#00f' } } })).toBe('rgb(0,0,255)');
		});

		it('recolours the lines with the overlay', () => {
			const style = sat({ osmOverlay: { colors: { contour: '#ffffff' }, recolor: { invertBrightness: true } } });
			expect(layer(style, 'contour').paint['line-color']).toBe('rgb(0,0,0)');
		});

		it('multiplies the opacity, and leaves the heights out', () => {
			const style = build({ features: { contours: { opacity: 0.5, labels: false } } });
			expect(lineOpacity(style)).toStrictEqual([
				...['interpolate', ['linear'], ['zoom'], 8, 0, 9],
				['case', MAJOR, 0.3, 0.175],
			]);
			expect(ids(style)).not.toContain('contour-label');
		});

		it('follows `text` for the font of the heights', () => {
			const style = build({ text: { font: 'x' } });
			expect(layer(style, 'contour-label').layout['text-font']).toStrictEqual(['x']);
		});

		it('rejects what it does not know', () => {
			expect(() => build({ features: { contours: { opacity: 2 } } })).toThrow('from 0 to 1');
			expect(() => build({ features: { contours: { color: 'nope' } } })).toThrow('nope');
			expect(() => build({ features: { contours: { labels: 1 as never } } })).toThrow('expected a boolean');
			expect(() => build({ features: { contours: { width: 1 } as never } })).toThrow('width');
		});

		it('minimises to what differs', () => {
			const contours = { opacity: 1, labels: true };
			expect(osm.minimizeOptions({ features: { contours } })).toStrictEqual({ features: { contours: true } });
			expect(satellite.minimizeOptions({ features: { contours: { ...contours, labels: false } } })).toStrictEqual({
				features: { contours: { labels: false } },
			});
		});
	});

	describe('a source of its own', () => {
		it.each([
			['the default', undefined, { url: expect.stringMatching(/\/tiles\/contour-vector\/tiles\.json$/) }],
			['a URL', CONTOURS_URL, { url: CONTOURS_URL }],
			['a template', 'https://x.org/{z}/{x}/{y}', { tiles: ['https://x.org/{z}/{x}/{y}'], maxzoom: 13 }],
			['a TileJSON', alone(12), { maxzoom: 12 }],
		])('reads %s, and overzooms it', (_, contours, expected) => {
			for (const style of [build({ urls: { contours } }), sat({ urls: { contours } })]) {
				expect(style.sources['versatiles-contours']).toMatchObject({ type: 'vector', ...expected });
				expect(layer(style, 'contour').source).toBe('versatiles-contours');
				expect((lineOpacity(style) as unknown[]).length).toBe(7);
			}
		});

		it('can be inlined', async () => {
			const style = await inlineSources(build());
			expect(style.sources['versatiles-contours']).toMatchObject({ maxzoom: 13, tiles: [expect.any(String)] });
		});
	});

	it('shares a tileset without a base map with the land cover, each ending at its own last zoom', () => {
		const features = tileJSON(
			[
				{ id: 'landcover', maxzoom: 10 },
				{ id: 'contours', maxzoom: 12 },
			],
			12
		);
		expect(osm.supportsContours(features)).toBe(true);
		expect(osm.supportsLandcover(features)).toBe(true);
		const style = build({ features: { landcover: true }, urls: { contours: features, landcover: features } });
		expect(style.sources['versatiles-contours']).toMatchObject({ tiles: features.tiles, maxzoom: 12 });
		expect(style.sources['versatiles-landcover']).toMatchObject({ tiles: features.tiles, maxzoom: 10 });
	});

	describe("merged into OSM's source", () => {
		it.each([
			['a TileJSON that has the lines', { osm: merged(13) }],
			['the same URL', { osm: CONTOURS_URL, contours: CONTOURS_URL }],
		])('is recognised by %s, and fades out after its last zoom', (_, urls) => {
			for (const style of [build({ urls }), sat({ urls })]) {
				expect(style.sources).not.toHaveProperty('versatiles-contours');
				expect(layer(style, 'contour').source).toBe('versatiles-shortbread');
				expect((lineOpacity(style) as unknown[]).slice(-4)).toStrictEqual([13, expect.any(Array), 14, 0]);
			}
		});

		it('overzooms if the lines reach the last zoom of the source', () => {
			expect(lineOpacity(build({ urls: { osm: merged(14) } }))).toStrictEqual([
				...['interpolate', ['linear'], ['zoom'], 8, 0, 9],
				lines,
			]);
		});

		it('keeps the zooms ascending when the lines end early, and draws nothing if they end before they appear', () => {
			expect(lineOpacity(build({ urls: { osm: merged(9) } }))).toStrictEqual([
				...['interpolate', ['linear'], ['zoom'], 8, 0, 9, lines, 10, 0],
			]);
			expect(ids(build({ urls: { osm: merged(8) } }))).toStrictEqual(ids(osm()));
		});

		it('gets a source of its own on bare imagery, where there is no OSM source to share', () => {
			const style = sat({ osmOverlay: false, urls: { osm: merged(13) } });
			expect(style.sources['versatiles-contours']).toMatchObject({ maxzoom: 13 });
		});
	});

	it('osm.supportsContours knows the lines alone and merged, but not plain Shortbread or another schema', () => {
		expect(osm.supportsContours(alone())).toBe(true);
		expect(osm.supportsContours(merged())).toBe(true);
		expect(osm.supportsContours(tileJSON([{ id: 'land' }]))).toBe(false);
		expect(osm.supportsContours(tileJSON([{ id: 'contours' }, { id: 'landuse' }]))).toBe(false);
	});

	it.each([
		['its own source', {}],
		['merged tiles', { osm: merged(13) }],
	])('is read back from a style with %s', (_, urls) => {
		const features = (style: StyleSpecification) => {
			const guess = deriveOptions(style);
			return guess.kind === 'unknown' ? undefined : guess.options.features;
		};
		expect(features(build({ urls }))).toStrictEqual({ contours: true });
		expect(features(build({ urls, features: { contours: { labels: false } } }))).toStrictEqual({
			contours: { labels: false },
		});
		expect(features(sat({ urls }))).toStrictEqual({ contours: true });
	});
});
