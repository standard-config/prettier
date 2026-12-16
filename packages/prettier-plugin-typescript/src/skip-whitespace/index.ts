/**
 * Returns the offset before any whitespace immediately to the left.
 */
export function skipWhitespaceBackward(text: string, offset: number): number {
	let index = offset;

	while (index > 0 && /\s/.test(text[index - 1]!)) {
		index -= 1;
	}

	return index;
}

/**
 * Returns the offset after any whitespace immediately to the right.
 */
export function skipWhitespaceForward(text: string, offset: number): number {
	let index = offset;

	while (index < text.length && /\s/.test(text[index]!)) {
		index += 1;
	}

	return index;
}
