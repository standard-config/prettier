import type { ChoiceSupportOption, Plugin, SupportLanguage } from 'prettier';
import type { ParserName, PluginOptions } from './types/index.d.ts';
import { parsers as babelParsers } from 'prettier/plugins/babel';
import * as pluginEstree from 'prettier/plugins/estree';
import { parsers as typescriptParsers } from 'prettier/plugins/typescript';
import createOxcParser from './create-oxc-parser/index.ts';
import wrapParser from './wrap-parser/index.ts';

const OXC_PARSER_NAMES: Partial<Record<string, ParserName>> = {
	JavaScript: 'oxc',
	JSX: 'oxc',
	TSX: 'oxc-ts',
	TypeScript: 'oxc-ts',
};

/**
 * Selects Oxc for Prettier’s built-in JavaScript and TypeScript languages.
 * `estree` exports `languages` but omits it from its type declarations.
 */
export const languages: SupportLanguage[] = (
	pluginEstree as Plugin
).languages!.flatMap((language) => {
	const parserName = OXC_PARSER_NAMES[language.name];

	return parserName ? [{ ...language, parsers: [parserName] }] : [];
});

export const options = {
	tsCommentWrap: {
		category: 'JavaScript',
		description: 'Wrap comments to the preferred line length.',
		type: 'choice',
		default: 'all',
		choices: [
			{
				description:
					'Move trailing line comments onto their own lines.',
				value: 'all',
			},
			{
				description: 'Wrap comments already on their own lines.',
				value: 'full-line',
			},
			{
				description: 'Leave comments as written.',
				value: 'none',
			},
		],
	} satisfies ChoiceSupportOption<
		NonNullable<PluginOptions['tsCommentWrap']>
	>,
} satisfies NonNullable<Plugin['options']>;

export const parsers = {
	'babel': wrapParser('babel', babelParsers.babel),
	'oxc': wrapParser('oxc', createOxcParser('js')),
	'oxc-ts': wrapParser('oxc-ts', createOxcParser('ts')),
	'typescript': wrapParser('typescript', typescriptParsers.typescript),
} satisfies NonNullable<Plugin['parsers']>;

export type { PluginOptions };
