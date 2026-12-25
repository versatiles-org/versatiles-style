import { createExpression, latest as v8 } from '@maplibre/maplibre-gl-style-spec';
import { describe, expect, it } from 'vitest';
import { osm, satellite } from '../index.js';
import { omt } from '../omt/index.js';
import { protomaps } from '../protomaps/index.js';
import type { ColorsOptions, LayerGroupOptions } from '../options/index.js';
import type { StyleSpecification } from '../types/index.js';

type Poi = { minzoom?: number; paint: Record<string, unknown[]> };
const pois = (style: StyleSpecification) => style.layers.filter((l) => l.id.startsWith('poi')) as unknown as Poi[];

/** A POI of each category in Shortbread's tiles, with the layer that draws it. */
const SHORTBREAD: Record<string, [string, Record<string, string>]> = {
	Food: ['poi-amenity', { amenity: 'cafe' }],
	Shop: ['poi-shop', { shop: 'bakery' }],
	Health: ['poi-amenity', { amenity: 'pharmacy' }],
	Culture: ['poi-tourism', { tourism: 'museum' }],
	Nature: ['poi-tourism', { tourism: 'camp_site' }],
	'': ['poi-tourism', { tourism: 'hotel' }],
};

/** The zooms a fade runs over, and the opacity it ends at. */
const fade = (value: unknown[]) => [value[3], value[5], value[6]];

describe.each<[string, (layers: LayerGroupOptions) => StyleSpecification]>([
	['osm', (layers) => osm({ layers })],
	['satellite', (layers) => satellite({ osmOverlay: { layers } })],
	['omt', (layers) => omt({ layers })],
	['protomaps', (layers) => protomaps({ layers, urls: { protomaps: 'https://example.org/tiles.json' } })],
])('layers.pois.minZoom in %s()', (_, build) => {
	const [usual] = pois(build({}));
	const opacity = usual.paint['icon-opacity'][6] as number;

	it('fades icons in from z16 and names from z18 by default', () => {
		expect(fade(usual.paint['icon-opacity'])).toStrictEqual([16, 17, opacity]);
		expect(fade(usual.paint['text-opacity'])).toStrictEqual([18, 18.5, opacity]);
	});

	it('moves the icons, on every POI layer, and leaves the names', () => {
		const layers = pois(build({ pois: { minZoom: 14 } }));
		expect(layers.length).toBe(pois(build({})).length);
		for (const { minzoom, paint } of layers) {
			expect(minzoom).toBe(14);
			expect(fade(paint['icon-opacity'])).toStrictEqual([14, 15, opacity]);
			expect(paint['text-opacity']).toStrictEqual(usual.paint['text-opacity']);
		}
	});

	it('never shows a name before its icon', () => {
		const [{ paint }] = pois(build({ pois: { minZoom: 17.5 } }));
		expect(fade(paint['icon-opacity'])).toStrictEqual([17.5, 18.5, opacity]);
		expect(fade(paint['text-opacity'])).toStrictEqual([19.5, 20, opacity]);
	});

	it('scales with the opacity, and is hidden with it', () => {
		const [{ paint }] = pois(build({ pois: { minZoom: 14, opacity: 0.5 } }));
		expect(paint['icon-opacity'][6]).toBeCloseTo(opacity / 2);
		expect(pois(build({ pois: { minZoom: 14, opacity: false } }))).toStrictEqual([]);
	});
});

describe.each<
	[string, (colors: ColorsOptions) => StyleSpecification, Record<string, [string, Record<string, string>]>]
>([
	['osm', (colors) => osm({ colors }), SHORTBREAD],
	['satellite', (colors) => satellite({ osmOverlay: { colors } }), SHORTBREAD],
	[
		'omt',
		(colors) => omt({ colors }),
		{
			Food: ['poi', { class: 'cafe' }],
			Shop: ['poi', { class: 'bakery' }],
			Health: ['poi', { class: 'pharmacy' }],
			Culture: ['poi', { class: 'attraction' }],
			Nature: ['poi', { class: 'pitch' }],
			'': ['poi', { class: 'bank' }],
		},
	],
	[
		'protomaps',
		(colors) => protomaps({ colors, urls: { protomaps: 'https://example.org/tiles.json' } }),
		{
			Food: ['poi', { kind: 'cafe' }],
			Shop: ['poi', { kind: 'bakery' }],
			Health: ['poi', { kind: 'pharmacy' }],
			Culture: ['poi', { kind: 'castle' }],
			Nature: ['poi', { kind: 'camp_site' }],
			'': ['poi', { kind: 'hotel' }],
		},
	],
])('POI colours by category in %s()', (_, build, features) => {
	const colors: ColorsOptions = {
		labelPoi: '#010101',
		labelPoiFood: '#02020280',
		labelPoiShop: '#030303',
		labelPoiHealth: '#040404',
		labelPoiCulture: '#050505',
		labelPoiNature: '#060606',
	};
	const read = (style: StyleSpecification, property: string, [id, properties]: [string, Record<string, string>]) => {
		const value = (style.layers.find((l) => l.id === id) as unknown as Poi).paint[property];
		const spec = v8.paint_symbol[property as 'icon-color'];
		const expression = createExpression(value, spec as never);
		if (expression.result === 'error') throw new Error(JSON.stringify(expression.value));
		return String(expression.value.evaluate({ zoom: 20 }, { type: 'Point', properties } as never));
	};

	it.each(Object.entries(features))('draws %s in its colour and opacity, icon and name', (category, feature) => {
		const style = build(colors);
		const n = ['', 'Food', 'Shop', 'Health', 'Culture', 'Nature'].indexOf(category) + 1;
		for (const part of ['icon', 'text']) {
			expect(read(style, `${part}-color`, feature)).toBe(`rgb(${n},${n},${n})`);
			expect(Number(read(style, `${part}-opacity`, feature))).toBeCloseTo(category === 'Food' ? 0.502 : 1, 3);
		}
	});

	it('writes plain colours while the categories look the same', () => {
		for (const { paint } of pois(build({ labelPoi: '#112233' }))) {
			expect(paint['icon-color']).toBe('rgb(17,34,51)');
			expect(paint['icon-opacity'][6]).toBe(1);
		}
	});
});

describe('the opacity of categories with different alphas', () => {
	it('is scaled as a whole by layers.pois', () => {
		const style = osm({ colors: { labelPoi: '#000', labelPoiFood: '#00000080' }, layers: { pois: 0.5 } });
		const amenity = style.layers.find((l) => l.id === 'poi-amenity') as unknown as Poi;
		expect(amenity.paint['icon-opacity'][6]).toStrictEqual(['*', expect.any(Array), 0.5]);
	});
});

describe('labelPoi in the satellite overlay', () => {
	it('takes the categories along, and leaves one that is set', () => {
		const { colors } = satellite.resolveOptions({
			osmOverlay: { colors: { labelPoi: '#112233', labelPoiFood: '#445566' } },
		}).osmOverlay as { colors: ColorsOptions };
		expect(colors).toMatchObject({ labelPoiShop: '#112233', labelPoiFood: '#445566' });
	});
});
