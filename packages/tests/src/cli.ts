import { execFile } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect, onTestFinished } from 'vite-plus/test';

type CommandOutput = { stderr: string; stdout: string };

const PRETTIER_BIN = fileURLToPath(
	import.meta.resolve('prettier/bin/prettier.cjs')
);

const PRETTIER_ENTRY = import.meta.resolve('prettier');

const RESOLVE_OPTIONS_SCRIPT = `
const { resolveConfig } = await import(process.argv[1]);
const results = [];
for (const path of process.argv.slice(2)) {
	const { plugins, ...options } = await resolveConfig(path);
	results.push({
		...options,
		plugins: plugins?.map((plugin) =>
			typeof plugin === 'string' ? plugin : (plugin.name ?? '[object]')
		),
	});
}
process.stdout.write(
	JSON.stringify(results, (_, value) =>
		value === Infinity ? 'Infinity' : value
	)
);
`;

/* oxlint-disable-next-line typescript/strict-void-return */
const execFileAsync = promisify(execFile);

async function runCommand(
	command: string,
	params: string[],
	environment: NodeJS.ProcessEnv = {}
): Promise<CommandOutput> {
	const env: NodeJS.ProcessEnv = {
		...process.env,
		...environment,
		NO_COLOR: '1',
	};
	delete env.FORCE_COLOR;

	const result = execFileAsync(command, params, { env });
	const { child } = result;

	const closed = new Promise<void>((resolve) => {
		child.once('close', () => resolve());
	});
	onTestFinished(async () => {
		// A child can ignore `SIGTERM`. After it exits, `kill()` does nothing.
		child.kill('SIGKILL');
		await closed;
	});

	return result;
}

export async function runBash(script: string): Promise<CommandOutput> {
	return runCommand('bash', ['--noprofile', '--norc', '-c', script], {
		BASH_ENV: '',
	});
}

export async function runPrettier(
	path: string,
	input: string
): Promise<CommandOutput> {
	writeFileSync(path, input);

	return runCommand(process.execPath, [PRETTIER_BIN, path]);
}

export async function resolveOptions(
	directory: string,
	...filepaths: string[]
): Promise<Array<Record<string, unknown>>> {
	const { stderr, stdout } = await runCommand(process.execPath, [
		'--input-type=module',
		'--eval',
		RESOLVE_OPTIONS_SCRIPT,
		PRETTIER_ENTRY,
		...filepaths.map((filepath) => join(directory, filepath)),
	]);

	expect(stderr).toBe('');
	return JSON.parse(stdout) as Array<Record<string, unknown>>;
}

export function writeConfig(
	directory: string,
	options: Record<string, unknown> = {}
): void {
	const entry = new URL('../../prettier/src/index.ts', import.meta.url).href;

	// `JSON.stringify(options)` would omit properties set to `undefined`.
	const properties = Object.entries(options).map(
		([key, value]) => `${JSON.stringify(key)}: ${JSON.stringify(value)}`
	);

	writeFileSync(
		join(directory, 'prettier.config.mjs'),
		`import { defineConfig } from ${JSON.stringify(entry)};
export default defineConfig({ ${properties.join(', ')} });
`
	);
}
