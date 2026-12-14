import { LangVariant } from 'sh-syntax';

export const BASH_VARIANT = LangVariant.LangBash;

export const BATS_VARIANT = LangVariant.LangBats;

export const DIRECTIVE_PATTERN =
	/^(?:-\*-|bats$|bats[ \t]+file_tags=|bats[ \t]+test_tags=|dotenv-linter:|endregion(?:[ \t]|$)|region(?:[ \t]|$)|shellcheck(?:[\t \u00A0\u2002-\u2009\u200B\u202F]|$)|SPDX-[A-Za-z-]+:|vi:|vim:)/;

// Keep these case variants as written without adding empty comment lines.
// Modelines and names that also occur in prose still match exactly.
export const DIRECTIVE_VARIANT_PATTERN =
	/^(?:bats[ \t]+file_tags=|bats[ \t]+test_tags=|dotenv-linter:|endregion(?:[ \t]|$)|SPDX-[A-Za-z-]+:)/i;

export const IGNORE_MARKER_PATTERN = /^#[ \t]*prettier-ignore$/i;

export const LEADING_TRIVIA_LINE_PATTERN = /^[ \t]*(?:#(?<comment>.*)|\\)?$/s;

export const MARK_PREFIX = 'prettier_plugin_shell_mark_';

export const MKSH_VARIANT = LangVariant.LangMirBSDKorn;

// Torque treats a trailing backslash on these PBS directives as a line
// continuation, even on disabled forms.
export const PBS_DIRECTIVE_PATTERN = /^[# \t]*PBS[ \t]*["']?-/i;

export const PRAGMA_PATTERN = /^@(?:format|prettier)$/;

// Only the lowercase spelling satisfies `requirePragma`. Comment reflow keeps
// the pragma as written in any letter case.
export const PRAGMA_VARIANT_PATTERN = /^@(?:format|prettier)$/i;

export const PRESERVED_COMMENT_PREFIX_PATTERN = /^#[#:]/;

// Keep scheduler directives disabled by spaces or extra `#` markers. For Flux
// and OAR, match only `flux:`, `FLUX:`, and `OAR` so a line starting with
// `Flux:` can wrap as prose.
export const SCHEDULER_DIRECTIVE_PATTERN =
	/^[# \t]*(?:\$[ \t]*-[a-z]|(?:BSUB|MSUB|PBS|PJM|SBATCH)[ \t]*["']?-|(?-i:OAR[ \t]*["']?-|(?:flux|FLUX):)|SBATCH[ \t]+hetjob(?:[ \t]|$))/i;

// ShellCheck skips spaces, tabs, and the Unicode spaces flagged by `SC1018`.
export const SHELLCHECK_WHITESPACE_PATTERN =
	/^[\t \u00A0\u2002-\u2009\u200B\u202F]+(?=shellcheck)/;

export const ZSH_VARIANT = LangVariant.LangZsh;
