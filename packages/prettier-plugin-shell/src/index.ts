import type {
	Parser,
	ParserOptions,
	Plugin,
	Printer,
	SupportLanguage,
} from 'prettier';
import type { File, Node } from 'sh-syntax';
import type { PluginOptions } from './types/index.d.ts';
import { SHELL_HOOK_DIRECTORY_NAMES } from '@standard-config/utilities/constants';
import separateShebang from '@standard-config/utilities/separate-shebang';
import { basename, dirname } from 'node:path';
import { createSourceIndex, ParseError, processor, walk } from 'sh-syntax';
import {
	BATS_VARIANT,
	LEADING_TRIVIA_LINE_PATTERN,
	MKSH_VARIANT,
	PRAGMA_PATTERN,
	ZSH_VARIANT,
} from './constants/index.ts';
import inferVariant from './infer-variant/index.ts';
import moveTrailingComments from './move-trailing-comments/index.ts';
import preservePrefixedComments from './preserve-prefixed-comments/index.ts';
import wrapComments from './wrap-comments/index.ts';

type ShellOptions = ParserOptions & { variant: number };

const PARSER_VARIANTS = new Map<string, number>([
	['bats', BATS_VARIANT],
	['mksh', MKSH_VARIANT],
	['zsh', ZSH_VARIANT],
]);

/**
 * Checks for a standalone `@format` or `@prettier` pragma in leading comments.
 */
function hasPragma(text: string): boolean {
	for (const line of text.split('\n')) {
		const match = LEADING_TRIVIA_LINE_PATTERN.exec(line);

		if (!match) {
			return false;
		}

		if (PRAGMA_PATTERN.test(match.groups?.comment?.trim() ?? '')) {
			return true;
		}
	}

	return false;
}

/**
 * Returns the options with `shTabWidth` and `shUseTabs` taking precedence over
 * Prettier’s indentation settings.
 */
function getShOptions<T>(options: ParserOptions<T>): ParserOptions<T> {
	const { shTabWidth, shUseTabs } = options as ParserOptions<T> &
		PluginOptions;

	return { ...options, tabWidth: shTabWidth!, useTabs: shUseTabs! };
}

/**
 * Selects Bats, mksh, or Zsh by parser name. Otherwise, checks the file name
 * and shebang for a recognized dialect.
 */
function getVariant(text: string, options: ParserOptions): number {
	return (
		PARSER_VARIANTS.get(options.parser as string) ??
		inferVariant(text, options.filepath)
	);
}

/**
 * Prints shell code with `sh-syntax`, separating a shebang from what follows
 * and wrapping comments as `shCommentWrap` selects.
 */
async function printShell(
	...[, options]: Parameters<Printer<File>['print']>
): Promise<string> {
	const shOptions: ShellOptions = {
		...getShOptions(options),
		variant: getVariant(options.originalText, options),
	};

	const printText = async (text: string) => {
		const printed = await processor(text, {
			filepath: shOptions.filepath,
			print: true,
			simplify: false,
			tabWidth: shOptions.tabWidth,
			useTabs: shOptions.useTabs,
			variant: shOptions.variant,
		});

		return preservePrefixedComments(text, printed, shOptions);
	};

	const separated = separateShebang(await printText(options.originalText));
	const { shCommentWrap } = options as PluginOptions;

	if (shCommentWrap === 'none') {
		return separated;
	}

	const text =
		shCommentWrap === 'all'
			? await moveTrailingComments(separated, shOptions, printText)
			: separated;

	return wrapComments(text, shOptions);
}

// Shell file names, extensions, and interpreters are curated for `sh-syntax`.
// Fence aliases include tool names such as `abuild` and `husky`.
export const languages: SupportLanguage[] = [
	{
		name: 'Shell',
		aliases: [
			'abuild',
			'apkbuild',
			'bash',
			'envrc',
			'husky',
			'openrc',
			'sh',
			'shell-script',
		],
		extensions: [
			'.bash',
			'.bats',
			'.command',
			'.ebuild',
			'.eclass',
			'.ksh',
			'.mksh',
			'.sbatch',
			'.sh',
			'.sh.in',
			'.slurm',
			'.tmux',
			'.tool',
			'.zsh',
			'.zsh-theme',
		],
		filenames: [
			'.bash_aliases',
			'.bash_functions',
			'.bash_logout',
			'.bash_profile',
			'.bashrc',
			'.envrc',
			'.kshrc',
			'.profile',
			'.xinitrc',
			'.xsession',
			'.zlogin',
			'.zlogout',
			'.zprofile',
			'.zshenv',
			'.zshrc',
			'APKBUILD',
			'bash_aliases',
			'bash_logout',
			'bash_profile',
			'bashrc',
			'kshrc',
			'PKGBUILD',
			'xinitrc',
			'xsession',
			'zlogin',
			'zlogout',
			'zprofile',
			'zshenv',
			'zshrc',
		],
		interpreters: [
			'ash',
			'bash',
			'bats',
			'dash',
			'ksh',
			'mksh',
			'openrc-run',
			'pdksh',
			'sh',
			'zsh',
		],
		// A dot in the name excludes data files such as `.husky/.gitignore`.
		isSupported: ({ filepath }) =>
			SHELL_HOOK_DIRECTORY_NAMES.includes(basename(dirname(filepath))) &&
			!basename(filepath).includes('.'),
		parsers: ['sh'],
		vscodeLanguageIds: ['shellscript'],
	},
	// Prettier matches Markdown fence labels to these language names. Keep file
	// names, extensions, and interpreters on the Shell entry so standalone
	// files use the `sh` parser.
	{
		name: 'Bats',
		parsers: ['bats'],
	},
	{
		name: 'mksh',
		parsers: ['mksh'],
	},
	{
		name: 'Zsh',
		parsers: ['zsh'],
	},
];

export const options = {
	shCommentWrap: {
		category: 'Shell',
		description: 'Wrap comments to the preferred line length.',
		type: 'choice',
		default: 'all',
		choices: [
			{
				description: 'Move trailing comments onto their own lines.',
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
	},
	shTabWidth: {
		category: 'Shell',
		description: 'Number of spaces per indentation level.',
		type: 'int',
		default: 2,
	},
	shUseTabs: {
		category: 'Shell',
		description: 'Indent with tabs instead of spaces.',
		type: 'boolean',
		default: false,
	},
} satisfies NonNullable<Plugin['options']>;

const SHELL_PARSER = {
	astFormat: 'sh',
	hasPragma,
	locEnd: (node) => node.end,
	locStart: (node) => node.start,
	// The printer uses the original text, so report syntax errors here.
	parse: async (text, options) => {
		try {
			const file = await processor(text, {
				filepath: options.filepath,
				variant: getVariant(text, options),
			});

			// For ASCII input, the UTF-8 byte offsets from `sh-syntax` already
			// match the UTF-16 offsets Prettier expects.
			if (/\P{ASCII}/u.test(text)) {
				const sourceIndex = createSourceIndex(text);

				walk(file, (node) => {
					node.start = sourceIndex(node.start);
					node.end = sourceIndex(node.end);
				});
			}

			return file;
		} catch (error) {
			if (error instanceof ParseError && error.pos) {
				const { column, line, offset } = error.pos;
				const sourceIndex = createSourceIndex(text);

				// Convert the byte offsets to UTF-16 before measuring
				// Prettier’s one-based column.
				const lineStart = sourceIndex(offset - column);
				const start = {
					column: sourceIndex(offset) - lineStart + 1,
					line,
				};

				Object.assign(error, { loc: { start } });
			}

			throw error;
		}
	},
} satisfies Parser<Node>;

// Register each parser name here so Prettier uses this plugin’s shell printer.
export const parsers = {
	bats: SHELL_PARSER,
	mksh: SHELL_PARSER,
	sh: SHELL_PARSER,
	zsh: SHELL_PARSER,
} satisfies NonNullable<Plugin['parsers']>;

export const printers = {
	sh: {
		// Prettier awaits the root print.
		print: printShell as unknown as Printer<File>['print'],
	},
} satisfies NonNullable<Plugin['printers']>;

export type { PluginOptions };
