import type { Comment } from 'oxc-parser';
import type { Parser } from 'prettier';
import type { OxcLanguage, OxcNode } from '../types/index.ts';
import { visitorKeys } from 'oxc-parser';
import { util } from 'prettier';
import { parsers as babelParsers } from 'prettier/plugins/babel';
import { parsers as typescriptParsers } from 'prettier/plugins/typescript';
import normalizeOxcAST from '../normalize-oxc-ast/index.ts';
import parseOxc from '../parse-oxc/index.ts';

const { hasIgnorePragma, hasPragma, locEnd, locStart } = babelParsers.babel;

const FLOW_PRAGMA_PATTERN = /@(?:no)?flow\b/;

/**
 * Pairs Prettier’s `estree` printer with Oxc for JavaScript or TypeScript.
 */
export default function createOxcParser(language: OxcLanguage): Parser {
	const parsedFile = Symbol('parsed-file');

	return {
		astFormat: 'estree',
		hasIgnorePragma,
		hasPragma,
		locEnd,
		locStart,
		parse(text, options): unknown {
			if (language === 'js' && isFlowFile(text, options.filepath)) {
				options.parser = 'babel-flow';
				return babelParsers['babel-flow'].parse(text, options);
			}

			let result: ReturnType<typeof parseOxc>;

			try {
				result = parseOxc(text, options.filepath, language);
			} catch (error) {
				// A selection can lose its enclosing generator, function, or
				// ambient declaration. Oxc already accepted the whole file.
				if (
					parsedFile in options &&
					options.rangeEnd === Number.POSITIVE_INFINITY &&
					error instanceof SyntaxError
				) {
					const parser =
						language === 'js'
							? babelParsers.babel
							: typescriptParsers.typescript;
					return parser.parse(text, options);
				}

				throw error;
			}

			// Prettier copies these options and resets `rangeEnd` to infinity
			// when it parses the selection on its own.
			if (options.rangeStart > 0 || options.rangeEnd < text.length) {
				Object.assign(options, { [parsedFile]: true });
			}

			const { comments, program } = result;

			if (language === 'js' && needsBabel(text, program, comments)) {
				return babelParsers.babel.parse(text, options);
			}

			return normalizeOxcAST(program, comments, text, language);
		},
	};
}

/**
 * Follows Prettier’s Babel parser in recognizing Flow by the `.js.flow` suffix
 * or a pragma in the leading comments.
 */
export function isFlowFile(
	text: string,
	filepath: string | undefined
): boolean {
	if (filepath?.endsWith('.js.flow')) {
		return true;
	}

	if (!FLOW_PRAGMA_PATTERN.test(text)) {
		return false;
	}

	const start = /^#![^\r\n]*/.exec(text)?.[0].length ?? 0;
	const end = util.getNextNonSpaceNonCommentCharacterIndex(
		text,
		start
	) as number;
	return FLOW_PRAGMA_PATTERN.test(text.slice(start, end));
}

/**
 * Checks for comments Prettier may attach differently with Oxc and Babel.
 */
function needsBabel(
	text: string,
	program: OxcNode,
	comments: ReadonlyArray<Comment>
): boolean {
	if (comments.length === 0) {
		return false;
	}

	const pending = [program];
	const hasComment = (start: number, end: number) =>
		comments.some(
			(comment) => comment.start >= start && comment.start < end
		);

	while (pending.length > 0) {
		const node = pending.pop()!;

		// A comment before the star attaches to Babel’s namespace specifier.
		if (
			node.type === 'ExportAllDeclaration' &&
			node.exported &&
			hasComment(
				node.start,
				util.getNextNonSpaceNonCommentCharacterIndex(
					text,
					node.start + 'export'.length
				) as number
			)
		) {
			return true;
		}

		// Babel represents methods and directive prologues separately. Prettier
		// uses those nodes when attaching nearby comments.
		const isMethod =
			node.type === 'MethodDefinition' ||
			(node.type === 'Property' &&
				(node.method === true ||
					node.kind === 'get' ||
					node.kind === 'set'));
		const block =
			node.type === 'Program' ? node : (node.body as OxcNode | undefined);
		const statements = block?.body as OxcNode[] | undefined;

		if (
			(isMethod && hasComment(node.start, node.end)) ||
			(typeof statements?.[0]?.directive === 'string' &&
				hasComment(
					node.start,
					statements.find(
						(statement) => typeof statement.directive !== 'string'
					)?.start ?? node.end
				))
		) {
			return true;
		}

		for (const key of visitorKeys[node.type]!) {
			const children = node[key];

			for (const child of Array.isArray(children)
				? children
				: [children]) {
				if (typeof child === 'object' && child !== null) {
					pending.push(child as OxcNode);
				}
			}
		}
	}

	return false;
}
