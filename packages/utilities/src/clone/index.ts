/**
 * Returns a deep copy when possible, or the original value if cloning fails.
 */
export default function clone<T>(value: T): T {
	try {
		return structuredClone(value);
	} catch {
		return value;
	}
}
