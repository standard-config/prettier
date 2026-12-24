import { format, formatWithCursor } from 'prettier';
import { describe, expect, test } from 'vite-plus/test';
import { defineConfig } from '../../prettier/src/index.ts';

describe.each([
	['JavaScript', 'oxc', 'babel'],
	['TypeScript', 'oxc-ts', 'typescript'],
	['Shell', 'sh', 'sh'],
] as const)('%s', (_, parser, reference) => {
	test.each(['all', 'full-line'] as const)(
		'keeps Vim and Emacs modelines as written in `%s` mode',
		async (mode) => {
			const shell = parser === 'sh';
			const marker = shell ? '#' : '//';
			const code = shell ? 'echo foo' : 'foo();';
			const prose =
				'These notes explain the values used later in the script.';
			const wrapped = `${marker} These notes explain the values used\n${marker} later in the script.\n`;
			const vim = `${marker} vim: set tabstop=4 shiftwidth=2 expandtab:\n`;
			const emacs = shell
				? '# -*- mode: sh; sh-basic-offset: 2 -*-'
				: '// -*- mode: js; indent-tabs-mode: nil -*-';
			const input = `${marker} ${prose}\n${vim}${marker} ${prose}\n${code} ${emacs}\n\n${code} ${marker} Comment\n`;
			const trailing =
				mode === 'all'
					? `${marker} Comment\n${code}\n`
					: `${code} ${marker} Comment\n`;
			const expectedOutput = `${wrapped}${vim}${wrapped}${code} ${emacs}\n\n${trailing}`;
			const options = {
				...defineConfig(),
				parser,
				printWidth: 38,
				shCommentWrap: mode,
				tsCommentWrap: mode,
				useTabs: false,
			};
			const wrapOff = {
				...options,
				shCommentWrap: 'none',
				tsCommentWrap: 'none',
			} as const;
			const paired = { ...options, parser: reference };

			const output = await format(input, options);

			await expect(format(input, wrapOff)).resolves.toBe(input);
			await expect(
				format(input, { ...wrapOff, parser: reference })
			).resolves.toBe(input);
			expect(output).toBe(expectedOutput);
			await expect(format(output, options)).resolves.toBe(output);
			await expect(format(input, paired)).resolves.toBe(output);
			await expect(format(output, paired)).resolves.toBe(output);
		}
	);

	test('preserves comments with Vim modeline prefixes while wrapping nearby prose', async () => {
		const shell = parser === 'sh';
		const marker = shell ? '#' : '//';
		const code = shell ? 'echo foo' : 'foo();';
		const modelines = `${marker} Notes about vim>:
${marker} ts=4

${marker} Notes about Vim:
${marker} settings follow

${code} ${marker} Vim>-: setlocal ts=4

${code} ${marker} vim>:

`;
		const input = `${modelines}${marker} These notes explain the values used later in the script.
${code}
`;
		const expectedOutput = `${modelines}${marker} These notes explain the values used
${marker} later in the script.
${code}
`;
		const options = {
			...defineConfig(),
			parser,
			printWidth: 38,
			useTabs: false,
		};
		const wrapOff = {
			...options,
			shCommentWrap: 'none',
			tsCommentWrap: 'none',
		} as const;
		const paired = { ...options, parser: reference };

		const output = await format(input, options);

		await expect(format(input, wrapOff)).resolves.toBe(input);
		await expect(
			format(input, { ...wrapOff, parser: reference })
		).resolves.toBe(input);
		expect(output).toBe(expectedOutput);
		await expect(format(output, options)).resolves.toBe(output);
		await expect(format(input, paired)).resolves.toBe(output);
		await expect(format(output, paired)).resolves.toBe(output);
	});

	test('wraps comments around a modeline in literal text', async () => {
		const shell = parser === 'sh';
		const marker = shell ? '#' : '//';
		const literal = shell
			? 'cat << EOF\n vim: set ts=4:\nEOF\n'
			: 'const foo = `\n vim: set ts=4:\n`;\n';
		const input = `${marker} These notes explain the values used later in the script.\n${literal}`;
		const expectedOutput = `${marker} These notes explain the values used\n${marker} later in the script.\n${literal}`;
		const options = { ...defineConfig(), parser, printWidth: 38 };
		const paired = { ...options, parser: reference };
		const wrapOff = {
			...options,
			shCommentWrap: 'none',
			tsCommentWrap: 'none',
		} as const;

		const output = await format(input, options);

		await expect(format(input, wrapOff)).resolves.toBe(input);
		await expect(
			format(input, { ...wrapOff, parser: reference })
		).resolves.toBe(input);
		expect(output).toBe(expectedOutput);
		await expect(format(output, options)).resolves.toBe(output);
		await expect(format(input, paired)).resolves.toBe(output);
		await expect(format(output, paired)).resolves.toBe(output);
	});

	test('separates the shebang from an editor modeline', async () => {
		const shell = parser === 'sh';
		const shebang = shell ? '#!/bin/sh\n' : '#!/usr/bin/env node\n';
		const rest = shell
			? '# -*- mode: sh; sh-basic-offset: 2 -*-\necho foo\n'
			: '// -*- mode: js; indent-tabs-mode: nil -*-\nfoo();\n';
		const input = shebang + rest;
		const expectedOutput = `${shebang}\n${rest}`;
		const options = { ...defineConfig(), parser, printWidth: 38 };
		const paired = { ...options, parser: reference };

		const output = await format(input, options);

		expect(output).toBe(expectedOutput);
		await expect(format(output, options)).resolves.toBe(output);
		await expect(format(input, paired)).resolves.toBe(output);
		await expect(format(output, paired)).resolves.toBe(output);
	});

	if (parser !== 'sh') {
		test('preserves the cursor while separating a shebang', async () => {
			const shebang = '#!/usr/bin/env node\n';
			const input = `${shebang}foo();\nfoo();\n// Comment\n${'\n'.repeat(8)}foo();\n`;
			const cursorOffset = input.lastIndexOf('foo') + 1;
			const options = {
				...defineConfig(),
				cursorOffset,
				parser,
				tsCommentWrap: 'none',
			} as const;
			const nativeOutput = await format(input, { parser: reference });
			const expectedOutput = nativeOutput.replace(
				shebang,
				`${shebang}\n`
			);
			const expectedResult = {
				cursorOffset: expectedOutput.lastIndexOf('foo') + 1,
				formatted: expectedOutput,
			};

			const result = await formatWithCursor(input, options);

			expect(result).toMatchObject(expectedResult);
			await expect(
				formatWithCursor(input, { ...options, parser: reference })
			).resolves.toMatchObject(expectedResult);
		});
	}
});
