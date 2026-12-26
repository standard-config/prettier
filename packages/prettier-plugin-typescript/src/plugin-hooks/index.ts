import type { Parser, ParserOptions } from 'prettier';
import type {
	ParserHookName,
	PluginWithParsers,
	ResolvedPriorParser,
} from '../types/index.d.ts';

/**
 * Creates a resolver for the nearest earlier parser. Both hooks share the
 * result or error of a lazy initializer.
 */
export function createPriorParserResolver(
	currentParser: Parser
): (options: ParserOptions) => Promise<ResolvedPriorParser | undefined> {
	const cache = new WeakMap<
		ParserOptions,
		Promise<ResolvedPriorParser | undefined>
	>();

	async function findPriorParser(
		options: ParserOptions
	): Promise<ResolvedPriorParser | undefined> {
		const { plugins } = options;
		const selectedName = options.parser as string;
		let delegatedPlugins = plugins;

		for (let index = plugins.length - 1; index >= 0; index -= 1) {
			const parsers = (
				plugins[index] as Partial<PluginWithParsers> | undefined
			)?.parsers;

			if (!parsers || !Object.hasOwn(parsers, selectedName)) {
				continue;
			}

			const entry = parsers[selectedName];

			if (!entry) {
				continue;
			}

			const parser = typeof entry === 'function' ? await entry() : entry;

			if (parser === currentParser) {
				const currentPlugin = plugins[index];
				delegatedPlugins = plugins.filter(
					(plugin) => plugin !== currentPlugin
				);
				continue;
			}

			assertCompatibleParser(
				selectedName,
				parser,
				currentParser.astFormat
			);

			// Prettier copies location overrides when it reparses a range.
			return {
				active: false,
				locEnd:
					options.locEnd === currentParser.locEnd
						? undefined
						: options.locEnd,
				locStart:
					options.locStart === currentParser.locStart
						? undefined
						: options.locStart,
				parser,
				plugins: delegatedPlugins,
			};
		}

		return undefined;
	}

	return async (options) => {
		let prior = cache.get(options);

		if (!prior) {
			prior = findPriorParser(options);
			cache.set(options, prior);
		}

		return prior;
	};
}

/**
 * Throws when a parser’s AST format is incompatible with this plugin.
 */
function assertCompatibleParser(
	name: string,
	parser: Parser,
	expectedAstFormat: string
): void {
	if (parser.astFormat !== expectedAstFormat) {
		throw new TypeError(
			`[standard-config] Unsupported AST format for the \`${name}\` parser. Expected \`${expectedAstFormat}\`, received \`${parser.astFormat}\``
		);
	}
}

/**
 * Adjusts the shared options in place for the earlier parser’s hook while the
 * callback runs. Calls the fallback if the earlier parser or hook is missing.
 *
 * Restores the plugin list after delegation. Restores each location function
 * unless the hook changed it or parsing succeeded. Explicit overrides carry
 * over to the next hook.
 */
export async function withPriorParserOptions<T>(
	options: ParserOptions,
	prior: ResolvedPriorParser | undefined,
	name: ParserHookName,
	callback: (
		options: ParserOptions,
		parser: Parser,
		hook: NonNullable<Parser[ParserHookName]>
	) => Promise<T> | T,
	fallback?: () => Promise<T> | T,
	retryHook?: Parser['parse']
): Promise<T | undefined> {
	if (!prior) {
		return fallback?.();
	}

	if (prior.active) {
		throw new TypeError('[standard-config] Recursive parser delegation');
	}

	const { locEnd, locStart, plugins } = options;
	const delegatedLocEnd = prior.locEnd ?? prior.parser.locEnd;
	const delegatedLocStart = prior.locStart ?? prior.parser.locStart;
	let parsed = false;

	prior.active = true;

	try {
		options.locEnd = delegatedLocEnd;
		options.locStart = delegatedLocStart;
		options.plugins = prior.plugins;

		const hook = retryHook ?? prior.parser[name];

		if (typeof hook === 'function') {
			const result = await callback(options, prior.parser, hook);
			parsed = name === 'parse';
			return result;
		}
	} finally {
		prior.active = false;
		options.plugins = plugins;

		if (options.locEnd !== delegatedLocEnd) {
			prior.locEnd = options.locEnd;
		} else if (!parsed) {
			options.locEnd = locEnd;
		}

		if (options.locStart !== delegatedLocStart) {
			prior.locStart = options.locStart;
		} else if (!parsed) {
			options.locStart = locStart;
		}
	}

	return fallback?.();
}
