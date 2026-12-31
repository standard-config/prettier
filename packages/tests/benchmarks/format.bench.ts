import type { Bench } from 'vite-plus/test';
import * as currentBuild from '@standard-config/prettier';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { format } from 'prettier';
import { assert, test } from 'vite-plus/test';

const baselinePath = process.env.BENCHMARK_BASELINE;

const baselineURL =
	baselinePath === undefined ? undefined : pathToFileURL(baselinePath).href;

const baseline: typeof currentBuild | undefined =
	baselineURL === undefined
		? undefined
		: await import(/* @vite-ignore */ baselineURL);

const COLD_FORMAT = `
import { readFileSync } from 'node:fs';
import { format } from 'prettier';
const { defineConfig } = await import(process.argv[1]);
const input = readFileSync(0, 'utf8');
process.stdout.write(await format(input, { ...defineConfig(), parser: process.argv[2] }));
`;

const currentURL = import.meta.resolve('@standard-config/prettier');

function firstFormat(build: string, parser: string, input: string): string {
	return execFileSync(
		process.execPath,
		['--input-type=module', '--eval', COLD_FORMAT, build, parser],
		{ encoding: 'utf8', input }
	);
}

function readFixture(name: string): string {
	return readFileSync(
		new URL(`fixtures/${name}`, import.meta.url),
		'utf8'
	).replaceAll('\r\n', '\n');
}

function loadFixture(name: string, parser: string) {
	return {
		input: readFixture(name),
		output: readFixture(name.replace('.', '.formatted.')),
		parser,
	};
}

const cache = loadFixture('cache.ts', 'oxc-ts');

const publish = loadFixture('publish.sh', 'sh');

async function measure(
	bench: Bench,
	current: () => Promise<string> | string,
	previous?: () => Promise<string> | string
): Promise<void> {
	const candidate = bench('current', current);
	const settings = {
		iterations: 8,
		time: 500,
		warmupIterations: 2,
		warmupTime: 125,
	};

	if (!previous) {
		const { latency } = await candidate.run(settings);

		console.info(`Median ${latency.p50.toFixed(3)} ms`);
		return;
	}

	const reference = bench('baseline', previous);

	// Vitest times one build at a time, so the order can skew the results.
	for (const [first, second] of [
		[reference, candidate],
		[candidate, reference],
	] as const) {
		const results = await bench.compare(first, second, settings);
		const before = results.get('baseline').latency.p50;
		const after = results.get('current').latency.p50;
		const delta = (after / before - 1) * 100;

		console.info(
			`Median (${first.name} first)  baseline ${before.toFixed(3)} ms → current ${after.toFixed(3)} ms (${delta.toFixed(1)}%)`
		);
	}
}

function repeat(text: string, count: number): string {
	return Array.from({ length: count }, (_, index) =>
		text.replaceAll('INDEX', String(index))
	).join('\n');
}

const shellParagraph =
	'# Refresh worker INDEX once it has finished processing the current batch of\n# outstanding requests.\nrefresh INDEX\n';

const tsParagraph =
	'// Refresh worker INDEX once it has finished processing the current batch of\n// outstanding requests.\nrefresh(INDEX);\n';

const scaling = [
	{
		name: 'independent paragraphs',
		parser: 'oxc-ts',
		input: '// Refresh worker INDEX once it has finished processing the current batch of outstanding requests.\nrefresh(INDEX);\n',
		output: tsParagraph,
	},
	{
		name: 'independent paragraphs',
		parser: 'sh',
		input: '# Refresh worker INDEX once it has finished processing the current batch of outstanding requests.\nrefresh INDEX\n',
		output: shellParagraph,
	},
	{
		name: 'pairs of consecutive directives',
		parser: 'oxc-ts',
		input: "// cspell:ignore resumableINDEX\n// eslint-disable-next-line no-console\nconsole.log('resumableINDEX');\n",
		output: "// cspell:ignore resumableINDEX\n/* eslint-disable-next-line no-console */\nconsole.log('resumableINDEX');\n",
	},
	{
		name: 'paragraphs with several links after a code span',
		parser: 'oxc-ts',
		input: '/** After `connect()`, see {@link ClientINDEX | client settings}, {@link Transport | transport options} and {@link RetryPolicy | retry limits}. */\nconnect(INDEX);\n',
		output: '/**\n * After `connect()`, see {@link ClientINDEX | client settings},\n * {@link Transport | transport options} and {@link RetryPolicy | retry limits}.\n */\nconnect(INDEX);\n',
	},
	{
		name: 'trailing comments that need wrapping',
		parser: 'oxc-ts',
		input: 'refresh(INDEX); // Refresh worker INDEX once it has finished processing the current batch of outstanding requests.\n',
		output: tsParagraph,
	},
	{
		name: 'trailing comments that need wrapping',
		parser: 'sh',
		input: 'refresh INDEX # Refresh worker INDEX once it has finished processing the current batch of outstanding requests.\n',
		output: shellParagraph,
	},
	{
		name: 'documentation blocks with several tags',
		...loadFixture('options.ts', 'oxc-ts'),
	},
].flatMap(({ input, name, output, parser }) =>
	[10, 200].map((count) => ({
		name: `${count} ${name}`,
		parser,
		input: repeat(input, count),
		output: repeat(output, count),
	}))
);

type Example = {
	input: string;
	mode?: 'all' | 'full-line' | 'none';
	name: string;
	output: string;
	parser: string;
	timeFormatted?: boolean;
};

const fallback = "register('default', 'pool.example.com');";

const shellFallback = "register 'default' pool.example.com";

const shellWorkers = `${repeat('register worker-INDEX node-INDEX.example.com', 100)}\n`;

const workers = `${repeat("register('worker-INDEX', 'node-INDEX.example.com');", 100)}\n`;

const plain = `${workers}${fallback}\n`;

const shellPlain = `${shellWorkers}${shellFallback}\n`;

const shellWithHash = `${shellWorkers}register '#default' pool.example.com\n`;

// A URL in a string can trigger the search for trailing comments.
const withURL = `${workers}register('default', 'https://pool.example.com');\n`;

const examples: Example[] = [
	{
		name: 'code without comments',
		parser: 'oxc-ts',
		input: plain,
		output: plain,
	},
	{
		name: 'comment-free code with a URL in a string',
		parser: 'oxc-ts',
		input: withURL,
		output: withURL,
	},
	{
		name: 'a URL and a block comment that needs wrapping',
		parser: 'oxc-ts',
		input: `/** Register each worker with its own address before falling back to the shared pool. */\n${withURL}`,
		output: `/**\n * Register each worker with its own address before falling back to the shared\n * pool.\n */\n${withURL}`,
	},
	{
		name: 'one trailing comment',
		parser: 'oxc-ts',
		input: `${workers}${fallback} // Fall back to the shared pool.\n`,
		output: `${workers}// Fall back to the shared pool.\n${fallback}\n`,
	},
	{
		name: 'code without comments',
		parser: 'sh',
		input: shellPlain,
		output: shellPlain,
	},
	{
		name: 'comment-free code with a quoted `#`',
		parser: 'sh',
		input: shellWithHash,
		output: shellWithHash,
	},
	{
		name: 'one trailing comment',
		parser: 'sh',
		input: `${shellWorkers}${shellFallback} # Fall back to the shared pool.\n`,
		output: `${shellWorkers}# Fall back to the shared pool.\n${shellFallback}\n`,
	},
	{ name: 'a response cache', ...cache },
	{ name: 'a response cache', ...cache, parser: 'typescript' },
	{ name: 'an archive download script', ...publish },
	{
		name: 'a response cache',
		...cache,
		mode: 'full-line',
		output: cache.output.replace(
			'// Reclaim expired entries on the next read so they stop counting\n\t\t\t// toward the limit.\n\t\t\tthis.entries.delete(key);',
			'this.entries.delete(key); // Reclaim expired entries on the next read so they stop counting toward the limit.'
		),
	},
	{
		name: 'an archive download script',
		...publish,
		mode: 'full-line',
		output: publish.output.replace(
			'# Replace the previous version only after checking every file in the\n  # downloaded archive.\n  mv "$staged" "$destination/$name"',
			'mv "$staged" "$destination/$name" # Replace the previous version only after checking every file in the downloaded archive.'
		),
	},
	{ name: 'a response cache', ...cache, mode: 'none', output: cache.input },
	{
		name: 'an archive download script',
		...publish,
		mode: 'none',
		output: publish.input,
	},
	{
		name: 'an already formatted response cache',
		...cache,
		timeFormatted: true,
	},
	{
		name: 'an already formatted archive download script',
		...publish,
		timeFormatted: true,
	},
	{
		name: 'one documentation block with 50 properties',
		parser: 'oxc-ts',
		input: `/**\n * @typedef {object} RetryLimits\n${repeat(
			' * @property {number} workerINDEX - Maximum number of attempts for this worker before the request expires.',
			50
		)}\n */\n`,
		output: `/**\n * @typedef {object} RetryLimits\n *\n${repeat(
			' * @property {number} workerINDEX - Maximum number of attempts for this worker\n *     before the request expires.',
			50
		)}\n */\n`,
	},
	{
		name: 'lists, tables, and fenced code',
		...loadFixture('recovery.ts', 'oxc-ts'),
	},
	{
		name: 'directives and ignored code',
		...loadFixture('headers.ts', 'oxc-ts'),
	},
	{
		name: 'TypeScript and shell code in Markdown',
		...loadFixture('guide.md', 'markdown'),
	},
	...scaling,
];

/* oxlint-disable-next-line vitest/consistent-each-for */
test.for(
	examples.map(({ mode = 'all', ...example }) => ({ ...example, mode }))
)(
	'`$parser` in `$mode` mode formats $name',
	async (
		{ input, mode, output: expectedOutput, parser, timeFormatted },
		{ bench }
	) => {
		const settings = {
			parser,
			shCommentWrap: mode,
			tsCommentWrap: mode,

			// `format()` doesn’t apply file-specific overrides.
			...(parser === 'markdown' && {
				proseWrap: 'never' as const,
				shUseTabs: false,
				useTabs: false,
			}),
		};
		const current = { ...currentBuild.defineConfig(), ...settings };
		const previous = baseline && {
			...baseline.defineConfig(),
			...settings,
		};

		const builds = { current, baseline: previous };

		for (const [label, config] of Object.entries(builds)) {
			if (config === undefined) {
				continue;
			}

			const output = await format(input, config);

			assert.strictEqual(output, expectedOutput, label);
			assert.strictEqual(await format(output, config), output, label);
		}

		const timedInput = timeFormatted ? expectedOutput : input;

		await measure(
			bench,
			async () => format(timedInput, current),
			previous && (async () => format(timedInput, previous))
		);
	}
);

/* oxlint-disable-next-line vitest/consistent-each-for */
test.for([cache, publish])(
	'starts Node and formats with `$parser`',
	async ({ input, output: expectedOutput, parser }, { bench }) => {
		const builds = { current: currentURL, baseline: baselineURL };

		for (const [label, build] of Object.entries(builds)) {
			if (build === undefined) {
				continue;
			}

			const output = firstFormat(build, parser, input);

			assert.strictEqual(output, expectedOutput, label);
			assert.strictEqual(
				firstFormat(build, parser, output),
				output,
				label
			);
		}

		await measure(
			bench,
			() => firstFormat(currentURL, parser, input),
			baselineURL === undefined
				? undefined
				: () => firstFormat(baselineURL, parser, input)
		);
	}
);
