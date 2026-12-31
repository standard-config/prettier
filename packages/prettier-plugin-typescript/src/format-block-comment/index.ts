import type { CommentUnit } from '@standard-config/utilities/format-comment-block';
import type { CommentSyntax } from '@standard-config/utilities/types';
import { hasEditorModeline } from '@standard-config/utilities/editor-directives';
import {
	getCommentUnits,
	toCommentLine,
} from '@standard-config/utilities/format-comment-block';
import maskInlineTags from '@standard-config/utilities/inline-tags';
import {
	hasCSpellDirective,
	hasCSpellLineSuppression,
	hasCSpellNextLineSuppression,
	hasPhysicalLineSuppression,
	hasPhysicalNextLineSuppression,
	hasSharedLineMarker,
} from '@standard-config/utilities/line-suppressions';
import { hasOnlyParagraphs } from '@standard-config/utilities/parse-markdown';
import {
	LEGAL_TAG_PATTERN,
	TOUCHING_BLOCK_COMMENT_BOUNDARY,
} from '../constants/index.ts';
import {
	hasClosingLineSuppression,
	hasCoverageMarker,
	hasFallThroughMarker,
	hasFlowPragma,
	hasLineSensitiveMarker,
	hasReactRefreshReset,
	hasSonarMarker,
	isBlockDirectiveInAnyCase,
	isDefaultCaseComment,
	trimDirectiveWhitespace,
} from '../create-comment-syntax/index.ts';
import formatDocComment, {
	DOC_TAG_PATTERN,
	stripTabSeparators,
} from '../format-doc-comment/index.ts';

type BlockComment = {
	contents: string[];
	isDocComment: boolean;
	openingLine: string;
};

type BlockCommentOptions = {
	isFallThroughPosition?: boolean;
	tabWidth: number;
};

const BLOCK_SYNTAX = {
	hasLineSensitiveMarker: hasBlockLineSensitiveMarker,
	isBlockKept: () => false,
	isDirective: () => false,
	isLineKept: (_, index, lines) =>
		hasPhysicalNextLineSuppression(lines[index - 1] ?? ''),
	// Avoid breaks that introduce block tags, Markdown syntax, or suppressions.
	isUnsafeLineStart: (word) =>
		/^(?:@|[-=]+$)/.test(word) || hasPhysicalLineSuppression(`* ${word}`),
	isUnsafeParagraphStart: () => false,
	isUnsafeReflow: (lines) =>
		lines.some(
			(line) =>
				hasCoverageMarker(line) ||
				hasFlowPragma(line.trimEnd()) ||
				hasSharedLineMarker(line) ||
				hasReactRefreshReset(line)
		),
	marker: '*',
} satisfies CommentSyntax;

// Vitest strips the comment delimiters before reading these hints.
const COVERAGE_HINT_PATTERN =
	/^\s*(?:c8|istanbul|v8)\s+ignore\s+(?:else|file|if|next)(?=\W|$)/i;

const COVERAGE_HINT_PREFIX_PATTERN = /^(?:c8|istanbul|v8)[ \t]+ignore\b/i;

const DOC_COMMENT_PATTERN = /^\/\*\*(?![*/])/;

// Reflow can hide these pragmas from Babel, Jest, Prettier, or Vitest.
const PRAGMA_PATTERN =
	/^@(?:format|jest-environment|jsx(?:Frag|ImportSource|Runtime)?|noformat|noprettier|prettier|vitest-environment)\b/i;

// ESLint rule settings can span several lines in a block comment.
const RULE_SETTING_PATTERN = /^eslint(?=[ \t]|$)/;

// `v8-to-istanbul` doesn’t require a word boundary after `next`.
const V8_NEXT_OPENER_PATTERN = /^\/\* [cv]8 ignore next/i;

/**
 * Reads a block comment and checks whether it can be reflowed.
 */
function getReflowableBlock(
	comment: string,
	options: BlockCommentOptions,
	touching: boolean
): BlockComment | undefined {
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
				hasCoverageMarker(line) ||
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

	const contents = getContents(commentLines, isDocComment);

	if (
		touching &&
		(contents.length === 0 ||
			commentLines.some(hasBlockLineSensitiveMarker))
	) {
		return undefined;
	}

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

	const openingLine =
		isDocComment && commentLines.length > 1 && firstLine.slice(3).trim()
			? firstLine
			: '';
	return { contents, isDocComment, openingLine };
}

/**
 * Formats the block comments in one source range. A protected or empty comment
 * keeps the whole group intact.
 */
export default function formatBlockComments(
	comment: string,
	options: BlockCommentOptions
): CommentUnit[][] | undefined {
	const parts = comment.split(TOUCHING_BLOCK_COMMENT_BOUNDARY);
	const touching = parts.length > 1;
	const blocks: BlockComment[] = [];

	for (const part of parts) {
		const block = getReflowableBlock(part, options, touching);

		if (!block) {
			return undefined;
		}

		blocks.push(block);
	}

	const first = blocks[0]!;

	if (
		touching &&
		blocks.every(
			(block) =>
				block.isDocComment === first.isDocComment && canMerge(block)
		)
	) {
		// TypeScript may show only the last JSDoc comment on hover.
		const paragraphs = blocks.flatMap(({ contents }, index) =>
			index === 0 ? contents : ['', ...contents]
		);
		return [formatContents({ ...first, contents: paragraphs }, options)];
	}

	return blocks.map((block) => formatContents(block, options));
}

// A paragraph can be safe to merge even when its line breaks must stay.
function canMerge({ contents, isDocComment }: BlockComment): boolean {
	const markdown = maskInlineTags(contents);

	if (isDocComment) {
		// Merging would make the next comment part of a tag’s description.
		if (markdown.some((line) => DOC_TAG_PATTERN.test(line))) {
			return false;
		}

		// A merged comment can have a different margin. Only merge prose that
		// reads as paragraphs with either interpretation of a tab.
		const summary = stripTabSeparators(markdown);

		if (summary !== markdown && !hasOnlyParagraphs(summary)) {
			return false;
		}
	}

	return hasOnlyParagraphs(markdown);
}

function formatContents(
	{ contents, isDocComment, openingLine }: BlockComment,
	{ tabWidth }: BlockCommentOptions
): CommentUnit[] {
	const lines = isDocComment
		? formatDocComment(contents, {
				openingLine,
				syntax: BLOCK_SYNTAX,
				tabWidth,
				toLine: toStarredLine,
			})
		: ['/*', ...getCommentUnits(contents.map(toStarredLine), BLOCK_SYNTAX)];

	// `getContents` keeps a final blank line only when a suppression covers it.
	if (contents.at(-1) === '' && lines.at(-1) !== '*') {
		lines.push('*');
	}

	return [...lines, '*/'];
}

/**
 * Checks for a directive or suppression that must stay with its line.
 */
function hasBlockLineSensitiveMarker(line: string): boolean {
	return (
		hasLineSensitiveMarker(line) ||
		hasReactRefreshReset(line) ||
		hasSharedLineMarker(line)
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
function getContents(
	lines: ReadonlyArray<string>,
	isDocComment: boolean
): string[] {
	const contents = lines.map((line, index) => {
		const text =
			index === lines.length - 1
				? line.slice(0, -2).replace(/[ \t]+$/, '')
				: line;
		const content = (
			index === 0
				? text.slice(isDocComment ? 3 : 2)
				: text.replace(/^[ \t]*\*/, '')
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
		!hasPhysicalNextLineSuppression(toStarredLine(contents.at(-2)!))
	) {
		contents.pop();
	}

	return contents;
}

/**
 * Adds the block comment gutter. Empty lines get just `*`.
 */
function toStarredLine(text: string): string {
	return text === '' ? '*' : toCommentLine(text, BLOCK_SYNTAX);
}
