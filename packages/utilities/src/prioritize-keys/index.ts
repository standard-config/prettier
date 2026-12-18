import type { SortJsonOptions } from 'prettier-plugin-sort-json';

/**
 * Builds a `jsonSortOrder` value that preserves the listed key order. Unlisted
 * keys sort lexically at `*`, or last if `*` is omitted.
 */
export default function prioritizeKeys(...keys: ReadonlyArray<string>): string {
	const sortKeys = [...new Set(keys)];

	if (!sortKeys.includes('*')) {
		sortKeys.push('*');
	}

	const order: NonNullable<SortJsonOptions['jsonSortOrder']> = {};

	for (const key of sortKeys) {
		if (key === '*') {
			order[createExclusionKey(sortKeys)] = 'lexical';
		} else {
			order[createOrderKey(key)] = null;
		}
	}

	return JSON.stringify(order);
}

/**
 * Excludes explicitly ordered keys from the wildcard’s lexical sort.
 */
function createExclusionKey(keys: ReadonlyArray<string>) {
	const excluded = keys
		.filter((key) => key !== '*')
		.map((key) => RegExp.escape(key));

	return excluded.length > 0 ? `/^(?!(?:${excluded.join('|')})$)/` : '/.*/';
}

/**
 * Returns a sort key that matches the exact name. An object can reorder integer
 * keys or interpret `__proto__` as a prototype assignment. The sorter can read
 * slash-delimited keys as patterns.
 */
function createOrderKey(key: string) {
	return key === '__proto__' ||
		key.startsWith('/') ||
		/^(?:0|[1-9]\d*)$/.test(key)
		? `/^${RegExp.escape(key)}$/`
		: key;
}
