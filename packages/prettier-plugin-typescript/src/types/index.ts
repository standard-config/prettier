import type { Parser, ParserOptions, Plugin } from 'prettier';

export type OxcLanguage = 'js' | 'ts';

export type OxcNode = {
	[key: string]: unknown;
	end: number;
	start: number;
	type: string;
};

export type ParserHookName = 'parse' | 'preprocess';

export type ParserInitializer = () => Parser | Promise<Parser>;

export type ParserName = 'babel' | 'oxc' | 'oxc-ts' | 'typescript';

export type ParseWithCompatibility = (
	this: Parser,
	text: string,
	options: ParserOptions,
	optionsForCompatibility: ParserOptions
) => unknown;

/* oxlint-disable-next-line typescript/consistent-type-definitions */
export interface PluginOptions {
	/**
	 * Wrap comments to the preferred line length. `full-line` skips trailing
	 * comments. `all` moves trailing line comments onto their own lines before
	 * wrapping. `none` leaves comments as written.
	 *
	 * @default 'all'
	 */
	tsCommentWrap?: 'all' | 'full-line' | 'none' | undefined;
}

declare module 'prettier' {
	/* oxlint-disable-next-line typescript/consistent-type-definitions, typescript/no-empty-object-type */
	interface Options extends PluginOptions {}
}

export type PluginWithParsers = Omit<Plugin, 'parsers'> & {
	parsers: Record<string, Parser | ParserInitializer>;
};

export type ResolvedPriorParser = {
	active: boolean;
	locEnd: Parser['locEnd'] | undefined;
	locStart: Parser['locStart'] | undefined;
	parser: Parser;
	plugins: ParserOptions['plugins'];
};

export type TextEdit = {
	end: number;
	source?: TextRange;
	start: number;
	text: string;
};

export type TextRange = {
	end: number;
	start: number;
};
