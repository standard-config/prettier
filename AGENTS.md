# Agent Instructions

## Overview

- **Repository:** Contains the shareable Prettier config.
- **Layout:** `packages/prettier` publishes `@standard-config/prettier`. `packages/prettier-plugin-shell` and `packages/prettier-plugin-typescript` are private Prettier plugins. `packages/utilities` contains the private `@standard-config/utilities` package, and `packages/tests` holds integration tests and fixtures.
- **Disclosure:** The repository is public and open source.

## Agent Documentation

| Source | Authority and Ownership |
| --- | --- |
| `AGENTS.md` | Defines project instructions, scope, and documentation authority. Applicable project instructions override global defaults. |
| `.agents/PROJECT.md` | Records constraints, durable facts, maintenance decisions, and rationale. It doesn’t override agent instructions. |

## General

- **Navigation:** Consult the relevant sections of `.agents/PROJECT.md`.
- **Upstream bugs** that reproduce with a dependency alone belong with its maintainers. Do not add local workarounds for them. If a dependency breaks a project requirement, tell the user which requirement it breaks and identify a compatible version when one is known. Defer upgrades that introduce such a failure and preserve existing test expectations. Remove an existing workaround once every supported version includes the upstream fix. Fix defects introduced by this config or its plugins here.
- **Durable knowledge:** Add project knowledge to `.agents/PROJECT.md` only when its absence would likely cause a wrong future decision or substantial repeated investigation. Capture non-obvious constraints and rationale not already clear from canonical configuration, instructions, or source. Don’t record optimization recaps, routine implementation details, or workflow summaries. Prefer updating existing material over adding another explanation. If the task doesn’t permit the edit, report deferred documentation work only if it meets this threshold.

## Compatibility

- **Node.js compatibility:** Keep code bundled into `@standard-config/prettier`, including utilities, compatible with the Node.js range declared in [`packages/prettier/package.json`](packages/prettier/package.json). See the [engine range rationale](.agents/PROJECT.md#nodejs-engine-ranges).

## Plugins

- **Error messages:** Prefix error headlines written by the bundled plugins with `[standard-config]`. Preserve the attribution and location of diagnostics they forward. When adding a headline above a vendor diagnostic, keep the headline on one line and leave a blank line before the vendor text.
- **Shared constants:** Keep `@standard-config/utilities/constants` free of work at module load beyond defining constants. Any dependency must be loadable by both the shell and TypeScript plugins. See the [module load rationale](.agents/PROJECT.md#shared-constants-without-module-load-work).
- **Directive behavior:** Preserve each directive’s contents and intended target through every comment move, conversion, and reflow, including an empty line covered by a [next-line directive](.agents/PROJECT.md#next-line-directives). Only the [accepted directive conversions](.agents/PROJECT.md#directive-conversion) may turn prose into a directive or activate a previously ignored directive. Apply this rule on every pass when shared reflow joins or wraps prose, using each plugin’s rules for the tools that read comments in its language. If an edit would otherwise change meaning, leave the affected text as written, even if it exceeds `printWidth`, and continue formatting the surrounding code.
- **Directive findings:** Name the tool that reads the directive and the syntax it recognizes. Show how the affected formatting pass changes what the tool recognizes, what the directive means, or where it applies.
- **Comment reflow tests:** Exercise interacting edits together through Prettier’s `format()`. Assert the exact first-pass output, including directive placement. Check that the next pass is stable unless a documented formatter behavior calls for a change on that pass. For Oxc parity, compare each pass with the corresponding built-in parser pass. For a line-breaking fix, choose a width that triggers the risky break and cover ordinary prose that should still wrap. To isolate the plugin’s effect, compare with comment wrapping disabled on the same parser. See the [formatting stability rationale](.agents/PROJECT.md#formatting-stability).
- **Oxc parity options:** Keep `OPTION_SETS.config` in the [parity cases](packages/prettier-plugin-typescript/src/oxc-parity-cases/index.ts) as a separate literal containing the [base config](packages/prettier/src/base-config/index.ts)’s global formatting options. Update both in the same change when adding, changing, or removing a global formatting option.
- **Oxc parser parity:** Compare `oxc` with Prettier’s built-in `babel` parser and `oxc-ts` with its `typescript` parser. For code both parsers in a pair accept, require identical formatted output with the same options. Keep the [parser tests](packages/prettier-plugin-typescript/src/create-oxc-parser/index.test.ts) and [plugin tests with comment reflow](packages/prettier-plugin-typescript/src/index.test.ts) free of output exceptions. See the [parser parity rationale](.agents/PROJECT.md#oxc-parser-parity).
