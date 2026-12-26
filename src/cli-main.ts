import { inlineSources, osm, satellite } from './index.js';
import type { FetchLike, OsmOptions, SatelliteOptions } from './index.js';

export const USAGE = [
	'Usage: versatiles-style [--inline] <osm|satellite> [options-json]',
	'',
	'Build one MapLibre style and write it to stdout as JSON.',
	'',
	'Options:',
	'  --inline   Download TileJSON sources and inline them into the style',
	'  --help     Show this help',
	'',
].join('\n');

export interface CliIO {
	stdout: (text: string) => void;
	stderr: (text: string) => void;
	fetch?: FetchLike;
}

class CliError extends Error {}

type ParsedArguments =
	{ help: true } | { help: false; inline: boolean; builder: 'osm' | 'satellite'; options: Record<string, unknown> };

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

function parseArguments(argv: readonly string[]): ParsedArguments {
	let inline = false;
	let help = false;
	let flagsEnded = false;
	const positional: string[] = [];

	for (const arg of argv) {
		if (!flagsEnded && arg === '--') {
			flagsEnded = true;
			continue;
		}
		if (!flagsEnded && arg === '--inline') {
			inline = true;
			continue;
		}
		if (!flagsEnded && (arg === '--help' || arg === '-h')) {
			help = true;
			continue;
		}
		if (!flagsEnded && arg.startsWith('-') && arg !== '-') {
			throw new CliError(`unknown option: ${arg}`);
		}
		positional.push(arg);
	}

	if (help) return { help: true };

	const [builder, optionsText, ...extra] = positional;
	if (!builder) throw new CliError('missing builder name');
	if (extra.length > 0) throw new CliError(`unexpected argument: ${extra[0]}`);
	if (builder !== 'osm' && builder !== 'satellite') throw new CliError(`unknown builder: ${builder}`);

	let options: unknown;
	try {
		options = JSON.parse(optionsText ?? '{}');
	} catch (error) {
		throw new CliError(`invalid options JSON: ${errorMessage(error)}`);
	}
	if (typeof options !== 'object' || options === null || Array.isArray(options)) {
		throw new CliError('options must be a JSON object');
	}

	return { help: false, inline, builder, options: options as Record<string, unknown> };
}

export async function runCli(argv: readonly string[], io: CliIO): Promise<number> {
	const { stdout, stderr } = io;

	try {
		const args = parseArguments(argv);
		if (args.help) {
			stdout(USAGE);
			return 0;
		}

		const style =
			args.builder === 'osm' ? osm(args.options as OsmOptions) : satellite(args.options as SatelliteOptions);
		const result = args.inline ? await inlineSources(style, io.fetch ? { fetch: io.fetch } : undefined) : style;
		stdout(`${JSON.stringify(result)}\n`);
		return 0;
	} catch (error) {
		if (error instanceof CliError) {
			stderr(`versatiles-style: ${error.message}\n${USAGE}`);
		} else {
			stderr(`versatiles-style: ${errorMessage(error)}\n`);
		}
		return 1;
	}
}
