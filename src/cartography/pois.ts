import type { LayerContext } from '../dsl/index.js';
import type { Color } from '../color/index.js';
import { POI_MIN_ZOOM } from '../options/index.js';

/** The colour key of a POI category, after `labelPoi`; `''` is `labelPoi` itself. */
export type PoiCategory = '' | 'Food' | 'Shop' | 'Health' | 'Culture' | 'Nature';

/** Which values of a tile property belong to which category, space-separated. What follows a `:` is ignored. */
export type PoiCategories = Readonly<Partial<Record<PoiCategory, string>>>;

/**
 * How the POIs of a layer are coloured and fade in: `categories` sorts the values of `property`, and all
 * others belong to `rest`.
 *
 * The colours are plain values as long as the categories look the same, and a `match` once they differ. A
 * colour's alpha becomes the opacity, which covers icon, name and halo alike.
 *
 * The icon fades in over one zoom from `layers.pois.minZoom`, the name over half a zoom from z18, or two
 * zooms after the icon if that is later. An earlier icon doesn't bring its name along, because names take
 * far more room.
 */
export function poiPaint(ctx: LayerContext, property: string, categories: PoiCategories, rest: PoiCategory = '') {
	const byCategory = <T extends string | number>(read: (color: Color) => T): T | unknown[] => {
		const of = (category: string) => read(ctx.c[`labelPoi${category as PoiCategory}`]);
		const other = of(rest);
		const cases = Object.entries(categories).flatMap(([category, values]) =>
			of(category) === other ? [] : [values.replace(/:\S+/g, '').split(' '), of(category)]
		);
		return cases.length ? ['match', ['get', property], ...cases, other] : other;
	};
	const opacity = byCategory(({ alpha }) => Math.round(alpha * 1000) / 1000);
	const { pois } = ctx.layers;
	const from = typeof pois === 'object' ? pois.minZoom : POI_MIN_ZOOM;
	const nameFrom = Math.max(18, from + 2);
	return {
		color: byCategory((color) => color.opaque().asString()),
		iconOpacity: { [from]: 0, [from + 1]: opacity },
		textOpacity: { [nameFrom]: 0, [nameFrom + 0.5]: opacity },
	};
}
