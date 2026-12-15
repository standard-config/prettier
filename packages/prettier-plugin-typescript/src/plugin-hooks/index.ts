import type { Parser, ParserOptions } from 'prettier';
import type {
	ParserDelegation,
	ParserHookName,
	ParserName,
	PluginWithParsers,
	ResolvedPriorParser,
} from '../types/index.d.ts';

const PARSER_DELEGATION = Symbol.for(
	'prettier-plugin-typescript.parser-delegation'
);
const PARSER_MARKER = Symbol.for('prettier-plugin-typescript.parser');
const PARSER_ORIGIN = Symbol.for('prettier-plugin-typescript.parser-origin');

type ParserContext = {
	delegation: ParserDelegation;
	snapshot: ParserOptionsSnapshot;
	syncOptions: () => void;
};

type ParserOptionsSnapshot = ResolvedPriorParser['entryOptions'];

type ParserOptionsWithContext = ParserOptions & {
	[PARSER_DELEGATION]?: ParserContext;
};

type ParserOrigin = Pick<Parser, 'parse' | 'preprocess'>;

type ResolverState = Partial<
	Record<ParserHookName, Promise<ResolvedPriorParser | undefined>>
> & {
	entryOptions: ParserOptionsSnapshot;
	lifecycleState: ResolvedPriorParser['lifecycleState'];
	name: string;
	parserName: ParserName;
	parsers: Array<Promise<Parser>>;
	plugins: ParserOptions['plugins'];
};

/**
 * Marks a parser so resolver chains can recognize this plugin’s wrappers.
 */
export function markParserAsOwn(parser: Parser): Parser {
	Object.defineProperty(parser, PARSER_MARKER, { value: true });
	Object.defineProperty(parser, PARSER_ORIGIN, {
		enumerable: true,
		value: {
			parse: parser.parse,
			preprocess: parser.preprocess,
		} satisfies ParserOrigin,
	});
	return parser;
}

/**
 * Creates a resolver for prior compatible parsers. Each options object has its
 * own cache of hook lookups.
 */
export function createPriorParserResolver(
	name: ParserName,
	expectedAstFormat: string,
	currentParser: Parser
): (
	options: ParserOptions,
	hook: ParserHookName
) => Promise<ResolvedPriorParser | undefined> {
	const states = new WeakMap<ParserOptions, ResolverState>();

	return async (options, hook) => {
		const context = (options as ParserOptionsWithContext)[
			PARSER_DELEGATION
		];
		const delegation = getParserDelegation(options, hook, name);

		if (delegation) {
			return delegation.resolveNext();
		}

		let state = states.get(options);

		if (!state) {
			state = {
				entryOptions: {
					locEnd: currentParser.locEnd,
					locStart: currentParser.locStart,
					plugins: options.plugins,
				},
				lifecycleState: {},
				name:
					typeof options.parser === 'string' ? options.parser : name,
				parserName: name,
				parsers: [],
				plugins: options.plugins,
			};
			states.set(options, state);
		}

		if (!context) {
			updateSnapshot(options, state.entryOptions, state.lifecycleState);
		}

		state[hook] ??= findPriorParser(
			state,
			hook,
			currentParser,
			expectedAstFormat
		);
		return state[hook];
	};
}

/**
 * Finds the next compatible parser without reading the hook. A hook getter can
 * depend on that parser’s options.
 */
async function findPriorParser(
	state: ResolverState,
	hook: ParserHookName,
	currentParser: Parser,
	expectedAstFormat: string,
	beforeIndex = state.plugins.length,
	omittedPlugins = new Set<ParserOptions['plugins'][number]>()
): Promise<ResolvedPriorParser | undefined> {
	const { name, parsers } = state;

	for (let index = beforeIndex - 1; index >= 0; index -= 1) {
		const plugin = state.plugins[index];

		if (!registersParser(plugin, name)) {
			continue;
		}

		const parserOrInitializer = plugin.parsers[name];

		if (!parserOrInitializer) {
			continue;
		}

		// A wrapper can remove itself before delegating, leaving an earlier
		// plugin’s lazy parser as the last match.
		const parser = await (parsers[index] ??=
			initializeParser(parserOrInitializer));

		// A wrapper can inherit the marker while overriding a hook.
		if (Object.hasOwn(parser, PARSER_MARKER)) {
			omittedPlugins.add(plugin);
			continue;
		}

		assertCompatibleParser(name, parser, expectedAstFormat, currentParser);

		const origin = Reflect.get(parser, PARSER_ORIGIN) as
			ParserOrigin | undefined;

		// An empty set marks the first match. If it’s a wrapper and the plugin
		// list is unchanged, its hook is already running, even if a lazy
		// initializer returns a fresh copy.
		if (origin !== undefined && omittedPlugins.size === 0) {
			omittedPlugins.add(plugin);
			continue;
		}

		let nextParser: Promise<ResolvedPriorParser | undefined> | undefined;

		return {
			delegation: {
				hook,
				parserName: state.parserName,
				resolveNext: async () => {
					nextParser ??= findPriorParser(
						state,
						hook,
						currentParser,
						expectedAstFormat,
						index,
						new Set([...omittedPlugins, plugin])
					);
					return nextParser;
				},
			},
			entryOptions: state.entryOptions,
			lifecycleState: state.lifecycleState,
			parser,
			get plugins() {
				const plugins = state.lifecycleState.plugins ?? state.plugins;
				return plugins.some((plugin) => omittedPlugins.has(plugin))
					? plugins.filter((plugin) => !omittedPlugins.has(plugin))
					: plugins;
			},
			shouldSkip: (parserHook) =>
				parserHook === currentParser[hook] ||
				(origin !== undefined && parserHook === origin[hook]),
		};
	}

	return undefined;
}

/**
 * Lets the resolver cache failures across hooks even when a lazy initializer
 * throws synchronously.
 */
async function initializeParser(
	parserOrInitializer: PluginWithParsers['parsers'][string]
): Promise<Parser> {
	return typeof parserOrInitializer === 'function'
		? parserOrInitializer()
		: parserOrInitializer;
}

/**
 * Throws when a parser’s AST format is incompatible with this plugin.
 */
function assertCompatibleParser(
	name: string,
	parser: Parser,
	expectedAstFormat: string,
	currentParser: Parser
): void {
	const compatibleAstFormats = new Set([
		expectedAstFormat,
		currentParser.astFormat,
	]);

	if (!compatibleAstFormats.has(parser.astFormat)) {
		const expectedAstFormats = [...compatibleAstFormats]
			.map((astFormat) => `\`${astFormat}\``)
			.join(' or ');

		throw new TypeError(
			`[standard-config] Unsupported AST format for the \`${name}\` parser. Expected ${expectedAstFormats}, received \`${parser.astFormat}\``
		);
	}
}

/**
 * Checks whether a plugin registers a parser under the given name. Like
 * Prettier’s own parser lookup, this accepts any truthy parser map with its own
 * entry for that name.
 */
function registersParser(
	plugin: unknown,
	name: string
): plugin is PluginWithParsers {
	const parsers = (plugin as Partial<PluginWithParsers> | undefined)?.parsers;
	return Boolean(parsers) && Object.hasOwn(parsers!, name);
}

/**
 * Tracks changes to the plugin list and location functions across hooks. Omit
 * `lifecycleState` to use the current values as a baseline without recording
 * them as changes.
 */
function updateSnapshot(
	{ locEnd, locStart, plugins }: ParserOptions,
	snapshot: ParserOptionsSnapshot,
	lifecycleState?: Partial<ParserOptionsSnapshot>
): void {
	if (lifecycleState) {
		if (locEnd !== snapshot.locEnd) {
			lifecycleState.locEnd = locEnd;
		}

		if (locStart !== snapshot.locStart) {
			lifecycleState.locStart = locStart;
		}

		if (plugins !== snapshot.plugins) {
			lifecycleState.plugins = plugins;
		}
	}

	snapshot.locEnd = locEnd;
	snapshot.locStart = locStart;
	snapshot.plugins = plugins;
}

/**
 * Passes the prior parser’s hook and options to the callback. Skips reused
 * hooks and falls back if the parser or hook is missing.
 *
 * After a successful `parse`, the caller’s options retain the location
 * functions in effect when the hook returned. Explicit changes to the plugin
 * list or location functions survive errors.
 */
export async function withPriorParserOptions<T>(
	options: ParserOptionsWithContext,
	priorParser: ResolvedPriorParser | undefined,
	callback: (
		options: ParserOptions,
		parser: Parser,
		hook: NonNullable<Parser[ParserHookName]>
	) => Promise<T> | T,
	fallback?: () => Promise<T> | T,
	retryHooks?: Map<ResolvedPriorParser, Parser[ParserHookName]>
): Promise<T | undefined> {
	if (!priorParser) {
		return fallback?.();
	}

	const { astFormat, locEnd, locStart, plugins } = options;
	const previousContext = options[PARSER_DELEGATION];
	previousContext?.syncOptions();

	const {
		delegation,
		entryOptions,
		lifecycleState,
		parser,
		plugins: delegatedPlugins,
	} = priorParser;
	const snapshot = {
		locEnd: lifecycleState.locEnd ?? parser.locEnd,
		locStart: lifecycleState.locStart ?? parser.locStart,
		plugins: delegatedPlugins,
	};

	options.astFormat = parser.astFormat;
	Object.assign(options, snapshot);

	const context: ParserContext = {
		delegation,
		snapshot,
		syncOptions: () => {
			updateSnapshot(options, snapshot, lifecycleState);
		},
	};
	options[PARSER_DELEGATION] = context;

	let parsedLocations: Pick<ParserOptions, 'locEnd' | 'locStart'> | undefined;
	let skipHook: boolean;

	try {
		// A diagnostic retry must reuse the same hook or fallback. A separate
		// call with the same options gets a fresh lookup.
		const hook = retryHooks?.has(priorParser)
			? retryHooks.get(priorParser)
			: parser[delegation.hook];
		retryHooks?.set(priorParser, hook);
		skipHook = priorParser.shouldSkip(hook);

		if (!skipHook && typeof hook === 'function') {
			const result = await callback(options, parser, hook);

			if (delegation.hook === 'parse') {
				parsedLocations = {
					locEnd: options.locEnd,
					locStart: options.locStart,
				};
			}

			return result;
		}
	} finally {
		context.syncOptions();

		options.astFormat = astFormat;
		options.locEnd =
			lifecycleState.locEnd ?? parsedLocations?.locEnd ?? locEnd;
		options.locStart =
			lifecycleState.locStart ?? parsedLocations?.locStart ?? locStart;

		if (options.plugins === delegatedPlugins) {
			options.plugins = plugins;
		}

		if (previousContext) {
			// Reset the outer hook’s baseline so it can distinguish its own
			// changes from those made during the nested call.
			updateSnapshot(options, previousContext.snapshot);
			options[PARSER_DELEGATION] = previousContext;
		} else {
			updateSnapshot(options, entryOptions);
			Reflect.deleteProperty(options, PARSER_DELEGATION);
		}
	}

	// A missing hook stops the search. Only a reused hook delegates further.
	if (skipHook) {
		return withPriorParserOptions(
			options,
			await delegation.resolveNext(),
			callback,
			fallback,
			retryHooks
		);
	}

	return fallback?.();
}

/**
 * Returns the active continuation for the requested hook of a parser.
 */
export function getParserDelegation(
	options: ParserOptions,
	hook: ParserHookName,
	name: ParserName
): ParserDelegation | undefined {
	const delegation = (options as ParserOptionsWithContext)[PARSER_DELEGATION]
		?.delegation;
	return delegation?.hook === hook && delegation.parserName === name
		? delegation
		: undefined;
}
