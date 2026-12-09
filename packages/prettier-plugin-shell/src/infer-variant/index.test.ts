import { expect, test } from 'vite-plus/test';
import {
	BASH_VARIANT,
	BATS_VARIANT,
	MKSH_VARIANT,
	ZSH_VARIANT,
} from '../constants/index.ts';
import inferVariant from './index.ts';

test('infers Bats from a `.bats` extension', () => {
	expect(inferVariant('foo\n', 'foo.bats')).toBe(BATS_VARIANT);
	expect(inferVariant('foo\n', '.bats')).toBe(BATS_VARIANT);
});

test('infers mksh from an `.mksh` extension', () => {
	expect(inferVariant('foo\n', 'foo.mksh')).toBe(MKSH_VARIANT);
});

test('infers Zsh from a `.zsh` or `.zsh-theme` extension', () => {
	expect(inferVariant('foo\n', 'foo.zsh')).toBe(ZSH_VARIANT);
	expect(inferVariant('foo\n', 'foo.zsh-theme')).toBe(ZSH_VARIANT);
	expect(inferVariant('foo\n', 'foo.ZSH-THEME')).toBe(ZSH_VARIANT);
});

test('infers Zsh from the name of a Zsh startup file', () => {
	expect(inferVariant('foo\n', '.zlogin')).toBe(ZSH_VARIANT);
	expect(inferVariant('foo\n', '.zlogout')).toBe(ZSH_VARIANT);
	expect(inferVariant('foo\n', '.zprofile')).toBe(ZSH_VARIANT);
	expect(inferVariant('foo\n', '.zshenv')).toBe(ZSH_VARIANT);
	expect(inferVariant('foo\n', 'foo/.zshrc')).toBe(ZSH_VARIANT);
	expect(inferVariant('foo\n', 'zshrc')).toBe(ZSH_VARIANT);
	expect(inferVariant('foo\n', '.ZSHRC')).toBe(ZSH_VARIANT);
});

test('infers Bats from a Bats shebang', () => {
	expect(inferVariant('#!/usr/bin/env bats\n', 'foo.md')).toBe(BATS_VARIANT);
});

test('infers mksh from an mksh shebang', () => {
	expect(inferVariant('#!/bin/mksh\n', 'foo.sh')).toBe(MKSH_VARIANT);
});

test('infers Zsh from a Zsh shebang', () => {
	expect(inferVariant('#!/bin/zsh\n', 'foo.sh')).toBe(ZSH_VARIANT);
	expect(inferVariant('#!/usr/bin/env zsh\n', undefined)).toBe(ZSH_VARIANT);
});

test('prefers an extension over a shebang', () => {
	expect(inferVariant('#!/bin/mksh\n', 'foo.bats')).toBe(BATS_VARIANT);
	expect(inferVariant('#!/bin/mksh\n', 'foo.bash')).toBe(BASH_VARIANT);
	expect(inferVariant('#!/bin/mksh\n', 'foo.zsh')).toBe(ZSH_VARIANT);
	expect(inferVariant('#!/bin/mksh\n', 'foo.zsh-theme')).toBe(ZSH_VARIANT);
});

test('prefers the name of a Zsh startup file over a shebang', () => {
	expect(inferVariant('#!/bin/mksh\n', '.zshrc')).toBe(ZSH_VARIANT);
});

test('falls back to Bash', () => {
	expect(inferVariant('#!/bin/sh\n', 'foo.sh')).toBe(BASH_VARIANT);
	expect(inferVariant('#!/usr/bin/env -S zsh -f\n', 'foo.sh')).toBe(
		BASH_VARIANT
	);
	expect(inferVariant('foo\n', undefined)).toBe(BASH_VARIANT);
});

test('ignores partial matches for Zsh startup file names', () => {
	expect(inferVariant('foo\n', 'foo.zshrc')).toBe(BASH_VARIANT);
	expect(inferVariant('foo\n', '.zshrc.bak')).toBe(BASH_VARIANT);
});

test('ignores interpreters whose names only start with a variant name', () => {
	expect(inferVariant('#!/usr/bin/env batsman\n', 'foo.sh')).toBe(
		BASH_VARIANT
	);
});
