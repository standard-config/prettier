import type { Parser, ParserOptions, Plugin } from 'prettier';
import { format, formatWithCursor } from 'prettier';
import { parsers as babelParsers } from 'prettier/plugins/babel';
import { parsers as typescriptParsers } from 'prettier/plugins/typescript';
import { assert, expect, test, vi } from 'vite-plus/test';
import * as pluginTypeScript from '../index.ts';
import { createPriorParserResolver, withPriorParserOptions } from './index.ts';

const TEST_JAVASCRIPT = 'foo(  bar  )\n';

function createBabelPlugin(parser: Parser): Plugin {
	return {
		parsers: { babel: parser },
	};
}

function createLocationFunctions(): Pick<Parser, 'locEnd' | 'locStart'> {
	return {
		locEnd: (node) => babelParsers.babel.locEnd(node),
		locStart: (node) => babelParsers.babel.locStart(node),
	};
}

async function createDelegationFixture() {
	const currentParser = pluginTypeScript.parsers.babel;
	const priorParser: Parser = {
		...babelParsers.babel,
		...createLocationFunctions(),
		preprocess: (text) => text,
	};
	const priorPlugin = createBabelPlugin(priorParser);
	const plugins = [priorPlugin, pluginTypeScript];
	const options = {
		locEnd: currentParser.locEnd,
		locStart: currentParser.locStart,
		parser: 'babel',
		plugins,
	} as unknown as ParserOptions;
	const resolvePriorParser = createPriorParserResolver(currentParser);
	const resolvedPriorParser = await resolvePriorParser(options);

	assert.isDefined(resolvedPriorParser);

	return {
		currentParser,
		options,
		plugins,
		priorParser,
		priorPlugin,
		resolvedPriorParser,
	};
}

test('returns `undefined` without a prior parser', async () => {
	const resolvePriorParser = createPriorParserResolver(
		pluginTypeScript.parsers.babel
	);

	const options = {
		parser: 'babel',
		plugins: [
			null,
			'missing-plugin',
			{ parsers: undefined },
			{ parsers: { babel: undefined } },
		],
	} as unknown as ParserOptions;

	await expect(resolvePriorParser(options)).resolves.toBeUndefined();
	await expect(resolvePriorParser(options)).resolves.toBeUndefined();
});

test('runs prior hooks from a callable parser map', async () => {
	const preprocess = vi.fn((text: string) => text.replace('bar', 'baz'));
	const parsers: Record<string, Parser> = {
		babel: { ...babelParsers.babel, preprocess },
	};
	const prior: Plugin = { parsers: Object.assign(() => undefined, parsers) };

	const output = await format(TEST_JAVASCRIPT, {
		parser: 'babel',
		plugins: [prior, pluginTypeScript],
		tsCommentWrap: 'none',
	});

	expect(output).toBe('foo(baz);\n');
	expect(preprocess).toHaveBeenCalledTimes(1);
});

test('ignores inherited parser names on callable parser maps', async () => {
	const preprocess = vi.fn((text: string) => text.replace('bar', 'baz'));
	const prior: Plugin = {
		parsers: Object.setPrototypeOf(() => undefined, {
			babel: { ...babelParsers.babel, preprocess },
		}) as Plugin['parsers'],
	};

	const output = await format(TEST_JAVASCRIPT, {
		parser: 'babel',
		plugins: [prior, pluginTypeScript],
		tsCommentWrap: 'none',
	});

	expect(output).toBe('foo(bar);\n');
	expect(preprocess).not.toHaveBeenCalled();
});

test('doesn’t resolve canonical parsers for aliased exports', async () => {
	const currentParser = pluginTypeScript.parsers.typescript;
	const initializeCanonicalParser = vi.fn(async (): Promise<Parser> => {
		await Promise.resolve();
		return typescriptParsers.typescript;
	});

	const canonicalPlugin = {
		parsers: { typescript: initializeCanonicalParser },
	} as unknown as Plugin;

	const aliasPlugin: Plugin = {
		parsers: { 'typescript-alias': currentParser },
	};

	const resolvePriorParser = createPriorParserResolver(currentParser);

	const options = {
		parser: 'typescript-alias',
		plugins: [canonicalPlugin, aliasPlugin],
	} as unknown as ParserOptions;

	await expect(resolvePriorParser(options)).resolves.toBeUndefined();

	expect(initializeCanonicalParser).not.toHaveBeenCalled();
});

test.each([
	['keeps the prior parser’s', 'parse'],
	['restores the original', 'preprocess'],
] as const)('%s location functions after `%s` succeeds', async (_, hook) => {
	const {
		currentParser,
		options,
		plugins,
		priorParser,
		priorPlugin,
		resolvedPriorParser,
	} = await createDelegationFixture();

	const callback = vi.fn(async (delegatedOptions: ParserOptions) => {
		await Promise.resolve();

		expect(delegatedOptions.locEnd).toBe(priorParser.locEnd);
		expect(delegatedOptions.locStart).toBe(priorParser.locStart);
		expect(delegatedOptions.plugins).toStrictEqual([priorPlugin]);

		return TEST_JAVASCRIPT;
	});

	await expect(
		withPriorParserOptions(options, resolvedPriorParser, hook, callback)
	).resolves.toBe(TEST_JAVASCRIPT);

	const expectedParser = hook === 'parse' ? priorParser : currentParser;

	expect(callback).toHaveBeenCalledTimes(1);
	expect(options.locEnd).toBe(expectedParser.locEnd);
	expect(options.locStart).toBe(expectedParser.locStart);
	expect(options.plugins).toBe(plugins);
});

test.each(['parse', 'preprocess'] as const)(
	'restores the original options when `%s` rejects without changing them',
	async (hook) => {
		const {
			currentParser,
			options,
			plugins,
			priorParser,
			resolvedPriorParser,
		} = await createDelegationFixture();
		const error = new Error();

		const callback = vi.fn(async (delegatedOptions: ParserOptions) => {
			await Promise.resolve();

			expect(delegatedOptions.locEnd).toBe(priorParser.locEnd);
			expect(delegatedOptions.locStart).toBe(priorParser.locStart);

			throw error;
		});

		await expect(
			withPriorParserOptions(options, resolvedPriorParser, hook, callback)
		).rejects.toBe(error);

		expect(callback).toHaveBeenCalledTimes(1);
		expect(options.locEnd).toBe(currentParser.locEnd);
		expect(options.locStart).toBe(currentParser.locStart);
		expect(options.plugins).toBe(plugins);
	}
);

test('respects `cursorOffset` with prior parser locations', async () => {
	const cursorOffset = TEST_JAVASCRIPT.indexOf('bar');
	const locations = new WeakMap<object, { end: number; start: number }>();

	function relocateNodes(value: unknown): void {
		if (!value || typeof value !== 'object') {
			return;
		}

		const node = value as Record<string, unknown>;

		if (typeof node.type === 'string') {
			locations.set(node, {
				end: babelParsers.babel.locEnd(node),
				start: babelParsers.babel.locStart(node),
			});

			node.end = 0;
			node.start = 0;
			node.range = [0, 0];
		}

		for (const child of Object.values(node)) {
			relocateNodes(child);
		}
	}

	const priorPlugin: Plugin = {
		parsers: {
			babel: {
				...babelParsers.babel,
				locEnd: (node) =>
					locations.get(node)?.end ?? babelParsers.babel.locEnd(node),
				locStart: (node) =>
					locations.get(node)?.start ??
					babelParsers.babel.locStart(node),
				parse: async (text, options) => {
					const ast: unknown = await babelParsers.babel.parse(
						text,
						options
					);

					relocateNodes(ast);
					return ast;
				},
			},
		},
	};

	const { cursorOffset: formattedCursorOffset, formatted } =
		await formatWithCursor(TEST_JAVASCRIPT, {
			cursorOffset,
			parser: 'babel',
			plugins: [priorPlugin, pluginTypeScript],
		});

	expect(formatted).not.toBe(TEST_JAVASCRIPT);
	expect(formatted[formattedCursorOffset]).toBe('b');
	expect(formattedCursorOffset).toBe(formatted.indexOf('bar'));
});

test('rejects prior parsers with incompatible AST formats', async () => {
	const customPlugin: Plugin = {
		parsers: {
			babel: {
				...babelParsers.babel,
				astFormat: 'custom-javascript',
			},
		},
	};

	await expect(
		format(TEST_JAVASCRIPT, {
			parser: 'babel',
			plugins: [customPlugin, pluginTypeScript],
		})
	).rejects.toThrowErrorMatchingInlineSnapshot(
		`[TypeError: [standard-config] Unsupported AST format for the \`babel\` parser. Expected \`estree\`, received \`custom-javascript\`]`
	);
});

test('passes compatible options to prior parsers', async () => {
	let observedAstFormat: unknown;
	let observedPlugins: ParserOptions['plugins'] | undefined;
	let observedPrintWidth: number | undefined;

	const observingPlugin: Plugin = {
		parsers: {
			typescript: {
				...typescriptParsers.typescript,
				parse: (text, options) => {
					observedAstFormat = options.astFormat;
					observedPlugins = options.plugins;
					observedPrintWidth = options.printWidth;
					return typescriptParsers.typescript.parse(text, options);
				},
			},
		},
	};

	await format(TEST_JAVASCRIPT, {
		parser: 'typescript',
		plugins: [observingPlugin, pluginTypeScript],
		printWidth: 80,
	});

	expect(observedAstFormat).toBe('estree');
	expect(observedPlugins).toContain(observingPlugin);
	expect(observedPrintWidth).toBe(80);
});

test('shares options between prior `preprocess` and `parse` hooks', async () => {
	const { locEnd, locStart } = createLocationFunctions();

	let observedState: unknown;
	let observedLocEnd: Parser['locEnd'] | undefined;
	let observedLocStart: Parser['locStart'] | undefined;

	const statefulPlugin: Plugin = {
		parsers: {
			babel: {
				...babelParsers.babel,
				parse: (text, options) => {
					observedState = options.javascriptState;
					observedLocEnd = options.locEnd;
					observedLocStart = options.locStart;
					return babelParsers.babel.parse(text, options);
				},
				preprocess: async (text, options) => {
					await Promise.resolve();
					options.javascriptState = true;
					options.locEnd = locEnd;
					options.locStart = locStart;
					return text;
				},
			},
		},
	};

	await format(TEST_JAVASCRIPT, {
		parser: 'babel',
		plugins: [statefulPlugin, pluginTypeScript],
	});

	expect(observedState).toBe(true);
	expect(observedLocEnd).toBe(locEnd);
	expect(observedLocStart).toBe(locStart);
});

test('ignores plugins with an `undefined` parser map', async () => {
	const expectedOutput = await format(TEST_JAVASCRIPT, {
		parser: 'babel',
		plugins: [pluginTypeScript],
	});

	const output = await format(TEST_JAVASCRIPT, {
		parser: 'babel',
		plugins: [
			/* prettier-ignore */
			{ parsers: undefined },
			pluginTypeScript,
		],
	});

	expect(output).toBe(expectedOutput);
});

test('doesn’t initialize shadowed lazy parsers', async () => {
	const initializeParser = vi.fn(async () => {
		await Promise.resolve();
		return babelParsers.babel;
	});

	const lazyPlugin = {
		parsers: {
			babel: initializeParser,
		},
	} as unknown as Plugin;

	const priorPlugin: Plugin = {
		parsers: {
			babel: { ...babelParsers.babel },
		},
	};

	await format(TEST_JAVASCRIPT, {
		parser: 'babel',
		plugins: [lazyPlugin, priorPlugin, pluginTypeScript],
	});

	expect(initializeParser).not.toHaveBeenCalled();
});

test('binds `this` to the prior parser even when its hooks shadow `call`', async () => {
	const parser = {
		...babelParsers.babel,
		parse: vi.fn(babelParsers.babel.parse),
		preprocess: vi.fn((text: string) => text),
	};
	Object.defineProperty(parser.parse, 'call', { value: undefined });
	Object.defineProperty(parser.preprocess, 'call', { value: undefined });

	await format(TEST_JAVASCRIPT, {
		parser: 'babel',
		plugins: [{ parsers: { babel: parser } }, pluginTypeScript],
		tsCommentWrap: 'none',
	});

	expect(parser.preprocess.mock.contexts[0]).toBe(parser);
	expect(parser.parse.mock.contexts[0]).toBe(parser);
});

test.each(['parse', 'preprocess'] as const)(
	'restores the caller’s options when the prior `%s` getter throws',
	async (hook) => {
		const {
			currentParser,
			options,
			plugins,
			priorParser,
			priorPlugin,
			resolvedPriorParser,
		} = await createDelegationFixture();
		const error = new Error();
		const readHook = vi.fn(() => {
			expect(options.locStart).toBe(priorParser.locStart);
			expect(options.locEnd).toBe(priorParser.locEnd);
			expect(options.plugins).toStrictEqual([priorPlugin]);

			throw error;
		});
		Object.defineProperty(priorParser, hook, { get: readHook });

		await expect(
			withPriorParserOptions(
				options,
				resolvedPriorParser,
				hook,
				() => undefined
			)
		).rejects.toBe(error);

		expect(readHook).toHaveBeenCalledTimes(1);
		expect(options.locStart).toBe(currentParser.locStart);
		expect(options.locEnd).toBe(currentParser.locEnd);
		expect(options.plugins).toBe(plugins);
	}
);

test('reads `parse` once with the prior parser’s `locStart` in effect', async () => {
	let sharedOptions: ParserOptions | undefined;
	const locStart: Parser['locStart'] = (node) =>
		babelParsers.babel.locStart(node);
	const readParse = vi.fn(() => sharedOptions?.locStart);
	const parse = vi.fn(babelParsers.babel.parse);
	const parser: Parser = {
		...babelParsers.babel,
		locStart,
		get parse() {
			readParse();
			return parse;
		},
		preprocess(text, options) {
			sharedOptions = options;
			return text;
		},
	};

	await format(TEST_JAVASCRIPT, {
		parser: 'babel',
		plugins: [{ parsers: { babel: parser } }, pluginTypeScript],
		tsCommentWrap: 'none',
	});

	expect(readParse).toHaveBeenCalledTimes(1);
	expect(readParse).toHaveReturnedWith(locStart);
	expect(parse).toHaveBeenCalledTimes(1);
	expect(parse.mock.contexts[0]).toBe(parser);
});

test('passes the same options as arguments two and three to the prior `parse` hook', async () => {
	const parse = vi.fn(
		(
			text: string,
			options: ParserOptions,
			compatibilityOptions?: ParserOptions
		) => babelParsers.babel.parse(text, compatibilityOptions ?? options)
	);

	const customPlugin: Plugin = {
		parsers: {
			babel: {
				...babelParsers.babel,
				parse,
			},
		},
	};

	await format(TEST_JAVASCRIPT, {
		parser: 'babel',
		plugins: [customPlugin, pluginTypeScript],
	});

	expect(parse).toHaveBeenCalledTimes(1);

	const [, options, compatibilityOptions] = parse.mock.calls[0]!;

	expect(options).toHaveProperty('parser', 'babel');
	expect(compatibilityOptions).toBe(options);
});

test('shares the nearest lazy parser across both hooks', async () => {
	const preprocess = vi.fn((text: string) => text);
	const parse = vi.fn(babelParsers.babel.parse);
	const initialize = vi.fn(async () => {
		await Promise.resolve();
		return { ...babelParsers.babel, parse, preprocess };
	});
	const lazyPlugin = { parsers: { babel: initialize } } as unknown as Plugin;
	const options = {
		parser: 'babel',
		plugins: [lazyPlugin, pluginTypeScript],
		tsCommentWrap: 'none' as const,
	};

	const expectedOutput = await format(TEST_JAVASCRIPT, {
		...options,
		plugins: [pluginTypeScript],
	});
	const output = await format(TEST_JAVASCRIPT, options);

	expect(output).toBe(expectedOutput);
	expect(initialize).toHaveBeenCalledTimes(1);
	expect(preprocess).toHaveBeenCalledTimes(1);
	expect(parse).toHaveBeenCalledTimes(1);
});

test('shares a lazy initialization error across both hooks', async () => {
	const error = new Error();
	const initialize = vi.fn().mockRejectedValue(error);
	const parser = pluginTypeScript.parsers.babel;
	const options = {
		parser: 'babel',
		plugins: [{ parsers: { babel: initialize } }, pluginTypeScript],
	} as unknown as ParserOptions;

	await expect(parser.preprocess!(TEST_JAVASCRIPT, options)).rejects.toBe(
		error
	);
	await expect(parser.parse(TEST_JAVASCRIPT, options)).rejects.toBe(error);
	expect(initialize).toHaveBeenCalledTimes(1);
});

test('stops at the nearest parser even when it omits `preprocess`', async () => {
	const preprocess = vi.fn((text: string) => text);
	const first = { parsers: { babel: { ...babelParsers.babel, preprocess } } };
	const parse = vi.fn(babelParsers.babel.parse);
	const nearest = {
		parsers: {
			babel: { ...babelParsers.babel, parse, preprocess: undefined },
		},
	};
	const options = {
		parser: 'babel',
		plugins: [first, nearest, pluginTypeScript],
		tsCommentWrap: 'none' as const,
	};

	const expectedOutput = await format(TEST_JAVASCRIPT, {
		...options,
		plugins: [pluginTypeScript],
	});
	const output = await format(TEST_JAVASCRIPT, options);

	expect(output).toBe(expectedOutput);
	expect(preprocess).not.toHaveBeenCalled();
	expect(parse).toHaveBeenCalledTimes(1);
});

test('stops recursive parser delegation', async () => {
	const { options, resolvedPriorParser } = await createDelegationFixture();
	const recurse = async () =>
		withPriorParserOptions(
			options,
			resolvedPriorParser,
			'parse',
			() => undefined
		);

	await expect(
		withPriorParserOptions(options, resolvedPriorParser, 'parse', recurse)
	).rejects.toThrowErrorMatchingInlineSnapshot(
		`[TypeError: [standard-config] Recursive parser delegation]`
	);
});

test('separates the shebang after prior preprocessing', async () => {
	const preprocess = vi.fn((text: string) => `#!/usr/bin/env node\n${text}`);
	const prior = createBabelPlugin({ ...babelParsers.babel, preprocess });

	const output = await format(TEST_JAVASCRIPT, {
		parser: 'babel',
		plugins: [prior, pluginTypeScript],
	});

	expect(preprocess).toHaveBeenCalledTimes(1);
	expect(output).toBe('#!/usr/bin/env node\n\nfoo(bar);\n');
});

test('uses location functions the earlier parser changes during preprocessing', async () => {
	const locEnd = vi.fn(babelParsers.babel.locEnd);
	const locStart = vi.fn(babelParsers.babel.locStart);
	const parse = vi.fn((text: string, options: ParserOptions) => {
		expect(options.locEnd).toBe(locEnd);
		expect(options.locStart).toBe(locStart);

		return babelParsers.babel.parse(text, options);
	});
	const prior: Parser = {
		...babelParsers.babel,
		preprocess(text) {
			this.locEnd = locEnd;
			this.locStart = locStart;
			return text;
		},
		parse,
	};

	const options = {
		parser: 'babel',
		plugins: [{ parsers: { babel: prior } }, pluginTypeScript],
		tsCommentWrap: 'none' as const,
	};
	const expectedOutput = await format(TEST_JAVASCRIPT, {
		...options,
		plugins: [pluginTypeScript],
	});
	const output = await format(TEST_JAVASCRIPT, options);

	expect(output).toBe(expectedOutput);
	expect(parse).toHaveBeenCalledTimes(1);
});

test('initializes a separate lazy parser when Prettier reparses a selection', async () => {
	const input = 'const foo = [1,  2];\nconst bar = 3;\n';
	const initialize = vi.fn(() => ({
		...babelParsers.babel,
		parse: vi.fn(babelParsers.babel.parse),
		preprocess: vi.fn((text: string) => text),
	}));
	const prior = { parsers: { babel: initialize } } as unknown as Plugin;
	const options = {
		parser: 'babel',
		rangeStart: input.indexOf('['),
		rangeEnd: input.indexOf(']') + 1,
		tsCommentWrap: 'none' as const,
	};
	const expectedOutput = await format(input, {
		...options,
		plugins: [pluginTypeScript],
	});

	const output = await format(input, {
		...options,
		plugins: [prior, pluginTypeScript],
	});

	expect(output).toBe(expectedOutput);
	expect(initialize).toHaveBeenCalledTimes(2);

	for (const result of initialize.mock.results) {
		assert(result.type === 'return');

		expect(result.value.preprocess).toHaveBeenCalledTimes(1);
		expect(result.value.parse).toHaveBeenCalledTimes(1);
	}
});

test('keeps location overrides when Prettier reparses a selection', async () => {
	const input = 'const foo = [1,  2];\nconst bar = 3;\n';
	const { locEnd, locStart } = babelParsers.babel;
	const selectedLocations = vi.fn();
	const parse = vi.fn((text: string, options: ParserOptions) => {
		if (text === input) {
			options.locEnd = locEnd;
			options.locStart = locStart;
		} else {
			selectedLocations(options.locEnd, options.locStart);
		}

		return babelParsers.babel.parse(text, options);
	});
	const prior = {
		parsers: {
			babel: {
				...babelParsers.babel,
				...createLocationFunctions(),
				parse,
			},
		},
	};
	const options = {
		parser: 'babel',
		rangeStart: input.indexOf('['),
		rangeEnd: input.indexOf(']') + 1,
		tsCommentWrap: 'none' as const,
	};
	const expectedOutput = await format(input, options);
	const output = await format(input, {
		...options,
		plugins: [prior, pluginTypeScript],
	});

	expect(output).toBe(expectedOutput);
	expect(parse).toHaveBeenCalledTimes(2);
	expect(selectedLocations).toHaveBeenCalledExactlyOnceWith(locEnd, locStart);
});
