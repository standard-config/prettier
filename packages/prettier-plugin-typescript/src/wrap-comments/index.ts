import type { ParserOptions } from 'prettier';
import type { FoundComment } from '../find-comments/index.ts';
import type { ParserName, PluginOptions, TextEdit } from '../types/index.ts';
import { findLiteralBlockLines } from '@standard-config/utilities/format-comment-block';
import { hasCSpellDirective } from '@standard-config/utilities/line-suppressions';
import {
	BLOCK_DIRECTIVE_PATTERN,
	LEADING_COMMENTS_PATTERN,
} from '../constants/index.ts';
import createCommentSyntax, {
	hasFlowPragma,
	hasLineCommentMarker,
	hasSameLineLintDirective,
	trimDirectiveWhitespace,
} from '../create-comment-syntax/index.ts';
import { isFlowFile } from '../create-oxc-parser/index.ts';
import findComments, { isOnOwnLine } from '../find-comments/index.ts';
import mapCursor from '../map-cursor/index.ts';
import moveTrailingComments from '../move-trailing-comments/index.ts';
import parseOxc from '../parse-oxc/index.ts';
import { skipWhitespaceForward } from '../skip-whitespace/index.ts';

/**
 * Moves trailing comments and converts directives to block comments when safe.
 * The printer wraps prose at each comment’s final indentation.
 */
export default async function wrapComments(
	text: string,
	name: ParserName,
	options: ParserOptions,
	usesBaseParser: boolean
): Promise<string> {
	const move = (options as PluginOptions).tsCommentWrap !== 'full-line';

	if (
		!text.includes('//') ||
		!text.split('\n').some((line) => {
			const start = line.indexOf('//');

			if (start === -1) {
				return false;
			}

			const body = trimDirectiveWhitespace(
				line
					.slice(start + 2)
					.replace(/^[ \t]*/, '')
					.trimEnd()
			);
			return (
				(move && line.slice(0, start).trim() !== '') ||
				BLOCK_DIRECTIVE_PATTERN.test(body)
			);
		})
	) {
		return text;
	}

	// The `//` in a URL can look like a trailing comment. When Oxc is the
	// active parser, it can rule out line comments without printing the file.
	// Skip the extra parse if a line comment already looks likely.
	if (
		usesBaseParser &&
		(name === 'oxc-ts' ||
			(name === 'oxc' && !isFlowFile(text, options.filepath))) &&
		!/(?:^|\s)\/\//.test(text)
	) {
		try {
			const language = name === 'oxc' ? 'js' : 'ts';
			const { comments } = parseOxc(text, options.filepath, language);

			// The printer can wrap block comments without this pass.
			if (comments.every(({ type }) => type === 'Block')) {
				return text;
			}
		} catch {
			// Finding comments would fail too. Let Prettier report the error.
			return text;
		}
	}

	const found = await findComments(text, name, options);
	const edits = move ? moveTrailingComments(text, found, options) : [];
	const ownLines = found.comments.filter(
		({ end, isTrailing, start }) =>
			!isTrailing &&
			text.startsWith('//', start) &&
			isOnOwnLine(text, start, end)
	);
	const leadingEnd = LEADING_COMMENTS_PATTERN.exec(text)![0].length;

	for (const group of groupComments(text, ownLines)) {
		const syntax = createCommentSyntax(group[0]!.start < leadingEnd);
		const lines = group.map(({ end, start }) =>
			text.slice(start, end).trimEnd()
		);

		if (lines.some((line) => syntax.isBlockKept(line))) {
			continue;
		}

		let first = 0;
		let literal: Set<number> | undefined;

		for (const [index, { end, start }] of group.entries()) {
			const line = lines[index]!;
			const body = line.replace(/^\/\/[ \t]*/, '');
			const directive = trimDirectiveWhitespace(body);

			if (
				!BLOCK_DIRECTIVE_PATTERN.test(directive) ||
				found.protectedStarts.has(start) ||
				!canConvertLine(line)
			) {
				continue;
			}

			literal ??= findLiteralBlockLines(lines.slice(first), syntax);

			if (literal.has(index - first)) {
				continue;
			}

			edits.push({ end, start, text: `/* ${body} */` });

			// A block comment ends the group. Backticks in the remaining lines
			// can pair differently once the directive is gone.
			first = index + 1;
			literal = undefined;
		}
	}

	if (edits.length === 0) {
		return text;
	}

	edits.sort((a, b) => a.start - b.start);
	const edited = applyEdits(text, edits);

	// Moving a comment above the first statement can turn `@flow` in an email
	// address into a pragma.
	if (
		(name === 'babel' || name === 'oxc') &&
		isFlowFile(text, options.filepath) !==
			isFlowFile(edited, options.filepath)
	) {
		return text;
	}

	// A move or conversion can split a suppressed line. Discard all edits if
	// any directive’s target changes.
	const { comments, directiveTargets, protectedStarts } = await findComments(
		edited,
		name,
		options
	);
	const targets = found.directiveTargets;

	if (
		targets.length !== directiveTargets.length ||
		targets.some((target, index) => target !== directiveTargets[index])
	) {
		return text;
	}

	// A converted directive can attach to a different node and join a group
	// that must stay intact.
	const starts = new Set(
		comments
			.filter(
				({ isTrailing, start }) =>
					!isTrailing && !protectedStarts.has(start)
			)
			.map((comment) => comment.start)
	);
	let shift = 0;

	for (const edit of edits) {
		// Check the moved comment itself. Its empty separator can be protected
		// to keep the preceding paragraph separate.
		const start = edit.start + shift;
		const commentStart = edit.text.startsWith('//\n')
			? skipWhitespaceForward(edited, start + 2)
			: start;

		if (edit.text && !starts.has(commentStart)) {
			return text;
		}

		shift += edit.text.length - (edit.end - edit.start);
	}

	options.cursorOffset = mapCursor(
		text,
		edits,
		options.cursorOffset as number
	);
	return edited;
}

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
 * Checks whether a two-slash line can take a block closer without changing its
 * contents or a line-sensitive setting.
 */
function canConvertLine(line: string): boolean {
	const block = `/* ${line.replace(/^\/\/[ \t]*/, '')} */`;

	return (
		!hasLineCommentMarker(line) &&
		!hasFlowPragma(line) &&
		/^\/\/(?!\/)/.test(line) &&
		!line.includes('*/') &&
		!hasCSpellDirective(block) &&
		hasSameLineLintDirective(block) === hasSameLineLintDirective(line)
	);
}
