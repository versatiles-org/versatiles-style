import { describe, expect, it } from 'vitest';
import { osm, satellite } from '../../index.js';
import { omt } from '../../omt/index.js';
import { protomaps } from '../../protomaps/index.js';
import { FOLLOWS, getPaletteColors, PALETTES } from '../../themes/index.js';
import { colorOptionsKeys, resolveColors, type ColorsOptions } from './colors.js';

type Key = keyof ColorsOptions;
const PAIRS = Object.entries(FOLLOWS) as [Key, Key][];
const PM_URL = 'https://tiles.example.com/protomaps.json';

describe('colour keys that follow another one', () => {
	it.each(PAIRS)('%s comes after %s, so that it can take its colour', (key, followed) => {
		expect(colorOptionsKeys.indexOf(followed)).toBeGreaterThanOrEqual(0);
		expect(colorOptionsKeys.indexOf(key)).toBeGreaterThan(colorOptionsKeys.indexOf(followed));
	});

	it.each(PAIRS.filter(([key]) => !key.startsWith('path')))('%s takes the colour set for %s', (key, followed) => {
		// `classic` has a secondary colour of its own, which would no longer go with the new trunk colour
		for (const theme of ['colorful', 'gray-dark', 'classic'] as const) {
			expect(resolveColors(theme, { [followed]: '#112233' })[key], theme).toBe('#112233');
		}
	});

	it('draws paths a little stronger than the colour they follow', () => {
		expect(resolveColors('colorful', { transitFoot: '#646464', transitCycle: '#C8C8C8' })).toMatchObject({
			pathFoot: '#555555',
			pathCycle: '#AAAAAA',
		});
		expect(resolveColors('colorful-dark', { transitFoot: '#646464' }).pathFoot).toBe('#7B7B7B');
	});

	it.each(PAIRS)('%s keeps its own colour, whatever %s is', (key, followed) => {
		const colors = resolveColors('colorful', { [key]: '#445566', [followed]: '#112233' });
		expect(colors[key]).toBe('#445566');
		expect(resolveColors('colorful', { [key]: '#445566' })[followed]).toBe(getPaletteColors('colorful')[followed]);
	});

	it('leaves a theme as it is when the followed colour is its own, however it is spelled', () => {
		for (const theme of PALETTES) {
			const own = getPaletteColors(theme);
			const same = { roadTrunk: own.roadTrunk.toLowerCase(), transitFoot: own.transitFoot.toLowerCase() };
			expect(resolveColors(theme, same), theme).toEqual({ ...own, ...same });
		}
	});

	it.each([
		[{ roadTrunk: '#112233' }, { roadTrunk: '#112233' }],
		[{ roadTrunk: '#112233', roadPrimary: '#112233' }, { roadTrunk: '#112233' }],
		// the theme's own primary colour, which it would lose without the key
		[
			{ roadTrunk: '#112233', roadPrimary: '#FFEEAA' },
			{ roadTrunk: '#112233', roadPrimary: '#FFEEAA' },
		],
		[{ roadPrimary: '#FFEEAA' }, undefined],
	] as [ColorsOptions, ColorsOptions | undefined][])('minimizes %o', (colors, expected) => {
		const minimized = osm.minimizeOptions({ colors });
		expect(minimized.colors).toEqual(expected);
		expect(osm(minimized)).toEqual(osm({ colors }));
	});
});

it.each([
	[{ labelPoi: '#112233' }, { labelPoi: '#112233' }],
	[
		{ labelPoi: '#112233', labelPoiShop: '#112233', labelPoiFood: '#CC6600' },
		{ labelPoi: '#112233', labelPoiFood: '#CC6600' },
	],
	// the theme's own colour, which is not the one the overlay draws
	[{ labelPoiFood: getPaletteColors('gray').labelPoi }, { labelPoiFood: getPaletteColors('gray').labelPoi }],
] as [ColorsOptions, ColorsOptions][])('minimizes the POI colours %o of a satellite overlay', (colors, expected) => {
	const options = { osmOverlay: { colors } };
	const minimized = satellite.minimizeOptions(options);
	expect(minimized).toEqual({ osmOverlay: { colors: expected } });
	expect(satellite(minimized)).toEqual(satellite(options));
});

describe('the layers of the split colour keys', () => {
	const colors: ColorsOptions = {
		roadPrimary: '#010101',
		roadPrimaryBg: '#020202',
		roadSecondary: '#030303',
		roadSecondaryBg: '#040404',
		roadTertiary: '#050505',
		roadTertiaryBg: '#060606',
		pathFoot: '#070707',
		pathCycle: '#080808',
	};
	const drawn: Record<string, string> = {
		'street-primary': '1,1,1',
		'street-primary:outline': '2,2,2',
		'street-secondary': '3,3,3',
		'street-secondary:outline': '4,4,4',
		'street-tertiary': '5,5,5',
		'street-tertiary:outline': '6,6,6',
		'street-tertiary-link': '5,5,5',
		'way-footway': '7,7,7',
		'way-steps': '7,7,7',
		'way-path': '7,7,7',
		'way-cycleway': '8,8,8',
	};
	it.each([
		['osm', () => osm({ colors })],
		['satellite', () => satellite({ osmOverlay: { colors } })],
		['omt', () => omt({ colors })],
		['protomaps', () => protomaps({ colors, urls: { protomaps: PM_URL } })],
	] as const)('%s() draws them exactly as given', (name, build) => {
		const paint = new Map(build().layers.map((l) => [l.id, (l.paint as Record<string, unknown>)?.['line-color']]));
		for (const [id, rgb] of Object.entries(drawn)) {
			// the satellite overlay draws roads without a casing
			if (name === 'satellite' && id.endsWith(':outline')) expect(paint.has(id), id).toBe(false);
			else expect(paint.get(id), id).toBe(`rgb(${rgb})`);
		}
	});
});
