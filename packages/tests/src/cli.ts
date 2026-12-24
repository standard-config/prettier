import { execFile } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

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

export async function runPrettier(
	path: string,
	input: string
): Promise<{ stderr: string; stdout: string }> {
	const env: NodeJS.ProcessEnv = { ...process.env, NO_COLOR: '1' };
	delete env.FORCE_COLOR;
	writeFileSync(path, input);

	return execFileAsync(process.execPath, [PRETTIER_BIN, path], { env });
}

export async function resolveOptions(
	directory: string,
	...filepaths: string[]
): Promise<Array<Record<string, unknown>>> {
	const { stdout } = await execFileAsync(process.execPath, [
		'--input-type=module',
		'--eval',
		RESOLVE_OPTIONS_SCRIPT,
		PRETTIER_ENTRY,
		...filepaths.map((filepath) => join(directory, filepath)),
	]);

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
