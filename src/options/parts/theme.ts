import { PALETTES } from '../../themes/index.js';
import { reportIssue } from './issues.js';

/**
 * A theme name. Each of the five palettes is a light theme and has a dark theme of its own, named
 * with a `-dark` suffix.
 *
 * The names after those are lookalikes: themes whose colour scheme resembles another project's map.
 * A lookalike has a dark theme only where that map has one — `positrino` does, `protozoa` does not, `fnord` is itself
 * dark and has no light partner — so ask `isDarkPalette`, not the suffix, whether a theme is dark.
 */
export type Palette =
	| 'colorful'
	| 'colorful-dark'
	| 'natural'
	| 'natural-dark'
	| 'muted'
	| 'muted-dark'
	| 'gray'
	| 'gray-dark'
	| 'toner'
	| 'toner-dark'
	| 'positrino'
	| 'positrino-dark'
	| 'fnord'
	| 'protocol'
	| 'protocol-dark'
	| 'protostar'
	| 'protostar-dark'
	| 'protozoa'
	| 'classic'
	| 'classic2'
	| 'googol'
	| 'freedom'
	| 'macbob'
	| 'mactaylor'
	| 'bingo';

export type ThemeOptions = Palette;

export type ResolvedTheme = Palette;

/**
 * v5 style names and the v6 theme closest to each. The mapping was chosen by per-colour RGB distance
 * against the published v5 styles; the v6 themes have since been retuned, so it names the closest
 * theme in character rather than an exact colour match (see "Migration from v5" in API_DESIGN.md).
 */
export const V5_STYLE_THEMES = {
	eclipse: 'colorful-dark',
	graybeard: 'gray',
	neutrino: 'muted',
	shadow: 'gray-dark',
} as const satisfies Record<string, Palette>;

// Returns true when the system preference is dark mode.
// In Node.js (no window.matchMedia), always returns false.
export function isDarkMode(): boolean {
	try {
		return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;
	} catch {
		return false;
	}
}

/**
 * Reject a palette name the library does not have.
 *
 * Without this, any string passed the `Palette` cast and failed three calls later inside the theme
 * table. The realistic trigger is a v5 style name (`eclipse`, `graybeard`, …) carried over from an
 * old link or config, so those are answered with their v6 theme.
 */
function checkPalette(palette: string, path: string, fallback: Palette): Palette {
	if ((PALETTES as readonly string[]).includes(palette)) return palette as Palette;
	const v5: string | undefined = Object.prototype.hasOwnProperty.call(V5_STYLE_THEMES, palette)
		? V5_STYLE_THEMES[palette as keyof typeof V5_STYLE_THEMES]
		: undefined;
	reportIssue(
		{
			path,
			message: `unknown palette "${palette}". Valid palettes: ${PALETTES.join(', ')}.`,
			...(v5 === undefined ? {} : { suggestion: v5 }),
		},
		`${path}: unknown palette "${palette}". Valid palettes: ${PALETTES.join(', ')}.` +
			(v5 === undefined ? '' : ` "${palette}" is a v5 style name — in v6 use "${v5}".`)
	);
	// Only reached while collecting: every colour below here reads the palette table, so carry on with
	// the default rather than with a name that has no table.
	return fallback;
}

/**
 * The complaint about a theme object, without its path — `reportIssue` prefixes the path for the thrown
 * form and keeps it a separate field for the collected one. Until dark variants became themes of their
 * own, `theme` also took `{ palette, darkMode }`; name the theme such an object asked for, so the fix is
 * a copy and paste.
 */
function themeObjectMessage(theme: object, defaultPalette: Palette): string {
	const { palette, darkMode } = theme as { palette?: unknown; darkMode?: unknown };
	const light = typeof palette === 'string' ? palette : defaultPalette;
	const dark = `${light}-dark`;
	let replacement = `"${light}"`;
	if (darkMode === true) replacement = `"${dark}"`;
	else if (darkMode === 'auto') replacement = `isDarkMode() ? "${dark}" : "${light}"`;
	return (
		`expected a theme name, not an object — use ${replacement}. ` +
		'Dark variants are themes of their own ("colorful-dark", …); "darkMode" was removed.'
	);
}

/**
 * `defaultPalette` lets a caller pick the fallback without overriding an explicit choice — the
 * satellite overlay defaults to `gray` while `osm()` keeps `colorful`.
 */
export function resolveTheme(
	theme?: ThemeOptions,
	defaultPalette: Palette = 'colorful',
	path = 'theme'
): ResolvedTheme {
	if (theme == null) return defaultPalette;
	if (typeof theme === 'object') {
		reportIssue({ path, message: themeObjectMessage(theme, defaultPalette) });
		return defaultPalette;
	}
	return checkPalette(String(theme), path, defaultPalette);
}
