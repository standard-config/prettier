const EDITOR_MODELINE_PATTERN =
	/-\*-[^\r\n]*-\*-|[ \t\f\r\v]ex:|(?:^|[ \t\f\r\v])(?:vi:|(?:vim|Vim(?=[<=>+\d \t\f\r\v-]*:[ \t]*set))(?:[<=>](?:[ \t\f\r\v]*[+-]?\d+|-)?|\d+)?:)/;

/**
 * Checks for Emacs modeline delimiters or a Vim modeline prefix.
 */
export function hasEditorModeline(line: string): boolean {
	return EDITOR_MODELINE_PATTERN.test(line);
}
