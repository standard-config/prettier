import type { Comment, OxcError, ParserOptions } from 'oxc-parser';
import type { OxcLanguage, OxcNode } from '../types/index.ts';
import { parseSync } from 'oxc-parser';

type Attempt = Required<Pick<ParserOptions, 'lang' | 'sourceType'>>;

type Diagnostic = Pick<OxcError, 'labels' | 'message'>;

type Position = {
	column: number;
	line: number;
};

// Match the built-in TypeScript parser’s JSX heuristic. In the pattern for
// `/>`, either of the first two characters can be a line break.
const JSX_PATTERNS = [/^[^\n"'`]*<\//m, /^[^/][^/].*\/>/m];

// Count line breaks as the built-in parsers do. Direct callers can still supply
// carriage returns, which Prettier normally converts to line feeds.
const LINE_BREAK_PATTERN = /\r\n?|[\n\u2028\u2029]/;

/**
 * Returns the program and comments from the first Oxc attempt with no fatal
 * errors. If every attempt fails, reports the first fatal error.
 */
export default function parseOxc(
	text: string,
	filepath: string | undefined,
	language: OxcLanguage
): { comments: Comment[]; program: OxcNode } {
	let firstError: SyntaxError | undefined;

	for (const attempt of getAttempts(text, filepath, language)) {
		const result = parseSync(filepath ?? '', text, {
			...attempt,
			astType: language,
			preserveParens: true,
			showSemanticErrors: false,
		});

		// Outside modules, Oxc can read `<!--` and line-leading `-->` as line
		// comments. The built-in `typescript` parser reads them as operators,
		// so accepting that parse could turn code into a comment.
		const htmlComment =
			language === 'ts'
				? result.comments.find((comment) =>
						isHTMLComment(comment, text)
					)
				: undefined;
		const fatalError = result.errors.find(isFatalError);

		if (!htmlComment && !fatalError) {
			// Keep `program` lazy for callers that only need comments.
			return result as typeof result & { program: OxcNode };
		}

		firstError ??= htmlComment
			? createHTMLCommentError(htmlComment, text)
			: createSyntaxError(fatalError!, text);
	}

	throw firstError!;
}

/**
 * Preserves the Oxc diagnostic as the cause. When present, the first label
 * supplies `loc` and the `(line:column)` suffix on the first line.
 */
export function createSyntaxError(
	error: Diagnostic,
	text: string
): SyntaxError {
	const [label] = error.labels;

	if (!label) {
		return new SyntaxError(error.message, { cause: error });
	}

	const loc = getLocation(text, label);
	const message = error.message.replace(
		/^[^\n]*/,
		(firstLine) => `${firstLine} (${loc.start.line}:${loc.start.column})`
	);

	return Object.assign(new SyntaxError(message, { cause: error }), { loc });
}

/**
 * Reports a syntax error at the supplied range when Oxc accepts TypeScript that
 * Prettier can’t format as written.
 */
export function createTypeScriptError(
	range: { end: number; start: number },
	reason: string,
	text: string
): SyntaxError {
	const label = { end: range.end, message: null, start: range.start };
	const loc = getLocation(text, label);
	const diagnostic: Diagnostic = {
		labels: [label],
		message: `[standard-config] Failed to parse TypeScript (${loc.start.line}:${loc.start.column}). ${reason}`,
	};

	return Object.assign(
		new SyntaxError(diagnostic.message, { cause: diagnostic }),
		{ loc }
	);
}

/**
 * Reports where Oxc read `<!--` or `-->` as a line comment in TypeScript.
 */
function createHTMLCommentError(comment: Comment, text: string): SyntaxError {
	const delimiter = text.startsWith('<!--', comment.start) ? '<!--' : '-->';

	return createTypeScriptError(
		comment,
		`The Oxc parser read \`${delimiter}\` as a line comment where TypeScript expects operators`,
		text
	);
}

/**
 * Lists each language’s source types before moving to the next language.
 */
function getAttempts(
	text: string,
	filepath: string | undefined,
	language: OxcLanguage
): Attempt[] {
	const sourceTypes = getSourceTypes(filepath);

	return getLanguages(text, filepath, language).flatMap((lang) =>
		sourceTypes.map((sourceType) => ({ lang, sourceType }))
	);
}

/**
 * Selects JSX for JavaScript. For TypeScript, orders the parsing modes by path
 * and source text to match Prettier’s built-in `typescript` parser.
 */
export function getLanguages(
	text: string,
	filepath: string | undefined,
	language: OxcLanguage
): Array<Attempt['lang']> {
	if (language === 'js') {
		return ['jsx'];
	}

	if (filepath !== undefined) {
		// Try regular TypeScript too because Prettier accepts implementations
		// in declaration files.
		if (isDeclarationFile(filepath)) {
			return ['dts', 'ts'];
		}

		// The built-in parser takes the extension from the text after the last
		// dot, or the whole path when it has no dot.
		if (/(?:^|\.)[cm]?ts$/i.test(filepath)) {
			return ['ts'];
		}

		// The built-in parser reads TypeScript in JavaScript files with JSX.
		if (/(?:^|\.)(?:[cm]?js|jsx|tsx)$/i.test(filepath)) {
			return ['tsx'];
		}
	}

	return JSX_PATTERNS.some((pattern) => pattern.test(text))
		? ['tsx', 'ts']
		: ['ts', 'tsx'];
}

/**
 * Matches declaration file names case-sensitively, as TypeScript does. Only
 * `.ts` allows extra extensions, as in `foo.d.module.css.ts`.
 */
function isDeclarationFile(filepath: string): boolean {
	if (!filepath.endsWith('.ts')) {
		return filepath.endsWith('.d.cts') || filepath.endsWith('.d.mts');
	}

	const separator = Math.max(
		filepath.lastIndexOf('/'),
		filepath.lastIndexOf('\\')
	);

	return filepath.includes('.d.', separator + 1);
}

/**
 * Selects module or CommonJS by extension, defaulting to both in that order.
 */
function getSourceTypes(
	filepath: string | undefined
): Array<Attempt['sourceType']> {
	if (filepath !== undefined && /\.m[jt]s$/i.test(filepath)) {
		return ['module'];
	}

	if (filepath !== undefined && /\.c[jt]s$/i.test(filepath)) {
		return ['commonjs'];
	}

	return ['module', 'commonjs'];
}

/**
 * Returns the one-based start and end positions of a label.
 */
function getLocation(
	text: string,
	label: Pick<Diagnostic['labels'][number], 'end' | 'start'>
): { end: Position; start: Position } {
	return {
		end: getPosition(text, label.end),
		start: getPosition(text, label.start),
	};
}

/**
 * Returns the one-based line and column of an offset, as Prettier reports them.
 */
function getPosition(text: string, offset: number): Position {
	const lines = text.slice(0, offset).split(LINE_BREAK_PATTERN);

	return {
		column: lines.at(-1)!.length + 1,
		line: lines.length,
	};
}

/**
 * Treats diagnostics with `Error` severity as fatal except for `TS1108`.
 * Prettier’s built-in parsers accept top-level `return`.
 */
function isFatalError({ code, severity }: OxcError): boolean {
	return (
		(severity as string) === 'Error' &&
		!(code?.scope === 'TS' && code.name === '1108')
	);
}

/**
 * Checks whether an Oxc line comment starts with an HTML comment delimiter.
 */
function isHTMLComment(comment: Comment, text: string): boolean {
	return comment.type === 'Line' && !text.startsWith('//', comment.start);
}
