import { PBS_DIRECTIVE_PATTERN } from '../constants/index.ts';

/**
 * Checks whether a backslash continues a PBS directive onto the next line.
 */
export default function hasTrailingDirectiveMarker(
	lines: ReadonlyArray<string>,
	index: number,
	continued = false,
	commentLines?: ReadonlySet<number>
): boolean {
	let lineIndex = index;

	while (lines[lineIndex]?.endsWith('\\')) {
		// Only a comment can start the directive, but any line can continue it.
		if (
			commentLines?.has(lineIndex) !== false &&
			PBS_DIRECTIVE_PATTERN.test(lines[lineIndex]!)
		) {
			return true;
		}

		lineIndex -= 1;
	}

	return continued && lineIndex < 0;
}
