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
 * Other top-level values, including arrays, replace the defaults. Set a
 * top-level option to `undefined` to remove it.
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

	const result = clone(baseConfig);

	// Append the plugins before merging overrides so custom overrides keep
	// their own plugin lists.
	if (isArray(extensionConfig.plugins) && isArray(result.overrides)) {
		for (const { options } of result.overrides) {
			if (isArray(options.plugins)) {
				options.plugins = [
					...options.plugins,
					...clone(extensionConfig.plugins),
				];
			}
		}
	}

	for (const [key, value] of Object.entries(extensionConfig)) {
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
			result[key] = [...result[key], ...clone(value)];
			continue;
		}

		result[key] = typeof value === 'object' ? clone(value) : value;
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
