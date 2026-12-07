import type { CommentSyntax } from '@standard-config/utilities/types';
import {
	GITLEAKS_ALLOW_MARKER,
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
	COVERAGE_RANGE_PATTERN,
	FALL_THROUGH_PATTERN,
	LINE_DIRECTIVE_PATTERN,
	TYPESCRIPT_DIRECTIVE_PATTERN,
	TYPESCRIPT_SUPPRESSION_PATTERN,
	UNFINISHED_SETTING_PATTERN,
} from '../constants/index.ts';

const COVERAGE_DIRECTIVE_PREFIX =
	/^(?:(?:c8|istanbul|v8)\s+ignore\b|node:coverage\b)/;
const COVERAGE_NEXT_LINE_PATTERN =
	/^(?:c8|istanbul|node:coverage|v8)\s+ignore\s+(?:else|if|next)\b/;
const DEFAULT_CASE_COMMENT_PATTERN = /^no default$/iu;
const ESLINT_DIRECTIVE_PATTERN =
	/^(?:eslint(?:-env|-enable|-disable(?:(?:-next)?-line)?)?|exported|globals?)(?:\s|$)/u;
// Flow accepts spaces, tabs, and line breaks around a pragma, as well as
// slashes, backslashes, and asterisks.
const FLOW_PRAGMA_PATTERN =
	/(?:^|[ \t\r\n\\*/])@(?:no)?flow(?=$|[ \t\r\n\\*/])/;
const NEXT_LINE_LINT_PATTERN =
	/^(?:\s*eslint-disable-next-line(?=\s|$)|\p{White_Space}*(?:eslint|oxlint)-disable-next-line(?=\p{White_Space}|$))/u;
const SAME_LINE_LINT_PATTERN = /^\s*(?:eslint|oxlint)-disable-line\b/;
const TYPESCRIPT_LINE_SUPPRESSION_PATTERN =
	/^\/\/\/?\s*@ts-(?:expect-error|ignore)/;
const UNSAFE_LINE_START_PATTERN = /^(?:[#@]|c8|eslint|istanbul|pragma:|v8)$/;

/**
 * Returns the syntax of `//` comments.
 */
export default function createCommentSyntax(): CommentSyntax {
	return {
		hasLineSensitiveMarker: (line) =>
			hasLineSensitiveMarker(line) ||
			hasFlowPragma(line) ||
			hasLineSuppression(line) ||
			hasEditorModeline(line) ||
			hasReactRefreshReset(line) ||
			hasSameLineLintDirective(line) ||
			hasTypeScriptLineSuppression(line),
		// Bundlers keep `//!` comments and those that mention `@license` or
		// `@preserve` as legal comments.
		isBlockKept: (line) =>
			line.startsWith('//!') || /@(?:license|preserve)\b/.test(line),
		// ESLint ignores its configuration comments in `//` comments, so a line
		// starting with `global` can join the prose above. Below a TypeScript
		// suppression, `wrapComments` keeps such a line as written instead.
		isDirective: (text) =>
			(BLOCK_DIRECTIVE_PATTERN.test(text) &&
				!CONFIGURATION_COMMENT_PATTERN.test(text)) ||
			LINE_DIRECTIVE_PATTERN.test(text) ||
			NEXT_LINE_DIRECTIVE_PATTERN.test(text) ||
			TYPESCRIPT_DIRECTIVE_PATTERN.test(text),
		// A directive that covers the next line stays right above that line,
		// and a comment there stays as written. Joining prose to `no default`
		// would hide that marker from ESLint.
		isLineKept: (_, index, lines) =>
			isDefaultCaseComment(lines[index]!) ||
			isNextLineDirective(lines[index]!) ||
			isNextLineDirective(lines[index - 1] ?? '') ||
			hasPhysicalNextLineSuppression(lines[index - 1] ?? ''),
		isUnsafeLineStart: (word) =>
			BLOCK_DIRECTIVE_PATTERN.test(word) ||
			LINE_DIRECTIVE_PATTERN.test(word) ||
			NEXT_LINE_DIRECTIVE_PATTERN.test(word) ||
			hasPhysicalLineSuppression(`// ${word}`) ||
			TYPESCRIPT_DIRECTIVE_PATTERN.test(word) ||
			UNSAFE_LINE_START_PATTERN.test(word) ||
			hasSonarMarker(word),
		// Reflow can complete an unfinished ESLint setting or strip extra
		// slashes from a configuration comment. Keep the paragraph’s opening
		// line as written so the next run can’t convert it to a block comment.
		isUnsafeParagraphStart: (line) => {
			const text = line.replace(/^\/+[ \t]*/, '');

			return (
				(line.startsWith('///') &&
					BLOCK_DIRECTIVE_PATTERN.test(text) &&
					CONFIGURATION_COMMENT_PATTERN.test(text)) ||
				UNFINISHED_SETTING_PATTERN.test(text)
			);
		},
		// Wrapping can put `#sourceURL =` at the start of a comment line.
		isUnsafeReflow: (lines) =>
			lines.some(
				(line) =>
					COVERAGE_RANGE_PATTERN.test(line) ||
					hasFlowPragma(line.trimEnd()) ||
					hasLineSuppression(line) ||
					hasEditorModeline(line) ||
					hasReactRefreshReset(line) ||
					hasSameLineLintDirective(line) ||
					hasTypeScriptLineSuppression(line) ||
					LINE_DIRECTIVE_PATTERN.test(line.replace(/^\/+[ \t]*/, ''))
			),
		marker: '//',
	};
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
 * Checks for a fall-through marker that is already present or could appear when
 * reflow removes extra whitespace or leading asterisks.
 */
export function hasFallThroughPhrase(comment: string): boolean {
	return (
		hasFallThroughMarker(comment) ||
		hasFallThroughMarker(
			comment.replaceAll(/\n[ \t]*\*(?!\/)/g, ' ').replaceAll(/\s+/g, ' ')
		)
	);
}

/**
 * Checks whether a fall-through phrase crosses two line comments.
 */
export function hasSplitFallThroughPhrase(
	first: string,
	second: string
): boolean {
	return (
		/falls?$/iu.test(first.trimEnd()) && /^\/+[ \t]*through/iu.test(second)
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
 * Returns a comment’s text without its markers.
 */
export function getCommentText(comment: string): string {
	return comment
		.trim()
		.replace(/^\/\*+\s*|^\/+[ \t]*/, '')
		.replace(/\s*\*\/$/, '');
}

/**
 * Returns the last line as TypeScript reads it, without leading whitespace.
 */
export function getLastCommentLine(comment: string): string {
	return comment
		.split(/[\n\r\u2028\u2029]/)
		.at(-1)!
		.trimStart();
}

/**
 * Checks for a directive that applies to the next line.
 */
export function isNextLineDirective(comment: string): boolean {
	const commentText = getCommentText(comment);
	const isBlock = comment.startsWith('/*');
	const body = comment.slice(2, isBlock ? -2 : undefined);

	if (COVERAGE_DIRECTIVE_PREFIX.test(commentText)) {
		return COVERAGE_NEXT_LINE_PATTERN.test(commentText);
	}

	if (/^(?:eslint|oxlint)-/.test(commentText)) {
		return NEXT_LINE_LINT_PATTERN.test(body);
	}

	return (
		NEXT_LINE_DIRECTIVE_PATTERN.test(commentText) ||
		(isBlock
			? hasClosingLineSuppression(comment)
			: hasTypeScriptLineSuppression(comment))
	);
}

/**
 * Checks for a coverage hint the plugin keeps with the next node.
 */
export function isNextNodeCoverageHint(comment: string): boolean {
	return COVERAGE_NEXT_LINE_PATTERN.test(getCommentText(comment));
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
export function hasTypeScriptLineSuppression(comment: string): boolean {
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
 * Checks for a Gitleaks suppression or a coverage range marker.
 */
export function hasLineSensitiveMarker(text: string): boolean {
	return (
		text.includes(GITLEAKS_ALLOW_MARKER) ||
		COVERAGE_RANGE_PATTERN.test(text)
	);
}
