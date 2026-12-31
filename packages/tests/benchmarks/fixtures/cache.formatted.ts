type Entry = {
	value: string;
	expires: number;
};

type CacheOptions = {
	capacity: number;
	ttl: number;
	now?: () => number;
};

/**
 * Keeps the most recently used responses in memory and expires each entry
 * independently of its position in the cache.
 *
 * Use `lookup` to refresh an entry’s position without extending its lifetime.
 */
export class ResponseCache {
	private readonly entries = new Map<string, Entry>();
	private readonly capacity: number;
	private readonly ttl: number;
	private readonly now: () => number;

	constructor({ capacity, ttl, now = Date.now }: CacheOptions) {
		if (!Number.isInteger(capacity) || capacity < 1) {
			throw new RangeError('Capacity must be a positive integer.');
		}

		this.capacity = capacity;
		this.ttl = ttl;
		this.now = now;
	}

	lookup(key: string) {
		const entry = this.entries.get(key);
		if (!entry) return;

		if (entry.expires <= this.now()) {
			// Reclaim expired entries on the next read so they stop counting
			// toward the limit.
			this.entries.delete(key);
			return;
		}

		// Insertion order determines which entry we evict next. A second set
		// alone would leave the key in its original position.
		this.entries.delete(key);
		this.entries.set(key, entry);
		return entry.value;
	}

	/**
	 * Stores a response until the end of its lifetime.
	 *
	 * @param ttl - Override the default lifetime in milliseconds for responses
	 *     that expire sooner than usual.
	 */
	store(key: string, value: string, ttl = this.ttl) {
		this.entries.delete(key);
		if (ttl <= 0) return;

		const now = this.now();
		if (this.entries.size >= this.capacity) {
			this.prune(now);
		}

		if (this.entries.size >= this.capacity) {
			const oldest = this.entries.keys().next();
			if (!oldest.done) this.entries.delete(oldest.value);
		}

		this.entries.set(key, { value, expires: now + ttl });
	}

	clear() {
		this.entries.clear();
	}

	private prune(now: number) {
		// Use a single timestamp so the result stays consistent even if another
		// entry expires during the scan.
		for (const [key, entry] of this.entries) {
			if (entry.expires <= now) {
				this.entries.delete(key);
			}
		}
	}
}
