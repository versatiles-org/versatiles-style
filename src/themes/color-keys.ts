/**
 * The colour slots a palette fills: their names, their order, and the option type that mirrors them.
 *
 * A leaf on purpose — it imports nothing but the reference palette, itself a leaf — so anything may read the key list without dragging the
 * resolver, and its `checkKeys` dependency, along with it. `options/parts/v5-hints.ts` is why: it needs
 * the list to map v5 colour names onto v6 ones, and while the list lived beside `resolveColors` that
 * single import closed a cycle (`keys → v5-hints → colors → keys`), survived only because `v5-hints`
 * built its tables lazily.
 *
 * It sits in `themes/` rather than `options/` because the order is load-bearing here: `tables.ts` stores
 * each derived palette as bare values in exactly this sequence, and `getPaletteColors` zips them back
 * together against this array. `options` re-exports both names from `parts/colors.ts`, so callers still
 * import them from the options surface; the dependency runs options → themes, never back.
 */

import { COLORFUL } from './colorful.js';

export type ColorsOptions = {
	// base
	background?: string;
	land?: string;
	water?: string;
	glacier?: string;

	// natural land cover
	natureWood?: string;
	natureGrass?: string;
	naturePark?: string;
	natureAgriculture?: string;
	natureSand?: string;
	natureRock?: string;
	natureWetland?: string;
	natureLeisure?: string;

	// urban land use
	areaResidential?: string;
	areaCommercial?: string;
	areaIndustrial?: string;
	areaWaste?: string;
	areaBurial?: string;

	// sites
	siteConstruction?: string;
	siteEducation?: string;
	siteHospital?: string;
	siteDanger?: string;
	sitePrison?: string;
	siteParking?: string;
	siteSports?: string;

	// buildings
	building?: string;
	buildingBg?: string;

	// roads
	roadStreet?: string;
	roadStreetBg?: string;
	roadMotorway?: string;
	roadMotorwayBg?: string;
	roadTrunk?: string;
	roadTrunkBg?: string;
	/** Follows `roadTrunk` unless set. */
	roadPrimary?: string;
	roadPrimaryBg?: string;
	/** Follows `roadTrunk` unless set. */
	roadSecondary?: string;
	roadSecondaryBg?: string;
	/** Follows `roadStreet` unless set. */
	roadTertiary?: string;
	roadTertiaryBg?: string;

	// transit
	transitRail?: string;
	transitSubway?: string;
	transitCycle?: string;
	transitFoot?: string;

	// paths
	/** The line of footways, paths and steps. Unless set, a slightly stronger `transitFoot`. */
	pathFoot?: string;
	/** The line of cycleways. Unless set, a slightly stronger `transitCycle`. */
	pathCycle?: string;

	// boundaries
	boundary?: string;
	boundaryDisputed?: string;

	// relief
	/** Contour lines and their heights. Drawn translucent. */
	contour?: string;

	// labels & symbols
	label?: string;
	labelHalo?: string;
	labelShield?: string;
	labelSymbol?: string;
	/** Every POI's icon and name, and the colour the five categories below follow. */
	labelPoi?: string;
	/** Restaurants, cafés and bars. Follows `labelPoi` unless set, as do the next four. */
	labelPoiFood?: string;
	labelPoiShop?: string;
	/** Doctors, hospitals and pharmacies. */
	labelPoiHealth?: string;
	/** Museums, theatres, monuments and other sights. */
	labelPoiCulture?: string;
	/** Parks, playgrounds, sports and camp sites. */
	labelPoiNature?: string;
	labelHousenumber?: string;
	/** Lake, sea and river names — a darkened water tone, so they read as water, not as places. */
	labelWater?: string;
};

// Frozen for the same reason as `PALETTES`: it is public API as `osm.colorKeys` and it drives colour
// validation, so an in-place edit by a caller would change what the library accepts.
// Read off the reference palette, which spells every key out: a second list in the browser bundle would only
// repeat the names.
export const colorOptionsKeys: ReadonlyArray<keyof ColorsOptions> = Object.freeze(
	Object.keys(COLORFUL) as (keyof ColorsOptions)[]
);

/**
 * Keys split off from another one, and the key each follows until it is set: whoever sets only the older
 * key still colours everything it used to. A key comes after the one it follows in `colorOptionsKeys`.
 */
export const FOLLOWS: Readonly<Partial<Record<keyof ColorsOptions, keyof ColorsOptions>>> = {
	roadPrimary: 'roadTrunk',
	roadPrimaryBg: 'roadTrunkBg',
	roadSecondary: 'roadTrunk',
	roadSecondaryBg: 'roadTrunkBg',
	roadTertiary: 'roadStreet',
	roadTertiaryBg: 'roadStreetBg',
	pathFoot: 'transitFoot',
	pathCycle: 'transitCycle',
	labelPoiFood: 'labelPoi',
	labelPoiShop: 'labelPoi',
	labelPoiHealth: 'labelPoi',
	labelPoiCulture: 'labelPoi',
	labelPoiNature: 'labelPoi',
};
