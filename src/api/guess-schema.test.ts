import { describe, expect, it } from 'vitest';
import { guessSchema, type SchemaGuess } from './guess-schema.js';
import type { TileJSONSpecification } from '../types/index.js';
import { SHORTBREAD_SCHEMA } from '../shortbread/schema.js';
import { OMT_SCHEMA } from '../omt/schema.js';
import { PROTOMAPS_SCHEMA } from '../protomaps/schema.js';
import { MAPBOX_LAYERS } from '../migrate/mapbox-layers.js';

type SchemaRecord = Readonly<Record<string, { fields: readonly string[] }>>;
type LayerInput = string | { id: string; fields: string[] };

/** A vector TileJSON; a layer given by name alone has no `fields`. */
function vector(layers: LayerInput[]): TileJSONSpecification {
	return {
		tilejson: '3.0.0',
		tiles: ['https://example.org/{z}/{x}/{y}.pbf'],
		vector_layers: layers.map((layer) =>
			typeof layer === 'string'
				? { id: layer, fields: {} }
				: { id: layer.id, fields: Object.fromEntries(layer.fields.map((f) => [f, 'String' as const])) }
		),
	};
}

/** The `vector_layers` a tileset of this schema publishes, fields included, as vendored. */
const published = (record: SchemaRecord, withFields = true): TileJSONSpecification =>
	vector(Object.entries(record).map(([id, { fields }]) => (withFields ? { id, fields: [...fields] } : id)));

const schemaOf = (tileJSON: unknown) => {
	const guess = guessSchema(tileJSON as TileJSONSpecification);
	return guess.type === 'vector' ? guess.schema : guess.type;
};

describe('guessSchema() — complete tilesets', () => {
	it.each([
		['shortbread', SHORTBREAD_SCHEMA],
		['openmaptiles', OMT_SCHEMA],
		['protomaps', PROTOMAPS_SCHEMA],
		['mapbox', MAPBOX_LAYERS],
	] as const)('recognises %s, with and without fields', (schema, record) => {
		expect(schemaOf(published(record))).toBe(schema);
		expect(schemaOf(published(record, false))).toBe(schema);
	});

	it('scores every schema, best first, and explains the winner', () => {
		const guess = guessSchema(published(PROTOMAPS_SCHEMA)) as Extract<SchemaGuess, { type: 'vector' }>;
		expect(guess.candidates.map((c) => c.schema)).toEqual([
			'protomaps',
			'landcover',
			'shortbread',
			'openmaptiles',
			'mapbox',
		]);
		const [protomaps, , shortbread] = guess.candidates;
		expect(protomaps).toMatchObject({ score: 1, missing: [], extra: [] });
		// With fields, `boundaries`, `buildings` and `pois` are recognisably not Shortbread's.
		expect(shortbread).toMatchObject({ score: 0, matched: [] });
	});

	it('tells the land cover on its own from Protomaps, which has a `landcover` with a `kind` too', () => {
		const landcover = { tilejson: '3.0.0', tiles: ['https://x/{z}/{x}/{y}'] };
		const layers = [{ id: 'landcover', fields: { kind: 'String' } }];
		expect(guessSchema({ ...landcover, vector_layers: layers } as never)).toMatchObject({ schema: 'landcover' });
		expect(guessSchema(published(PROTOMAPS_SCHEMA))).toMatchObject({ schema: 'protomaps' });
	});

	it('takes Shortbread with the land cover merged in for Shortbread', () => {
		const merged = published(SHORTBREAD_SCHEMA) as unknown as { vector_layers: object[] };
		merged.vector_layers.push({ id: 'landcover', fields: { kind: 'String' } });
		expect(guessSchema(merged as never)).toMatchObject({ schema: 'shortbread' });
	});
});

describe('guessSchema() — ids two schemas share', () => {
	it('counts a shared id for every schema that uses it when the layer carries no telling fields', () => {
		const guess = guessSchema(vector(['boundaries', 'buildings', 'pois'])) as Extract<SchemaGuess, { type: 'vector' }>;
		expect(guess.candidates.slice(0, 2).map((c) => [c.schema, c.score])).toEqual([
			['shortbread', 1],
			['protomaps', 1],
		]);
		// A tie is not a guess.
		expect(guess.schema).toBeUndefined();
	});

	it('decides a shared id by its fields', () => {
		const shortbread = vector([
			{ id: 'boundaries', fields: ['admin_level', 'maritime'] },
			{ id: 'pois', fields: ['amenity', 'name'] },
		]);
		const protomaps = vector([
			{ id: 'boundaries', fields: ['kind', 'kind_detail'] },
			{ id: 'pois', fields: ['kind', 'name'] },
		]);
		expect(schemaOf(shortbread)).toBe('shortbread');
		expect(schemaOf(protomaps)).toBe('protomaps');
	});

	it('does not let a generic field like `name` decide', () => {
		expect(schemaOf(vector([{ id: 'pois', fields: ['name'] }]))).toBeUndefined();
	});

	it('tells OpenMapTiles from Protomaps by `class` against `kind`', () => {
		const layers = (field: string) => ['landcover', 'landuse', 'water'].map((id) => ({ id, fields: [field] }));
		expect(schemaOf(vector(layers('class')))).toBe('openmaptiles');
		expect(schemaOf(vector(layers('kind')))).toBe('protomaps');
	});

	it('lets the unshared ids around a shared one decide, when fields do not', () => {
		expect(schemaOf(vector(['streets', 'water_polygons', 'buildings', 'land']))).toBe('shortbread');
		expect(schemaOf(vector(['roads', 'earth', 'buildings', 'water']))).toBe('protomaps');
	});
});

// Mapbox's tiles are recognised so that a Mapbox style can be read (`guessOptions`); the package has
// no builder for them. Six of their ids are OpenMapTiles' too, three of those Protomaps' as well.
describe('guessSchema() — Mapbox', () => {
	/** The source-layers Mapbox Streets v12 reads, which is all a `mapbox://` source has to go by. */
	const READ_BY_A_STYLE = [
		...['landcover', 'landuse_overlay', 'landuse', 'waterway', 'water', 'depth', 'hillshade', 'structure', 'aeroway'],
		...['building', 'road', 'admin', 'housenum_label', 'place_label', 'motorway_junction', 'natural_label'],
		...['poi_label', 'transit_stop_label', 'airport_label'],
	];

	it('recognises the layers a Mapbox style reads, with no fields to go by', () => {
		const guess = guessSchema(vector(READ_BY_A_STYLE)) as Extract<SchemaGuess, { type: 'vector' }>;
		expect(guess.schema).toBe('mapbox');
		expect(guess.candidates[0]).toMatchObject({ schema: 'mapbox', score: 1, extra: [] });
		// the six shared ids count for OpenMapTiles as well, and are nowhere near enough
		expect(guess.candidates[1]).toMatchObject({ schema: 'openmaptiles' });
		expect(guess.candidates[1].matched.sort()).toEqual([
			'aeroway',
			'building',
			'landcover',
			'landuse',
			'water',
			'waterway',
		]);
	});

	it('recognises Streets v8 alone, without the terrain and bathymetry tilesets', () => {
		const streets = READ_BY_A_STYLE.filter((id) => !['landcover', 'hillshade', 'depth'].includes(id));
		expect(schemaOf(vector(streets))).toBe('mapbox');
	});

	it('tells the shared ids from OpenMapTiles by their fields', () => {
		const shared = (fields: Record<string, string[]>) =>
			vector(Object.entries(fields).map(([id, list]) => ({ id, fields: list })));
		expect(
			schemaOf(shared({ aeroway: ['type', 'ref'], building: ['extrude', 'height'], waterway: ['class', 'type'] }))
		).toBe('mapbox');
		expect(
			schemaOf(shared({ aeroway: ['class', 'ref'], building: ['render_height'], waterway: ['class', 'brunnel'] }))
		).toBe('openmaptiles');
	});

	it("tells its hillshade from VersaTiles' by the fields", () => {
		expect(schemaOf(vector([{ id: 'hillshade', fields: ['class', 'level'] }]))).toBe('mapbox');
		expect(schemaOf(vector([{ id: 'hillshade', fields: ['shade'] }]))).toBeUndefined();
	});

	it('does not take an OpenMapTiles or a Protomaps tileset for it', () => {
		expect(schemaOf(published(OMT_SCHEMA))).toBe('openmaptiles');
		expect(schemaOf(published(OMT_SCHEMA, false))).toBe('openmaptiles');
		expect(schemaOf(published(PROTOMAPS_SCHEMA, false))).toBe('protomaps');
	});

	it('leaves the six shared ids alone undecided', () => {
		expect(schemaOf(vector(['landcover', 'landuse', 'water', 'waterway', 'aeroway', 'building']))).toBeUndefined();
	});
});

describe('guessSchema() — thresholds', () => {
	it('recognises a schema that is at least half of the tileset', () => {
		expect(schemaOf(vector(['streets', 'place_labels', 'custom_a', 'custom_b']))).toBe('shortbread');
		expect(schemaOf(vector(['streets', 'custom_a', 'custom_b']))).toBeUndefined();
	});

	it('recognises a schema carrying many extra layers of its own, by count', () => {
		const custom = Array.from({ length: 30 }, (_, i) => `custom_${i}`);
		expect(schemaOf(vector([...Object.keys(OMT_SCHEMA), ...custom]))).toBe('openmaptiles');
	});

	it('recognises nothing in a tileset of unknown layers, or of none', () => {
		expect(schemaOf(vector(['my_points', 'my_polygons']))).toBeUndefined();
		expect(schemaOf(vector([]))).toBeUndefined();
	});
});

describe('guessSchema() — other input', () => {
	it('reports raster tiles as raster', () => {
		expect(guessSchema({ tilejson: '3.0.0', tiles: ['https://example.org/{z}/{x}/{y}.png'] })).toEqual({
			type: 'raster',
		});
	});

	it('ignores `name` and `attribution`', () => {
		const tileJSON = { ...vector(['my_layer']), name: 'OpenMapTiles', attribution: '© OpenMapTiles © Protomaps' };
		expect(schemaOf(tileJSON)).toBeUndefined();
	});

	it('reports anything that is not a TileJSON as unknown, and never throws', () => {
		for (const input of [null, undefined, 'tiles.json', 42, [], {}, { vector_layers: 'nope' }]) {
			expect(guessSchema(input as never)).toEqual({ type: 'unknown' });
		}
	});

	it('skips malformed and repeated vector_layers entries', () => {
		const tileJSON = {
			tiles: [],
			vector_layers: [null, 7, { fields: {} }, 'streets', { id: 'streets' }, { id: 'streets' }],
		};
		const guess = guessSchema(tileJSON as never) as Extract<SchemaGuess, { type: 'vector' }>;
		expect(guess.schema).toBe('shortbread');
		expect(guess.candidates[0].matched).toEqual(['streets']);
	});

	it('does not modify the object it is given', () => {
		const tileJSON = published(SHORTBREAD_SCHEMA);
		const before = JSON.stringify(tileJSON);
		guessSchema(tileJSON);
		expect(JSON.stringify(tileJSON)).toBe(before);
	});
});
