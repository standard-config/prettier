import type { Parser, ParserOptions, Plugin } from 'prettier';

export type CommentEdit = {
	/**
	 * These directives become block comments when the edit is applied.
	 */
	conversions: Conversion[];
	/**
	 * This index marks the moved comment’s first line in the replacement.
	 */
	movedLine?: number;
} & TextEdit;

export type Conversion = {
	/**
	 * This flag is set when the directive follows code on the same line.
	 */
	isTrailing: boolean;
	/**
	 * This index marks the converted line in the replacement text.
	 */
	line: number;
	/**
	 * This offset marks the start of the original comment.
	 */
	start: number;
};

export type OxcLanguage = 'js' | 'ts';

export type OxcNode = {
	[key: string]: unknown;
	end: number;
	start: number;
	type: string;
};

export type ParserDelegation = {
	hook: ParserHookName;
	parserName: ParserName;
	resolveNext: () => Promise<ResolvedPriorParser | undefined>;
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
	interface Options extends PluginOptions {}
}

export type PluginWithParsers = Omit<Plugin, 'parsers'> & {
	parsers: Record<string, Parser | ParserInitializer>;
};

export type ResolvedPriorParser = {
	delegation: ParserDelegation;
	entryOptions: Pick<ParserOptions, 'locEnd' | 'locStart' | 'plugins'>;
	lifecycleState: Partial<
		Pick<ParserOptions, 'locEnd' | 'locStart' | 'plugins'>
	>;
	parser: Parser;
	plugins: ParserOptions['plugins'];
	shouldSkip: (hook: Parser[ParserHookName]) => boolean;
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
