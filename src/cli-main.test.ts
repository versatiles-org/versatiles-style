import { describe, expect, it } from 'vitest';
import { osm, satellite, type OsmOptions } from './index.js';
import { runCli, USAGE, type CliIO } from './cli-main.js';

async function invoke(argv: readonly string[], fetch?: CliIO['fetch']) {
	let stdout = '';
	let stderr = '';
	const code = await runCli(argv, {
		stdout: (text) => {
			stdout += text;
		},
		stderr: (text) => {
			stderr += text;
		},
		fetch,
	});
	return { code, stdout, stderr };
}

describe('versatiles-style CLI', () => {
	it('writes an osm style built from JSON options to stdout', async () => {
		const options: OsmOptions = { theme: 'natural', text: { language: 'de' } };
		const { code, stdout, stderr } = await invoke(['osm', JSON.stringify(options)]);

		expect(code).toBe(0);
		expect(stderr).toBe('');
		expect(stdout.endsWith('\n')).toBe(true);
		expect(JSON.parse(stdout)).toStrictEqual(JSON.parse(JSON.stringify(osm(options))));
	});

	it('writes a satellite style when options are omitted', async () => {
		const { code, stdout, stderr } = await invoke(['satellite']);

		expect(code).toBe(0);
		expect(stderr).toBe('');
		expect(JSON.parse(stdout)).toStrictEqual(JSON.parse(JSON.stringify(satellite())));
	});

	it('accepts flags after the positional arguments and stops at --', async () => {
		const { code, stdout } = await invoke(['--', 'osm', '{"theme":"gray"}']);

		expect(code).toBe(0);
		expect(JSON.parse(stdout)).toStrictEqual(JSON.parse(JSON.stringify(osm({ theme: 'gray' }))));
	});

	it('inlines sources when --inline is passed', async () => {
		const requested: string[] = [];
		const fetch: CliIO['fetch'] = (input) => {
			const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
			requested.push(url);
			return Promise.resolve(
				new Response(
					JSON.stringify({
						tilejson: '3.0.0',
						tiles: ['{z}/{x}/{y}'],
						minzoom: 0,
						maxzoom: 14,
						vector_layers: [{ id: 'water_polygons', fields: {} }],
					}),
					{ status: 200, headers: { 'content-type': 'application/json' } }
				)
			);
		};

		const { code, stdout, stderr } = await invoke(
			['osm', '{"urls":{"base":"https://maps.example.org"}}', '--inline'],
			fetch
		);

		expect(code).toBe(0);
		expect(stderr).toBe('');
		expect(requested).toEqual(['https://maps.example.org/tiles/osm-vector/tiles.json']);
		const source = JSON.parse(stdout).sources['versatiles-shortbread'];
		expect(source.url).toBeUndefined();
		expect(source.tiles).toEqual(['https://maps.example.org/tiles/osm-vector/{z}/{x}/{y}']);
	});

	it('reports an inline fetch failure on stderr and exits non-zero', async () => {
		const fetch: CliIO['fetch'] = () => Promise.reject(new Error('network down'));
		const { code, stdout, stderr } = await invoke(['--inline', 'osm', '{}'], fetch);

		expect(code).toBe(1);
		expect(stdout).toBe('');
		expect(stderr).toContain('versatiles-style: network down');
	});

	it('prints help on stdout', async () => {
		for (const flag of ['--help', '-h']) {
			const { code, stdout, stderr } = await invoke([flag]);
			expect(code).toBe(0);
			expect(stdout).toBe(USAGE);
			expect(stderr).toBe('');
		}
	});

	it.each([
		[[], 'missing builder name', true],
		[['nope', '{}'], 'unknown builder: nope', true],
		[['osm', '{'], 'invalid options JSON', true],
		[['osm', '[]'], 'options must be a JSON object', true],
		[['osm', 'null'], 'options must be a JSON object', true],
		[['--wat', 'osm'], 'unknown option: --wat', true],
		[['osm', '{}', 'extra'], 'unexpected argument: extra', true],
		[['osm', '{"textScale":2}'], 'textScale', false],
	] as const)('reports %j as an error', async (argv, message, showUsage) => {
		const { code, stdout, stderr } = await invoke(argv);
		expect(code).toBe(1);
		expect(stdout).toBe('');
		expect(stderr).toContain(message);
		expect(stderr.includes('Usage: versatiles-style')).toBe(showUsage);
		expect(stderr).not.toContain('    at ');
	});
});
