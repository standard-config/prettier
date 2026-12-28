import type { CommentSyntax } from '@standard-config/utilities/types';
import {
	GITLEAKS_ALLOW_PATTERN,
	NEXT_LINE_DIRECTIVE_PATTERN,
} from '@standard-config/utilities/constants';
import { hasEditorModeline } from '@standard-config/utilities/editor-directives';
import {
	hasCSpellDirective,
	hasPhysicalLineSuppression,
	hasPhysicalNextLineSuppression,
} from '@standard-config/utilities/line-suppressions';
import {
	BLOCK_DIRECTIVE_PATTERN,
	CONFIGURATION_COMMENT_PATTERN,
	COUNTED_COVERAGE_PATTERN,
	COVERAGE_RANGE_PATTERN,
	FALL_THROUGH_PATTERN,
	LEGAL_TAG_PATTERN,
	LINE_DIRECTIVE_PATTERN,
	TOUCHING_BLOCK_COMMENT_BOUNDARY,
	TYPESCRIPT_DIRECTIVE_PATTERN,
	TYPESCRIPT_SUPPRESSION_PATTERN,
	UNFINISHED_SETTING_PATTERN,
	UNWRAPPABLE_WHITESPACE_PATTERN,
} from '../constants/index.ts';

const BLOCK_DIRECTIVE_VARIANT_PATTERN = new RegExp(
	BLOCK_DIRECTIVE_PATTERN.source,
	'i'
);

const COVERAGE_DIRECTIVE_PREFIX =
	/^(?:(?:c8|istanbul|v8)\s+ignore\b|node:coverage\b)/i;

const COVERAGE_NEXT_LINE_PATTERN =
	/^(?:c8|istanbul|node:coverage|v8)\s+ignore\s+(?:else|if|next)\b/i;

const DEFAULT_CASE_COMMENT_PATTERN = /^no default$/iu;

// ESLint, Prettier, TypeScript, and the coverage tools that read `//` hints
// skip any ECMAScript whitespace before these directives.
const ECMASCRIPT_WHITESPACE_DIRECTIVE_PATTERN =
	/^(?:@ts-|<(?:amd-dependency|amd-module|reference)\b|#(?:end)?region\b|(?:c8|istanbul|v8)\b|eslint|exported\b|globals?\b|node:coverage\b|prettier-ignore)/i;

const ESLINT_DIRECTIVE_PATTERN =
	/^(?:eslint(?:-disable(?:(?:-next)?-line)?|-enable|-env)?|exported|globals?)(?:\s|$)/u;

// Flow accepts spaces, tabs, and line breaks around a pragma, as well as
// slashes, backslashes, and asterisks.
const FLOW_PRAGMA_PATTERN =
	/(?:^|[ \t\r\n\\*/])@(?:no)?flow(?=$|[ \t\r\n\\*/])/i;

const LINE_DIRECTIVE_VARIANT_PATTERN = new RegExp(
	LINE_DIRECTIVE_PATTERN.source,
	'i'
);

const NEXT_LINE_LINT_PATTERN =
	/^(?:\s*eslint-disable-next-line(?=\s|$)|\p{White_Space}*(?:eslint|oxlint)-disable-next-line(?=\p{White_Space}|$))/iu;

// Exclude case variants such as “Global counter” from directive matching so
// ordinary prose can wrap.
const ORDINARY_WORD_DIRECTIVE_PATTERN =
	/^(?:(?:eslint|exported|globals?)(?=[ \t]|$)|region\b)/i;

// Unlike ESLint, Oxlint skips `U+0085` and keeps `U+FEFF` before a directive.
const OXLINT_DIRECTIVE_PATTERN = /^(?:eslint|oxlint)-(?:disable|enable)/i;

const PRETTIER_IGNORE_PATTERN = /^prettier-ignore$/i;

const SAME_LINE_LINT_PATTERN =
	/^(?:\s*|\p{White_Space}*)(?:eslint|oxlint)-disable-line\b/iu;

const TYPESCRIPT_LINE_SUPPRESSION_PATTERN =
	/^\/\/\/?\s*@ts-(?:expect-error|ignore)/i;

// A wrapped line can start with the tool name “ESLint” in ordinary prose.
const UNSAFE_LINE_START_PATTERN =
	/^(?:[#@](?:debugId|source(?:Mapping)?URL)?|c8|(?-i:eslint)|istanbul|pragma:|v8)$/i;

/**
 * Returns the syntax of `//` comments.
 */
export default function createCommentSyntax(isLeading = false): CommentSyntax {
	return {
		hasLineSensitiveMarker: (line) =>
			hasLineSensitiveMarker(line) ||
			hasFlowPragma(line) ||
			hasLineSuppression(line) ||
			hasEditorModeline(line) ||
			hasReactRefreshReset(line) ||
			hasSameLineLintDirective(line) ||
			hasTypeScriptLineSuppression(line),
		// Keep legal comments intact so bundlers recognize them.
		isBlockKept: (line) =>
			line.startsWith('//!') || LEGAL_TAG_PATTERN.test(line),
		// ESLint ignores its configuration comments in `//` comments, so a line
		// starting with `global` can join the prose above. Below a TypeScript
		// suppression, `printComments` keeps such a line as written instead.
		// Check case variants when reflow could create a directive.
		// `isLineKept` preserves existing variants before spacing directives.
		isDirective,
		isDirectiveTag: (line) => isLeading && isTripleSlashDirective(line),
		// A directive that covers the next line stays right above that line,
		// and a comment there stays as written. Joining prose to `no default`
		// would hide that marker from ESLint.
		isLineKept: (texts, index, lines) =>
			UNWRAPPABLE_WHITESPACE_PATTERN.test(lines[index]!) ||
			isDefaultCaseComment(lines[index]!) ||
			isNextLineDirective(lines[index]!) ||
			isNextLineDirective(lines[index - 1] ?? '') ||
			hasPhysicalNextLineSuppression(lines[index - 1] ?? '') ||
			isDirectiveVariant(texts[index]!),
		// Reflow splits words only at spaces and tabs. Some tools skip other
		// whitespace before a directive. Keep `prettier-ignore` with adjacent
		// prose because Prettier trims both ends before matching it.
		isUnsafeLineStart: (word) =>
			/^\u0085+$/u.test(word) ||
			isUnsafeLineStart(word) ||
			isUnsafeLineStart(trimDirectiveWhitespace(word)) ||
			isPrettierIgnore(word),
		// Reflow can complete an unfinished ESLint setting or strip extra
		// slashes from a configuration comment. Keep the paragraph’s opening
		// line as written so the next run can’t convert it to a block comment.
		isUnsafeParagraphStart: (line) => {
			const text = trimDirectiveWhitespace(
				line.replace(/^\/+[ \t]*/, '')
			);

			return (
				(line.startsWith('///') &&
					isBlockDirectiveInAnyCase(text) &&
					CONFIGURATION_COMMENT_PATTERN.test(text)) ||
				UNFINISHED_SETTING_PATTERN.test(text)
			);
		},
		// Wrapping can put `#sourceURL =` at the start of a comment line.
		isUnsafeReflow: (lines) =>
			lines.some(
				(line) =>
					hasCoverageMarker(line) ||
					hasFlowPragma(line.trimEnd()) ||
					hasLineSuppression(line) ||
					hasEditorModeline(line) ||
					hasReactRefreshReset(line) ||
					hasSameLineLintDirective(line) ||
					hasTypeScriptLineSuppression(line) ||
					isLineDirectiveInAnyCase(line.replace(/^\/+[ \t]*/, ''))
			),
		marker: '//',
	};
}

/**
 * Identifies directives that must stay separate from neighboring prose.
 */
function isDirective(commentText: string): boolean {
	const text = trimDirectiveWhitespace(commentText);

	return (
		(isBlockDirectiveInAnyCase(text) &&
			!CONFIGURATION_COMMENT_PATTERN.test(text)) ||
		isLineDirectiveInAnyCase(text) ||
		TYPESCRIPT_DIRECTIVE_PATTERN.test(text) ||
		isPrettierIgnore(commentText)
	);
}

/**
 * Checks for a TypeScript triple-slash directive. HTML tags can have the same
 * name, so a directive also needs `/>` and a matching quoted attribute.
 */
function isTripleSlashDirective(line: string): boolean {
	const match = /^\/\/\/\s*<(\S+)\s.*?\/>/.exec(line);

	if (!match) {
		return false;
	}

	// TypeScript looks for attributes on the whole line. A quoted value can
	// contain `/>` before the attribute that identifies the directive.
	switch (match[1]!.toLowerCase()) {
		case 'amd-dependency':
			return /\spath\s*=\s*(?:'[^']*'|"[^"]*")/i.test(line);

		case 'amd-module':
			return /\sname\s*=\s*(?:'[^']*'|"[^"]*")/i.test(line);

		case 'reference':
			return /\s(?:lib|no-default-lib|path|types)\s*=\s*(?:'[^']*'|"[^"]*")/i.test(
				line
			);

		default:
			return false;
	}
}

/**
 * Checks whether a word at the start of a wrapped line could begin a directive.
 */
function isUnsafeLineStart(word: string): boolean {
	return (
		isBlockDirectiveInAnyCase(word) ||
		isLineDirectiveInAnyCase(word) ||
		NEXT_LINE_DIRECTIVE_PATTERN.test(word) ||
		hasPhysicalLineSuppression(`// ${word}`) ||
		TYPESCRIPT_DIRECTIVE_PATTERN.test(word) ||
		UNSAFE_LINE_START_PATTERN.test(word) ||
		hasSonarMarker(word)
	);
}

/**
 * Checks for `prettier-ignore` after trimming ECMAScript whitespace from both
 * ends, as Prettier does. The plugin also protects case variants.
 */
function isPrettierIgnore(text: string): boolean {
	return PRETTIER_IGNORE_PATTERN.test(text.trim());
}

/**
 * Checks for a case variant to keep without adding empty comment lines.
 */
function isDirectiveVariant(commentText: string): boolean {
	const text = trimDirectiveWhitespace(commentText);

	return (
		(isBlockDirectiveInAnyCase(text) &&
			!BLOCK_DIRECTIVE_PATTERN.test(text) &&
			!CONFIGURATION_COMMENT_PATTERN.test(text)) ||
		(isLineDirectiveInAnyCase(text) && !LINE_DIRECTIVE_PATTERN.test(text))
	);
}

/**
 * Recognizes directives eligible for block conversion and the case variants
 * that stay as written. Names used in ordinary prose match exactly.
 */
export function isBlockDirectiveInAnyCase(text: string): boolean {
	return (
		BLOCK_DIRECTIVE_PATTERN.test(text) ||
		(BLOCK_DIRECTIVE_VARIANT_PATTERN.test(text) &&
			!ORDINARY_WORD_DIRECTIVE_PATTERN.test(text))
	);
}

/**
 * Recognizes line directives and their case variants. Bare `region` matches
 * only in lowercase so a line starting with “Region” can wrap.
 */
export function isLineDirectiveInAnyCase(text: string): boolean {
	return (
		LINE_DIRECTIVE_PATTERN.test(text) ||
		(LINE_DIRECTIVE_VARIANT_PATTERN.test(text) &&
			!ORDINARY_WORD_DIRECTIVE_PATTERN.test(text))
	);
}

/**
 * Checks for a standalone Flow mode pragma using Flow’s docblock delimiters.
 */
export function hasFlowPragma(comment: string): boolean {
	return FLOW_PRAGMA_PATTERN.test(comment);
}

/**
 * Checks for ESLint’s default fall-through marker in the raw comment body.
 */
export function hasFallThroughMarker(comment: string): boolean {
	const body = comment.slice(2, comment.startsWith('/*') ? -2 : undefined);

	return (
		FALL_THROUGH_PATTERN.test(body) &&
		!ESLINT_DIRECTIVE_PATTERN.test(body.trim())
	);
}

/**
 * Checks whether the trimmed comment reads `no default`, ignoring case.
 */
export function isDefaultCaseComment(comment: string): boolean {
	const body = comment.slice(2, comment.startsWith('/*') ? -2 : undefined);

	return DEFAULT_CASE_COMMENT_PATTERN.test(body.trim());
}

/**
 * Returns the comment body for directive matching. It strips ECMAScript
 * whitespace after `/*` or spaces and tabs after `//`. In either form, the
 * directive prefix determines what else to trim.
 */
function getCommentText(comment: string): string {
	return trimDirectiveWhitespace(
		comment
			.trim()
			.replace(/^\/\*+\s*|^\/+[ \t]*/, '')
			.replace(/\s*\*\/$/, '')
	);
}

/**
 * Trims the leading whitespace allowed by a directive prefix, even when the
 * text that follows is ordinary prose.
 */
export function trimDirectiveWhitespace(text: string): string {
	const directive = text.replace(/^\s+/, '');

	if (
		directive !== text &&
		ECMASCRIPT_WHITESPACE_DIRECTIVE_PATTERN.test(directive)
	) {
		return directive;
	}

	const oxlintDirective = text.replace(/^\p{White_Space}+/u, '');

	return OXLINT_DIRECTIVE_PATTERN.test(oxlintDirective)
		? oxlintDirective
		: text;
}

/**
 * Returns the last line as TypeScript reads it, without leading whitespace.
 */
function getLastCommentLine(comment: string): string {
	return comment
		.split(/[\n\r\u2028\u2029]/)
		.at(-1)!
		.trimStart();
}

/**
 * Checks whether a directive can cover code right after its closing delimiter.
 * Limit this to one line. A later line of the same block can carry its own
 * suppression for the code below.
 */
export function canTargetSameLine(comment: string): boolean {
	return (
		/^\/\*\s*(?:istanbul\s+ignore\s+next\b(?!\s+\d+\b)|prettier-ignore\s*\*\/$)/i.test(
			comment
		) &&
		!comment.includes('*//*', 2) &&
		getLastCommentLine(comment) === comment &&
		!hasPhysicalNextLineSuppression(comment)
	);
}

/**
 * Checks for a directive that applies to the next line.
 */
export function isNextLineDirective(comment: string): boolean {
	// Prettier can group touching block comments under one source range.
	if (comment.startsWith('/*') && comment.includes('*//*', 2)) {
		return comment
			.split(TOUCHING_BLOCK_COMMENT_BOUNDARY)
			.some(isNextLineDirective);
	}

	// A block that opens with a lint or coverage directive can still end with a
	// TypeScript suppression.
	if (
		hasTypeScriptSuppression(comment) ||
		COUNTED_COVERAGE_PATTERN.test(comment)
	) {
		return true;
	}

	const commentText = getCommentText(comment);
	const isBlock = comment.startsWith('/*');
	const body = comment.slice(2, isBlock ? -2 : undefined);

	// Prettier trims whitespace but keeps the extra asterisk in JSDoc.
	if (isPrettierIgnore(commentText)) {
		return isPrettierIgnore(body);
	}

	if (COVERAGE_DIRECTIVE_PREFIX.test(commentText)) {
		return COVERAGE_NEXT_LINE_PATTERN.test(commentText);
	}

	if (/^(?:eslint|oxlint)-/i.test(commentText)) {
		return NEXT_LINE_LINT_PATTERN.test(body);
	}

	// Reflow can move an opening Flow or Deno marker behind the first line’s
	// asterisk. Other tools can require the marker at the opener.
	return NEXT_LINE_DIRECTIVE_PATTERN.test(
		isBlock
			? commentText.replace(/^\*\s*(?=\$Flow|deno-lint-ignore)/i, '')
			: commentText
	);
}

/**
 * Checks for a TypeScript suppression in either comment syntax.
 */
export function hasTypeScriptSuppression(comment: string): boolean {
	return comment.startsWith('//')
		? hasTypeScriptLineSuppression(comment)
		: hasClosingLineSuppression(comment);
}

/**
 * Checks the last line of a block comment for a TypeScript suppression after
 * any leading slashes or asterisks.
 */
export function hasClosingLineSuppression(comment: string): boolean {
	return TYPESCRIPT_SUPPRESSION_PATTERN.test(
		getLastCommentLine(comment).replace(/^[*/]*\s*/, '')
	);
}

/**
 * Checks for a TypeScript suppression after two or three leading slashes.
 */
function hasTypeScriptLineSuppression(comment: string): boolean {
	return TYPESCRIPT_LINE_SUPPRESSION_PATTERN.test(comment);
}

/**
 * Checks for the React Refresh reset marker anywhere in the text.
 */
export function hasReactRefreshReset(text: string): boolean {
	return /@refresh reset/i.test(text);
}

/**
 * Checks for a setting or suppression tied to the line of a `//` comment.
 */
export function hasLineSuppression(comment: string): boolean {
	return (
		hasCSpellDirective(comment) ||
		hasPhysicalLineSuppression(comment) ||
		hasSonarMarker(comment.slice(2))
	);
}

/**
 * Checks whether a comment contains a lint directive that applies to its line.
 */
export function hasSameLineLintDirective(comment: string): boolean {
	const body = comment.slice(2, comment.startsWith('/*') ? -2 : undefined);

	return SAME_LINE_LINT_PATTERN.test(body) || hasSonarMarker(body);
}

/**
 * Checks the start of the raw comment body for SonarJS’s `NOSONAR` marker.
 */
export function hasSonarMarker(body: string): boolean {
	return body
		.replace(/^\*/, '')
		.trimStart()
		.toUpperCase()
		.startsWith('NOSONAR');
}

/**
 * Checks for a coverage range marker or a counted hint anywhere on the line.
 */
export function hasCoverageMarker(line: string): boolean {
	return (
		COVERAGE_RANGE_PATTERN.test(line) || COUNTED_COVERAGE_PATTERN.test(line)
	);
}

/**
 * Checks for a Gitleaks suppression, coverage range marker, or counted hint.
 */
export function hasLineSensitiveMarker(text: string): boolean {
	return GITLEAKS_ALLOW_PATTERN.test(text) || hasCoverageMarker(text);
}
