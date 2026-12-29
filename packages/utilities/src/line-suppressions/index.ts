import {
	SEMGREP_MARKER_PATTERN,
	SEMGREP_PREVIOUS_LINE_PATTERN,
} from '../constants/index.ts';
import { hasEditorModeline } from '../editor-directives/index.ts';

// Codespell requires punctuation before its directive and reads the words that
// follow on the same line.
const CODESPELL_LINE_PATTERN =
	/[^\p{L}\p{N}_\s]\s*codespell:ignore(?![-\p{L}\p{N}_])/iu;

const CODESPELL_NEXT_LINE_PATTERN =
	/[^\p{L}\p{N}_\s]\s*codespell:ignore-next-line(?![\p{L}\p{N}_])/iu;

const CSPELL_LINE_PATTERN = /\bc?spell(?:-?checker)?::?\s*disable-line\b/i;

const CSPELL_NEXT_LINE_PATTERN = /\bc?spell(?:-?checker)?::?\s*disable-next\b/i;

// CSpell matches range aliases separately from its in-document settings.
const CSPELL_RANGE_PATTERN =
	/\bc?spell(?:-?checker)?::?\s*(?:disable\b(?!-)|enable\b)/i;

const CSPELL_SETTING_PATTERN =
	/\b(?:c?spell|spell-?checker)::?\s*(?:(?:dictionar(?:ies|y)|(?:disable|enable)(?:(?:allow)?compoundwords|casesensitive)|(?:flag|forbid|ignore)(?:-?words?)?|locale?|words?)\b(?!-)|(?:ignore|include)_?reg_?exp\s+\S|language\s\b)/i;

// For `detect-secrets`, both block comment delimiters must be on the same line.
// Neither `U+2028` nor `U+2029` ends that line.
const DETECT_SECRETS_LINE_PATTERN =
	/(?:[#']|\/\/|--) *pragma: ?(?:allow|white)list[ -]secret|\/\* *pragma: ?(?:allow|white)list[ -]secret[^\n\r]*?\*\/[ \t]*$|<!--[# \t]*? *pragma: ?(?:allow|white)list[ -]secret[^\n\r]*?-->[ \t]*$/i;

const DETECT_SECRETS_NEXT_LINE_PATTERN =
	/^[ \t]*(?:(?:[#']|\/\/|--) *pragma: ?allowlist[ -]nextline[ -]secret|\/\* *pragma: ?allowlist[ -]nextline[ -]secret[^\n\r]*?\*\/[ \t]*$|<!--[# \t]*? *pragma: ?allowlist[ -]nextline[ -]secret[^\n\r]*?-->[ \t]*$)/i;

const GITGUARDIAN_LINE_PATTERN = /(?:#|\/\/)[ \t]*ggignore\b/i;

/**
 * Checks for a CSpell range marker or setting read from the rest of the line.
 */
export function hasCSpellDirective(line: string): boolean {
	return (
		CSPELL_RANGE_PATTERN.test(line) ||
		CSPELL_SETTING_PATTERN.test(line) ||
		/\bLocalWords:/i.test(line)
	);
}

/**
 * Checks whether a physical line contains CSpell’s same-line marker.
 */
export function hasCSpellLineSuppression(line: string): boolean {
	return CSPELL_LINE_PATTERN.test(line);
}

/**
 * Checks whether a physical line contains CSpell’s next-line marker.
 */
export function hasCSpellNextLineSuppression(line: string): boolean {
	return CSPELL_NEXT_LINE_PATTERN.test(line);
}

/**
 * Checks for line-sensitive settings and suppressions shared by both plugins.
 */
export function hasSharedLineMarker(line: string): boolean {
	return (
		hasCSpellDirective(line) ||
		hasEditorModeline(line) ||
		hasPhysicalLineSuppression(line)
	);
}

/**
 * Checks for suppressions that must keep their source line intact.
 */
export function hasPhysicalLineSuppression(line: string): boolean {
	return (
		CODESPELL_LINE_PATTERN.test(line) ||
		hasCSpellLineSuppression(line) ||
		DETECT_SECRETS_LINE_PATTERN.test(line) ||
		GITGUARDIAN_LINE_PATTERN.test(line) ||
		/trufflehog:ignore/i.test(line) ||
		SEMGREP_MARKER_PATTERN.test(line) ||
		hasPhysicalNextLineSuppression(line)
	);
}

/**
 * Checks for a next-line suppression. Comment formatting protects only the next
 * physical line, even though CSpell can reach past an empty line.
 */
export function hasPhysicalNextLineSuppression(line: string): boolean {
	return (
		CODESPELL_NEXT_LINE_PATTERN.test(line) ||
		hasCSpellNextLineSuppression(line) ||
		DETECT_SECRETS_NEXT_LINE_PATTERN.test(line) ||
		SEMGREP_PREVIOUS_LINE_PATTERN.test(line)
	);
}
