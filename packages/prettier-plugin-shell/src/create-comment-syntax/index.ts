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
	DIRECTIVE_PATTERN,
	DIRECTIVE_VARIANT_PATTERN,
	IGNORE_MARKER_PATTERN,
	PRAGMA_PATTERN,
	PRAGMA_VARIANT_PATTERN,
	PRESERVED_COMMENT_PREFIX_PATTERN,
	SCHEDULER_DIRECTIVE_PATTERN,
	SHELLCHECK_WHITESPACE_PATTERN,
} from '../constants/index.ts';
import hasTrailingDirectiveMarker from '../has-trailing-directive-marker/index.ts';

// The scheduler entries match a scheduler name or `$` that the next word could
// complete into a directive, and words that already start one, such as `$-cwd`,
// `SBATCH--time`, or `flux:`. Modelines and names that also start ordinary
// prose keep their exact spellings. The guard matches `bats` in any case
// because it can start a file or test tag directive.
const UNSAFE_LINE_START_PATTERN =
	/^(?:#|\$-[a-z]|-\*-|(?:BSUB|MSUB|PBS|PJM|SBATCH)["']?-|(?:cspell|spell-?checker):|dotenv-linter:|pragma:|SPDX-|(?:\$|bats|BSUB|c8|endregion|istanbul|MSUB|PBS|PJM|SBATCH|v8)$|(?-i:OAR["']?-|(?:flux|FLUX):|shellcheck|vi:|vim:|(?:OAR|region)$))/i;

/**
 * Returns the syntax of shell comments, where pragmas count as directives only
 * in the comments that start the file.
 */
export default function createCommentSyntax(isLeading: boolean): CommentSyntax {
	return {
		hasLineSensitiveMarker: (line) =>
			PRESERVED_COMMENT_PREFIX_PATTERN.test(line) ||
			GITLEAKS_ALLOW_PATTERN.test(line) ||
			hasCSpellDirective(line) ||
			hasEditorModeline(line) ||
			hasPhysicalLineSuppression(line),
		// Keep blocks with a `#!` line as written in case they hold license
		// text, as with JavaScript’s `/*! */` comments.
		isBlockKept: (line) =>
			line.startsWith('#!') || IGNORE_MARKER_PATTERN.test(line),
		// Check case variants when reflow could create a directive.
		// `isLineKept` preserves existing variants before spacing directives.
		isDirective: (text) =>
			DIRECTIVE_PATTERN.test(
				text.replace(SHELLCHECK_WHITESPACE_PATTERN, '')
			) ||
			DIRECTIVE_VARIANT_PATTERN.test(text) ||
			NEXT_LINE_DIRECTIVE_PATTERN.test(text) ||
			SCHEDULER_DIRECTIVE_PATTERN.test(text) ||
			(isLeading && PRAGMA_VARIANT_PATTERN.test(text.trim())),
		// Keep next-line directives with the line they cover. Scheduler
		// directives often sit together below a short comment, so keep their
		// spacing too.
		isLineKept: (texts, index, lines) =>
			NEXT_LINE_DIRECTIVE_PATTERN.test(texts[index]!) ||
			NEXT_LINE_DIRECTIVE_PATTERN.test(texts[index - 1] ?? '') ||
			hasPhysicalNextLineSuppression(lines[index - 1] ?? '') ||
			isSchedulerDirectiveLine(lines, index) ||
			isDirectiveVariant(texts[index]!, isLeading),
		// Only spaces and tabs separate words during reflow. ShellCheck also
		// skips some Unicode spaces before a directive.
		isUnsafeLineStart: (word, isLastWord) =>
			NEXT_LINE_DIRECTIVE_PATTERN.test(word) ||
			hasPhysicalLineSuppression(`# ${word}`) ||
			UNSAFE_LINE_START_PATTERN.test(
				word.replace(SHELLCHECK_WHITESPACE_PATTERN, '')
			) ||
			(isLeading &&
				isLastWord &&
				PRAGMA_VARIANT_PATTERN.test(word.trim())),
		isUnsafeParagraphStart: () => false,
		// A bare pragma matters only if it takes up the whole rendered line.
		isUnsafeReflow: (lines) =>
			lines.some(
				(line) =>
					hasCSpellDirective(line) ||
					hasEditorModeline(line) ||
					hasPhysicalLineSuppression(line) ||
					SCHEDULER_DIRECTIVE_PATTERN.test(line) ||
					(isLeading &&
						PRAGMA_VARIANT_PATTERN.test(line.slice(1).trim()))
			),
		marker: '#',
	};
}

/**
 * Checks for a case variant to keep without adding empty comment lines. Pragmas
 * count only in the leading comments.
 */
function isDirectiveVariant(text: string, isLeading: boolean): boolean {
	return (
		(DIRECTIVE_VARIANT_PATTERN.test(text) &&
			!DIRECTIVE_PATTERN.test(text)) ||
		(isLeading &&
			PRAGMA_VARIANT_PATTERN.test(text.trim()) &&
			!PRAGMA_PATTERN.test(text.trim()))
	);
}

/**
 * Checks for a scheduler directive or a PBS continuation line.
 */
export function isSchedulerDirectiveLine(
	lines: ReadonlyArray<string>,
	index: number,
	commentLines?: ReadonlySet<number>
): boolean {
	return (
		SCHEDULER_DIRECTIVE_PATTERN.test(lines[index]!) ||
		hasTrailingDirectiveMarker(lines, index - 1, false, commentLines)
	);
}
