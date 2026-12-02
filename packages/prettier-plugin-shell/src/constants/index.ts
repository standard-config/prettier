import { LangVariant } from 'sh-syntax';

export const BASH_VARIANT = LangVariant.LangBash;

export const BATS_VARIANT = LangVariant.LangBats;

export const BURST_BUFFER_DIRECTIVE_PATTERN =
	/^[ \t]*#(?:BB(?:_LUA)?|DW)(?=[ \t]|$)/;

export const COBALT_DIRECTIVE_PATTERN = /^[ \t]*#COBALT /;

export const COBALT_HEADER_PATTERN = /^#![^\n]*\n#COBALT ./s;

export const DIRECTIVE_PATTERN =
	/^(?:-\*-|bats$|bats[ \t]+file_tags=|bats[ \t]+test_tags=|dotenv-linter:|endregion(?:[ \t]|$)|region(?:[ \t]|$)|shellcheck(?:[ \t]|$)|SPDX-[A-Za-z-]+:|vi:|vim:)/;

export const IGNORE_MARKER_PATTERN = /^#[ \t]*prettier-ignore$/;

export const LEADING_TRIVIA_LINE_PATTERN = /^[ \t]*(?:#(?<comment>.*)|\\)?$/s;

export const LOADLEVELER_ASSIGNMENT_PATTERN =
	/^[ \t]*#[ \t]*@[ \t]*[A-Za-z]\w*[ \t]*=/;

export const MARK_PREFIX = 'prettier_plugin_shell_mark_';

export const MKSH_VARIANT = LangVariant.LangMirBSDKorn;

// PBS directives, including disabled forms, whose trailing backslash Torque
// reads as a continuation onto the next line
export const PBS_DIRECTIVE_PATTERN = /^[# \t]*PBS[ \t]*["']?-/;

export const PRESERVED_COMMENT_PREFIX_PATTERN = /^#[#:]/;

export const PRAGMA_PATTERN = /^@(?:format|prettier)$/;

// Scheduler directives, including forms disabled by spaces or extra `#` markers
export const SCHEDULER_DIRECTIVE_PATTERN =
	/^[# \t]*(?:(?:BSUB|COBALT|MSUB|OAR|PBS|PJM|SBATCH)[ \t]*["']?-|@[ \t]*(?:[A-Za-z]\w*[ \t]*=|[Qq][Uu][Ee][Uu][Ee][ \t]*$)|BB_LUA(?:[ \t]+\w+[ \t]*=|[ \t]*$)|(?:BB|DW)[ \t]+(?:create_persistent|destroy_persistent|jobdw|persistentdw|stage_in|stage_out|swap)(?:[ \t]|$)|SBATCH[ \t]+[Hh][Ee][Tt][Jj][Oo][Bb](?:[ \t]|$)|\$[ \t]*-[A-Za-z]|(?:flux|FLUX):)/;

export const ZSH_COMPLETION_HEADER_PATTERN =
	/^[ \t]*#(?:autoload|compdef)(?=[ \t\n]|$)/;
