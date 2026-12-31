// Tools read these directives from block comments. Convert line comments with
// `eslint-disable`, `eslint-enable`, or configuration directives such as
// `global` to the block form ESLint reads. Treat `eslint-env` like the other
// configuration directives, even though flat config ignores it or reports it as
// unsupported. Only convert `eslint` before a rule setting so ESLint won’t
// parse prose as configuration.
export const BLOCK_DIRECTIVE_PATTERN =
	/^(?:@jsx(?:Frag|ImportSource|Runtime)?\b|@ts-(?:expect-error|ignore)|(?:biome-ignore|eslint-disable-(?:next-)?line|oxlint-disable-(?:next-)?line)\b|(?:c8|istanbul|v8)[ \t]+ignore\b|eslint[ \t]+(?:"[^"]*"|'[^']*'|[\w@/-]+)[ \t]*:(?=[ \t]*\S)|(?:eslint|oxlint)-(?:disable|enable)\b(?!-)|(?:eslint-env|exported|globals?)(?=[ \t]|$)|node:coverage\b|prettier-ignore$)/;

// ESLint’s configuration comments start with these names.
export const CONFIGURATION_COMMENT_PATTERN =
	/^(?:eslint(?:-env)?|exported|globals?)(?=[ \t]|$)/i;

// Vitest’s coverage converter reads hints anywhere on a source line.
export const COUNTED_COVERAGE_PATTERN =
	/(?:c8|istanbul|node:coverage|v8)[^\S\n]+ignore[^\S\n]+next[^\S\n]+\d+(?=\W|$)/i;

export const COVERAGE_RANGE_PATTERN =
	/(?:c8|istanbul|node:coverage|v8)\s+ignore\s+(?:start|stop)(?=\W|$)/i;

export const FALL_THROUGH_PATTERN = /falls?\s?through/iu;

// TypeScript only reads triple-slash directives before the first code token.
export const LEADING_COMMENTS_PATTERN =
	/^(?:#!.*)?(?:\s|\/\/.*|\/\*[\s\S]*?\*\/)*/;

export const LEGAL_TAG_PATTERN = /@(?:license|preserve)\b/i;

// Keep these directives in `//` form. Source map readers differ in which
// whitespace they accept after `#` or `@`, so allow any amount of ECMAScript
// whitespace there, including none.
export const LINE_DIRECTIVE_PATTERN =
	/^(?:#?(?:end)?region\b|[#@]\s*(?:debugId|source(?:Mapping)?URL)[ \t]*=)/;

export const TOUCHING_BLOCK_COMMENT_BOUNDARY = /(?<=\*\/)(?=\/\*)/;

// TypeScript reads these case-insensitive directives only in `//` comments.
export const TYPESCRIPT_DIRECTIVE_PATTERN =
	/^(?:<(?:amd-dependency|amd-module|reference)\b|@ts-(?:check|nocheck)\b)/i;

export const TYPESCRIPT_SUPPRESSION_PATTERN = /^@ts-(?:expect-error|ignore)/i;

// An `eslint` comment with at most a rule name and colon, or with a quoted rule
// name it doesn’t close, doesn’t finish its rule setting.
export const UNFINISHED_SETTING_PATTERN =
	/^eslint(?:[ \t]+(?:"[^"]*"?|'[^']*'?|[\w@/-]+)(?:[ \t]*:)?)?[ \t]*$/;

// Reflow splits words only at spaces and tabs. Other whitespace within a line
// can hide a directive.
export const UNWRAPPABLE_WHITESPACE_PATTERN = /[^\S \t\n]/;
