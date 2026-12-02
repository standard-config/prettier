import type { ParserOptions } from 'prettier';
import { NEXT_LINE_DIRECTIVE_PATTERN } from '@standard-config/utilities/constants';
import { hasPhysicalNextLineSuppression } from '@standard-config/utilities/line-suppressions';
import { createSourceIndex, parse, walk } from 'sh-syntax';

export type FoundComments = {
	/**
	 * Indexes of the lines that hold only a comment.
	 */
	fullLine: Set<number>;
	/**
	 * Column where the comment starts, by line index, for comments that follow
	 * code on the same line.
	 */
	trailing: Map<number, number>;
};

/**
 * Finds comments in shell code, excluding the initial shebang.
 */
export default async function findComments(
	lines: ReadonlyArray<string>,
	options: ParserOptions
): Promise<FoundComments> {
	const foundComments: FoundComments = {
		fullLine: new Set(),
		trailing: new Map(),
	};
	const text = lines.join('\n');

	if (!text.includes('#')) {
		return foundComments;
	}

	const root = await parse(text, {
		keepComments: true,
		variant: options.variant as number | undefined,
	});
	const sourceIndex = createSourceIndex(text);
	const comments: Array<{ line: number; offset: number }> = [];
	walk(root, (node) => {
		if (node.type === 'Comment') {
			comments.push(node.hash);
		}
	});

	// AST parents can hold comments that occur after their children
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
 * Checks whether a directive above this line covers it.
 */
export function isBelowNextLineDirective(
	lines: ReadonlyArray<string>,
	index: number,
	{ fullLine, trailing }: FoundComments,
	endOfLine: ParserOptions['endOfLine']
): boolean {
	const lineAbove = lines[index - 1] ?? '';
	const column = fullLine.has(index - 1)
		? lineAbove.indexOf('#')
		: trailing.get(index - 1);

	return (
		isBelowPhysicalSuppression(lines, index, endOfLine) ||
		(column !== undefined &&
			NEXT_LINE_DIRECTIVE_PATTERN.test(
				lineAbove.slice(column).replace(/^#[ \t]*/, '')
			))
	);
}

/**
 * Checks the preceding physical lines for a next-line suppression.
 */
export function isBelowPhysicalSuppression(
	lines: ReadonlyArray<string>,
	index: number,
	endOfLine: ParserOptions['endOfLine']
): boolean {
	return hasPhysicalNextLineSuppression(
		lines[index - 1] ?? '',
		endOfLine === 'crlf' ? undefined : lines[index - 2]
	);
}
