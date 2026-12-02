import type { ParserOptions } from 'prettier';
import {
	BURST_BUFFER_DIRECTIVE_PATTERN,
	COBALT_DIRECTIVE_PATTERN,
	PBS_DIRECTIVE_PATTERN,
	PRESERVED_COMMENT_PREFIX_PATTERN,
} from '../constants/index.ts';
import findComments from '../find-comments/index.ts';

type PrefixedComment = {
	keep: boolean;
	line: number;
	prefix: string;
	text: string;
};

const CONTINUED_OPERATOR_PATTERN = /^(?:&&|\|\||\|&?)$/;
const INDENTATION_PATTERN = /^[ \t]*$/;

/**
 * Restores the whitespace of shell comments whose readers can examine column
 * one or the exact payload after their marker.
 */
export default async function preservePrefixedComments(
	original: string,
	printed: string,
	options: ParserOptions,
	isMarkdownFence = false
): Promise<string> {
	if (original === printed || !/#(?:[#:]|BB|COBALT |DW|PBS)/.test(original)) {
		return printed;
	}

	const sourceLines = original.split('\n');
	const printedLines = printed.split('\n');
	const [source, output] = await Promise.all([
		getPrefixedComments(sourceLines, options),
		getPrefixedComments(printedLines, options),
	]);

	if (
		source.length !== output.length ||
		source.some(
			(comment, index) =>
				comment.text.trimEnd() !== output[index]!.text.trimEnd()
		)
	) {
		return original;
	}

	const fenceEnd = isMarkdownFence
		? printedLines.findLastIndex((line) => line !== '')
		: -1;

	for (const [index, { line, prefix }] of [
		...output.entries(),
	].toReversed()) {
		const comment = source[index]!;

		if (!comment.keep) {
			continue;
		}

		const sourceIsFullLine = INDENTATION_PATTERN.test(comment.prefix);
		const outputIsFullLine = INDENTATION_PATTERN.test(prefix);

		if (sourceIsFullLine === outputIsFullLine) {
			// A trailing label is never a Cobalt option. At the end of a fence,
			// drop the space now so the label can wrap on the first pass
			const text =
				line === fenceEnd &&
				!sourceIsFullLine &&
				comment.text.trimEnd() === '#COBALT'
					? '#COBALT'
					: comment.text;
			printedLines[line] =
				(sourceIsFullLine ? comment.prefix : prefix) + text;
			continue;
		}

		// The printer can put the comment after `&&` or `|` on its own line.
		// Reattach it to that operator without undoing code formatting
		const operatorLine = printedLines[line - 1] ?? '';
		const operator = operatorLine.trim();

		if (
			sourceIsFullLine ||
			!CONTINUED_OPERATOR_PATTERN.test(operator) ||
			!comment.prefix.trimEnd().endsWith(operator)
		) {
			return original;
		}

		printedLines[line - 1] = `${operatorLine} ${comment.text}`;
		printedLines.splice(line, 1);
	}

	return printedLines.join('\n');
}

/**
 * Collects the marked comments in source order without treating matching text
 * in a string or heredoc as a shell comment.
 */
async function getPrefixedComments(
	lines: ReadonlyArray<string>,
	options: ParserOptions
): Promise<PrefixedComment[]> {
	const { fullLine, trailing } = await findComments(lines, options);
	const comments: PrefixedComment[] = [];
	let pbsContinuation: 'active' | 'possible' | undefined;

	for (const [index, line] of lines.entries()) {
		const isFullLine = fullLine.has(index);
		const column = isFullLine ? line.indexOf('#') : trailing.get(index);
		const text = column === undefined ? '' : line.slice(column);
		const startsPBS =
			isFullLine &&
			text.startsWith('#PBS') &&
			PBS_DIRECTIVE_PATTERN.test(text);
		const activePBS = startsPBS || pbsContinuation === 'active';
		const endsInBackslash =
			(startsPBS || pbsContinuation !== undefined) &&
			line.trimEnd().endsWith('\\');

		// Match possible continuations even if the printer trimmed the spaces
		// that ended the source directive
		pbsContinuation = undefined;

		if (endsInBackslash) {
			pbsContinuation =
				activePBS && line.endsWith('\\') ? 'active' : 'possible';
		}

		if (column === undefined) {
			continue;
		}

		const keepsPrefix =
			PRESERVED_COMMENT_PREFIX_PATTERN.test(text) ||
			BURST_BUFFER_DIRECTIVE_PATTERN.test(text) ||
			COBALT_DIRECTIVE_PATTERN.test(text);

		// The printer trims the space after an empty Cobalt option. Match the
		// trimmed marker but leave a bare source marker inactive
		if (
			keepsPrefix ||
			text.trimEnd() === '#COBALT' ||
			(isFullLine && endsInBackslash)
		) {
			comments.push({
				keep: keepsPrefix || activePBS,
				line: index,
				prefix: line.slice(0, column),
				text,
			});
		}
	}

	return comments;
}
