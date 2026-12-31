import type { CommentUnit } from '@standard-config/utilities/format-comment-block';
import type { CommentSyntax } from '@standard-config/utilities/types';
import {
	formatLeadingParagraph,
	getCommentUnits,
} from '@standard-config/utilities/format-comment-block';
import maskInlineTags, {
	getBlockTagText,
} from '@standard-config/utilities/inline-tags';
import { hasPhysicalNextLineSuppression } from '@standard-config/utilities/line-suppressions';
import parseMarkdown, {
	hasOnlyParagraphs,
} from '@standard-config/utilities/parse-markdown';

type DocCommentOptions = {
	openingLine: string;
	syntax: CommentSyntax;
	tabWidth: number;
	toLine: (text: string) => string;
};

type Section = {
	lines: string[];
	preserveFrom?: number;
	tag?: string;
};

type TagPurpose = 'quote' | 'reflow';

// TypeScript aligns continuation lines with the description for simple
// parameters and return values. Other tags can use the comment’s margin.
const ALIGNED_TAGS = new Set(['arg', 'argument', 'param', 'return', 'returns']);

// Punctuation can end a tag name in prose. Exclude scoped package names.
const AMBIGUOUS_TAG_PATTERN =
	/(?<!\S)@[A-Za-z][\w-]*(?![$\p{ID_Continue}/-]|$)/u;

// TypeScript can start a tag at a scoped package name, even in a code span.
export const DOC_TAG_PATTERN = /(?<!\S)@\S/;

// Even outside paragraph text, a tag can introduce a type or an import.
const EMBEDDED_TAG_PATTERN = /\s@[A-Za-z][\w-]*(?=[\s[{])/;

const INDENTED_LINE_PATTERN = /^\*(?: [ \t]|\t)/;

const NAMED_TAGS = new Set([
	'arg',
	'argument',
	'callback',
	'param',
	'prop',
	'property',
	'template',
	'typeParam',
	'typedef',
]);

// Only named tags can use a dash as a description separator.
const NAME_SEPARATOR_PATTERN = /^-(?:[ \t]+|$)/;

// TypeScript ends a tag name at punctuation such as a colon, but allows hyphens
// and identifier characters in longer names.
const PRESERVED_TAG_PATTERN = /(?<!\S)@(author|see)(?![$\p{ID_Continue}-])/iu;

// Only split a section where the tag’s contents have a clear boundary.
const TAG_PATTERN = /^@([A-Za-z][\w-]*)(?=[\s[{]|$)/;

// TypeScript can read types without braces. Imports, examples, and defaults can
// also contain significant spaces or line breaks.
const VERBATIM_TAGS = new Set([
	'augments',
	'default',
	'defaultvalue',
	'enum',
	'example',
	'extends',
	'implements',
	'import',
	'satisfies',
	'this',
	'type',
]);

// Check the whole paragraph before splitting it at a tag. TypeScript can read
// multi-line types even inside Markdown link labels or inline math.
function createDocSyntax(
	syntax: CommentSyntax,
	keepFirstLine: boolean,
	{ lines: contents, preserveFrom = Number.POSITIVE_INFINITY }: Section
): CommentSyntax {
	// TypeScript can read the first tag even inside a code span. From then on,
	// line breaks affect whether backticks hide later tags and links, even in
	// subsequent paragraphs.
	const summary = contents.join('\n');
	const firstTag = summary.search(DOC_TAG_PATTERN);
	const hasLaterTag =
		firstTag !== -1 && hasTagOrLink(summary.slice(firstTag + 1));

	return {
		...syntax,
		preserveFrom,
		tabSeparator: true,
		isLineKept: (texts, index, lines) =>
			(keepFirstLine && index === 0) ||
			syntax.isLineKept(texts, index, lines),
		isUnsafeReflow: (lines) =>
			lines.some(
				(line) =>
					EMBEDDED_TAG_PATTERN.test(line) ||
					(hasLaterTag && line.includes('`') && hasTagOrLink(line))
			) || syntax.isUnsafeReflow?.(lines) === true,
	};
}

/**
 * Formats the opening line, summary, and block tags in JSDoc and TSDoc.
 */
export default function formatDocComment(
	contents: ReadonlyArray<string>,
	options: DocCommentOptions
): CommentUnit[] {
	const { openingLine, tabWidth, toLine } = options;
	const lines: CommentUnit[] = [];
	const sections = splitSections(contents);
	let firstEnd = 0;

	for (const [index, section] of sections.entries()) {
		const previous = sections[index - 1];
		const followsSuppression =
			previous !== undefined &&
			hasPhysicalNextLineSuppression(toLine(previous.lines.at(-1)!));

		if (
			previous &&
			lines.at(-1) !== '*' &&
			!followsSuppression &&
			(section.tag !== previous.tag ||
				endsWithQuote(previous, tabWidth) ||
				endsWithSuppressedBlankLine(previous, toLine))
		) {
			lines.push('*');
		}

		lines.push(...formatSection(section, options, followsSuppression));

		if (index === 0) {
			firstEnd = lines.length;
		}
	}

	if (openingLine !== '') {
		// A tag anywhere on the opening line can set the hover margin for later
		// tags too. Check the indentation that remains at the start of each
		// unit, including list items, after joining continuation lines.
		const end = DOC_TAG_PATTERN.test(contents[0]!)
			? lines.length
			: firstEnd;
		const keepOpeningLine = lines.slice(1, end).some((unit) => {
			const start = typeof unit === 'string' ? unit : unit.parts[0]!;
			return INDENTED_LINE_PATTERN.test(start);
		});

		if (keepOpeningLine) {
			const first = formatSection(sections[0]!, options, true);
			return [openingLine, ...first.slice(1), ...lines.slice(firstEnd)];
		}
	}

	return ['/**', ...lines];
}

// The first word sets the hover margin. When that margin differs from the usual
// gutter, indentation can be literal or start a separate list item.
function isUnsafeSummaryJoin(line: string, insideCode: boolean): boolean {
	return (
		INDENTED_LINE_PATTERN.test(line) &&
		(insideCode || !hasOnlyParagraphs([line.slice(1).trimStart()]))
	);
}

// Removing a blank line could move a suppression onto the next tag.
function endsWithSuppressedBlankLine(
	{ lines }: Section,
	toLine: DocCommentOptions['toLine']
): boolean {
	return (
		lines.at(-1) === '' &&
		hasPhysicalNextLineSuppression(
			toLine(lines.findLast((line) => line !== '')!)
		)
	);
}

// Repeated tags normally stay together. Check the preceding section on its own
// because Markdown can include the next tag in the quoted paragraph.
function endsWithQuote({ lines, tag }: Section, tabWidth: number): boolean {
	if (!lines.some((line) => line.includes('>'))) {
		return false;
	}

	// A multi-line type can close on a line starting with `>`. Check the
	// complete declaration before looking for a quote in the description.
	const tagText = lines
		.join('\n')
		.slice(tag!.length + 1)
		.trimStart();
	const description = splitTagText(tag!, tagText, 'quote')?.text ?? tagText;

	if (!description.includes('>')) {
		return false;
	}

	const [first, ...rest] = description.split('\n');
	const { contents } = getDescription(tag!, first!, rest, tabWidth);
	return (
		parseMarkdown(maskInlineTags(contents)).at(-1)?.type === 'blockquote'
	);
}

/**
 * Treats one tab immediately after `*` as a separator. Tag detection and
 * summary wrapping must agree on where a code fence ends.
 */
export function stripTabSeparators(
	contents: ReadonlyArray<string>
): ReadonlyArray<string> {
	return contents.some((line) => line.startsWith('\t'))
		? contents.map((line) => line.replace(/^\t/, ''))
		: contents;
}

/**
 * Splits a documentation comment into its description and block tags. Tags in
 * code, links, or tables don’t start new sections.
 */
function splitSections(contents: ReadonlyArray<string>): Section[] {
	if (!contents.some((line) => DOC_TAG_PATTERN.test(line))) {
		return [{ lines: [...contents] }];
	}

	const markdown = stripTabSeparators(contents);
	const { ambiguous, texts } = getBlockTagText(markdown);
	const sections: Section[] = [{ lines: [] }];

	for (const [index, content] of contents.entries()) {
		// Keep the original column when deciding whether a tag starts a line.
		const text =
			markdown[index] === content ? texts[index]! : `\t${texts[index]!}`;
		const preserved = PRESERVED_TAG_PATTERN.exec(text);
		const tag =
			preserved?.index === 0 ? preserved[1] : TAG_PATTERN.exec(text)?.[1];

		if (tag) {
			sections.push({ lines: [], tag });
		}

		const section = sections.at(-1)!;

		// A newline can separate a tag from its type. In a tag description,
		// even the final word can become a new tag after wrapping.
		const body = tag ? text.slice(tag.length + 1) : text;
		const line =
			section.tag !== undefined || index < contents.length - 1
				? `${body}\n`
				: body;

		// Markdown can include a tag in a block such as a table. Keep the block
		// intact and protect the possible tag body that follows it.
		if (
			preserved !== null ||
			AMBIGUOUS_TAG_PATTERN.test(line) ||
			(ambiguous.has(index) && TAG_PATTERN.test(content.trimStart()))
		) {
			section.preserveFrom ??= section.lines.length;
		}

		section.lines.push(content);
	}

	return sections[0]!.lines.length > 0 ? sections : sections.slice(1);
}

/**
 * Formats a comment’s description or one block tag with a `*` prefix.
 */
function formatSection(
	section: Section,
	{ openingLine, syntax, tabWidth, toLine }: DocCommentOptions,
	keepFirstLine: boolean
): CommentUnit[] {
	const { lines: contents, preserveFrom, tag } = section;

	if (preserveFrom === 0) {
		return contents.map(toLine);
	}

	if (tag === undefined) {
		const first = contents[0] ?? '';
		const checkJoins =
			openingLine !== '' ||
			/^(?:[ \t]|\{@)/.test(first) ||
			TAG_PATTERN.test(first) ||
			contents.some((line) => line.startsWith('\t'));

		return getCommentUnits(
			contents.map(toLine),
			createDocSyntax(syntax, keepFirstLine, section),
			checkJoins ? { isUnsafeJoin: isUnsafeSummaryJoin } : {}
		);
	}

	const [tagLine = '', ...rest] = contents;

	while (rest.at(-1) === '') {
		rest.pop();
	}

	const lines = [tagLine, ...rest].map(toLine);
	const tagText = tagLine.slice(tag.length + 1).trimStart();

	// Only a description that starts on the tag line can take a hanging indent.
	if (
		!tagText ||
		keepFirstLine ||
		syntax.hasLineSensitiveMarker?.(lines[0]!) === true ||
		VERBATIM_TAGS.has(tag.toLowerCase())
	) {
		return lines;
	}

	const parts = splitTagText(tag, tagText, 'reflow');

	if (!parts) {
		return lines;
	}

	const { name, prefix, text } = parts;
	const tagPrefix = prefix === '' ? `* @${tag}` : `* @${tag} ${prefix}`;

	// A type or name alone doesn’t start the description.
	if (!text) {
		return rest.length > 0 ? lines : [tagPrefix];
	}

	const {
		contents: description,
		indent,
		separator,
	} = getDescription(tag, text, rest, tabWidth);

	// TypeScript includes the dash in the description. Let Markdown keep it
	// with its first word and identify any list items that follow. A dash on
	// its own line stays in the prefix when the prose starts below it.
	const first = description[0]!;
	const paragraph = formatLeadingParagraph(lines, syntax, {
		// The source margin ends before any separator dash. A bracketed name
		// can obscure where the description starts.
		codeSpanMargin:
			!prefix || (ALIGNED_TAGS.has(tag) && !name?.startsWith('['))
				? lines[0]!.slice(0, -text.length)
				: undefined,
		contents:
			first && separator
				? [separator + first, ...description.slice(1)]
				: description,
		continuation: `* ${indent}`,
		prefix: `${tagPrefix} ${first ? '' : separator}`,
	});

	if (
		!paragraph ||
		(preserveFrom !== undefined && paragraph.last >= preserveFrom)
	) {
		return lines;
	}

	// TypeScript uses the first word of the description to align later blocks
	// in hover text. Keep that word on the same line as an opening inline link
	// and any separator dash. Leave existing breaks and padding in place.
	if (rest.slice(paragraph.last).some((line) => /^[ \t]/.test(line))) {
		if (
			!first ||
			lines[0]!.trimEnd() !==
				`${tagPrefix} ${separator}${first}`.trimEnd()
		) {
			return lines;
		}

		if (first.startsWith('{@')) {
			const { parts } = paragraph.unit;
			const opening = parts.slice(0, 2).join(' ');

			if (!lines[0]!.startsWith(opening)) {
				return lines;
			}

			parts.splice(0, 2, opening);
		}
	}

	// TypeScript can read tags in link labels and math.
	const leading = description.slice(0, paragraph.last + 1);
	const prose = leading.join('\n');

	if (
		EMBEDDED_TAG_PATTERN.test(prose) ||
		(hasTagOrLink(prose) &&
			(leading.some(hasOddBackticks) ||
				paragraph.unit.parts.some(hasOddBackticks))) ||
		rest
			.slice(0, paragraph.last)
			.some((line) => TAG_PATTERN.test(line.trimStart()))
	) {
		return lines;
	}

	return [paragraph.unit, ...lines.slice(paragraph.last + 1)];
}

function hasTagOrLink(text: string): boolean {
	return DOC_TAG_PATTERN.test(text) || text.includes('{@');
}

// In a tag description, TypeScript toggles tag recognition at each backtick and
// resets it at a newline. Check both the lines we join and the parts Prettier
// can put on separate lines.
function hasOddBackticks(text: string): boolean {
	if (!text.includes('`')) {
		return false;
	}

	// TypeScript ignores backticks in a link label only if it reads the link.
	// Check each side separately. An odd count before the opening brace can
	// make the whole link literal text.
	return text
		.split(/\{@link(?:code|plain)?\s[^`}\n]*`[^}\n]*\}/)
		.some((part) => (part.match(/`/g)?.length ?? 0) % 2 === 1);
}

function getDescription(
	tag: string,
	text: string,
	rest: string[],
	tabWidth: number
) {
	const indent = ' '.repeat(Math.min(tabWidth, 4));
	// Without a name, a leading dash belongs to the Markdown description.
	const separator = NAMED_TAGS.has(tag)
		? (NAME_SEPARATOR_PATTERN.exec(text)?.[0] ?? '')
		: '';
	// A list or example can align with the description, which can move when the
	// tag wraps. Ignore alignment when finding the end of the first paragraph
	// and keep the original lines below it. A dash at the end of the tag line
	// can start a list in hover text. Only the two columns of the list marker
	// count toward the example’s alignment.
	const first = text.slice(separator.length);
	const contents = [
		first,
		...rest.map((line, index) =>
			!first && index === 0
				? line.slice(
						Math.min(indent.length, 2, /^ */.exec(line)![0].length)
					)
				: line.trimStart()
		),
	];
	return { contents, indent, separator: separator && '- ' };
}

/**
 * Separates the type and name on the tag line from the description. Returns
 * `undefined` when the boundary is unclear.
 */
function splitTagText(tag: string, tagText: string, purpose: TagPurpose) {
	let name: string | undefined;
	let rest = tagText;
	const prefixes: string[] = [];

	if (rest.startsWith('{') && !rest.startsWith('{@')) {
		const end = findClosingBracket(rest, purpose);

		if (end === -1) {
			return undefined;
		}

		prefixes.push(rest.slice(0, end + 1));
		rest = rest.slice(end + 1).trimStart();
	}

	if (NAMED_TAGS.has(tag) && !rest.startsWith('{@')) {
		name = findTagName(tag, rest, purpose);

		// A qualified name can continue after whitespace. A brace touching the
		// name can start a type or belong to a path such as `path/{id}`.
		if (
			name === undefined ||
			(!name.startsWith('[') &&
				(name.includes('{') ||
					name.endsWith('.') ||
					name.endsWith('[') ||
					(name.endsWith('[]') &&
						/^\s+\./.test(rest.slice(name.length)))))
		) {
			return undefined;
		}

		// A modifier or default can extend a declaration past the first space.
		// Check only the names because the description can also contain words
		// such as “in” after a comma.
		if (
			tag === 'template' &&
			(/(?:^|,\s*)(?:\[|(?:const|in|out)$)/.test(name) ||
				rest.slice(name.length).trimStart().startsWith(','))
		) {
			return undefined;
		}

		if (name) {
			prefixes.push(name);
			rest = rest.slice(name.length).trimStart();

			// TypeScript accepts a parameter type after the name as well.
			if (
				prefixes.length === 1 &&
				rest.startsWith('{') &&
				!rest.startsWith('{@')
			) {
				const end = findClosingBracket(rest, purpose);

				if (end === -1) {
					return undefined;
				}

				prefixes.push(rest.slice(0, end + 1));
				rest = rest.slice(end + 1).trimStart();
			}
		}
	}

	return { name, prefix: prefixes.join(' '), text: rest };
}

/**
 * Returns the name at the start of a block tag’s text, such as an optional name
 * in brackets or the list of type parameters of `@template`.
 */
function findTagName(
	tag: string,
	text: string,
	purpose: TagPurpose
): string | undefined {
	if (text.startsWith('[')) {
		const end = findClosingBracket(text, purpose);

		// Until the bracket closes, the default can span the rest of the line.
		return end === -1 ? undefined : text.slice(0, end + 1);
	}

	const pattern = tag === 'template' ? /^[^\s,]+(?:\s*,\s*[^\s,]+)*/ : /^\S+/;

	return pattern.exec(text)?.[0] ?? '';
}

/**
 * Returns the matching bracket’s offset, or `-1` if the bracket is missing or
 * the token boundary is unclear. Adding a space can change a default value or
 * split a placeholder from its extension, as in `{name}.txt`.
 */
function findClosingBracket(text: string, purpose: TagPurpose): number {
	const [opening] = text;
	const closing = opening === '{' ? '}' : ']';
	let depth = 0;
	let quote: string | undefined;

	for (let index = 0; index < text.length; index += 1) {
		const character = text[index];

		if (quote) {
			if (character === '\\') {
				index += 1;
			} else if (character === quote) {
				quote = undefined;
			}
		} else if (
			purpose === 'reflow' &&
			opening === '[' &&
			(character === '/' || character === '\\')
		) {
			// A default expression can contain `]`. The apparent end of the
			// parameter name can help locate a block quote, but it’s unsafe to
			// reflow the tag.
			return -1;
		} else if (
			character === '"' ||
			character === "'" ||
			character === '`'
		) {
			quote = character;
		} else if (character === opening) {
			depth += 1;
		} else if (character === closing) {
			depth -= 1;

			if (depth === 0) {
				return index + 1 === text.length || /\s/.test(text[index + 1]!)
					? index
					: -1;
			}
		}
	}

	return -1;
}
