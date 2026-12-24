import { checkColors } from './color-check.js';
import { checkFinite, checkKeys, checkRange } from './keys.js';
import { describeValue, reportIssue } from './issues.js';

export type ContoursOptions =
	| boolean
	| {
			/** Colour of the lines and their heights. Default: the palette's `contour`. */
			color?: string;
			/** 0–1, multiplied with the opacity the lines and heights have by default. Default: 1. */
			opacity?: number;
			/** Whether the major lines carry their height in metres. Default: true. */
			labels?: boolean;
	  };

/** `color` stays unset unless given: the builder takes it from the palette, like the sky's colour. */
export type ResolvedContours = false | { color?: string; opacity: number; labels: boolean };

export function resolveContours(contours?: ContoursOptions, path = 'contours'): ResolvedContours {
	checkKeys(contours, { color: true, opacity: true, labels: true }, path);
	if (!contours) return false;
	const { color, opacity, labels } = typeof contours === 'object' ? contours : {};
	checkFinite({ opacity }, path);
	checkRange(opacity, 0, 1, `${path}.opacity`);
	checkColors({ color }, ['color'], path);
	if (labels !== undefined && typeof labels !== 'boolean') {
		reportIssue({ path: `${path}.labels`, message: `expected a boolean, got ${describeValue(labels)}` });
	}
	return { ...(color != null && { color }), opacity: opacity ?? 1, labels: labels ?? true };
}
