import type {
	CommentLayout,
	CommentUnit,
} from '@standard-config/utilities/format-comment-block';
import type { CommentSyntax } from '@standard-config/utilities/types';
import { hasEditorModeline } from '@standard-config/utilities/editor-directives';
import {
	FENCE_PATTERN,
	findLiteralBlockLines,
	findMultilineCodeSpanRanges,
	findReflowBoundaryLines,
	getCommentParagraph,
	getCommentUnits,
	hasPipeOutsideInlineMarkup,
	isMarkdownLineKept,
	isUnsafeMarkdownReflow,
	LIST_MARKER_PATTERN,
	MARKDOWN_LIST_MARKER_PATTERN,
} from '@standard-config/utilities/format-comment-block';
import {
	hasCSpellDirective,
	hasCSpellLineSuppression,
	hasCSpellNextLineSuppression,
	hasPhysicalLineSuppression,
	hasPhysicalNextLineSuppression,
} from '@standard-config/utilities/line-suppressions';
import {
	COVERAGE_RANGE_PATTERN,
	LEGAL_TAG_PATTERN,
	TOUCHING_BLOCK_COMMENT_BOUNDARY,
} from '../constants/index.ts';
import {
	hasClosingLineSuppression,
	hasFallThroughMarker,
	hasFlowPragma,
	hasLineSensitiveMarker,
	hasReactRefreshReset,
	hasSonarMarker,
	isBlockDirectiveInAnyCase,
	isDefaultCaseComment,
	trimDirectiveWhitespace,
} from '../create-comment-syntax/index.ts';

type BlockCommentOptions = {
	isFallThroughPosition?: boolean;
	tabWidth: number;
};

type MarkdownCommentLayout = CommentLayout & {
	getMarkdownBlock: NonNullable<CommentLayout['getMarkdownBlock']>;
};

type Section = {
	lines: string[];
	tag?: string;
};

// Vitest strips the comment delimiters before reading these hints.
const COVERAGE_HINT_PATTERN =
	/^\s*(?:c8|istanbul|v8)\s+ignore\s+(?:else|file|if|next)(?=\W|$)/i;

const COVERAGE_HINT_PREFIX_PATTERN = /^(?:c8|istanbul|v8)[ \t]+ignore\b/i;

const DOC_COMMENT_PATTERN = /^\/\*\*(?![*/])/;

const DOC_SYNTAX = {
	hasLineSensitiveMarker: hasBlockLineSensitiveMarker,
	isBlockKept: () => false,
	isDirective: () => false,
	isLineKept: (texts, index, lines) =>
		hasPhysicalNextLineSuppression(lines[index - 1] ?? '') ||
		isMarkdownBlock(texts, index),
	// Avoid breaks that introduce block tags, Markdown syntax, or suppressions.
	isUnsafeLineStart: (word) =>
		/^(?:@|[-=]+$|\*{3,}$|_{3,}$)/.test(word) ||
		hasPhysicalLineSuppression(`* ${word}`),
	isUnsafeParagraphStart: () => false,
	isUnsafeReflow: (lines) =>
		lines.some(
			(line) =>
				COVERAGE_RANGE_PATTERN.test(line) ||
				hasFlowPragma(line.trimEnd()) ||
				hasCSpellDirective(line) ||
				hasEditorModeline(line) ||
				hasPhysicalLineSuppression(line) ||
				hasReactRefreshReset(line) ||
				/(?:^|[ \t])(?:[*_-][ \t]+){2}[*_-](?:[ \t]|$)/.test(line) ||
				THEMATIC_BREAK_PATTERN.test(line.replace(/^\*[ \t]*/, ''))
		),
	marker: '*',
} satisfies CommentSyntax;

const MARKDOWN_BLOCK_PATTERN =
	/^(?:#{1,6}(?:[ \t]|$)|(?:[*_-][ \t]*){3,}$|>|[-=]+[ \t]*$)/;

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

// Reflow can hide these pragmas from Babel, Jest, Prettier, or Vitest.
const PRAGMA_PATTERN =
	/^@(?:format|jest-environment|jsx(?:Frag|ImportSource|Runtime)?|noformat|noprettier|prettier|vitest-environment)\b/i;

// ESLint rule settings can span several lines in a block comment.
const RULE_SETTING_PATTERN = /^eslint(?=[ \t]|$)/;

// A Markdown table’s body can contain rows without a `|` until an empty line or
// another block structure ends it.
const TABLE_DELIMITER_PATTERN =
	/^(?=.*\|)\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;

// Require a tag boundary to avoid treating `@scope/package` and `@decorator()`
// as block tags.
const TAG_PATTERN = /^@([A-Za-z][\w-]*)(?=[\s{]|$)/;

// A thematic break uses matching markers and can start inside a list item.
const THEMATIC_BREAK_PATTERN =
	/^(?:(?:[*+-]|\d{1,9}[.)])[ \t]+)*?([*_-])(?:[ \t]*\1){2,}[ \t]*$/;

// `v8-to-istanbul` doesn’t require a word boundary after `next`.
const V8_NEXT_OPENER_PATTERN = /^\/\* [cv]8 ignore next/i;

/**
 * Returns the body of a single block comment if it can be reflowed.
 */
function getReflowableContents(
	comment: string,
	options: BlockCommentOptions
): string[] | undefined {
	const isDocComment = DOC_COMMENT_PATTERN.test(comment);
	const commentLines = comment.split('\n');
	const firstLine = commentLines[0]!;
	const lastLine = commentLines.at(-1)!;

	// Banners keep their rows of `*`. TypeScript reads a suppression from the
	// last line of a block comment. ESLint’s `default-case` rule stops matching
	// `no default` if reflow puts an asterisk before it.
	if (
		comment.startsWith('/*!') ||
		comment.startsWith('/***') ||
		comment.endsWith('**/') ||
		isDefaultCaseComment(comment) ||
		(options.isFallThroughPosition === true &&
			hasFallThroughMarker(comment)) ||
		LEGAL_TAG_PATTERN.test(comment) ||
		hasClosingLineSuppression(comment) ||
		commentLines.some(hasEditorModeline) ||
		hasFlowPragma(comment.replaceAll(/[^\S\n]+(?=\n|\*\/)/g, '')) ||
		hasReactRefreshReset(comment) ||
		commentLines.some(
			(line) =>
				COVERAGE_RANGE_PATTERN.test(line) ||
				hasCSpellDirective(line) ||
				hasCSpellLineSuppression(line) ||
				hasCSpellNextLineSuppression(line)
		) ||
		(!isDocComment && commentLines.length === 1) ||
		commentLines
			.slice(1)
			.some((line) => !/^\s*\*(?:[ \t]|\/$|$)/.test(line))
	) {
		return undefined;
	}

	const contents = getContents(comment, isDocComment);
	const firstContent = trimDirectiveWhitespace(contents[0]?.trim() ?? '');
	const rawContent = comment.slice(2, -2);
	const openerContent = isDocComment ? rawContent.slice(1) : rawContent;

	// Reflow can give prose a directive’s spelling on its first rendered line.
	// Check the raw comment for markers whose readers inspect it directly.
	if (
		hasSonarMarker(rawContent) ||
		hasPhysicalLineSuppression(firstLine) ||
		rawContent.trim().toLowerCase() === 'prettier-ignore' ||
		/^\s*deno-lint-ignore(?=\s|$)/i.test(rawContent) ||
		COVERAGE_HINT_PATTERN.test(openerContent) ||
		V8_NEXT_OPENER_PATTERN.test(comment) ||
		(isBlockDirectiveInAnyCase(firstContent) &&
			firstContent.toLowerCase() !== 'prettier-ignore' &&
			!COVERAGE_HINT_PREFIX_PATTERN.test(firstContent)) ||
		RULE_SETTING_PATTERN.test(firstContent) ||
		contents.some((content) => PRAGMA_PATTERN.test(content.trimStart()))
	) {
		return undefined;
	}

	// Moving the closer can change how a tool reads or applies a suppression.
	if (
		hasPhysicalLineSuppression(lastLine) ||
		(lastLine
			.slice(0, -2)
			.replace(/^[ \t]*\*/, '')
			.trim() !== '' &&
			hasPhysicalNextLineSuppression(commentLines.at(-2) ?? ''))
	) {
		return undefined;
	}

	return contents;
}

/**
 * Joins touching prose comments of the same kind as separate paragraphs.
 * Protected or structured text keeps the whole group intact.
 */
function joinProseComments(
	comment: string,
	options: BlockCommentOptions
): string[] | undefined {
	const contents: string[] = [];
	const isDocComment = DOC_COMMENT_PATTERN.test(comment);

	for (const part of comment.split(TOUCHING_BLOCK_COMMENT_BOUNDARY)) {
		if (DOC_COMMENT_PATTERN.test(part) !== isDocComment) {
			return undefined;
		}

		const body = getReflowableContents(part, options);

		if (
			!body?.length ||
			part.split('\n').some(hasBlockLineSensitiveMarker)
		) {
			return undefined;
		}

		const { getMarkdownBlock } = findMarkdownBlocks(body);

		if (
			body.some(
				(line, index) =>
					/^[ \t]/.test(line) ||
					TAG_PATTERN.test(line.trimStart()) ||
					isMarkdownLineKept(line) ||
					isMarkdownBlock(body, index) ||
					getMarkdownBlock(index) !== undefined
			)
		) {
			return undefined;
		}

		if (contents.length > 0) {
			contents.push('');
		}

		for (const line of body) {
			contents.push(line);
		}
	}

	return contents;
}

/**
 * Formats a block comment on lines of its own, or returns `undefined` when it
 * stays as written.
 */
export default function formatBlockComment(
	comment: string,
	options: BlockCommentOptions
): CommentUnit[] | undefined {
	const contents = comment.includes('*//*')
		? joinProseComments(comment, options)
		: getReflowableContents(comment, options);

	if (!contents) {
		return undefined;
	}

	const isDocComment = DOC_COMMENT_PATTERN.test(comment);
	const lines: CommentUnit[] = [];

	const blockOptions: CommentLayout = {
		syntax: DOC_SYNTAX,
		tabWidth: options.tabWidth,
	};

	const sections = isDocComment
		? splitSections(contents)
		: [{ lines: contents }];

	for (const [index, section] of sections.entries()) {
		const previousSection = sections[index - 1];
		const followsSuppression =
			previousSection !== undefined &&
			hasPhysicalNextLineSuppression(
				toCommentLine(previousSection.lines.at(-1)!)
			);

		if (
			previousSection &&
			section.tag !== previousSection.tag &&
			lines.at(-1) !== '*' &&
			!followsSuppression
		) {
			lines.push('*');
		}

		lines.push(
			...formatSection(
				section,
				blockOptions,
				isDocComment,
				followsSuppression
			)
		);

		if (
			section.lines.at(-1) === '' &&
			hasPhysicalNextLineSuppression(
				toCommentLine(section.lines.findLast((line) => line !== '')!)
			)
		) {
			lines.push('*');
		}
	}

	return [
		isDocComment ? '/**' : '/*',
		...(lines.length > 0 ? lines : ['*']),
		'*/',
	];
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
 * Strips comment delimiters and gutters, leaving blank lines as empty strings.
 * Trims outer blank lines except for a trailing line covered by a suppression.
 *
 * Trims trailing whitespace in starred non-doc comments to match Prettier.
 * Keeps trailing whitespace on non-blank JSDoc lines so reflow can detect
 * Markdown hard breaks.
 */
function getContents(comment: string, isDocComment: boolean): string[] {
	const contents = comment
		.slice(isDocComment ? 3 : 2, -2)
		.replace(/[ \t]+$/, '')
		.split('\n')
		.map((line, index) => {
			const content = (
				index === 0 ? line : line.replace(/^[ \t]*\*/, '')
			).replace(/^ (?! *\t)/, '');

			return isDocComment && content.trim() !== ''
				? content
				: content.trimEnd();
		});

	while (contents[0] === '') {
		contents.shift();
	}

	// Drop the closer’s empty line before checking for a suppressed blank line.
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
	const { getMarkdownBlock } = findMarkdownBlocks(contents, true);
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
): {
	getMarkdownBlock: MarkdownCommentLayout['getMarkdownBlock'];
} {
	const items = new Set<number>();
	let paragraph: 'none' | 'plain' | 'quote' = 'none';
	let itemContentIndentation = 0;
	let previous = -1;

	const literalLines = findLiteralBlockLines(
		toCommentLines(contents),
		DOC_SYNTAX,
		(index) => {
			// Lines inside a literal block skip this callback.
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
					!FENCE_PATTERN.test(quotedText)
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
			// ordered lists must start at 1.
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

	return {
		getMarkdownBlock(index) {
			if (literalLines.has(index)) {
				return 'literal';
			}

			return items.has(index) ? 'item' : undefined;
		},
	};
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
	isDocComment: boolean,
	findReflowBoundaries: () => ReadonlySet<number>,
	getMarkdownBlock: CommentLayout['getMarkdownBlock']
): Set<number> {
	const kept = new Set<number>();
	const firstBacktick = contents.findIndex((text) => text.includes('`'));

	if (
		firstBacktick === -1 ||
		firstBacktick === contents.findLastIndex((text) => text.includes('`'))
	) {
		return kept;
	}

	const lines = toCommentLines(contents);
	const literalLines = getMarkdownBlock
		? undefined
		: findLiteralBlockLines(lines, DOC_SYNTAX);

	const keptLines = new Set<number>();
	const paragraphLines: string[] = [];
	let reflowBoundaries: ReadonlySet<number> | undefined;
	let quoteDepth = 0;
	let start = 0;

	for (let index = 0; index <= contents.length; index += 1) {
		const line = contents[index] ?? '';
		const quote = isDocComment
			? MARKDOWN_QUOTE_PREFIX_PATTERN.exec(line)
			: null;
		const depth = quote?.[0].replaceAll(/[ \t]/g, '').length ?? 0;
		const content = line.slice(quote?.[0].length ?? 0);
		const text = content.trim();
		paragraphLines.push(content);

		const block = getMarkdownBlock?.(index);
		const isParagraphLine =
			text !== '' &&
			block !== 'literal' &&
			literalLines?.has(index) !== true &&
			!isMarkdownBoundary(text) &&
			(!quote || !FENCE_PATTERN.test(text));
		const startsList = getMarkdownBlock
			? block === 'item'
			: LIST_MARKER_PATTERN.test(text);

		// A quote can omit outer or inner markers on paragraph continuations.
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
						reflowBoundaries?.has(row) !== true
					) {
						row += 1;
					}

					if (row > end) {
						continue;
					}

					for (let line = start + first; line <= end; line += 1) {
						kept.add(line);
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

		const isLineKept =
			isDocComment &&
			(hasPhysicalNextLineSuppression(lines[index - 1] ?? '') ||
				hasBlockLineSensitiveMarker(lines[index]!));

		if (isLineKept || quote !== null || hasPipeOutsideInlineMarkup(text)) {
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
	options: CommentLayout,
	isDocComment: boolean,
	followsSuppression: boolean
): CommentUnit[] {
	if (tag === undefined) {
		return formatSectionBody(contents, options, isDocComment);
	}

	const [tagLine = '', ...rest] = contents;

	while (rest.at(-1) === '') {
		rest.pop();
	}

	// Keep examples as written. TypeScript rejects some line breaks in
	// `@import` tags, such as one between `from` and the module specifier.
	if (['example', 'import'].includes(tag.toLowerCase())) {
		return toCommentLines([tagLine, ...rest]);
	}

	const tagText = tagLine.slice(tag.length + 1).trim();

	// Only the first paragraph is eligible for a hanging indent. A tag with no
	// text on its opening line introduces a separate block.
	if (!tagText) {
		return toCommentLines([tagLine, ...rest]);
	}

	// A type that continues past the line of its tag keeps its layout.
	if (tagText.startsWith('{') && findClosingBracket(tagText) === -1) {
		return toCommentLines([tagLine, ...rest]);
	}

	// JSDoc reads a tag only at the start of a line, so a tag with a later line
	// that looks like a tag after its indentation keeps its layout.
	if (rest.some((line) => TAG_PATTERN.test(line.trimStart()))) {
		return toCommentLines([tagLine, ...rest]);
	}

	// A delimiter row right below the tag makes its text a table header, which
	// wrapping would split.
	if (TABLE_DELIMITER_PATTERN.test(rest[0]?.trim() ?? '')) {
		return toCommentLines([tagLine, ...rest]);
	}

	const [prefix, text] = splitTagText(tag, tagText);

	// A type or name alone doesn’t start the description.
	if (!text && rest.length > 0) {
		return toCommentLines([tagLine, ...rest]);
	}

	const indent = ' '.repeat(Math.min(options.tabWidth, 4));
	const markdownContents = [
		text,
		...rest.map((line) =>
			line.startsWith(indent) ? line.slice(indent.length) : line
		),
	];
	const { getMarkdownBlock } = findMarkdownBlocks(markdownContents);
	const tagPrefix = prefix === '' ? `* @${tag} ` : `* @${tag} ${prefix} `;
	const restTexts = rest.map((line) => line.trim());
	const restLines = toCommentLines(rest);
	const firstLine = toCommentLine(tagLine);

	if (
		followsSuppression ||
		hasBlockLineSensitiveMarker(firstLine) ||
		isMarkdownLineKept(tagLine) ||
		isMarkdownLineKept(text) ||
		getMarkdownBlock(0) === 'literal' ||
		THEMATIC_BREAK_PATTERN.test(text)
	) {
		return [firstLine, ...restLines];
	}

	const end = restTexts.findIndex(
		(value, index) =>
			value === '' ||
			isMarkdownLineKept(rest[index]!) ||
			hasBlockLineSensitiveMarker(restLines[index]!) ||
			DOC_SYNTAX.isLineKept(restTexts, index, restLines) ||
			getMarkdownBlock(index + 1) !== undefined
	);
	const length = end === -1 ? rest.length : end;

	// A code span can cross the boundary between the description and preserved
	// content. Keep its whitespace in that case.
	if (
		findMultilineCodeSpanRanges([text, ...rest].join('\n')).some(
			([start, last]) => start <= length && last > length
		)
	) {
		return [firstLine, ...restLines];
	}

	const paragraph = getCommentParagraph(
		[text, ...restTexts.slice(0, length)].join(' ').trim(),
		tagPrefix,
		`* ${indent}`,
		DOC_SYNTAX
	);
	const { parts } = paragraph;

	if (
		DOC_SYNTAX.isUnsafeReflow([...parts, parts.join(' ')]) ||
		isUnsafeMarkdownReflow([
			parts[0]!.slice(tagPrefix.length),
			...parts.slice(1),
		]) ||
		THEMATIC_BREAK_PATTERN.test(parts[0]!.slice(tagPrefix.length))
	) {
		return [firstLine, ...restLines];
	}

	return [paragraph, ...restLines.slice(length)];
}

/**
 * Reflows the description before the first block tag.
 */
function formatSectionBody(
	contents: ReadonlyArray<string>,
	options: CommentLayout,
	isDocComment: boolean
): CommentUnit[] {
	const lines = toCommentLines(contents);
	const markdownOptions = isDocComment
		? {
				...options,
				getMarkdownBlock: findMarkdownBlocks(contents).getMarkdownBlock,
			}
		: options;
	const spanLines = findProtectedCodeSpanLines(
		contents,
		isDocComment,
		() => findReflowBoundaryLines(lines, markdownOptions),
		markdownOptions.getMarkdownBlock
	);

	return getCommentUnits(lines, {
		...markdownOptions,
		keepCodeSpanLine:
			spanLines.size > 0 ? (index) => spanLines.has(index) : undefined,
	});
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

	return /^ *\t/.test(text) ? `*${text}` : `* ${text}`;
}

/**
 * Splits the text of a block tag into the type and name that stay on its first
 * line and the description that follows them.
 */
function splitTagText(tag: string, tagText: string): [string, string] {
	let rest = tagText;
	const prefixes: string[] = [];

	// The caller keeps tags as written when their type doesn’t close.
	if (rest.startsWith('{') && !rest.startsWith('{@')) {
		const end = findClosingBracket(rest);

		prefixes.push(rest.slice(0, end + 1));
		rest = rest.slice(end + 1).trimStart();
	}

	// TypeScript includes the gutter in the description if a line break
	// separates a symbol in @see from its first word. Links have no such name.
	const symbol =
		tag === 'see' &&
		/^[$_\p{ID_Start}][#$.\u200C\u200D\p{ID_Continue}-]*(?:\s|$)/u.test(
			rest
		);

	if ((NAMED_TAGS.has(tag) || symbol) && !rest.startsWith('{@')) {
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
