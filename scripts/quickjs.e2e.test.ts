import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';
import quickjsNg from '@jitl/quickjs-ng-wasmfile-release-sync';
import { newQuickJSWASMModuleFromVariant, type QuickJSContext } from 'quickjs-emscripten-core';
import { osm } from '../src/index.js';

/**
 * The browser bundle must also run in QuickJS, without any web API except `URL`.
 *
 * `versatiles serve` builds styles on request by running the bundle in an embedded QuickJS, which has
 * the language but no `fetch`, `navigator`, `structuredClone` and so on. The unit tests cannot notice
 * a new one, because Node.js has them all. So this builds the styles in both and compares them.
 */

const BUNDLE = new URL('../release/versatiles-style/versatiles-style.js', import.meta.url);

/**
 * All the server offers in place of `URL`: resolving an address against a base, and `href`. If a
 * change needs more than this, `versatiles/src/server/styles/shim.js` in versatiles-rs needs it first.
 */
const URL_SHIM = `
globalThis.URL = class URL {
	constructor(url, base) {
		url = String(url);
		if (/^[a-z][a-z0-9+.-]*:/i.test(url)) {
			this.href = url;
			return;
		}
		const match = /^([a-z][a-z0-9+.-]*:)(\\/\\/[^/?#]+)([^?#]*)/i.exec(base ?? '');
		if (!match) throw new TypeError('Invalid URL: ' + url);
		const [, scheme, host, path] = match;
		if (url.startsWith('//')) this.href = scheme + url;
		else if (url.startsWith('/')) this.href = scheme + host + url;
		else this.href = scheme + host + (path.replace(/[^/]*$/, '') || '/') + url;
	}
};`;

/** Web APIs that must be missing here, or the comparison would prove nothing about them. */
const WEB_APIS = [
	'AbortController',
	'Intl',
	'TextEncoder',
	'URLSearchParams',
	'atob',
	'console',
	'crypto',
	'document',
	'fetch',
	'location',
	'navigator',
	'setTimeout',
	'structuredClone',
	'window',
];

/** As the server passes it: the TileJSON itself, so that languages and layers are known. */
const TILEJSON = {
	tilejson: '3.0.0',
	tiles: ['https://maps.example.org/tiles/osm-vector/{z}/{x}/{y}'],
	attribution: '© OpenStreetMap contributors',
	minzoom: 0,
	maxzoom: 14,
	vector_layers: [
		{ id: 'place_labels', fields: { kind: 'String', name: 'String', name_de: 'String', name_en: 'String' } },
		{ id: 'streets', fields: { kind: 'String' } },
		{ id: 'water_polygons', fields: { kind: 'String' } },
	],
};

const urls = { base: 'https://maps.example.org', osm: TILEJSON };
const text = { language: 'de' };

const CASES: [name: string, builder: 'osm' | 'satellite', options: object][] = [
	...osm.palettes.map((theme): [string, 'osm', object] => [`osm, ${theme}`, 'osm', { theme, text, urls }]),
	['osm with addresses only', 'osm', { urls: { base: 'https://maps.example.org/map/' } }],
	['satellite', 'satellite', { osmOverlay: { text }, urls }],
	['satellite with addresses only', 'satellite', { urls: { base: 'https://maps.example.org/map/' } }],
];

const buildCall = (builder: string, options: object): string =>
	`JSON.stringify(VersaTilesStyle.${builder}(${JSON.stringify(options)}))`;

describe.skipIf(!existsSync(BUNDLE))('the browser bundle in QuickJS', () => {
	const node = vm.createContext({ URL });
	let quickjs: QuickJSContext;

	/** Evaluates `code` in QuickJS. An exception in there is thrown here, with its message. */
	function evaluate(code: string): unknown {
		const result = quickjs.evalCode(code);
		// not `unwrapResult`: it leaks the exception, and QuickJS then aborts the process on `dispose`
		const handle = result.error ?? result.value;
		const value: unknown = quickjs.dump(handle);
		handle.dispose();
		if (result.error) {
			const { name, message } = value as Error;
			throw new Error(`QuickJS: ${name}: ${message}`);
		}
		return value;
	}

	beforeAll(async () => {
		const code = readFileSync(BUNDLE, 'utf8');
		vm.runInContext(code, node);
		quickjs = (await newQuickJSWASMModuleFromVariant(quickjsNg)).newContext();
		evaluate(URL_SHIM);
		evaluate(code);
	});

	afterAll(() => quickjs?.dispose());

	it.each(WEB_APIS)('has no %s there, so using it fails', (name) => {
		expect(evaluate(`typeof globalThis.${name}`)).toBe('undefined');
	});

	it.each(CASES)('builds the same style as Node.js: %s', (_name, builder, options) => {
		const style = evaluate(buildCall(builder, options)) as string;
		expect(JSON.parse(style).layers.length).toBeGreaterThan(20);
		// compared as text, because the server hands out exactly this
		expect(style).toBe(vm.runInContext(buildCall(builder, options), node));
	});
});
