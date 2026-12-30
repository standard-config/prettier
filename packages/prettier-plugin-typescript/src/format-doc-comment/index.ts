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

// Require a tag boundary to avoid treating `@scope/package` and `@decorator()`
// as block tags.
const TAG_PATTERN = /^@([A-Za-z][\w-]*)(?=[\s{]|$)/;

// TypeScript can read a tag inside Markdown. Keep its line in place even when
// splitting the section there would break the surrounding markup.
function createDocSyntax(
	syntax: CommentSyntax,
	preserveFrom = Number.POSITIVE_INFINITY
): CommentSyntax {
	return {
		...syntax,
		isLineKept: (texts, index, lines) =>
			index >= preserveFrom ||
			TAG_PATTERN.test(texts[index]!) ||
			syntax.isLineKept(texts, index, lines),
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
	const [, text] = splitTagText(
		tag!,
		first!.slice(tag!.length + 1).trimStart()
	);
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
	if (
		!contents.some(
			(line) => TAG_PATTERN.test(line) || PRESERVED_TAG_PATTERN.test(line)
		)
	) {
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

		// A tag after prose can share its line with another tag. Keep the rest
		// of this section without inserting a break before that line.
		if (preserved) {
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
		// TypeScript rejects a line break after `from` in an `@import` tag.
		['example', 'import'].includes(tag.toLowerCase()) ||
		(tagText.startsWith('{') && findClosingBracket(tagText) === -1)
	) {
		return lines;
	}

	const [prefix, text] = splitTagText(tag, tagText);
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
		// Reflow could join an indented tag to prose. A tag in a later
		// example doesn’t affect this paragraph.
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
	const contents = [
		text.slice(separator.length),
		...rest.map((line) =>
			line.startsWith(indent) ? line.slice(indent.length) : line
		),
	];
	return { contents, indent, separator: separator && '- ' };
}

/**
 * Splits the text of a block tag into the type and name that stay on its first
 * line and the description that follows them.
 */
function splitTagText(tag: string, tagText: string): [string, string] {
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

		if (name) {
			prefixes.push(name);
			rest = rest.slice(name.length).trimStart();
		}
	}

	return [prefixes.join(' '), rest];
}

/**
 * Returns the name at the start of a block tag’s text, such as an optional name
 * in brackets or the list of type parameters of `@template`.
 */
function findTagName(tag: string, text: string): string {
	if (text.startsWith('[')) {
		const end = findClosingBracket(text);

		if (end !== -1) {
			return text.slice(0, end + 1);
		}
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
