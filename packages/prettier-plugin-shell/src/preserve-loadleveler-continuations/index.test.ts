import type { ParserOptions } from 'prettier';
import { print } from 'sh-syntax';
import { expect, test, vi } from 'vite-plus/test';
import preserveLoadLevelerContinuations from './index.ts';

const OPTIONS = {} as unknown as ParserOptions;

test('keeps LoadLeveler source when the printed directive or continuation changes', async () => {
	const input = '# @ environment = FIRST=1; \\\n  SECOND=2; THIRD=3;\n';
	const missingDirective = 'SECOND=2\nTHIRD=3\n';
	const changedDirective =
		'# @ environment = FIRST=4; \\\nSECOND=2\nTHIRD=3\n';
	const changedContinuation =
		'# @ environment = FIRST=1; \\\nSECOND=2\nFOURTH=4\n';

	await expect(
		preserveLoadLevelerContinuations(
			input,
			missingDirective,
			OPTIONS,
			print
		)
	).resolves.toBe(input);
	await expect(
		preserveLoadLevelerContinuations(
			input,
			changedDirective,
			OPTIONS,
			print
		)
	).resolves.toBe(input);
	await expect(
		preserveLoadLevelerContinuations(
			input,
			changedContinuation,
			OPTIONS,
			print
		)
	).resolves.toBe(input);
});

test('propagates unexpected printer errors when checking a LoadLeveler continuation', async () => {
	const input = '# @ environment = FIRST=1; \\\n  SECOND=2; THIRD=3;\n';
	const formatted = '# @ environment = FIRST=1; \\\nSECOND=2\nTHIRD=3\n';
	const error = new Error('foo');
	const printFragment = vi.fn().mockRejectedValue(error);

	await expect(
		preserveLoadLevelerContinuations(
			input,
			formatted,
			OPTIONS,
			printFragment
		)
	).rejects.toBe(error);
});
