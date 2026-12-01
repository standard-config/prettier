const EMACS_MODE_LINE_PATTERN = /-\*-[^\r\n]*-\*-/;
const EMACS_VARIABLE_PATTERN = /^[^\s:]+:/;
const EMACS_VARIABLES_END_PATTERN = /^end:$/i;
const EMACS_VARIABLES_START_PATTERN = /^(.*?)local variables:[ \t]*(.*)$/i;
const MAX_VERSION = 2 ** 31 - 1;
const MIN_VERSION = -(2 ** 31);
const POSITIVE_VERSIONS = { from: 1, to: Number.POSITIVE_INFINITY };
const VIM_PREFIX_HINT = /ex:|vi:|[Vv]im/;
const VIM_PREFIX_PATTERN =
	/(?<=[ \t\f\r\v])ex:|(?:^|(?<=[ \t\f\r\v]))(?:vi:|(?<name>[Vv]im)(?:(?<operator>[<=>])(?<operand>[ \t\f\r\v]*[+-]?\d+|-)?|(?<minimum>\d+))?:)/g;

type Reflow = { end: number; outputStart: number; start: number; text: string };
type VersionRange = { from: number; to: number };

/**
 * Checks for an Emacs mode line delimited by `-*-` markers.
 */
export function hasEmacsModeLine(line: string): boolean {
	return EMACS_MODE_LINE_PATTERN.test(line);
}

/**
 * Checks for an Emacs mode line or a Vim modeline, even without Vim settings.
 */
export function hasEditorModeline(text: string): boolean {
	return hasEmacsModeLine(text) || containsVimModeline(text, false);
}

/**
 * Checks whether Vim or Neovim could attempt to set an option in the text.
 */
export function hasEffectfulVimModeline(text: string): boolean {
	return containsVimModeline(text, true);
}

/**
 * Checks each line for a Vim or Neovim modeline, optionally requiring an option
 * that the editor would try to set.
 */
function containsVimModeline(text: string, requiresPayload: boolean): boolean {
	return (
		VIM_PREFIX_HINT.test(text) &&
		text
			.split(/\r?\n/)
			.some(
				(line) => findVimModeline(line, requiresPayload) !== undefined
			)
	);
}

/**
 * Finds the first possible prefix. An empty payload still matters to reflow,
 * since joining a line to it can create a directive or error.
 */
function findVimModeline(
	line: string,
	requiresPayload: boolean
): number | undefined {
	let vim = [POSITIVE_VERSIONS];
	let neovim = [POSITIVE_VERSIONS];
	let start: number | undefined;

	for (const marker of line.matchAll(VIM_PREFIX_PATTERN)) {
		const payload = line.slice(marker.index + marker[0].length);
		const { minimum, name, operand, operator } = marker.groups!;

		if (name === 'Vim' && !/^[ \t]*set/.test(payload)) {
			continue;
		}

		const number = operand ?? minimum ?? '';
		const condition = getVersionRange(operator, number);
		// Vim consumes digits and an optional minus sign. Neovim also allows
		// leading ASCII whitespace and a plus sign before digits
		const vimCondition = /^-?\d*$/.test(number) ? condition : false;
		const neovimCondition = number === '-' ? false : condition;

		if (
			!canReadModeline(vim, vimCondition) &&
			!canReadModeline(neovim, neovimCondition)
		) {
			continue;
		}

		start ??= marker.index;

		if (!requiresPayload || attemptsVimOption(payload)) {
			return start;
		}

		// An editor that accepts this prefix stops here. Only the versions that
		// skipped it can reach the next candidate on the same line
		vim = skipModeline(vim, vimCondition);
		neovim = skipModeline(neovim, neovimCondition);

		if (vim.length === 0 && neovim.length === 0) {
			break;
		}
	}

	return undefined;
}

/**
 * Returns matching editor versions. Outside the signed integer range, readers
 * can disagree on whether the version prefix applies.
 */
function getVersionRange(
	operator: string | undefined,
	operand: string
): VersionRange | undefined {
	const version = Number(operand === '-' ? '' : operand);

	if (version < MIN_VERSION || version > MAX_VERSION) {
		return undefined;
	}

	if (operator === '<') {
		return { from: 1, to: version - 1 };
	}

	if (operator === '=') {
		return { from: version, to: version };
	}

	return {
		from: version + (operator === '>' ? 1 : 0),
		to: Number.POSITIVE_INFINITY,
	};
}

/**
 * Checks whether any remaining editor version could accept the prefix.
 */
function canReadModeline(
	versions: VersionRange[],
	condition: VersionRange | false | undefined
): boolean {
	return (
		condition !== false &&
		versions.some(
			({ from, to }) =>
				condition === undefined ||
				Math.max(from, condition.from) <= Math.min(to, condition.to)
		)
	);
}

/**
 * Keeps the editor versions that could skip this prefix and read a later one.
 */
function skipModeline(
	versions: VersionRange[],
	condition: VersionRange | false | undefined
): VersionRange[] {
	if (!condition) {
		return versions;
	}

	return versions.flatMap(({ from, to }) => {
		const remaining: VersionRange[] = [];

		if (from < condition.from) {
			remaining.push({ from, to: Math.min(to, condition.from - 1) });
		}

		if (to > condition.to) {
			remaining.push({ from: Math.max(from, condition.to + 1), to });
		}

		return remaining;
	});
}

/**
 * Checks whether Vim would try to set an option after the prefix. It skips
 * empty segments and stops at an unterminated set command.
 */
function attemptsVimOption(text: string): boolean {
	const payload = text.replace(/^[ \t:]*/, '');
	const command = /^(?:se|set) /.exec(payload);
	return command
		? payload.search(/(?<!\\):/) > command[0].length
		: payload !== '';
}

/**
 * Creates a guard when a Vim modeline could try to set an option. For each
 * positive `modelines` value, it compares the modelines in Vim’s scan order.
 */
export function createVimModelineGuard(
	text: string
): ((output: string) => boolean) | undefined {
	const original = getVimModelineLayout(text);
	return original === undefined
		? undefined
		: (output) => original === getVimModelineLayout(output);
}

/**
 * Records modeline text, visibility, and scan order across Vim’s scan windows.
 */
function getVimModelineLayout(text: string): string | undefined {
	if (!VIM_PREFIX_HINT.test(text)) {
		return undefined;
	}

	const lines = text.replace(/\r?\n$/, '').split(/\r?\n/);
	const modelines = [];

	for (const [index, line] of lines.entries()) {
		const start = findVimModeline(line, true);

		if (start === undefined) {
			continue;
		}

		const front = index + 1;
		const back = lines.length - index;

		// Once the front scan reaches this line, it precedes all later
		// candidates. Until then, the tail scan reads those candidates first
		modelines.push([
			line.slice(start),
			Math.min(front, back),
			back < front ? front : 0,
		]);
	}

	// No later candidate can change order with the last one
	const last = modelines.at(-1);

	if (!last) {
		return undefined;
	}

	last.pop();
	return JSON.stringify(modelines);
}

/**
 * Splits a rendered comment edit at modeline lines that stayed as written. The
 * formatter still renders the complete block before choosing its edits.
 */
export function splitVimModelineReflow(
	source: string,
	output: string
): Reflow[] {
	const from = [...source.matchAll(/^[^\n]+/gm)].filter(
		([line]) => findVimModeline(line, true) !== undefined
	);
	const to = [...output.matchAll(/^[^\n]+/gm)].filter(
		([line]) => findVimModeline(line, true) !== undefined
	);

	if (
		from.length !== to.length ||
		from.some(([line], index) => line !== to[index]![0])
	) {
		return [{ end: source.length, outputStart: 0, start: 0, text: output }];
	}

	const reflows: Reflow[] = [];
	let start = 0;
	let outputStart = 0;

	const add = (end: number, outputEnd: number) => {
		const text = output.slice(outputStart, outputEnd);

		if (text !== source.slice(start, end)) {
			reflows.push({ end, outputStart, start, text });
		}
	};

	for (const [index, match] of from.entries()) {
		const counterpart = to[index]!;
		add(match.index, counterpart.index);
		start = match.index + match[0].length;
		outputStart = counterpart.index + counterpart[0].length;
	}

	add(source.length, output.length);
	return reflows;
}

/**
 * Keeps independent changes when applying them all would affect modelines.
 */
export async function keepVimModelineChanges<T>(
	changes: ReadonlyArray<T>,
	preservesModelines: (
		changes: ReadonlyArray<T>
	) => boolean | Promise<boolean>
): Promise<ReadonlyArray<T>> {
	if (changes.length === 0 || (await preservesModelines(changes))) {
		return changes;
	}

	const kept: T[] = [];

	const keepHalves = async (rejected: ReadonlyArray<T>): Promise<void> => {
		if (rejected.length < 2) {
			return;
		}

		const middle = Math.ceil(rejected.length / 2);

		for (const half of [
			rejected.slice(0, middle),
			rejected.slice(middle),
		]) {
			if (await preservesModelines([...kept, ...half])) {
				kept.push(...half);
			} else {
				await keepHalves(half);
			}
		}
	};

	await keepHalves(changes);
	return kept;
}

/**
 * Checks for a complete Emacs file-local variable list whose entries and
 * closing line use the header’s delimiters.
 */
export function hasEmacsLocalVariables(lines: ReadonlyArray<string>): boolean {
	for (const [index, line] of lines.entries()) {
		const header = EMACS_VARIABLES_START_PATTERN.exec(line);

		if (!header) {
			continue;
		}

		const prefix = header[1]!;
		const suffix = header[2]!;

		for (const entry of lines.values().drop(index + 1)) {
			if (!entry.startsWith(prefix) || !entry.endsWith(suffix)) {
				break;
			}

			const variable = entry
				.slice(prefix.length, entry.length - suffix.length)
				.trim();

			if (EMACS_VARIABLES_END_PATTERN.test(variable)) {
				return true;
			}

			if (!EMACS_VARIABLE_PATTERN.test(variable)) {
				break;
			}
		}
	}

	return false;
}
