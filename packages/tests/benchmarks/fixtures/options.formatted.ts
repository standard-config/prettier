/**
 * Reads the retry policy for a request. See
 * {@link RetryPolicyINDEX | the guide to configuring retries for background requests}
 * for details.
 *
 * @param {Record<string, number>} limits - Maximum number of attempts for each
 *     transport before the request expires.
 * @param {string} [transport="local"] - Transport chosen by the caller when a
 *     cached result is unavailable.
 *
 * @returns {number} Number of attempts remaining before the client should stop
 *     retrying the request.
 *
 * @see RetryPolicyINDEX
 */
export function remainingAttemptsINDEX(
	limits: Record<string, number>,
	transport = 'local'
) {
	return limits[transport] ?? 1;
}
