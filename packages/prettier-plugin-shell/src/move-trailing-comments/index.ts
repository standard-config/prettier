import type { ShellOptions } from '../types/index.ts';
import {
	GITLEAKS_ALLOW_PATTERN,
	NEXT_LINE_DIRECTIVE_PATTERN,
	NOSONAR_PATTERN,
} from '@standard-config/utilities/constants';
import createMarkPrefix from '@standard-config/utilities/create-mark-prefix';
import { hasEditorModeline } from '@standard-config/utilities/editor-directives';
import {
	hasCSpellDirective,
	hasPhysicalLineSuppression,
} from '@standard-config/utilities/line-suppressions';
import {
	DIRECTIVE_PATTERN,
	DIRECTIVE_VARIANT_PATTERN,
	IGNORE_MARKER_PATTERN,
	MARK_PREFIX,
	PRAGMA_VARIANT_PATTERN,
	PRESERVED_COMMENT_PREFIX_PATTERN,
	SCHEDULER_DIRECTIVE_PATTERN,
	SHELLCHECK_WHITESPACE_PATTERN,
} from '../constants/index.ts';
import createCommentSyntax, {
	isSchedulerDirectiveLine,
} from '../create-comment-syntax/index.ts';
import findComments, {
	getIndentation,
	isBelowNextLineDirective,
	isBelowPhysicalSuppression,
} from '../find-comments/index.ts';
import hasTrailingDirectiveMarker from '../has-trailing-directive-marker/index.ts';
import printWithoutComments from '../print-without-comments/index.ts';

type Move = {
	code: string;
	comment: string;
	indentation: string;
	index: number;
	target: number;
};

// On an `elif` line, `U+2028` and `U+2029` can appear before `then`.
const BRANCH_LINE_PATTERN = /^(?:elif[ \t][^\n\r]*;[ \t]*then|else)$/;

const CLOSING_LINE_PATTERN = /^(?:\)|(?:done|esac|fi|\})(?=$|[\t ;&|()<>]))/;

const COMMENT_LINE_PATTERN = /^[ \t]*#/;

const CONTINUED_LINE_PATTERN = /(?<!\\)(?:\\\\)*(?:&&|\\|\|\|?)$/;

const CONTINUING_LINE_PATTERN = /^[ \t]*(?:&&|\|\|)/;

const MAX_REPRINTS = 3;

/**
 * Moves trailing comments onto their own lines without changing the code.
 */
export default async function moveTrailingComments(
	text: string,
	options: Pick<
		ShellOptions,
		'filepath' | 'tabWidth' | 'useTabs' | 'variant'
	>,
	reprint: (text: string) => Promise<string>
): Promise<string> {
	const lines = text.split('\n');
	const found = await findComments(lines, options);
	const { fullLine, trailing } = found;
	const moves: Move[] = [];
	const syntax = createCommentSyntax(false);

	// A backslash in a comment doesn’t continue a command. In test and
	// arithmetic expressions, `sh-syntax` starts continued lines with `&&` or
	// `||` instead.
	const continuesOnNextLine = (index: number) =>
		(!fullLine.has(index) &&
			!trailing.has(index) &&
			CONTINUED_LINE_PATTERN.test(lines[index]!)) ||
		CONTINUING_LINE_PATTERN.test(lines[index + 1]!);

	for (const [index, column] of trailing) {
		const line = lines[index]!;
		const comment = line.slice(column);
		const commentText = comment.replace(/^#[ \t]*/, '');

		// Moving a suppression or next-line directive could change which code
		// it covers. Moving `prettier-ignore` could prevent an entire comment
		// block from reflowing. A pragma or directive could take effect across
		// the file, and `#!` could become a shebang. Bats recognizes `@test`
		// only at the end of the function’s opening line.
		if (
			comment.startsWith('#!') ||
			PRESERVED_COMMENT_PREFIX_PATTERN.test(comment) ||
			commentText.toLowerCase() === '@test' ||
			DIRECTIVE_PATTERN.test(
				commentText.replace(SHELLCHECK_WHITESPACE_PATTERN, '')
			) ||
			DIRECTIVE_VARIANT_PATTERN.test(commentText) ||
			hasEditorModeline(line) ||
			GITLEAKS_ALLOW_PATTERN.test(comment) ||
			IGNORE_MARKER_PATTERN.test(comment) ||
			NEXT_LINE_DIRECTIVE_PATTERN.test(commentText) ||
			NOSONAR_PATTERN.test(comment) ||
			PRAGMA_VARIANT_PATTERN.test(comment.slice(1).trim()) ||
			SCHEDULER_DIRECTIVE_PATTERN.test(commentText) ||
			hasCSpellDirective(line) ||
			hasPhysicalLineSuppression(comment) ||
			hasPhysicalLineSuppression(line) ||
			isBelowPhysicalSuppression(lines, index)
		) {
			continue;
		}

		const code = line.slice(0, column).trimEnd();
		let target = index;

		// Keep moved comments outside the whole command, since a comment line
		// would break a `\` continuation.
		while (target > 0 && continuesOnNextLine(target - 1)) {
			target -= 1;
		}

		const command = [...lines.slice(target, index), code]
			.map((commandLine) => commandLine.trim())
			.join(' ');

		// Branch comments move into the new body. Other comments move above the
		// command. Neither should join a protected comment block.
		const branch = BRANCH_LINE_PATTERN.test(command);
		const step = branch ? 1 : -1;
		let neighbor = branch ? index + 1 : target - 1;

		while (
			fullLine.has(neighbor) &&
			!syntax.isBlockKept(lines[neighbor]!.trimStart())
		) {
			neighbor += step;
		}

		if (
			fullLine.has(neighbor) ||
			isBelowNextLineDirective(lines, target, found)
		) {
			continue;
		}

		if (branch) {
			moves.push({
				code,
				comment,
				indentation: getBodyIndentation(
					lines[target]!,
					lines
						.values()
						.drop(index + 1)
						.find((line) => line.trim() !== '')!,
					options
				),
				index,
				target: index + 1,
			});
			continue;
		}

		// After a trailing backslash, the next line becomes part of the PBS
		// directive, even if it’s a comment.
		if (hasTrailingDirectiveMarker(lines, target - 1, false, fullLine)) {
			continue;
		}

		moves.push({
			code,
			comment,
			indentation:
				target === index && CLOSING_LINE_PATTERN.test(code.trimStart())
					? getBodyIndentation(
							line,
							lines
								.slice(0, index)
								.findLast((line) => line.trim() !== '')!,
							options
						)
					: getIndentation(lines[target]!),
			index,
			target,
		});
	}

	if (moves.length === 0) {
		return text;
	}

	const markPrefix = createMarkPrefix(lines.join('\n'), MARK_PREFIX);
	let codePromise: Promise<string | undefined> | undefined;

	// Apply the moves that pass the marker check. Return `undefined` if none
	// remain or they fail validation as a group.
	const applyMoves = async (
		candidates: ReadonlyArray<Move>
	): Promise<string | undefined> => {
		// A moved comment can become part of a string or heredoc. If its marker
		// survives printing without comments, leave that comment in place.
		const markedCode = await printWithoutComments(
			buildText(
				lines,
				fullLine,
				candidates,
				(move, number) =>
					`#${markPrefix}${number}_${move.comment.slice(1)}`
			),
			options
		);

		if (markedCode === undefined) {
			return undefined;
		}

		const safeMoves = candidates.filter(
			(_move, number) => !markedCode.includes(`${markPrefix}${number}_`)
		);

		if (safeMoves.length === 0) {
			return undefined;
		}

		const movedText = buildText(
			lines,
			fullLine,
			safeMoves,
			(move) => move.comment
		);

		// Moves add only comment lines, which go blank when stripped.
		codePromise ??= printWithoutComments(text, options);
		const [code, movedCode] = await Promise.all([
			codePromise,
			printWithoutComments(movedText, options),
		]);

		if (
			code === undefined ||
			movedCode === undefined ||
			removeBlankLines(code) !== removeBlankLines(movedCode)
		) {
			return undefined;
		}

		// `sh-syntax` can take more than one pass to settle the indentation of
		// a moved comment. A change in the number of `#` characters can
		// indicate duplicated or lost text, so reject that set of moves.
		let result = movedText;

		for (let pass = 0; pass < MAX_REPRINTS; pass += 1) {
			const reprinted = await reprint(result);

			if (reprinted === result) {
				break;
			}

			if (countHashes(reprinted) !== countHashes(result)) {
				return undefined;
			}

			result = reprinted;
		}

		// A comment that `sh-syntax` puts back at the end of its line didn’t
		// move, and its attempted move can leave a blank line behind.
		const { trailing: remainingTrailing } = await findComments(
			result.split('\n'),
			options
		);

		if (remainingTrailing.size > trailing.size - safeMoves.length) {
			return undefined;
		}

		return result;
	};

	// Split failing groups in half to isolate unsafe moves without validating
	// every comment individually.
	const findValidMoves = async (
		candidates: ReadonlyArray<Move>,
		isInvalid = false
	): Promise<Move[]> => {
		if (!isInvalid && (await applyMoves(candidates)) !== undefined) {
			return [...candidates];
		}

		if (candidates.length === 1) {
			return [];
		}

		const middle = Math.ceil(candidates.length / 2);
		const firstMoves = await findValidMoves(candidates.slice(0, middle));

		// If the first half passes, treat the second as the failing group and
		// skip checking it as a whole.
		const secondMoves = await findValidMoves(
			candidates.slice(middle),
			firstMoves.length === middle
		);

		return [...firstMoves, ...secondMoves];
	};

	const result = await applyMoves(moves);

	if (result !== undefined || moves.length === 1) {
		return result ?? text;
	}

	// A move that can’t be validated, such as one into an arithmetic
	// expression, stays out without keeping the other comments in place.
	const validMoves = await findValidMoves(moves, true);

	if (validMoves.length === 0) {
		return text;
	}

	return (await applyMoves(validMoves)) ?? text;
}

/**
 * Applies moves to the lines, placing each comment above its target line.
 */
function buildText(
	lines: ReadonlyArray<string>,
	fullLine: ReadonlySet<number>,
	moves: ReadonlyArray<Move>,
	renderComment: (move: Move, number: number) => string
): string {
	const codeLines = [...lines];

	for (const move of moves) {
		codeLines[move.index] = move.code;
	}

	const movesByTarget = Map.groupBy(
		moves.entries(),
		([, move]) => move.target
	);
	const movedLines: string[] = [];

	for (const [index, line] of codeLines.entries()) {
		const comments = (movesByTarget.get(index) ?? []).map(
			([number, move]) => move.indentation + renderComment(move, number)
		);

		for (const [position, comment] of comments.entries()) {
			const previousLine = movedLines.at(-1);

			// An empty comment line keeps a moved comment from joining the
			// comment above it. Scheduler directives and the lines that
			// continue them never join.
			if (
				previousLine !== undefined &&
				COMMENT_LINE_PATTERN.test(previousLine) &&
				!/^[ \t]*#[ \t]*$/.test(previousLine) &&
				(position > 0 ||
					!isSchedulerDirectiveLine(codeLines, index - 1, fullLine))
			) {
				movedLines.push(`${getIndentation(comment)}#`);
			}

			movedLines.push(comment);
		}

		// A comment moved into a branch can also land above a comment, which
		// needs the same separation unless it’s a scheduler directive.
		if (
			comments.length > 0 &&
			COMMENT_LINE_PATTERN.test(line) &&
			!/^[ \t]*#[ \t]*$/.test(line) &&
			!isSchedulerDirectiveLine(codeLines, index, fullLine)
		) {
			movedLines.push(`${getIndentation(line)}#`);
		}

		movedLines.push(line);
	}

	return movedLines.join('\n');
}

/**
 * Counts the `#` characters in text.
 */
function countHashes(text: string): number {
	return text.split('#').length - 1;
}

/**
 * Returns the indentation of the block body that a line such as `done` or
 * `else` ends or opens, given the nearest non-blank line of that body.
 */
function getBodyIndentation(
	line: string,
	bodyLine: string,
	{ tabWidth, useTabs }: Pick<ShellOptions, 'tabWidth' | 'useTabs'>
): string {
	const indentation = getIndentation(line);
	const bodyIndentation = getIndentation(bodyLine);

	if (bodyIndentation.length > indentation.length) {
		return bodyIndentation;
	}

	return indentation + (useTabs ? '\t' : ' '.repeat(tabWidth));
}

/**
 * Removes the blank lines from text.
 */
function removeBlankLines(text: string): string {
	return text
		.split('\n')
		.filter((line) => line.trim() !== '')
		.join('\n');
}
