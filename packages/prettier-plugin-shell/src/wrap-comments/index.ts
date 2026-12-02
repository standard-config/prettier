import type { ParserOptions } from 'prettier';
import { NEXT_LINE_DIRECTIVE_PATTERN } from '@standard-config/utilities/constants';
import {
	createVimModelineGuard,
	hasEmacsLocalVariables,
	keepVimModelineChanges,
	splitVimModelineReflow,
} from '@standard-config/utilities/editor-directives';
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

type Reflow = { end: number; start: number; text: string };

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
	const reflows: Reflow[] = [];
	const preservesModelines = createVimModelineGuard(text);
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

		if (hasEmacsLocalVariables(block)) {
			continue;
		}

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

		const offset = lineStarts[start]!;
		const end = Math.min(lineStarts[index]!, text.length);
		const output =
			formattedBlock.map((line) => indentation + line).join('\n') +
			(formattedBlock.length > 0 && index < lines.length ? '\n' : '');

		if (preservesModelines) {
			for (const part of splitVimModelineReflow(
				text.slice(offset, end),
				output
			)) {
				reflows.push({
					end: offset + part.end,
					start: offset + part.start,
					text: part.text,
				});
			}
		} else {
			reflows.push({ end, start: offset, text: output });
		}
	}

	const applyReflows = (changes: ReadonlyArray<Reflow>): string => {
		let offset = 0;
		const parts: string[] = [];

		for (const change of changes) {
			parts.push(text.slice(offset, change.start), change.text);
			offset = change.end;
		}

		parts.push(text.slice(offset));
		return parts.join('');
	};

	const safeReflows = preservesModelines
		? await keepVimModelineChanges(reflows, (changes) =>
				preservesModelines(applyReflows(changes))
			)
		: reflows;

	return applyReflows(safeReflows);
}

/**
 * Returns the spaces and tabs at the start of a line.
 */
function getIndentation(line: string): string {
	return /^[ \t]*/.exec(line)![0];
}
