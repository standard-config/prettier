import type { Options as PrettierOptions } from 'prettier';
import type {} from 'prettier-plugin-shell';
import type {} from 'prettier-plugin-typescript';

type DefaultOptions = {
	/**
	 * Print spaces between brackets in object literals.
	 *
	 * @default true
	 */
	bracketSpacing?: PrettierOptions['bracketSpacing'];
	/**
	 * Set the order of keys in JSON files. In an array, place `*` where
	 * unmatched keys should sort. Omit it to put them last.
	 */
	jsonSortOrder?: string | string[] | undefined;
	/**
	 * Specify the line length that the printer will wrap on.
	 *
	 * @default 80
	 */
	printWidth?: PrettierOptions['printWidth'];
	/**
	 * Change when properties in objects are quoted.
	 *
	 * @default 'consistent'
	 */
	quoteProps?: PrettierOptions['quoteProps'];
	/**
	 * Use single quotes instead of double quotes.
	 *
	 * @default true
	 */
	singleQuote?: PrettierOptions['singleQuote'];
	/**
	 * Specify the number of spaces per indentation level. The shell plugin uses
	 * `shTabWidth` for the files it formats.
	 *
	 * @default 4
	 */
	tabWidth?: PrettierOptions['tabWidth'];
	/**
	 * Print trailing commas wherever possible.
	 *
	 * @default 'es5'
	 */
	trailingComma?: PrettierOptions['trailingComma'];
	/**
	 * Indent lines with tabs instead of spaces. The shell plugin uses
	 * `shUseTabs` for the files it formats.
	 *
	 * @default true
	 */
	useTabs?: PrettierOptions['useTabs'];
};

export type StandardOptions = {
	// Prettier’s `Options` is a mapped type, so overlapping keys must be
	// explicitly omitted before merging with `DefaultOptions`.
	[
		K in keyof PrettierOptions as K extends keyof DefaultOptions ? never : K
	]: PrettierOptions[K];
} & DefaultOptions;

type StandardConfigOverride = {
	excludeFiles?: string[];
	files: string[];
	options: StandardOptions;
};

export type StandardConfig = StandardOptions & {
	/**
	 * Each override supplies options for the files it matches.
	 */
	overrides?: StandardConfigOverride[];
};
