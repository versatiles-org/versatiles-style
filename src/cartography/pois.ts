import type { LayerContext } from '../dsl/index.js';
import { POI_MIN_ZOOM } from '../options/index.js';

/**
 * How a POI's icon and its name fade in: the icon over one zoom from `layers.pois.minZoom`, the name over
 * half a zoom from z18, or two zooms after the icon if that is later. An earlier icon doesn't bring its name
 * along, because names take far more room.
 */
export function poiFades(ctx: LayerContext): {
	iconOpacity: Record<number, number>;
	textOpacity: Record<number, number>;
} {
	const { pois } = ctx.layers;
	const from = typeof pois === 'object' ? pois.minZoom : POI_MIN_ZOOM;
	const nameFrom = Math.max(18, from + 2);
	const { alpha } = ctx.c.labelPoi;
	return { iconOpacity: { [from]: 0, [from + 1]: alpha }, textOpacity: { [nameFrom]: 0, [nameFrom + 0.5]: alpha } };
}
