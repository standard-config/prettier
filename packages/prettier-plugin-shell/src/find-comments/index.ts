import type { LangVariant } from 'sh-syntax';
import { NEXT_LINE_DIRECTIVE_PATTERN } from '@standard-config/utilities/constants';
import { hasPhysicalNextLineSuppression } from '@standard-config/utilities/line-suppressions';
import { createSourceIndex, parse, walk } from 'sh-syntax';
import { IGNORE_MARKER_PATTERN } from '../constants/index.ts';

export type FoundComments = {
	/**
	 * Indexes of lines that contain only a comment.
	 */
	fullLine: ReadonlySet<number>;
	/**
	 * Starting columns of trailing comments, keyed by line index.
	 */
	trailing: ReadonlyMap<number, number>;
};

export type FindComments = (text: string) => Promise<FoundComments>;

/**
 * Returns a function that reuses comment positions until the script changes.
 */
export default function createCommentFinder(
	variant: LangVariant
): FindComments {
	// Moving and wrapping comments often inspect the same text. Keep only the
	// latest result so retries don’t retain every version of the script.
	let last: { result: Promise<FoundComments>; text: string } | undefined;

	return async (text) => {
		if (last?.text !== text) {
			last = { result: findComments(text, variant), text };
		}

		return last.result;
	};
}

/**
 * Finds comments in shell code, excluding the initial shebang.
 */
async function findComments(
	text: string,
	variant: LangVariant
): Promise<FoundComments> {
	const foundComments = {
		fullLine: new Set<number>(),
		trailing: new Map<number, number>(),
	};

	if (!text.includes('#')) {
		return foundComments;
	}

	const root = await parse(text, {
		keepComments: true,
		variant,
	});
	const sourceIndex = createSourceIndex(text);
	const comments: Array<{ line: number; offset: number }> = [];
	walk(root, (node) => {
		if (node.type === 'Comment') {
			comments.push(node.hash);
		}
	});

	// AST parents can hold comments that occur after their children.
	for (const { line, offset } of comments.toSorted(
		(a, b) => a.offset - b.offset
	)) {
		if (offset === 0 && text.startsWith('#!')) {
			continue;
		}

		const index = sourceIndex(offset);
		const start = text.lastIndexOf('\n', index - 1) + 1;
		const column = index - start;

		if (/^[ \t]*$/.test(text.slice(start, index))) {
			foundComments.fullLine.add(line - 1);
		} else {
			foundComments.trailing.set(line - 1, column);
		}
	}

	return foundComments;
}

/**
 * Returns the spaces and tabs at the start of a line.
 */
export function getIndentation(line: string): string {
	return /^[ \t]*/.exec(line)![0];
}

/**
 * Checks whether a directive above this line covers it.
 */
export function isBelowNextLineDirective(
	lines: ReadonlyArray<string>,
	index: number,
	{ fullLine, trailing }: FoundComments
): boolean {
	const lineAbove = lines[index - 1] ?? '';
	const column = fullLine.has(index - 1)
		? lineAbove.indexOf('#')
		: trailing.get(index - 1);

	return (
		isBelowPhysicalSuppression(lines, index) ||
		(column !== undefined &&
			(fullLine.has(index - 1) ||
				!IGNORE_MARKER_PATTERN.test(lineAbove.slice(column))) &&
			NEXT_LINE_DIRECTIVE_PATTERN.test(
				lineAbove.slice(column).replace(/^#[ \t]*/, '')
			))
	);
}

/**
 * Checks the preceding physical line for a next-line suppression.
 */
export function isBelowPhysicalSuppression(
	lines: ReadonlyArray<string>,
	index: number
): boolean {
	return hasPhysicalNextLineSuppression(lines[index - 1] ?? '');
}
