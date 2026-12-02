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
	BURST_BUFFER_DIRECTIVE_PATTERN,
	COBALT_DIRECTIVE_PATTERN,
	DIRECTIVE_PATTERN,
	IGNORE_MARKER_PATTERN,
	PRAGMA_PATTERN,
	PRESERVED_COMMENT_PREFIX_PATTERN,
	SCHEDULER_DIRECTIVE_PATTERN,
	ZSH_COMPLETION_HEADER_PATTERN,
} from '../constants/index.ts';
import hasTrailingDirectiveMarker from '../has-trailing-directive-marker/index.ts';

// The scheduler entries match a scheduler name or `$` that the next word could
// complete into a directive, and words that already start one, such as `$-cwd`,
// `SBATCH--time`, or `flux:`
const UNSAFE_LINE_START_PATTERN =
	/^(?:#|\$-[A-Za-z]|-\*-|(?:BSUB|COBALT|MSUB|OAR|PBS|PJM|SBATCH)["']?-|(?:cSpell|cspell|spell-?checker):|dotenv-linter:|(?:flux|FLUX):|pragma:|shellcheck|SPDX-|vi:|vim:|(?:\$|bats|BSUB|c8|COBALT|endregion|istanbul|MSUB|OAR|PBS|PJM|prettier-ignore|region|SBATCH|v8)$)/;

/**
 * Returns the syntax of shell comments, where pragmas count as directives only
 * in the comments that start the file.
 */
export default function createCommentSyntax(isLeading: boolean): CommentSyntax {
	return {
		hasLineSensitiveMarker: (line) =>
			PRESERVED_COMMENT_PREFIX_PATTERN.test(line) ||
			line.includes(GITLEAKS_ALLOW_MARKER) ||
			hasCSpellDirective(line) ||
			hasEditorModeline(line) ||
			hasPhysicalLineSuppression(line),
		// Keep blocks with a `#!` line as written in case they hold license
		// text, as with JavaScript’s `/*! */` comments
		isBlockKept: (line) =>
			line.startsWith('#!') || IGNORE_MARKER_PATTERN.test(line),
		isDirective: (text) =>
			DIRECTIVE_PATTERN.test(text) ||
			NEXT_LINE_DIRECTIVE_PATTERN.test(text) ||
			SCHEDULER_DIRECTIVE_PATTERN.test(text) ||
			(isLeading && PRAGMA_PATTERN.test(text.trim())),
		// A directive that covers the next line stays right above that line,
		// and a comment there stays as written. Scheduler directives stay as
		// written without empty lines around them, since they often sit in
		// groups below short comments
		isLineKept: (texts, index, lines) =>
			ZSH_COMPLETION_HEADER_PATTERN.test(lines[index]!) ||
			NEXT_LINE_DIRECTIVE_PATTERN.test(texts[index]!) ||
			NEXT_LINE_DIRECTIVE_PATTERN.test(texts[index - 1] ?? '') ||
			hasPhysicalNextLineSuppression(lines[index - 1] ?? '') ||
			isSchedulerDirectiveLine(lines, index),
		isUnsafeLineStart: (word, isLastWord, followingWords) => {
			const schedulerStart = /^(?:@|BB$|DW$)/.test(word)
				? [word, ...followingWords].join(' ')
				: '';

			return (
				NEXT_LINE_DIRECTIVE_PATTERN.test(word) ||
				hasPhysicalLineSuppression(`# ${word}`) ||
				UNSAFE_LINE_START_PATTERN.test(word) ||
				word === 'BB_LUA' ||
				SCHEDULER_DIRECTIVE_PATTERN.test(schedulerStart) ||
				(isLeading && isLastWord && PRAGMA_PATTERN.test(word.trim()))
			);
		},
		isUnsafeParagraphStart: () => false,
		// A bare pragma matters only if it takes up the whole rendered line
		isUnsafeReflow: (lines) =>
			lines.some(
				(line) =>
					hasCSpellDirective(line) ||
					hasEditorModeline(line) ||
					hasPhysicalLineSuppression(line) ||
					SCHEDULER_DIRECTIVE_PATTERN.test(line) ||
					(isLeading && PRAGMA_PATTERN.test(line.slice(1).trim()))
			),
		marker: '#',
	};
}

/**
 * Checks for a scheduler directive or a PBS continuation line.
 */
export function isSchedulerDirectiveLine(
	lines: ReadonlyArray<string>,
	index: number
): boolean {
	return (
		SCHEDULER_DIRECTIVE_PATTERN.test(lines[index]!) ||
		BURST_BUFFER_DIRECTIVE_PATTERN.test(lines[index]!) ||
		COBALT_DIRECTIVE_PATTERN.test(lines[index]!) ||
		hasTrailingDirectiveMarker(lines, index - 1)
	);
}
