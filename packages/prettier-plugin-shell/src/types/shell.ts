import type { ParserOptions } from 'prettier';
import type { LangVariant } from 'sh-syntax';
import type { FindComments } from '../find-comments/index.ts';

export type ShellOptions = ParserOptions & {
	findComments: FindComments;
	variant: LangVariant;
};
