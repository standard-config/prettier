import type { Options as PrettierOptions } from 'prettier';
import type {} from 'prettier-plugin-json-jsonc';
import type {} from 'prettier-plugin-markdown-html';
import type {} from 'prettier-plugin-shell/types';
import type {} from 'prettier-plugin-typescript/types';
import type {} from 'prettier-plugin-yaml';

type DefaultOptions = {
	/**
	 * Sort keys in nested JSON objects.
	 */
	jsonRecursiveSort?: boolean | undefined;
	/**
	 * Set the default JSON key order. In arrays, list keys by exact name.
	 * Unlisted keys sort last unless `*` marks their position.
	 */
	jsonSortOrder?: string | string[] | undefined;
	/**
	 * Set the field order in `package.json`.
	 */
	packageSortOrder?: string[] | undefined;
};

export type StandardOptions = {
	// With Prettier’s string index signature, `Omit` loses the types of named
	// options. A direct intersection would rule out arrays when the JSON sorter
	// adds `jsonSortOrder` to Prettier’s options as a string.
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
	[K in keyof StandardConfigDefaults]:
		NonNullable<StandardConfigDefaults[K]> | undefined;
};
