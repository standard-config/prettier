import type { Options, ParserOptions, Plugin } from 'prettier';
import { format } from 'prettier';
import { parsers as babelParsers } from 'prettier/plugins/babel';
import { OPTION_SETS } from '../oxc-parity-cases/index.ts';

export async function formatEach(
	inputs: Record<string, string>,
	options: Options
): Promise<Record<string, string>> {
	const entries = await Promise.all(
		Object.entries(inputs).map(async ([optionSet, input]) => [
			optionSet,
			await format(input, { ...OPTION_SETS[optionSet], ...options }),
		])
	);

	return Object.fromEntries(entries) as Record<string, string>;
}

export function getErrorStart(error: unknown): unknown {
	return (error as SyntaxError & { loc: { start: unknown } }).loc.start;
}

export async function getParserOptions(
	text: string,
	options: Options = {}
): Promise<ParserOptions> {
	let parserOptions: ParserOptions | undefined;

	const plugin: Plugin = {
		parsers: {
			babel: {
				...babelParsers.babel,
				preprocess: (code, preprocessOptions) => {
					parserOptions ??= preprocessOptions;
					return code;
				},
			},
		},
	};

	await format(text, { ...options, parser: 'babel', plugins: [plugin] });
	return parserOptions!;
}
