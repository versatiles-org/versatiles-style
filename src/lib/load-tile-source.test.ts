import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { cachingFetch, clearTileSourceCache, loadTileSource, resolveTileJSONTiles } from './load-tile-source.js';
import type { TileJSONSpecification } from '../types/index.js';
import type { FetchLike } from '../options/index.js';

export function jsonResponse(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

/**
 * A `fetch` mock for tests that inline a whole style.
 *
 * `inlineSources` rejects a vector source whose TileJSON lists no `vector_layers`, so a mock that
 * answers every URL with one raster-shaped document no longer works on a style that also carries
 * the OSM source: it trips exactly the mismatch that check exists to catch. This answers the OSM
 * URL with a vector document and everything else with a raster one, and takes `overrides` for the
 * one URL a test is actually about (matched by substring).
 */
export function tileJSONFetch(overrides: Record<string, unknown> = {}): FetchLike {
	return vi.fn((input: RequestInfo | URL): Promise<Response> => {
		const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
		const override = Object.entries(overrides).find(([match]) => url.includes(match));
		if (override) return Promise.resolve(jsonResponse(override[1]));
		const tiles = [`${url.replace(/\/[^/]*$/, '')}/{z}/{x}/{y}`];
		const body = url.includes('/osm-vector/') ? { tiles, vector_layers: [{ id: 'water_polygons' }] } : { tiles };
		return Promise.resolve(jsonResponse(body));
	});
}

describe('resolveTileJSONTiles()', () => {
	it('resolves relative tile paths against the base, preserving placeholders', () => {
		const tj = { tiles: ['{z}/{x}/{y}'] } as TileJSONSpecification;
		const out = resolveTileJSONTiles(tj, 'https://cdn.example/tiles/osm-vector/tiles.json');
		expect(out.tiles[0]).toBe('https://cdn.example/tiles/osm-vector/{z}/{x}/{y}');
	});

	it('leaves absolute tile URLs unchanged', () => {
		const tj = { tiles: ['https://other.example/{z}/{x}/{y}'] } as TileJSONSpecification;
		const out = resolveTileJSONTiles(tj, 'https://cdn.example/tiles.json');
		expect(out.tiles[0]).toBe('https://other.example/{z}/{x}/{y}');
	});

	it('does not mutate the input', () => {
		const tj = { tiles: ['{z}/{x}/{y}'] } as TileJSONSpecification;
		resolveTileJSONTiles(tj, 'https://cdn.example/tiles.json');
		expect(tj.tiles[0]).toBe('{z}/{x}/{y}');
	});
});

describe('loadTileSource()', () => {
	it('returns a tile URL', async () => {
		const fetchFn = vi.fn(() => Promise.resolve(jsonResponse({ tiles: ['/tiles/temp/{z}/{x}/{y}'], maxzoom: 12 })));
		const out = await loadTileSource('https://cdn.example/tiles/temp/tiles.json', fetchFn);
		expect(out).toStrictEqual({
			maxzoom: 12,
			tiles: ['https://cdn.example/tiles/temp/{z}/{x}/{y}'],
		});
		expect(fetchFn).toHaveBeenCalled();
	});

	it('fetches a `.json` URL and resolves relative tiles against the document URL', async () => {
		const fetchFn = vi.fn(() => Promise.resolve(jsonResponse({ tiles: ['{z}/{x}/{y}'], maxzoom: 12 })));
		const out = (await loadTileSource(
			'https://cdn.example/tiles/osm-vector/tiles.json',
			fetchFn as unknown as typeof fetch
		)) as TileJSONSpecification;
		expect(fetchFn).toHaveBeenCalledWith('https://cdn.example/tiles/osm-vector/tiles.json');
		expect(out.tiles[0]).toBe('https://cdn.example/tiles/osm-vector/{z}/{x}/{y}');
		expect(out.maxzoom).toBe(12);
	});

	describe('with a relative URL', () => {
		const fetchFn = () => vi.fn(() => Promise.resolve(jsonResponse({ tiles: ['{z}/{x}/{y}'] })));
		afterEach(() => vi.unstubAllGlobals());

		it('resolves the tiles against the default base, and fetches the URL as written', async () => {
			const fetch = fetchFn();
			const out = await loadTileSource('/tiles/osm/tiles.json', fetch);
			expect(out.tiles).toStrictEqual(['https://tiles.versatiles.org/tiles/osm/{z}/{x}/{y}']);
			expect(fetch).toHaveBeenCalledWith('/tiles/osm/tiles.json');
		});

		it('resolves them against the page in a browser, as `fetch` does', async () => {
			vi.stubGlobal('document', { baseURI: 'https://example.org/maps/index.html' });
			const out = await loadTileSource('osm/tiles.json', fetchFn());
			expect(out.tiles).toStrictEqual(['https://example.org/maps/osm/{z}/{x}/{y}']);
		});
	});

	it('downloads a document again after clearTileSourceCache()', async () => {
		clearTileSourceCache();
		let version = 0;
		const spy = vi
			.spyOn(globalThis, 'fetch')
			.mockImplementation(() => Promise.resolve(jsonResponse({ tiles: [`v${++version}/{z}/{x}/{y}`] })));
		const load = async () => (await loadTileSource('https://cdn.example/tiles.json')).tiles[0];
		try {
			expect(await load()).toBe('https://cdn.example/v1/{z}/{x}/{y}');
			expect(await load()).toBe('https://cdn.example/v1/{z}/{x}/{y}');
			clearTileSourceCache();
			expect(await load()).toBe('https://cdn.example/v2/{z}/{x}/{y}');
		} finally {
			spy.mockRestore();
			clearTileSourceCache();
		}
	});

	it('throws when the TileJSON request fails', async () => {
		const fetchFn = vi.fn(() => Promise.resolve(jsonResponse({}, 404)));
		await expect(loadTileSource('https://cdn.example/tiles.json', fetchFn as unknown as typeof fetch)).rejects.toThrow(
			/HTTP 404/
		);
	});

	it('throws when a `.json` source must be loaded but no fetch is available', async () => {
		const original = globalThis.fetch;
		// @ts-expect-error — simulate an environment without fetch
		delete globalThis.fetch;
		try {
			await expect(loadTileSource('https://cdn.example/tiles.json')).rejects.toThrow(/no fetch implementation/);
		} finally {
			globalThis.fetch = original;
		}
	});
});

describe('cachingFetch()', () => {
	let fetchSpy: MockInstance<typeof fetch>;

	beforeEach(() => {
		clearTileSourceCache();
		fetchSpy = vi.spyOn(globalThis, 'fetch');
		fetchSpy.mockClear();
	});

	afterEach(() => {
		clearTileSourceCache();
		vi.restoreAllMocks();
	});

	it('serves repeated GETs of the same URL from the cache (one network call)', async () => {
		fetchSpy.mockImplementation(() => Promise.resolve(jsonResponse({ tiles: ['a'], maxzoom: 5 })));

		const first = await (await cachingFetch('https://cdn.example/tiles.json')).json();
		const second = await (await cachingFetch('https://cdn.example/tiles.json')).json();

		expect(fetchSpy).toHaveBeenCalledTimes(1);
		expect(first).toStrictEqual({ tiles: ['a'], maxzoom: 5 });
		expect(second).toStrictEqual(first);
	});

	it('dedupes concurrent requests for the same URL', async () => {
		fetchSpy.mockImplementation(() => Promise.resolve(jsonResponse({ tiles: ['a'] })));

		await Promise.all([cachingFetch('https://cdn.example/a.json'), cachingFetch('https://cdn.example/a.json')]);

		expect(fetchSpy).toHaveBeenCalledTimes(1);
	});

	it('does not cache failed responses (allows retry)', async () => {
		fetchSpy
			.mockImplementationOnce(() => Promise.resolve(jsonResponse({}, 500)))
			.mockImplementationOnce(() => Promise.resolve(jsonResponse({ tiles: ['ok'] })));

		await expect(cachingFetch('https://cdn.example/flaky.json')).rejects.toThrow(/HTTP 500/);
		const retried = await (await cachingFetch('https://cdn.example/flaky.json')).json();

		expect(fetchSpy).toHaveBeenCalledTimes(2);
		expect(retried).toStrictEqual({ tiles: ['ok'] });
	});

	it('is used as the default and caches across loadTileSource calls', async () => {
		fetchSpy.mockImplementation(() => Promise.resolve(jsonResponse({ tiles: ['{z}/{x}/{y}'], maxzoom: 9 })));

		const url = 'https://cdn.example/tiles/osm-vector/tiles.json';
		const a = await loadTileSource(url);
		const b = await loadTileSource(url);

		expect(fetchSpy).toHaveBeenCalledTimes(1);
		expect(a.tiles[0]).toBe('https://cdn.example/tiles/osm-vector/{z}/{x}/{y}');
		expect(b).toStrictEqual(a);
	});
});

describe('cachingFetch() — cache key by request type', () => {
	let fetchSpy: MockInstance<typeof fetch>;

	beforeEach(() => {
		clearTileSourceCache();
		fetchSpy = vi.spyOn(globalThis, 'fetch');
		fetchSpy.mockClear();
		fetchSpy.mockImplementation(() => Promise.resolve(jsonResponse({ tiles: ['a'] })));
	});

	afterEach(() => {
		clearTileSourceCache();
		vi.restoreAllMocks();
	});

	it('caches a URL-object request by its href', async () => {
		const url = new URL('https://cdn.example/u.json');
		await cachingFetch(url);
		await cachingFetch(new URL('https://cdn.example/u.json'));
		expect(fetchSpy).toHaveBeenCalledTimes(1);
	});

	it('caches a Request-object GET by its url', async () => {
		await cachingFetch(new Request('https://cdn.example/r.json'));
		await cachingFetch(new Request('https://cdn.example/r.json'));
		expect(fetchSpy).toHaveBeenCalledTimes(1);
	});

	it('does not cache non-GET requests (falls straight through)', async () => {
		await cachingFetch('https://cdn.example/p.json', { method: 'POST' });
		await cachingFetch('https://cdn.example/p.json', { method: 'POST' });
		expect(fetchSpy).toHaveBeenCalledTimes(2);
	});

	it('does not cache a non-GET Request object', async () => {
		await cachingFetch(new Request('https://cdn.example/p.json', { method: 'DELETE' }));
		await cachingFetch(new Request('https://cdn.example/p.json', { method: 'DELETE' }));
		expect(fetchSpy).toHaveBeenCalledTimes(2);
	});

	// The key is the URL alone, so a credentialed request must not enter the cache at all: two tenants
	// asking for the same TileJSON with different `Authorization` headers would otherwise share one
	// body for the life of the process — the first tenant's response served to the second.
	describe('requests carrying headers are never cached', () => {
		it('skips the cache for an init-object header, in every accepted shape', async () => {
			await cachingFetch('https://cdn.example/h.json', { headers: { Authorization: 'Bearer a' } });
			await cachingFetch('https://cdn.example/h.json', { headers: { Authorization: 'Bearer b' } });
			await cachingFetch('https://cdn.example/h.json', { headers: [['x-api-key', 'k']] });
			await cachingFetch('https://cdn.example/h.json', { headers: new Headers({ 'x-api-key': 'k' }) });
			expect(fetchSpy).toHaveBeenCalledTimes(4);
		});

		it('skips the cache for a Request object carrying headers', async () => {
			const req = () => new Request('https://cdn.example/r2.json', { headers: { Authorization: 'Bearer a' } });
			await cachingFetch(req());
			await cachingFetch(req());
			expect(fetchSpy).toHaveBeenCalledTimes(2);
		});

		it('never serves a credentialed response to a later plain request', async () => {
			let n = 0;
			fetchSpy.mockImplementation(() => Promise.resolve(jsonResponse({ tiles: [`secret-${++n}`] })));

			await cachingFetch('https://cdn.example/s.json', { headers: { Authorization: 'Bearer a' } });
			const plain = await (await cachingFetch('https://cdn.example/s.json')).json();

			expect(fetchSpy).toHaveBeenCalledTimes(2);
			expect(plain).toStrictEqual({ tiles: ['secret-2'] });
		});

		it('still caches a GET with an empty header set', async () => {
			await cachingFetch('https://cdn.example/e.json', { headers: {} });
			await cachingFetch('https://cdn.example/e.json', { headers: {} });
			expect(fetchSpy).toHaveBeenCalledTimes(1);
		});
	});
});
