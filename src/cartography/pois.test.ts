import { describe, expect, it } from 'vitest';
import { osm, satellite } from '../index.js';
import { omt } from '../omt/index.js';
import { protomaps } from '../protomaps/index.js';
import type { LayerGroupOptions } from '../options/index.js';
import type { StyleSpecification } from '../types/index.js';

type Poi = { minzoom?: number; paint: Record<string, unknown[]> };
const pois = (style: StyleSpecification) => style.layers.filter((l) => l.id.startsWith('poi')) as unknown as Poi[];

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
