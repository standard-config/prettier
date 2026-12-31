import type { ShellOptions } from '../types/shell.ts';
import {
	GITLEAKS_ALLOW_PATTERN,
	NOSONAR_PATTERN,
} from '@standard-config/utilities/constants';
import createMarkPrefix from '@standard-config/utilities/create-mark-prefix';
import {
	hasPhysicalLineSuppression,
	hasSharedLineMarker,
} from '@standard-config/utilities/line-suppressions';
import {
	MARK_PREFIX,
	PRESERVED_COMMENT_PREFIX_PATTERN,
} from '../constants/index.ts';
import createCommentSyntax, {
	isSchedulerDirectiveLine,
} from '../create-comment-syntax/index.ts';
import {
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

const CONTINUED_LINE_PATTERN = /(?<!\\)(?:\\\\)*(?:&&|\\|\|\|?)$/;

const CONTINUING_LINE_PATTERN = /^[ \t]*(?:&&|\|\|)/;

const MAX_REPRINTS = 3;

const NONEMPTY_COMMENT_PATTERN = /^[ \t]*#[ \t]*[^ \t]/;

/**
 * Moves trailing comments onto their own lines without changing the code.
 */
export default async function moveTrailingComments(
	text: string,
	options: Pick<
		ShellOptions,
		'filepath' | 'findComments' | 'tabWidth' | 'useTabs' | 'variant'
	>,
	reprint: (text: string) => Promise<string>
): Promise<string> {
	const lines = text.split('\n');
	const found = await options.findComments(text);
	const { fullLine, trailing } = found;
	const moves: Move[] = [];

	// A move can put a pragma at the start of the file.
	const syntax = createCommentSyntax(true);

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
			syntax.isBlockKept(comment) ||
			syntax.isDirective(commentText) ||
			PRESERVED_COMMENT_PREFIX_PATTERN.test(comment) ||
			commentText.toLowerCase() === '@test' ||
			GITLEAKS_ALLOW_PATTERN.test(comment) ||
			NOSONAR_PATTERN.test(comment) ||
			hasSharedLineMarker(line) ||
			hasPhysicalLineSuppression(comment) ||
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

		// After a trailing backslash, the next line becomes part of the PBS
		// directive, even if it’s a comment.
		if (
			!branch &&
			hasTrailingDirectiveMarker(lines, target - 1, false, fullLine)
		) {
			continue;
		}

		const closing =
			target === index && CLOSING_LINE_PATTERN.test(code.trimStart());
		let indentation = getIndentation(lines[target]!);

		if (branch || closing) {
			// Blank lines at either end of the body don’t show its indentation.
			let body = index + step;

			while (lines[body]!.trim() === '') {
				body += step;
			}

			indentation = getBodyIndentation(
				indentation,
				lines[body]!,
				options
			);
		}

		moves.push({
			code,
			comment,
			indentation,
			index,
			target: branch ? index + 1 : target,
		});
	}

	if (moves.length === 0) {
		return text;
	}

	const markPrefix = createMarkPrefix(text, MARK_PREFIX);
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

		// Stripping comments removes their markers too. Reuse the stripped code
		// if every move passed the marker check.
		codePromise ??= printWithoutComments(text, options);
		const movedCode =
			safeMoves.length < candidates.length
				? await printWithoutComments(movedText, options)
				: markedCode;
		const code = await codePromise;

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
		const { trailing: remainingTrailing } =
			await options.findComments(result);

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
		const comments = movesByTarget.get(index);

		if (!comments) {
			movedLines.push(line);
			continue;
		}

		for (const [position, [number, move]] of comments.entries()) {
			const previousLine = movedLines.at(-1);

			// An empty comment line keeps a moved comment from joining the
			// comment above it. Scheduler directives and the lines that
			// continue them never join.
			if (
				previousLine !== undefined &&
				NONEMPTY_COMMENT_PATTERN.test(previousLine) &&
				(position > 0 ||
					!isSchedulerDirectiveLine(codeLines, index - 1, fullLine))
			) {
				movedLines.push(`${move.indentation}#`);
			}

			movedLines.push(move.indentation + renderComment(move, number));
		}

		// A comment moved into a branch can also land above a comment, which
		// needs the same separation unless it’s a scheduler directive.
		if (
			NONEMPTY_COMMENT_PATTERN.test(line) &&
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
 * Aligns a moved comment with the nearest non-blank line in the block the
 * command opens or closes. If that line is no deeper than the command’s first
 * line, adds one level to the command’s indentation.
 */
function getBodyIndentation(
	indentation: string,
	bodyLine: string,
	{ tabWidth, useTabs }: Pick<ShellOptions, 'tabWidth' | 'useTabs'>
): string {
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
