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
import parseMarkdown from '@standard-config/utilities/parse-markdown';

type DocCommentOptions = {
	syntax: CommentSyntax;
	tabWidth: number;
	toLine: (text: string) => string;
};

type Section = {
	lines: string[];
	preserveFrom?: number;
	tag?: string;
};

// A tag after prose or another tag can still carry a type or an import.
const EMBEDDED_TAG_PATTERN = /\s@[A-Za-z][\w-]*(?=[\s[{])/;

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

// The dash between a name and its description doesn’t start a list.
const NAME_SEPARATOR_PATTERN = /^-(?:[ \t]+|$)/;

// TypeScript ends a tag name at punctuation such as a colon, but allows hyphens
// and identifier characters in longer names.
const PRESERVED_TAG_PATTERN = /(?<!\S)@(author|see)(?![$\p{ID_Continue}-])/iu;

// A type or optional parameter can touch the tag name. Exclude package names
// such as `@scope/package` and calls such as `@decorator()`.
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
	preserveFrom = Number.POSITIVE_INFINITY
): CommentSyntax {
	return {
		...syntax,
		isLineKept: (texts, index, lines) =>
			index >= preserveFrom || syntax.isLineKept(texts, index, lines),
		isUnsafeReflow: (lines) =>
			lines.some((line) => EMBEDDED_TAG_PATTERN.test(line)) ||
			syntax.isUnsafeReflow?.(lines) === true,
	};
}

/**
 * Formats the description and block tags of a JSDoc or TSDoc comment.
 */
export default function formatDocComment(
	contents: ReadonlyArray<string>,
	options: DocCommentOptions
): CommentUnit[] {
	const { tabWidth, toLine } = options;
	const lines: CommentUnit[] = [];
	const sections = splitSections(contents);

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
	}

	return lines;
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

	const [first, ...rest] = lines;
	const tagText = first!.slice(tag!.length + 1).trimStart();
	const text = splitTagText(tag!, tagText)?.[1] ?? '';
	const { contents } = getDescription(text, rest, tabWidth);
	return (
		parseMarkdown(maskInlineTags(contents)).at(-1)?.type === 'blockquote'
	);
}

/**
 * Splits a documentation comment into its description and block tags. Tags in
 * code, links, or tables don’t start new sections.
 */
function splitSections(contents: ReadonlyArray<string>): Section[] {
	if (!contents.some((line) => line.includes('@'))) {
		return [{ lines: [...contents] }];
	}

	const texts = getBlockTagText(contents);
	const sections: Section[] = [{ lines: [] }];

	for (const [index, content] of contents.entries()) {
		const text = texts[index]!;
		const preserved = PRESERVED_TAG_PATTERN.exec(text);
		const tag =
			preserved?.index === 0 ? preserved[1] : TAG_PATTERN.exec(text)?.[1];

		if (tag) {
			sections.push({ lines: [], tag });
		}

		const section = sections.at(-1)!;

		// Keep the section from an embedded tag onward. The newline can
		// separate the tag from its type.
		const line = index < contents.length - 1 ? `${text}\n` : text;

		if (preserved !== null || EMBEDDED_TAG_PATTERN.test(line)) {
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
	{ lines: contents, preserveFrom, tag }: Section,
	{ syntax, tabWidth, toLine }: DocCommentOptions,
	followsSuppression: boolean
): CommentUnit[] {
	if (preserveFrom === 0) {
		return contents.map(toLine);
	}

	if (tag === undefined) {
		return getCommentUnits(
			contents.map(toLine),
			createDocSyntax(syntax, preserveFrom)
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
		followsSuppression ||
		syntax.hasLineSensitiveMarker?.(lines[0]!) === true ||
		VERBATIM_TAGS.has(tag.toLowerCase()) ||
		(tagText.startsWith('{') && findClosingBracket(tagText) === -1)
	) {
		return lines;
	}

	const parts = splitTagText(tag, tagText);

	if (!parts) {
		return lines;
	}

	const [prefix, text] = parts;
	const tagPrefix = prefix === '' ? `* @${tag}` : `* @${tag} ${prefix}`;

	// A type or name alone doesn’t start the description.
	if (!text) {
		return rest.length > 0 ? lines : [tagPrefix];
	}

	const {
		contents: description,
		indent,
		separator,
	} = getDescription(text, rest, tabWidth);
	const paragraph = formatLeadingParagraph(lines, syntax, {
		contents: description,
		continuation: `* ${indent}`,
		prefix: `${tagPrefix} `,
		separator,
	});

	if (
		!paragraph ||
		(preserveFrom !== undefined && paragraph.last >= preserveFrom) ||
		// TypeScript measures indentation in hover text from the start of
		// the description. Removing padding can flatten the block below.
		(lines[0]!.trimEnd() !==
			`${tagPrefix} ${separator}${description[0]}`.trimEnd() &&
			rest.slice(paragraph.last).some((line) => /^[ \t]/.test(line))) ||
		// TypeScript also reads tags inside Markdown link labels and math.
		EMBEDDED_TAG_PATTERN.test(
			description.slice(0, paragraph.last + 1).join('\n')
		) ||
		rest
			.slice(0, paragraph.last)
			.some((line) => TAG_PATTERN.test(line.trimStart()))
	) {
		return lines;
	}

	return [paragraph.unit, ...lines.slice(paragraph.last + 1)];
}

function getDescription(text: string, rest: string[], tabWidth: number) {
	const indent = ' '.repeat(Math.min(tabWidth, 4));
	const separator = NAME_SEPARATOR_PATTERN.exec(text)?.[0] ?? '';
	// A list or example can align with the description. Its column can change
	// when the tag wraps. Ignore alignment when finding the end of the first
	// paragraph and keep the original lines below it. When only the dash fits,
	// the next line’s indentation can start a code block.
	const first = text.slice(separator.length);
	const contents = [
		first,
		...rest.map((line, index) =>
			!first && index === 0
				? line.slice(
						Math.min(indent.length, /^ */.exec(line)![0].length)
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
function splitTagText(
	tag: string,
	tagText: string
): [string, string] | undefined {
	let rest = tagText;
	const prefixes: string[] = [];

	// The caller keeps tags as written when their type doesn’t close.
	if (rest.startsWith('{') && !rest.startsWith('{@')) {
		const end = findClosingBracket(rest);

		prefixes.push(rest.slice(0, end + 1));
		rest = rest.slice(end + 1).trimStart();
	}

	if (NAMED_TAGS.has(tag) && !rest.startsWith('{@')) {
		const name = findTagName(tag, rest);

		// A brace touching the name can start a type or be part of the text
		// itself, as in `path/{id}`. Keep the original boundary.
		if (
			name === undefined ||
			(!name.startsWith('[') && name.includes('{'))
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
			if (rest.startsWith('{') && !rest.startsWith('{@')) {
				const end = findClosingBracket(rest);

				if (end === -1) {
					return undefined;
				}

				prefixes.push(rest.slice(0, end + 1));
				rest = rest.slice(end + 1).trimStart();
			}
		}
	}

	return [prefixes.join(' '), rest];
}

/**
 * Returns the name at the start of a block tag’s text, such as an optional name
 * in brackets or the list of type parameters of `@template`.
 */
function findTagName(tag: string, text: string): string | undefined {
	if (text.startsWith('[')) {
		const end = findClosingBracket(text);

		// Until the bracket closes, the default can span the rest of the line.
		return end === -1 ? undefined : text.slice(0, end + 1);
	}

	const pattern = tag === 'template' ? /^[^\s,]+(?:\s*,\s*[^\s,]+)*/ : /^\S+/;

	return pattern.exec(text)?.[0] ?? '';
}

/**
 * Returns the offset of the bracket matching the one at the start of the text,
 * or `-1` if none is found. Skips quoted text without treating escaped quotes
 * as closing quotes.
 */
function findClosingBracket(text: string): number {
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
				return index;
			}
		}
	}

	return -1;
}
