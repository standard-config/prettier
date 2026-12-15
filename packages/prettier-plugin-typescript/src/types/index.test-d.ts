import type {
	Parser,
	ParserOptions,
	Plugin,
	Options as PrettierOptions,
} from 'prettier';
import type {
	CommentEdit,
	Conversion,
	OxcLanguage,
	OxcNode,
	ParserDelegation,
	ParserHookName,
	ParserInitializer,
	ParserName,
	ParseWithCompatibility,
	PluginWithParsers,
	ResolvedPriorParser,
	TextEdit,
	TextRange,
} from './index.d.ts';
import { expectTypeOf, test } from 'vite-plus/test';

test('exposes valid types', () => {
	expectTypeOf<CommentEdit>().toEqualTypeOf<
		TextEdit & { conversions: Conversion[]; movedLine?: number }
	>();

	expectTypeOf<Conversion>().toEqualTypeOf<{
		isTrailing: boolean;
		line: number;
		start: number;
	}>();

	expectTypeOf<OxcLanguage>().toEqualTypeOf<'js' | 'ts'>();

	expectTypeOf<OxcNode>().toEqualTypeOf<{
		[key: string]: unknown;
		end: number;
		start: number;
		type: string;
	}>();

	expectTypeOf<ParserDelegation>().toEqualTypeOf<{
		hook: ParserHookName;
		parserName: ParserName;
		resolveNext: () => Promise<ResolvedPriorParser | undefined>;
	}>();

	expectTypeOf<ParserHookName>().toEqualTypeOf<'parse' | 'preprocess'>();

	expectTypeOf<ParserInitializer>().toEqualTypeOf<
		() => Parser | Promise<Parser>
	>();

	expectTypeOf<ParserName>().toEqualTypeOf<
		'babel' | 'oxc' | 'oxc-ts' | 'typescript'
	>();

	expectTypeOf<ParseWithCompatibility>().toEqualTypeOf<
		(
			this: Parser,
			text: string,
			options: ParserOptions,
			optionsForCompatibility: ParserOptions
		) => unknown
	>();

	expectTypeOf<PluginWithParsers>().toEqualTypeOf<
		Omit<Plugin, 'parsers'> & {
			parsers: Record<string, Parser | ParserInitializer>;
		}
	>();

	expectTypeOf<ResolvedPriorParser>().toEqualTypeOf<{
		delegation: ParserDelegation;
		entryOptions: Pick<ParserOptions, 'locEnd' | 'locStart' | 'plugins'>;
		lifecycleState: Partial<
			Pick<ParserOptions, 'locEnd' | 'locStart' | 'plugins'>
		>;
		parser: Parser;
		plugins: ParserOptions['plugins'];
		shouldSkip: (hook: Parser[ParserHookName]) => boolean;
	}>();

	expectTypeOf<TextEdit>().toEqualTypeOf<{
		end: number;
		source?: TextRange;
		start: number;
		text: string;
	}>();

	expectTypeOf<TextRange>().toEqualTypeOf<{ end: number; start: number }>();
});

test('extends Prettier’s `Options`', () => {
	expectTypeOf<PrettierOptions>().toBeObject();
	expectTypeOf<PrettierOptions>().toHaveProperty('useTabs');

	expectTypeOf<PrettierOptions>()
		.toHaveProperty('tsCommentWrap')
		.toEqualTypeOf<'all' | 'full-line' | 'none' | undefined>();
});
