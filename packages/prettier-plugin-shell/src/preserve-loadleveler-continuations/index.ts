import type { ParserOptions } from 'prettier';
import { ParseError } from 'sh-syntax';
import { LOADLEVELER_ASSIGNMENT_PATTERN } from '../constants/index.ts';
import findComments from '../find-comments/index.ts';

/**
 * Restores LoadLeveler continuation lines after shell formatting. Falls back to
 * the original script if a continuation can’t be matched to the printed text.
 */
export default async function preserveLoadLevelerContinuations(
	original: string,
	printed: string,
	options: ParserOptions,
	print: (text: string) => Promise<string>
): Promise<string> {
	if (original === printed || !original.includes('\\')) {
		return printed;
	}

	const sourceLines = original.split('\n');

	if (!sourceLines.some(isContinuationStart)) {
		return printed;
	}

	const printedLines = printed.split('\n');
	const [source, output] = await Promise.all([
		findComments(sourceLines, options),
		findComments(printedLines, options),
	]);
	const headers = getContinuationStarts(sourceLines, source.fullLine);
	const printedHeaders = getContinuationStarts(printedLines, output.fullLine);

	if (headers.length !== printedHeaders.length) {
		return original;
	}

	for (const [index, header] of [...headers.entries()].toReversed()) {
		const printedHeader = printedHeaders[index]!;
		const first = printedHeader + 1;
		const directive = sourceLines[header]!;

		if (directive.trim() !== printedLines[printedHeader]!.trim()) {
			return original;
		}

		const continuation = sourceLines.slice(
			header + 1,
			getContinuationEnd(sourceLines, header)
		);
		printedLines[printedHeader] = directive;

		if (
			!directive.endsWith('\\') ||
			continuation.every(
				(line, offset) => line === printedLines[first + offset]
			)
		) {
			continue;
		}

		let fragment: string;

		try {
			fragment = await print(`${continuation.join('\n')}\n`);
		} catch (error) {
			if (!(error instanceof ParseError)) {
				throw error;
			}

			return original;
		}

		const rendered = fragment.trimEnd().split('\n');

		if (
			rendered.some(
				(line, offset) =>
					line.trim() !== printedLines[first + offset]?.trim()
			)
		) {
			return original;
		}

		printedLines.splice(first, rendered.length, ...continuation);
	}

	return printedLines.join('\n');
}

/**
 * Lists the line indexes covered by LoadLeveler continuations.
 */
export function getLoadLevelerContinuationLines(
	lines: ReadonlyArray<string>,
	comments: ReadonlySet<number>
): Set<number> {
	const result = new Set<number>();

	for (const header of getContinuationStarts(lines, comments)) {
		const end = getContinuationEnd(lines, header);

		for (let index = header + 1; index < end; index += 1) {
			result.add(index);
		}
	}
	return result;
}

/**
 * Lists the line indexes of LoadLeveler assignments that may continue.
 */
function getContinuationStarts(
	lines: ReadonlyArray<string>,
	comments: ReadonlySet<number>
): number[] {
	return [...comments].filter((index) => isContinuationStart(lines[index]!));
}

/**
 * Finds the first line outside the continuation. A new LoadLeveler directive
 * ends it even after a trailing backslash.
 */
function getContinuationEnd(
	lines: ReadonlyArray<string>,
	header: number
): number {
	const limit = lines.length - Number(lines.at(-1) === '');
	let end = header + 1;

	while (
		end < limit &&
		lines[end - 1]!.endsWith('\\') &&
		!/^[ \t]*#[ \t]*@/.test(lines[end]!)
	) {
		end += 1;
	}
	return end;
}

/**
 * Checks for a LoadLeveler assignment ending in a backslash, including one
 * followed by whitespace the shell printer could trim.
 */
function isContinuationStart(line: string): boolean {
	return (
		LOADLEVELER_ASSIGNMENT_PATTERN.test(line) &&
		line.trimEnd().endsWith('\\')
	);
}
