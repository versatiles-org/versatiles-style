import { parseArgs } from 'node:util';
import { osm, satellite } from '../api/index.js';
import { resolveTileJSONTiles } from '../lib/index.js';
import { V5_STYLE_THEMES, type OsmOptions, type SatelliteOptions } from '../options/index.js';
import { PALETTES } from '../themes/index.js';
import { assertUsableTileJSON } from '../types/index.js';
import type { StyleSpecification, TileJSONSpecification } from '../types/index.js';
import { helpText } from './help.js';

/** What the command needs from its process, so that tests can run it without one. */
export type CliIO = {
	stdout: (text: string) => void;
	stderr: (text: string) => void;
	readFile: (path: string) => string;
};

type JsonObject = Record<string, unknown>;

const SATELLITE = 'satellite';
const STYLES: readonly string[] = [...PALETTES, SATELLITE];

/** The names `--tilejson` takes: the tile sources in `urls`, and whether their tiles are vector tiles. */
const OSM_SOURCES = { osm: true, landcover: true, contours: true, bathymetry: true, elevation: false };
const SATELLITE_SOURCES = { satellite: false, osm: true, contours: true, elevation: false };

/** Run the command. Returns its exit code. */
export function run(args: string[], io: CliIO): number {
	if (args.length === 0) {
		// Not to stdout, and not with exit code 0: `versatiles-style > style.json` would save this as a style.
		io.stderr(helpText());
		return 1;
	}
	try {
		const { values, positionals } = parse(args);
		if (values.help) {
			io.stdout(helpText());
			return 0;
		}
		const { style, warning } = build(positionals, values, io);
		if (warning) io.stderr(warning);
		io.stdout(JSON.stringify(style) + '\n');
		return 0;
	} catch (error) {
		io.stderr(`Error: ${messageOf(error)}\nRun "versatiles-style --help" for all styles and options.\n`);
		return 1;
	}
}

type Flags = ReturnType<typeof parse>['values'];

function parse(args: string[]) {
	try {
		return parseArgs({
			args,
			allowPositionals: true,
			options: {
				language: { type: 'string' },
				base: { type: 'string' },
				tilejson: { type: 'string', multiple: true },
				options: { type: 'string' },
				help: { type: 'boolean', short: 'h' },
			},
		});
	} catch (error) {
		// Node adds a hint about arguments that start with a dash, which no style does.
		throw new Error(messageOf(error).split(/\.\s/)[0], { cause: error });
	}
}

function build(names: string[], flags: Flags, io: CliIO): { style: StyleSpecification; warning?: string } {
	const [name, extra] = names;
	if (name === undefined) throw new Error('The name of a style is missing.');
	if (!STYLES.includes(name)) throw new Error(unknownStyle(name));
	if (extra !== undefined) throw new Error(`Unexpected argument "${extra}". Only one style can be written at a time.`);
	if (flags.language === '') throw new Error('--language is empty.');
	if (flags.base !== undefined) assertBase(flags.base);

	const options = flags.options === undefined ? {} : parseObject(flags.options, '--options');
	const urls = child(options, 'urls');
	if (flags.base !== undefined) urls.base = flags.base;

	const isSatellite = name === SATELLITE;
	const merged: JsonObject = { ...options, urls };
	if (!isSatellite) merged.theme = name;
	if (flags.language !== undefined) {
		if (isSatellite) {
			if (options.osmOverlay === false)
				throw new Error('--language needs labels, but --options turns off "osmOverlay".');
			const overlay = child(options, 'osmOverlay');
			merged.osmOverlay = { ...overlay, text: { ...child(overlay, 'text'), language: flags.language } };
		} else {
			merged.text = { ...child(options, 'text'), language: flags.language };
		}
	}

	// The addresses the TileJSONs have on the server. This also reports every mistake in the options, before
	// any file is read.
	const addresses = (
		isSatellite ? satellite.resolveOptions(merged as SatelliteOptions) : osm.resolveOptions(merged as OsmOptions)
	).urls as JsonObject;

	const sources: Record<string, boolean> = isSatellite ? SATELLITE_SOURCES : OSM_SOURCES;
	for (const value of flags.tilejson ?? []) {
		const [, source, file] = /^([^=]*)=(.+)$/s.exec(value) ?? [];
		if (!file) throw new Error(`--tilejson needs a name and a file, such as osm=osm.json, not "${value}".`);
		if (!Object.hasOwn(sources, source)) {
			throw new Error(`--tilejson: "${name}" has no source "${source}". It has: ${Object.keys(sources).join(', ')}.`);
		}
		const tileJSON = readTileJSON(file, sources[source], source, io);
		const address = addresses[source];
		urls[source] = typeof address === 'string' ? resolveTileJSONTiles(tileJSON, address) : tileJSON;
	}

	const style = isSatellite ? satellite(merged as SatelliteOptions) : osm(merged as OsmOptions);
	return { style, warning: linkWarning(style, addresses) };
}

function readTileJSON(file: string, wantsVector: boolean, source: string, io: CliIO): TileJSONSpecification {
	let text: string;
	try {
		text = io.readFile(file);
	} catch (error) {
		throw new Error(`Cannot read "${file}": ${messageOf(error)}`, { cause: error });
	}
	const tileJSON = parseObject(text, `"${file}"`);
	try {
		assertUsableTileJSON(tileJSON);
	} catch (error) {
		throw new Error(`"${file}" is not a valid TileJSON: ${messageOf(error)}`, { cause: error });
	}
	const kind = (vector: boolean) => (vector ? 'vector' : 'raster');
	const isVector = Array.isArray(tileJSON.vector_layers);
	if (isVector !== wantsVector) {
		throw new Error(`"${file}" describes ${kind(isVector)} tiles, but "${source}" needs ${kind(wantsVector)} tiles.`);
	}
	return tileJSON as unknown as TileJSONSpecification;
}

/**
 * A source that is only the address of a TileJSON works in MapLibre only if that document lists absolute
 * tile URLs, and those of VersaTiles servers don't. The command never downloads anything, so it can't tell.
 */
function linkWarning(style: StyleSpecification, addresses: JsonObject): string | undefined {
	const links = new Set(
		Object.values(style.sources).flatMap((source) =>
			'url' in source && typeof source.url === 'string' && /^https?:/i.test(source.url) ? [source.url] : []
		)
	);
	if (links.size === 0) return undefined;
	const lines = [...links].map((url) => {
		const source = Object.keys(addresses).find((key) => addresses[key] === url);
		return source === undefined ? `  ${url}` : `  ${url}  ->  --tilejson ${source}=<file>`;
	});
	return [
		'Warning: The style only links to these TileJSONs. If they list relative tile URLs, as those of',
		'VersaTiles servers do, MapLibre shows an empty map. Download and include them:',
		...lines,
		'',
	].join('\n');
}

function assertBase(base: string): void {
	let protocol: string | undefined;
	try {
		({ protocol } = new URL(base));
	} catch {
		// reported below
	}
	if (protocol !== 'https:' && protocol !== 'http:') {
		throw new Error(`--base must be a full address, such as https://maps.example.org, not "${base}".`);
	}
}

function unknownStyle(name: string): string {
	const v5 = Object.hasOwn(V5_STYLE_THEMES, name) ? V5_STYLE_THEMES[name as keyof typeof V5_STYLE_THEMES] : undefined;
	const suggestion = v5 ?? closest(name, STYLES);
	return `Unknown style "${name}".` + (suggestion === undefined ? '' : ` Did you mean "${suggestion}"?`);
}

/** The candidate with the fewest typos in `name`, if it has at most one per three letters. */
function closest(name: string, candidates: readonly string[]): string | undefined {
	const ranked = candidates
		.map((candidate) => ({ candidate, distance: editDistance(name.toLowerCase(), candidate) }))
		.sort((a, b) => a.distance - b.distance);
	return ranked[0].distance <= Math.ceil(name.length / 3) ? ranked[0].candidate : undefined;
}

/** How many letters have to be added, removed or replaced to turn `a` into `b`. */
function editDistance(a: string, b: string): number {
	let row = Array.from({ length: b.length + 1 }, (_, j) => j);
	for (let i = 1; i <= a.length; i++) {
		const next = [i];
		for (let j = 1; j <= b.length; j++) {
			next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
		}
		row = next;
	}
	return row[b.length];
}

function isObject(value: unknown): value is JsonObject {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseObject(text: string, where: string): JsonObject {
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch (error) {
		throw new Error(`${where} is not valid JSON: ${messageOf(error)}`, { cause: error });
	}
	if (!isObject(value)) throw new Error(`${where} must be a JSON object.`);
	return value;
}

/** A copy of the object at `key`, to add a shortcut to; empty if there is none. */
function child(parent: JsonObject, key: string): JsonObject {
	const value = parent[key];
	if (value === undefined || (key === 'osmOverlay' && value === true)) return {};
	if (!isObject(value)) throw new Error(`--options: "${key}" must be an object.`);
	return { ...value };
}

function messageOf(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
