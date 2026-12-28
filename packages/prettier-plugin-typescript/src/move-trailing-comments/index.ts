import type { ParserOptions } from 'prettier';
import type { FoundComments } from '../find-comments/index.ts';
import type { TextEdit } from '../types/index.ts';
import {
	NEXT_LINE_DIRECTIVE_PATTERN,
	NOSONAR_PATTERN,
} from '@standard-config/utilities/constants';
import { hasEditorModeline } from '@standard-config/utilities/editor-directives';
import {
	hasCSpellDirective,
	hasPhysicalLineSuppression,
} from '@standard-config/utilities/line-suppressions';
import {
	TYPESCRIPT_DIRECTIVE_PATTERN,
	UNFINISHED_SETTING_PATTERN,
	UNWRAPPABLE_WHITESPACE_PATTERN,
} from '../constants/index.ts';
import createCommentSyntax, {
	hasFallThroughMarker,
	hasFlowPragma,
	hasLineSensitiveMarker,
	hasReactRefreshReset,
	hasSameLineLintDirective,
	hasSonarMarker,
	isBlockDirectiveInAnyCase,
	isDefaultCaseComment,
	isLineDirectiveInAnyCase,
	trimDirectiveWhitespace,
} from '../create-comment-syntax/index.ts';

/**
 * Moves prose above its host only when the entire host occupies the same source
 * line. A closing delimiter or part of an expression is insufficient.
 */
export default function moveTrailingComments(
	text: string,
	{ comments, hosts, protectedStarts }: FoundComments,
	options: ParserOptions
): TextEdit[] {
	const edits: TextEdit[] = [];
	const syntax = createCommentSyntax();

	for (const [index, comment] of comments.entries()) {
		const { end, isTrailing, start } = comment;

		if (
			!isTrailing ||
			protectedStarts.has(start) ||
			!text.startsWith('//', start)
		) {
			continue;
		}

		const lineStart = text.lastIndexOf('\n', start - 1) + 1;
		const code = text.slice(lineStart, start).trimEnd();
		const insertion = lineStart + code.length - code.trimStart().length;
		const codeEnd = lineStart + code.length;
		const line = text.slice(lineStart, end);
		const raw = text.slice(start, end).trimEnd();
		const directive = trimDirectiveWhitespace(
			raw.replace(/^\/+[ \t]*/, '')
		);

		// Parsers can include a statement’s semicolon in its range. A comma
		// between elements belongs to the enclosing list.
		if (
			(hosts.get(codeEnd) !== insertion &&
				(!/[,;]$/.test(code) ||
					hosts.get(
						lineStart + code.slice(0, -1).trimEnd().length
					) !== insertion)) ||
			(options.parentParser === 'mdx' &&
				options.parser === 'babel' &&
				text.slice(0, insertion).trim() === '') ||
			directive === '' ||
			syntax.isBlockKept(raw) ||
			hasCSpellDirective(line) ||
			hasEditorModeline(line) ||
			hasFlowPragma(raw) ||
			hasPhysicalLineSuppression(line) ||
			hasPhysicalLineSuppression(raw) ||
			hasSonarMarker(raw.slice(2)) ||
			hasFallThroughMarker(raw) ||
			hasLineSensitiveMarker(raw) ||
			isDefaultCaseComment(raw) ||
			hasReactRefreshReset(raw) ||
			hasSameLineLintDirective(raw) ||
			isBlockDirectiveInAnyCase(directive) ||
			isLineDirectiveInAnyCase(directive) ||
			NEXT_LINE_DIRECTIVE_PATTERN.test(directive) ||
			NOSONAR_PATTERN.test(directive) ||
			TYPESCRIPT_DIRECTIVE_PATTERN.test(directive) ||
			UNFINISHED_SETTING_PATTERN.test(directive)
		) {
			continue;
		}

		const above = comments[index - 1];
		const indentation = text.slice(lineStart, insertion);
		// Moving into a protected block would keep the new prose from wrapping
		// and could duplicate an existing separator.
		let next = insertion;
		let kept = false;

		for (let i = index - 1; i >= 0; i--) {
			const previous = comments[i]!;

			if (
				previous.isTrailing ||
				!text.startsWith('//', previous.start) ||
				!/^[ \t]*\n[ \t]*$/.test(text.slice(previous.end, next))
			) {
				break;
			}

			if (syntax.isBlockKept(text.slice(previous.start, previous.end))) {
				kept = true;
				break;
			}

			next = previous.start;
		}

		if (kept) {
			continue;
		}

		// The printer can only join the comments if both use ordinary
		// whitespace. Prettier trims trailing whitespace on the first pass.
		const preceding =
			above && next !== insertion
				? text.slice(above.start, above.end).trimEnd()
				: '';
		const separate =
			preceding !== '' &&
			preceding !== '//' &&
			!UNWRAPPABLE_WHITESPACE_PATTERN.test(preceding) &&
			!UNWRAPPABLE_WHITESPACE_PATTERN.test(raw);
		edits.push(
			{
				end: insertion,
				source: { end, start },
				start: insertion,
				text: `${separate ? `//\n${indentation}` : ''}${raw}\n${indentation}`,
			},
			{ end, start: codeEnd, text: '' }
		);
	}
	return edits;
}
