import { expect, test } from 'vite-plus/test';
import {
	GITLEAKS_ALLOW_PATTERN,
	NEXT_LINE_DIRECTIVE_PATTERN,
	NOSONAR_PATTERN,
	SEMGREP_MARKER_PATTERN,
	SEMGREP_PREVIOUS_LINE_PATTERN,
} from './index.ts';

test('matches `gitleaks:allow` anywhere in a comment regardless of case', () => {
	expect('gitleaks:allow').toMatch(GITLEAKS_ALLOW_PATTERN);
	expect('foo -- gitleaks:allow').toMatch(GITLEAKS_ALLOW_PATTERN);
	expect('fooGitleaks:Allowed').toMatch(GITLEAKS_ALLOW_PATTERN);
});

test('matches directives that cover the line below them', () => {
	expect('$FlowExpectedError[prop-missing]').toMatch(
		NEXT_LINE_DIRECTIVE_PATTERN
	);
	expect('$FlowFixMe[prop-missing]').toMatch(NEXT_LINE_DIRECTIVE_PATTERN);
	expect('$FlowIgnore[prop-missing]').toMatch(NEXT_LINE_DIRECTIVE_PATTERN);
	expect('$FlowIssue[prop-missing]').toMatch(NEXT_LINE_DIRECTIVE_PATTERN);
	expect('eslint-disable-next-line no-console').toMatch(
		NEXT_LINE_DIRECTIVE_PATTERN
	);
	expect('istanbul ignore next').toMatch(NEXT_LINE_DIRECTIVE_PATTERN);
	expect('node:coverage ignore next').toMatch(NEXT_LINE_DIRECTIVE_PATTERN);
	expect('oxlint-disable-next-line no-console').toMatch(
		NEXT_LINE_DIRECTIVE_PATTERN
	);
	expect('prettier-ignore').toMatch(NEXT_LINE_DIRECTIVE_PATTERN);
	expect('v8  ignore next').toMatch(NEXT_LINE_DIRECTIVE_PATTERN);

	expect('prettier-ignore foo').not.toMatch(NEXT_LINE_DIRECTIVE_PATTERN);
});

test('matches `NOSONAR` as a whole word regardless of case', () => {
	expect('NOSONAR').toMatch(NOSONAR_PATTERN);
	expect('foo -- nosonar').toMatch(NOSONAR_PATTERN);

	expect('fooNOSONAR').not.toMatch(NOSONAR_PATTERN);
	expect('NOSONARfoo').not.toMatch(NOSONAR_PATTERN);
});

test('distinguishes Semgrep markers on the finding line and the preceding line', () => {
	expect('// NoSeM: foo').toMatch(SEMGREP_PREVIOUS_LINE_PATTERN);
	expect('# NOSEMGREP: foo').toMatch(SEMGREP_PREVIOUS_LINE_PATTERN);
	expect('foo(); // nosem').not.toMatch(SEMGREP_PREVIOUS_LINE_PATTERN);
	expect('foo(); // nosem').toMatch(SEMGREP_MARKER_PATTERN);
	expect('// foo\tNoSeM: foo').not.toMatch(SEMGREP_MARKER_PATTERN);
});
