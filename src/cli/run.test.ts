import { describe, expect, it } from 'vitest';
import { osm, satellite } from '../api/index.js';
import { inlineSources } from '../lib/index.js';
import { PALETTES } from '../themes/index.js';
import { helpText } from './help.js';
import { run } from './run.js';

const BASE = 'https://maps.example.org';

const OSM = {
	tilejson: '3.0.0',
	tiles: ['/tiles/osm-vector/{z}/{x}/{y}'],
	maxzoom: 14,
	attribution: 'OSM',
	tile_format: 'application/vnd.maplibre-tile',
	vector_layers: [{ id: 'place_labels', fields: { name: 'String', name_zh: 'String' } }],
};
const ELEVATION = {
	tilejson: '3.0.0',
	tiles: ['{z}/{x}/{y}'],
	tile_schema: 'dem/mapbox',
	tile_size: 256,
};
const FILES: Record<string, string> = {
	'osm.json': JSON.stringify(OSM),
	'elevation.json': JSON.stringify(ELEVATION),
	'a=b.json': JSON.stringify(OSM),
	'broken.json': '{',
	'list.json': '[]',
	'no-tiles.json': '{"tilejson":"3.0.0"}',
};

function cli(...args: string[]) {
	let stdout = '';
	let stderr = '';
	const code = run(args, {
		stdout: (text) => (stdout += text),
		stderr: (text) => (stderr += text),
		readFile: (path) => {
			if (!Object.hasOwn(FILES, path)) throw new Error('no such file');
			return FILES[path];
		},
	});
	return { code, stdout, stderr };
}

/** The style a call writes, after checking that it succeeded. */
function styleOf(...args: string[]): unknown {
	const { code, stdout, stderr } = cli(...args);
	expect(code, stderr).toBe(0);
	expect(stdout.endsWith('}\n')).toBe(true);
	return JSON.parse(stdout);
}

const plain = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

describe('help', () => {
	it('goes to stderr with exit code 1 without arguments, so it never ends up in a style file', () => {
		expect(cli()).toStrictEqual({ code: 1, stdout: '', stderr: helpText() });
	});

	it('goes to stdout with --help, whatever else is given', () => {
		const expected = { code: 0, stdout: helpText(), stderr: '' };
		expect(cli('--help')).toStrictEqual(expected);
		expect(cli('-h')).toStrictEqual(expected);
		expect(cli('nonsense', '--help')).toStrictEqual(expected);
	});

	it('names every theme, and says of each whether it has a dark one', () => {
		const text = helpText();
		const styles = text.slice(text.indexOf('Styles:'), text.indexOf('Options:'));
		const paired = styles.split('\n').filter((line) => line.includes('<name>-dark'));
		for (const name of PALETTES.filter((palette) => !palette.endsWith('-dark'))) {
			const word = new RegExp(`(^|[ ,])${name}(,| |$)`, 'm');
			expect(styles, name).toMatch(word);
			const hasDark = (PALETTES as readonly string[]).includes(`${name}-dark`);
			expect(
				paired.some((line) => word.test(line)),
				name
			).toBe(hasDark);
		}
	});

	it('fits into a terminal', () => {
		for (const line of helpText().split('\n')) expect(line.length, line).toBeLessThanOrEqual(90);
	});
});

describe('the style', () => {
	it.each([...PALETTES])('%s is that of osm()', (theme) => {
		expect(styleOf(theme)).toStrictEqual(plain(osm({ theme })));
	});

	it('satellite is that of satellite()', () => {
		expect(styleOf('satellite')).toStrictEqual(plain(satellite()));
	});

	it('takes --language and --base', () => {
		expect(styleOf('gray', '--language', 'de', '--base', BASE)).toStrictEqual(
			plain(osm({ theme: 'gray', text: { language: 'de' }, urls: { base: BASE } }))
		);
		expect(styleOf('satellite', '--language', 'de', '--base', BASE)).toStrictEqual(
			plain(satellite({ osmOverlay: { text: { language: 'de' } }, urls: { base: BASE } }))
		);
	});

	it('takes any other option as JSON, and lets the name and the shortcuts win', () => {
		const options = {
			theme: 'toner',
			layers: { labels: false },
			text: { language: 'fr', scale: 2 },
			urls: { base: 'https://other.example.org', sprite: 'https://example.org/sprite' },
		};
		expect(styleOf('gray', '--options', JSON.stringify(options), '--language', 'de', '--base', BASE)).toStrictEqual(
			plain(
				osm({
					theme: 'gray',
					layers: { labels: false },
					text: { language: 'de', scale: 2 },
					urls: { base: BASE, sprite: 'https://example.org/sprite' },
				})
			)
		);
	});

	it('adds the language to the overlay options of satellite', () => {
		const overlay = (osmOverlay: unknown) => ['--options', JSON.stringify({ osmOverlay })];
		expect(styleOf('satellite', '--language', 'de', ...overlay({ theme: 'toner', text: { scale: 2 } }))).toStrictEqual(
			plain(satellite({ osmOverlay: { theme: 'toner', text: { scale: 2, language: 'de' } } }))
		);
		expect(styleOf('satellite', '--language', 'de', ...overlay(true))).toStrictEqual(
			plain(satellite({ osmOverlay: { text: { language: 'de' } } }))
		);
	});
});

describe('--tilejson', () => {
	const terrain = { features: { terrain: true, hillshade: true } };

	it('includes the documents as inlineSources does', async () => {
		const documents: Record<string, unknown> = {
			[`${BASE}/tiles/osm-vector/tiles.json`]: OSM,
			[`${BASE}/tiles/elevation-raster/tiles.json`]: ELEVATION,
		};
		const expected = await inlineSources(osm({ theme: 'gray', urls: { base: BASE }, ...terrain }), {
			fetch: (url) => Promise.resolve(new Response(JSON.stringify(documents[String(url)]))),
		});
		const args = ['gray', '--base', BASE, '--options', JSON.stringify(terrain)];
		expect(styleOf(...args, '--tilejson', 'osm=osm.json', '--tilejson', 'elevation=elevation.json')).toStrictEqual(
			plain(expected)
		);
	});

	it('resolves tile URLs against the address in the options, if there is one', () => {
		const options = JSON.stringify({ urls: { osm: 'https://cdn.example.org/a/tiles.json' } });
		const style = JSON.stringify(styleOf('gray', '--base', BASE, '--options', options, '--tilejson', 'osm=osm.json'));
		expect(style).toContain('"https://cdn.example.org/tiles/osm-vector/{z}/{x}/{y}"');
	});

	it('matches the language to the one in the tiles', () => {
		const args = ['--language', 'zh-TW', '--tilejson', 'osm=osm.json'];
		for (const name of ['gray', 'satellite']) {
			const style = JSON.stringify(styleOf(name, ...args));
			expect(style).toContain('"name_zh"');
			expect(style).not.toContain('"name_zh-Hant"');
		}
	});

	it('accepts a file name with "="', () => {
		expect(cli('gray', '--tilejson', 'osm=a=b.json').code).toBe(0);
	});

	it('warns on stderr about sources that are only a link, once for each, until they are included', () => {
		const args = ['gray', '--base', BASE, '--options', JSON.stringify(terrain)];
		const links = (stderr: string) => stderr.split('\n').filter((line) => line.startsWith('  '));
		expect(links(cli(...args).stderr)).toStrictEqual([
			`  ${BASE}/tiles/osm-vector/tiles.json  ->  --tilejson osm=<file>`,
			`  ${BASE}/tiles/elevation-raster/tiles.json  ->  --tilejson elevation=<file>`,
		]);
		args.push('--tilejson', 'osm=osm.json');
		expect(links(cli(...args).stderr)).toHaveLength(1);
		args.push('--tilejson', 'elevation=elevation.json');
		expect(cli(...args).stderr).toBe('');
	});
});

describe('errors', () => {
	it.each([
		['an unknown style', ['colourful'], 'Unknown style "colourful". Did you mean "colorful"?'],
		['a v5 name', ['eclipse'], 'Unknown style "eclipse". Did you mean "colorful-dark"?'],
		['a name like no other', ['something-else'], 'Unknown style "something-else".\n'],
		['a missing style', ['--language', 'de'], 'The name of a style is missing.'],
		['a second style', ['gray', 'toner'], 'Unexpected argument "toner".'],
		['an unknown flag', ['gray', '--lang', 'de'], "Unknown option '--lang'\n"],
		['a flag without a value', ['gray', '--language'], "Option '--language <value>' argument missing\n"],
		['an empty language', ['gray', '--language', ''], '--language is empty.'],
		['a base without a scheme', ['gray', '--base', 'maps.example.org'], '--base must be a full address'],
		['a base with only a port', ['gray', '--base', 'localhost:8080'], '--base must be a full address'],
		['invalid JSON', ['gray', '--options', '{a}'], '--options is not valid JSON'],
		['JSON that is no object', ['gray', '--options', '[]'], '--options must be a JSON object.'],
		['an unknown option', ['gray', '--options', '{"layer":{}}'], 'unknown option "layer"'],
		['a wrong group', ['gray', '--options', '{"text":"de"}', '--language', 'de'], '"text" must be an object.'],
		[
			'a language without labels',
			['satellite', '--options', '{"osmOverlay":false}', '--language', 'de'],
			'--language needs labels',
		],
		['a TileJSON without a name', ['gray', '--tilejson', 'osm.json'], '--tilejson needs a name and a file'],
		['an unknown source', ['gray', '--tilejson', 'satellite=osm.json'], '"gray" has no source "satellite"'],
		['a missing file', ['gray', '--tilejson', 'osm=missing.json'], 'Cannot read "missing.json": no such file'],
		['a broken file', ['gray', '--tilejson', 'osm=broken.json'], '"broken.json" is not valid JSON'],
		['a file with a list', ['gray', '--tilejson', 'osm=list.json'], '"list.json" must be a JSON object.'],
		['a file without tiles', ['gray', '--tilejson', 'osm=no-tiles.json'], '"no-tiles.json" is not a valid TileJSON'],
		[
			'the wrong kind of tiles',
			['gray', '--tilejson', 'osm=elevation.json'],
			'"elevation.json" describes raster tiles, but "osm" needs vector tiles.',
		],
	])('reports %s, and writes no style', (_, args, message) => {
		const { code, stdout, stderr } = cli(...args);
		expect(code).toBe(1);
		expect(stdout).toBe('');
		expect(stderr).toContain(message);
		expect(stderr).toContain('versatiles-style --help');
	});
});
