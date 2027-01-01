import type { StandardConfigDefaults } from '../types/index.ts';
import createGlobSet from '@standard-config/utilities/create-glob-set';
import {
	GLOB_SET_CSS,
	GLOB_SET_HTML,
	GLOB_SET_JSON,
	GLOB_SET_MARKDOWN,
	GLOB_SET_MDX,
	GLOB_SET_YAML,
} from '../constants/index.ts';

/**
 * This config sets the default options, plugins, and file-specific overrides.
 */
const BASE_CONFIG: StandardConfigDefaults = {
	plugins: [
		'prettier-plugin-json-jsonc',
		'prettier-plugin-markdown-html',
		'prettier-plugin-shell',
		'prettier-plugin-typescript',
		'prettier-plugin-yaml',
	],
	bracketSpacing: true,
	jsonCollectionWrap: 'expand',
	jsonRecursiveSort: true,
	jsonSortOrder: [
		/* prettier-ignore */
		'$schema',
	],
	packageSortOrder: [
		'$schema',
		'name',
		'version',
		'private',
		'description',
		'license',
		'contentPolicy',
		'author',
		'contributors',
		'maintainers',
		'funding',
		'homepage',
		'repository',
		'bugs',
		'keywords',
		'workspaces',
		'directories',
		'files',
		'type',
		'browser',
		'sideEffects',
		'main',
		'module',
		'exports',
		'types',
		'typesVersions',
		'bin',
		'man',
		'imports',
		'engines',
		'os',
		'cpu',
		'libc',
		'gypfile',
		'packageManager',
		'devEngines',
		'dependencies',
		'dependenciesMeta',
		'bundleDependencies',
		'bundledDependencies',
		'peerDependencies',
		'peerDependenciesMeta',
		'optionalDependencies',
		'devDependencies',
		'overrides',
		'packageExtensions',
		'patchedDependencies',
		'allowScripts',
		'config',
		'publishConfig',
		'scripts',
	],
	printWidth: 80,
	quoteProps: 'consistent',
	singleQuote: true,
	tabWidth: 4,
	trailingComma: 'es5',
	useTabs: true,
	/**
	 * For matching files, these settings take precedence over top-level
	 * options, including those in a custom config.
	 */
	overrides: [
		{
			files: GLOB_SET_CSS,
			options: {
				printWidth: 100,
				singleQuote: false,
			},
		},
		{
			files: GLOB_SET_HTML,
			options: {
				printWidth: 100,
			},
		},
		{
			files: GLOB_SET_JSON,
			excludeFiles: createGlobSet('package.json', GLOB_SET_YAML),
			options: {
				plugins: [
					'prettier-plugin-sort-json',
					'prettier-plugin-json-jsonc',
				],
			},
		},
		/**
		 * Tab-based indentation becomes inconvenient when rendered outside the
		 * context of a code editor. In documentation, tabs in code blocks
		 * require special handling that very few renderers support.
		 *
		 * At the time of writing, GitHub renders tabs correctly on the web, but
		 * not in its mobile app. `npm`, often the point of discovery for
		 * packages, does not provide any special handling for tabs either.
		 *
		 * To maximize the readability of code blocks in documentation, spaces
		 * are the right compromise.
		 */
		{
			files: createGlobSet(GLOB_SET_MARKDOWN, GLOB_SET_MDX),
			options: {
				proseWrap: 'never',
				shUseTabs: false,
				useTabs: false,
			},
		},
		{
			files: GLOB_SET_MARKDOWN,
			options: {
				htmlFragmentPrintWidth: Number.POSITIVE_INFINITY,
				htmlFragmentSingleAttributePerLine: true,
			},
		},
		{
			files: GLOB_SET_YAML,
			options: {
				tabWidth: 2,
				useTabs: false,
				yamlCollectionStyle: 'block',
			},
		},
		/**
		 * All `block.json` fields defined by the WordPress.org documentation
		 * are sorted, including nested fields.
		 */
		{
			files: [
				/* prettier-ignore */
				'block.json',
			],
			options: {
				jsonSortOrder: [
					'$schema',
					'apiVersion',
					'name',
					'category',
					'version',
					'title',
					'description',
					'icon',
					'keywords',
					'__experimental',
					'textdomain',
					'parent',
					'ancestor',
					'allowedBlocks',
					'attributes',
					'providesContext',
					'usesContext',
					'supports',
					'selectors',
					'styles',
					'example',
					'variations',
					'blockHooks',
					'style',
					'viewStyle',
					'script',
					'viewScript',
					'viewScriptModule',
					'editorStyle',
					'editorScript',
					'render',
					'*',
					'default',
				],
			},
		},
		/**
		 * All `package.json` fields defined in the `npm@12` specification are
		 * sorted, along with additional commonly used fields.
		 *
		 * The top-level `packageSortOrder` option defines the field order.
		 */
		{
			files: [
				/* prettier-ignore */
				'package.json',
			],
			options: {
				plugins: [
					/* prettier-ignore */
					'prettier-plugin-pkg',
					'prettier-plugin-json-jsonc',
				],
			},
		},
		/**
		 * All `skills.sh.json` fields supported by `skills` are sorted,
		 * including nested grouping fields.
		 */
		{
			files: [
				/* prettier-ignore */
				'skills.sh.json',
			],
			options: {
				jsonSortOrder: [
					'$schema',
					'schema',
					'title',
					'description',
					'paths',
					'skills',
					'notGrouped',
					'groupings',
					'hidden',
					'redirects',
				],
			},
		},
		{
			files: [
				/* prettier-ignore */
				't3.json',
			],
			options: {
				jsonSortOrder: [
					'$schema',
					'name',
					'command',
					'icon',
					'*',
					'scripts',
				],
			},
		},
		/**
		 * All `tsconfig.json` fields defined by the TypeScript documentation
		 * are sorted, including nested fields.
		 */
		{
			files: [
				'tsconfig.json',
				'tsconfig.*.json',
				'jsconfig.json',
				'jsconfig.*.json',
			],
			options: {
				jsonSortOrder: [
					'$schema',
					'extends',
					'enable',
					'references',
					'compilerOptions',
					'contentMappers',
					'typeAcquisition',
					'files',
					'include',
					'exclude',
					'watchOptions',
					'watchDirectory',
					'watchFile',
					'fallbackPolling',
					'synchronousWatchDirectory',
					'compileOnSave',
				],
			},
		},
		{
			files: [
				/* prettier-ignore */
				'**/.zed/settings.json',
				'**/zed/settings.json',
			],
			options: {
				jsonSortOrder: [
					'$schema',
					'default',
					'command',
					'args',
					'model',
					'provider',
					'*',
					'agent',
					'case_sensitive',
				],
			},
		},
		{
			files: [
				/* prettier-ignore */
				'**/.zed/keymap.json',
				'**/zed/keymap.json',
			],
			options: {
				jsonSortOrder: [
					/* prettier-ignore */
					'$schema',
					'context',
					'bindings',
				],
			},
		},
	],
};

export default BASE_CONFIG;
