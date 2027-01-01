import type {
	Options,
	Parser,
	ParserOptions,
	Plugin,
	SupportLanguage,
	SupportOption,
} from 'prettier';
import type { PluginOptions } from './index.ts';
import { format, formatWithCursor } from 'prettier';
import * as pluginEstree from 'prettier/plugins/estree';
import { parsers as markdownParsers } from 'prettier/plugins/markdown';
import { parsers as typescriptParsers } from 'prettier/plugins/typescript';
import { describe, expect, expectTypeOf, test, vi } from 'vite-plus/test';
import createOxcParser from './create-oxc-parser/index.ts';
import * as pluginTypeScript from './index.ts';
import { OPTION_SETS } from './oxc-parity-cases/index.ts';
import {
	BUILT_IN_PARSER_NAMES,
	OXC_PARSER_NAMES,
	PARSERS,
	TEST_JAVASCRIPT,
} from './test-utilities/index.ts';

const TEST_TYPESCRIPT = `/// <reference types="vite/client" />

// Resolves the invoice currency from the customer’s billing country, falling back to the account default when the country has no configured currency
export function resolveCurrency(customer: Customer): Currency {
	for (const chunk of customer.chunks) {
		if (chunk.status === 'failed') {
			// Reset the offset rather than resuming, since the storage provider discards partial chunks after a failed request
			chunk.offset = 0;
		}
	}

	return customer.currency;
}

// Keep the cache keyed by tenant,
// since two tenants can share
// an invoice number
const cache = new Map<string, Invoice>();

//
// Applies the pending migrations in order. Each migration runs in its own transaction, so a failure leaves earlier ones applied
//
//
// Migrations that already ran are skipped, based on the checksum stored in the migrations table
//
export async function migrate(db: Database): Promise<void> {}

// Supports the following strategies:
// - \`eager\`, which loads every locale at startup and keeps it in memory for the lifetime of the process
// - \`lazy\`, which loads a locale
//   the first time it’s requested
// - \`none\`, which only
// serves the default locale
export function loadLocales(strategy: Strategy): void {}

// Builds the cache key from the route and its parameters, for example:
//
//     buildKey('/invoices/:id', { id: '42' }) === 'invoices:42'
//
export function buildKey(route: string, params: Params): string {
	return route;
}

//// Deprecated, use \`formatMoney\` instead
//Formats an amount given in minor units as a localized string
export function formatAmount(amount: number): string {
	return String(amount);
}

// The generated client marks \`metadata\` as required, but the API omits it for drafts, so the type is wrong until the next SDK release
// @ts-expect-error -- \`metadata\` is missing on drafts even though the generated type requires it
const draft: Draft = await client.drafts.get(id);

// prettier-ignore
const IDENTITY = [
	// Keeps the matrix layout, so this comment stays as written even past the print width
	1, 0,
	0, 1,
];

//#region Validation
export function validate(invoice: Invoice): void {}
//#endregion

//! Generated   from the billing schema, which keeps this comment as written past the print width

/** Returns the invoices that are past due, sorted by how many days they are overdue, with the oldest first */
export function overdueInvoices(invoices: Invoice[]): Invoice[] {
	return invoices;
}

/**
 * Splits a payment across the open invoices of a customer.
 * @param payment The payment to allocate, in the currency of the customer’s account rather than the currency it was paid in
 *
 * @param invoices Open invoices, which are settled oldest first until the payment runs out
 * @returns The allocations, plus any remainder that couldn’t be applied to an invoice and stays as account credit
 *
 * @example
 * allocate(payment,   invoices);
 */
export function allocate(payment: Payment, invoices: Invoice[]): Allocation[] {
	return [];
}

export class InvoiceQueue {
	/*
	 * Holds invoices that failed to send, keyed by customer, so a customer with several failures gets one combined reminder instead of many
	 */
	private failed = new Map<string, Invoice[]>();
}

/* Webhooks are verified before parsing, since the signature covers the raw body and any re-serialization would break it */

const retries = config.retries ?? 3; // The provider recommends at most three attempts within its rate limit window
const token = 'sk_test_51H8x'; // gitleaks:allow

switch (invoice.status) {
	case 'draft': // Drafts have no number yet
		schedule(invoice); // falls through
	case 'sent':
		send(invoice);
}

if (invoice.isPaid) {
	archive(invoice);
} // Reminders are capped at three per invoice
export const cast = /** @type {Invoice} */ (draft);
`;

async function getMDXNodeTypes(text: string): Promise<string[]> {
	const root = (await markdownParsers.mdx.parse(
		text,
		{} as unknown as ParserOptions
	)) as { children: Array<{ type: string }> };

	return root.children.map(({ type }) => type);
}

test('exposes correct public API', () => {
	expectTypeOf(pluginTypeScript).toExtend<Plugin>();
	expectTypeOf(pluginTypeScript.languages).toExtend<SupportLanguage[]>();
	expectTypeOf(
		pluginTypeScript.options.tsCommentWrap
	).toExtend<SupportOption>();
	expectTypeOf(pluginTypeScript.parsers.babel).toExtend<Parser>();
	expectTypeOf(pluginTypeScript.parsers.oxc).toExtend<Parser>();
	expectTypeOf(pluginTypeScript.parsers['oxc-ts']).toExtend<Parser>();
	expectTypeOf(pluginTypeScript.parsers.typescript).toExtend<Parser>();

	expect(pluginTypeScript).toHaveProperty('languages');
	expect(pluginTypeScript).toHaveProperty('options');
	expect(pluginTypeScript.options).toHaveProperty('tsCommentWrap');
	expect(pluginTypeScript).toHaveProperty('parsers');

	expect(pluginTypeScript.parsers).toHaveProperty('babel');
	expect(pluginTypeScript.parsers).toHaveProperty('oxc');
	expect(pluginTypeScript.parsers).toHaveProperty('oxc-ts');
	expect(pluginTypeScript.parsers).toHaveProperty('typescript');

	expectTypeOf(pluginTypeScript.options.tsCommentWrap.choices)
		.items.toHaveProperty('value')
		.toEqualTypeOf<NonNullable<PluginOptions['tsCommentWrap']>>();

	expectTypeOf<PluginOptions>().toEqualTypeOf<{
		tsCommentWrap?: 'all' | 'full-line' | 'none' | undefined;
	}>();
});

test('assigns the Oxc parsers to Prettier’s JavaScript and TypeScript languages', () => {
	const parserNames: Record<string, string> = {
		JavaScript: 'oxc',
		JSX: 'oxc',
		TSX: 'oxc-ts',
		TypeScript: 'oxc-ts',
	};

	expect(pluginTypeScript.languages).toStrictEqual(
		(pluginEstree as Plugin)
			.languages!.filter(({ name }) => name in parserNames)
			.map((language) => ({
				...language,
				parsers: [parserNames[language.name]],
			}))
	);
});

test('formats TypeScript comments', async () => {
	const options = {
		parser: 'oxc-ts',
		plugins: [pluginTypeScript],
	};

	const output = await format(TEST_TYPESCRIPT, options);

	expect(output).toMatchSnapshot();
	await expect(format(output, options)).resolves.toBe(output);
});

test('respects `checkIgnorePragma`', async () => {
	const input = '#!/usr/bin/env node\n/** @noformat */\nfoo(  bar  )\n';

	const expectedOutput = await format(input, {
		checkIgnorePragma: true,
		parser: 'typescript',
	});

	const options = {
		checkIgnorePragma: true,
		parser: 'oxc-ts',
		plugins: [pluginTypeScript],
	};

	const output = await format(input, options);

	expect(output).toBe(expectedOutput);
	await expect(format(output, options)).resolves.toBe(output);
});

test('respects `cursorOffset`', async () => {
	const input = '#!/usr/bin/env node\nfoo(  |bar  )\n';

	const result = await formatWithCursor(input.replace('|', ''), {
		cursorOffset: input.indexOf('|'),
		parser: 'oxc-ts',
		plugins: [pluginTypeScript],
	});

	expect(result.formatted.slice(result.cursorOffset)).toBe('bar);\n');

	const inputWithComment = '// foo\n// ba|r\nbaz(  );\n';

	const resultWithComment = await formatWithCursor(
		inputWithComment.replace('|', ''),
		{
			cursorOffset: inputWithComment.indexOf('|'),
			parser: 'oxc-ts',
			plugins: [pluginTypeScript],
		}
	);

	expect(
		resultWithComment.formatted.slice(resultWithComment.cursorOffset)
	).toBe('r\nbaz();\n');

	const inputWithTrailingComment = 'foo(); // b|ar\n';

	const resultWithTrailingComment = await formatWithCursor(
		inputWithTrailingComment.replace('|', ''),
		{
			cursorOffset: inputWithTrailingComment.indexOf('|'),
			parser: 'oxc-ts',
			plugins: [pluginTypeScript],
		}
	);

	expect(
		resultWithTrailingComment.formatted.slice(
			resultWithTrailingComment.cursorOffset
		)
	).toBe('ar\nfoo();\n');
});

test.each(['cr', 'crlf'] as const)(
	'respects `endOfLine` set to `%s`',
	async (endOfLine) => {
		const options = {
			endOfLine,
			parser: 'oxc-ts',
			plugins: [pluginTypeScript],
		};

		const output = await format(
			'#!/usr/bin/env node\n// foo\n// bar\nbaz(`\nqux\n`)\n',
			options
		);

		expect(output).toBe(
			'#!/usr/bin/env node\n\n// foo bar\nbaz(`\nqux\n`);\n'.replaceAll(
				'\n',
				endOfLine === 'cr' ? '\r' : '\r\n'
			)
		);
		await expect(format(output, options)).resolves.toBe(output);
	}
);

test('respects `insertPragma`', async () => {
	const input = 'foo(  bar  )\n';

	const expectedOutput = await format(input, {
		insertPragma: true,
		parser: 'typescript',
	});

	const options = {
		insertPragma: true,
		parser: 'oxc-ts',
		plugins: [pluginTypeScript],
	};

	const output = await format(input, options);

	expect(output).toBe(expectedOutput);
	await expect(format(output, options)).resolves.toBe(output);
});

test('respects `printWidth`', async () => {
	const options = {
		parser: 'oxc-ts',
		plugins: [pluginTypeScript],
		printWidth: 12,
	};

	const output = await format('// foo bar baz qux\n', options);

	expect(output).toBe('// foo bar\n// baz qux\n');
	await expect(format(output, options)).resolves.toBe(output);
});

test('respects `rangeStart` and `rangeEnd`', async () => {
	const input = '#!/usr/bin/env node\nfoo(  bar  )\nbaz(  qux  )\n';

	const expectedOutput = await format(input, {
		parser: 'typescript',
		rangeEnd: 32,
		rangeStart: 20,
	});

	await expect(
		format(input, {
			parser: 'oxc-ts',
			plugins: [pluginTypeScript],
			rangeEnd: 32,
			rangeStart: 20,
		})
	).resolves.toBe(expectedOutput);
});

test('respects `rangeStart` and `rangeEnd` with `insertPragma`', async () => {
	const input = '/** @format */\nfoo(  bar  )\nbaz(  qux  )\n';
	const options = {
		insertPragma: true,
		parser: 'oxc-ts',
		rangeEnd: 27,
		rangeStart: 0,
	};

	const expectedOutput = await format(input, {
		...options,
		parser: 'typescript',
	});

	await expect(
		format(input, {
			...options,
			plugins: [pluginTypeScript],
		})
	).resolves.toBe(expectedOutput);
});

test('respects `requirePragma`', async () => {
	const options = {
		parser: 'oxc-ts',
		plugins: [pluginTypeScript],
		requirePragma: true,
	};

	const input = '#!/usr/bin/env node\nfoo(  bar  )\n';

	await expect(format(input, options)).resolves.toBe(input);

	const output = await format(
		'#!/usr/bin/env node\n/** @format */\nfoo(  bar  )\n',
		options
	);

	expect(output).toBe('#!/usr/bin/env node\n\n/** @format */\nfoo(bar);\n');
	await expect(format(output, options)).resolves.toBe(output);
});

test('respects `useTabs`', async () => {
	const options = {
		parser: 'oxc-ts',
		plugins: [pluginTypeScript],
		printWidth: 16,
		tabWidth: 4,
		useTabs: true,
	};

	const output = await format(
		'function foo() {\n  // bar baz qux\n  quux();\n}\n',
		options
	);

	expect(output).toBe(
		'function foo() {\n\t// bar baz\n\t// qux\n\tquux();\n}\n'
	);
	await expect(format(output, options)).resolves.toBe(output);
});

test('supports `tsCommentWrap`', async () => {
	const input =
		'/*\n * foo   bar\n */\n// foo bar baz\n// qux\ncorge(); // grault\n';
	const options = {
		parser: 'oxc-ts',
		plugins: [pluginTypeScript],
		printWidth: 20,
	};

	const outputs = {
		'all': await format(input, {
			...options,
			tsCommentWrap: 'all',
		}),
		'full-line': await format(input, {
			...options,
			tsCommentWrap: 'full-line',
		}),
		'none': await format(input, {
			...options,
			tsCommentWrap: 'none',
		}),
	};

	expect(outputs).toStrictEqual({
		'all': '/*\n * foo bar\n */\n// foo bar baz qux\n//\n// grault\ncorge();\n',
		'full-line':
			'/*\n * foo bar\n */\n// foo bar baz qux\ncorge(); // grault\n',
		'none': await format(input, {
			parser: 'typescript',
			printWidth: 20,
		}),
	});
	await expect(format(outputs.all, options)).resolves.toBe(outputs.all);
	await expect(
		format(outputs['full-line'], {
			...options,
			tsCommentWrap: 'full-line',
		})
	).resolves.toBe(outputs['full-line']);
});

test('adds an empty line between a shebang and a command', async () => {
	const options = {
		parser: 'oxc-ts',
		plugins: [pluginTypeScript],
	};

	const output = await format('#!/usr/bin/env node\nfoo(  bar  )\n', options);

	expect(output).toBe('#!/usr/bin/env node\n\nfoo(bar);\n');
	await expect(format(output, options)).resolves.toBe(output);
});

test.each(['babel', 'oxc'])(
	'keeps an email address from enabling Flow with `%s`',
	async (parser) => {
		const input =
			'init(); // help@flow.example\nconst flag = score < threshold > (previousScore + adjustment);\n';
		const expected =
			'init(); // help@flow.example\nconst flag =\n  (score < threshold) >\n  previousScore +\n    adjustment;\n';
		const options = {
			parser,
			plugins: [pluginTypeScript],
			printWidth: 25,
			trailingComma: 'all',
		} satisfies Options;

		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(expected);
		await expect(format(input, options)).resolves.toBe(expected);
		await expect(format(expected, options)).resolves.toBe(expected);
	}
);

test.each(['babel', 'oxc'])(
	'keeps Flow disabled when `%s` drops a leading semicolon',
	async (parser) => {
		const input =
			';\ninit(); // help@flow.example\nconst flags = [low < value, high > (limit ?? 10)];\n';
		const expected =
			'init(); // help@flow.example\nconst flags = [low < value, high > (limit ?? 10)];\n';
		const options = { parser, plugins: [pluginTypeScript] };

		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(expected);
		await expect(format(input, options)).resolves.toBe(expected);
		await expect(format(expected, options)).resolves.toBe(expected);
	}
);

describe.each(PARSERS)('%s', (_, parser) => {
	test('leaves code formatting to Prettier', async () => {
		const options = {
			parser,
			printWidth: 40,
			singleQuote: true,
			useTabs: true,
		};

		const expectedOutput = await format(TEST_JAVASCRIPT, {
			...options,
			parser: BUILT_IN_PARSER_NAMES[parser],
		});

		const output = await format(TEST_JAVASCRIPT, {
			...options,
			plugins: [pluginTypeScript],
		});

		expect(output).toBe(expectedOutput);
		await expect(
			format(output, {
				...options,
				plugins: [pluginTypeScript],
			})
		).resolves.toBe(output);
	});

	test('keeps docblocks with Prettier pragmas through subsequent passes', async () => {
		const docblock = `/**
 * These ordinary words exceed the print width but stay in the docblock.
 */`;
		const input = `${docblock}\n\n// These ordinary words still wrap outside the docblock.\nfoo(  );\n`;
		const options = {
			insertPragma: true,
			parser,
			plugins: [pluginTypeScript],
			printWidth: 32,
		};
		const referenceOptions = {
			...options,
			parser: BUILT_IN_PARSER_NAMES[parser],
		};

		const output = await format(input, options);
		const inserted = `/**
 * These ordinary words exceed the print width but stay in the docblock.
 *
 * @format
 */

// These ordinary words still wrap outside the docblock.
foo();
`;
		const wrapped = inserted.replace(
			'still wrap outside',
			'still\n// wrap outside'
		);
		const secondPass = await format(output, options);

		expect(output).toBe(inserted);
		expect(secondPass).toBe(wrapped);
		await expect(format(secondPass, options)).resolves.toBe(secondPass);
		await expect(format(input, referenceOptions)).resolves.toBe(output);
		await expect(format(output, referenceOptions)).resolves.toBe(
			secondPass
		);
		await expect(format(secondPass, referenceOptions)).resolves.toBe(
			secondPass
		);

		const withPrettierPragma = inserted.replace('@format', '@prettier');
		const expectedWithPrettierPragma = wrapped.replace(
			'@format',
			'@prettier'
		);
		const requireOptions = {
			...options,
			insertPragma: false,
			requirePragma: true,
		};
		const requireReferenceOptions = {
			...requireOptions,
			parser: referenceOptions.parser,
		};
		const withPrettierOutput = await format(
			withPrettierPragma,
			requireOptions
		);

		expect(withPrettierOutput).toBe(expectedWithPrettierPragma);
		await expect(format(withPrettierOutput, requireOptions)).resolves.toBe(
			withPrettierOutput
		);
		await expect(
			format(withPrettierPragma, requireReferenceOptions)
		).resolves.toBe(withPrettierOutput);
		await expect(
			format(withPrettierOutput, requireReferenceOptions)
		).resolves.toBe(withPrettierOutput);
	});

	test('adds an empty line after a shebang when inserting a pragma', async () => {
		const options = {
			insertPragma: true,
			parser,
			plugins: [pluginTypeScript],
		};

		const output = await format(
			'#!/usr/bin/env node\nfoo(  bar  )\n',
			options
		);

		expect(output).toBe(
			'#!/usr/bin/env node\n\n/** @format */\n\nfoo(bar);\n'
		);
		await expect(format(output, options)).resolves.toBe(output);
	});

	if (OXC_PARSER_NAMES.includes(parser)) {
		test.each([
			{ character: '\u2028', separator: 'a line separator' },
			{ character: '\u2029', separator: 'a paragraph separator' },
		])(
			'wraps comments after a shebang with $separator on pragma insertion',
			async ({ character }) => {
				const input = `#!/usr/bin/env node${character}\n// foo bar baz qux quux corge grault garply\nbar(); // Comment\n`;
				const options = {
					insertPragma: true,
					parser,
					plugins: [pluginTypeScript],
					printWidth: 30,
				};
				const referenceOptions = {
					...options,
					parser: BUILT_IN_PARSER_NAMES[parser],
				};
				const unwrapped =
					'#!/usr/bin/env node\n\n/** @format */\n\n// foo bar baz qux quux corge grault garply\nbar(); // Comment\n';

				const output = await format(input, options);

				await expect(
					format(input, { ...options, tsCommentWrap: 'none' })
				).resolves.toBe(unwrapped);
				await expect(
					format(input, {
						...referenceOptions,
						tsCommentWrap: 'none',
					})
				).resolves.toBe(unwrapped);
				expect(output).toBe(
					'#!/usr/bin/env node\n\n/** @format */\n\n// foo bar baz qux quux corge\n// grault garply\n//\n// Comment\nbar();\n'
				);
				await expect(format(output, options)).resolves.toBe(output);
				await expect(format(input, referenceOptions)).resolves.toBe(
					output
				);
				await expect(format(output, referenceOptions)).resolves.toBe(
					output
				);
			}
		);
	}
});

test.each([
	{
		statement: 'ambient declaration',
		filepath: 'foo.ts',
		parser: 'oxc-ts',
		input: 'declare namespace N {\n\tconst foo:  number;\n}\n',
		token: 'number;',
	},
	{
		statement: '`new.target` expression',
		filepath: 'foo.mjs',
		parser: 'oxc',
		input: 'function foo() {\n\tbar(new.target,  /** @type {T} */ (baz));\n}\n',
		token: 'bar(',
	},
	{
		statement: 'yield expression',
		filepath: 'foo.ts',
		parser: 'oxc-ts',
		input: 'function* foo() {\n\tyield   bar();\n}\n',
		token: 'bar()',
	},
] as const)(
	'formats a selected $statement like the built-in parser',
	async ({ filepath, input, parser, token }) => {
		const rangeStart = input.indexOf(token);
		const options = {
			...OPTION_SETS.config,
			filepath,
			rangeStart,
			rangeEnd: rangeStart + 1,
		};
		const expectedOutput = await format(input, {
			...options,
			parser: BUILT_IN_PARSER_NAMES[parser],
		});

		const output = await format(input, {
			...options,
			parser,
			plugins: [pluginTypeScript],
		});

		expect(output).toBe(expectedOutput);
		expect(output).toBe(input.replace(/ {2,}/, ' '));
	}
);

test('runs the selected printer’s preprocessing before reflowing comments', async () => {
	const preprocess = vi.fn((ast: unknown) => ast);
	const printer = { ...pluginEstree.printers.estree, preprocess };
	const input = '// foo\n// bar\nfoo();\n/* eslint-enable */';
	const output = '// foo bar\nfoo();\n/* eslint-enable */\n';

	await expect(
		format(input, {
			parser: 'babel',
			plugins: [pluginTypeScript, { printers: { estree: printer } }],
		})
	).resolves.toBe(output);
	expect(preprocess).toHaveBeenCalledTimes(1);
});

test('formats a selected declaration after an earlier plugin preprocesses it', async () => {
	const input = 'declare namespace N {\n\tconst foo:  number;\n}\n';
	const rangeStart = input.indexOf('number');
	const priorPlugin: Plugin = {
		parsers: {
			'oxc-ts': {
				...createOxcParser('ts'),
				preprocess: (text) => text.replace('foo', 'bar'),
			},
		},
	};

	const output = await format(input, {
		...OPTION_SETS.config,
		filepath: 'foo.ts',
		parser: 'oxc-ts',
		plugins: [priorPlugin, pluginTypeScript],
		rangeStart,
		rangeEnd: rangeStart + 1,
	});

	expect(output).toBe('declare namespace N {\n\tconst bar: number;\n}\n');
});

test('reports Oxc errors when an earlier parser reparses the whole file', async () => {
	const input = 'declare namespace N {\n\tconst foo:  number;\n}\n';
	const rangeStart = input.indexOf('number');
	const parser = createOxcParser('ts');
	const priorPlugin: Plugin = {
		parsers: {
			'oxc-ts': {
				...parser,
				async parse(text, options) {
					await parser.parse(text, options);
					return parser.parse(
						text.replace('declare', '       '),
						options
					);
				},
			},
		},
	};

	await expect(
		format(input, {
			filepath: 'foo.ts',
			parser: 'oxc-ts',
			plugins: [priorPlugin, pluginTypeScript],
			rangeStart,
			rangeEnd: rangeStart + 1,
		})
	).rejects.toBeInstanceOf(SyntaxError);
});

test('uses the empty string returned by an earlier preprocessor', async () => {
	const priorPlugin: Plugin = {
		parsers: {
			typescript: {
				...typescriptParsers.typescript,
				preprocess: () => '',
			},
		},
	};
	const input = '// Comment\n';
	const parser = 'typescript';

	await expect(
		format(input, { parser, plugins: [priorPlugin] })
	).resolves.toBe('');
	await expect(
		format(input, { parser, plugins: [priorPlugin, pluginTypeScript] })
	).resolves.toBe('');
});

test('formats output from other plugins’ parser hooks', async () => {
	const { astFormat, locEnd, locStart } = pluginTypeScript.parsers['oxc-ts'];
	const testPlugin: Plugin = {
		parsers: {
			'oxc-ts': {
				astFormat,
				locEnd,
				locStart,
				preprocess: async () => {
					await new Promise((resolve) => setTimeout(resolve));
					return '#!/usr/bin/env node\nfoo(  bar  )';
				},
			} as unknown as Parser,
		},
	};

	const emptyPlugin: Plugin = {};

	const options = {
		parser: 'oxc-ts',
		plugins: [testPlugin, emptyPlugin, pluginTypeScript],
	};

	const output = await format(TEST_JAVASCRIPT, options);

	expect(output).toMatchInlineSnapshot(`
		"#!/usr/bin/env node

		foo(bar);
		"
	`);
});

test('formats code blocks in Markdown', async () => {
	const options = {
		parser: 'markdown',
		plugins: [pluginTypeScript],
	};

	const output = await format(
		'- foo\n\n  ```js\n  #!/usr/bin/env node\n  bar(  baz  )\n  ```\n',
		options
	);

	expect(output).toBe(
		'- foo\n\n  ```js\n  #!/usr/bin/env node\n\n  bar(baz);\n  ```\n'
	);
	await expect(format(output, options)).resolves.toBe(output);
});

test('formats comments in code blocks in Markdown', async () => {
	const options = {
		parser: 'markdown',
		plugins: [pluginTypeScript],
		printWidth: 20,
	};

	const output = await format(
		'```js\n// foo bar baz qux quux corge\nfoo();\n```\n',
		options
	);

	expect(output).toBe(
		'```js\n// foo bar baz qux\n// quux corge\nfoo();\n```\n'
	);
	await expect(format(output, options)).resolves.toBe(output);
});

test.each([
	{
		context: 'a Vue `script` block',
		input: '<script>\n// foo bar baz qux quux corge\nfoo();\n</script>\n',
		output: '<script>\n// foo bar baz qux\n// quux corge\nfoo();\n</script>\n',
		parser: 'vue',
	},
	{
		context: 'a Vue `script` block with `lang="ts"`',
		input: '<script lang="ts">\n// foo bar baz qux quux corge\nfoo();\n</script>\n',
		output: '<script lang="ts">\n// foo bar baz qux\n// quux corge\nfoo();\n</script>\n',
		parser: 'vue',
	},
	{
		context: 'a Vue `script` block with `lang="tsx"`',
		input: '<script lang="tsx">\n// foo bar baz qux quux corge\nconst foo = <div />;\n</script>\n',
		output: '<script lang="tsx">\n// foo bar baz qux\n// quux corge\nconst foo = <div />;\n</script>\n',
		parser: 'vue',
	},
	{
		context: 'an HTML `script` element',
		input: '<script>\n// foo bar baz qux quux corge\nfoo();\n</script>\n',
		output: '<script>\n  // foo bar baz qux\n  // quux corge\n  foo();\n</script>\n',
		parser: 'html',
	},
	{
		context: 'MDX exports',
		input: 'export const foo = {\n  // bar baz qux quux corge grault\n  garply: 1,\n};\n\n# Waldo\n',
		output: 'export const foo = {\n  // bar baz qux\n  // quux corge\n  // grault\n  garply: 1,\n};\n\n# Waldo\n',
		parser: 'mdx',
	},
])(
	'formats comments in $context',
	async ({ input, output: expectedOutput, parser }) => {
		const options = {
			parser,
			plugins: [pluginTypeScript],
			printWidth: 20,
		};

		const output = await format(input, options);

		expect(output).toBe(expectedOutput);
		await expect(format(output, options)).resolves.toBe(output);
	}
);

test.each([
	{
		input: 'import foo from "bar"; // baz qux quux\n\n# Corge\n',
		nodeTypes: ['import', 'heading'],
		subject: 'a comment after the first import',
	},
	{
		input: 'export const foo = { bar: 1 }; // baz qux quux\n\n# Corge\n',
		nodeTypes: ['export', 'heading'],
		subject: 'a comment after the first export',
	},
	{
		input: 'import foo from "bar";\nimport baz from "qux"; // quux corge grault\n\n# Garply\n',
		nodeTypes: ['import', 'heading'],
		output: 'import foo from "bar";\n// quux corge grault\nimport baz from "qux";\n\n# Garply\n',
		subject: 'a comment after a later import',
	},
])(
	'keeps an MDX block’s first statement first with $subject',
	async ({ input, nodeTypes, output: expectedOutput = input }) => {
		const options = { parser: 'mdx', plugins: [pluginTypeScript] };

		const output = await format(input, options);

		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(input);
		expect(output).toBe(expectedOutput);
		await expect(format(output, options)).resolves.toBe(output);
		await expect(getMDXNodeTypes(output)).resolves.toStrictEqual(nodeTypes);
	}
);

test.each([
	{ document: 'MDX', language: 'js', parser: 'mdx' },
	{ document: 'MDX', language: 'ts', parser: 'mdx' },
	{ document: 'Markdown', language: 'js', parser: 'markdown' },
])(
	'moves trailing comments in a `$language` code block in $document',
	async ({ language, parser }) => {
		const input = `# Foo\n\n\`\`\`${language}\nimport bar from "baz"; // qux quux corge\n\`\`\`\n`;
		const options = { parser, plugins: [pluginTypeScript] };

		const output = await format(input, options);

		await expect(
			format(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(input);
		expect(output).toBe(
			`# Foo\n\n\`\`\`${language}\n// qux quux corge\nimport bar from "baz";\n\`\`\`\n`
		);
		await expect(format(output, options)).resolves.toBe(output);
	}
);

test.each<{
	commentEdits?: ReadonlyArray<[string, string]>;
	context: string;
	input: string;
	options?: Options;
	output?: string;
	parser: string;
}>([
	{
		context: 'a lone JSX element in a Markdown code block',
		input: '```jsx\n<Comp a={console.log(1)} b={console.log(2)} c={console.log(3)} d={1234567890} /> // oxlint-disable-line no-console\n```\n',
		parser: 'markdown',
	},
	{
		context: 'a lone JSX element in an MDX code block',
		input: '```jsx\n<Comp a={console.log(1)} b={console.log(2)} c={console.log(3)} d={1234567890} /> // oxlint-disable-line no-console\n```\n',
		parser: 'mdx',
	},
	{
		commentEdits: [['with the response\n', 'with\n  // the response\n']],
		context: 'a code block in a Markdown list',
		input: '- Item\n\n  ```ts\n  // Logs the arguments for the request so the next step can compare them with the response\n  console.log(argOne, argTwo, xxxxxxxxxxxx); // oxlint-disable-line no-console\n  ```\n',
		output: '- Item\n\n  ```ts\n  // Logs the arguments for the request so the next step can compare them with\n  // the response\n  console.log(argOne, argTwo, xxxxxxxxxxxx); // oxlint-disable-line no-console\n  ```\n',
		parser: 'markdown',
	},
	{
		context: 'a code block indented four spaces in a Markdown list',
		input: '- Item\n\n    ```ts\n    console.log(argOne, argTwo, argThreeFour); // oxlint-disable-line no-console\n    ```\n',
		options: {
			proseWrap: 'never',
			quoteProps: 'consistent',
			singleQuote: true,
			tabWidth: 4,
			trailingComma: 'es5',
		},
		parser: 'markdown',
	},
	{
		commentEdits: [
			['them with the response\n', 'them\n      // with the response\n'],
		],
		context: 'an HTML `script` element',
		input: '<html>\n  <body>\n    <script>\n      // Logs the arguments for the request so the next step can compare them with the response\n      console.log(argOne, argTwo, xxxxxxxxxxx); // oxlint-disable-line no-console\n    </script>\n  </body>\n</html>\n',
		output: '<html>\n  <body>\n    <script>\n      // Logs the arguments for the request so the next step can compare them\n      // with the response\n      console.log(argOne, argTwo, xxxxxxxxxxx); // oxlint-disable-line no-console\n    </script>\n  </body>\n</html>\n',
		parser: 'html',
	},
	{
		context: 'a tab-indented HTML `script` element',
		input: '<html>\n\t<body>\n\t\t<script>\n\t\t\tconsole.log(argOne, argTwo, argThree, argFour, argFive); // oxlint-disable-line no-console\n\t\t</script>\n\t</body>\n</html>\n',
		options: {
			printWidth: 100,
			quoteProps: 'consistent',
			singleQuote: true,
			tabWidth: 4,
			trailingComma: 'es5',
			useTabs: true,
		},
		parser: 'html',
	},
	{
		context: 'an HTML event handler',
		input: '<div>\n  <button onclick="foo(argOne, argTwo, xxxxxxxxxxxxxxxxxxxxx) // eslint-disable-line no-undef"></button>\n</div>\n',
		output: '<div>\n  <button\n    onclick="\n      foo(argOne, argTwo, xxxxxxxxxxxxxxxxxxxxx) // eslint-disable-line no-undef\n    "\n  ></button>\n</div>\n',
		parser: 'html',
	},
	{
		context: 'a tab-indented HTML event handler',
		input: '<html>\n\t<body>\n\t\t<button onclick="foo(argumentOne, argumentTwo, argumentThree, argumentFour) // eslint-disable-line no-undef"></button>\n\t</body>\n</html>\n',
		options: {
			printWidth: 100,
			quoteProps: 'consistent',
			singleQuote: true,
			tabWidth: 4,
			trailingComma: 'es5',
			useTabs: true,
		},
		output: '<html>\n\t<body>\n\t\t<button\n\t\t\tonclick="\n\t\t\t\tfoo(argumentOne, argumentTwo, argumentThree, argumentFour) // eslint-disable-line no-undef\n\t\t\t"\n\t\t></button>\n\t</body>\n</html>\n',
		parser: 'html',
	},
	{
		commentEdits: [['with the response\n', 'with the\n// response\n']],
		context: 'a Vue `script` block',
		input: '<script>\n// Logs the arguments for the request so the next step can compare them with the response\nconsole.log(argOne, argTwo); // oxlint-disable-line no-console\n</script>\n',
		output: '<script>\n// Logs the arguments for the request so the next step can compare them with the\n// response\nconsole.log(argOne, argTwo); // oxlint-disable-line no-console\n</script>\n',
		parser: 'vue',
	},
	{
		context: 'a native `onclick` handler in a Vue template',
		input: '<template>\n  <div>\n    <button onclick="foo(argumentOne, argumentTwo, argumentThree) // eslint-disable-line no-undef"></button>\n  </div>\n</template>\n',
		output: '<template>\n  <div>\n    <button\n      onclick="\n        foo(argumentOne, argumentTwo, argumentThree) // eslint-disable-line no-undef\n      "\n    ></button>\n  </div>\n</template>\n',
		parser: 'vue',
	},
	{
		context: 'a Vue custom block',
		input: '<docs lang="md">\n- Item\n\n  ```js\n  console.log(argOne, argTwo, xxxxxxxxxxxx); // oxlint-disable-line no-console\n  ```\n</docs>\n',
		parser: 'vue',
	},
	{
		context: 'MDX exports',
		input: 'export const foo = bar(argOne, argTwo); // oxlint-disable-line no-console\n\n# Baz\n',
		parser: 'mdx',
	},
	{
		context: 'an HTML template in JavaScript',
		input: 'const page = html`<div>\n  <script>\n    console.log(argOne, argTwo, xxxxxxxxxxxx); // oxlint-disable-line no-console\n  </script>\n</div>`;\nconsole.log(argOne, argTwo, xxxxxxxxxxxx); // oxlint-disable-line no-console\n',
		parser: 'oxc',
	},
	{
		context: 'a Markdown template in TypeScript',
		input: 'const doc = markdown`\n  - Item\n\n    \\`\\`\\`js\n    console.log(argOne, argTwo, xxxxxxxxxxxx); // oxlint-disable-line no-console\n    \\`\\`\\`\n`;\n',
		output: 'const doc = markdown`\n  - Item\n\n    ~~~js\n    console.log(argOne, argTwo, xxxxxxxxxxxx); // oxlint-disable-line no-console\n    ~~~\n`;\n',
		parser: 'oxc-ts',
	},
	{
		context: 'a TypeScript code block in Markdown',
		input: "```ts\nfoo(); // eslint-disable-line no-undef\nconst key = 'abc'; // gitleaks:allow\nlet a: string = 1; // @ts-expect-error\nswitch (a) {\n  case 1:\n    foo(); // falls through\n  case 2:\n    bar();\n}\n```\n",
		output: '```ts\nfoo(); // eslint-disable-line no-undef\nconst key = "abc"; // gitleaks:allow\nlet a: string = 1; // @ts-expect-error\nswitch (a) {\n  case 1:\n    foo(); // falls through\n  case 2:\n    bar();\n}\n```\n',
		parser: 'markdown',
	},
])(
	'keeps trailing directives as line comments in $context',
	async ({
		commentEdits = [],
		input,
		options: formatOptions,
		output: expectedOutput = input,
		parser,
	}) => {
		const options = {
			...formatOptions,
			parser,
			plugins: [pluginTypeScript],
		};

		const output = await format(input, options);
		const outputWithoutWrapping = await format(input, {
			...options,
			tsCommentWrap: 'none',
		});

		let editedOutput = outputWithoutWrapping;

		for (const [textWithoutWrapping, textWithWrapping] of commentEdits) {
			editedOutput = editedOutput.replace(
				textWithoutWrapping,
				textWithWrapping
			);
		}

		expect(output).toBe(expectedOutput);
		await expect(format(output, options)).resolves.toBe(output);
		expect(editedOutput).toBe(output);
	}
);

test('keeps trailing directives as line comments in standalone TypeScript', async () => {
	const options = { parser: 'oxc-ts', plugins: [pluginTypeScript] };

	const output = await format(
		"foo(); // eslint-disable-line no-undef\nconst key = 'abc'; // gitleaks:allow\nlet a: string = 1; // @ts-expect-error\nswitch (a) {\n  case 1:\n    foo(); // falls through\n  case 2:\n    bar();\n}\n",
		options
	);

	expect(output).toBe(
		'foo(); // eslint-disable-line no-undef\nconst key = "abc"; // gitleaks:allow\nlet a: string = 1; // @ts-expect-error\nswitch (a) {\n  case 1:\n    foo(); // falls through\n  case 2:\n    bar();\n}\n'
	);
	await expect(format(output, options)).resolves.toBe(output);
});

test('preserves invalid JavaScript class modifiers in Markdown code blocks', async () => {
	const input = '```js\n@dec()\nabstract class Foo {}\n```\n';
	const options = { parser: 'markdown', plugins: [pluginTypeScript] };

	await expect(format(input, options)).resolves.toBe(input);
});

test('rejects TypeScript class modifiers in decorated JavaScript classes', async () => {
	const options = { parser: 'oxc', plugins: [pluginTypeScript] };

	await expect(
		format('@dec abstract class Foo {}\n', options)
	).rejects.toBeInstanceOf(SyntaxError);
	await expect(
		format('export @dec declare class Foo {}\n', options)
	).rejects.toBeInstanceOf(SyntaxError);
	await expect(
		format('const foo = @dec() /* why */ abstract class {};\n', options)
	).rejects.toBeInstanceOf(SyntaxError);
	await expect(format('@dec class Foo {}\n', options)).resolves.toBe(
		'@dec\nclass Foo {}\n'
	);
	await expect(
		format('class Foo { abstract = "@foo"; }\n', options)
	).resolves.toBe('class Foo {\n  abstract = "@foo";\n}\n');
	await expect(
		format('@dec abstract class Foo {}\n', { ...options, parser: 'oxc-ts' })
	).resolves.toBe('@dec\nabstract class Foo {}\n');
});

test('keeps a trailing comment beside the second docblock after merging a pragma', async () => {
	const input = `/**
 * Existing docblock.
 */
/** Short doc */ // trailing comment
const foo = 2;
`;
	const options = {
		insertPragma: true,
		parser: 'oxc-ts',
		plugins: [pluginTypeScript],
	};
	const referenceOptions = { ...options, parser: 'typescript' };
	const merged = `/**
 * Existing docblock.
 *
 * @format
 */

/** Short doc */ // trailing comment
const foo = 2;
`;

	const output = await format(input, options);

	await expect(
		format(input, { ...options, tsCommentWrap: 'none' })
	).resolves.toBe(merged);
	await expect(
		format(merged, { ...options, tsCommentWrap: 'none' })
	).resolves.toBe(merged);
	expect(output).toBe(merged);
	await expect(format(output, options)).resolves.toBe(output);
	await expect(format(input, referenceOptions)).resolves.toBe(output);
	await expect(format(output, referenceOptions)).resolves.toBe(output);
});
