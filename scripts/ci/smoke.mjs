// Does the *published package* run on the Node version `engines` claims to support?
//
// Plain `.mjs`, run with bare `node` against an installed tarball — no tsx, no vitest, no devDeps of
// any kind. That is the point: the dev toolchain needs Node 22.12+ (vitest's own floor), so the unit
// suite can never answer this question. `engines: { node: '>=20' }` is a promise to consumers about
// `dist/`, and this is the only thing that checks it.
//
// Imports all four published subpaths through the package name, so the `exports` map is exercised the
// way a consumer exercises it rather than by path.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';

import { osm, satellite, guessSchema, guessStyle, inlineSources, Color } from '@versatiles/style';
import { omt } from '@versatiles/style/omt';
import { protomaps } from '@versatiles/style/protomaps';
import { guessOptions, deriveOptions } from '@versatiles/style/migrate';

// Prove we are testing an *installed* copy before testing anything about it.
//
// Node resolves a bare import from the importing file's own directory upward, and a package can
// self-reference by its own name once it has an `exports` map. Run this file from inside the repo and
// `@versatiles/style` resolves to the repo's own `dist/` — every check below then passes while
// testing the working tree instead of the tarball, which is exactly the failure this job exists to
// rule out. So the script must be copied next to the install; this refuses to run if it was not.
const require = createRequire(import.meta.url);
const resolved = require.resolve('@versatiles/style');
if (!resolved.includes('node_modules')) {
	console.error(
		`✗ resolved @versatiles/style to ${resolved}\n` +
			'  That is not an installed copy. Copy this script into the directory where the packed\n' +
			'  tarball was installed and run it from there.'
	);
	process.exit(1);
}
console.log(`testing ${resolved}\n`);

const packagePath = require.resolve('@versatiles/style/package.json');
const packageJson = JSON.parse(readFileSync(packagePath, 'utf8'));
const cliPath = resolve(dirname(packagePath), packageJson.bin?.['versatiles-style'] ?? '');
const binPath = join(
	dirname(packagePath),
	'..',
	'..',
	'.bin',
	process.platform === 'win32' ? 'versatiles-style.cmd' : 'versatiles-style'
);
const runCli = (args) =>
	execFileSync(process.execPath, [cliPath, ...args], {
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'pipe'],
	});

const checks = [
	['osm() builds a full style', () => osm({ theme: 'colorful' }).layers.length > 100],
	['satellite() builds a style', () => satellite().layers.length > 0],
	['omt() builds a full style', () => omt().layers.length > 100],
	[
		'protomaps() builds a full style',
		() => protomaps({ urls: { protomaps: 'pmtiles://https://example.org/x.pmtiles' } }).layers.length > 100,
	],
	[
		'protomaps() demands its archive',
		() => {
			try {
				protomaps();
				return false;
			} catch (e) {
				return /urls\.protomaps is required/.test(e.message);
			}
		},
	],
	[
		'guessSchema() recognises Shortbread',
		() => guessSchema({ tiles: [], vector_layers: [{ id: 'water_polygons' }, { id: 'streets' }] }).type === 'vector',
	],
	['guessStyle() is async', () => guessStyle('https://example.org/t.json') instanceof Promise],
	['migrate subpath resolves', () => typeof guessOptions === 'function' && typeof deriveOptions === 'function'],
	['inlineSources is exported', () => typeof inlineSources === 'function'],
	['Color parses and serialises', () => Color.parse('#f00').asString() === 'rgb(255,0,0)'],
	[
		'unknown options throw',
		() => {
			try {
				osm({ textScale: 2 });
				return false;
			} catch (e) {
				return /textScale/.test(e.message);
			}
		},
	],
	[
		'CLI bin is installed and points at dist/cli.js',
		() => packageJson.bin?.['versatiles-style'] === './dist/cli.js' && existsSync(cliPath) && existsSync(binPath),
	],
	[
		'CLI writes an osm style',
		() => {
			const style = JSON.parse(runCli(['osm', '{"theme":"gray"}']));
			return style.version === 8 && style.layers.length > 100;
		},
	],
	[
		'CLI rejects an unknown builder with a non-zero exit',
		() => {
			try {
				runCli(['nope', '{}']);
				return false;
			} catch (e) {
				return e.status !== 0 && String(e.stderr).includes('unknown builder: nope');
			}
		},
	],
];

let failed = 0;
for (const [name, check] of checks) {
	let ok = false;
	let detail = '';
	try {
		ok = check() === true;
	} catch (e) {
		detail = ` — ${e.message}`;
	}
	if (!ok) failed++;
	console.log(`${ok ? '✓' : '✗'} ${name}${detail}`);
}

console.log(`\n${checks.length - failed}/${checks.length} passed on node ${process.version}`);
process.exit(failed === 0 ? 0 : 1);
