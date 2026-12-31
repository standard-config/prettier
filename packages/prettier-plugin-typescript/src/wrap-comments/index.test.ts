import type { Options } from 'prettier';
import { format, formatWithCursor } from 'prettier';
import { parsers } from 'prettier/plugins/typescript';
import { expect, test, vi } from 'vite-plus/test';
import * as plugin from '../index.ts';

async function wrap(text: string, options: Options = {}): Promise<string> {
	return format(text, {
		parser: 'babel',
		plugins: [plugin],
		printWidth: 14,
		...options,
	});
}

async function wrapAndCheckStability(
	input: string,
	options?: Options
): Promise<string> {
	const output = await wrap(input, options);

	await expect(wrap(output, options)).resolves.toBe(output);

	return output;
}

test('leaves text without comments unchanged', async () => {
	await expect(wrap('foo();\n')).resolves.toBe('foo();\n');
});

test.each(['oxc', 'oxc-ts'] as const)(
	'skips an extra formatting pass for URLs but moves trailing comments with `%s`',
	async (parser) => {
		using parse = vi.spyOn(plugin.parsers[parser], 'parse');
		const options = { parser, printWidth: 80 };
		const call = 'fetch("https://example.com");';
		const input = `${call}\n`;

		await expect(wrap(input, options)).resolves.toBe(input);
		expect(parse).toHaveBeenCalledTimes(1);

		parse.mockClear();

		await expect(
			wrap(`/** Load the cache. */\n${input}`, options)
		).resolves.toBe(`/**\n * Load the cache.\n */\n${input}`);
		expect(parse).toHaveBeenCalledTimes(1);

		await expect(
			wrapAndCheckStability(`${call}// Refresh the cache.\n`, options)
		).resolves.toBe(`// Refresh the cache.\n${call}\n`);
	}
);

test.each(['oxc', 'oxc-ts'] as const)(
	'reports syntax errors during the main `%s` parse when a string contains a URL',
	async (parser) => {
		using parse = vi.spyOn(plugin.parsers[parser], 'parse');
		const input = 'fetch("https://example.com");\nconst next = {';

		await expect(wrap(input, { parser })).rejects.toBeInstanceOf(
			SyntaxError
		);
		expect(parse).toHaveBeenCalledTimes(1);
	}
);

test('moves a trailing comment attached directly to a Flow declaration', async () => {
	const input =
		'/* @flow */\nopaque type Token = string;// Keep tokens distinct.\n';
	const options = { parser: 'oxc', printWidth: 80 };
	const output =
		'/* @flow */\n// Keep tokens distinct.\nopaque type Token = string;\n';

	await expect(
		wrap(input, { ...options, tsCommentWrap: 'none' })
	).resolves.toBe(
		'/* @flow */\nopaque type Token = string; // Keep tokens distinct.\n'
	);
	await expect(wrapAndCheckStability(input, options)).resolves.toBe(output);
	await expect(
		wrapAndCheckStability(input, { ...options, parser: 'babel' })
	).resolves.toBe(output);
});

test('uses the earlier parser to find a comment that looks like JSX text', async () => {
	const options = {
		filepath: 'value.ts',
		parser: 'oxc',
		plugins: [{ parsers: { oxc: parsers.typescript } }, plugin],
		printWidth: 80,
	};
	const input = 'const item = <Item>value;// Keep </Item> here.\n';

	await expect(wrapAndCheckStability(input, options)).resolves.toBe(
		'// Keep </Item> here.\nconst item = <Item>value;\n'
	);
});

test('wraps comment groups at their printed indentation', async () => {
	const input = 'function foo() {\n// bar baz qux\n// quux\ncorge();\n}\n';

	await expect(wrapAndCheckStability(input)).resolves.toBe(
		'function foo() {\n  // bar baz\n  // qux quux\n  corge();\n}\n'
	);
});

test('counts tabs as `tabWidth` columns', async () => {
	await expect(
		wrapAndCheckStability('{\n// foo bar baz\n}\n', {
			tabWidth: 4,
			useTabs: true,
		})
	).resolves.toBe('{\n\t// foo bar\n\t// baz\n}\n');
});

test('separates comment groups at empty lines and code', async () => {
	const input = '// foo\n\n// bar\nbaz();\n// qux\n';

	await expect(wrap(input)).resolves.toBe(input);
});

test('turns directives into block comments', async () => {
	await expect(
		wrapAndCheckStability(
			'// foo\n//\n// @ts-expect-error\n//\n// bar\nbaz();\n'
		)
	).resolves.toBe('// foo\n/* @ts-expect-error */\n//\n// bar\nbaz();\n');
	await expect(
		wrapAndCheckStability('// @ts-expect-error foo,\n// bar\nbaz();\n', {
			printWidth: 80,
		})
	).resolves.toBe('/* @ts-expect-error foo, */\n// bar\nbaz();\n');
});

test('keeps a fall-through marker before a `case`', async () => {
	await expect(
		wrapAndCheckStability(
			'switch (foo) {\ncase 1:\n// bar\n// falls through\ncase 2:\n}\n',
			{
				printWidth: 80,
			}
		)
	).resolves.toBe(
		'switch (foo) {\n  case 1:\n  // bar\n  // falls through\n  case 2:\n}\n'
	);
	await expect(
		wrapAndCheckStability(
			'switch (foo) {\ncase 1:\n// bar fall\n// through\ncase 2:\n}\n',
			{
				printWidth: 80,
			}
		)
	).resolves.toBe(
		'switch (foo) {\n  case 1:\n  // bar fall through\n  case 2:\n}\n'
	);
});

test('keeps fall-through comments at the end of a `case` block apart', async () => {
	await expect(
		wrapAndCheckStability(
			'switch (foo) {\ncase 1: {\nbar();\n// baz qux quux corge\n// falls through\n}\ndefault:\n}\n',
			{ printWidth: 40 }
		)
	).resolves.toBe(
		'switch (foo) {\n  case 1: {\n    bar();\n    // baz qux quux corge\n    // falls through\n  }\n  default:\n}\n'
	);
});

test('treats fall-through comments elsewhere as text', async () => {
	const input =
		'switch (foo) {\n  case 1:\n  // bar falls through\n  // baz qux quux\n  default:\n}\n';

	await expect(wrap(input, { printWidth: 24 })).resolves.toBe(input);
	await expect(
		wrapAndCheckStability('// foo\n// falls through\nbar();\n', {
			printWidth: 80,
		})
	).resolves.toBe('// foo falls through\nbar();\n');

	const inputBeforeObjectKey =
		'const foo = {\n  // bar falls through\n  default: 1,\n};\n';

	await expect(wrap(inputBeforeObjectKey, { printWidth: 80 })).resolves.toBe(
		inputBeforeObjectKey
	);
});

test('keeps directives after a TypeScript suppression as line comments', async () => {
	const output = await wrap(
		'// @ts-expect-error\n// eslint-disable-next-line no-console\nfoo();\n',
		{ printWidth: 80 }
	);

	expect(output).toBe(
		'/* @ts-expect-error */\n// eslint-disable-next-line no-console\nfoo();\n'
	);
	await expect(wrap(output, { printWidth: 80 })).resolves.toBe(output);

	const inputAfterEmptyLine =
		'// @ts-ignore\n\n// foo\n// prettier-ignore\nbar();\n';
	const inputAfterBlockComment = '/* baz */\n// prettier-ignore\nqux();\n';
	const inputAfterTrailingSuppression =
		'foo(); // @ts-expect-error\n// prettier-ignore\nbar();\n';
	const inputAfterTrailingBlockSuppression =
		'foo(); /* @ts-ignore */\n// prettier-ignore\nbar();\n';
	const inputAfterBlockSuppression =
		'/*\n * @ts-expect-error */\n// prettier-ignore\nfoo();\n';

	await expect(
		wrapAndCheckStability(inputAfterEmptyLine, { printWidth: 80 })
	).resolves.toBe('/* @ts-ignore */\n\n// foo\n// prettier-ignore\nbar();\n');
	await expect(
		wrapAndCheckStability(inputAfterBlockComment, { printWidth: 80 })
	).resolves.toBe('/* baz */\n/* prettier-ignore */\nqux();\n');
	await expect(
		wrap(inputAfterTrailingSuppression, { printWidth: 80 })
	).resolves.toBe('foo(); // @ts-expect-error\n// prettier-ignore\nbar();\n');
	await expect(
		wrap(inputAfterBlockSuppression, { printWidth: 80 })
	).resolves.toBe(inputAfterBlockSuppression);
	await expect(
		wrap(inputAfterTrailingBlockSuppression, { printWidth: 80 })
	).resolves.toBe(inputAfterTrailingBlockSuppression);
	await expect(
		wrapAndCheckStability('\n// prettier-ignore\nfoo();\n', {
			printWidth: 80,
		})
	).resolves.toBe('/* prettier-ignore */\nfoo();\n');
});

test('preserves covered configuration comments and triple-slash configuration openers', async () => {
	await expect(
		wrapAndCheckStability(
			'// @ts-expect-error\n// foo\n// global bar\nbaz();\n',
			{
				printWidth: 80,
			}
		)
	).resolves.toBe('/* @ts-expect-error */\n// foo\n// global bar\nbaz();\n');
	await expect(
		wrapAndCheckStability(
			'// @ts-expect-error\n// global foo\n// bar\nbaz();\n',
			{
				printWidth: 80,
			}
		)
	).resolves.toBe('/* @ts-expect-error */\n// global foo\n// bar\nbaz();\n');
	await expect(
		wrapAndCheckStability('/// foo\n/// global bar\nbaz();\n', {
			printWidth: 80,
		})
	).resolves.toBe('// foo\n/// global bar\nbaz();\n');

	const output = await wrap('/// global foo\n/// bar\nbaz();\n', {
		printWidth: 80,
	});

	expect(output).toBe('/// global foo\n// bar\nbaz();\n');
	await expect(wrap(output, { printWidth: 80 })).resolves.toBe(output);
});

test('leaves directive placement in a numeric array to Prettier', async () => {
	await expect(
		wrapAndCheckStability('const foo = [ // @ts-expect-error\n1,\n];\n', {
			printWidth: 80,
		})
	).resolves.toBe('const foo = [\n  // @ts-expect-error\n  1,\n];\n');
});

test('keeps directives that Prettier would print within a line as line comments', async () => {
	const input = 'const foo = {\n  // eslint-disable-next-line\n};\n';
	const inputWithRangeDirective = 'const foo = {\n  // eslint-disable\n};\n';
	const inputInTernary =
		'foo = bar\n// eslint-disable-next-line\n? baz\n: qux;\n';

	await expect(wrap(input, { printWidth: 80 })).resolves.toBe(input);
	await expect(
		wrap(inputWithRangeDirective, { printWidth: 80 })
	).resolves.toBe(inputWithRangeDirective);
	await expect(
		wrapAndCheckStability(inputInTernary, {
			printWidth: 80,
			tsCommentWrap: 'full-line',
		})
	).resolves.toBe(
		'foo = bar\n  ? // eslint-disable-next-line\n    baz\n  : qux;\n'
	);
});

test('moves a trailing comment one pass after Prettier collapses a call', async () => {
	const input = 'foo(a,\n  b); // c\n';
	const options = { printWidth: 80 };

	const first = await wrap(input, options);

	expect(first).toBe('foo(a, b); // c\n');

	const second = await wrap(first, options);

	expect(second).toBe('// c\nfoo(a, b);\n');
	await expect(wrap(second, options)).resolves.toBe(second);
	await expect(
		wrapAndCheckStability(input, { ...options, tsCommentWrap: 'full-line' })
	).resolves.toBe(first);
	await expect(
		wrapAndCheckStability(input, { ...options, tsCommentWrap: 'none' })
	).resolves.toBe(first);
});

test('turns directives that ESLint only reads from block comments into block comments', async () => {
	const input = '// eslint-disable no-console\n// foo\nbar();\n';
	const inputWithConfiguration =
		'// eslint-env node\n// global foo\n// bar\nbaz();\n';

	await expect(
		wrapAndCheckStability(input, { printWidth: 80 })
	).resolves.toBe('/* eslint-disable no-console */\n// foo\nbar();\n');
	await expect(
		wrapAndCheckStability(inputWithConfiguration, { printWidth: 80 })
	).resolves.toBe(
		'/* eslint-env node */\n/* global foo */\n// bar\nbaz();\n'
	);
	await expect(
		wrapAndCheckStability("// eslint 'no-console': off\nfoo();\n", {
			printWidth: 80,
		})
	).resolves.toBe("/* eslint 'no-console': off */\nfoo();\n");
	await expect(
		wrapAndCheckStability(
			"// eslint quotes: ['error', '[{']\n// bar\nbaz();\n",
			{
				printWidth: 80,
			}
		)
	).resolves.toBe("/* eslint quotes: ['error', '[{'] */\n// bar\nbaz();\n");
	await expect(
		wrapAndCheckStability(
			'// eslint quotes: ["error", "[{", { avoidEscape: true }]\n// bar\nbaz();\n',
			{ printWidth: 80 }
		)
	).resolves.toBe(
		'/* eslint quotes: ["error", "[{", { avoidEscape: true }] */\n// bar\nbaz();\n'
	);
	await expect(
		wrapAndCheckStability(
			'// eslint-disable no-console -- foo,\n// bar\nconsole.log(baz);\n',
			{ printWidth: 80 }
		)
	).resolves.toBe(
		'/* eslint-disable no-console -- foo, */\n// bar\nconsole.log(baz);\n'
	);
	await expect(
		wrapAndCheckStability(
			'// eslint-disable no-console, -- foo\n// bar\nconsole.log(baz);\n',
			{ printWidth: 80 }
		)
	).resolves.toBe(
		'/* eslint-disable no-console, -- foo */\n// bar\nconsole.log(baz);\n'
	);
	await expect(
		wrapAndCheckStability(
			"// eslint-disable no-console -- see [the logger's docs]\n// bar\nconsole.log(baz);\n",
			{ printWidth: 80 }
		)
	).resolves.toBe(
		"/* eslint-disable no-console -- see [the logger's docs] */\n// bar\nconsole.log(baz);\n"
	);
	await expect(
		wrapAndCheckStability(
			'// eslint-disable no-console,\nconsole.log(foo);\n',
			{
				printWidth: 80,
			}
		)
	).resolves.toBe('/* eslint-disable no-console, */\nconsole.log(foo);\n');
});

test('formats the comments below single-line directives that end with a comma', async () => {
	await expect(
		wrapAndCheckStability(
			'foo(); // eslint-disable-line bar,\n// baz\n// qux\nquux();\n',
			{
				printWidth: 80,
			}
		)
	).resolves.toBe(
		'foo(); // eslint-disable-line bar,\n// baz qux\nquux();\n'
	);
});

test('keeps unfinished rule settings as written', async () => {
	const input = '// eslint\n// no-console: off\nfoo();\n';
	const inputWithColon = '// eslint no-console:\n// off\nfoo();\n';

	await expect(wrap(input, { printWidth: 80 })).resolves.toBe(input);
	await expect(wrap(inputWithColon, { printWidth: 80 })).resolves.toBe(
		inputWithColon
	);
});

test('reflows prose that starts with `eslint`', async () => {
	await expect(
		wrapAndCheckStability(
			'// eslint complains about this,\n// so foo\nbar();\n',
			{
				printWidth: 80,
			}
		)
	).resolves.toBe('// eslint complains about this, so foo\nbar();\n');
	await expect(
		wrapAndCheckStability('// foo\n// eslint bar\nbaz();\n', {
			printWidth: 80,
		})
	).resolves.toBe('// foo eslint bar\nbaz();\n');
});

test.each(['@ts-check', '@ts-nocheck'])(
	'avoids creating `%s` at a line break',
	async (directive) => {
		const input = `// This module predates the strict settings ${directive} was removed from.\n`;

		const options = { printWidth: 45 };
		const output = await wrap(input, options);

		await expect(
			wrap(input, { ...options, tsCommentWrap: 'none' })
		).resolves.toBe(input);
		expect(output).toBe(
			`// This module predates the strict\n// settings ${directive} was removed from.\n`
		);
		await expect(wrap(output, options)).resolves.toBe(output);
	}
);

test('keeps lines from joining into a directive', async () => {
	const input = '// c8\n// ignore next\nfoo();\n';

	await expect(wrap(input, { printWidth: 80 })).resolves.toBe(input);
});

test('keeps directives in code fences as written', async () => {
	const input =
		'switch (foo) {\n  case 1:\n  // ```js\n  // eslint-disable-next-line\n  // bar  baz\n  // falls through\n  // ```\n  case 2:\n}\n';

	await expect(wrap(input, { printWidth: 80 })).resolves.toBe(input);

	const inputInUnclosedFence =
		'switch (foo) {\n  case 1:\n  // ```\n  // bar  baz\n  // falls through\n  case 2:\n}\n';

	await expect(wrap(inputInUnclosedFence, { printWidth: 80 })).resolves.toBe(
		inputInUnclosedFence
	);
});

test('keeps directives after more than two slashes as written', async () => {
	const input = '//// @ts-expect-error\nfoo();\n';

	await expect(wrap(input, { printWidth: 80 })).resolves.toBe(input);
});

test('keeps an empty line after a directive that covers the next line', async () => {
	const inputAfterSuppression =
		'// @ts-expect-error\n// eslint-disable-next-line no-console\n//\nfoo();\n';
	const inputWithBlockEnd =
		'// eslint-disable-next-line no-console -- bar */\n//\nfoo();\n';

	await expect(
		wrapAndCheckStability(
			'// eslint-disable-next-line no-console\n//\nfoo();\n',
			{
				printWidth: 80,
			}
		)
	).resolves.toBe('/* eslint-disable-next-line no-console */\n//\nfoo();\n');
	await expect(
		wrapAndCheckStability('// v8  ignore next\n//\nfoo();\n', {
			printWidth: 80,
		})
	).resolves.toBe('/* v8  ignore next */\n//\nfoo();\n');
	await expect(
		wrapAndCheckStability(inputAfterSuppression, { printWidth: 80 })
	).resolves.toBe(
		'/* @ts-expect-error */\n// eslint-disable-next-line no-console\n//\nfoo();\n'
	);
	await expect(wrap(inputWithBlockEnd, { printWidth: 80 })).resolves.toBe(
		inputWithBlockEnd
	);
});

test('keeps the line below a directive that covers it as written', async () => {
	const input =
		'// cspell:disable-next-line\n// foo bar baz qux\n// quux\ncorge();\n';
	const inputBelowBlockComment =
		'/* cspell:disable-next-line */\n// foo bar baz qux\n// quux\ncorge();\n';
	const inputWithEmptyLine =
		'// cspell:disable-next-line\n//\n// foo bar\n// baz\nqux();\n';
	const inputBelowIgnoreMarker =
		'/* prettier-ignore */\n// foo bar\n// baz\nqux();\n';

	await expect(wrap(input)).resolves.toBe(input);
	await expect(wrap(inputBelowBlockComment)).resolves.toBe(
		inputBelowBlockComment
	);
	await expect(wrap(inputWithEmptyLine)).resolves.toBe(
		'// cspell:disable-next-line\n//\n// foo bar\n// baz\nqux();\n'
	);
	await expect(
		wrap('// prettier-ignore\n// foo bar\n// baz\nqux();\n')
	).resolves.toBe(inputBelowIgnoreMarker);
	await expect(wrap(inputBelowIgnoreMarker)).resolves.toBe(
		inputBelowIgnoreMarker
	);
});

test('converts a JSX runtime directive to a block comment', async () => {
	const input = '// @jsxRuntime automatic\nfoo();\n';
	const output = await wrap(input);

	await expect(wrap(input, { tsCommentWrap: 'none' })).resolves.toBe(input);
	expect(output).toBe('/* @jsxRuntime automatic */\nfoo();\n');
	await expect(wrap(output)).resolves.toBe(output);
});

test('keeps directives with a suppression or modeline as line comments', async () => {
	const inputWithSuppression = '// @ts-ignore -- nosemgrep\nfoo();\n';
	const inputWithModeline = '// @ts-ignore -- vim: set ts=4:\nfoo();\n';
	const options = { printWidth: 80 };

	await expect(wrap(inputWithSuppression, options)).resolves.toBe(
		inputWithSuppression
	);
	await expect(wrap(inputWithModeline, options)).resolves.toBe(
		inputWithModeline
	);
});

test('keeps directives that would end a block comment early', async () => {
	await expect(
		wrap('// foo\n// eslint-disable-next-line -- bar */\nbaz();\n')
	).resolves.toBe('// foo\n// eslint-disable-next-line -- bar */\nbaz();\n');
});

test('keeps groups with legal comments as written', async () => {
	const input = '// foo   bar\n//! baz\nqux();\n';
	const inputWithDirective = '//! foo\n// @ts-expect-error\nbar();\n';

	await expect(wrap(input)).resolves.toBe(input);
	await expect(wrap(inputWithDirective)).resolves.toBe(inputWithDirective);
});

test('keeps one empty comment line for a group without text', async () => {
	await expect(
		wrapAndCheckStability('foo();\n//\n//\nbar();\n')
	).resolves.toBe('foo();\n//\nbar();\n');
});

test('separates moved comments from the `//` comments above them', async () => {
	await expect(
		wrapAndCheckStability('// foo\nbar(); // baz\n')
	).resolves.toBe('// foo\n//\n// baz\nbar();\n');
	await expect(
		wrapAndCheckStability('if (foo) { // bar\nbaz(); // qux\n}\n')
	).resolves.toBe('if (foo) {\n  // bar\n  //\n  // qux\n  baz();\n}\n');
	await expect(
		wrapAndCheckStability('//#region\n//\nfoo(); // bar\n')
	).resolves.toBe('//#region\n//\n// bar\nfoo();\n');
});

test('joins moved comments with the empty comment lines above them', async () => {
	await expect(wrapAndCheckStability('//\nfoo(); // bar\n')).resolves.toBe(
		'// bar\nfoo();\n'
	);
	await expect(
		wrapAndCheckStability('// @jsx h\nfoo(); // bar\n')
	).resolves.toBe('/* @jsx h */\n// bar\nfoo();\n');
	await expect(
		wrapAndCheckStability('// @jsx h\n//\nfoo(); // bar\n')
	).resolves.toBe('/* @jsx h */\n// bar\nfoo();\n');
});

test('moves the cursor along with a reflowed comment', async () => {
	const input = '// foo\n// ba|r\nbaz();\n';
	const text = input.replace('|', '');
	const { cursorOffset, formatted } = await formatWithCursor(text, {
		parser: 'babel',
		plugins: [plugin],
		cursorOffset: input.indexOf('|'),
	});

	expect(formatted.slice(cursorOffset)).toBe('r\nbaz();\n');
});

test('formats block comments on lines of their own', async () => {
	await expect(
		wrapAndCheckStability('/** foo bar baz qux */\nquux();\n')
	).resolves.toBe('/**\n * foo bar baz\n * qux\n */\nquux();\n');
});

test('keeps block comments that stay as written', async () => {
	const input = '/* foo   bar */\nbaz();\n';

	await expect(wrap(input)).resolves.toBe(input);
});
