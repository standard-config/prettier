import type { CommentUnit } from '@standard-config/utilities/format-comment-block';
import type { Doc, ParserOptions, Printer } from 'prettier';
import type { AttachedComment } from '../inspect-comments/index.ts';
import { getCommentUnits } from '@standard-config/utilities/format-comment-block';
import { doc } from 'prettier';
import { UNWRAPPABLE_WHITESPACE_PATTERN } from '../constants/index.ts';
import createCommentSyntax, {
	hasFallThroughMarker,
	isBlockDirectiveInAnyCase,
	trimDirectiveWhitespace,
} from '../create-comment-syntax/index.ts';
import { isOnOwnLine } from '../find-comments/index.ts';
import formatBlockComments from '../format-block-comment/index.ts';
import inspectComments from '../inspect-comments/index.ts';
import { skipWhitespaceForward } from '../skip-whitespace/index.ts';

const { align, fill, hardline, join, line, literalline, markAsRoot } =
	doc.builders;

// These containers print dangling comments on lines of their own.
const CONTAINERS = new Set([
	'BlockStatement',
	'ClassBody',
	'File',
	'Program',
	'StaticBlock',
	'SwitchStatement',
	'TSInterfaceBody',
	'TSModuleBlock',
]);

// Prettier can print a block comment inline here. Expanding it can move code
// off a suppressed line.
const INLINE_CONTAINERS = new Set([
	'ObjectExpression',
	'ObjectPattern',
	'TSEnumBody',
	'TSEnumDeclaration',
	'TSTypeLiteral',
]);

// TypeScript only reads triple-slash directives before the first code token.
const LEADING_COMMENTS_PATTERN = /^(?:#!.*)?(?:\s|\/\/.*|\/\*[\s\S]*?\*\/)*/;

/**
 * Wraps the selected printer for one parse. Prettier attaches comments before
 * printer preprocessing, so only comments that print together can merge.
 */
export default function printComments(printer: Printer): Printer {
	const documents = new Map<AttachedComment, Doc>();
	return {
		...printer,
		async preprocess(ast: unknown, options) {
			const root: unknown = printer.preprocess
				? await printer.preprocess(ast, options)
				: ast;
			prepareComments(root, options, documents);
			return root;
		},
		printComment(path, options) {
			return (
				documents.get(path.node as AttachedComment) ??
				printer.printComment!(path, options)
			);
		},
	};
}

export function printBlockComments(blocks: CommentUnit[][]): Doc {
	return join(
		[hardline, hardline],
		blocks.map((units) => printUnits(units, true))
	);
}

/**
 * Builds a paragraph at the column where the printer places its first word.
 */
function printUnits(units: CommentUnit[], block = false): Doc {
	const docs = units.map((unit, index) => {
		const gutter = block && index > 0 ? ' ' : '';

		if (typeof unit === 'string') {
			return gutter + unit;
		}
		return [
			gutter,
			align(gutter + unit.continuation, fill(join(line, unit.parts))),
		];
	});
	// Literal lines preserve Markdown hard breaks and spaces in examples.
	return block ? markAsRoot(join(literalline, docs)) : join(hardline, docs);
}

function prepareComments(
	ast: unknown,
	options: ParserOptions,
	documents: Map<AttachedComment, Doc>
): void {
	const { attachments, fallThroughOffsets, protectedStarts, unsplittable } =
		inspectComments(ast, options);
	const { locEnd, locStart, originalText: text, tabWidth } = options;
	const leadingEnd = LEADING_COMMENTS_PATTERN.exec(text)![0].length;

	for (const [node, inList] of attachments) {
		const retained: AttachedComment[] = [];
		let anchor: AttachedComment | undefined;
		let lines: string[] = [];
		let previousEnd = 0;

		const flush = () => {
			if (anchor) {
				retained.push(anchor);
				const syntax = createCommentSyntax(
					locStart(anchor) < leadingEnd
				);
				// Keep unconverted directives on their own lines. Splitting the
				// group before parsing can turn part of a fence into prose.
				const units = getCommentUnits(lines, {
					...syntax,
					isLineKept: (texts, index, group) =>
						isBlockDirectiveInAnyCase(
							trimDirectiveWhitespace(texts[index]!)
						) || syntax.isLineKept(texts, index, group),
				});
				const paragraph = printUnits(units);
				documents.set(
					anchor,
					unsplittable.has(node)
						? doc.utils.removeLines(paragraph)
						: paragraph
				);
				anchor = undefined;
				lines = [];
			}
		};

		for (const comment of node.comments) {
			const start = locStart(comment);
			const end = locEnd(comment);
			const raw = text.slice(start, end).trimEnd();
			const isLine = raw.startsWith('//');
			const eligible =
				!protectedStarts.has(start) &&
				(isLine || !UNWRAPPABLE_WHITESPACE_PATTERN.test(raw)) &&
				isOnOwnLine(text, start, end) &&
				(comment.leading
					? inList || node.type === 'Program'
					: comment.trailing === true ||
						CONTAINERS.has(node.type) ||
						(INLINE_CONTAINERS.has(node.type) &&
							(isLine || raw.includes('\n'))));
			const fallThrough = fallThroughOffsets.has(
				skipWhitespaceForward(text, end)
			);

			if (
				!eligible ||
				!isLine ||
				(fallThrough && hasFallThroughMarker(raw))
			) {
				flush();

				if (eligible && raw.startsWith('/*')) {
					const blocks = formatBlockComments(raw, {
						tabWidth,
						isFallThroughPosition: fallThrough,
					});

					if (blocks) {
						documents.set(comment, printBlockComments(blocks));
					}
				}

				retained.push(comment);
				continue;
			}

			if (
				anchor &&
				(node.type === 'Program' ||
					(Boolean(anchor.leading) === Boolean(comment.leading) &&
						Boolean(anchor.trailing) ===
							Boolean(comment.trailing))) &&
				/^[ \t]*\n[ \t]*$/.test(text.slice(previousEnd, start))
			) {
				// Prettier checks the gap after leading comments and before
				// trailing ones to preserve blank lines. It needs the original
				// ranges to print comments in ignored code only once.
				if (anchor.leading) {
					anchor.printed = true;
					anchor = comment;
				} else {
					comment.printed = true;
				}

				previousEnd = end;
				lines.push(raw);
				continue;
			}

			flush();
			anchor = comment;
			previousEnd = end;
			lines.push(raw);
		}

		flush();
		node.comments = retained;
	}
}
