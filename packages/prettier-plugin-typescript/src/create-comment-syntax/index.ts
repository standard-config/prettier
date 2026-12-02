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
const ESLINT_DIRECTIVE_PATTERN =
	/^(?:eslint(?:-env|-enable|-disable(?:(?:-next)?-line)?)?|exported|globals?)(?:\s|$)/u;
const FLOW_HEADER_TOKEN_PATTERN =
	/\s*(?:(?<comment>\/\/[^\n\r\u2028\u2029]*|\/\*[\s\S]*?\*\/)|^#![^\n\r]*|"(?:\\[\s\S]|[^"\\\n\r])*"|'(?:\\[\s\S]|[^'\\\n\r])*'|;)/gy;

// Flow splits each docblock comment at ASCII whitespace, backslashes, slashes,
// and asterisks before checking the pragma and its next token
const FLOW_PRAGMA_PATTERN =
	/(?:^|[ \t\r\n\\*/])@(?:no)?flow(?=$|[ \t\r\n\\*/])/;
const JSHINT_BLOCK_LABEL_PATTERN =
	/^(?:exported|globals?|jslint|members?)(?=[ \t\n])/;
const JSHINT_LABEL_PATTERN = /^jshint(?:\.unstable)?(?=[ \t\n])/;
// JSHint uses the first value after a colon in each comma-separated option
const JSHINT_LINE_OPTION_PATTERN =
	/(?:^|,)\s*ignore\s*:\s*line(?=\s*(?:[,:]|$))/;
const NEXT_LINE_LINT_PATTERN =
	/^(?:\s*eslint-disable-next-line(?=\s|$)|\p{White_Space}*(?:eslint|oxlint)-disable-next-line(?=\p{White_Space}|$))/u;
const SAME_LINE_LINT_PATTERN =
	/^\s*(?:(?:eslint|oxlint)-disable-line\b|tslint:(?:disable|enable)-line(?=:\s*\S|\s|$))/;
const TSLINT_DIRECTIVE_PATTERN =
	/^\/\/\s*tslint:(?:disable|enable)(?:-(?:line|next-line))?(?=:\s*\S|\s|$)/;
const TSLINT_NEXT_LINE_PATTERN =
	/^\s*tslint:(?:disable|enable)-next-line(?=:\s*\S|\s|$)/;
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
			hasJetBrainsDirective(line) ||
			hasJSHintConfiguration(line) ||
			hasReactRefreshReset(line) ||
			hasSameLineLintDirective(line) ||
			hasTSLintDirective(line) ||
			hasTypeScriptLineSuppression(line),
		// Bundlers keep `//!` comments and those that mention `@license` or
		// `@preserve` as legal comments
		isBlockKept: (line) =>
			line.startsWith('//!') || /@(?:license|preserve)\b/.test(line),
		// ESLint ignores its configuration comments in `//` comments, so a line
		// starting with `global` can join the prose above
		isDirective: (text) =>
			(BLOCK_DIRECTIVE_PATTERN.test(text) &&
				!CONFIGURATION_COMMENT_PATTERN.test(text)) ||
			LINE_DIRECTIVE_PATTERN.test(text) ||
			NEXT_LINE_DIRECTIVE_PATTERN.test(text) ||
			TYPESCRIPT_DIRECTIVE_PATTERN.test(text),
		// A directive that covers the next line stays right above that line,
		// and a comment there stays as written
		isLineKept: (_, index, lines) =>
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
		// line as written so the next run can’t convert it to a block comment
		isUnsafeParagraphStart: (line) => {
			const text = line.replace(/^\/+[ \t]*/, '');

			return (
				(line.startsWith('///') &&
					BLOCK_DIRECTIVE_PATTERN.test(text) &&
					CONFIGURATION_COMMENT_PATTERN.test(text)) ||
				UNFINISHED_SETTING_PATTERN.test(text)
			);
		},
		// Wrapping can put `#sourceURL =` at the start of a comment line
		isUnsafeReflow: (lines) =>
			lines.some(
				(line) =>
					COVERAGE_RANGE_PATTERN.test(line) ||
					hasFlowPragma(line.trimEnd()) ||
					hasLineSuppression(line) ||
					hasEditorModeline(line) ||
					hasJetBrainsDirective(line) ||
					hasJSHintConfiguration(line) ||
					hasReactRefreshReset(line) ||
					hasSameLineLintDirective(line) ||
					hasTSLintDirective(line) ||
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
 * Locates Flow mode pragmas in the first run of header comments. Token
 * positions include preceding strings, semicolons, and the shebang.
 */
export function getFlowPragmaHeader(text: string): {
	end: number;
	positions: number[];
} {
	const positions: number[] = [];
	let end = 0;
	let inComments = false;
	let position = 0;

	for (const match of text.matchAll(FLOW_HEADER_TOKEN_PATTERN)) {
		const { comment } = match.groups!;
		position += 1;

		if (comment === undefined) {
			if (inComments) {
				break;
			}
		} else {
			inComments = true;

			if (hasFlowPragma(comment)) {
				positions.push(position);
				end = match.index + match[0].length;
			}
		}
	}

	return { end, positions };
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
		hasJetBrainsDirective(comment) ||
		hasTSLintNextLineDirective(comment) ||
		(isBlock
			? TYPESCRIPT_SUPPRESSION_PATTERN.test(
					body
						.split('\n')
						.at(-1)!
						.replace(/^[ \t*]*/, '')
				)
			: hasTypeScriptLineSuppression(comment))
	);
}

/**
 * Checks whether a line comment enables or disables TSLint rules.
 */
export function hasTSLintDirective(comment: string): boolean {
	return TSLINT_DIRECTIVE_PATTERN.test(comment);
}

/**
 * Checks for a TSLint next-line directive in a line or block comment.
 */
export function hasTSLintNextLineDirective(comment: string): boolean {
	return TSLINT_NEXT_LINE_PATTERN.test(
		comment.slice(2, comment.startsWith('/*') ? -2 : undefined)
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
	return text.includes('@refresh reset');
}

/**
 * Checks the raw line comment for an inspection suppression read by JetBrains.
 */
export function hasJetBrainsInspectionSuppression(comment: string): boolean {
	return /^\/\/(?:file:)?\s*noinspection\s+[\w.-]+/.test(comment);
}

/**
 * Checks whether a raw JetBrains suppression or injection starts a comment.
 * IntelliLang reads the trimmed line or block comment body before its options.
 */
export function hasJetBrainsDirective(comment: string): boolean {
	return (
		hasJetBrainsInspectionSuppression(comment) ||
		(/^(?:\/\/|\/\*)/.test(comment) &&
			/^\s*language=(?:"[^"\n]+"|[^\s"])/.test(
				comment.slice(2, comment.startsWith('/*') ? -2 : undefined)
			))
	);
}

/**
 * Reads a JSHint configuration label and its payload. JSHint expects a space
 * after the label once it normalizes tabs and block comment line breaks.
 */
function getJSHintConfiguration(
	comment: string
): { label: string; payload: string } | undefined {
	const isBlock = comment.startsWith('/*');
	const body = comment.slice(2, isBlock ? -2 : undefined).trimStart();
	const label =
		JSHINT_LABEL_PATTERN.exec(body)?.[0] ??
		(isBlock ? JSHINT_BLOCK_LABEL_PATTERN.exec(body)?.[0] : undefined);

	return label === undefined
		? undefined
		: { label, payload: body.slice(label.length).trim() };
}

/**
 * Checks whether JSHint recognizes a configuration label in the raw comment.
 */
export function hasJSHintConfiguration(comment: string): boolean {
	return getJSHintConfiguration(comment) !== undefined;
}

/**
 * Checks whether a conversion preserves the configuration JSHint reads.
 */
export function preservesJSHintConfiguration(
	line: string,
	block: string
): boolean {
	const before = getJSHintConfiguration(line);
	const after = getJSHintConfiguration(block);

	// The ESLint configuration conversions deliberately activate shared
	// block-only labels such as `globals`
	return (
		(before?.label === after?.label &&
			before?.payload === after?.payload) ||
		(before === undefined &&
			CONFIGURATION_COMMENT_PATTERN.test(line.replace(/^\/\/[ \t]*/, '')))
	);
}

/**
 * Checks whether a comment asks JSHint to ignore diagnostics on its line.
 */
function hasJSHintLineDirective(comment: string): boolean {
	const configuration = getJSHintConfiguration(comment);

	return (
		(configuration?.label === 'jshint' ||
			configuration?.label === 'jslint') &&
		JSHINT_LINE_OPTION_PATTERN.test(configuration.payload)
	);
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

	return (
		SAME_LINE_LINT_PATTERN.test(body) ||
		hasJSHintLineDirective(comment) ||
		hasSonarMarker(body)
	);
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
