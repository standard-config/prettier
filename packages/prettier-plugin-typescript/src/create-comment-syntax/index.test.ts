import formatCommentBlock from '@standard-config/utilities/format-comment-block';
import { expect, test } from 'vite-plus/test';
import createCommentSyntax, { trimDirectiveWhitespace } from './index.ts';

function formatComment(input: string, { printWidth = 80 } = {}): string {
	return formatCommentBlock(input.split('\n'), {
		indentation: '',
		printWidth,
		syntax: createCommentSyntax(),
		tabWidth: 4,
	}).join('\n');
}

test('preserves the spacing around case variants of block directives', () => {
	const input = '// foo\n// @Jsx foo\n// bar';

	expect(formatComment(input)).toBe(input);
});

test('joins configuration comments with the paragraph above', () => {
	expect(formatComment('// foo\n// global bar')).toBe('// foo global bar');
	expect(formatComment('// foo\n// eslint bar: off')).toBe(
		'// foo eslint bar: off'
	);
	expect(formatComment('// foo\n// eslint')).toBe('// foo eslint');
});

test('keeps triple-slash configuration comments that start a paragraph as written', () => {
	const input = '/// global   foo\n// bar';
	const inputAfterEmptyLine = '// foo\n//\n/// exported   bar\n// baz';

	expect(formatComment(input)).toBe(input);
	expect(formatComment(inputAfterEmptyLine)).toBe(inputAfterEmptyLine);

	expect(formatComment('// global   foo\n// bar')).toBe('// global foo bar');
});

test('keeps unfinished rule settings that start a paragraph as written', () => {
	const input = '// eslint\n// foo: off';
	const inputAfterDirective = '//#region foo\n// eslint\n// bar: off';
	const inputAfterNoBreakSpace = '//\u00A0eslint\n// foo: off';

	expect(formatComment(input)).toBe(input);
	expect(formatComment(inputAfterDirective)).toBe(inputAfterDirective);
	expect(formatComment(inputAfterNoBreakSpace)).toBe(inputAfterNoBreakSpace);
});

test('keeps directives that tools only read from line comments as written', () => {
	expect(formatComment('// foo\n//#region   Validation\n// bar')).toBe(
		'// foo\n//\n//#region   Validation\n//\n// bar'
	);
	expect(formatComment('/// <reference types="vite/client" />')).toBe(
		'/// <reference types="vite/client" />'
	);
});

test('keeps words that would read as markup with the word before them', () => {
	const options = { printWidth: 14 };

	expect(formatComment('// foo bar baz @ts-ignore qux', options)).toBe(
		'// foo bar baz @ts-ignore\n// qux'
	);
	expect(formatComment('// foo bar baz c8 ignore', options)).toBe(
		'// foo bar baz c8\n// ignore'
	);
	expect(formatComment('// foo bar baz eslint qux', options)).toBe(
		'// foo bar baz eslint\n// qux'
	);
	expect(formatComment('// foo bar baz # qux', options)).toBe(
		'// foo bar baz #\n// qux'
	);
	expect(formatComment('// foo bar baz pragma: qux', options)).toBe(
		'// foo bar baz pragma:\n// qux'
	);
	expect(
		formatComment('// foo bar baz pragma:allowlist-secret', options)
	).toBe('// foo bar baz pragma:allowlist-secret');
	expect(formatComment('// foo bar baz region qux', options)).toBe(
		'// foo bar baz region\n// qux'
	);
});

test('keeps lines from joining into a directive', () => {
	const options = { printWidth: 20 };

	expect(formatComment('// c8\n// ignore next', options)).toBe(
		'// c8\n// ignore next'
	);
	expect(
		formatComment('// pragma:\n// allowlist nextline secret', {
			printWidth: 40,
		})
	).toBe('// pragma:\n// allowlist nextline secret');
	expect(
		formatComment('// pragma:\n// allowlist\n// nextline secret', options)
	).toBe('// pragma: allowlist\n// nextline secret');
	expect(
		formatComment('// pragma:  allowlist\n// nextline secret', options)
	).toBe('// pragma: allowlist\n// nextline secret');
	expect(formatComment('// #\n// sourceMappingURL=foo.js', options)).toBe(
		'// #\n// sourceMappingURL=foo.js'
	);
});

test('keeps lines as written when collapsing their spaces would form a directive', () => {
	expect(formatComment('// pragma:  allowlist nextline secret')).toBe(
		'// pragma:  allowlist nextline secret'
	);
});

test('keeps blocks with legal comments as written', () => {
	const input = '//! foo   bar\n// baz';
	const inputWithLicense = '// foo   bar\n// @license MIT';
	const inputWithPreserve = '// @preserve\n//foo';

	expect(formatComment(input)).toBe(input);
	expect(formatComment(inputWithLicense)).toBe(inputWithLicense);
	expect(formatComment(inputWithPreserve)).toBe(inputWithPreserve);
});

test('removes the whitespace that a tool skips before its directive', () => {
	expect(trimDirectiveWhitespace('\u00A0@ts-nocheck')).toBe('@ts-nocheck');
	expect(trimDirectiveWhitespace('\u00A0<amd-dependency path="foo" />')).toBe(
		'<amd-dependency path="foo" />'
	);
	expect(trimDirectiveWhitespace('\u00A0<amd-module name="foo" />')).toBe(
		'<amd-module name="foo" />'
	);
	expect(trimDirectiveWhitespace('\u00A0<reference path="foo" />')).toBe(
		'<reference path="foo" />'
	);
	expect(trimDirectiveWhitespace('\u00A0#region foo')).toBe('#region foo');
	expect(trimDirectiveWhitespace('\u00A0#endregion')).toBe('#endregion');
	expect(trimDirectiveWhitespace('\u00A0c8 ignore next')).toBe(
		'c8 ignore next'
	);
	expect(trimDirectiveWhitespace('\u00A0istanbul ignore next')).toBe(
		'istanbul ignore next'
	);
	expect(trimDirectiveWhitespace('\u00A0node:coverage ignore next')).toBe(
		'node:coverage ignore next'
	);
	expect(trimDirectiveWhitespace('\u00A0v8 ignore next')).toBe(
		'v8 ignore next'
	);
	expect(trimDirectiveWhitespace('\uFEFFeslint foo: off')).toBe(
		'eslint foo: off'
	);
	expect(trimDirectiveWhitespace('\u00A0exported foo')).toBe('exported foo');
	expect(trimDirectiveWhitespace('\u00A0globals foo')).toBe('globals foo');
	expect(trimDirectiveWhitespace('\u00A0prettier-ignore')).toBe(
		'prettier-ignore'
	);
	expect(trimDirectiveWhitespace('\u0085eslint-enable')).toBe(
		'eslint-enable'
	);
	expect(trimDirectiveWhitespace('\u0085oxlint-disable')).toBe(
		'oxlint-disable'
	);
});

test('keeps leading whitespace before prose and unrecognized directive forms', () => {
	expect(trimDirectiveWhitespace('\u00A0foo')).toBe('\u00A0foo');
	expect(trimDirectiveWhitespace('\u0085@ts-nocheck')).toBe(
		'\u0085@ts-nocheck'
	);
	expect(trimDirectiveWhitespace('\uFEFFoxlint-disable')).toBe(
		'\uFEFFoxlint-disable'
	);
	expect(trimDirectiveWhitespace('\u00A0region foo')).toBe(
		'\u00A0region foo'
	);
	expect(trimDirectiveWhitespace('\u00A0# sourceMappingURL=foo.js')).toBe(
		'\u00A0# sourceMappingURL=foo.js'
	);
	expect(trimDirectiveWhitespace('\u00A0biome-ignore lint: foo')).toBe(
		'\u00A0biome-ignore lint: foo'
	);
});
