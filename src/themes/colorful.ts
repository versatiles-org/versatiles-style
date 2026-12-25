/**
 * The reference palette: the one colour table in this package written by hand.
 *
 * Every other theme — the four other light palettes and all five dark ones — is derived from it by
 * `scripts/lib/theme-generator.ts` and lives in `tables.ts` in a compact form, because nobody edits
 * those by hand. This one stays spelled out: it is the thing a person reads, compares against
 * OSM Bright, and changes.
 *
 * Change a colour here and every derived theme moves with it — run `npm run generate-themes`, which
 * rewrites `tables.ts`, and `npm run compare -- --baseline` to see the effect.
 */

import type { ColorsOptions } from './color-keys.js';

// Frozen: this is the source every other table is generated from, so a stray write here would move
// all ten palettes at once. `getPaletteColors` hands out copies; this makes a mistake there loud
// (a frozen write throws in a module, which is always strict) instead of silent.
//
// The order of the keys is that of `colorOptionsKeys`, which is read off this object. An empty one follows
// another key (`FOLLOWS` in ./color-keys.ts), and `getPaletteColors` fills it in.
export const COLORFUL: Readonly<Required<ColorsOptions>> = Object.freeze({
	// Light mode mirrors the OpenMapTiles "OSM Bright" palette exactly (see style.osm-bright.json).
	background: '#F8F4F0',
	land: '#F8F4F0',
	water: '#BFD9F2',
	glacier: '#FFFFFF',
	natureWood: '#CBE5B8',
	natureGrass: '#D1E5C3',
	naturePark: '#CDD9A9',
	natureAgriculture: '#E9F2CE',
	natureSand: '#F2F2CE',
	natureRock: '#F2F2E6',
	natureWetland: '#D3E6DB',
	natureLeisure: '#E7EDDE',
	areaResidential: '#F5F1ED',
	areaCommercial: '#F8EEEF',
	areaIndustrial: '#FAF4E1',
	areaWaste: '#DBD6BD',
	areaBurial: '#E0E4DD',
	siteConstruction: '#A9A9A91A',
	siteEducation: '#FFFF8020',
	siteHospital: '#FF66661A',
	siteDanger: '#FF00004D',
	sitePrison: '#FDF2FC1A',
	siteParking: '#EBE8E6',
	siteSports: '#F6F3EE26',
	building: '#F2EAE2',
	buildingBg: '#DFDBD7',
	roadStreet: '#FFFFFF',
	roadStreetBg: '#CFCDCA',
	roadMotorway: '#FFCC88',
	roadMotorwayBg: '#E9AC77',
	roadTrunk: '#FFEEAA',
	roadTrunkBg: '#E9AC77',
	roadPrimary: '',
	roadPrimaryBg: '',
	roadSecondary: '',
	roadSecondaryBg: '',
	roadTertiary: '',
	roadTertiaryBg: '',
	transitRail: '#B1BBC4',
	transitSubway: '#A6B8C7',
	transitCycle: '#EFF9FF',
	transitFoot: '#FBEBFF',
	pathFoot: '',
	pathCycle: '',
	boundary: '#A6A6C8',
	boundaryDisputed: '#BEBCCF',
	contour: '#7A4B20',
	label: '#333344',
	labelHalo: '#ffffffcc',
	labelShield: '#FFFFFF',
	labelSymbol: '#66626A',
	labelPoi: '#66666666',
	labelPoiFood: '',
	labelPoiShop: '',
	labelPoiHealth: '',
	labelPoiCulture: '',
	labelPoiNature: '',
	labelHousenumber: '#0F0B074D',
	labelWater: '#4E5B68',
});
