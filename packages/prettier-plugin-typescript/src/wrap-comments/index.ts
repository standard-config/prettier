import type { ParserOptions } from 'prettier';
import type { FoundComment, FoundComments } from '../find-comments/index.ts';
import type {
	CommentEdit,
	Conversion,
	ParserName,
	PluginOptions,
	TextEdit,
} from '../types/index.d.ts';
import {
	createVimModelineGuard,
	hasEditorModeline,
	hasEffectfulVimModeline,
	hasEmacsLocalVariables,
	keepVimModelineChanges,
	splitVimModelineReflow,
} from '@standard-config/utilities/editor-directives';
import formatCommentBlock, {
	findLiteralBlockLines,
} from '@standard-config/utilities/format-comment-block';
import {
	hasCSpellDirective,
	hasCSpellNextLineSuppression,
	hasPhysicalNextLineSuppression,
} from '@standard-config/utilities/line-suppressions';
import {
	BLOCK_DIRECTIVE_PATTERN,
	CONFIGURATION_COMMENT_PATTERN,
	EXACT_FALL_THROUGH_PATTERN,
} from '../constants/index.ts';
import createCommentSyntax, {
	getFlowPragmaHeader,
	hasFallThroughMarker,
	hasFallThroughPhrase,
	hasFlowPragma,
	hasJetBrainsDirective,
	hasLineSuppression,
	hasSameLineLintDirective,
	hasSplitFallThroughPhrase,
	hasTypeScriptLineSuppression,
	isNextLineDirective,
	preservesJSHintConfiguration,
} from '../create-comment-syntax/index.ts';
import findComments, { formatCode } from '../find-comments/index.ts';
import formatBlockComment from '../format-block-comment/index.ts';
import mapCursor from '../map-cursor/index.ts';
import moveTrailingComments, {
	findDirectiveAbove,
	isBelowPhysicalSuppression,
	isContinuedList,
} from '../move-trailing-comments/index.ts';

type GroupContext = {
	found: FoundComments;
	/**
	 * Offsets of comments that stay `//` comments.
	 */
	keptStarts: ReadonlySet<number>;
};

const EMPTY_LINE_PATTERN = /^\/+[ \t]*$/;

/**
 * Reflows comments on lines of their own, using the print width as a target.
 * When `tsCommentWrap` is `all`, also moves eligible trailing `//` comments
 * onto their own lines. Converts supported `//` directives to block comments
 * when their tools read them in that form.
 */
export default async function wrapComments(
	originalText: string,
	name: ParserName,
	options: ParserOptions
): Promise<string> {
	if (!/\/[*/]/.test(originalText)) {
		return originalText;
	}

	let text = originalText;
	let found = await findComments(text, name, options);

	const normalize = async () => {
		({ cursorOffset: options.cursorOffset, text } = await formatCode(
			text,
			name,
			options
		));
		found = await findComments(text, name, options);
	};

	// Prettier can change the code beside a trailing comment or collapse blank
	// lines after a CSpell suppression. Reflow uses the printed positions
	if (
		found.hasRelocatedLineComment ||
		hasEffectfulVimModeline(text) ||
		((options as PluginOptions).tsCommentWrap !== 'full-line' &&
			found.hasRewrittenLines) ||
		(options.endOfLine !== 'crlf' && hasUnnormalizedCSpellGap(text))
	) {
		await normalize();

		// Once Prettier joins an opening brace to the preceding code, the next
		// pass can put the comment on its own line
		if (found.hasRelocatedLineComment) {
			await normalize();
		}
	}

	const { comments } = found;
	const ownLineComments = comments.filter(({ isTrailing }) => !isTrailing);
	const lineComments = ownLineComments.filter(({ start }) =>
		text.startsWith('//', start)
	);
	const groups = groupComments(text, lineComments);
	const indentations = new Map<number, string>();
	const keptStarts = new Set<number>();
	const createEditsFrom = (startOffset = 0) =>
		createEdits(
			text,
			groups.flatMap((group) => {
				if (group[0]!.start >= startOffset) {
					return [group];
				}

				const firstProse = group.findIndex(
					({ end, start }) =>
						start >= startOffset &&
						!EMPTY_LINE_PATTERN.test(text.slice(start, end))
				);
				return firstProse === -1 ? [] : [group.slice(firstProse)];
			}),
			ownLineComments.filter(
				({ start }) =>
					start >= startOffset && text.startsWith('/*', start)
			),
			options,
			{ found, indentations, keptStarts, startOffset }
		);
	const flowHeader = hasFlowPragma(text)
		? getFlowPragmaHeader(text)
		: undefined;
	const preservesModelines = createVimModelineGuard(text);

	const createAllEdits = async () => {
		let edits = createEditsFrom();

		// Flow limits how many header tokens it reads. If a pragma changes
		// position, preserve the header through the last pragma
		if (
			flowHeader?.end &&
			flowHeader.positions.join(',') !==
				getFlowPragmaHeader(applyEdits(text, edits)).positions.join(',')
		) {
			edits = createEditsFrom(flowHeader.end);
		}

		return preservesModelines
			? keepModelineEdits(text, edits, async (candidate) => {
					const output = applyEdits(text, candidate);

					if (
						!preservesModelines(output) ||
						(flowHeader?.end &&
							flowHeader.positions.join(',') !==
								getFlowPragmaHeader(output).positions.join(','))
					) {
						return false;
					}

					const printed = await formatCode(output, name, options);
					return preservesModelines(printed.text);
				})
			: edits;
	};

	let edits = await createAllEdits();

	// Prettier can print a block comment inline in an otherwise empty object,
	// or join the lines around one that follows code, which may change the code
	// a directive covers. Format the edited code again and keep directives as
	// `//` if they wouldn’t stay where they were. Moved comments reflow at the
	// indentation where they print, or stay in place if Prettier would print
	// them after code again
	for (;;) {
		const { conversions, moves } = findEditedOffsets(edits);

		if (conversions.length === 0 && moves.length === 0) {
			break;
		}

		const { comments: editedComments, lineEndComments } =
			await findComments(applyEdits(text, edits), name, options);
		const ownLineComments = new Map(
			editedComments
				.filter(({ isTrailing }) => !isTrailing)
				.map((comment) => [comment.start, comment])
		);
		let rejectedConversion = false;

		for (const { isTrailing, offset, start } of conversions) {
			const original = found.lineEndComments.get(start);
			const printed = lineEndComments.get(offset);

			// A conversion can split the code on a suppressed line even when
			// the converted comment still prints at the end of a line
			if (
				isTrailing
					? printed === undefined ||
						(original?.hasSameLineSuppression === true &&
							printed.prefix !== original.prefix)
					: !ownLineComments.has(offset)
			) {
				keptStarts.add(start);
				rejectedConversion = true;
			}
		}

		for (const { offset, start } of moves) {
			const movedComment = ownLineComments.get(offset);

			if (movedComment) {
				indentations.set(start, movedComment.indentation);
			} else {
				keptStarts.add(start);
			}
		}

		if (keptStarts.size > 0 || indentations.size > 0) {
			edits = await createAllEdits();
		}

		// Rejecting a conversion can change where nearby edits print
		if (!rejectedConversion) {
			break;
		}
	}

	options.cursorOffset = mapCursor(
		text,
		edits,
		options.cursorOffset as number
	);

	return applyEdits(text, edits);
}

/**
 * Keeps each moved comment and its deletion together when testing edits.
 */
async function keepModelineEdits(
	text: string,
	commentEdits: CommentEdit[],
	preservesModelines: (edits: CommentEdit[]) => Promise<boolean>
): Promise<CommentEdit[]> {
	const edits = commentEdits.flatMap<CommentEdit>((edit) => {
		const source = text.slice(edit.start, edit.end);

		if (edit.source !== undefined || !hasEffectfulVimModeline(source)) {
			return edit;
		}

		return splitVimModelineReflow(source, edit.text).map((part) => {
			const start = edit.start + part.start;
			const end = edit.start + part.end;
			const lineOffset =
				edit.text.slice(0, part.outputStart).split('\n').length - 1;
			const conversions = edit.conversions
				.filter(
					(conversion) =>
						start <= conversion.start && conversion.start < end
				)
				.map(({ isTrailing, line, start }) => ({
					isTrailing,
					line: line - lineOffset,
					start,
				}));

			return { conversions, end, start, text: part.text };
		});
	});
	const moveEnds = new Set(
		edits.flatMap(({ source }) => (source ? [source.end] : []))
	);
	const groups = Map.groupBy(
		edits,
		(edit) =>
			edit.source?.end ??
			(edit.text === '' && moveEnds.has(edit.end) ? edit.end : edit)
	);

	const select = (changes: ReadonlyArray<CommentEdit[]>) => {
		const kept = new Set(changes.flat());
		return edits.filter((edit) => kept.has(edit));
	};

	const kept = await keepVimModelineChanges(
		[...groups.values()],
		async (changes) => preservesModelines(select(changes))
	);

	return select(kept);
}

/**
 * Finds CSpell markers above blank lines that Prettier can collapse to one
 * empty line, bringing the following line into the suppression’s range.
 */
function hasUnnormalizedCSpellGap(text: string): boolean {
	return text
		.matchAll(/\n(?:[ \t]+\n|\n[ \t]*\n)/g)
		.some(({ index }) =>
			hasCSpellNextLineSuppression(
				text.slice(text.lastIndexOf('\n', index - 1) + 1, index)
			)
		);
}

/**
 * Applies edits ordered by their starting positions.
 */
function applyEdits(text: string, edits: ReadonlyArray<TextEdit>): string {
	return edits
		.toReversed()
		.reduce(
			(result, edit) =>
				result.slice(0, edit.start) +
				edit.text +
				result.slice(edit.end),
			text
		);
}

/**
 * Collects comment formatting changes in source order, including the edits that
 * move trailing comments.
 */
function createEdits(
	text: string,
	groups: ReadonlyArray<ReadonlyArray<FoundComment>>,
	blockComments: ReadonlyArray<FoundComment>,
	options: ParserOptions,
	context: GroupContext & {
		indentations: ReadonlyMap<number, string>;
		startOffset: number;
	}
): CommentEdit[] {
	// Moving a comment between a paragraph and its switch boundary could let
	// the next run reflow a protected fall-through phrase
	const protectedComments = new Set<number>();
	const groupEdits = groups.map((group) => {
		const { protectsFallThrough, ...formatted } = formatGroup(
			text,
			group,
			options,
			context
		);

		if (protectsFallThrough) {
			const terminal = group.findLast(
				({ end, start }) =>
					!EMPTY_LINE_PATTERN.test(text.slice(start, end))
			)!;
			protectedComments.add(terminal.start);
		}

		return { ...formatted, end: group.at(-1)!.end, start: group[0]!.start };
	});
	const blockEdits = blockComments.flatMap(({ end, indentation, start }) => {
		const comment = text.slice(start, end);
		const lineStart = text.lastIndexOf('\n', start - 1) + 1;
		const isFallThroughPosition = isAtFallThroughPosition(
			text,
			end,
			context.found
		);

		if (
			isBelowPhysicalSuppression(text, lineStart, options.endOfLine) ||
			findDirectiveAbove(text, lineStart, context.found) !== undefined ||
			(isFallThroughPosition && hasFallThroughMarker(comment))
		) {
			return [];
		}

		const formatted = formatBlockComment(comment, {
			indentation,
			printWidth: options.printWidth,
			tabWidth: options.tabWidth,
		});

		if (formatted === undefined) {
			return [];
		}

		if (isFallThroughPosition && hasFallThroughMarker(formatted)) {
			protectedComments.add(start);
			return [];
		}

		return [{ conversions: [], end, start, text: formatted }];
	});
	const moves =
		(options as PluginOptions).tsCommentWrap === 'full-line'
			? []
			: moveTrailingComments(text, context.found, options, {
					indentations: context.indentations,
					keptStarts: context.keptStarts,
					protectedComments,
					startOffset: context.startOffset,
				});
	const movedStarts = new Set(
		moves.filter(({ source }) => source).map(({ start }) => start)
	);
	const separatedStarts = new Set<number>();
	const edits: CommentEdit[] = [
		...moves,
		...groupEdits.map((edit) =>
			formatGroupAboveMoves(text, edit, movedStarts, separatedStarts)
		),
		...blockEdits,
	]
		.filter((edit) => edit.text !== text.slice(edit.start, edit.end))
		.toSorted((a, b) => a.start - b.start);

	// Only the first comment moved above a line can need an empty `//` line
	// before it to separate it from existing comments, and only the last can
	// need one after it
	const movedEdits = edits.filter(({ source }) => source);
	const firstMoves = new Map(
		movedEdits.toReversed().map((edit) => [edit.start, edit])
	);
	const lastMoves = new Map(movedEdits.map((edit) => [edit.start, edit]));

	return edits.map((edit) => {
		let result = edit;

		if (
			firstMoves.get(edit.start) === edit &&
			separatedStarts.has(edit.start)
		) {
			const linePrefix = edit.text.slice(edit.text.lastIndexOf('\n') + 1);

			result = {
				...result,
				movedLine: 1,
				text: `//\n${linePrefix}${result.text}`,
			};
		}

		return lastMoves.get(edit.start) === edit
			? separateMovedComments(text, result, edits)
			: result;
	});
}

/**
 * Adjusts spacing above moved comments to preserve groups on the next run.
 */
function formatGroupAboveMoves(
	text: string,
	{
		endsWithCoveredEmptyLine = false,
		...edit
	}: CommentEdit & { endsWithCoveredEmptyLine?: boolean },
	movedStarts: ReadonlySet<number>,
	separatedStarts: Set<number>
): CommentEdit {
	const nextLinePattern = /[ \t]*\n?[ \t]*/y;
	nextLinePattern.lastIndex = edit.end;
	const codeStart = edit.end + nextLinePattern.exec(text)![0].length;

	if (endsWithCoveredEmptyLine || !movedStarts.has(codeStart)) {
		return edit;
	}

	const lines = edit.text.split('\n');
	const lastIndex = lines.findLastIndex(
		(line) => !EMPTY_LINE_PATTERN.test(line)
	);

	if (lastIndex === -1) {
		return { conversions: [], end: codeStart, start: edit.start, text: '' };
	}

	if (!lines[lastIndex]!.startsWith('//')) {
		return { ...edit, text: lines.slice(0, lastIndex + 1).join('\n') };
	}

	if (lastIndex === lines.length - 1) {
		separatedStarts.add(codeStart);
	}

	return edit;
}

/**
 * Adds an empty `//` line after the comments moved above a `//` comment that
 * stays `//` once its group is formatted, which would otherwise join the two on
 * the next run.
 */
function separateMovedComments(
	text: string,
	edit: CommentEdit,
	edits: ReadonlyArray<CommentEdit>
): CommentEdit {
	// The group edit, if any, starts where the moved comments are inserted
	const groupEdit = edits.find(
		({ source, start }) => start === edit.start && !source
	);

	if (!(groupEdit?.text ?? text.slice(edit.start)).startsWith('//')) {
		return edit;
	}

	const linePrefix = edit.text.slice(edit.text.lastIndexOf('\n') + 1);

	return { ...edit, text: `${edit.text}//\n${linePrefix}` };
}

/**
 * Returns the original and edited offsets of each converted comment and each
 * comment moved to another line.
 */
function findEditedOffsets(edits: ReadonlyArray<CommentEdit>): {
	conversions: Array<Omit<Conversion, 'line'> & { offset: number }>;
	moves: Array<{ offset: number; start: number }>;
} {
	const conversions: Array<Omit<Conversion, 'line'> & { offset: number }> =
		[];
	const moves: Array<{ offset: number; start: number }> = [];
	let shift = 0;

	for (const edit of edits) {
		const lineStarts = [0];

		for (
			let index = edit.text.indexOf('\n');
			index !== -1;
			index = edit.text.indexOf('\n', index + 1)
		) {
			lineStarts.push(index + 1);
		}

		for (const { isTrailing, line, start } of edit.conversions) {
			conversions.push({
				isTrailing,
				offset: edit.start + shift + lineStarts[line]!,
				start,
			});
		}

		if (edit.movedLine !== undefined) {
			const lineStart = lineStarts[edit.movedLine]!;

			moves.push({
				offset:
					edit.start +
					shift +
					lineStart +
					/^[ \t]*/.exec(edit.text.slice(lineStart))![0].length,
				start: edit.source!.start,
			});
		}

		shift += edit.text.length - (edit.end - edit.start);
	}

	return { conversions, moves };
}

/**
 * Groups comments on consecutive lines.
 */
function groupComments(
	text: string,
	comments: ReadonlyArray<FoundComment>
): FoundComment[][] {
	const groups: FoundComment[][] = [];

	for (const comment of comments) {
		const previousComment = groups.at(-1)?.at(-1);

		if (
			previousComment &&
			/^[ \t]*\n[ \t]*$/.test(
				text.slice(previousComment.end, comment.start)
			)
		) {
			groups.at(-1)!.push(comment);
		} else {
			groups.push([comment]);
		}
	}

	return groups;
}

/**
 * Checks whether this is the last comment before a case, default, or clause’s
 * closing brace where linters look for fall-through comments.
 */
function isAtFallThroughPosition(
	text: string,
	end: number,
	{ fallThroughOffsets }: FoundComments
): boolean {
	const nextCodePattern = /\S/g;
	nextCodePattern.lastIndex = end;
	return fallThroughOffsets.has(nextCodePattern.exec(text)?.index ?? -1);
}

/**
 * Checks whether a two-slash line can take a block closer without changing its
 * contents or a line-sensitive setting.
 */
function canConvertLine(line: string): boolean {
	const block = `/* ${line.replace(/^\/\/[ \t]*/, '')} */`;

	return (
		!hasLineSuppression(line) &&
		!hasEditorModeline(line) &&
		!hasFlowPragma(line) &&
		!hasJetBrainsDirective(line) &&
		/^\/\/(?!\/)/.test(line) &&
		!line.includes('*/') &&
		!hasCSpellDirective(block) &&
		preservesJSHintConfiguration(line, block) &&
		hasSameLineLintDirective(block) === hasSameLineLintDirective(line)
	);
}

/**
 * Formats a comment group and keeps its lines separate from surrounding code.
 */
function formatGroup(
	text: string,
	group: ReadonlyArray<FoundComment>,
	options: ParserOptions,
	{ found, keptStarts }: GroupContext
): {
	conversions: Conversion[];
	endsWithCoveredEmptyLine?: boolean;
	protectsFallThrough?: boolean;
	text: string;
} {
	const lines = group.map(({ end, start }) =>
		text.slice(start, end).trimEnd()
	);
	const { indentation } = group[0]!;
	const conversions: Conversion[] = [];
	const syntax = createCommentSyntax();

	if (
		lines.some((line) => syntax.isBlockKept(line)) ||
		hasEmacsLocalVariables(lines)
	) {
		return {
			conversions,
			text: text.slice(group[0]!.start, group.at(-1)!.end),
		};
	}

	const literalLines = findLiteralBlockLines(lines, syntax.marker);
	const lastIndex = lines.length - 1;
	const formattedLines: string[] = [];
	const keptConfigurations = new Set<number>();
	let block: string[] = [];
	let coveredEmptyLine: number | undefined;
	let protectsFallThrough = false;

	const lineStart = text.lastIndexOf('\n', group[0]!.start - 1) + 1;

	// Converting part of a directive’s list that continues on the next line
	// would apply only part of the setting, and reflowing could merge its
	// entries into the prose around them, so the list and the lines after it
	// stay as written
	let keptIndex = isBelowContinuedDirective(text, lineStart, lines[0]!, found)
		? 0
		: lines.findIndex(
				(line, index) =>
					index < lines.length - 1 &&
					!literalLines.has(index) &&
					isContinuedDirective(line, lines[index + 1]!)
			);

	// The empty lines before the list stay with it
	while (keptIndex > 0 && EMPTY_LINE_PATTERN.test(lines[keptIndex - 1]!)) {
		keptIndex -= 1;
	}

	if (keptIndex === 0) {
		return {
			conversions,
			text: text.slice(group[0]!.start, group.at(-1)!.end),
		};
	}

	// A next-line directive can sit above the group or end up outside the
	// following block after conversion
	const firstLineCovered =
		isBelowPhysicalSuppression(text, lineStart, options.endOfLine) ||
		findDirectiveAbove(text, lineStart, found) !== undefined;
	let isBelowDirective = firstLineCovered;

	const isCovered = (index: number): boolean => {
		if (index === 0) {
			return firstLineCovered;
		}

		const previous = lines[index - 1]!;
		return (
			isNextLineDirective(previous) ||
			hasPhysicalNextLineSuppression(previous)
		);
	};

	// Conversion requires exactly two leading slashes outside a literal block
	const canConvertSource = (index: number): boolean => {
		const line = lines[index]!;

		return (
			!literalLines.has(index) &&
			!keptStarts.has(group[index]!.start) &&
			!isCovered(index) &&
			canConvertLine(line)
		);
	};

	// ESLint’s `no-fallthrough` checks the last comment before a `case` or
	// `default`, or before the closing brace of a block that forms the clause
	const isFallThroughPosition = isAtFallThroughPosition(
		text,
		group[lastIndex]!.end,
		found
	);

	// TypeScript skips only empty lines and `//` lines between a suppression
	// and the code it covers, so keep later comments in the group as `//`
	let isAfterSuppression = isBelowSuppression(text, group[0]!.start);

	const convert = (commentText: string, start: number) => {
		conversions.push({
			isTrailing: false,
			line: formattedLines.length,
			start,
		});
		const comment = `/* ${commentText} */`;
		formattedLines.push(comment);
		isBelowDirective = isNextLineDirective(comment);
	};

	const shouldKeepEmptyAfter = (index: number): boolean => {
		const line = formattedLines[index] ?? '';

		return (
			conversions.at(-1)?.line === index ||
			hasPhysicalNextLineSuppression(line) ||
			isNextLineDirective(line) ||
			syntax.isDirective(line.replace(/^\/+[ \t]*/, ''))
		);
	};

	const flushBlock = (isFinal = false) => {
		const canEndWithFallThrough =
			isFinal && keptIndex === -1 && isFallThroughPosition;

		// Removing this empty `//` line would change the directive’s target
		if (isBelowDirective && EMPTY_LINE_PATTERN.test(block[0] ?? '')) {
			coveredEmptyLine = formattedLines.length;
			formattedLines.push('//');
		}

		if (block.some((line) => !EMPTY_LINE_PATTERN.test(line))) {
			const lastProseIndex = block.findLastIndex(
				(line) => !EMPTY_LINE_PATTERN.test(line)
			);
			const endsWithSplitPhrase =
				canEndWithFallThrough &&
				hasSplitFallThroughPhrase(
					block[lastProseIndex - 1] ?? '',
					block[lastProseIndex]!
				);
			const keepsLastLine =
				canEndWithFallThrough &&
				hasFallThroughPhrase(block[lastProseIndex]!);
			protectsFallThrough ||= endsWithSplitPhrase || keepsLastLine;
			const blockSyntax: typeof syntax =
				isBelowDirective ||
				keptConfigurations.size > 0 ||
				canEndWithFallThrough
					? {
							...syntax,
							// The directive above covers the first line
							isLineKept: (texts, index, lines) =>
								(isBelowDirective && index === 0) ||
								keptConfigurations.has(index) ||
								(keepsLastLine && index === lastProseIndex) ||
								syntax.isLineKept(texts, index, lines),
						}
					: syntax;

			formattedLines.push(
				...formatCommentBlock(
					block,
					{
						indentation,
						printWidth: options.printWidth,
						syntax: blockSyntax,
						tabWidth: options.tabWidth,
					},
					canEndWithFallThrough
						? (line) => {
								const protectsParagraph =
									endsWithSplitPhrase ||
									hasFallThroughMarker(line);
								protectsFallThrough ||= protectsParagraph;
								return protectsParagraph;
							}
						: undefined
				)
			);
		}

		const lastLine = formattedLines.at(-1) ?? '';

		// Keep an empty `//` that separates a directive from its new target or
		// hides a fall-through comment from ESLint
		if (
			EMPTY_LINE_PATTERN.test(block.at(-1) ?? '') &&
			(shouldKeepEmptyAfter(formattedLines.length - 1) ||
				(canEndWithFallThrough && hasFallThroughMarker(lastLine)))
		) {
			formattedLines.push('//');
		}

		block = [];
		keptConfigurations.clear();
		isBelowDirective = false;
	};

	for (const [index, line] of lines
		.slice(0, keptIndex === -1 ? undefined : keptIndex)
		.entries()) {
		const commentText = line.replace(/^\/+[ \t]*/, '');
		const isBlockDirective = BLOCK_DIRECTIVE_PATTERN.test(commentText);
		const isFallThrough =
			isFallThroughPosition &&
			index === lastIndex &&
			EXACT_FALL_THROUGH_PATTERN.test(commentText);

		if (
			!isAfterSuppression &&
			canConvertSource(index) &&
			(isBlockDirective || isFallThrough)
		) {
			flushBlock();
			convert(commentText, group[index]!.start);
		} else {
			// Reflow can complete a partial configuration directive and trigger
			// conversion on the next pass
			if (
				isBlockDirective &&
				CONFIGURATION_COMMENT_PATTERN.test(commentText) &&
				(keptStarts.has(group[index]!.start) ||
					(/^\/\/(?!\/)/.test(line) && !canConvertLine(line)))
			) {
				keptConfigurations.add(block.length);
			}

			block.push(line);
		}

		isAfterSuppression ||= hasTypeScriptLineSuppression(line);
	}

	flushBlock(true);
	formattedLines.push(
		...lines.slice(keptIndex === -1 ? lines.length : keptIndex)
	);

	return {
		conversions,
		endsWithCoveredEmptyLine:
			coveredEmptyLine === formattedLines.length - 1,
		protectsFallThrough,
		// Removing every line would leave a blank line in place of the comments
		text: (formattedLines.length > 0 ? formattedLines : ['//']).join('\n'),
	};
}

/**
 * Returns whether a `//` comment holds a directive whose list continues on the
 * `//` line after it.
 */
function isContinuedDirective(comment: string, nextLine: string): boolean {
	return (
		comment.startsWith('//') &&
		isContinuedList(comment.replace(/^\/\/[ \t]*/, ''), nextLine)
	);
}

/**
 * Returns whether this `//` line continues a directive’s list from the previous
 * `//` comment.
 */
function isBelowContinuedDirective(
	text: string,
	lineStart: number,
	line: string,
	{ comments }: FoundComments
): boolean {
	const previousLineStart = text.lastIndexOf('\n', lineStart - 2) + 1;

	return comments.some(
		({ end, start }) =>
			end >= previousLineStart &&
			end < lineStart &&
			isContinuedDirective(text.slice(start, end).trimEnd(), line)
	);
}

/**
 * Returns whether a TypeScript suppression comes before an offset, with only
 * empty lines and `//` comments in between, as TypeScript reads them.
 */
function isBelowSuppression(text: string, offset: number): boolean {
	let lineEnd = text.lastIndexOf('\n', offset - 1);

	while (lineEnd !== -1) {
		// `lastIndexOf` treats a negative position as `0`, so it would find the
		// newline at offset `0` again
		const lineStart =
			lineEnd > 0 ? text.lastIndexOf('\n', lineEnd - 1) + 1 : 0;
		const line = text.slice(lineStart, lineEnd);

		// TypeScript reads suppressions from `//` comments anywhere on a line
		// and from the last line of a block comment. For a one-line block
		// comment after code, that last line starts at `/*`
		if (
			/(?:^[ \t]*\**|\/\/\/?|\/\*+)\s*@ts-(?:expect-error|ignore)/.test(
				line
			)
		) {
			return true;
		}

		if (!/^[ \t]*(?:\/\/|$)/.test(line)) {
			return false;
		}

		lineEnd = lineStart - 1;
	}

	return false;
}
