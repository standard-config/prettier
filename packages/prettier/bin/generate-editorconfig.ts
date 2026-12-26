import type {
	EditorConfigProperties,
	EditorConfigSection,
} from '@standard-config/utilities/types';
import { SHELL_HOOK_DIRECTORY_NAMES } from '@standard-config/utilities/constants';
import createGlobSet from '@standard-config/utilities/create-glob-set';
import assert from 'node:assert/strict';
import { lstatSync, readFileSync, writeFileSync } from 'node:fs';
import { getSupportInfo } from 'prettier';
import {
	languages as shellLanguages,
	options as shellOptions,
} from 'prettier-plugin-shell';
import BASE_CONFIG from '../src/base-config/index.ts';
import {
	GLOB_SET_MARKDOWN,
	GLOB_SET_MDX,
	GLOB_SET_YAML,
} from '../src/constants/index.ts';

const { shTabWidth, shUseTabs, tabWidth, useTabs } = BASE_CONFIG;

const defaultIndentation: EditorConfigProperties = {
	indent_size: tabWidth!,
	indent_style: useTabs ? 'tab' : 'space',
};

const defaults: EditorConfigProperties = {
	/* oxlint-disable-next-line unicorn/text-encoding-identifier-case */
	charset: 'utf-8',
	end_of_line: 'lf',
	...defaultIndentation,
	insert_final_newline: true,
	trim_trailing_whitespace: true,
};

/**
 * The shell plugin indents every file it formats with its own options.
 */
const shellIndentation: EditorConfigProperties = {
	indent_size: shTabWidth ?? shellOptions.shTabWidth.default,
	indent_style:
		(shUseTabs ?? shellOptions.shUseTabs.default) ? 'tab' : 'space',
};

// Prettier recognizes dotless file names such as `Jakefile` before checking for
// hooks. The exceptions cover ASCII case variants of those names.
const { languages } = await getSupportInfo();

const hookDirectories = `**/${groupPatterns(SHELL_HOOK_DIRECTORY_NAMES)}`;

const hookExceptions = createGlobSet(
	'*.*',
	languages
		.flatMap(({ filenames = [] }) => filenames)
		.filter((name) => !name.includes('.'))
).map((pattern) =>
	pattern.replaceAll(
		/[a-z]/gi,
		(letter) => `[${letter.toUpperCase()}${letter.toLowerCase()}]`
	)
);

const shellPatterns = createGlobSet(
	...shellLanguages.flatMap(({ extensions = [], filenames = [] }) => [
		extensions.map((extension) => `*${extension}`),
		filenames,
	])
);

const sections: EditorConfigSection[] = [
	['Hooks', [`${hookDirectories}/*`], shellIndentation],
	[
		'Hook Exceptions',
		[`${hookDirectories}/${groupPatterns(hookExceptions)}`],
		defaultIndentation,
	],
	[
		'Markdown',
		createGlobSet(GLOB_SET_MARKDOWN, GLOB_SET_MDX),
		{
			indent_style: 'space',
		},
	],
	['Shell', shellPatterns, shellIndentation],
	[
		'YAML',
		GLOB_SET_YAML,
		{
			indent_size: 2,
			indent_style: 'space',
		},
	],
];

const formattedSections = sections.map(
	([label, patterns, properties]) =>
		`# ${label}\n${formatSection(patterns, properties)}`
);

const content = `${['root = true', formatSection(['*'], defaults), ...formattedSections].join('\n\n')}\n`;

const file = new URL('../../../.editorconfig', import.meta.url);

if (process.argv.includes('--check')) {
	assert.ok(lstatSync(file).isFile());
	assert.equal(readFileSync(file, 'utf8'), content);
} else {
	writeFileSync(file, content);
}

/**
 * Formats glob patterns and their properties as an EditorConfig section.
 */
function formatSection(
	patterns: ReadonlyArray<string>,
	properties: EditorConfigProperties
): string {
	const lines = [`[${groupPatterns(patterns)}]`];

	for (const [key, value] of Object.entries(properties)) {
		lines.push(`${key} = ${value}`);
	}

	return lines.join('\n');
}

/**
 * Returns a single glob unchanged or groups multiple globs in braces.
 */
function groupPatterns(patterns: ReadonlyArray<string>): string {
	if (patterns.length === 1) {
		return patterns[0]!;
	}

	return `{${patterns.join(',')}}`;
}
