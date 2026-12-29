import type { ParserOptions } from 'prettier';
import type { TextRange } from '../types/index.ts';
import { SEMGREP_PREVIOUS_LINE_PATTERN } from '@standard-config/utilities/constants';
import { hasPhysicalNextLineSuppression } from '@standard-config/utilities/line-suppressions';
import {
	canTargetSameLine,
	hasSameLineLintDirective,
	isNextLineDirective,
} from '../create-comment-syntax/index.ts';
import { getLanguages } from '../parse-oxc/index.ts';
import {
	skipWhitespaceBackward,
	skipWhitespaceForward,
} from '../skip-whitespace/index.ts';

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
	unsplittable: Set<Attachment>;
};

type AbstractMethod = {
	key: Attachment;
	value: { returnType?: Attachment };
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
	// Each item can end a directive’s protection on the line containing the
	// stored offset. Most items need only their first line.
	const itemLines = new Map<number, number>();
	const methodEnds = new Map<Attachment, number>();
	const protectedRanges: TextRange[] = [];
	const protectedStarts = new Set<number>();
	const ranges: Array<
		TextRange & {
			directive: boolean;
			leading: boolean;
			owner: Attachment;
			startsLine: boolean;
			trailing: boolean;
		}
	> = [];
	const text = options.originalText;
	const unsplittable = new Set<Attachment>();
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

		if (
			key === 'body' ||
			key === 'cases' ||
			key === 'consequent' ||
			key === 'directives'
		) {
			const start = options.locStart(node);
			itemLines.set(start, start);
		}

		// A non-empty block closes on its own line, even when the directive is
		// in the block’s last statement.
		if (
			type === 'BlockStatement' &&
			'body' in node &&
			Array.isArray(node.body) &&
			node.body.length > 0
		) {
			const close = options.locEnd(node) - 1;
			itemLines.set(close, close);
		}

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
				const value = text.slice(start, end);
				const nextLine = isNextLineDirective(value);

				// Prettier can move comments before a block onto the preceding
				// line. Reflow can reverse their order. Prettier throws if
				// directive conversion leaves a comment unprinted. In
				// expressions, converting a directive next to another comment
				// can change its target.
				if (
					separated ||
					// Prettier can attach a directive inside an import or export
					// as a leading comment on the specifier. Check its position.
					(((key === 'specifiers' &&
						start >= options.locStart(node)) ||
						(!comment.leading &&
							!comment.trailing &&
							('params' in node || 'parameters' in node))) &&
						(nextLine || hasSameLineLintDirective(value))) ||
					(type === 'BlockStatement' &&
						!inList &&
						comment.leading === true) ||
					// Moving a sibling before the switch closes must not
					// enable directive conversion on a later pass.
					((comments.length > 1 || type === 'SwitchCase') &&
						(comment.trailing === true ||
							(!inList && comment !== comments[0])) &&
						nextLine)
				) {
					protectedStarts.add(start);
				}

				const trailing = !separated && comment.trailing === true;

				// A `detect-secrets` next-line suppression must start its own
				// line. A detached comma between comments can put it there.
				//
				// Keep Semgrep protection after code. Prettier can leave only
				// punctuation before the marker, as in `} // nosem`.
				const directive =
					nextLine ||
					(hasPhysicalNextLineSuppression(value) &&
						(!inList ||
							!trailing ||
							SEMGREP_PREVIOUS_LINE_PATTERN.test(value) ||
							hasPhysicalNextLineSuppression(
								text.slice(
									text.lastIndexOf('\n', start - 1) + 1,
									lineEnd(text, end)
								)
							)));

				const startsLine =
					text
						.slice(text.lastIndexOf('\n', start - 1) + 1, start)
						.trim() === '';

				ranges.push({
					directive,
					end,
					// A separator between comments can move before both and put
					// the directive beside the earlier comment.
					leading:
						startsLine &&
						comment.leading === true &&
						!separated &&
						(inList ||
							key === 'directTarget' ||
							key === 'specifiers' ||
							key === 'types' ||
							type === 'TSUnionType'),
					owner,
					start,
					startsLine,
					trailing,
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

		// Prettier can bring comments on an abstract method’s name and return
		// type together, then reverse line comments on a later pass.
		if (type === 'TSAbstractMethodDefinition') {
			const method = node as AbstractMethod;
			// Prettier can print comments on the name below the signature.
			methodEnds.set(method.key, lineEnd(text, options.locEnd(node)));

			if (method.value.returnType?.comments) {
				unsplittable.add(method.key);
				// Comments later in the signature can move onto its first line.
				itemLines.set(options.locStart(node), options.locEnd(node));
			}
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
				// For a leading directive on its own line, protection can end
				// at the first line of code in these positions.
				const directTarget =
					field === 'init' ||
					(field === 'right' &&
						(type === 'LogicalExpression' ||
							type === 'BinaryExpression')) ||
					(type === 'ArrowFunctionExpression' && field === 'body');
				stack.push({
					node: value,
					key: directTarget ? 'directTarget' : '',
				});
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
	let itemsRemaining = 0;
	let targetEnd = -1;
	let lintEnd = -1;
	let trailingEnd = -1;

	// Consume protected ranges in source order along with the comments to keep
	// the scan linear after sorting.
	protectedRanges.sort((a, b) => b.start - a.start);

	for (const [
		index,
		{ directive, end, leading, owner, start, startsLine, trailing },
	] of ranges.entries()) {
		while (
			protectedRanges.length > 0 &&
			protectedRanges.at(-1)!.end <= start
		) {
			protectedRanges.pop();
		}

		// A separator before a complete item and a forced break after it keep
		// the item off the directive’s line. A directive beside the opening
		// delimiter can still join the first item.
		if (
			itemsRemaining > 0 &&
			searchFrom !== undefined &&
			searchFrom < start
		) {
			const codeEnd = skipWhitespaceBackward(text, start);
			const item =
				hosts.get(codeEnd) ??
				(/[,;]/.test(text[codeEnd - 1]!)
					? hosts.get(skipWhitespaceBackward(text, codeEnd - 1))
					: undefined);

			if (
				item !== undefined &&
				item >= searchFrom &&
				/[,;]/.test(text[skipWhitespaceBackward(text, item) - 1]!) &&
				(text.startsWith('//', start) ||
					(text.slice(codeEnd, start).includes('\n') &&
						text.slice(end, lineEnd(text, end)).trim() === ''))
			) {
				itemLines.set(item, item);
			}
		}

		// Prettier can pull the rest of a header onto a directive’s line.
		// Include the first line of the next statement, case, or member.
		while (searchFrom !== undefined && searchFrom < start) {
			const offset = text.slice(searchFrom, start).search(/[^\s,;]/);

			if (offset === -1) {
				break;
			}

			const codeStart: number = searchFrom + offset;
			const last = itemLines.get(codeStart);
			targetEnd = lineEnd(text, last ?? codeStart);

			if (last !== undefined && itemsRemaining > 0) {
				itemsRemaining--;
			}

			searchFrom = itemsRemaining > 0 ? targetEnd : undefined;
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

		trailingEnd = comment.startsWith('//') && !startsLine ? end : -1;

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

		if (directive) {
			// Prettier can print earlier comments below a directive, even
			// across intervening notes. Once we cross code, protect only prose
			// whose owner can print at or after the directive.
			let crossesCode = false;

			for (let i = index - 1; i >= 0; i--) {
				const previous = ranges[i]!;

				if (previous.directive) {
					break;
				}

				crossesCode ||= /[^\s,;():]/.test(
					text.slice(previous.end, ranges[i + 1]!.start)
				);

				if (
					previous.startsLine &&
					previous.owner !== owner &&
					(!crossesCode ||
						(methodEnds.get(previous.owner) ??
							options.locStart(previous.owner)) >= start)
				) {
					protectedStarts.add(previous.start);
				}
			}

			// A block comment before a closing delimiter can join the next
			// comment when Prettier prints the result again.
			if (
				trailing &&
				comment.startsWith('//') &&
				/[)\]}]/.test(text[skipWhitespaceForward(text, end)]!)
			) {
				protectedStarts.add(start);
			}

			// Prettier and Istanbul can find their target on the same line. Use
			// the same boundary before and after conversion, without shortening
			// protection from a preceding directive.
			const block =
				startsLine && comment.startsWith('//')
					? `/*${comment.slice(2)} */`
					: comment;

			if (canTargetSameLine(block)) {
				searchFrom = Math.max(searchFrom ?? end, end);
			} else {
				const endOfLine = lineEnd(text, end);
				const inline = text.slice(end, endOfLine).trim() !== '';

				// Skip any header between a directive and its owner.
				searchFrom = Math.max(
					searchFrom ?? end,
					endOfLine,
					options.locStart(owner)
				);

				// Prettier can move a leading directive past a comma or brace
				// and onto the first item, even after a long header.
				if (inline && !trailing) {
					itemsRemaining = 2;
				} else if (inline || !leading) {
					itemsRemaining ||= 1;
				}
			}
		} else if (searchFrom !== undefined) {
			searchFrom = Math.max(searchFrom, end);
		}
	}
	return {
		attachments,
		fallThroughOffsets,
		hosts,
		protectedStarts,
		unsplittable,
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
