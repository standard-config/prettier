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
- **Supported directives:** Support CSpell, ESLint, Oxlint, Prettier, ShellCheck, TypeScript, coverage hints (`c8`, `istanbul`, `node:coverage`, and `v8`), and source-map comments. Adding a tool requires a maintainer decision.
- **Existing tools outside the roster:** Preserve existing protections for other recognized tools and the tests that establish what their directives do. Accept fixes for regressions in that behavior. For retired forms, [Comment Formatting](.agents/PROJECT.md#comment-formatting) describes any remaining tool-specific protections.
- **Whole comments:** When a comment contains a supported directive, keep the comment as written and preserve its target, subject to the limitations explicitly accepted in [Comment Formatting](.agents/PROJECT.md#comment-formatting). Apply the same protection to a comment or blank line directly covered by a supported next-line directive. Where an existing safeguard for another tool already protects a comment’s opening line, keep the whole comment as written. Leave protected comments over `printWidth` and continue wrapping surrounding prose.
- **Supported inputs:** Use the form and position documented by the tool or the input form of an [accepted single-line conversion](.agents/PROJECT.md#directive-conversion). Apply those conversions even when they activate a previously ignored directive. Keep existing safeguards against reflow creating directives. Incidental mid-sentence mentions, quoted or escaped examples, and prose fragments that resemble a directive only after wrapping or joining do not establish new support requirements.
- **Trailing directive conversions:** Keep a trailing directive as `//` if converting it to a block comment would change the code Prettier printed on that line.
- **Comments read by lint rules:** Protect plain comments that an ESLint core rule matches by text and position with its default options. These are the fall-through comments for `no-fallthrough` and the `no default` comments for `default-case`. Keep a closing brace’s trailing comment in place when the last comment before the brace is a line or block comment whose trimmed text equals `no default`, ignoring case, and only whitespace separates that comment from the brace. Apply ordinary formatting to comments matched only by custom rule patterns and to comments a rule checks only for their presence, as with `no-empty`.
- **Case-insensitive patterns:** Match case-insensitively by default when a pattern’s only effect is keeping text as written. Match case as the tool or parser does when a pattern triggers an edit, decides whether Prettier formats a file, or mirrors a parser’s rules. A case variant the tool doesn’t document doesn’t become a supported input.
- **General formatter defects:** For any input the parser accepts, report crashes, comment formatting that changes code, lost or duplicated comment text, and formatting that still changes after the second pass. These criteria apply regardless of the tool named in a comment.
- **Directive findings:** Give auditors the roster, input rules, and criteria for regressions and general formatter defects. For a supported directive, name the tool, cite its documented syntax and position or the applicable accepted conversion, and demonstrate the unexpected change in the tool’s behavior. For an existing tool outside the roster, demonstrate a regression in its established behavior.
- **Comment reflow tests:** Exercise interacting edits together through Prettier’s `format()`. Assert the exact first-pass output, including directive placement. Check that the next pass is stable unless a documented formatter behavior calls for a change on that pass. For Oxc parity, compare each pass with the corresponding built-in parser pass. For a line-breaking fix, choose a width that triggers the risky break and cover ordinary prose that should still wrap. To isolate the plugin’s effect, compare with comment wrapping disabled on the same parser. See the [formatting stability rationale](.agents/PROJECT.md#formatting-stability).
- **Oxc parity options:** Keep `OPTION_SETS.config` in the [parity cases](packages/prettier-plugin-typescript/src/oxc-parity-cases/index.ts) as a separate literal containing only the built-in Prettier formatting options set globally in the [base config](packages/prettier/src/base-config/index.ts). Update both in the same change when adding, changing, or removing one of those options.
- **Oxc parser parity:** Compare `oxc` with Prettier’s built-in `babel` parser and `oxc-ts` with its `typescript` parser. For code both parsers accept, match the text Prettier prints with the built-in parser and the same options, even when that output reflects a Prettier bug. If a built-in node range includes a comment or other text outside the node and causes different output or a formatting error, keep the Oxc range accurate and follow **Upstream bugs**. Keep the [parser tests](packages/prettier-plugin-typescript/src/create-oxc-parser/index.test.ts) and [plugin tests with comment reflow](packages/prettier-plugin-typescript/src/index.test.ts) free of output exceptions. See the [parser parity rationale](.agents/PROJECT.md#oxc-parser-parity).
- **Parity findings:** Include the input, formatting options, and each parser’s formatted text or diagnostic. Give the affected node ranges from the built-in parser’s syntax tree and quote the source text they cover. For a finding against Oxc, use that evidence to rule out the range exception in **Oxc parser parity**.
