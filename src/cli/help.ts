import { PALETTES } from '../themes/index.js';

/** Our own themes. Every other one resembles another project's map. */
const OWN_THEMES = ['colorful', 'natural', 'muted', 'gray', 'toner'];

const DARK = '-dark';

/** Comma-separated names, indented and wrapped at 80 characters. */
function wrap(names: readonly string[]): string {
	const lines = [''];
	names.forEach((name, i) => {
		const item = i < names.length - 1 ? `${name},` : name;
		const line = lines[lines.length - 1];
		if (line.length + item.length + 3 > 80) lines.push(item);
		else lines[lines.length - 1] = line === '' ? item : `${line} ${item}`;
	});
	return lines.map((line) => `  ${line}`).join('\n');
}

const withNote = (names: string, note: string): string => names.padEnd(47) + note;

/** The help text. The themes come from the library, so a new one appears here by itself. */
export function helpText(): string {
	const themes = PALETTES.filter((name) => !name.endsWith(DARK));
	const hasDark = (name: string) => (PALETTES as readonly string[]).includes(name + DARK);
	const lookalikes = themes.filter((name) => !OWN_THEMES.includes(name)).sort();
	const alsoDark = 'each also as <name>-dark';

	return `Write a MapLibre map style to stdout.

Usage:
  versatiles-style <style> [options]

Example:
  versatiles-style colorful --language de --base https://maps.example.org > style.json

Styles:
${withNote(wrap(OWN_THEMES), alsoDark)}
${withNote('  satellite', 'aerial imagery with roads and labels')}

  Resembling other maps:
${withNote(wrap(lookalikes.filter(hasDark)), alsoDark)}
${wrap(lookalikes.filter((name) => !hasDark(name)))}

Options:
  --language <code>         Language of the labels, such as de or zh-Hant
                            (default: local names)
  --base <url>              Public address of your server, for tiles, fonts and icons
                            (default: https://tiles.versatiles.org, our demo server)
  --tilejson <name>=<file>  Include a TileJSON file in the style. Can be repeated.
                            Names: osm, satellite, elevation, landcover, contours,
                            bathymetry
  --options <json>          Any other option of the library, as JSON.
                            --language and --base take precedence.
  --help                    Show this help

More examples:
  # Include the TileJSON, which MapLibre needs if its tile URLs are relative
  curl -s https://maps.example.org/tiles/osm-vector/tiles.json > osm.json
  versatiles-style gray --base https://maps.example.org --tilejson osm=osm.json

  # No labels
  versatiles-style gray --options '{"layers":{"labels":false}}'

All options: https://github.com/versatiles-org/versatiles-style/blob/main/API_DESIGN.md
`;
}
