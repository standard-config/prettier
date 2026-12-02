import { expect, test } from 'vite-plus/test';
import { hasEditorModeline } from './index.ts';

test('recognizes Vim and Emacs modeline markers', () => {
	expect(hasEditorModeline('# -*- mode: sh -*-')).toBe(true);
	expect(hasEditorModeline('// editor settings vim: set ts=4:')).toBe(true);
	expect(hasEditorModeline('# vi:ts=4')).toBe(true);
	expect(hasEditorModeline('# ex:ts=4')).toBe(true);
	expect(hasEditorModeline('# Notes about vim>:')).toBe(true);
	expect(hasEditorModeline('# vim>900: set ts=4:')).toBe(true);
	expect(hasEditorModeline('# vim> \t\f\r\v+1: ts=4')).toBe(true);
	expect(hasEditorModeline('# Vim>-: settings')).toBe(true);
	expect(hasEditorModeline('# Vim: set ts=4:')).toBe(true);
	expect(hasEditorModeline('# Notes for Vim: settings follow')).toBe(true);
	expect(hasEditorModeline('# Vim:\tsetlocal ts=4')).toBe(true);
	expect(hasEditorModeline('# Vim: finish')).toBe(false);
	expect(hasEditorModeline('# Vim:\vsettings')).toBe(false);
	expect(hasEditorModeline('# Notes for\u00A0Vim: settings follow')).toBe(
		false
	);
	expect(hasEditorModeline('# vim>=1: ts=4')).toBe(false);
	expect(hasEditorModeline('# vim>\n1: ts=4')).toBe(false);
	expect(hasEditorModeline('# appendix: settings follow')).toBe(false);
});
