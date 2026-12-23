import { describe, expect, it } from 'vitest';
import { buildElevationSource } from './elevation-source.js';

const tiles = ['https://e/{z}/{x}/{y}'];

describe('buildElevationSource()', () => {
	it('keeps the `tms` scheme, and states none by default', () => {
		expect(buildElevationSource({ tiles, scheme: 'tms' }).scheme).toBe('tms');
		expect(buildElevationSource({ tiles })).not.toHaveProperty('scheme');
	});

	it('leaves out bounds that cross the antimeridian, with which MapLibre would load no tile', () => {
		expect(buildElevationSource({ tiles, bounds: [5, 45, 11, 48] }).bounds).toStrictEqual([5, 45, 11, 48]);
		expect(buildElevationSource({ tiles, bounds: [170, -50, -170, -30] })).not.toHaveProperty('bounds');
	});
});
