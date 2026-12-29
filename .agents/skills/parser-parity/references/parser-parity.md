# Parser Parity

Keep the JavaScript and TypeScript adapters aligned with Prettier before or after a dependency update. Run from the repository root. If the user requests only an assessment, skip all changes, including commands that write to the checkout, and report what you could verify.

## Select Versions

Inspect pending changes, the [workspace catalog](../../../../pnpm-workspace.yaml), and the [lockfile](../../../../pnpm-lock.yaml). Identify the resolved `oxc-parser` and `prettier` versions for the config and TypeScript plugin. Preserve pending work, including updates already applied. Don’t look up pull requests or infer versions from commit history.

Honor an explicit target. For a named dependency, use the requested version or its latest stable release. Without arguments, compare both resolved versions with the latest stable releases in the registry.

- If neither is outdated, verify the current pair and fix any confirmed parity defects in this project.
- If one is outdated, update it to that release.
- If both are outdated, show both version changes, mark your recommendation, and ask which to apply before changing either.

## Prepare Checkout

Resolve any conflict with pending edits before installation. If it’s unclear whether a pending update belongs to the request, ask before changing it.

Installs and builds can regenerate [`.editorconfig`](../../../../.editorconfig) from Prettier’s language data. Preserve any existing edits. Confirm the installed pair matches the lockfile. Use `pnpm install --frozen-lockfile` to reconcile it if needed.

Before applying an update, record existing failures in the affected tests and run the [focused examples](#check-compatibility) on the current pair. Preserve the catalog’s range conventions and use pnpm to update the lockfile and installation. Verify the selected version at each direct importer and inspect the diff for unrelated changes. Keep the published peer range unchanged during this step. Repeat the examples on the new pair.

## Check Compatibility

Read [Oxc Parser Parity](../../../../.agents/PROJECT.md#oxc-parser-parity) and the [plugin rules](../../../../AGENTS.md#plugins).

Inspect relevant upstream release notes and source changes. Trace them through the [adapter](../../../../packages/prettier-plugin-typescript/src/create-oxc-parser/index.ts) and Prettier’s printer under the adapter’s actual parser options. If the update is already present or both dependencies are current, check the conventions the adapter relies on in the installed versions. Attribute a regression to a release only when a comparison establishes it.

Exercise affected syntax and a nearby case that shares the same mechanism, even when the suite passes. For example, if statement ranges change, check whether `prettier-ignore` preserves the semicolon in `export declare module "foo";` with both `semi` settings.

When a parser changes how it interprets a token, test both the new interpretation and a previously valid alternative in the affected context. For example, test `await` as both a name and an operator in `export declare` statements.

1. Compare `oxc` with `babel` and `oxc-ts` with `typescript` through Prettier’s `format()`. Use identical input, file path, and formatting options within each pair. Vary the path when it affects language selection.
2. Check the parser alone with comment reflow off, then the full plugin with reflow on. Feed each parser its own output on successive passes. Apply the [stability rules](../../../../.agents/PROJECT.md#formatting-stability) and compare corresponding passes.
3. Reduce each difference. Distinguish rejected input from different output for code both parsers accept. Compare raw parser results under equivalent settings, the adapter’s syntax tree, and printer behavior. Check diagnostics, node ranges, attached comments, and private fields such as `__contentEnd` where relevant. Collect the evidence required by **Parity findings**.

## Resolve Differences

Apply the [compatibility rules](../../../../AGENTS.md#compatibility). Fix project defects in the same change. Add regression cases to the [shared inputs](../../../../packages/prettier-plugin-typescript/src/oxc-parity-cases/index.ts) where applicable. Check new `visitorKeys` entries against the node coverage test. Update affected documentation, including any approved limitations.

Assess the [published Prettier peer minimum](../../../../packages/prettier/package.json) against the resulting adapter, including when Prettier was already updated. Test that minimum when compatibility is uncertain. Keep it when compatible. If newer behavior is required, explain why, recommend the oldest verified compatible version, and get explicit maintainer approval before raising the minimum.

If an upgrade must wait, undo only this run’s changes for that upgrade and restore the corresponding installation. Leave a pre-existing update intact and explain whether to revert it. Report the affected guarantee, the last known compatible version if established, and what would allow adoption.

## Validate Changes

Run these checks on the resulting pair, including when both dependencies were current.

- `pnpm prepack` builds the packages and runs the tests, formatting checks, linting, and type checks.
- `pnpm test:editorconfig` checks the generated file and compares it with the index. Inspect the build’s changes to `.editorconfig` and, if authorized, stage only those that belong to the update. If changes must stay unstaged, run `node packages/prettier/bin/generate-editorconfig.ts --check` instead and report the unstaged diff.
- `pnpm test:fixtures` rewrites [fixtures](../../../../packages/tests/fixtures) and compares them with the index. Skip the command if it would overwrite existing work. If only the index comparison fails, verify that the update explains each change. If authorized, stage the expected changes and rerun the check. Otherwise, report the unstaged diff.
- `pnpm test:oxc-parser` [compares installed dependencies](../../../../packages/prettier-plugin-typescript/bin/compare-oxc-parsers.ts) in one pass with reflow off. Report built-in parser failures separately as skipped comparisons. Investigate Oxc failures and output differences even when only a sample appears in the log.

Review the final diff for unrelated changes.

## Commit Messages

When authorized to commit, use `` Update `oxc-parser` `` or `` Update `prettier` ``. Include directly related fixes, tests, and documentation in the same commit. If you can’t commit a pending update, leave dependent fixes uncommitted and report why.

For an approved peer bump, use `` Bump peer dependency to `prettier@<range>` `` instead. That commit may include the corresponding Prettier update and related changes.

Leave commits that predate this run intact. If the update was already committed, name any new fix directly.

## Report Results

Report the versions checked, the compatibility decision and its evidence, any gaps or required approvals, and any local commits. Include confirmed regressions even when an existing limitation permits them. If you keep the update despite a regression, explain why. Leave publication to the maintainer.
