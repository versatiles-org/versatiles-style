import { describe, expect, it, vi } from 'vitest';
import { inlineSources } from './inline-sources.js';
import type { StyleSpecification } from '../types/index.js';

const json = (body: unknown) =>
	new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

function styleWith(sources: Record<string, unknown>): StyleSpecification {
	return { version: 8, sources, layers: [] } as unknown as StyleSpecification;
}

// A minimal valid vector TileJSON. `vector_layers` is what marks a tileset as vector, so a
// `type: 'vector'` source will not inline a document that omits it.
const vectorTJ = { tiles: ['https://t/{z}/{x}/{y}'], vector_layers: [{ id: 'water', fields: {} }] };

describe('inlineSources()', () => {
	it('replaces a source `url` with the fetched TileJSON fields', async () => {
		const fetchFn = vi.fn(() =>
			Promise.resolve(json({ ...vectorTJ, minzoom: 0, maxzoom: 14, bounds: [-1, -2, 3, 4], attribution: '© x' }))
		);
		const out = await inlineSources(styleWith({ v: { type: 'vector', url: 'https://t/tiles.json' } }), {
			fetch: fetchFn,
		});
		const src = out.sources['v'] as Record<string, unknown>;
		expect(src).not.toHaveProperty('url');
		expect(src.tiles).toEqual(['https://t/{z}/{x}/{y}']);
		expect(src.maxzoom).toBe(14);
		expect(src.bounds).toEqual([-1, -2, 3, 4]);
		expect(src.attribution).toBe('© x');
	});

	it('leaves sources without a `url` untouched', async () => {
		const fetchFn = vi.fn(() => Promise.resolve(json({})));
		const inline = { type: 'vector', tiles: ['https://t/{z}/{x}/{y}'] };
		const out = await inlineSources(styleWith({ v: inline }), { fetch: fetchFn });
		expect(out.sources['v']).toStrictEqual(inline);
		expect(fetchFn).not.toHaveBeenCalled();
	});

	// A `pmtiles://` url is not a TileJSON reference: MapLibre reads the archive through a registered
	// protocol, and `fetch` rejects the scheme. It used to take the whole call down with it (#139).
	it('leaves a `pmtiles://` source untouched and still inlines the others', async () => {
		const fetchFn = vi.fn(() => Promise.resolve(json({ tiles: ['https://e/{z}/{x}/{y}'] })));
		const archive = { type: 'vector', url: 'pmtiles://https://example.org/planet.pmtiles' };
		const out = await inlineSources(
			styleWith({ protomaps: archive, elevation: { type: 'raster-dem', url: 'https://e/tiles.json' } }),
			{ fetch: fetchFn }
		);
		expect(out.sources['protomaps']).toStrictEqual(archive);
		expect(fetchFn).toHaveBeenCalledTimes(1);
		expect(fetchFn).toHaveBeenCalledWith('https://e/tiles.json');
		const elevation = out.sources['elevation'] as Record<string, unknown>;
		expect(elevation).not.toHaveProperty('url');
		expect(elevation.tiles).toEqual(['https://e/{z}/{x}/{y}']);
	});

	it('does not mutate the input style', async () => {
		const fetchFn = vi.fn(() => Promise.resolve(json(vectorTJ)));
		const input = styleWith({ v: { type: 'vector', url: 'https://t/tiles.json' } });
		await inlineSources(input, { fetch: fetchFn });
		expect(input.sources['v']).toStrictEqual({ type: 'vector', url: 'https://t/tiles.json' });
	});

	it('declares tileSize only when the TileJSON states tile_size', async () => {
		const withSize = await inlineSources(styleWith({ r: { type: 'raster', url: 'https://r/tiles.json' } }), {
			fetch: vi.fn(() => Promise.resolve(json({ tiles: ['https://r/{z}/{x}/{y}'], tile_size: 512 }))),
		});
		expect(withSize.sources['r'] as Record<string, unknown>).toMatchObject({ tileSize: 512 });

		const without = await inlineSources(styleWith({ r: { type: 'raster', url: 'https://r/tiles.json' } }), {
			fetch: vi.fn(() => Promise.resolve(json({ tiles: ['https://r/{z}/{x}/{y}'] }))),
		});
		expect(without.sources['r'] as Record<string, unknown>).not.toHaveProperty('tileSize');
	});

	it('keeps the vector_layers of a vector source whole', async () => {
		const vector_layers = [
			{ id: 'water', fields: { kind: 'String' } },
			{ id: 'mountain_peaks', fields: { name: 'String' }, minzoom: 10 },
		];
		const out = await inlineSources(styleWith({ v: { type: 'vector', url: 'https://t/tiles.json' } }), {
			fetch: vi.fn(() => Promise.resolve(json({ ...vectorTJ, vector_layers }))),
		});
		expect((out.sources['v'] as Record<string, unknown>).vector_layers).toStrictEqual(vector_layers);
	});

	it.each([
		['vector', vectorTJ],
		['raster', { tiles: ['https://t/{z}/{x}/{y}'] }],
		['raster-dem', { tiles: ['https://t/{z}/{x}/{y}'] }],
	])('keeps the `tms` scheme of a %s tileset, whose rows are flipped', async (type, tj) => {
		const out = await inlineSources(styleWith({ s: { type, url: 'https://t/tiles.json' } }), {
			fetch: vi.fn(() => Promise.resolve(json({ ...tj, scheme: 'tms' }))),
		});
		expect(out.sources['s']).toMatchObject({ scheme: 'tms' });
	});

	it('carries an MLT encoding onto a vector source', async () => {
		const out = await inlineSources(styleWith({ v: { type: 'vector', url: 'https://t/tiles.json' } }), {
			fetch: vi.fn(() => Promise.resolve(json({ ...vectorTJ, tile_format: 'application/vnd.maplibre-tile' }))),
		});
		expect(out.sources['v'] as Record<string, unknown>).toMatchObject({ encoding: 'mlt' });
	});

	it('derives raster-dem encoding from tile_schema, which MapLibre cannot infer', async () => {
		const mapbox = await inlineSources(styleWith({ e: { type: 'raster-dem', url: 'https://e/tiles.json' } }), {
			fetch: vi.fn(() => Promise.resolve(json({ tiles: ['https://e/{z}/{x}/{y}'], tile_schema: 'dem/mapbox' }))),
		});
		expect(mapbox.sources['e'] as Record<string, unknown>).toMatchObject({ encoding: 'mapbox' });

		const terrarium = await inlineSources(styleWith({ e: { type: 'raster-dem', url: 'https://e/tiles.json' } }), {
			fetch: vi.fn(() => Promise.resolve(json({ tiles: ['https://e/{z}/{x}/{y}'], tile_schema: 'dem/terrarium' }))),
		});
		expect(terrarium.sources['e'] as Record<string, unknown>).toMatchObject({ encoding: 'terrarium' });
	});

	// The builders write `terrarium` on every elevation source, so a Terrain-RGB TileJSON passed as a
	// URL would otherwise keep the wrong encoding and decode into wrong elevations.
	it('lets the encoding the TileJSON states win over the source’s', async () => {
		const out = await inlineSources(
			styleWith({ e: { type: 'raster-dem', url: 'https://e/tiles.json', encoding: 'terrarium' } }),
			{ fetch: vi.fn(() => Promise.resolve(json({ tiles: ['https://e/{z}/{x}/{y}'], tile_schema: 'dem/mapbox' }))) }
		);
		expect(out.sources['e'] as Record<string, unknown>).toMatchObject({ encoding: 'mapbox' });
	});

	it('keeps the source’s encoding when the TileJSON states none', async () => {
		const out = await inlineSources(
			styleWith({ e: { type: 'raster-dem', url: 'https://e/tiles.json', encoding: 'mapbox' } }),
			{ fetch: vi.fn(() => Promise.resolve(json({ tiles: ['https://e/{z}/{x}/{y}'] }))) }
		);
		expect(out.sources['e'] as Record<string, unknown>).toMatchObject({ encoding: 'mapbox' });
	});

	it('falls back to terrarium when neither states an encoding', async () => {
		const out = await inlineSources(styleWith({ e: { type: 'raster-dem', url: 'https://e/tiles.json' } }), {
			fetch: vi.fn(() => Promise.resolve(json({ tiles: ['https://e/{z}/{x}/{y}'] }))),
		});
		expect(out.sources['e'] as Record<string, unknown>).toMatchObject({ encoding: 'terrarium' });
	});
});

// A wrong `url` used to inline cleanly and surface only as an empty map, because the fetched
// document was cast, never checked. These are the failures that cast hid.
describe('inlineSources() validation', () => {
	const rasterTJ = { tiles: ['https://t/{z}/{x}/{y}'] };

	it('rejects a vector source whose TileJSON has no vector_layers', async () => {
		await expect(
			inlineSources(styleWith({ v: { type: 'vector', url: 'https://t/tiles.json' } }), {
				fetch: vi.fn(() => Promise.resolve(json(rasterTJ))),
			})
		).rejects.toThrow(/source "v" .*type: "vector".*no `vector_layers`/s);
	});

	it('rejects a raster source whose TileJSON has vector_layers', async () => {
		await expect(
			inlineSources(styleWith({ r: { type: 'raster', url: 'https://t/tiles.json' } }), {
				fetch: vi.fn(() => Promise.resolve(json(vectorTJ))),
			})
		).rejects.toThrow(/source "r" .*type: "raster".*lists `vector_layers`/s);
	});

	it('rejects a raster-dem source whose TileJSON has vector_layers', async () => {
		await expect(
			inlineSources(styleWith({ e: { type: 'raster-dem', url: 'https://t/tiles.json' } }), {
				fetch: vi.fn(() => Promise.resolve(json(vectorTJ))),
			})
		).rejects.toThrow(/type: "raster-dem"/);
	});

	it('rejects a document that is not a TileJSON at all', async () => {
		await expect(
			inlineSources(styleWith({ v: { type: 'vector', url: 'https://t/tiles.json' } }), {
				fetch: vi.fn(() => Promise.resolve(json({}))),
			})
		).rejects.toThrow(/did not return a valid TileJSON — .*spec\.tiles/);
	});

	it('names the offending source and its url', async () => {
		await expect(
			inlineSources(styleWith({ basemap: { type: 'vector', url: 'https://t/wrong.json' } }), {
				fetch: vi.fn(() => Promise.resolve(json(rasterTJ))),
			})
		).rejects.toThrow('inlineSources: source "basemap" (https://t/wrong.json)');
	});

	it('leaves source types it cannot resolve to the shape check alone', async () => {
		const out = await inlineSources(styleWith({ g: { type: 'geojson', url: 'https://t/tiles.json' } }), {
			fetch: vi.fn(() => Promise.resolve(json(vectorTJ))),
		});
		expect(out.sources['g'] as Record<string, unknown>).toMatchObject({ type: 'geojson' });
	});
});

// Upstream TileJSONs quote HTML attributes inconsistently (the satellite source uses single
// quotes, OSM and elevation use double), so a style inlining several sources would show mixed
// markup in one attribution bar. v5 normalised; v6 kept the helper but stopped calling it (F6).
describe('attribution normalisation', () => {
	it('rewrites single-quoted attributes to double', async () => {
		const out = await inlineSources(styleWith({ v: { type: 'vector', url: 'https://t/tiles.json' } }), {
			fetch: vi.fn(() => Promise.resolve(json({ ...vectorTJ, attribution: "<a href='https://x.example/'>X</a>" }))),
		});
		expect((out.sources['v'] as Record<string, unknown>).attribution).toBe('<a href="https://x.example/">X</a>');
	});

	it('collapses whitespace and trims', async () => {
		const out = await inlineSources(styleWith({ v: { type: 'vector', url: 'https://t/tiles.json' } }), {
			fetch: vi.fn(() => Promise.resolve(json({ ...vectorTJ, attribution: '  a \n\t b  ' }))),
		});
		expect((out.sources['v'] as Record<string, unknown>).attribution).toBe('a b');
	});

	it('leaves already-normalised markup untouched', async () => {
		const attribution = '<a href="https://x.example/" target="_blank">&copy; X</a>';
		const out = await inlineSources(styleWith({ v: { type: 'vector', url: 'https://t/tiles.json' } }), {
			fetch: vi.fn(() => Promise.resolve(json({ ...vectorTJ, attribution }))),
		});
		expect((out.sources['v'] as Record<string, unknown>).attribution).toBe(attribution);
	});
});

// Documents the strict public validator rejects, but whose tiles draw fine.
describe('inlineSources() accepts what other tile servers publish', () => {
	const inline = async (extra: object) => {
		const fetchFn = vi.fn(() => Promise.resolve(json({ ...vectorTJ, ...extra })));
		const style = styleWith({ v: { type: 'vector', url: 'https://t/tiles.json' } });
		const out = await inlineSources(style, { fetch: fetchFn });
		return out.sources['v'] as Record<string, unknown>;
	};

	it.each(['2.0.0', '2.2.0', '3.0.1'])('TileJSON %s', async (tilejson) => {
		expect((await inline({ tilejson })).tiles).toEqual(vectorTJ.tiles);
	});

	it('a fractional zoom in `center`', async () => {
		expect((await inline({ center: [13.4, 52.5, 9.5] })).tiles).toEqual(vectorTJ.tiles);
	});

	it('bounds that miss ±180 by a rounding error, which MapLibre clamps', async () => {
		const bounds = [-180.0000001, -85, 180, 85];
		expect((await inline({ bounds })).bounds).toEqual(bounds);
	});

	// MapLibre matches no tile against bounds whose west is greater than their east, so passing them on
	// would draw an empty map.
	it('bounds that cross the antimeridian, which it leaves out', async () => {
		const source = await inline({ bounds: [170, -50, -170, -30] });
		expect(source.tiles).toEqual(vectorTJ.tiles);
		expect(source).not.toHaveProperty('bounds');
	});

	it.each([
		['tiles', { tiles: [] }],
		['attribution', { attribution: 1 }],
		['bounds', { bounds: [1, 2, 3] }],
		['minzoom', { minzoom: 1.5 }],
		['maxzoom', { maxzoom: -1 }],
		['minzoom', { minzoom: 9, maxzoom: 2 }],
		['scheme', { scheme: 'zxy' }],
		['vector_layers', { vector_layers: [null] }],
	])('but still rejects a broken `%s`: %j', async (field, extra) => {
		await expect(inline(extra)).rejects.toThrow(`spec.${field}`);
	});
});
