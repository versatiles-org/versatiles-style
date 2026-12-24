import { describe, expect, it } from 'vitest';
import type { TileJSONSpecification } from '../../types/index.js';
import { type FeatureLayerName, providesFeature } from './feature-tilesets.js';
import { resolveOsmUrls } from './urls.js';

type Layers = Record<string, string[]>;
function tileset(layers: Layers, tile_schema?: string): TileJSONSpecification {
	return {
		tilejson: '3.0.0',
		tiles: ['https://example.com/{z}/{x}/{y}'],
		...(tile_schema !== undefined && { tile_schema }),
		vector_layers: Object.entries(layers).map(([id, names]) => ({
			id,
			fields: Object.fromEntries(names.map((name) => [name, 'String'])),
		})),
	} as TileJSONSpecification;
}

const LANDCOVER = { landcover: ['kind'] };
const CONTOURS = { contours: ['ele', 'level'] };
const BATHYMETRY = { bathymetry: ['min_depth'] };
const HILLSHADE = { hillshade: ['shade'] };
const PEAKS = { mountain_peaks: ['kind', 'name', 'ele'] };
const SHORTBREAD = { land: ['kind'], streets: ['kind'] };
// the layers around a `landcover` that has a `kind` too, so that only the rest of the tileset tells
const PROTOMAPS = { earth: ['kind'], landcover: ['kind'], roads: ['kind'] };

const ALL: [FeatureLayerName, Layers][] = [
	['landcover', LANDCOVER],
	['contours', CONTOURS],
	['bathymetry', BATHYMETRY],
	['hillshade', HILLSHADE],
	['mountain_peaks', PEAKS],
];

describe('providesFeature', () => {
	describe.each(ALL)('%s', (name, layer) => {
		it.each([undefined, 'other', `versatiles/${name}`, `versatiles/${name}@1.0`, `versatiles/${name}@1.7`])(
			'is found on its own, with the schema %s',
			(schema) => expect(providesFeature(tileset(layer, schema), name)).toBe(true)
		);

		it.each([undefined, 'other', 'shortbread@1.0', 'shortbread@1.1'])(
			'is found merged into Shortbread, with the schema %s',
			(schema) => expect(providesFeature(tileset({ ...SHORTBREAD, ...layer }, schema), name)).toBe(true)
		);

		it('is found in an extract without land, if it says it is Shortbread', () => {
			const extract = { ocean: [], ...layer };
			expect(providesFeature(tileset(extract, 'shortbread@1.1'), name)).toBe(true);
			expect(providesFeature(tileset(extract), name)).toBe(false);
		});

		it('is found among other features, without a base map', () => {
			const all = Object.assign({}, ...ALL.map(([, layers]) => layers)) as Layers;
			expect(providesFeature(tileset(all, 'other'), name)).toBe(true);
			expect(providesFeature(tileset(all), name)).toBe(true);
		});

		it('needs every required field', () => {
			for (const missing of layer[name].filter(
				(field) => field !== 'name' && (name === 'contours' || field !== 'ele')
			)) {
				const fields = layer[name].filter((field) => field !== missing);
				expect(providesFeature(tileset({ [name]: fields }, `versatiles/${name}@1.0`), name), missing).toBe(false);
			}
		});

		it.each([
			'openmaptiles@3',
			'protomaps@4',
			`versatiles/${name}@2.0`,
			`versatiles/${name}@10`,
			`versatiles/${name}s`,
		])('is not found in the schema %s', (schema) =>
			expect(providesFeature(tileset({ ...SHORTBREAD, ...layer }, schema), name)).toBe(false)
		);

		it('is not found in plain Shortbread, or without metadata', () => {
			expect(providesFeature(tileset(SHORTBREAD, 'shortbread@1.1'), name)).toBe(false);
			expect(providesFeature({ tiles: [] }, name)).toBe(false);
		});
	});

	it.each([
		['OpenMapTiles', { landcover: ['class', 'subclass'], transportation: ['class'] }],
		['Mapbox', { landcover: ['class'], hillshade: ['class', 'level'], contour: ['ele', 'index'] }],
		['Protomaps', PROTOMAPS],
	])('tells the layers of %s apart, whatever its TileJSON says', (_, layers) => {
		for (const [name] of ALL) {
			expect(providesFeature(tileset(layers), name), name).toBe(false);
			expect(providesFeature(tileset(layers, 'other'), name), name).toBe(false);
		}
	});

	it('does not take a name every object has for a feature', () => {
		expect(providesFeature(tileset({ ...CONTOURS, constructor: [] }), 'contours')).toBe(false);
	});

	it('survives malformed layers', () => {
		const broken = { tiles: [], vector_layers: [{ id: 'contours', fields: null }, {}] } as never;
		expect(providesFeature(broken, 'contours')).toBe(false);
	});
});

describe('where features come from', () => {
	const base = 'https://x.io';

	it('is the caller first, then the OSM tileset, then the default', () => {
		const osm = tileset({ ...SHORTBREAD, ...CONTOURS }, 'shortbread@1.1');
		expect(resolveOsmUrls({ base, osm }).contours).toBe(osm);
		expect(resolveOsmUrls({ base, osm }).landcover).toBe('https://x.io/tiles/landcover-vector/tiles.json');
		expect(resolveOsmUrls({ base, osm, contours: '/own.json' }).contours).toBe('https://x.io/own.json');
	});

	it('is not an OSM tileset of another schema', () => {
		const osm = tileset(PROTOMAPS, 'protomaps@4');
		expect(resolveOsmUrls({ base, osm }).landcover).toBe('https://x.io/tiles/landcover-vector/tiles.json');
	});
});
