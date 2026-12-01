import type { Comment } from 'oxc-parser';
import type { Parser } from 'prettier';
import type { OxcLanguage, OxcNode } from '../types/index.d.ts';
import { visitorKeys } from 'oxc-parser';
import { util } from 'prettier';
import { parsers as babelParsers } from 'prettier/plugins/babel';
import normalizeOxcAST from '../normalize-oxc-ast/index.ts';
import parseOxc from '../parse-oxc/index.ts';

const { hasIgnorePragma, hasPragma, locEnd, locStart } = babelParsers.babel;

const FLOW_PRAGMA_PATTERN = /@(?:no)?flow\b/;
const TYPESCRIPT_CLASS_MODIFIER_PATTERN = /\b(?:abstract|declare)\b/;

/**
 * Pairs Prettier’s `estree` printer with Oxc for JavaScript or TypeScript.
 */
export default function createOxcParser(language: OxcLanguage): Parser {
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

			const { comments, program } = parseOxc(
				text,
				options.filepath,
				language
			);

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
function isFlowFile(text: string, filepath: string | undefined): boolean {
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
 * Checks whether printing JavaScript with Oxc’s tree could drop a class
 * modifier or attach comments differently from Babel.
 */
function needsBabel(
	text: string,
	program: OxcNode,
	comments: ReadonlyArray<Comment>
): boolean {
	const mayDropModifier =
		text.includes('@') && TYPESCRIPT_CLASS_MODIFIER_PATTERN.test(text);
	const pending = [program];

	if (!mayDropModifier && comments.length === 0) {
		return false;
	}

	const hasComment = (start: number, end: number) =>
		comments.some(
			(comment) => comment.start >= start && comment.start < end
		);

	while (pending.length > 0) {
		const node = pending.pop()!;

		if (mayDropModifier && hasUnprintedClassModifier(text, node)) {
			return true;
		}

		// A comment before the star attaches to Babel’s namespace specifier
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
		// uses those nodes when attaching nearby comments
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

/**
 * Checks for a modifier after the last class decorator that Oxc accepts in JSX
 * mode but omits from its JavaScript tree.
 */
function hasUnprintedClassModifier(text: string, node: OxcNode): boolean {
	if (node.type !== 'ClassDeclaration' && node.type !== 'ClassExpression') {
		return false;
	}

	const lastDecorator = (node.decorators as OxcNode[]).at(-1);

	if (!lastDecorator) {
		return false;
	}

	const start = util.getNextNonSpaceNonCommentCharacterIndex(
		text,
		lastDecorator.end
	);
	return start !== false && /^(?:abstract|declare)\b/.test(text.slice(start));
}
