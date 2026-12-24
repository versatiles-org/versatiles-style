import { checkKeys } from './keys.js';
import { resolveContours, type ContoursOptions, type ResolvedContours } from './features-contours.js';
import type { HillshadeOptions, ResolvedHillshade } from './features-hillshade.js';
import { resolveHillshade } from './features-hillshade.js';
import { ResolvedTerrain, resolveTerrain, TerrainOptions } from './features-terrain.js';

export type SatelliteFeaturesOptions = {
	terrain?: TerrainOptions;
	hillshade?: HillshadeOptions;
	/** Contour lines with their heights, from `urls.contours`. Default: false. */
	contours?: ContoursOptions;
};

export type OsmFeaturesOptions = {
	terrain?: TerrainOptions;
	hillshade?: HillshadeOptions;
	/** Contour lines with their heights, from `urls.contours`. Default: false. */
	contours?: ContoursOptions;
	/** Water depths, from `urls.bathymetry`: the ocean gets darker the deeper it is. Default: false. */
	bathymetry?: boolean;
	landcover?: boolean;
	buildings?: 'flat' | 'extruded';
};

export type ResolvedSatelliteFeatures = {
	terrain: ResolvedTerrain;
	hillshade: ResolvedHillshade;
	contours: ResolvedContours;
};

export type ResolvedOsmFeatures = {
	terrain: ResolvedTerrain;
	hillshade: ResolvedHillshade;
	contours: ResolvedContours;
	bathymetry: boolean;
	landcover: boolean;
	buildings: 'flat' | 'extruded';
};

export function resolveOsmFeatures(features?: OsmFeaturesOptions, path = 'features'): ResolvedOsmFeatures {
	checkKeys(
		features,
		{ terrain: true, hillshade: true, contours: true, bathymetry: true, landcover: true, buildings: true },
		path
	);
	return {
		terrain: resolveTerrain(features?.terrain, `${path}.terrain`),
		hillshade: resolveHillshade(features?.hillshade, `${path}.hillshade`),
		contours: resolveContours(features?.contours, `${path}.contours`),
		bathymetry: features?.bathymetry ?? false,
		landcover: features?.landcover ?? false,
		buildings: features?.buildings ?? 'flat',
	};
}

export function resolveSatelliteFeatures(
	features?: SatelliteFeaturesOptions,
	path = 'features'
): ResolvedSatelliteFeatures {
	checkKeys(features, { terrain: true, hillshade: true, contours: true }, path);
	return {
		terrain: resolveTerrain(features?.terrain, `${path}.terrain`),
		hillshade: resolveHillshade(features?.hillshade, `${path}.hillshade`),
		contours: resolveContours(features?.contours, `${path}.contours`),
	};
}
