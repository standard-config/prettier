export type CommentBlockOptions = {
	indentation: string;
	printWidth: number;
	syntax: CommentSyntax;
	tabWidth: number;
};

export type CommentSyntax = {
	/**
	 * This marker starts each comment line, as `#` does in shell and `//` does
	 * in TypeScript. Repeated slashes or asterisks are part of the marker.
	 */
	marker: string;
	/**
	 * Index of the first line to preserve through the end of the comment
	 * section, including blank lines.
	 */
	preserveFrom?: number;
	/**
	 * Treats a tab immediately after the marker as one separator when reading
	 * Markdown. Any further indentation belongs to the content.
	 */
	tabSeparator?: boolean;
	/**
	 * Returns whether a marker must stay on its source line. The line includes
	 * its comment marker and can still start or continue a list item.
	 */
	hasLineSensitiveMarker?: (line: string) => boolean;
	/**
	 * Returns whether a line keeps its whole block as written, such as a line
	 * that can hold license text.
	 */
	isBlockKept: (line: string) => boolean;
	/**
	 * Returns whether the marker is followed by a directive to keep as written.
	 */
	isDirective: (text: string) => boolean;
	/**
	 * Checks whether a tag in the original comment line is a directive that
	 * takes precedence over a Markdown HTML block opener.
	 */
	isDirectiveTag?: (line: string) => boolean;
	/**
	 * Returns whether a line stays as written without extra blank lines.
	 * `lines` retains the comment markers. In `texts`, the markers are gone and
	 * each line of a literal block is an empty string.
	 */
	isLineKept: (
		texts: ReadonlyArray<string>,
		index: number,
		lines: ReadonlyArray<string>
	) => boolean;
	/**
	 * Returns whether a word could start markup or a directive on a new line.
	 * The formatter checks list and fence markers separately. `isLastWord` is
	 * true when only whitespace follows the word.
	 */
	isUnsafeLineStart: (word: string, isLastWord: boolean) => boolean;
	/**
	 * Returns whether starting a paragraph with this line would change its
	 * meaning. The line can join the paragraph above but must stay as written
	 * on its own.
	 */
	isUnsafeParagraphStart: (line: string) => boolean;
	/**
	 * Returns whether the rendered lines change the meaning of the paragraph or
	 * list item. If so, the formatter keeps its original lines.
	 */
	isUnsafeReflow?: (lines: ReadonlyArray<string>) => boolean;
};

export type EditorConfigProperties = Record<string, boolean | number | string>;

export type EditorConfigSection = [
	label: string,
	patterns: ReadonlyArray<string>,
	properties: EditorConfigProperties,
];
