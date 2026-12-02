import type { ParserOptions } from 'prettier';
import { NEXT_LINE_DIRECTIVE_PATTERN } from '@standard-config/utilities/constants';
import formatCommentBlock from '@standard-config/utilities/format-comment-block';
import { hasPhysicalNextLineSuppression } from '@standard-config/utilities/line-suppressions';
import { LEADING_TRIVIA_LINE_PATTERN } from '../constants/index.ts';
import createCommentSyntax from '../create-comment-syntax/index.ts';
import findComments, {
	isBelowNextLineDirective,
} from '../find-comments/index.ts';
import hasTrailingDirectiveMarker from '../has-trailing-directive-marker/index.ts';
import { getLoadLevelerContinuationLines } from '../preserve-loadleveler-continuations/index.ts';

const EMPTY_COMMENT_PATTERN = /^#[ \t]*$/;

/**
 * Wraps comments on their own lines using the print width as a target.
 */
export default async function wrapComments(
	text: string,
	options: ParserOptions
): Promise<string> {
	const lines = text.split('\n');
	const found = await findComments(lines, options);
	const { fullLine: commentLines } = found;

	if (commentLines.size === 0) {
		return text;
	}

	const continuedLines = getLoadLevelerContinuationLines(lines, commentLines);

	// Standalone continuations act like blank lines in the leading comments
	const firstCodeIndex = lines.findIndex(
		(line) => !LEADING_TRIVIA_LINE_PATTERN.test(line)
	);
	const leadingEnd = firstCodeIndex === -1 ? lines.length : firstCodeIndex;
	const parts: string[] = [];
	let offset = 0;
	const lineStarts = [0];

	for (const line of lines) {
		lineStarts.push(lineStarts.at(-1)! + line.length + 1);
	}

	let index = 0;

	while (index < lines.length) {
		if (!commentLines.has(index) || continuedLines.has(index)) {
			index += 1;
			continue;
		}

		const indentation = getIndentation(lines[index]!);
		const isLeading = index < leadingEnd;
		const isBelowDirective = isBelowNextLineDirective(
			lines,
			index,
			found,
			options.endOfLine
		);
		const block: string[] = [];
		const start = index;

		while (
			commentLines.has(index) &&
			!continuedLines.has(index) &&
			getIndentation(lines[index]!) === indentation
		) {
			block.push(lines[index]!.slice(indentation.length));
			index += 1;
		}

		const syntax = createCommentSyntax(isLeading);

		const formattedBlock = formatCommentBlock(block, {
			indentation,
			printWidth: options.printWidth,
			// Keep the block’s first line as written when a directive on the
			// line above covers it
			syntax: isBelowDirective
				? {
						...syntax,
						isLineKept: (texts, lineIndex, lines) =>
							lineIndex === 0 ||
							syntax.isLineKept(texts, lineIndex, lines),
					}
				: syntax,
			tabWidth: options.tabWidth,
		});

		// Removing this empty `#` line would change the directive’s target
		if (
			isBelowDirective &&
			EMPTY_COMMENT_PATTERN.test(block[0]!) &&
			!EMPTY_COMMENT_PATTERN.test(formattedBlock[0]!)
		) {
			formattedBlock.unshift('#');
		}

		// Keep an empty `#` line after a directive that covers the next line,
		// so the directive doesn’t start covering the code below
		const lastLine = formattedBlock.at(-1)!;

		if (
			EMPTY_COMMENT_PATTERN.test(block.at(-1)!) &&
			(hasPhysicalNextLineSuppression(lastLine) ||
				NEXT_LINE_DIRECTIVE_PATTERN.test(
					lastLine.replace(/^#[ \t]*/, '')
				))
		) {
			formattedBlock.push('#');
		}

		// Keep an empty `#` line after a PBS directive or continuation line
		// that ends in a backslash, since Torque reads the next line as part of
		// the directive
		if (
			EMPTY_COMMENT_PATTERN.test(block.at(-1)!) &&
			hasTrailingDirectiveMarker(
				formattedBlock,
				formattedBlock.length - 1
			)
		) {
			formattedBlock.push('#');
		}

		const end = Math.min(lineStarts[index]!, text.length);
		const output =
			formattedBlock.map((line) => indentation + line).join('\n') +
			(formattedBlock.length > 0 && index < lines.length ? '\n' : '');

		parts.push(text.slice(offset, lineStarts[start]), output);
		offset = end;
	}

	parts.push(text.slice(offset));
	return parts.join('');
}

/**
 * Returns the spaces and tabs at the start of a line.
 */
function getIndentation(line: string): string {
	return /^[ \t]*/.exec(line)![0];
}
