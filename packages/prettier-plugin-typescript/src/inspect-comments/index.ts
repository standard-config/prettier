import type { ParserOptions } from 'prettier';
import type { TextRange } from '../types/index.ts';
import { SEMGREP_PREVIOUS_LINE_PATTERN } from '@standard-config/utilities/constants';
import { hasPhysicalNextLineSuppression } from '@standard-config/utilities/line-suppressions';
import {
	canTargetSameLine,
	isNextLineDirective,
} from '../create-comment-syntax/index.ts';
import { getLanguages } from '../parse-oxc/index.ts';
import { skipWhitespaceForward } from '../skip-whitespace/index.ts';

export type AttachedComment = {
	leading?: boolean;
	printed?: boolean;
	trailing?: boolean;
};

type Attachment = {
	comments: AttachedComment[];
	type: string;
};

export type CommentContext = {
	attachments: Map<Attachment, boolean>;
	fallThroughOffsets: Set<number>;
	hosts: Map<number, number>;
	protectedStarts: Set<number>;
};

type ArrayElement = {
	argument?: { value?: unknown };
	operator?: string;
	value?: unknown;
};

type SwitchStatement = {
	cases: Array<{ consequent: Array<{ type: string }> }>;
};

// Leading comments on members of these lists start a printed line.
const LIST_KEYS = new Set([
	'arguments',
	'attributes',
	'body',
	'cases',
	'consequent',
	'directives',
	'elements',
	'members',
	'params',
	'properties',
]);

/**
 * Identifies comment owners and the comments to protect so the preprocessor and
 * printer agree on which comments can change.
 */
export default function inspectComments(
	ast: unknown,
	options: ParserOptions
): CommentContext {
	const attachments = new Map<Attachment, boolean>();
	const fallThroughOffsets = new Set<number>();
	const hosts = new Map<number, number>();
	const closingLines = new Set<number>();
	const protectedRanges: TextRange[] = [];
	const protectedStarts = new Set<number>();
	const ranges: Array<TextRange & { trailing: boolean }> = [];
	const text = options.originalText;
	const visited = new Set<unknown>();
	const stack = [{ node: ast, key: '' }];
	let firstJSX = text.length;
	let hasTypeSyntax = false;

	while (stack.length > 0) {
		const { key, node } = stack.pop()!;

		if (typeof node !== 'object' || node === null || visited.has(node)) {
			continue;
		}

		visited.add(node);
		const owner = node as Attachment;
		const { comments, type } = owner;
		const inList = LIST_KEYS.has(key);

		if (Array.isArray(comments)) {
			attachments.set(owner, inList);

			// Prettier can bring comments separated by syntax onto one line.
			// Wrapping there can reorder the text on subsequent passes.
			const separated = comments.some((comment, index) => {
				const previous = comments[index - 1];

				if (!previous) {
					return false;
				}

				const end = options.locEnd(previous);
				const start = options.locStart(comment);

				return (
					skipWhitespaceForward(text, end) < start &&
					!(
						previous.leading &&
						comment.trailing &&
						end <= options.locStart(node) &&
						start >= options.locEnd(node)
					)
				);
			});

			for (const comment of comments) {
				const start = options.locStart(comment);
				const end = options.locEnd(comment);

				// Prettier can move comments before a block onto the preceding
				// line. Reflow can reverse lines and directive conversion can
				// leave a comment unprinted. Inside an expression, converting a
				// directive beside another comment can change its target.
				if (
					separated ||
					(type === 'BlockStatement' &&
						!inList &&
						comment.leading === true) ||
					// Moving a sibling before the switch closes must not
					// enable directive conversion on a later pass.
					((comments.length > 1 || type === 'SwitchCase') &&
						(comment.trailing === true ||
							(!inList && comment !== comments[0])) &&
						isNextLineDirective(text.slice(start, end)))
				) {
					protectedStarts.add(start);
				}

				ranges.push({
					end,
					start,
					trailing: inList && !separated && comment.trailing === true,
				});
			}
		}

		if (
			inList &&
			key !== 'cases' &&
			key !== 'attributes' &&
			typeof type === 'string'
		) {
			hosts.set(options.locEnd(node), options.locStart(node));
		}

		if (
			!options.semi &&
			(type === 'JSXClosingElement' || type === 'JSXClosingFragment')
		) {
			closingLines.add(lineEnd(text, options.locEnd(node)));
		}

		if (type === 'JSXElement' || type === 'JSXFragment') {
			firstJSX = Math.min(firstJSX, options.locStart(node));

			// In a nested closing tag, Prettier can print a comment as JSX
			// text. Leave its exact contents to the built-in printer.
			if (
				key === 'children' &&
				'closingElement' in node &&
				node.closingElement
			) {
				protectedRanges.push({
					end: options.locEnd(node.closingElement),
					start: options.locStart(node.closingElement),
				});
			}
		} else if (
			type === 'TSTypeAssertion' ||
			(type === 'ArrowFunctionExpression' &&
				'typeParameters' in node &&
				Boolean(node.typeParameters))
		) {
			hasTypeSyntax = true;
		}

		if (type === 'SwitchStatement') {
			addFallThroughOffsets(
				node as SwitchStatement,
				fallThroughOffsets,
				options
			);
		}

		// Prettier packs numeric elements into rows. Include empty arrays
		// because expanding an inline comment can move code to another line.
		if (
			type === 'ArrayExpression' &&
			(node as { elements: unknown[] }).elements.every((element) => {
				if (!element) {
					return false;
				}

				const { argument, operator, value } = element as ArrayElement;
				const number =
					operator === '+' || operator === '-'
						? argument?.value
						: value;

				return typeof number === 'number';
			})
		) {
			protectedRanges.push({
				end: options.locEnd(node),
				start: options.locStart(node),
			});
		}

		for (const [field, value] of Object.entries(node)) {
			if (['comments', 'loc', 'range', 'tokens'].includes(field)) {
				continue;
			}

			if (Array.isArray(value)) {
				// Prettier prints a lone switch block beside the case label.
				const statements =
					field === 'consequent'
						? (value as Array<{ type: string }>).filter(
								(item) => item.type !== 'EmptyStatement'
							)
						: undefined;
				const singleBlock =
					statements?.length === 1 &&
					statements[0]!.type === 'BlockStatement';

				for (const item of value) {
					stack.push({ node: item, key: singleBlock ? '' : field });
				}
			} else if (value && typeof value === 'object') {
				stack.push({ node: value, key: '' });
			}
		}
	}

	// When both TypeScript and TSX are possible, editing a comment can change
	// whether `<T>` starts a type assertion, a generic arrow function, or JSX.
	const hasJSX = firstJSX < text.length;
	const languages =
		(hasJSX || hasTypeSyntax) &&
		(options.parser === 'oxc-ts' || options.parser === 'typescript')
			? getLanguages(text, options.filepath, 'ts')
			: [];
	const checkJSX = languages.includes('ts') && languages.includes('tsx');

	ranges.sort((a, b) => a.start - b.start);

	// When Prettier joins lines, a backtick or `/*` in a trailing comment after
	// JSX can start a template literal or block comment. Joining comment lines
	// can also balance braces so a type assertion parses as JSX.
	const protectAll =
		checkJSX &&
		(hasJSX
			? text.includes('`', firstJSX) ||
				hasStrayBlockCommentStart(text, ranges)
			: text.includes('</') || text.includes('/>'));
	let searchFrom: number | undefined;
	let targetEnd = -1;
	let lintEnd = -1;
	let trailingEnd = -1;

	// These protected ranges cannot nest. Consume them in source order along
	// with the comments to keep the scan linear after sorting.
	protectedRanges.sort((a, b) => b.start - a.start);

	for (const { end, start, trailing } of ranges) {
		while (
			protectedRanges.length > 0 &&
			protectedRanges.at(-1)!.end <= start
		) {
			protectedRanges.pop();
		}

		if (searchFrom !== undefined) {
			// Prettier can pull a comma or semicolon onto the preceding line.
			const offset = text.slice(searchFrom, start).search(/[^\s,;]/);

			if (offset !== -1) {
				targetEnd = lineEnd(text, searchFrom + offset);
				searchFrom = undefined;
			}
		}

		if (
			searchFrom !== undefined ||
			start < targetEnd ||
			start < lintEnd ||
			(protectedRanges.length > 0 &&
				protectedRanges.at(-1)!.start < start)
		) {
			protectedStarts.add(start);
		}

		const comment = text.slice(start, end);

		// A comment following an opening brace can move onto its own line.
		// Preserve its separator from the paragraph below it.
		if (
			trailingEnd !== -1 &&
			comment.trimEnd() === '//' &&
			/^[ \t]*\n[ \t]*$/.test(text.slice(trailingEnd, start))
		) {
			protectedStarts.add(start);
		}

		trailingEnd =
			comment.startsWith('//') &&
			text.slice(text.lastIndexOf('\n', start - 1) + 1, start).trim()
				? end
				: -1;

		// Without a semicolon, a comment after ambiguous JSX can keep the next
		// statement out of a TypeScript comparison.
		if (
			(checkJSX &&
				comment.startsWith('//') &&
				closingLines.has(lineEnd(text, end)) &&
				skipWhitespaceForward(text, end) < text.length) ||
			protectAll ||
			(checkJSX && (comment.includes('</') || comment.includes('/>')))
		) {
			protectedStarts.add(start);
		}

		// Moving a comment above a lint range boundary can change which rules
		// apply to the comment itself.
		if (
			/^\/\*(?:\s*|\p{White_Space}*)(?:eslint|oxlint)-(?:disable|enable)\b/iu.test(
				comment
			)
		) {
			lintEnd = lineEnd(text, end);
		}

		// A detect-secrets marker must start its own line. A detached comma
		// between comments can put it there. Keep Semgrep protection even after
		// code. Prettier can leave just punctuation before the
		// marker, as in `} // nosem`.
		if (
			isNextLineDirective(comment) ||
			(hasPhysicalNextLineSuppression(comment) &&
				(!trailing ||
					SEMGREP_PREVIOUS_LINE_PATTERN.test(comment) ||
					hasPhysicalNextLineSuppression(
						text.slice(
							text.lastIndexOf('\n', start - 1) + 1,
							lineEnd(text, end)
						)
					)))
		) {
			// Prettier and Istanbul can find their target on the same line.
			// Keep any wider protection from a preceding directive.
			searchFrom = canTargetSameLine(comment)
				? Math.max(searchFrom ?? end, end)
				: lineEnd(text, end);
		} else if (searchFrom !== undefined) {
			searchFrom = Math.max(searchFrom, end);
		}
	}
	return {
		attachments,
		fallThroughOffsets,
		hosts,
		protectedStarts,
	};
}

/**
 * Records where a fall-through marker can appear before the next switch clause.
 * If a single block forms the preceding clause’s body, the marker can also
 * appear just inside its closing brace.
 */
function addFallThroughOffsets(
	{ cases }: SwitchStatement,
	offsets: Set<number>,
	options: ParserOptions
): void {
	for (const [index, clause] of cases.entries().drop(1)) {
		offsets.add(options.locStart(clause));
		const { consequent } = cases[index - 1]!;

		if (
			consequent.length === 1 &&
			consequent[0]!.type === 'BlockStatement'
		) {
			offsets.add(options.locEnd(consequent[0]) - 1);
		}
	}
}

/**
 * Checks for `/*` outside block comments. Prettier can move a line comment
 * containing `/*` past a closing JSX tag.
 */
function hasStrayBlockCommentStart(
	text: string,
	ranges: ReadonlyArray<TextRange>
): boolean {
	let opener = text.indexOf('/*');

	for (const { end, start } of ranges) {
		if (opener < start) {
			break;
		}

		// Converted directives count as block comments too.
		if (opener === start) {
			opener = text.indexOf('/*', end);
		}
	}
	return opener !== -1;
}

export function lineEnd(text: string, start: number): number {
	const newline = text.indexOf('\n', start);
	return newline === -1 ? text.length : newline;
}
