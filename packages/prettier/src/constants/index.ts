import getSupportedLanguagePatterns from '@standard-config/utilities/get-supported-language-patterns';

export const GLOB_SET_CSS = getSupportedLanguagePatterns(
	'CSS',
	'Less',
	'PostCSS',
	'SCSS'
);

export const GLOB_SET_HTML = getSupportedLanguagePatterns(
	'Handlebars',
	'HTML',
	'MJML'
);

export const GLOB_SET_JSON = getSupportedLanguagePatterns(
	'JSON',
	'JSON with Comments',
	'JSON.stringify'
);

export const GLOB_SET_MARKDOWN = getSupportedLanguagePatterns('Markdown');

export const GLOB_SET_MDX = getSupportedLanguagePatterns('MDX');

export const GLOB_SET_YAML = getSupportedLanguagePatterns('YAML');
