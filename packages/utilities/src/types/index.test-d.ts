import type {
	CommentBlockOptions,
	CommentSyntax,
	EditorConfigProperties,
	EditorConfigSection,
} from './index.ts';
import { expectTypeOf, test } from 'vite-plus/test';

test('exposes valid types', () => {
	expectTypeOf<CommentBlockOptions>().toEqualTypeOf<{
		indentation: string;
		printWidth: number;
		syntax: CommentSyntax;
		tabWidth: number;
	}>();

	expectTypeOf<CommentSyntax>().toEqualTypeOf<{
		marker: string;
		preserveFrom?: number;
		tabSeparator?: boolean;
		hasLineSensitiveMarker?: (line: string) => boolean;
		isBlockKept: (line: string) => boolean;
		isDirective: (text: string) => boolean;
		isDirectiveTag?: (line: string) => boolean;
		isLineKept: (
			texts: ReadonlyArray<string>,
			index: number,
			lines: ReadonlyArray<string>
		) => boolean;
		isUnsafeLineStart: (word: string, isLastWord: boolean) => boolean;
		isUnsafeParagraphStart: (line: string) => boolean;
		isUnsafeReflow?: (lines: ReadonlyArray<string>) => boolean;
	}>();

	expectTypeOf<EditorConfigProperties>().toEqualTypeOf<
		Record<string, boolean | number | string>
	>();

	expectTypeOf<EditorConfigSection>().toEqualTypeOf<
		[
			label: string,
			patterns: ReadonlyArray<string>,
			properties: EditorConfigProperties,
		]
	>();
});
