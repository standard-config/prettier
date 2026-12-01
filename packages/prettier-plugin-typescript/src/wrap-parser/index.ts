import type { Parser, ParserOptions, Printer } from 'prettier';
import type { ParserName, PluginOptions } from '../types/index.d.ts';
import {
	createVimModelineGuard,
	hasEffectfulVimModeline,
} from '@standard-config/utilities/editor-directives';
import { insertShebangSeparator } from '@standard-config/utilities/separate-shebang';
import { formatCode, isFindingComments } from '../find-comments/index.ts';
import {
	callParserWithCompatibility,
	createPriorParserResolver,
	getParserDelegation,
	markParserAsOwn,
	withPriorParserOptions,
} from '../plugin-hooks/index.ts';
import wrapComments from '../wrap-comments/index.ts';

/**
 * Wraps a base parser and gives a compatible prior parser precedence. It
 * reflows comments and separates the shebang after earlier preprocessing. For
 * invalid input, it preserves the syntax error from the prior or base parser.
 */
export default function wrapParser(
	name: ParserName,
	baseParser: Parser
): Parser {
	// Save each call’s source after any earlier preprocessing
	const unchangedTexts = new WeakMap<ParserOptions, string>();

	async function parse(
		text: string,
		options: ParserOptions
	): Promise<unknown> {
		try {
			return await parseText(text, options);
		} catch (error) {
			const unchangedText = unchangedTexts.get(options);

			if (unchangedText === undefined || unchangedText === text) {
				throw error;
			}

			// Prettier draws the code frame on its input. Retry the saved
			// source so this plugin’s edits can’t shift the error location
			await parseText(unchangedText, options);

			let message = `[standard-config] Failed to parse the edited code with \`${name}\`. The parser accepted the code before Standard Config changed it`;
			const details = error instanceof Error ? error.message : error;

			if (typeof details === 'string' && details) {
				message += `:\n\n${details}`;
			}

			throw new Error(message, { cause: error });
		}
	}

	async function parseText(
		text: string,
		options: ParserOptions
	): Promise<unknown> {
		const resolvedPriorParser = await resolvePriorParser(options, 'parse');
		const priorParser = resolvedPriorParser?.parser;

		if (
			resolvedPriorParser &&
			priorParser &&
			typeof priorParser.parse === 'function' &&
			priorParser.parse !== parse
		) {
			return withPriorParserOptions(
				options,
				resolvedPriorParser,
				(delegatedOptions) =>
					callParserWithCompatibility(
						priorParser,
						text,
						delegatedOptions
					)
			);
		}

		return await baseParser.parse(text, options);
	}

	const preprocess: NonNullable<Parser['preprocess']> = async (
		text: string,
		options: ParserOptions
	) => {
		// Finding comments runs the formatter on code already preprocessed
		if (isFindingComments()) {
			return text;
		}

		const isPassThrough =
			getParserDelegation(options, 'preprocess', name) !== undefined ||
			isPartialFormat(text, options);
		const resolvedPriorParser = await resolvePriorParser(
			options,
			'preprocess'
		);
		const priorParser = resolvedPriorParser?.parser;
		const priorPreprocess = priorParser?.preprocess;
		const preprocessedText =
			resolvedPriorParser &&
			priorParser &&
			typeof priorPreprocess === 'function' &&
			priorPreprocess !== preprocess
				? await withPriorParserOptions(
						options,
						resolvedPriorParser,
						(delegatedOptions): Promise<string> | string =>
							priorPreprocess.call(
								priorParser,
								text,
								delegatedOptions
							)
					)
				: text;

		if (isPassThrough) {
			return preprocessedText;
		}

		unchangedTexts.set(options, preprocessedText);

		const wrappedText =
			(options as PluginOptions).tsCommentWrap === 'none'
				? preprocessedText
				: await wrapComments(preprocessedText, name, options);

		return separateShebangLine(wrappedText, name, options);
	};

	const parser: Parser = {
		...baseParser,
		parse,
		preprocess,
	};

	const resolvePriorParser = createPriorParserResolver(
		name,
		baseParser.astFormat,
		parser
	);

	return markParserAsOwn(parser);
}

/**
 * Separates the shebang while keeping the cursor on the same character.
 */
async function separateShebangLine(
	text: string,
	name: ParserName,
	options: ParserOptions
): Promise<string> {
	const result = insertShebangSeparator(text);

	if (result !== text && hasEffectfulVimModeline(text)) {
		const [original, separated] = await Promise.all([
			formatCode(text, name, options),
			formatCode(result, name, options),
		]);

		if (createVimModelineGuard(original.text)?.(separated.text) === false) {
			return text;
		}
	}

	const cursorOffset = options.cursorOffset as number;

	// Prettier reads the cursor position after this step, so it has to point
	// into the returned text
	if (result !== text && cursorOffset > text.indexOf('\n')) {
		options.cursorOffset = cursorOffset + 1;
	}

	return result;
}

/**
 * Returns whether Prettier formats only a range of the code, where a change to
 * the code would shift the range.
 */
function isPartialFormat(text: string, options: ParserOptions): boolean {
	return (
		options.rangeStart > 0 ||
		// Range formatting parses the selected range again as code of its own,
		// while keeping the text of the whole file
		(options.rangeEnd === Number.POSITIVE_INFINITY &&
			options.originalText !== text) ||
		(options.rangeEnd < text.length && !hasInsertedPragma(text, options))
	);
}

/**
 * Returns whether Prettier inserted a pragma into the code after measuring it,
 * which leaves the code longer than its range. A pragma that Prettier merges
 * into an existing docblock isn’t recognized, so this plugin’s changes appear
 * only on the next run.
 */
function hasInsertedPragma(text: string, options: ParserOptions): boolean {
	if (!options.insertPragma || options.requirePragma) {
		return false;
	}

	// A shebang stays before the pragma, so preserve it when reconstructing the
	// measured code
	const [shebang = ''] = /^#!.*\n/.exec(text) ?? [];
	const code =
		shebang + text.slice(text.length - options.rangeEnd + shebang.length);

	return (options.printer as Printer).insertPragma?.(code) === text;
}
