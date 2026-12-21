import type {
	StandardConfig,
	StandardConfigDefaults,
} from '../types/index.d.ts';
import clone from '@standard-config/utilities/clone';

/**
 * The merge combines both configs’ arrays for these top-level keys.
 */
const APPENDED_KEYS = new Set(['overrides', 'plugins']);

/**
 * Appends custom `overrides` to the built-in overrides and top-level `plugins`
 * to each built-in plugin list, including those for JSON and `package.json`.
 *
 * Other top-level values, including arrays, replace the defaults. Use
 * `undefined` to remove a top-level option.
 */
export default function mergeConfig(
	baseConfig: StandardConfigDefaults,
	extensionConfig: StandardConfig
): StandardConfigDefaults {
	if (!(isObject(baseConfig) && isObject(extensionConfig))) {
		throw new TypeError(
			'[standard-config] Expected the config to be an object'
		);
	}

	const result = copyConfig(baseConfig);
	const custom = copyConfig(extensionConfig);

	// Append the plugins before merging overrides so custom overrides keep
	// their own plugin lists.
	if (isArray(custom.plugins) && isArray(result.overrides)) {
		for (const { options } of result.overrides) {
			if (isArray(options.plugins)) {
				options.plugins = [...options.plugins, ...custom.plugins];
			}
		}
	}

	for (const [key, value] of Object.entries(custom)) {
		if (value === null) {
			throw new TypeError(
				`[standard-config] Use \`undefined\` instead of \`null\` to unset \`${key}\``
			);
		}

		if (value === undefined) {
			/* oxlint-disable-next-line typescript/no-dynamic-delete */
			delete result[key];
			continue;
		}

		if (APPENDED_KEYS.has(key) && isArray(value) && isArray(result[key])) {
			result[key] = [...result[key], ...value];
			continue;
		}

		result[key] = value;
	}

	return result;
}

/**
 * Copies each option separately so a function in one option can’t prevent
 * cloning the others. Preserves plugin instances in the config and its
 * overrides because cloning them can trigger getters or lose inherited hooks.
 */
function copyConfig(
	config: StandardConfigDefaults,
	scope: 'config' | 'override' = 'config'
): StandardConfigDefaults {
	const result = { ...config };

	for (const [key, value] of Object.entries(result)) {
		// Inside a file override, `overrides` can be a plugin option.
		if (
			scope === 'config' &&
			key === 'overrides' &&
			isArray(result.overrides)
		) {
			result.overrides = result.overrides.map(
				({ options, ...patterns }) =>
					Object.assign(clone(patterns), {
						options: copyConfig(options, 'override'),
					})
			);
		} else if (isObject(value)) {
			result[key] =
				key === 'plugins' && isArray(value) ? [...value] : clone(value);
		}
	}

	return result;
}

/**
 * Checks whether a value is an array.
 */
function isArray(value: unknown): value is unknown[] {
	return Array.isArray(value);
}

/**
 * Checks whether a value is a non-null object, including an array.
 */
function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null;
}
