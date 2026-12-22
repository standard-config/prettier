import type { Parser, ParserOptions, Printer } from 'prettier';
import type {
	ParserName,
	ParseWithCompatibility,
	PluginOptions,
} from '../types/index.d.ts';
import separateShebang from '@standard-config/utilities/separate-shebang';
import { isFindingComments } from '../find-comments/index.ts';
import {
	createPriorParserResolver,
	withPriorParserOptions,
} from '../plugin-hooks/index.ts';
import printComments from '../print-comments/index.ts';
import wrapComments from '../wrap-comments/index.ts';

/**
 * Delegates preprocessing and parsing to the nearest earlier parser. Prettier
 * checks pragmas with the selected parser.
 *
 * Reflows comments and separates the shebang after any earlier preprocessing.
 * For invalid input, the wrapper preserves the parser’s original syntax error.
 */
export default function wrapParser(
	name: ParserName,
	baseParser: Parser
): Parser {
	// Save each call’s source after any earlier preprocessing.
	const unchangedTexts = new WeakMap<ParserOptions, string>();

	async function parse(
		text: string,
		options: ParserOptions
	): Promise<unknown> {
		const prior = await resolvePriorParser(options);
		const unchangedText = unchangedTexts.get(options);
		let retry: ((source: string) => unknown) | undefined;

		async function parseText(
			source: string,
			retryHook?: Parser['parse']
		): Promise<unknown> {
			return withPriorParserOptions(
				options,
				prior,
				'parse',
				(settings, parser, hook) => {
					// Reapply the parser’s current locations without reading
					// its parse getter a second time.
					retry = async (original) =>
						parseText(original, hook as Parser['parse']);

					// `parse` can take options as its second or third argument.
					return Reflect.apply(
						hook as ParseWithCompatibility,
						parser,
						[source, settings, settings]
					);
				},
				(): unknown => {
					retry = (original): unknown =>
						baseParser.parse(original, options);
					return baseParser.parse(source, options);
				},
				retryHook
			);
		}

		let ast: unknown;

		try {
			ast = await parseText(text);
		} catch (error) {
			if (
				!retry ||
				unchangedText === undefined ||
				unchangedText === text
			) {
				throw error;
			}

			// Prettier draws the code frame on its input. Retry the saved
			// source so this plugin’s edits can’t shift the error location.
			await retry(unchangedText);

			let message = `[standard-config] Failed to parse the edited code with \`${name}\`. The parser accepted the code before Standard Config changed it`;
			const details = error instanceof Error ? error.message : error;

			if (typeof details === 'string' && details) {
				message += `:\n\n${details}`;
			}

			throw new Error(message, { cause: error });
		}

		if (
			unchangedText !== undefined &&
			(options as PluginOptions).tsCommentWrap !== 'none' &&
			!text.includes('\u0001') &&
			/\/[*/]/.test(text)
		) {
			options.printer = printComments(options.printer as Printer);
		}
		return ast;
	}

	const preprocess: NonNullable<Parser['preprocess']> = async (
		text: string,
		options: ParserOptions
	) => {
		// Finding comments runs the formatter on code already preprocessed.
		if (isFindingComments()) {
			return text;
		}

		const isPassThrough = isPartialFormat(text, options);
		const prior = await resolvePriorParser(options);
		const preprocessedText =
			(await withPriorParserOptions(
				options,
				prior,
				'preprocess',
				(settings, parser, hook): Promise<string> | string =>
					Reflect.apply(
						hook as NonNullable<Parser['preprocess']>,
						parser,
						[text, settings]
					)
			)) ?? text;

		if (isPassThrough) {
			return preprocessedText;
		}

		unchangedTexts.set(options, preprocessedText);

		const wrappedText =
			(options as PluginOptions).tsCommentWrap === 'none'
				? preprocessedText
				: await wrapComments(preprocessedText, name, options);

		return separateShebangLine(wrappedText, options);
	};

	// Distinct defaults let the resolver tell when an earlier parser explicitly
	// chose the native location functions.
	const parser = {
		...baseParser,
		locEnd: baseParser.locEnd.bind(baseParser),
		locStart: baseParser.locStart.bind(baseParser),
		parse,
		preprocess,
	};

	const resolvePriorParser = createPriorParserResolver(name, parser);

	return parser;
}

/**
 * Separates the shebang while keeping the cursor on the same character.
 */
function separateShebangLine(text: string, options: ParserOptions): string {
	const result = separateShebang(text);
	const cursorOffset = options.cursorOffset as number;

	// Prettier reads the cursor position after this step, so it has to point
	// into the returned text.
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
		// while keeping the text of the whole file.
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

	// Prettier inserts the pragma after the shebang. Include the whole shebang
	// through its first LF when reconstructing the code Prettier measured.
	const [shebang = ''] = /^#![^\n]*\n/.exec(text) ?? [];
	const code =
		shebang + text.slice(text.length - options.rangeEnd + shebang.length);

	return (options.printer as Printer).insertPragma?.(code) === text;
}
