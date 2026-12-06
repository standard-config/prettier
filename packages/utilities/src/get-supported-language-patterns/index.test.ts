import { expect, test } from 'vite-plus/test';
import getSupportedLanguagePatterns from './index.ts';

test('converts Prettier languages to file patterns', () => {
	expect(getSupportedLanguagePatterns('CSS', 'SCSS')).toStrictEqual(
		expect.arrayContaining(['*.css', '*.scss'])
	);
	expect(getSupportedLanguagePatterns('Markdown')).toStrictEqual(
		expect.arrayContaining(['*.md', 'README'])
	);
});

test('throws when Prettier doesn’t define a language', () => {
	expect(() =>
		getSupportedLanguagePatterns('Rust')
	).toThrowErrorMatchingInlineSnapshot(
		`[Error: [standard-config] Prettier did not list \`Rust\` among its supported languages]`
	);
});
