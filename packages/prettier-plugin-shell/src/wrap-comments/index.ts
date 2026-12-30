import type { ShellOptions } from '../types/index.ts';
import { NEXT_LINE_DIRECTIVE_PATTERN } from '@standard-config/utilities/constants';
import formatCommentBlock from '@standard-config/utilities/format-comment-block';
import { hasPhysicalNextLineSuppression } from '@standard-config/utilities/line-suppressions';
import { LEADING_TRIVIA_LINE_PATTERN } from '../constants/index.ts';
import createCommentSyntax from '../create-comment-syntax/index.ts';
import findComments, {
	getIndentation,
	isBelowNextLineDirective,
} from '../find-comments/index.ts';
import hasTrailingDirectiveMarker from '../has-trailing-directive-marker/index.ts';

const EMPTY_COMMENT_PATTERN = /^#[ \t]*$/;

/**
 * Wraps comments on their own lines using the print width as a target.
 */
export default async function wrapComments(
	text: string,
	options: Pick<ShellOptions, 'printWidth' | 'tabWidth' | 'variant'>
): Promise<string> {
	const lines = text.split('\n');
	const found = await findComments(lines, options);
	const { fullLine: commentLines } = found;

	if (commentLines.size === 0) {
		return text;
	}

	// Standalone continuations act like blank lines in the leading comments.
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
	let continuesPBS = false;

	while (index < lines.length) {
		if (!commentLines.has(index)) {
			// Only comments start PBS directives. Any line can continue them.
			continuesPBS &&= lines[index]!.endsWith('\\');
			index += 1;
			continue;
		}

		const indentation = getIndentation(lines[index]!);
		const isLeading = index < leadingEnd;
		// PBS continuations can cross the indentation boundary between blocks.
		const continued = continuesPBS;
		const isBelowDirective =
			continued || isBelowNextLineDirective(lines, index, found);
		const block: string[] = [];
		const start = index;

		while (
			commentLines.has(index) &&
			getIndentation(lines[index]!) === indentation
		) {
			block.push(lines[index]!.slice(indentation.length));
			index += 1;
		}

		// Reflow trims leading empty comments. If we restore one below, the
		// directive covers that line and the prose after it can still wrap.
		const startsWithEmptyComment = EMPTY_COMMENT_PATTERN.test(block[0]!);
		const keepFirstLine = isBelowDirective && !startsWithEmptyComment;
		const syntax = createCommentSyntax(isLeading);

		const formattedBlock = formatCommentBlock(block, {
			indentation,
			printWidth: options.printWidth,
			syntax: keepFirstLine
				? {
						...syntax,
						isLineKept: (texts, lineIndex, blockLines) =>
							lineIndex === 0 ||
							hasTrailingDirectiveMarker(
								blockLines,
								lineIndex - 1,
								continued
							) ||
							syntax.isLineKept(texts, lineIndex, blockLines),
					}
				: syntax,
			tabWidth: options.tabWidth,
		});

		// A change of indentation splits a comment into separate groups. Keep
		// the separator between them because the shell printer can align the
		// groups on the next pass.
		if (
			(isBelowDirective ||
				commentLines.has(start - 1) ||
				found.trailing.has(start - 1)) &&
			startsWithEmptyComment &&
			!EMPTY_COMMENT_PATTERN.test(formattedBlock[0]!)
		) {
			formattedBlock.unshift('#');
		}

		// The separator can also end the first group. An empty line covered by
		// a directive must stay in place even when code follows it.
		const lastLine = formattedBlock.at(-1)!;

		if (
			EMPTY_COMMENT_PATTERN.test(block.at(-1)!) &&
			!EMPTY_COMMENT_PATTERN.test(lastLine) &&
			(commentLines.has(index) ||
				hasPhysicalNextLineSuppression(lastLine) ||
				NEXT_LINE_DIRECTIVE_PATTERN.test(
					lastLine.replace(/^#[ \t]*/, '')
				))
		) {
			formattedBlock.push('#');
		}

		// Keep an empty `#` line after a PBS directive or continuation line
		// ending in a backslash. Torque reads the following line as part of
		// that directive.
		continuesPBS = hasTrailingDirectiveMarker(
			formattedBlock,
			formattedBlock.length - 1,
			continued
		);

		if (continuesPBS && EMPTY_COMMENT_PATTERN.test(block.at(-1)!)) {
			formattedBlock.push('#');
			continuesPBS = false;
		}

		const end = Math.min(lineStarts[index]!, text.length);
		const output =
			formattedBlock.map((line) => indentation + line).join('\n') +
			(index < lines.length ? '\n' : '');

		parts.push(text.slice(offset, lineStarts[start]), output);
		offset = end;
	}

	parts.push(text.slice(offset));
	return parts.join('');
}
