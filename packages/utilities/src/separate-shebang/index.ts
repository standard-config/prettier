import {
	createVimModelineGuard,
	hasEmacsModeLine,
} from '../editor-directives/index.ts';

/**
 * Adds an empty line after a shebang and any `#!` lines right below it when
 * code or a comment follows them directly.
 */
export default function separateShebang(text: string): string {
	const output = insertShebangSeparator(text);
	return output !== text && createVimModelineGuard(text)?.(output) === false
		? text
		: output;
}

/**
 * Adds the shebang separator without checking Vim modelines.
 */
export function insertShebangSeparator(text: string): string {
	if (
		text.startsWith('#!') &&
		hasEmacsModeLine(text.split('\n', 2)[1] ?? '')
	) {
		return text;
	}

	return text.replace(/^((?:#![^\n]*\n)+)(?!#!|$|\n)/, '$1\n');
}
