import { basename } from 'node:path';
import {
	BASH_VARIANT,
	BATS_VARIANT,
	MKSH_VARIANT,
	ZSH_VARIANT,
} from '../constants/index.ts';

// A recognized extension takes precedence over the shebang, as in `shfmt`.
const EXTENSION_PATTERN = /\.(bash|bats|mksh|zsh)$/i;

// Include local interpreters that Prettier uses to infer the shell parser.
const SHEBANG_PATTERN =
	/^#![ \t]*\/(?:usr\/(?:local\/)?)?bin\/(?:env[ \t]+)?(bats|mksh|zsh)(?:\s|$)/;

// Fall back to Bash because `sh` scripts often use non-POSIX syntax.
const VARIANTS = new Map([
	['bats', BATS_VARIANT],
	['mksh', MKSH_VARIANT],
	['zsh', ZSH_VARIANT],
]);

// Match Zsh theme and startup file names case-insensitively, as Prettier does.
const ZSH_FILENAME_PATTERN =
	/^\.?z(?:login|logout|profile|shenv|shrc)$|\.zsh-theme$/i;

/**
 * Infers Bats, mksh, or Zsh from the file name or shebang, in that order. Uses
 * Bash for all other shells.
 */
export default function inferVariant(
	text: string,
	filepath: string | undefined
): number {
	if (ZSH_FILENAME_PATTERN.test(basename(filepath ?? ''))) {
		return ZSH_VARIANT;
	}

	const [, shell = ''] =
		EXTENSION_PATTERN.exec(filepath ?? '') ??
		SHEBANG_PATTERN.exec(text) ??
		[];

	return VARIANTS.get(shell.toLowerCase()) ?? BASH_VARIANT;
}
