import type { LangVariant } from 'sh-syntax';
import { basename } from 'node:path';
import { BASH_VARIANT, BATS_VARIANT, ZSH_VARIANT } from '../constants/index.ts';

// A recognized extension takes precedence over the shebang, as in `shfmt`.
const EXTENSION_PATTERN = /\.(bash|bats|zsh)$/i;

export const PARSER_VARIANTS = new Map<string, LangVariant>([
	['bats', BATS_VARIANT],
	['zsh', ZSH_VARIANT],
]);

// Include local interpreters that Prettier uses to infer the shell parser.
const SHEBANG_PATTERN =
	/^#![ \t]*\/(?:usr\/(?:local\/)?)?bin\/(?:env[ \t]+)?(bats|zsh)(?:\s|$)/;

// Match Zsh theme and startup file names case-insensitively, as Prettier does.
const ZSH_FILENAME_PATTERN =
	/^\.?z(?:login|logout|profile|shenv|shrc)$|\.zsh-theme$/i;

/**
 * Infers Bats or Zsh from the file name or shebang, in that order. Uses Bash by
 * default because `sh` scripts often use non-POSIX syntax.
 */
export default function inferVariant(
	text: string,
	filepath: string | undefined
): LangVariant {
	if (ZSH_FILENAME_PATTERN.test(basename(filepath ?? ''))) {
		return ZSH_VARIANT;
	}

	const [, shell = ''] =
		EXTENSION_PATTERN.exec(filepath ?? '') ??
		SHEBANG_PATTERN.exec(text) ??
		[];

	return PARSER_VARIANTS.get(shell.toLowerCase()) ?? BASH_VARIANT;
}
