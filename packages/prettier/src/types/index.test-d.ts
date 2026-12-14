import type defineConfig from '../define-config/index.ts';
import type { StandardConfig, StandardOptions } from './index.d.ts';
import { expectTypeOf, test } from 'vite-plus/test';

test('exposes valid types', () => {
	expectTypeOf<StandardConfig>().toBeObject();
	expectTypeOf<StandardOptions>().toBeObject();

	expectTypeOf<StandardOptions>()
		.toHaveProperty('jsonCollectionWrap')
		.toEqualTypeOf<'collapse' | 'expand' | 'inherit' | undefined>();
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
});

test('accepts `undefined` and rejects `null` for top-level options', () => {
	type Input = NonNullable<Parameters<typeof defineConfig>[0]>;

	expectTypeOf<Input>().toEqualTypeOf<StandardConfig>();
	expectTypeOf<Input['printWidth']>().toEqualTypeOf<number | undefined>();
	expectTypeOf<Input['tsCommentWrap']>().toEqualTypeOf<
		'all' | 'full-line' | 'none' | undefined
	>();
	expectTypeOf<null>().not.toExtend<Input['plugins']>();
	expectTypeOf<null>().not.toExtend<Input['overrides']>();
	expectTypeOf<
		NonNullable<Input['overrides']>[number]['options']['printWidth']
	>().toEqualTypeOf<number | undefined>();
});
