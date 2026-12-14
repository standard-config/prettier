import type { Plugin, Config as PrettierConfig } from 'prettier';
import type { StandardConfigDefaults } from '../types/index.d.ts';
import prioritizeKeys from '@standard-config/utilities/prioritize-keys';
import * as pluginShell from 'prettier-plugin-shell';
import { expect, expectTypeOf, test } from 'vite-plus/test';
import transformConfig from './index.ts';

const OPTIONS_PLUGIN = {
	options: expect.any(Object),
};

test('returns a Prettier config', () => {
	expectTypeOf(transformConfig).returns.toEqualTypeOf<PrettierConfig>();
});

test('registers shipped options with no global `plugins` list', () => {
	expect(transformConfig({})).toStrictEqual({ plugins: [OPTIONS_PLUGIN] });
});

test('keeps `overrides` set to `undefined`', () => {
	expect(transformConfig({ overrides: undefined })).toStrictEqual({
		overrides: undefined,
		plugins: [OPTIONS_PLUGIN],
	});
});

test('doesn’t mutate the input config', () => {
	const config = {
		jsonSortOrder: ['name', 'version'],
		plugins: [
			/* prettier-ignore */
			'prettier-plugin-sort-json',
			'prettier-plugin-foo',
		],
		overrides: [
			{
				files: ['*.json'],
				options: {
					jsonSortOrder: ['dependencies', 'devDependencies'],
					plugins: ['prettier-plugin-bar'],
				},
			},
		],
	} as const satisfies StandardConfigDefaults;

	const input = structuredClone(config);
	const result = transformConfig(config);

	expect(result).toStrictEqual({
		jsonSortOrder: prioritizeKeys('name', 'version'),
		plugins: [
			OPTIONS_PLUGIN,
			expect.stringContaining('node_modules'),
			'prettier-plugin-foo',
		],
		overrides: [
			{
				files: ['*.json'],
				options: {
					jsonSortOrder: prioritizeKeys(
						'dependencies',
						'devDependencies'
					),
					plugins: [OPTIONS_PLUGIN, 'prettier-plugin-bar'],
				},
			},
		],
	});

	expect(result).not.toBe(config);
	expect(config).toStrictEqual(input);
});

test('resolves `jsonSortOrder` to a Prettier-compatible format', () => {
	const config = {
		jsonSortOrder: prioritizeKeys('$schema'),
		overrides: [
			{
				files: ['*.json'],
				options: {
					jsonSortOrder: ['dependencies', 'devDependencies'],
				},
			},
			{
				files: ['package.json'],
				options: {
					jsonSortOrder: undefined,
				},
			},
		],
	} as const satisfies StandardConfigDefaults;

	const result = transformConfig(config);

	expect(result).toStrictEqual({
		jsonSortOrder: prioritizeKeys('$schema'),
		plugins: [OPTIONS_PLUGIN],
		overrides: [
			{
				files: ['*.json'],
				options: {
					jsonSortOrder: prioritizeKeys(
						'dependencies',
						'devDependencies'
					),
				},
			},
			{
				files: ['package.json'],
				options: {
					jsonSortOrder: undefined,
				},
			},
		],
	});
});

test('resolves `plugins` to a Prettier-compatible format', () => {
	const config = {
		plugins: [
			/* prettier-ignore */
			'prettier-plugin-sort-json',
			'prettier-plugin-foo',
		],
		overrides: [
			{
				files: ['*.json'],
				options: {
					plugins: [
						'prettier-plugin-json-jsonc',
						'prettier-plugin-bar',
					],
				},
			},
		],
	} as const satisfies StandardConfigDefaults;

	expect(transformConfig(config)).toStrictEqual({
		plugins: [
			OPTIONS_PLUGIN,
			expect.stringContaining('node_modules'),
			'prettier-plugin-foo',
		],
		overrides: [
			{
				files: ['*.json'],
				options: {
					plugins: [
						OPTIONS_PLUGIN,
						expect.stringContaining('node_modules'),
						'prettier-plugin-bar',
					],
				},
			},
		],
	});
});

test('registers shipped options with an empty global `plugins` list', () => {
	expect(transformConfig({ plugins: [] })).toStrictEqual({
		plugins: [OPTIONS_PLUGIN],
	});
});

test('keeps plugin objects as provided', () => {
	const plugin: Plugin = {};

	const result = transformConfig({ plugins: [plugin] });

	expect(result).toStrictEqual({ plugins: [OPTIONS_PLUGIN, plugin] });
	expect(result.plugins?.[1]).toBe(plugin);
});

test('prepends only option definitions in overrides that set `plugins`', () => {
	const config = {
		plugins: ['prettier-plugin-foo'],
		overrides: [
			{
				files: ['*.json'],
				options: {
					plugins: [],
				},
			},
			{
				files: ['*.jsonc'],
				options: {
					plugins: undefined,
				},
			},
			{
				files: ['*.yaml'],
				options: {
					tabWidth: 2,
				},
			},
		],
	} as const satisfies StandardConfigDefaults;

	expect(transformConfig(config)).toStrictEqual({
		plugins: [OPTIONS_PLUGIN, 'prettier-plugin-foo'],
		overrides: [
			{
				files: ['*.json'],
				options: {
					plugins: [OPTIONS_PLUGIN],
				},
			},
			{
				files: ['*.jsonc'],
				options: {
					plugins: [OPTIONS_PLUGIN],
				},
			},
			{
				files: ['*.yaml'],
				options: {
					tabWidth: 2,
				},
			},
		],
	});
});

test('resolves `prettier-plugin-shell` to the bundled plugin', () => {
	expect(
		transformConfig({ plugins: ['prettier-plugin-shell'] })
	).toStrictEqual({ plugins: [OPTIONS_PLUGIN, pluginShell] });
});

test('normalizes `jsonSortOrder` arrays on config and overrides', () => {
	const config = {
		jsonSortOrder: ['name', 'version'],
		overrides: [
			{
				files: ['*.json'],
				options: {
					jsonSortOrder: ['scripts', 'dependencies'],
				},
			},
		],
	} as const satisfies StandardConfigDefaults;

	expect(transformConfig(config)).toStrictEqual({
		jsonSortOrder: prioritizeKeys('name', 'version'),
		plugins: [OPTIONS_PLUGIN],
		overrides: [
			{
				files: ['*.json'],
				options: {
					jsonSortOrder: prioritizeKeys('scripts', 'dependencies'),
				},
			},
		],
	});
});
