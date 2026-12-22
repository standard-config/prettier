/**
 * Compares output from the same parser with comment wrapping on and off.
 * Reports changes to code layout and checks whether formatting stabilizes by
 * the second pass.
 */
import type { ParserOptions } from 'prettier';
import type { ParserName } from '../src/types/index.d.ts';
import { readFileSync } from 'node:fs';
import { format } from 'prettier';
import * as plugin from '../src/index.ts';

const [name, width, ...files] = process.argv.slice(2);

if (
	!name ||
	!Object.hasOwn(plugin.parsers, name) ||
	!Number.isSafeInteger(Number(width)) ||
	Number(width) < 1 ||
	files.length === 0
) {
	throw new Error(
		'[standard-config] Expected a supported parser, a positive integer print width, and at least one file'
	);
}

const parser = name as ParserName;

const options = {
	parser,
	plugins: [plugin],
	printWidth: Number(width),
	useTabs: true,
	tabWidth: 4,
};

const counts = {
	delayed: 0,
	differences: 0,
	errors: 0,
	native: 0,
	skipped: 0,
	unstable: 0,
};

const disabled = { ...options, tsCommentWrap: 'none' as const };

for (const file of files) {
	const input = readFileSync(file, 'utf8');
	let reference: string;

	try {
		reference = await format(input, disabled);
	} catch {
		counts.skipped++;
		continue;
	}

	for (const tsCommentWrap of ['all', 'full-line'] as const) {
		try {
			const settings = { ...options, tsCommentWrap };
			const first = await format(input, settings);

			if (
				first !== reference &&
				(await codeLines(first)) !== (await codeLines(reference))
			) {
				process.stdout.write(
					`Code layout ${file} (${tsCommentWrap})\n`
				);
				counts.differences++;
			}

			const second = await format(first, settings);

			if (first === second) {
				continue;
			}

			const third = await format(second, settings);

			if (second === third) {
				continue;
			}

			if (
				first === reference &&
				second === (await format(reference, disabled))
			) {
				const nativeThird = await format(second, disabled);

				if (nativeThird === third) {
					counts.native++;
					continue;
				}

				// Prettier’s second pass can make a trailing comment eligible
				// to move on the third. Report these cases separately.
				if (
					tsCommentWrap === 'all' &&
					nativeThird === second &&
					(await codeLines(third)) ===
						(await codeLines(nativeThird)) &&
					third === (await format(third, settings))
				) {
					process.stdout.write(
						`Delayed edit ${file} (${tsCommentWrap})\n`
					);
					counts.delayed++;
					continue;
				}
			}

			process.stdout.write(
				`Changed on pass three ${file} (${tsCommentWrap})\n`
			);
			counts.unstable++;
		} catch (error) {
			process.stderr.write(
				`[standard-config] Failed to compare comment wrapping in ${file} (${tsCommentWrap}):\n\n${String(error)}\n`
			);
			counts.errors++;
		}
	}
}

process.stdout.write(
	`${JSON.stringify({ parser, files: files.length, ...counts })}\n`
);

if (
	counts.unstable ||
	counts.differences ||
	counts.errors ||
	counts.skipped === files.length
) {
	process.exitCode = 1;
}

/**
 * Returns the code left after removing parser-identified comments, blank lines,
 * and trailing whitespace. Keeps indentation for layout comparisons.
 */
async function codeLines(text: string): Promise<string> {
	const { locEnd, locStart, parse } = plugin.parsers[parser];
	const ast = (await parse(text, {
		...options,
		originalText: text,
		plugins: [],
	} as unknown as ParserOptions)) as { comments: unknown[] };
	const parts: string[] = [];
	let start = 0;

	for (const comment of ast.comments) {
		parts.push(text.slice(start, locStart(comment)));
		start = locEnd(comment);
	}

	parts.push(text.slice(start));
	return parts
		.join('')
		.split('\n')
		.map((line) => line.trimEnd())
		.filter(Boolean)
		.join('\n');
}
