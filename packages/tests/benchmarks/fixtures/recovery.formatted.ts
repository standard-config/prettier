/**
 * A failed transfer can be resumed from the last checkpoint without uploading
 * completed chunks again.
 *
 * - Save the upload identifier alongside the file name so the next attempt can
 *   find it.
 * - Call `resume()` with the original identifier before scheduling more work on
 *   this connection.
 *
 * | State | Action |
 * | ----- | ------ |
 * | Ready | Resume |
 * | Stale | Restart |
 *
 * ```ts
 * const id = await store.read(name);
 * await client.resume(id);
 * ```
 */
export async function recover(name: string) {
	const id = await store.read(name);
	await client.resume(id);
}
