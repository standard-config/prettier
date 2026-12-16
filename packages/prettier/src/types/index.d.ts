import type { Options as PrettierOptions } from 'prettier';
import type {} from 'prettier-plugin-json-jsonc';
import type {} from 'prettier-plugin-markdown-html';
import type {} from 'prettier-plugin-shell/types';
import type {} from 'prettier-plugin-sort-json';
import type {} from 'prettier-plugin-typescript';
import type {} from 'prettier-plugin-yaml';

type DefaultOptions = {
	/**
	 * Print spaces between brackets in object literals.
	 *
	 * @default true
	 */
	bracketSpacing?: PrettierOptions['bracketSpacing'];
	/**
	 * Set the preferred line length for raw HTML fragments in Markdown. Use
	 * `overrides` to change the Markdown default of `Infinity`.
	 */
	htmlFragmentPrintWidth?: PrettierOptions['htmlFragmentPrintWidth'];
	/**
	 * Use one attribute per line when formatting raw HTML fragments in
	 * Markdown. Use `overrides` to change the Markdown default of `true`.
	 */
	htmlFragmentSingleAttributePerLine?: PrettierOptions['htmlFragmentSingleAttributePerLine'];
	/**
	 * Choose how non-empty arrays and objects wrap. `collapse` uses one line
	 * when they fit. `expand` puts each item or property on its own line.
	 * `inherit` follows the current parser’s wrapping rules.
	 *
	 * @default 'expand'
	 */
	jsonCollectionWrap?: PrettierOptions['jsonCollectionWrap'];
	/**
	 * Sort keys in nested JSON objects.
	 *
	 * @default true
	 */
	jsonRecursiveSort?: PrettierOptions['jsonRecursiveSort'];
	/**
	 * Set the key order in JSON files. In an array, place `*` where unlisted
	 * keys should sort. Omit it to put them last. Use `overrides` to change the
	 * built-in order for files such as `tsconfig.json`.
	 *
	 * @default ['$schema']
	 */
	jsonSortOrder?: PrettierOptions['jsonSortOrder'] | string[];
	/**
	 * Set the field order in `package.json`. The default order starts with
	 * `$schema`, `name`, and `version`.
	 */
	packageSortOrder?: string[];
	/**
	 * Set the preferred line length. CSS and HTML files use `100`.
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
	 * Prefer single quotes. CSS files use double quotes.
	 *
	 * @default true
	 */
	singleQuote?: PrettierOptions['singleQuote'];
	/**
	 * Set the number of spaces per indentation level. YAML files use `2`. The
	 * shell plugin uses `shTabWidth` for the files it formats.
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
	 * Indent with tabs. Markdown, MDX, and YAML files use spaces. The shell
	 * plugin uses `shUseTabs` for the files it formats.
	 *
	 * @default true
	 */
	useTabs?: PrettierOptions['useTabs'];
};

export type StandardOptions = {
	// With Prettier’s string index signature, `Omit` loses the types of named
	// options. A direct intersection would rule out arrays for `jsonSortOrder`.
	[
		K in keyof PrettierOptions as K extends keyof DefaultOptions ? never : K
	]: PrettierOptions[K];
} & DefaultOptions;

type StandardConfigOverride = {
	excludeFiles?: string[];
	files: string[];
	options: StandardOptions;
};

export type StandardConfigDefaults = StandardOptions & {
	/**
	 * Change settings for matching files.
	 */
	overrides?: StandardConfigOverride[];
};

export type StandardConfig = {
	[K in keyof StandardConfigDefaults]: StandardConfigDefaults[K] | undefined;
};
