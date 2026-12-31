import type { ParserOptions } from 'prettier';

/* oxlint-disable-next-line typescript/consistent-type-definitions */
export interface PluginOptions {
	/**
	 * Wrap comments to the preferred line length. `full-line` skips trailing
	 * comments. `all` moves them onto their own lines before wrapping. `none`
	 * leaves comments as written.
	 *
	 * @default 'all'
	 */
	shCommentWrap?: 'all' | 'full-line' | 'none' | undefined;
	/**
	 * Set the number of spaces per indentation level for files formatted by the
	 * shell plugin.
	 *
	 * @default 2
	 */
	shTabWidth?: number | undefined;
	/**
	 * Indent files formatted by the shell plugin with tabs instead of spaces.
	 *
	 * @default false
	 */
	shUseTabs?: boolean | undefined;
}

declare module 'prettier' {
	/* oxlint-disable-next-line typescript/consistent-type-definitions, typescript/no-empty-object-type */
	interface Options extends PluginOptions {}
}

export type ShellOptions = ParserOptions & {
	/* oxlint-disable-next-line typescript/consistent-type-imports */
	variant: import('sh-syntax').LangVariant;
};
