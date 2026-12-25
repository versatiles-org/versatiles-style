import { checkKeys, type KnownKeys } from './keys.js';
import { checkColor } from './color-check.js';
import type { ResolvedTheme } from './theme.js';
import { Color } from '../../color/index.js';
import { colorOptionsKeys, followedColor, FOLLOWS, getPaletteColors, type ColorsOptions } from '../../themes/index.js';

// Re-exported so every consumer keeps reaching them through this module, and through the barrel.
export { colorOptionsKeys, FOLLOWS, type ColorsOptions } from '../../themes/index.js';

export type ResolvedColors = Required<ColorsOptions>;

const COLOR_KEYS = Object.fromEntries(colorOptionsKeys.map((key) => [key, true])) as KnownKeys<ColorsOptions>;

/** `base` holds the colours of the keys left out: the palette's, or what the satellite overlay makes of them. */
export function resolveColors(
	theme: ResolvedTheme,
	overrides?: ColorsOptions,
	path = 'colors',
	base: ResolvedColors = getPaletteColors(theme)
): ResolvedColors {
	checkKeys(overrides, COLOR_KEYS, path);
	if (!overrides) return { ...base };
	const result = { ...base };
	for (const key of colorOptionsKeys) {
		const val = overrides[key];
		if (val == null) {
			// A key that follows another one moves with it, once that one no longer has its default colour.
			const followed = FOLLOWS[key];
			if (followed && Color.parse(result[followed]).asHex() !== base[followed])
				result[key] = followedColor(key, result, theme);
			continue;
		}
		// An override that cannot be parsed is reported and then dropped, so the palette's own colour
		// stands in. Keeping it would only move the failure to the first `Color.parse` in layer building,
		// which is where it used to surface — far from the key that caused it.
		if (checkColor(val, `${path}.${key}`)) result[key] = val;
	}
	return result;
}
