import type {
	CommentBlockOptions,
	CommentSyntax,
} from '@standard-config/utilities/types';
import {
	hasEditorModeline,
	hasEmacsLocalVariables,
} from '@standard-config/utilities/editor-directives';
import formatCommentBlock, {
	fillCommentText,
	findLiteralBlockLines,
	findMultilineCodeSpanRanges,
	findReflowBoundaryLines,
	hasPipeOutsideInlineMarkup,
	isMarkdownLineKept,
	isUnsafeMarkdownReflow,
	LIST_MARKER_PATTERN,
	MARKDOWN_LIST_MARKER_PATTERN,
} from '@standard-config/utilities/format-comment-block';
import {
	hasCSpellDirective,
	hasPhysicalLineSuppression,
	hasPhysicalNextLineSuppression,
} from '@standard-config/utilities/line-suppressions';
import {
	BLOCK_DIRECTIVE_PATTERN,
	COVERAGE_RANGE_PATTERN,
} from '../constants/index.ts';
import {
	hasFlowPragma,
	hasJetBrainsDirective,
	hasJSHintConfiguration,
	hasLineSensitiveMarker,
	hasReactRefreshReset,
	hasSonarMarker,
} from '../create-comment-syntax/index.ts';

type BlockCommentOptions = {
	indentation: string;
	keepFirstLine?: boolean;
	printWidth: number;
	tabWidth: number;
};

type CodeSpanContext = {
	isDocComment: boolean;
	keepFirstLine: boolean;
	keptCloserContent?: string;
	keptOpenerContent?: string;
};

type MarkdownCommentBlockOptions = CommentBlockOptions & {
	getMarkdownBlock: NonNullable<CommentBlockOptions['getMarkdownBlock']>;
};

type Section = {
	lines: string[];
	tag?: string;
};

// Vitest strips the comment delimiters before reading these hints
const COVERAGE_HINT_PATTERN =
	/^\s*(?:c8|istanbul|v8)\s+ignore\s+(?:else|file|if|next)(?=\W|$)/;

const COVERAGE_HINT_PREFIX_PATTERN = /^(?:c8|istanbul|v8)[ \t]+ignore\b/;

const DOC_SYNTAX = {
	hasLineSensitiveMarker: hasBlockLineSensitiveMarker,
	isBlockKept: () => false,
	isDirective: () => false,
	isLineKept: (texts, index, lines) =>
		hasPhysicalNextLineSuppression(lines[index - 1] ?? '') ||
		isMarkdownBlock(texts, index),
	// Avoid breaks that introduce block tags, Markdown syntax, or suppressions
	isUnsafeLineStart: (word) =>
		/^(?:@|[-=]+$|\*{3,}$|_{3,}$)/.test(word) ||
		hasPhysicalLineSuppression(`* ${word}`),
	isUnsafeParagraphStart: () => false,
	isUnsafeReflow: (lines) =>
		lines.some(
			(line) =>
				COVERAGE_RANGE_PATTERN.test(line) ||
				hasCSpellDirective(line) ||
				hasEditorModeline(line) ||
				hasPhysicalLineSuppression(line) ||
				hasReactRefreshReset(line) ||
				THEMATIC_BREAK_PATTERN.test(line.replace(/^\*[ \t]*/, ''))
		),
	marker: '*',
} satisfies CommentSyntax;

const ESLINT_ARGUMENT_PATTERN =
	/^\s*(?:eslint-(?:disable(?:-next-line)?|enable|env)|exported|globals?)(?=\s|$)/u;

// Wrapped tag text gets four extra spaces after the usual `* ` prefix,
// following Google’s JavaScript style guide
const HANGING_INDENT = '    ';

// Joining a Markdown heading, quote, or rule with the lines around it would
// change how editors render it
const MARKDOWN_BLOCK_PATTERN =
	/^(?:#{1,6}(?:[ \t]|$)|(?:[*_-][ \t]*){3,}$|>|[-=]+[ \t]*$)/;

const MARKDOWN_FENCE_START_PATTERN = /^(?:`{3,}(?!.*`)|~{3,})/;

const MARKDOWN_QUOTE_PREFIX_PATTERN = /^(?: {0,3}>[ \t]?)+/;

const NAMED_TAGS = new Set([
	'arg',
	'argument',
	'callback',
	'param',
	'prop',
	'property',
	'template',
	'typeParam',
	'typedef',
]);

const OXLINT_RULE_LIST_PATTERN =
	/^\p{White_Space}*(?:eslint|oxlint)-(?:disable(?:-(?:next-)?line)?|enable)(?=\p{White_Space}|$)/u;

// Reflowing can stop Babel, Flow, Jest, Prettier, or Vitest from recognizing
// these pragmas
const PRAGMA_PATTERN =
	/^@(?:flow|format|jest-environment|jsx(?:Frag|ImportSource|Runtime)?|noflow|noformat|noprettier|prettier|vitest-environment)\b/;

// v8-to-istanbul reads these markers with the literal `/* ` opener
const RANGE_OPENER_PATTERN = /^\/\* [cv]8 ignore (?:start|stop)/;

// Deno and TSLint read the directive from the raw comment body
const RAW_LINT_DIRECTIVE_PATTERN =
	/^\s*(?:deno-lint-ignore(?=\s|$)|tslint:(?:disable|enable)(?:-(?:line|next-line))?(?=[:\s]|$))/;

// ESLint rule settings can span several lines in a block comment
const RULE_SETTING_PATTERN = /^eslint(?=[ \t]|$)/;

// A Markdown table’s body can contain rows without a `|` until an empty line or
// another block structure ends it
const TABLE_DELIMITER_PATTERN =
	/^(?=.*\|)\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;

// Require a tag boundary to avoid treating `@scope/package` and `@decorator()`
// as block tags
const TAG_PATTERN = /^@([A-Za-z][\w-]*)(?=[\s{]|$)/;

// A thematic break uses matching markers and can start inside a list item
const THEMATIC_BREAK_PATTERN =
	/^(?:(?:[*+-]|\d{1,9}[.)])[ \t]+)*?([*_-])(?:[ \t]*\1){2,}[ \t]*$/;

// v8-to-istanbul also accepts a literal opener followed by this prefix
const V8_NEXT_OPENER_PATTERN = /^\/\* [cv]8 ignore next/;

/**
 * Formats a block comment on lines of its own, or returns `undefined` when it
 * stays as written.
 */
export default function formatBlockComment(
	comment: string,
	options: BlockCommentOptions
): string | undefined {
	const isDocComment = /^\/\*\*(?![*/])/.test(comment);
	const commentLines = comment.split('\n');
	const firstLine = commentLines[0]!;
	const lastLine = commentLines.at(-1)!;

	// Banners keep their rows of `*`, and TypeScript reads a suppression from
	// the last line of a block comment
	if (
		comment.startsWith('/*!') ||
		comment.startsWith('/***') ||
		comment.endsWith('**/') ||
		/@(?:license|preserve)\b/.test(comment) ||
		/^[ \t]*[*/]*\s*@ts-(?:expect-error|ignore)/.test(lastLine) ||
		commentLines.some(hasEditorModeline) ||
		hasEmacsLocalVariables(commentLines) ||
		hasFlowPragma(comment) ||
		hasJetBrainsDirective(comment) ||
		hasReactRefreshReset(comment) ||
		(!isDocComment && commentLines.length === 1) ||
		commentLines.slice(1).some((line) => !line.trimStart().startsWith('*'))
	) {
		return undefined;
	}

	const contents = getContents(comment, isDocComment);
	const firstContent = contents[0]?.trim() ?? '';
	const rawContent = comment.slice(2, -2);
	const openerContent = isDocComment ? rawContent.slice(1) : rawContent;
	const keepOpener =
		RANGE_OPENER_PATTERN.test(comment) ||
		hasSonarMarker(rawContent) ||
		hasCSpellDirective(firstLine) ||
		hasPhysicalLineSuppression(firstLine) ||
		(options.keepFirstLine === true &&
			openerContent.split('\n', 1)[0]!.trim() !== '');
	const keptOpenerLines = keepOpener
		? commentLines.slice(
				0,
				isDocComment ? 1 : countLintArgumentLines(rawContent)
			)
		: [];

	if (keptOpenerLines.length === commentLines.length) {
		return undefined;
	}

	// Reflow can give prose a directive’s spelling on its first rendered line.
	// Check the raw comment for markers whose readers inspect it directly
	if (
		rawContent.trim() === 'prettier-ignore' ||
		RAW_LINT_DIRECTIVE_PATTERN.test(rawContent) ||
		hasJSHintConfiguration(comment) ||
		COVERAGE_HINT_PATTERN.test(openerContent) ||
		V8_NEXT_OPENER_PATTERN.test(comment) ||
		(!keepOpener &&
			BLOCK_DIRECTIVE_PATTERN.test(firstContent) &&
			firstContent !== 'prettier-ignore' &&
			!COVERAGE_HINT_PREFIX_PATTERN.test(firstContent) &&
			COVERAGE_RANGE_PATTERN.exec(firstContent)?.index !== 0) ||
		RULE_SETTING_PATTERN.test(firstContent) ||
		contents.some((content) => PRAGMA_PATTERN.test(content.trimStart()))
	) {
		return undefined;
	}

	// Moving the closer can change how a tool reads or applies a suppression
	const lineBeforeCloser = commentLines.at(-2) ?? '';
	const keptCloser =
		hasCSpellDirective(lastLine) ||
		hasPhysicalLineSuppression(lastLine) ||
		(lastLine
			.slice(0, -2)
			.replace(/^[ \t]*\*/, '')
			.trim() !== '' &&
			hasPhysicalNextLineSuppression(lineBeforeCloser))
			? ` ${lastLine.trimStart()}`
			: undefined;
	let keptCloserContent: string | undefined;

	if (keptCloser !== undefined) {
		keptCloserContent = contents.pop();

		if (contents.length === 0) {
			return undefined;
		}
	}

	const lines: string[] = [];
	// Keep the first tag in its section so its type or example stays intact
	const keepTagOpener =
		keepOpener && isDocComment && TAG_PATTERN.test(contents[0]!);
	let keptOpenerContent: string | undefined;

	if (keepOpener && !keepTagOpener) {
		const [opener] = contents.splice(0, keptOpenerLines.length);
		const firstBodyLine = contents.findIndex((content) => content !== '');

		if (firstBodyLine === -1) {
			return undefined;
		}

		if (firstBodyLine > 0) {
			contents.splice(0, firstBodyLine);
			lines.push('*');
		} else {
			keptOpenerContent = opener;
		}
	}

	const blockOptions: CommentBlockOptions = {
		indentation: `${options.indentation} `,
		printWidth: options.printWidth,
		syntax: DOC_SYNTAX,
		tabWidth: options.tabWidth,
	};

	const sections = isDocComment
		? splitSections(contents)
		: [{ lines: contents }];

	for (const [index, section] of sections.entries()) {
		const previousSection = sections[index - 1];
		const previousLine = previousSection
			? toCommentLine(previousSection.lines.at(-1)!)
			: (lines.at(-1) ?? keptOpenerLines.at(-1) ?? '');
		const followsSuppression = hasPhysicalNextLineSuppression(previousLine);

		if (
			previousSection &&
			section.tag !== previousSection.tag &&
			lines.at(-1) !== '*' &&
			!followsSuppression
		) {
			lines.push('*');
		}

		const keepFirstTagLine = keepTagOpener && index === 0;
		const formatted = formatSection(section, blockOptions, {
			isDocComment,
			keepFirstLine: keepFirstTagLine || followsSuppression,
			keptCloserContent:
				isDocComment && index === sections.length - 1
					? keptCloserContent
					: undefined,
			keptOpenerContent:
				isDocComment && index === 0 && section.tag === undefined
					? keptOpenerContent
					: undefined,
		});
		lines.push(...(keepFirstTagLine ? formatted.slice(1) : formatted));

		if (
			section.lines.at(-1) === '' &&
			hasPhysicalNextLineSuppression(
				toCommentLine(section.lines.findLast((line) => line !== '')!)
			)
		) {
			lines.push('*');
		}
	}

	if (
		keptCloser !== undefined &&
		contents.at(-1) === '' &&
		lines.at(-1) !== '*'
	) {
		lines.push('*');
	}

	const formatted = [
		...(keepOpener ? keptOpenerLines : [isDocComment ? '/**' : '/*']),
		...(lines.length > 0 || keepOpener ? lines : ['*']).map(
			(line) => ` ${line}`
		),
		keptCloser ?? ' */',
	].join('\n');

	// Prettier trims the line ends when it prints the formatted comment
	return hasFlowPragma(formatted.replaceAll(/[^\S\n]+$/gm, ''))
		? undefined
		: formatted;
}

/**
 * Checks for a directive or suppression that must stay with its line.
 */
function hasBlockLineSensitiveMarker(line: string): boolean {
	return (
		hasCSpellDirective(line) ||
		hasEditorModeline(line) ||
		hasLineSensitiveMarker(line) ||
		hasReactRefreshReset(line) ||
		hasPhysicalLineSuppression(line)
	);
}

/**
 * Counts the lines to keep when an opener includes multi-line lint arguments.
 */
function countLintArgumentLines(content: string): number {
	let separatorIndex: number | undefined;

	// Oxlint also reads ESLint directives. For those both accept, preserve the
	// arguments through ESLint’s separator, which requires more spacing
	if (ESLINT_ARGUMENT_PATTERN.test(content)) {
		separatorIndex = /(?<=\s)-{2,}(?=\s)/u.exec(content)?.index;
	} else if (OXLINT_RULE_LIST_PATTERN.test(content)) {
		separatorIndex = /--|(?<=\p{White_Space})-(?=\p{White_Space})/u.exec(
			content
		)?.index;
	} else {
		return 1;
	}

	return content.slice(0, separatorIndex).split('\n').length;
}

/**
 * Strips comment delimiters and gutters, leaving blank lines as empty strings.
 * Prettier strips trailing whitespace from plain block comments when printing.
 * Trims outer blank lines except for a trailing line covered by a suppression.
 */
function getContents(comment: string, isDocComment: boolean): string[] {
	const contents = comment
		.slice(isDocComment ? 3 : 2, -2)
		.split('\n')
		.map((line, index) => {
			const content = (
				index === 0 ? line : line.replace(/^[ \t]*\*/, '')
			).replace(/^ /, '');

			return isDocComment && content.trim() !== ''
				? content
				: content.trimEnd();
		});

	while (contents[0] === '') {
		contents.shift();
	}

	// Drop the closer’s empty line before checking for a suppressed blank line
	if (contents.at(-1) === '') {
		contents.pop();
	}

	while (
		contents.at(-1) === '' &&
		!hasPhysicalNextLineSuppression(toCommentLine(contents.at(-2)!))
	) {
		contents.pop();
	}

	return contents;
}

/**
 * Splits the lines of a doc comment into its description and block tags,
 * skipping literal Markdown blocks.
 */
function splitSections(contents: ReadonlyArray<string>): Section[] {
	const getMarkdownBlock = findMarkdownBlocks(contents, true);
	const sections: Section[] = [{ lines: [] }];

	for (const [index, content] of contents.entries()) {
		const tag =
			getMarkdownBlock(index) === 'literal'
				? undefined
				: TAG_PATTERN.exec(content)?.[1];

		if (tag) {
			sections.push({ lines: [content], tag });
		} else {
			sections.at(-1)!.lines.push(content);
		}
	}

	return sections[0]!.lines.length > 0 ? sections : sections.slice(1);
}

/**
 * Returns whether a line resembles a Markdown heading, quote, rule, or table
 * row that joining with surrounding lines could break.
 */
function isMarkdownBlock(texts: ReadonlyArray<string>, index: number): boolean {
	const text = texts[index]!;

	return (
		isMarkdownBoundary(text) ||
		hasPipeOutsideInlineMarkup(text) ||
		isInTable(texts, index)
	);
}

/**
 * Checks for a Markdown block that ends the current paragraph.
 */
function isMarkdownBoundary(text: string): boolean {
	return (
		MARKDOWN_BLOCK_PATTERN.test(text) || THEMATIC_BREAK_PATTERN.test(text)
	);
}

/**
 * Identifies literal Markdown lines and list item starts before reflow. When
 * splitting block tags, it tracks paragraph starts within each tag description.
 */
function findMarkdownBlocks(
	contents: ReadonlyArray<string>,
	splitTags = false
): MarkdownCommentBlockOptions['getMarkdownBlock'] {
	const items = new Set<number>();
	let paragraph: 'none' | 'plain' | 'quote' = 'none';
	let itemContentIndentation = 0;
	let previous = -1;

	const literalLines = findLiteralBlockLines(
		toCommentLines(contents),
		'*',
		(index) => {
			// Lines inside a literal block skip this callback
			if (index !== previous + 1) {
				paragraph = 'none';
				itemContentIndentation = 0;
			}

			previous = index;
			const line = contents[index]!;
			const text = line.trimStart();
			const tag = splitTags ? TAG_PATTERN.exec(line)?.[1] : undefined;

			if (tag !== undefined) {
				const [, description] = splitTagText(
					tag,
					line.slice(tag.length + 1).trim()
				);
				paragraph = description === '' ? 'none' : 'plain';
				itemContentIndentation = 0;
				return false;
			}

			const quote = MARKDOWN_QUOTE_PREFIX_PATTERN.exec(line);

			if (quote) {
				const quotedText = line.slice(quote[0].length).trimStart();
				paragraph =
					quotedText !== '' &&
					!isMarkdownBoundary(quotedText) &&
					!MARKDOWN_FENCE_START_PATTERN.test(quotedText)
						? 'quote'
						: 'none';
				itemContentIndentation = 0;
				return false;
			}

			if (text === '' || isMarkdownBoundary(text)) {
				paragraph = 'none';
				itemContentIndentation = 0;
				return false;
			}

			let indentation = 0;

			for (const whitespace of line.slice(0, line.length - text.length)) {
				indentation += whitespace === '\t' ? 4 - (indentation % 4) : 1;
			}

			const marker = MARKDOWN_LIST_MARKER_PATTERN.exec(text);
			const isSibling = indentation < itemContentIndentation;
			const relativeIndentation = indentation - itemContentIndentation;
			const hasText =
				marker !== null && marker[0].length < text.trimEnd().length;

			// A list can start outside a quotation or beside another item. To
			// interrupt a paragraph, both kinds of list need item content, and
			// ordered lists must start at 1
			if (
				marker &&
				relativeIndentation < 4 &&
				(paragraph !== 'plain' ||
					isSibling ||
					(hasText && /^(?:[*+-]|0*1[.)])$/.test(marker[1]!)))
			) {
				items.add(index);
				const labelWidth = marker[1]!.length;
				const padding = marker[0].length - labelWidth;
				itemContentIndentation =
					indentation +
					labelWidth +
					(hasText && padding <= 4 ? padding : 1);
				paragraph = hasText && padding <= 4 ? 'plain' : 'none';
				return true;
			}

			if (relativeIndentation < 4 && paragraph !== 'quote') {
				paragraph = 'plain';
			}

			return false;
		}
	);

	return (index) => {
		if (literalLines.has(index)) {
			return 'literal';
		}

		return items.has(index) ? 'item' : undefined;
	};
}

/**
 * Maps body line numbers to Markdown blocks, accounting for a preserved opener.
 */
function getMarkdownOptions(
	options: CommentBlockOptions,
	contents: ReadonlyArray<string>,
	context: CodeSpanContext
): MarkdownCommentBlockOptions {
	const getMarkdownBlock = findMarkdownBlocks(
		getSpanContents(contents, context)
	);
	const offset = context.keptOpenerContent === undefined ? 0 : 1;

	return {
		...options,
		getMarkdownBlock: (index) => getMarkdownBlock(index + offset),
	};
}

/**
 * Shifts the Markdown block lookup to the first line of a subsection.
 */
function offsetMarkdownBlocks(
	options: MarkdownCommentBlockOptions,
	offset: number
): MarkdownCommentBlockOptions {
	return {
		...options,
		getMarkdownBlock: (index) => options.getMarkdownBlock(index + offset),
	};
}

/**
 * Includes any preserved opener or closer text when scanning the comment body.
 */
function getSpanContents(
	contents: ReadonlyArray<string>,
	{ keptCloserContent, keptOpenerContent }: CodeSpanContext
): string[] {
	return [
		...(keptOpenerContent === undefined ? [] : [keptOpenerContent]),
		...contents,
		...(keptCloserContent === undefined ? [] : [keptCloserContent]),
	];
}

/**
 * Returns whether a line is the header row of a Markdown table or follows its
 * delimiter row with no empty line in between.
 */
function isInTable(texts: ReadonlyArray<string>, index: number): boolean {
	if (TABLE_DELIMITER_PATTERN.test(texts[index + 1] ?? '')) {
		return true;
	}

	for (
		let previous = index - 1;
		previous >= 0 && texts[previous] !== '';
		previous -= 1
	) {
		if (TABLE_DELIMITER_PATTERN.test(texts[previous]!)) {
			return true;
		}
	}

	return false;
}

/**
 * Keeps multi-line code spans intact where reflow meets a preserved line.
 */
function findProtectedCodeSpanLines(
	contents: ReadonlyArray<string>,
	context: CodeSpanContext,
	findReflowBoundaries: () => ReadonlySet<number>,
	getMarkdownBlock: CommentBlockOptions['getMarkdownBlock'],
	tag?: { line: string; markdownContents: ReadonlyArray<string> }
): Set<number> {
	const kept = new Set<number>();
	const { isDocComment, keepFirstLine, keptOpenerContent } = context;
	const offset = keptOpenerContent === undefined ? 0 : 1;
	const endOfContents = contents.length + offset;
	const scanned = getSpanContents(contents, context);
	const firstBacktick = scanned.findIndex((text) => text.includes('`'));

	if (
		firstBacktick === -1 ||
		firstBacktick === scanned.findLastIndex((text) => text.includes('`'))
	) {
		return kept;
	}

	const lines = toCommentLines(scanned);
	const literalLines = getMarkdownBlock
		? undefined
		: findLiteralBlockLines(lines, '*');

	if (tag !== undefined) {
		lines[offset] = toCommentLine(tag.line);
	}

	const keptLines = new Set<number>();
	const paragraphLines: string[] = [];
	let reflowBoundaries: ReadonlySet<number> | undefined;
	let quoteDepth = 0;
	let start = 0;

	for (let index = 0; index <= scanned.length; index += 1) {
		const line =
			tag?.markdownContents[index - offset] ?? scanned[index] ?? '';
		const quote = isDocComment
			? MARKDOWN_QUOTE_PREFIX_PATTERN.exec(line)
			: null;
		const depth = quote?.[0].replaceAll(/[ \t]/g, '').length ?? 0;
		const content = line.slice(quote?.[0].length ?? 0);
		const text = content.trim();
		paragraphLines.push(content);

		const block = getMarkdownBlock?.(index - offset);
		const isParagraphLine =
			text !== '' &&
			block !== 'literal' &&
			literalLines?.has(index) !== true &&
			!isMarkdownBoundary(text) &&
			(!quote || !MARKDOWN_FENCE_START_PATTERN.test(text));
		const startsList = getMarkdownBlock
			? block === 'item'
			: LIST_MARKER_PATTERN.test(text);

		// A quote can omit outer or inner markers on paragraph continuations
		if (!isParagraphLine || startsList || depth > quoteDepth) {
			if (keptLines.size > 0 || isDocComment) {
				for (const [first, last] of findMultilineCodeSpanRanges(
					paragraphLines.slice(start, index).join('\n')
				)) {
					if (isDocComment) {
						reflowBoundaries ??= findReflowBoundaries();
					}

					const end = start + last;
					let row = start + first;

					while (
						row <= end &&
						!keptLines.has(row) &&
						reflowBoundaries?.has(row - offset) !== true
					) {
						row += 1;
					}

					if (row > end) {
						continue;
					}

					for (
						let line = Math.max(start + first, offset);
						line <= end && line < endOfContents;
						line += 1
					) {
						kept.add(line - offset);
					}
				}
			}

			keptLines.clear();
			start = isParagraphLine ? index : index + 1;
			quoteDepth = isParagraphLine ? depth : 0;
		}

		if (!isParagraphLine) {
			continue;
		}

		const isTagLine = index === offset && tag !== undefined;
		const isLineKept =
			isDocComment &&
			(index < offset ||
				index >= endOfContents ||
				(index === offset
					? keepFirstLine
					: hasPhysicalNextLineSuppression(lines[index - 1]!)) ||
				hasBlockLineSensitiveMarker(lines[index]!));

		// Tag headings follow their own wrapping rules even with a bare pipe
		if (
			isLineKept ||
			(!isTagLine && (quote !== null || hasPipeOutsideInlineMarkup(text)))
		) {
			keptLines.add(index);
		}
	}

	return kept;
}

/**
 * Formats the description or one block tag of a comment as lines that start
 * with `*`.
 */
function formatSection(
	{ lines: contents, tag }: Section,
	options: CommentBlockOptions,
	spanContext: CodeSpanContext
): string[] {
	if (tag === undefined) {
		return formatSectionBody(contents, options, spanContext);
	}

	const [tagLine = '', ...rest] = contents;

	while (rest.at(-1) === '') {
		rest.pop();
	}

	// Examples hold code
	if (tag === 'example') {
		return toCommentLines([tagLine, ...rest]);
	}

	const tagText = tagLine.slice(tag.length + 1).trim();

	// Content after a tag on a line of its own reads as a block, as with
	// TSDoc’s `@remarks`
	if (tagText === '') {
		return rest.length > 0
			? [
					`* @${tag}`,
					...formatSectionBody(rest, options, {
						...spanContext,
						keepFirstLine: false,
					}),
				]
			: [`* @${tag}`];
	}

	// A type that continues past the line of its tag keeps its layout
	if (tagText.startsWith('{') && findClosingBracket(tagText) === -1) {
		return toCommentLines([tagLine, ...rest]);
	}

	// JSDoc reads a tag only at the start of a line, so a tag with a later line
	// that looks like a tag after its indentation keeps its layout
	if (rest.some((line) => TAG_PATTERN.test(line.trimStart()))) {
		return toCommentLines([tagLine, ...rest]);
	}

	// A delimiter row right below the tag makes its text a table header, which
	// wrapping would split
	if (TABLE_DELIMITER_PATTERN.test(rest[0]?.trim() ?? '')) {
		return toCommentLines([tagLine, ...rest]);
	}

	const [prefix, text] = splitTagText(tag, tagText);
	const markdownContents = [text, ...getTagMarkdownContents(rest)];
	const markdownOptions = getMarkdownOptions(
		options,
		markdownContents,
		spanContext
	);
	const tagPrefix = prefix === '' ? `* @${tag} ` : `* @${tag} ${prefix} `;
	const restTexts = rest.map((line) => line.trim());
	const restLines = toCommentLines(rest);
	const firstLine = toCommentLine(tagLine);
	const keepHeading =
		spanContext.keepFirstLine ||
		hasBlockLineSensitiveMarker(firstLine) ||
		isMarkdownLineKept(tagLine) ||
		isMarkdownLineKept(text) ||
		markdownOptions.getMarkdownBlock(0) === 'literal' ||
		THEMATIC_BREAK_PATTERN.test(text);
	const bodyStart = keepHeading
		? 0
		: restTexts.findIndex(
				(text, index) =>
					text === '' ||
					isMarkdownLineKept(rest[index]!) ||
					hasBlockLineSensitiveMarker(restLines[index]!) ||
					DOC_SYNTAX.isLineKept(restTexts, index, restLines) ||
					markdownOptions.getMarkdownBlock(index + 1) !== undefined
			);
	const spanLines = findProtectedCodeSpanLines(
		[text, ...rest],
		spanContext,
		() => {
			const body =
				bodyStart === -1
					? undefined
					: getHangingContents(rest.slice(bodyStart));
			return body === undefined
				? new Set<number>()
				: new Set(
						findReflowBoundaryLines(
							toCommentLines(body),
							getBodyOptions(
								offsetMarkdownBlocks(
									markdownOptions,
									bodyStart + 1
								),
								bodyStart === 0 &&
									hasPhysicalNextLineSuppression(firstLine)
							)
						)
							.values()
							.map((index) => bodyStart + index + 1)
					);
		},
		markdownOptions.getMarkdownBlock,
		{ line: tagLine, markdownContents }
	);
	const firstLineKept = keepHeading || spanLines.has(0);
	const paragraphEnd = firstLineKept
		? 0
		: rest.findIndex(
				(_, index) => index === bodyStart || spanLines.has(index + 1)
			);
	const paragraph = paragraphEnd === -1 ? rest : rest.slice(0, paragraphEnd);
	const remainder = paragraphEnd === -1 ? [] : rest.slice(paragraphEnd);

	const formatted = fillCommentText(
		[text, ...paragraph.map((line) => line.trim())].join(' ').trim(),
		tagPrefix,
		`*${HANGING_INDENT} `,
		options
	);

	return [
		...(firstLineKept ||
		DOC_SYNTAX.isUnsafeReflow(formatted) ||
		isUnsafeMarkdownReflow([
			formatted[0]!.slice(tagPrefix.length),
			...formatted.slice(1).map((line) => line.slice(1)),
		]) ||
		THEMATIC_BREAK_PATTERN.test(formatted[0]!.slice(tagPrefix.length))
			? toCommentLines([tagLine, ...paragraph])
			: formatted),
		...(remainder.some((line) => line !== '')
			? formatHangingBlock(
					remainder,
					offsetMarkdownBlocks(markdownOptions, paragraphEnd + 1),
					paragraphEnd === 0 &&
						hasPhysicalNextLineSuppression(firstLine),
					spanLines.size > 0
						? (index) => spanLines.has(paragraphEnd + index + 1)
						: undefined
				)
			: []),
	];
}

/**
 * Reflows the description or block below a standalone tag.
 */
function formatSectionBody(
	contents: ReadonlyArray<string>,
	options: CommentBlockOptions,
	spanContext: CodeSpanContext
): string[] {
	const lines = toCommentLines(contents);
	const markdownOptions = spanContext.isDocComment
		? getMarkdownOptions(options, contents, spanContext)
		: options;
	const spanLines = findProtectedCodeSpanLines(
		contents,
		spanContext,
		() =>
			findReflowBoundaryLines(
				lines,
				getBodyOptions(markdownOptions, spanContext.keepFirstLine)
			),
		markdownOptions.getMarkdownBlock
	);

	return formatBody(
		lines,
		markdownOptions,
		spanContext.keepFirstLine,
		spanLines.size > 0 ? (index) => spanLines.has(index) : undefined
	);
}

/**
 * Formats the paragraphs and lists that follow the first paragraph of a tag’s
 * text at the tag’s hanging indent, unless their lines mix it with the gutter.
 */
function formatHangingBlock(
	contents: ReadonlyArray<string>,
	options: MarkdownCommentBlockOptions,
	followsSuppression: boolean,
	isSpanLine?: (index: number) => boolean
): string[] {
	const body = getHangingContents(contents);

	if (body === undefined) {
		return toCommentLines(contents);
	}

	if (isSpanLine && contents.some((_, index) => isSpanLine(index))) {
		return formatHangingBlockAroundSpans(
			contents,
			options,
			followsSuppression,
			isSpanLine
		);
	}

	// Lines that all have the hanging indent lose it while they’re formatted,
	// keeping nested lists and fenced code indented relative to each other
	const lines = formatBody(
		toCommentLines(body),
		{ ...options, indentation: options.indentation + HANGING_INDENT },
		followsSuppression
	);

	// Restore a separator dropped during reflow. A fence already keeps its
	// blank lines. A tab after the gutter follows the hanging indent
	return [
		...(contents[0] === '' && lines[0] !== '*' ? ['*'] : []),
		...lines.map((line) =>
			line === '*'
				? line
				: `* ${HANGING_INDENT}${line.replace(/^\* ?/, '')}`
		),
	];
}

/**
 * Removes the tag’s hanging indent when all nonempty lines share it. Mixed
 * indentation stays as written because it could be Markdown nesting.
 */
function getHangingContents(
	contents: ReadonlyArray<string>
): ReadonlyArray<string> | undefined {
	const nonEmptyContents = contents.filter((content) => content !== '');
	const indentedCount = nonEmptyContents.filter((content) =>
		content.startsWith(HANGING_INDENT)
	).length;

	if (indentedCount === 0) {
		return contents;
	}

	return indentedCount === nonEmptyContents.length
		? contents.map((content) => content.slice(HANGING_INDENT.length))
		: undefined;
}

/**
 * Reads leading hanging lines as part of the tag description even when
 * preserved lines later return to the gutter.
 */
function getTagMarkdownContents(
	contents: ReadonlyArray<string>
): ReadonlyArray<string> {
	const body = getHangingContents(contents);

	if (body !== undefined) {
		return body;
	}

	const end = contents.findIndex((line) => !line.startsWith(HANGING_INDENT));

	return contents.map((line, index) =>
		index < end ? line.slice(HANGING_INDENT.length) : line
	);
}

/**
 * Adds the hanging indent to reflowable lines without changing the gutter
 * inside a code span that crosses a preserved line.
 */
function formatHangingBlockAroundSpans(
	contents: ReadonlyArray<string>,
	options: MarkdownCommentBlockOptions,
	followsSuppression: boolean,
	isSpanLine: (index: number) => boolean
): string[] {
	const formatted: string[] = [];
	let start = 0;

	for (let index = 0; index <= contents.length; index += 1) {
		if (index < contents.length && !isSpanLine(index)) {
			continue;
		}

		const prose = contents.slice(start, index);

		if (prose.some((line) => line !== '')) {
			formatted.push(
				...formatHangingBlock(
					prose,
					offsetMarkdownBlocks(options, start),
					start === 0
						? followsSuppression
						: hasPhysicalNextLineSuppression(
								toCommentLine(contents[start - 1]!)
							)
				)
			);
		}

		if (index < contents.length) {
			if (contents[index - 1] === '' && formatted.at(-1) !== '*') {
				formatted.push('*');
			}

			formatted.push(toCommentLine(contents[index]!));
		}

		start = index + 1;
	}

	return formatted;
}

/**
 * Turns texts into comment lines that start with `*`, leaving an empty text as
 * `*` alone.
 */
function toCommentLines(texts: ReadonlyArray<string>): string[] {
	return texts.map(toCommentLine);
}

/**
 * Adds the block comment gutter while preserving a tab after it.
 */
function toCommentLine(text: string): string {
	if (text === '') {
		return '*';
	}

	return text.startsWith('\t') ? `*${text}` : `* ${text}`;
}

/**
 * Reflows the body while keeping protected lines as written.
 */
function formatBody(
	lines: ReadonlyArray<string>,
	options: CommentBlockOptions,
	followsSuppression: boolean,
	isSpanLine?: (index: number) => boolean
): string[] {
	return formatCommentBlock(
		lines,
		getBodyOptions(options, followsSuppression, isSpanLine)
	);
}

/**
 * Combines the body’s keep rules for finding boundaries and reflowing text.
 */
function getBodyOptions(
	options: CommentBlockOptions,
	followsSuppression: boolean,
	isSpanLine?: (index: number) => boolean
): CommentBlockOptions {
	const { syntax } = options;
	return {
		...options,
		keepCodeSpanLine: isSpanLine,
		syntax: followsSuppression
			? {
					...syntax,
					isLineKept: (texts, index, lines) =>
						index === 0 || syntax.isLineKept(texts, index, lines),
				}
			: syntax,
	};
}

/**
 * Splits the text of a block tag into the type and name that stay on its first
 * line and the description that follows them.
 */
function splitTagText(tag: string, tagText: string): [string, string] {
	let rest = tagText;
	const prefixes: string[] = [];

	// The caller keeps tags as written when their type doesn’t close
	if (rest.startsWith('{') && !rest.startsWith('{@')) {
		const end = findClosingBracket(rest);

		prefixes.push(rest.slice(0, end + 1));
		rest = rest.slice(end + 1).trimStart();
	}

	if (NAMED_TAGS.has(tag) && !rest.startsWith('{@')) {
		const name = findTagName(tag, rest);

		if (name) {
			prefixes.push(name);
			rest = rest.slice(name.length).trimStart();
		}
	}

	return [prefixes.join(' '), rest];
}

/**
 * Returns the name at the start of a block tag’s text, such as an optional name
 * in brackets or the list of type parameters of `@template`.
 */
function findTagName(tag: string, text: string): string {
	if (text.startsWith('[')) {
		const end = findClosingBracket(text);

		if (end !== -1) {
			return text.slice(0, end + 1);
		}
	}

	const pattern = tag === 'template' ? /^[^\s,]+(?:\s*,\s*[^\s,]+)*/ : /^\S+/;

	return pattern.exec(text)?.[0] ?? '';
}

/**
 * Returns the offset of the bracket matching the one at the start of the text,
 * or `-1` if none is found. Skips quoted text without treating escaped quotes
 * as closing quotes.
 */
function findClosingBracket(text: string): number {
	const [opening] = text;
	const closing = opening === '{' ? '}' : ']';
	let depth = 0;
	let quote: string | undefined;

	for (let index = 0; index < text.length; index += 1) {
		const character = text[index];

		if (quote) {
			if (character === '\\') {
				index += 1;
			} else if (character === quote) {
				quote = undefined;
			}
		} else if (
			character === '"' ||
			character === "'" ||
			character === '`'
		) {
			quote = character;
		} else if (character === opening) {
			depth += 1;
		} else if (character === closing) {
			depth -= 1;

			if (depth === 0) {
				return index;
			}
		}
	}

	return -1;
}
