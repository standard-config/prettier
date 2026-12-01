import { expect, test } from 'vite-plus/test';
import {
	hasEditorModeline,
	hasEffectfulVimModeline,
	hasEmacsLocalVariables,
	splitVimModelineReflow,
} from './index.ts';

test.each([
	['vi:ts=4', 'option'],
	['ex:ts=4', 'ordinary text'],
	['\tex:ts=4', 'option'],
	['foo\u00A0Vim: settings', 'ordinary text'],
	['foo.Vim: settings', 'ordinary text'],
	['foo\vVim: settings', 'option'],
	['foo\fVim:\tsetlocal', 'option'],
	['Vim:\vsettings', 'ordinary text'],
	['Vim: se ts=4:', 'ordinary text'],
	['Vim:set', 'option'],
	['Vim:\nsettings', 'ordinary text'],
	['VIM: set ts=4:', 'ordinary text'],
	['foo();\r\n// vim: :: \t:', 'prefix'],
	['// Some settings differ, for ex:', 'prefix'],
	['// vim: set ts=4', 'prefix'],
	['// vim: set ts=4\\\\:', 'prefix'],
	['// vim: se : ignored', 'prefix'],
	['// vim: set  : ignored', 'option'],
	['// vim: set\tts=4', 'option'],
	['// vi:ts=4:set ts=6', 'option'],
	['vim>: ts=4', 'option'],
	['Vim>-: settings', 'option'],
	['vim>012: ts=4', 'option'],
	['vim>-1: set : vi:ts=4', 'prefix'],
	['vim> +1: ts=4', 'option'],
	['vim<\t+9999: ts=4', 'option'],
	['vim>=1: ts=4', 'ordinary text'],
	['vim>\n1: ts=4', 'ordinary text'],
	['vim+1: ts=4', 'ordinary text'],
	['vim<-1: ts=4', 'ordinary text'],
	['Vim=-1: set ts=4:', 'ordinary text'],
	['vim<: ts=4', 'ordinary text'],
	['vim=0: ts=4', 'ordinary text'],
	['vim=: set : vi:ts=4', 'option'],
	['vim<-1: set : vi:ts=4', 'option'],
	['vim0: set : vi:ts=4', 'prefix'],
	['vim>-: set : vi:ts=4', 'option'],
	['vim>-: set : vim> +0: set : vi:ts=4', 'prefix'],
	['vim>9999: set : vi:ts=4', 'option'],
	['vim>5: set : vim>5: ts=4', 'prefix'],
	['vim>5: set : vim<6: set : vi:ts=4', 'prefix'],
	['vim=5: set : vim=5: ts=4', 'prefix'],
	['vim=5: set : vim<5: ts=4', 'option'],
	['vim<2147483648: ts=4', 'option'],
	['vim>2147483648: set : vi:ts=4', 'option'],
] as const)('reads %j as %s', (text, result) => {
	expect(hasEditorModeline(text)).toBe(result !== 'ordinary text');
	expect(hasEffectfulVimModeline(text)).toBe(result === 'option');
});

test('keeps a reflow together when its modeline line changes', () => {
	const source = '# vim: set ts=4:\n# Foo.\n';
	const output = '# vim: set ts=6:\n# Foo.\n';

	expect(splitVimModelineReflow(source, output)).toStrictEqual([
		{ end: source.length, outputStart: 0, start: 0, text: output },
	]);
});

test('requires a file-local variable list to match the header delimiters', () => {
	expect(
		hasEmacsLocalVariables([
			'# Local Variables: ---',
			'# mode: sh ---',
			'# End: ---',
		])
	).toBe(true);
	expect(
		hasEmacsLocalVariables([
			'# Local Variables: ---',
			'## mode: sh ---',
			'# End: ---',
		])
	).toBe(false);
	expect(
		hasEmacsLocalVariables([
			'# Local Variables: ---',
			'# mode: sh',
			'# End: ---',
		])
	).toBe(false);
	expect(
		hasEmacsLocalVariables([
			'# Local Variables:',
			'# shell indentation',
			'# End:',
		])
	).toBe(false);
});
