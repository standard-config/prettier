import type { ShellOptions } from '../types/index.ts';
import { NEXT_LINE_DIRECTIVE_PATTERN } from '@standard-config/utilities/constants';
import { hasPhysicalNextLineSuppression } from '@standard-config/utilities/line-suppressions';
import { createSourceIndex, parse, walk } from 'sh-syntax';
import { IGNORE_MARKER_PATTERN } from '../constants/index.ts';

type FoundComments = {
	/**
	 * This set contains the indexes of lines that hold only a comment.
	 */
	fullLine: Set<number>;
	/**
	 * This map pairs trailing comments’ line indexes and starting columns.
	 */
	trailing: Map<number, number>;
};

/**
 * Finds comments in shell code, excluding the initial shebang.
 */
export default async function findComments(
	lines: ReadonlyArray<string>,
	options: Pick<ShellOptions, 'variant'>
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
		variant: options.variant,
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
