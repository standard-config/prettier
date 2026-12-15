import type {
	StandardConfig,
	StandardConfigDefaults,
} from '../types/index.d.ts';
import { expect, expectTypeOf, test, vi } from 'vite-plus/test';
import mergeConfig from './index.ts';

test('returns Standard Config', () => {
	expectTypeOf(mergeConfig).returns.toEqualTypeOf<StandardConfigDefaults>();
});

test('merges two empty configs', () => {
	expect(mergeConfig({}, {})).toStrictEqual({});
});

test('merges two valid configs', () => {
	const result = mergeConfig(
		{
			printWidth: 100,
			singleQuote: true,
		},
		{
			printWidth: 120,
			useTabs: true,
		}
	);

	expect(result).toStrictEqual({
		printWidth: 120,
		singleQuote: true,
		useTabs: true,
	});
});

test('throws a `TypeError` when a config is missing', () => {
	expect(() =>
		mergeConfig(undefined as never, undefined as never)
	).toThrowErrorMatchingInlineSnapshot(
		`[TypeError: [standard-config] Expected the config to be an object]`
	);
	expect(() =>
		mergeConfig({}, undefined as never)
	).toThrowErrorMatchingInlineSnapshot(
		`[TypeError: [standard-config] Expected the config to be an object]`
	);
	expect(() =>
		mergeConfig(undefined as never, {})
	).toThrowErrorMatchingInlineSnapshot(
		`[TypeError: [standard-config] Expected the config to be an object]`
	);
});

test('removes config properties that resolve to `undefined`', () => {
	const result = mergeConfig(
		{
			printWidth: 100,
			singleQuote: true,
		},
		{
			printWidth: undefined,
			useTabs: true,
		}
	);

	expect(result).toStrictEqual({
		singleQuote: true,
		useTabs: true,
	});
});

test('keeps base `plugins` when the custom config omits them', () => {
	const result = mergeConfig(
		{
			plugins: ['foo'],
			printWidth: 100,
			singleQuote: true,
		},
		{
			printWidth: 120,
			useTabs: true,
		}
	);

	expect(result).toStrictEqual({
		plugins: ['foo'],
		printWidth: 120,
		singleQuote: true,
		useTabs: true,
	});
});

test('adds custom `plugins` when the base config omits them', () => {
	const result = mergeConfig(
		{
			printWidth: 100,
			singleQuote: true,
		},
		{
			plugins: ['foo'],
			printWidth: 120,
			useTabs: true,
		}
	);

	expect(result).toStrictEqual({
		plugins: ['foo'],
		printWidth: 120,
		singleQuote: true,
		useTabs: true,
	});
});

test('appends custom `plugins` to base `plugins`', () => {
	const result = mergeConfig(
		{
			plugins: ['foo'],
			printWidth: 100,
			singleQuote: true,
		},
		{
			plugins: ['bar', 'baz'],
			printWidth: 120,
			useTabs: true,
		}
	);

	expect(result).toStrictEqual({
		plugins: ['foo', 'bar', 'baz'],
		printWidth: 120,
		singleQuote: true,
		useTabs: true,
	});
});

test('appends custom `plugins` to base overrides that set `plugins`', () => {
	const result = mergeConfig(
		{
			plugins: ['foo'],
			overrides: [
				{
					files: ['*.json'],
					options: {
						plugins: ['bar'],
					},
				},
				{
					files: ['*.ts'],
					options: {
						singleQuote: false,
					},
				},
			],
		},
		{
			plugins: ['baz', 'qux'],
			overrides: [
				{
					files: ['*.md'],
					options: {
						plugins: ['quux'],
					},
				},
			],
		}
	);

	expect(result).toStrictEqual({
		plugins: ['foo', 'baz', 'qux'],
		overrides: [
			{
				files: ['*.json'],
				options: {
					plugins: ['bar', 'baz', 'qux'],
				},
			},
			{
				files: ['*.ts'],
				options: {
					singleQuote: false,
				},
			},
			{
				files: ['*.md'],
				options: {
					plugins: ['quux'],
				},
			},
		],
	});
});

test('keeps duplicate `plugins` in base overrides', () => {
	const result = mergeConfig(
		{
			overrides: [
				{
					files: ['*.json'],
					options: {
						plugins: ['foo'],
					},
				},
			],
		},
		{
			plugins: ['foo'],
		}
	);

	expect(result.overrides).toStrictEqual([
		{
			files: ['*.json'],
			options: {
				plugins: ['foo', 'foo'],
			},
		},
	]);
});

test('preserves plugin identity without reading parser maps', () => {
	const readParsers = vi.fn(() => ({}));
	const plugin = {
		get parsers() {
			return readParsers();
		},
	};
	const plugins = [plugin];
	const override = { files: ['*.json'], options: { plugins } };
	const result = mergeConfig(
		{ plugins, overrides: [override] },
		{ plugins, overrides: [override] }
	);

	const [builtIn, custom] = result.overrides!;

	expect(readParsers).not.toHaveBeenCalled();

	for (const list of [result.plugins, builtIn!.options.plugins]) {
		expect(list).toHaveLength(2);
		expect(list?.[0]).toBe(plugin);
		expect(list?.[1]).toBe(plugin);
	}

	expect(custom!.options.plugins).not.toBe(plugins);
	expect(custom!.options.plugins).toHaveLength(1);
	expect(custom!.options.plugins?.[0]).toBe(plugin);
});

test('keeps base override `plugins` without custom `plugins`', () => {
	const baseConfig = {
		overrides: [
			{
				files: ['*.json'],
				options: {
					plugins: ['foo'],
				},
			},
		],
	};

	const resultWithUndefined = mergeConfig(baseConfig, { plugins: undefined });
	const resultWithEmptyList = mergeConfig(baseConfig, { plugins: [] });

	const expectedOverrides = [
		{
			files: ['*.json'],
			options: {
				plugins: ['foo'],
			},
		},
	];

	expect(resultWithUndefined.overrides).toStrictEqual(expectedOverrides);
	expect(resultWithEmptyList.overrides).toStrictEqual(expectedOverrides);
});

test('removes `plugins` when the custom config sets them to `undefined`', () => {
	const result = mergeConfig(
		{
			plugins: ['foo'],
			printWidth: 100,
			singleQuote: true,
		},
		{
			plugins: undefined,
			printWidth: 120,
			useTabs: true,
		}
	);

	expect(result).toStrictEqual({
		printWidth: 120,
		singleQuote: true,
		useTabs: true,
	});
});

test('preserves a plugin option named `overrides` inside a file override', () => {
	const values = ['foo', 'bar'];
	const override = { files: ['*.js'], options: { overrides: values } };
	const result = mergeConfig({}, { overrides: [override] });

	expect(result.overrides).toStrictEqual([override]);
	expect(result.overrides![0]!.options.overrides).not.toBe(values);
});

test('ignores inherited and non-enumerable `overrides`', () => {
	const base = {
		overrides: [{ files: ['*.json'], options: { tabWidth: 2 } }],
	};
	const readOverrides = vi.fn(() => undefined);
	const inherited = Object.create({ overrides: undefined }) as StandardConfig;
	const hidden = Object.defineProperty({}, 'overrides', {
		get: readOverrides,
	});

	expect(mergeConfig(base, inherited)).toStrictEqual(base);
	expect(mergeConfig(base, hidden)).toStrictEqual(base);
	expect(readOverrides).not.toHaveBeenCalled();
});

test('keeps base `overrides` when the custom config omits them', () => {
	const result = mergeConfig(
		{
			printWidth: 100,
			singleQuote: true,
			overrides: [
				{
					files: ['*.ts'],
					options: {
						singleQuote: false,
					},
				},
			],
		},
		{
			printWidth: 120,
			useTabs: true,
		}
	);

	expect(result).toStrictEqual({
		printWidth: 120,
		singleQuote: true,
		useTabs: true,
		overrides: [
			{
				files: ['*.ts'],
				options: {
					singleQuote: false,
				},
			},
		],
	});
});

test('adds custom `overrides` when the base config omits them', () => {
	const result = mergeConfig(
		{
			printWidth: 100,
			singleQuote: true,
		},
		{
			printWidth: 120,
			useTabs: true,
			overrides: [
				{
					files: ['*.ts'],
					options: {
						singleQuote: false,
					},
				},
			],
		}
	);

	expect(result).toStrictEqual({
		printWidth: 120,
		singleQuote: true,
		useTabs: true,
		overrides: [
			{
				files: ['*.ts'],
				options: {
					singleQuote: false,
				},
			},
		],
	});
});

test('appends custom `overrides` to base `overrides`', () => {
	const result = mergeConfig(
		{
			printWidth: 100,
			singleQuote: true,
			overrides: [
				{
					files: ['*.ts'],
					options: {
						singleQuote: false,
					},
				},
			],
		},
		{
			printWidth: 120,
			useTabs: true,
			overrides: [
				{
					files: ['*.html'],
					options: {
						printWidth: 160,
					},
				},
			],
		}
	);

	expect(result).toStrictEqual({
		printWidth: 120,
		singleQuote: true,
		useTabs: true,
		overrides: [
			{
				files: ['*.ts'],
				options: {
					singleQuote: false,
				},
			},
			{
				files: ['*.html'],
				options: {
					printWidth: 160,
				},
			},
		],
	});
});

test('replaces the base `jsonSortOrder` and `packageSortOrder` arrays', () => {
	const result = mergeConfig(
		{
			jsonSortOrder: ['foo'],
			packageSortOrder: ['bar'],
		},
		{
			jsonSortOrder: ['baz'],
			packageSortOrder: ['qux'],
		}
	);

	expect(result).toStrictEqual({
		jsonSortOrder: ['baz'],
		packageSortOrder: ['qux'],
	});
});

test('copies option arrays even when another option is a function', () => {
	const packageSortOrder = ['foo', 'bar'];
	const result = mergeConfig({}, { foo: vi.fn(), packageSortOrder });

	expect(result.packageSortOrder).toStrictEqual(packageSortOrder);
	expect(result.packageSortOrder).not.toBe(packageSortOrder);
});

test('removes `overrides` when the custom config sets them to `undefined`', () => {
	const result = mergeConfig(
		{
			printWidth: 100,
			singleQuote: true,
			overrides: [
				{
					files: ['*.ts'],
					options: {
						singleQuote: false,
					},
				},
			],
		},
		{
			printWidth: 120,
			useTabs: true,
			overrides: undefined,
		}
	);

	expect(result).toStrictEqual({
		printWidth: 120,
		singleQuote: true,
		useTabs: true,
	});
});

test('doesn’t mutate any of the input configs', () => {
	const baseConfig = {
		plugins: ['foo'],
		printWidth: 100,
		singleQuote: true,
		overrides: [
			{
				files: ['*.ts'],
				options: {
					singleQuote: false,
				},
			},
		],
	} as const satisfies StandardConfigDefaults;

	const customConfig = {
		plugins: ['bar', 'baz'],
		printWidth: 120,
		singleQuote: undefined,
		useTabs: true,
		overrides: [
			{
				files: ['*.html'],
				options: {
					printWidth: 160,
				},
			},
		],
	} as const satisfies StandardConfig;

	const result = mergeConfig(baseConfig, customConfig);

	expect(result).toStrictEqual({
		plugins: ['foo', 'bar', 'baz'],
		printWidth: 120,
		useTabs: true,
		overrides: [
			{
				files: ['*.ts'],
				options: {
					singleQuote: false,
				},
			},
			{
				files: ['*.html'],
				options: {
					printWidth: 160,
				},
			},
		],
	});

	expect(result).not.toBe(baseConfig);
	expect(result).not.toBe(customConfig);

	expect(baseConfig).toHaveProperty('singleQuote', true);

	result.plugins!.push('qux');

	expect(baseConfig.plugins).toStrictEqual(['foo']);
	expect(customConfig.plugins).toStrictEqual(['bar', 'baz']);

	const baseOverride = result.overrides![0]!;

	baseOverride.files.push('*.tsx');
	baseOverride.excludeFiles = ['*.d.ts'];
	baseOverride.options.semi = false;

	expect(baseConfig.overrides[0]).toStrictEqual({
		files: ['*.ts'],
		options: {
			singleQuote: false,
		},
	});

	const customOverride = result.overrides![1]!;

	customOverride.files.push('*.svg');
	customOverride.excludeFiles = ['build/**'];
	customOverride.options.printWidth = 240;

	expect(customConfig.overrides[0]).toStrictEqual({
		files: ['*.html'],
		options: {
			printWidth: 160,
		},
	});
});
