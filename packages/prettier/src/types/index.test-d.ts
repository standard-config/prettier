import type { StandardOptions } from './index.d.ts';
import { expectTypeOf, test } from 'vite-plus/test';

test('exposes valid types', () => {
	expectTypeOf<StandardOptions>()
		.toHaveProperty('htmlFragmentBracketSameLine')
		.toEqualTypeOf<boolean | undefined>();
	expectTypeOf<StandardOptions>()
		.toHaveProperty('htmlFragmentEmbeddedLanguageFormatting')
		.toEqualTypeOf<'auto' | 'off' | undefined>();
	expectTypeOf<StandardOptions>()
		.toHaveProperty('htmlFragmentPrintWidth')
		.toEqualTypeOf<number | undefined>();
	expectTypeOf<StandardOptions>()
		.toHaveProperty('htmlFragmentSingleAttributePerLine')
		.toEqualTypeOf<boolean | undefined>();
	expectTypeOf<StandardOptions>()
		.toHaveProperty('htmlFragmentWhitespaceSensitivity')
		.toEqualTypeOf<'css' | 'ignore' | 'strict' | undefined>();
	expectTypeOf<StandardOptions>()
		.toHaveProperty('jsonCollectionWrap')
		.toEqualTypeOf<'collapse' | 'expand' | 'inherit' | undefined>();
	expectTypeOf<StandardOptions>()
		.toHaveProperty('jsonRecursiveSort')
		.toEqualTypeOf<boolean | undefined>();
	expectTypeOf<StandardOptions>()
		.toHaveProperty('jsonSortOrder')
		.toEqualTypeOf<string | string[] | undefined>();
	expectTypeOf<StandardOptions>()
		.toHaveProperty('packageSortOrder')
		.toEqualTypeOf<string[] | undefined>();
	expectTypeOf<StandardOptions>()
		.toHaveProperty('shCommentWrap')
		.toEqualTypeOf<'all' | 'full-line' | 'none' | undefined>();
	expectTypeOf<StandardOptions>()
		.toHaveProperty('shTabWidth')
		.toEqualTypeOf<number | undefined>();
	expectTypeOf<StandardOptions>()
		.toHaveProperty('shUseTabs')
		.toEqualTypeOf<boolean | undefined>();
	expectTypeOf<StandardOptions>()
		.toHaveProperty('tsCommentWrap')
		.toEqualTypeOf<'all' | 'full-line' | 'none' | undefined>();
	expectTypeOf<StandardOptions>()
		.toHaveProperty('yamlBlockStyle')
		.toEqualTypeOf<'folded' | 'literal' | undefined>();
	expectTypeOf<StandardOptions>()
		.toHaveProperty('yamlCollectionStyle')
		.toEqualTypeOf<'block' | 'flow' | undefined>();
	expectTypeOf<StandardOptions>()
		.toHaveProperty('yamlQuoteKeys')
		.toEqualTypeOf<boolean | undefined>();
	expectTypeOf<StandardOptions>()
		.toHaveProperty('yamlQuoteKeysMatching')
		.toEqualTypeOf<string | undefined>();
	expectTypeOf<StandardOptions>()
		.toHaveProperty('yamlQuoteValues')
		.toEqualTypeOf<boolean | undefined>();
	expectTypeOf<StandardOptions>()
		.toHaveProperty('yamlQuoteValuesMatching')
		.toEqualTypeOf<string | undefined>();
});
