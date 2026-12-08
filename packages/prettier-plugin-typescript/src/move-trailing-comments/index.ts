import type { ParserOptions } from 'prettier';
import type { FoundComment, FoundComments } from '../find-comments/index.ts';
import type { CommentEdit, TextRange } from '../types/index.d.ts';
import {
	NEXT_LINE_DIRECTIVE_PATTERN,
	SUPPRESSION_PATTERN,
} from '@standard-config/utilities/constants';
import { hasEditorModeline } from '@standard-config/utilities/editor-directives';
import formatCommentBlock from '@standard-config/utilities/format-comment-block';
import {
	hasCSpellDirective,
	hasPhysicalLineSuppression,
	hasPhysicalNextLineSuppression,
} from '@standard-config/utilities/line-suppressions';
import {
	BLOCK_DIRECTIVE_PATTERN,
	CONTINUED_DIRECTIVE_PATTERN,
	EXACT_FALL_THROUGH_PATTERN,
	INDENTED_LINE_PATTERN,
	LIST_DIRECTIVE_PATTERN,
	SUPPRESSION_CONVERSION_PATTERN,
	TYPESCRIPT_DIRECTIVE_PATTERN,
	UNFINISHED_SETTING_PATTERN,
} from '../constants/index.ts';
import createCommentSyntax, {
	getCommentText,
	hasFallThroughMarker,
	hasFallThroughPhrase,
	hasFlowPragma,
	hasLineSensitiveMarker,
	hasReactRefreshReset,
	hasSameLineLintDirective,
	hasSonarMarker,
	isBlockDirectiveInAnyCase,
	isDefaultCaseComment,
	isLineDirectiveInAnyCase,
	isNextLineDirective,
	isNextNodeCoverageHint,
	trimDirectiveWhitespace,
} from '../create-comment-syntax/index.ts';

type CommentIndex = {
	/**
	 * Returns the comment containing the character just before the offset.
	 */
	findAround: (offset: number) => TextRange | undefined;
	/**
	 * Returns the comment that starts at an offset.
	 */
	findAt: (offset: number) => TextRange | undefined;
};

type MoveContext = {
	/**
	 * Each moved comment’s source offset maps to its printed indentation.
	 */
	indentations: ReadonlyMap<number, string>;
	/**
	 * These offsets mark trailing directives that must stay as `//` comments.
	 */
	keptStarts: ReadonlySet<number>;
	/**
	 * These offsets mark comments that must stay last at a switch boundary.
	 */
	protectedComments: ReadonlySet<number>;
};

/**
 * Moves eligible trailing `//` comments above the code they follow. Converts
 * supported suppressions and directives to block comments on the same line,
 * except those whose offsets are kept. Comments that move to another line use
 * the indentation measured for them, if any.
 */
export default function moveTrailingComments(
	text: string,
	found: FoundComments,
	options: ParserOptions,
	{ indentations, keptStarts, protectedComments }: MoveContext
): CommentEdit[] {
	const { blockCommentRanges, comments, fallThroughOffsets, textRanges } =
		found;
	const edits: CommentEdit[] = [];
	const syntax = createCommentSyntax();

	const movedTargets = new Set<number>();
	const movedSources = new Set<number>();

	for (const comment of comments) {
		const lineStart = text.lastIndexOf('\n', comment.start - 1) + 1;
		const line = text.slice(lineStart, comment.end);
		const code = text.slice(lineStart, comment.start);
		const codeStart = lineStart + /^[ \t]*/.exec(code)![0].length;
		const commentText = text.slice(comment.start, comment.end).trimEnd();

		// When converting `//` to a block comment, strip initial spaces and
		// tabs but preserve the rest of the leading whitespace.
		const body = commentText.replace(/^\/+[ \t]*/, '');
		const directive = trimDirectiveWhitespace(body);

		// CSpell can read trailing comment text as part of an earlier setting.
		if (
			!comment.isTrailing ||
			code.trim() === '' ||
			!commentText.startsWith('//') ||
			hasCSpellDirective(line) ||
			hasEditorModeline(line) ||
			hasFlowPragma(commentText) ||
			hasPhysicalLineSuppression(commentText) ||
			hasPhysicalLineSuppression(line) ||
			hasSonarMarker(commentText.slice(2)) ||
			isBelowPhysicalSuppression(text, lineStart, options.endOfLine) ||
			findDirectiveAbove(text, lineStart, found) !== undefined ||
			keptStarts.has(comment.start) ||
			syntax.isBlockKept(commentText) ||
			isInsideText(codeStart, textRanges)
		) {
			continue;
		}

		// ESLint’s `no-fallthrough` rule recognizes a fall-through comment only
		// when it’s the last comment before a `case` or `default`, or at the
		// end of a block that forms a clause’s whole body.
		const nextCodePattern = /\S/g;
		nextCodePattern.lastIndex = comment.end;
		const isFallThrough =
			hasFallThroughMarker(commentText) &&
			fallThroughOffsets.has(nextCodePattern.exec(text)?.index ?? -1);

		// A moved suppression could cover different code, and a moved directive
		// could start applying to the code around it.
		if (
			BLOCK_DIRECTIVE_PATTERN.test(directive) ||
			isFallThrough ||
			SUPPRESSION_CONVERSION_PATTERN.test(directive)
		) {
			// A list continues only if a `//` comment follows on the next line.
			// Converting only this line would apply part of the setting.
			const nextCommentPattern = /[ \t]*\n[ \t]*(\/\/.*)/y;
			nextCommentPattern.lastIndex = comment.end;
			const [, nextLine] = nextCommentPattern.exec(text) ?? [];
			const continuesBelow =
				nextLine !== undefined && isContinuedList(directive, nextLine);
			const block = `/* ${body} */`;

			// A block closer can supply a CSpell argument.
			if (
				/^\/\/(?!\/)/.test(commentText) &&
				(!isFallThrough ||
					EXACT_FALL_THROUGH_PATTERN.test(directive)) &&
				!continuesBelow &&
				!body.includes('*/') &&
				!hasCSpellDirective(code + block) &&
				hasSameLineLintDirective(block) ===
					hasSameLineLintDirective(commentText)
			) {
				edits.push({
					conversions: [
						{ isTrailing: true, line: 0, start: comment.start },
					],
					end: comment.end,
					start: comment.start,
					text: block,
				});
			}

			continue;
		}

		// Keep line-sensitive comments here when the conversion rules above
		// don’t handle them. An unfinished rule setting can continue below.
		// ESLint’s `default-case` rule reads its comment after the last clause.
		if (
			directive === '' ||
			hasLineSensitiveMarker(commentText) ||
			isDefaultCaseComment(commentText) ||
			hasReactRefreshReset(commentText) ||
			hasSameLineLintDirective(commentText) ||
			isBlockDirectiveInAnyCase(directive) ||
			isLineDirectiveInAnyCase(directive) ||
			NEXT_LINE_DIRECTIVE_PATTERN.test(directive) ||
			SUPPRESSION_PATTERN.test(directive) ||
			TYPESCRIPT_DIRECTIVE_PATTERN.test(directive) ||
			UNFINISHED_SETTING_PATTERN.test(directive)
		) {
			continue;
		}

		let [targetLineStart, targetCodeStart] = findTargetLine(
			text,
			codeStart,
			found
		);

		const isRelocated = targetLineStart !== lineStart;

		// Prettier can rewrite the lines around a comment that moves to another
		// line, so place the comment above any directive covering the target
		// line and any comments grouped with that directive.
		let commentAbove = isRelocated
			? findCoveringDirective(text, targetLineStart, found)
			: undefined;

		while (commentAbove) {
			const lineAboveStart =
				text.lastIndexOf('\n', commentAbove.start - 1) + 1;

			// The line above can continue JSX text too.
			[targetLineStart, targetCodeStart] = findTargetLine(
				text,
				lineAboveStart +
					/^[ \t]*/.exec(text.slice(lineAboveStart))![0].length,
				found
			);
			commentAbove =
				findCoveringDirective(text, targetLineStart, found) ??
				findOwnLineCommentAbove(text, targetLineStart, found);
		}

		// MDX reads an import or export block as a paragraph if a `//` comment
		// comes first. Prettier uses `babel` for these blocks, and this plugin
		// uses Oxc for JavaScript and TypeScript fences.
		if (
			options.parentParser === 'mdx' &&
			options.parser === 'babel' &&
			text.slice(0, targetCodeStart).trim() === ''
		) {
			continue;
		}

		// Switch labels and closing braces can follow whitespace or line
		// terminators. Only LF ends a line for the plugin’s comment scan.
		const markerStart = skipLineSpace(text, targetCodeStart);

		// ESLint expects `no default` to be the last comment before the closing
		// brace. Moving this comment above the brace would hide the marker.
		if (
			text.startsWith('}', markerStart) &&
			isAfterDefaultCaseComment(text, markerStart, found)
		) {
			continue;
		}

		// By default, ESLint’s `no-fallthrough` rule can report an empty clause
		// if moving this comment puts an extra line between the two labels.
		const labelStart =
			fallThroughOffsets.size > 0
				? findCodeOnLine(text, markerStart, found)
				: markerStart;

		if (
			fallThroughOffsets.has(labelStart) &&
			isAfterEmptyClause(text, labelStart, found)
		) {
			continue;
		}

		// ESLint’s `no-fallthrough` checks only the last comment before `case`
		// or `default`, or before the closing brace when a block forms the
		// whole clause body. Moving a fall-through comment there would silence
		// the rule. Moving another comment there could hide an existing
		// fall-through comment.
		if (
			isInsideText(targetCodeStart, textRanges) ||
			isBelowPhysicalSuppression(
				text,
				targetLineStart,
				options.endOfLine
			) ||
			findCoveringDirective(text, targetLineStart, found) !== undefined ||
			blockCommentRanges.some(
				({ end, start }) =>
					start >= targetCodeStart &&
					end <= comment.start &&
					/^(?:eslint|oxlint)-(?:disable|enable)(?=\s|$)/i.test(
						getCommentText(text.slice(start, end))
					)
			) ||
			(fallThroughOffsets.has(markerStart) &&
				(hasFallThroughMarker(commentText) ||
					isAfterFallThrough(
						text,
						markerStart,
						found,
						movedSources,
						protectedComments
					)))
		) {
			continue;
		}

		// Reflow uses the indentation measured where the comment prints, if
		// any. Otherwise, use a different target line’s source indentation, or
		// add an indent before a closing delimiter on the original line.
		const measuredIndentation = indentations.get(comment.start);
		let indentation = measuredIndentation ?? comment.indentation;

		if (measuredIndentation === undefined && isRelocated) {
			indentation = text.slice(targetLineStart, targetCodeStart);
		} else if (
			measuredIndentation === undefined &&
			/^[)\]}]/.test(text.slice(targetCodeStart))
		) {
			indentation += options.useTabs
				? '\t'
				: ' '.repeat(options.tabWidth);
		}

		const movedLines = formatCommentBlock([commentText], {
			indentation,
			printWidth: options.printWidth,
			syntax,
			tabWidth: options.tabWidth,
		});

		if (
			fallThroughOffsets.has(markerStart) &&
			hasFallThroughMarker(movedLines.at(-1)!)
		) {
			continue;
		}

		// An empty `//` line keeps a moved comment apart from the one moved
		// above the same line before it.
		const isAfterComment = movedTargets.has(targetCodeStart);

		if (isAfterComment) {
			movedLines.unshift('//');
		}

		movedTargets.add(targetCodeStart);
		movedSources.add(comment.start);

		const linePrefix = text.slice(targetLineStart, targetCodeStart);

		edits.push(
			{
				conversions: [],
				end: targetCodeStart,
				movedLine: isAfterComment ? 1 : 0,
				source: { end: comment.end, start: comment.start },
				start: targetCodeStart,
				text: `${movedLines.join(`\n${linePrefix}`)}\n${linePrefix}`,
			},
			{
				conversions: [],
				end: comment.end,
				start: lineStart + code.trimEnd().length,
				text: '',
			}
		);
	}

	return edits;
}

/**
 * Finds where to insert a moved comment without turning it into JSX text.
 * Returns the start of the target line and the offset where its code begins.
 */
function findTargetLine(
	text: string,
	codeStart: number,
	{ jsxElementRanges, jsxTextRanges }: FoundComments
): [number, number] {
	let lineStart = text.lastIndexOf('\n', codeStart - 1) + 1;
	let targetStart = codeStart;
	let textRange = findRange(targetStart, jsxTextRanges);

	while (textRange) {
		const element = findJSXElement(textRange, jsxElementRanges);

		lineStart = text.lastIndexOf('\n', element.start - 1) + 1;
		targetStart =
			lineStart + /^[ \t]*/.exec(text.slice(lineStart))![0].length;
		textRange = findRange(targetStart, jsxTextRanges);
	}

	return [lineStart, targetStart];
}

/**
 * Returns the innermost JSX element or fragment that holds a range of JSX text.
 */
function findJSXElement(
	range: TextRange,
	elements: ReadonlyArray<TextRange>
): TextRange {
	// JSX text always sits inside an element or a fragment.
	return elements
		.filter(
			(element) => element.start < range.start && range.end <= element.end
		)
		.toSorted((a, b) => b.start - a.start)[0]!;
}

/**
 * Returns the range that an offset falls inside or at the end of.
 */
function findRange(
	offset: number,
	ranges: ReadonlyArray<TextRange>
): TextRange | undefined {
	return ranges.find(({ end, start }) => start < offset && offset <= end);
}

/**
 * Checks whether a directive’s list continues on the next `//` line.
 */
export function isContinuedList(text: string, nextLine: string): boolean {
	return (
		isBlockDirectiveInAnyCase(text) &&
		LIST_DIRECTIVE_PATTERN.test(text) &&
		// ESLint ends the list where a `--` description starts.
		!/\s-{2,}\s/.test(text) &&
		(CONTINUED_DIRECTIVE_PATTERN.test(text) ||
			INDENTED_LINE_PATTERN.test(nextLine))
	);
}

/**
 * Returns all comment ranges, including inline block comments.
 */
function getAllComments({
	blockCommentRanges,
	comments,
}: FoundComments): TextRange[] {
	return [...comments, ...blockCommentRanges];
}

/**
 * Returns the previous line’s starting offset, or `0` on the first line.
 */
function getPreviousLineStart(text: string, lineStart: number): number {
	// `lastIndexOf` treats a negative position as `0`, so it would find the
	// newline at offset `0` again.
	return lineStart > 1 ? text.lastIndexOf('\n', lineStart - 2) + 1 : 0;
}

/**
 * Returns a comment ending on the previous line that holds a directive covering
 * the line below it, which a moved comment could separate from its code.
 */
export function findDirectiveAbove(
	text: string,
	lineStart: number,
	found: FoundComments
): TextRange | undefined {
	const previousLineStart = getPreviousLineStart(text, lineStart);
	const followsSuppression = isBelowPhysicalSuppression(text, lineStart);

	return getAllComments(found).find(
		({ end, start }) =>
			end >= previousLineStart &&
			end < lineStart &&
			(followsSuppression || isNextLineDirective(text.slice(start, end)))
	);
}

/**
 * Returns the directive a moved comment could separate from this line’s code.
 */
function findCoveringDirective(
	text: string,
	lineStart: number,
	found: FoundComments
): TextRange | undefined {
	return (
		findDirectiveAbove(text, lineStart, found) ??
		findCoverageHintAbove(text, lineStart, found)
	);
}

/**
 * Returns a coverage hint separated from this line’s code by blank lines.
 * Vitest’s V8 coverage still applies the hint unless a comment intervenes.
 */
function findCoverageHintAbove(
	text: string,
	lineStart: number,
	found: FoundComments
): TextRange | undefined {
	let index = lineStart;

	while (index > 0 && /\s/.test(text[index - 1]!)) {
		index -= 1;
	}

	if (text.slice(index, lineStart).split('\n').length < 3) {
		return undefined;
	}

	const hint = findRange(index, getCoverageHints(text, found));

	if (hint === undefined) {
		return undefined;
	}

	const leadingSpace = /\s*/y;
	leadingSpace.lastIndex = lineStart;
	leadingSpace.exec(text);

	return getAllComments(found).some(
		({ start }) => start === leadingSpace.lastIndex
	)
		? undefined
		: hint;
}

const coverageHints = new WeakMap<FoundComments, TextRange[]>();

/**
 * Lists the ranges of coverage hints the plugin keeps with the next node.
 */
function getCoverageHints(text: string, found: FoundComments): TextRange[] {
	let hints = coverageHints.get(found);

	if (hints === undefined) {
		hints = getAllComments(found).filter(({ end, start }) =>
			isNextNodeCoverageHint(text.slice(start, end))
		);
		coverageHints.set(found, hints);
	}

	return hints;
}

/**
 * Checks the preceding physical lines for a next-line suppression.
 */
export function isBelowPhysicalSuppression(
	text: string,
	lineStart: number,
	endOfLine?: ParserOptions['endOfLine']
): boolean {
	if (lineStart === 0) {
		return false;
	}

	const previousStart = getPreviousLineStart(text, lineStart);
	const lineBeforeBlank =
		endOfLine !== undefined &&
		endOfLine !== 'crlf' &&
		previousStart > 0 &&
		previousStart === lineStart - 1
			? text.slice(
					getPreviousLineStart(text, previousStart),
					previousStart - 1
				)
			: undefined;

	return hasPhysicalNextLineSuppression(
		text.slice(previousStart, lineStart - 1),
		lineBeforeBlank
	);
}

/**
 * Returns a `//` comment that Prettier prints on a line of its own and that
 * ends on the line before the one that starts at an offset.
 */
function findOwnLineCommentAbove(
	text: string,
	lineStart: number,
	{ comments }: FoundComments
): FoundComment | undefined {
	const previousLineStart = getPreviousLineStart(text, lineStart);

	return comments.find(
		({ end, isTrailing, start }) =>
			!isTrailing &&
			text.startsWith('//', start) &&
			end >= previousLineStart &&
			end < lineStart
	);
}

/**
 * Checks for a `no default` comment before the offset, skipping whitespace.
 */
function isAfterDefaultCaseComment(
	text: string,
	offset: number,
	found: FoundComments
): boolean {
	let index = offset;

	while (index > 0 && /\s/.test(text[index - 1]!)) {
		index -= 1;
	}

	const previous = getAllComments(found).find(
		({ end, start }) => start < index && index <= end
	);

	return (
		previous !== undefined &&
		isDefaultCaseComment(text.slice(previous.start, previous.end))
	);
}

const commentIndexes = new WeakMap<FoundComments, CommentIndex>();

/**
 * Indexes comment ranges so scans can skip comments in either direction.
 */
function getCommentIndex(found: FoundComments): CommentIndex {
	const cached = commentIndexes.get(found);

	if (cached !== undefined) {
		return cached;
	}

	const byStart = new Map(
		getAllComments(found).map((comment) => [comment.start, comment])
	);
	const starts = [...byStart.keys()].toSorted((a, b) => a - b);
	const index: CommentIndex = {
		findAround: (offset) => {
			let low = 0;
			let high = starts.length;

			// Comments don’t overlap. Only the last comment starting before the
			// offset can contain the preceding character.
			while (low < high) {
				const middle = Math.floor((low + high) / 2);

				if (starts[middle]! < offset) {
					low = middle + 1;
				} else {
					high = middle;
				}
			}

			const comment = low > 0 ? byStart.get(starts[low - 1]!) : undefined;

			return comment !== undefined && offset <= comment.end
				? comment
				: undefined;
		},
		findAt: (offset) => byStart.get(offset),
	};

	commentIndexes.set(found, index);
	return index;
}

/**
 * Skips whitespace from the given offset, stopping at a line feed.
 */
function skipLineSpace(text: string, offset: number): number {
	const spacePattern = /[^\S\n]*/y;
	spacePattern.lastIndex = offset;
	spacePattern.exec(text);
	return spacePattern.lastIndex;
}

/**
 * Skips whitespace and comments, stopping at code or LF outside comments.
 */
function findCodeOnLine(
	text: string,
	offset: number,
	found: FoundComments
): number {
	const comments = getCommentIndex(found);
	let index = offset;

	for (;;) {
		index = skipLineSpace(text, index);

		const comment = comments.findAt(index);

		if (comment === undefined) {
			return index;
		}

		index = comment.end;
	}
}

/**
 * Checks whether a switch label’s colon is the last token before the offset.
 */
function isAfterEmptyClause(
	text: string,
	offset: number,
	found: FoundComments
): boolean {
	const comments = getCommentIndex(found);
	let index = offset;

	for (;;) {
		while (index > 0 && /\s/.test(text[index - 1]!)) {
			index -= 1;
		}

		const previous = comments.findAround(index);

		if (previous === undefined) {
			return text[index - 1] === ':';
		}

		index = previous.start;
	}
}

/**
 * Checks whether a move at a switch boundary could hide a fall-through marker
 * or let reflow create one. Skips empty `//` lines and excludes trailing
 * comments that already moved.
 */
function isAfterFallThrough(
	text: string,
	offset: number,
	found: FoundComments,
	movedSources: ReadonlySet<number>,
	protectedComments: ReadonlySet<number>
): boolean {
	let index = offset;

	for (;;) {
		while (index > 0 && /\s/.test(text[index - 1]!)) {
			index -= 1;
		}

		const lineStart = text.lastIndexOf('\n', index - 1) + 1;

		if (!/^[ \t]*\/{2,}$/.test(text.slice(lineStart, index))) {
			break;
		}

		index = lineStart;
	}

	const previous = getAllComments(found).find(
		({ end, start }) => start < index && index <= end
	);

	return (
		previous !== undefined &&
		!movedSources.has(previous.start) &&
		(protectedComments.has(previous.start) ||
			hasFallThroughPhrase(text.slice(previous.start, previous.end)))
	);
}

/**
 * Returns whether an offset falls inside or at the end of a string, template
 * text, or block comment.
 */
function isInsideText(
	offset: number,
	ranges: ReadonlyArray<TextRange>
): boolean {
	return findRange(offset, ranges) !== undefined;
}
