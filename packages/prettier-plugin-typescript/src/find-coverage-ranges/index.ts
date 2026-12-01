import type { FoundComments } from '../find-comments/index.ts';
import type { CommentEdit, TextRange } from '../types/index.d.ts';

const AST_NEXT_PATTERN =
	/^\s*(?:istanbul|[cv]8|node:coverage)\s+ignore\s+next(?=\W|$)/;
const C8_NEXT_PATTERN =
	/^\W*\/\* (?:[cv]8|node:coverage) ignore next(?: ([0-9]+))?/;
const NODE_NEXT_PATTERN = /\/\* node:coverage ignore next (?:(\d+) )?\*\//;

/**
 * Detects line comments that can become active coverage hints.
 */
export function hasLineCoverageHint(
	text: string,
	found: FoundComments
): boolean {
	return found.comments.some(
		({ end, start }) =>
			text.startsWith('//', start) &&
			AST_NEXT_PATTERN.test(text.slice(start + 2, end))
	);
}

/**
 * Returns the number of following lines covered by a Node or v8-to-istanbul
 * hint, or zero when neither reader counts any.
 */
function getPhysicalLineCount(line: string): number {
	const node = NODE_NEXT_PATTERN.exec(line);
	const c8 = C8_NEXT_PATTERN.exec(line);

	return Math.max(
		node ? Number(node[1] ?? 1) : 0,
		c8 ? Number(c8[1] ?? 1) : 0
	);
}

/**
 * Finds source ranges protected by coverage hints. Node and v8-to-istanbul
 * count physical lines. Vitest also reads the next token, even when blank lines
 * separate the hint from a comment.
 */
export default function findCoverageRanges(
	text: string,
	found: FoundComments
): TextRange[] {
	if (!/\b(?:[cv]8|istanbul|node:coverage)\s+ignore\s+next\b/.test(text)) {
		return [];
	}

	const lines = text.split('\n');
	let offset = 0;
	const starts = lines.map((line) => {
		const start = offset;
		offset += line.length + 1;
		return start;
	});
	const ranges: TextRange[] = [];

	for (const [index, line] of lines.entries()) {
		const count = getPhysicalLineCount(line);

		if (count > 0) {
			ranges.push({
				start: starts[index]!,
				end: starts[index + count + 1] ?? text.length,
			});
		}
	}

	const nextToken = /\S/g;

	for (const { end, start } of found.blockCommentRanges) {
		const bodyStart = start + (text.startsWith('/**', start) ? 3 : 2);

		if (!AST_NEXT_PATTERN.test(text.slice(bodyStart, end - 2))) {
			continue;
		}

		nextToken.lastIndex = end;
		const token = nextToken.exec(text);

		if (token) {
			const lineEnd = text.indexOf('\n', token.index);
			ranges.push({ start, end: lineEnd === -1 ? text.length : lineEnd });
		}
	}

	return ranges;
}

/**
 * Reserves the printed lines a converted coverage hint will count.
 */
export function findConvertedCoverageRanges(
	text: string,
	edits: ReadonlyArray<CommentEdit>
): TextRange[] {
	const ranges: TextRange[] = [];

	for (const edit of edits) {
		if (edit.conversions.length === 0) {
			continue;
		}

		const lines = edit.text.split('\n');

		for (const { isTrailing, line, start } of edit.conversions) {
			if (start < (ranges.at(-1)?.end ?? 0)) {
				continue;
			}

			const prefix = isTrailing
				? text.slice(text.lastIndexOf('\n', start - 1) + 1, start)
				: '';
			const count = getPhysicalLineCount(prefix + lines[line]!);
			const newline = text.indexOf('\n', start);

			if (count === 0 || newline === -1) {
				continue;
			}

			let end = newline;

			for (let index = 0; index < count; index += 1) {
				end = text.indexOf('\n', end + 1);

				if (end === -1) {
					end = text.length;
					break;
				}
			}

			ranges.push({ end, start: newline + 1 });
		}
	}

	return ranges;
}

/**
 * Checks whether a source range overlaps a protected coverage range.
 */
export function overlapsCoverage(
	ranges: ReadonlyArray<TextRange>,
	start: number,
	end: number
): boolean {
	return ranges.some((range) => range.start < end && start < range.end);
}
