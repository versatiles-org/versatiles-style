import { describe, expect, it } from 'vitest';
import { featureFilter, type LayerSpecification } from '@maplibre/maplibre-gl-style-spec';
import { osm } from '../index.js';
import { omt } from '../omt/index.js';
import { protomaps } from '../protomaps/index.js';
import type { StyleSpecification } from '../types/index.js';

const protomapsStyle = protomaps({ urls: { protomaps: 'pmtiles://https://example.org/x.pmtiles' } });

/** The ids of the boundary layers that draw a line with these properties, casings included. */
function drawnBy(style: StyleSpecification, properties: Record<string, unknown>): string[] {
	return style.layers
		.filter((layer) => layer.id.startsWith('boundary-'))
		.filter((layer: LayerSpecification) => {
			const { filter } = featureFilter((layer as { filter?: unknown }).filter as never, `layers.${layer.id}.filter`);
			return filter({ zoom: 10 } as never, { type: 2, properties } as never);
		})
		.map((layer) => layer.id);
}

const STATE = ['boundary-state:outline', 'boundary-state'];
const DISPUTED = ['boundary-country-disputed:outline', 'boundary-country-disputed'];

describe('boundary filters', () => {
	it.each([
		['shortbread', osm(), { admin_level: 4, maritime: false }, true, false],
		['openmaptiles', omt(), { admin_level: 4, maritime: 0 }, 1, 0],
		['protomaps', protomapsStyle, { kind_detail: 4 }, true, false],
	])('%s draws a state border whether or not it is disputed (issue #161)', (_, style, border, yes, no) => {
		expect(drawnBy(style, { ...border, disputed: no })).toStrictEqual(STATE);
		expect(drawnBy(style, { ...border, disputed: yes })).toStrictEqual(STATE);
	});

	it.each([
		['shortbread', osm(), { admin_level: 2, maritime: false, disputed: true }],
		['openmaptiles', omt(), { admin_level: 2, maritime: 0, disputed: 1 }],
		['protomaps', protomapsStyle, { kind_detail: 2, disputed: true }],
	])('%s keeps disputed country borders in a layer of their own', (_, style, border) => {
		expect(drawnBy(style, border)).toStrictEqual(DISPUTED);
	});
});
