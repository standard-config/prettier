# Project Documentation

See [`AGENTS.md`](../AGENTS.md) for project instructions.

## Accepted Limitations

- Changing line placement around [editor modelines](#editor-modelines) can change which settings Emacs or Vim reads. Emacs file-local variable blocks receive ordinary comment formatting.
- [Comment reflow](#comment-formatting) can change which line a suppression covers or turn ordinary prose into a marker that a linter recognizes. Moving a comment past a `no default` marker can end a switch’s exemption from ESLint’s `default-case` rule.
- [Converting ESLint directives](#directive-conversion) that span several comments can broaden a suppression or leave a rule setting incomplete. Converting `eslint-env` triggers an error in ESLint 10.
- [Formatting some comments takes a second pass](#formatting-stability) when Prettier changes the indentation or line breaks on the first pass.
- [Oxc output](#oxc-parser-parity) can differ from the built-in parser’s output when the built-in parser includes a neighboring comment in a node’s range.
- [Shell language selection](#shell-language-selection) can classify a dotless, non-shell hook as a shell script. In Zsh, formatting a line continuation inside a nested parameter expansion can change the filter pattern.
- The [shell plugin](#shell-directives) honors only `requirePragma` among Prettier’s pragma options. It formats some scheduler directives and Zsh completion headers as ordinary comments.
- [TypeScript comment formatting](#typescript-limitations) can exceed the requested print width in indented embeds or change whether Flow sees a header pragma. A `|` interpreted as a table separator in a doc comment can leave prose unwrapped. JetBrains inspection and language injection comments, JSHint directives, and TSLint directives receive ordinary formatting. Merging `@format` into a docblock can defer reflow until the next pass.

## Architecture

### Override Plugin Lists

The JSON and `package.json` overrides deliberately omit the shell and TypeScript plugins. Prettier checks every option in effect for a file against its active plugins. That includes options from earlier matching overrides, such as the Markdown override’s `shUseTabs` setting.

The global `plugins` list and any replacement list in an override, even an empty one, start with a plugin that declares every shipped plugin’s options. This lets Prettier recognize options such as `jsonSortOrder` when formatting a TypeScript file. Prettier uses the last declaration of each option, so active plugins take precedence. See [`transformConfig`](../packages/prettier/src/transform-config/index.ts).

### Oxc Parser Inference

The TypeScript plugin’s [`languages` export](../packages/prettier-plugin-typescript/src/index.ts) reuses Prettier’s JavaScript, JSX, TypeScript, and TSX definitions, changing only their parser lists. Prettier can then infer `oxc` or `oxc-ts` from the same extensions and file names, including `Jakefile`, without separate `parser` overrides in the base config.

When plugins declare the same file extension, Prettier checks later plugins first. A competing entry can select `babel` or `typescript`. Formatting tests can’t detect that fallback when both parsers produce identical output, so the [config’s inference test](../packages/prettier/src/define-config/index.test.ts) checks the parser name that `getFileInfo` infers from the config’s plugin list.

Prettier selects `babel` explicitly for plain `<script>` blocks in Vue and HTML and for MDX imports and exports. It selects `typescript` for HTML `<script type="application/x-typescript">` blocks. Wrapping both built-in parsers keeps comment reflow active in these embeds, which bypass file name inference.

Prettier’s MDX parser reads an import or export block as a paragraph if a comment moves above its opening `import` or `export`. When the parent parser is `mdx` and the embedded parser is `babel`, the plugin therefore keeps trailing comments from moving ahead of the first token. JavaScript and TypeScript fences normally use Oxc, so their comments can still move. A third-party language entry that selects `babel` for an MDX fence gives its first statement the same protection.

### Oxc Parser Parity

The [**Oxc parser parity**](../AGENTS.md#plugins) rule preserves the formatting users get from Prettier’s built-in parsers. For example, `babel` keeps the parentheses in `/** @type {T} */ (obj.key) = value`. Using `@prettier/plugin-oxc` as the reference would drop them.

`oxc-ts` follows TypeScript’s case-sensitive rule for declaration file suffixes. Oxc accepts `export const a: string;` in `foo.d.ts` and reports a missing initializer in both `foo.D.TS` and `foo.ts`. Prettier’s built-in `typescript` parser prints it in all three. The two rejections fall outside the parity rule, which covers only code both parsers accept.

Prettier uses node ranges to attach comments, copy source text for `prettier-ignore`, and select statements for range formatting. The range exception applies to Babel’s `import` identifier in `import /* c */ .meta.url`. Its range includes the comment and the space before the dot, and Prettier throws because the comment went unprinted. For JSDoc-style types such as `!string`, `?string`, `?`, and `*`, the `typescript` parser can likewise start the node range at a preceding comment. With default options, Prettier prints `let x: /* c */ !string;` as `let x: !/* c */ string;`.

The parser names `oxc` and `oxc-ts` matter even when the syntax tree stays the same. Prettier recognizes a fixed set of parser names when it selects the statements to format in a range. Its `estree` printer also checks the parser name when deciding which property keys to quote. When the JavaScript adapter delegates a Flow file to Babel, it must pass `babel-flow` to the printer as well. Otherwise the file can parse correctly but print different property quotes.

Prettier’s built-in parsers set the private `__contentEnd` field on certain node types. It marks the end of the last token before a trailing semicolon or, when there is none, the end of the node. With `semi: true`, the field’s presence tells the `estree` printer to append a semicolon to a statement kept by `prettier-ignore`. An ignored export of a class, function, or interface gets a semicolon because the export node carries the field. An ignored plain class stays as written. The [statement-end cases](../packages/prettier-plugin-typescript/src/oxc-parity-cases/index.ts) compare comment placement and ignored statements across both parsers in a pair. The published config’s Prettier peer range starts at the oldest version verified with these private printer conventions.

Prettier’s built-in parsers merge two multi-line block comments when their delimiters touch and every line of each block starts with `*`, ignoring indentation and the `/` at each end of the block. The star in a plain `/*` opener counts. The adapter preserves that grouping because comment reflow depends on receiving the pair as one comment. The single block containing `foo //** bar` in the [reflow test](../packages/prettier-plugin-typescript/src/index.test.ts) is intentional.

With reflow off, the parser parity tests require output to stay identical on a second pass. With reflow on, the first pass can move a trailing line comment above a JSDoc comment. The next pass can then expand the JSDoc comment because it now occupies a line of its own. This happens even with a built-in parser, so the plugin tests compare each Oxc pass with the corresponding pass through the wrapped built-in parser.

The `~` range for `oxc-parser` admits patch fixes. A new minor release can change the syntax tree, so adopting it calls for checking parity again. For each new type in the parser’s `visitorKeys`, the [node-type coverage test](../packages/prettier-plugin-typescript/src/create-oxc-parser/index.test.ts) requires a parity case that produces it unless the test documents an exception. From the repository root, `pnpm test:oxc-parser` compares one formatting pass per parser on JavaScript and TypeScript files in installed dependencies, using the config’s formatting options with comment reflow off.

### Shared Constants Without Module Load Work

The shell and TypeScript plugins import shared patterns from `@standard-config/utilities/constants`. The [**Shared constants**](../AGENTS.md#plugins) constraint prevents those imports from triggering unrelated initialization or introducing a dependency that one plugin can’t load.

`@standard-config/utilities/get-supported-language-patterns` awaits Prettier’s `getSupportInfo()` at module load. The config defines the `GLOB_SET_*` constants that use this helper in `packages/prettier/src/constants`, so importing shared patterns doesn’t trigger that lookup.

The config builds `GLOB_SET_SHELL` from the languages exported by `prettier-plugin-shell`. Moving that lookup into utilities would create a workspace dependency cycle because the shell plugin already depends on utilities.

### Shell Code Simplification

The shell plugin leaves `sh-syntax` simplification off in scripts and shell code fences because its rewrites can change Bash output. With `n='1 + 2'`, removing the `$` from `$(( $n * 2 ))` changes the result from `5` to `6`. Collapsing the nested subshell in `( (echo "$BASH_SUBSHELL") )` changes its output from `2` to `1`.

### Shell Indentation

Shell scripts can’t be reliably identified by file name alone because Prettier also recognizes them by their shebang. `prettier-plugin-shell` therefore applies `shTabWidth` and `shUseTabs` in its printer, allowing the config’s global indentation defaults to serve other languages without relying on file name overrides to identify shell scripts.

### Shell Language Selection

The shell plugin maintains its own [`Shell` language entry](../packages/prettier-plugin-shell/src/index.ts) independently of GitHub Linguist. Its file names, extensions, and interpreters must reliably identify shell scripts. Formatting data files as Bash can silently change their contents. For example, Bash treats an unquoted `&` in a dotenv URL as a shell operator, so the formatter splits the value across lines.

To [select a `sh-syntax` variant](../packages/prettier-plugin-shell/src/infer-variant/index.ts), the `sh` parser first checks the file name and extension, matching both case-insensitively as Prettier does. If neither selects a variant, it checks the shebang and falls back to Bash. The plugin recognizes ksh file names because Bash accepts much of ksh’s syntax. A `.ksh` file uses Bash by default and mksh with a `#!/bin/mksh` shebang. The plugin omits Nushell and Tcsh because their syntax is incompatible with Bash.

The `.zsh` and `.zsh-theme` extensions, Zsh startup names such as `.zshrc` and `zshrc`, and a `zsh` shebang all identify the `LangZsh` variant. Formatting these scripts as Zsh preserves the command existence check `$+commands[git]` and the hyphenated key in `${hook_com[branch-replace]}`.

In Markdown and MDX, Prettier passes the fence body and the enclosing document’s path to the embedded parser. Without a shebang, the `sh` parser would fall back to Bash. Bash rejects both a Bats `@test` block and the mksh command `foo |& # Comment`, so Prettier would leave either fence unformatted. Separate language entries map the `bats`, `mksh`, and `zsh` fence labels to parsers of the same names. Each selects its dialect for parsing, printing, and comment formatting. File names, extensions, and interpreters stay on the `Shell` entry so Prettier’s `getFileInfo` continues to report `sh` for standalone files in all three dialects.

`sh-syntax` 0.8.7 describes its Zsh support as experimental. In a nested parameter expansion, its printer can move a backslash line continuation from before `:#` into the filter pattern. The added indentation becomes part of the pattern, so a filter such as `:#foo*` can retain `foo1`. A second formatting pass adds more indentation.

The plugin omits ambiguous extensions such as `.cgi`, which can also identify Perl or Python scripts. It omits generated wrappers such as `gradlew` by name because regeneration overwrites formatting changes. Tool names such as `husky` serve as aliases so existing Markdown code fences still format as shell scripts.

The hook rule matches dotless filenames directly inside `.hooks`, `.husky`, and `.vite-hooks`, so a `pre-commit` script can format as shell without a shebang. Requiring a dotless name keeps shell formatting from changing patterns in files such as `.husky/.gitignore`. Prettier checks the hook path before the interpreter. Repositories with a non-shell hook at a matching path can set its parser explicitly or exclude it from formatting.

## Compatibility

### Node.js Engine Ranges

The root `package.json` sets a newer Node.js minimum for development than `packages/prettier/package.json` sets for consumers. The consumer minimum also applies to code the published config bundles from `@standard-config/utilities`, `prettier-plugin-shell`, and `prettier-plugin-typescript`. The [**Node.js compatibility**](../AGENTS.md#compatibility) rule prevents the development runtime from becoming an accidental consumer requirement.

## Comment Formatting

### Whitespace Before Directives

The shell and TypeScript plugins recognize a supported directive after any whitespace its reader skips between the comment opener and the directive on the same line. If several tools read the same directive, the plugins protect its text and target whenever any of them recognizes it.

For a recognized `//` directive, the [conversion rules](#directive-conversion) apply as they would with an ordinary space after `//`. Conversion removes any initial run of spaces and tabs after `//` and preserves all remaining whitespace before the directive. For example, ESLint accepts a no-break space before `global` and reads the declaration once the comment converts.

c8 and the Node.js test runner require exactly one ASCII space between `/*` and a coverage hint. Replacing other whitespace with a space can activate the hint.

The TypeScript plugin keeps `//#` and `//@` source map comments as written, including any ECMAScript whitespace after the marker. Inserting a space between `//` and the marker would prevent readers from recognizing the directive. For `sourceMappingURL`, ECMA-426 allows zero or more whitespace characters after either marker. TypeScript requires exactly one ASCII space.

Node.js uses V8 to read `sourceMappingURL` and `sourceURL` in modules. V8 accepts either marker followed by exactly one ECMAScript whitespace character, such as a no-break space. It also reads `debugId` after `#` with that same spacing. For evaluated code, the Node.js source map cache looks for `//#` or `/*#` followed by one or more whitespace characters before `sourceMappingURL` or `sourceURL`.

### Directive Conversion

The TypeScript plugin’s conversion rules are defined by [`formatGroup`](../packages/prettier-plugin-typescript/src/wrap-comments/index.ts) and [`moveTrailingComments`](../packages/prettier-plugin-typescript/src/move-trailing-comments/index.ts). They cover directives matched by [`BLOCK_DIRECTIVE_PATTERN`](../packages/prettier-plugin-typescript/src/constants/index.ts), trailing suppressions, and qualifying fall-through comments.

The conversion policy deliberately includes bare `eslint-disable` and `eslint-enable` (without `-line` or `-next-line`), their `oxlint-` forms, and ESLint configuration comments: `eslint` rule settings, `eslint-env`, `exported`, `global`, and `globals`. Converting `//` to `/* … */` can activate previously ignored settings or suppressions, giving ESLint directives the block form their authors presumably intended. A `// global …` line intended as prose can consequently become a declaration. This is an accepted consequence.

[ESLint 10 reports `/* eslint-env */` comments as errors](https://eslint.org/docs/latest/use/migrate-to-10.0.0#-eslint-env-comments-are-reported-as-errors). `eslint-env` is deliberately converted for consistency, with these errors accepted as a consequence.

The plugin recognizes an `eslint` rule setting when the first rule’s colon is followed on the same line by optional spaces or tabs and any non-whitespace character, even a comma. When an unfinished setting such as `// eslint no-console:` starts a paragraph, the plugin keeps that line as written so reflow cannot complete the setting.

When a directive’s rule or name list spans several `//` comments, only the eligible directive line converts. The plugin formats the lines that continue the list as ordinary comments. This partial conversion is an accepted limitation. A bare `// eslint-disable` above rule names can become `/* eslint-disable */` and suppress every rule, whether the names are indented or not. If a rule setting is split inside an array, the converted line can contain an incomplete setting that ESLint cannot parse.

For `no-fallthrough`, ESLint and Oxlint check the last comment before a later `case` or `default`, or just inside the closing brace of a block that forms the whole preceding clause. ESLint’s default pattern, `/falls?\s?through/iu`, is case-insensitive and allows at most one whitespace character between the words. ESLint looks for the phrase anywhere in the body and excludes its own directive comments. Oxlint’s default matcher trims the comment body, lowercases ASCII letters, and accepts only `fall through`, `falls through`, `fallthrough`, or `fallsthrough`. See the [ESLint matcher](https://github.com/eslint/eslint/blob/v10.14.0/lib/rules/no-fallthrough.js#L18-L77) and the [Oxlint matcher](https://github.com/oxc-project/oxc/blob/oxlint_v1.95.0/crates/oxc_linter/src/rules/eslint/no_fallthrough.rs#L409-L451).

The plugin uses ESLint’s default pattern and directive exclusion at both positions. When it recognizes a marker on input, it preserves the comment text and keeps the marker last. An eligible `//` marker can convert to block form when its entire text matches the pattern. A marker covered by a directive keeps its original form.

Formatting a comment so that `no-fallthrough` recognizes a marker for the first time is an accepted limitation. Joining `// falls` and `// through`, wrapping prose, collapsing whitespace, or reflowing a block comment can form the phrase. Removing a final empty `//` after a marker or moving a trailing comment containing the phrase into the last position can also make the marker count. When reflow forms an exact marker in an eligible group of `//` comments, the plugin can convert it to block form in the same pass. An exact marker formed by moving a trailing comment can convert on the next pass. The output is stable after the second pass.

ESLint’s `default-case` rule checks the last comment after the final `case`. Its default pattern, `/^no default$/iu`, applies to the trimmed comment body. The plugin keeps a matching `//` comment separate from neighboring prose and leaves it trailing when it follows code. It preserves the text of matching block comments, including multiline markers. These text checks also apply outside switches. An ordinary `//` comment on a switch’s closing brace can move inside the switch, below a marker that ESLint honored on input. The rule then reports the missing `default` only if the new last comment fails to match the pattern. This loss of exemption is an accepted limitation. If reflow turns the moved comment into `no default`, the switch stays exempt. ESLint can also stop reporting a missing `default` if ordinary reflow forms a marker from neighboring text or removes a final empty `//` after an existing marker. Comments matched only by a custom `commentPattern` receive ordinary formatting. See the [ESLint matcher](https://github.com/eslint/eslint/blob/v10.14.0/lib/rules/default-case.js#L84-L92).

### Directive Names in Prose

The shell and TypeScript plugins match markers in any letter case when the match only keeps a comment as written. The exceptions are [editor modelines](#editor-modelines) and the following directive names, which can also start ordinary prose.

- In ESLint configuration comments, the exceptions are `eslint` followed by a space or tab, `exported`, `global`, and `globals`.
- Shell comments recognize bare `bats`, `region`, and `shellcheck`. Shell scheduler lines recognize `flux:`, `FLUX:`, and `OAR`.
- In TypeScript `//` comments, the exception is `region` without a `#` prefix.

With other spellings, comments such as `# Flux: the rate of flow` and `// Global counter` receive ordinary prose formatting. They can wrap, join neighboring lines, or move above code.

When deciding whether a word can start a wrapped line, the plugins ignore case if any marker beginning with that word ignores case. For example, only lowercase `bats` counts as a directive on its own, but `bats file_tags=` and `bats test_tags=` match in any letter case. To avoid creating either tag directive, the shell plugin keeps `Bats` on the preceding line even when wrapping prose.

### Editor Modelines

The shell and TypeScript plugins skip [recognized Emacs and Vim modelines](../packages/utilities/src/editor-directives/index.ts) when wrapping or moving comments. Their shared `EDITOR_MODELINE_PATTERN` follows the editors’ case-sensitive syntax. Capitalized `Vim` counts only when the first word after the colon begins with `set`, as in `Vim: set ts=4:`. The shell reflow guard also matches `-*-`, `vi:`, and `vim:` exactly. Text beginning with `Ex:` or `VI:` wraps as ordinary prose.

The underlying printer can still place a trailing comment on another line. The plugins accept two effects of line placement. Adding a blank line after a shebang moves an Emacs `-*-` modeline from the second line to the third, where Emacs ignores it. Changing the number of lines around Vim modelines can change which settings Vim reads or the order it applies them in. Emacs file-local variable blocks receive ordinary comment formatting.

### Formatting Stability

An empty `//` can be the line a suppression covers. Removing it while moving a trailing comment or converting a directive can put a different comment under that suppression. The [**Comment reflow tests**](../AGENTS.md#plugins) check placement on the first pass because formatting the result again can leave the suppression on the wrong target.

The extra formatting passes in [`wrapComments`](../packages/prettier-plugin-typescript/src/wrap-comments/index.ts) are intentional. Formatting first makes every edit use the lines Prettier prints. Formatting the edited code again keeps a directive as `//` when converting it would move it off the code it covers, and leaves a moved comment in its original place when Prettier would print it after code again.

In each round, the plugin tries the remaining trailing directive conversions together. It compares the code Prettier prints on each candidate’s line with a version that keeps all candidates as `//` and includes the same other edits. If one conversion changes the code on another directive’s line, both can stay as `//` even when one could convert on its own without changing the code.

On every pass, the TypeScript plugin formats JavaScript and TypeScript comments on lines delimited by line feeds (LF). When Prettier preserves U+2028 or U+2029, the separator stays inside the same line. For example, the plugin moves an eligible trailing comment above the entire line, including the code before the separator. A next-line directive protects even a trailing `//` comment after the separator. If Prettier prints a line break containing LF in its place, the plugin may take a second pass to convert a directive, move a trailing comment, or reflow nearby prose.

Two checks follow another reader’s line boundaries. To find a TypeScript suppression on the last line of a block comment, `getLastCommentLine` also splits at CR, U+2028, and U+2029. To decide whether to try TSX first, the Oxc parser wrapper follows Prettier’s `isProbablyJsx` heuristic, whose patterns can match at the start of a line after either separator.

Prettier counts only spaces and tabs as indentation when deciding whether a comment is on its own line. The plugin uses the same rule for comment reflow. If the indentation includes other ECMAScript whitespace, such as U+00A0, the first pass can leave a directive as `//`, adjacent prose lines separate, or a JSDoc comment unwrapped. When Prettier reindents the comment with spaces or tabs and keeps it on its own line, the plugin makes the deferred edit on the second pass. If Prettier prints the comment after the preceding code on the same line, the plugin formats it as that code’s trailing comment on the first pass.

The [`@format` merge exception](#typescript-limitations) changes when stability is measured. The other criteria in [**General formatter defects**](../AGENTS.md#plugins) and the directive target rule in [**Whole comments**](../AGENTS.md#plugins) apply on every pass.

Before adding a line to a paragraph, [`parseNodes`](../packages/utilities/src/format-comment-block/index.ts) checks whether joining lines or collapsing spaces would create a directive. Some directives can start mid-sentence. For example, joining a line ending in `cspell:` to one beginning with `words` can turn prose into a word list. When the plugin recognizes a directive in the proposed text, the line stays as written on its own. Starting a new paragraph with that line could change where the next formatting pass splits the paragraph.

### Next-Line Directives

The shell and TypeScript plugins protect only the line directly below `cspell:disable-next-line`, even when that line is empty. With CRLF line endings, CSpell’s matcher reaches only the empty line. With LF or CR line endings, it can skip one empty line and ignore text on the following line. Wrapping a comment on that line or moving a trailing comment above its code can expose words to spell checking. That loss of suppression is an accepted limitation. See [CSpell’s next-line matcher](https://github.com/streetsidesoftware/cspell/blob/v10.6.0/packages/cspell-lib/src/lib/Settings/RegExpPatterns.ts#L15).

For detect-secrets to recognize a C-style `pragma: allowlist nextline secret`, the line must start with the `/*` opener after any indentation and include the closing `*/`. A bare `* pragma: allowlist nextline secret` continuation can reflow as prose. See the [detect-secrets allowlist matcher](https://github.com/Yelp/detect-secrets/blob/v1.5.0/detect_secrets/filters/allowlist.py#L72-L87).

The TypeScript plugin keeps a comment directly below a next-line coverage hint as written. If code is directly below the hint, its trailing comment stays on that line. Both protections apply to counted hints such as `/* c8 ignore next 2 */`. When one or more blank lines separate a hint from its code, moving the code’s trailing `//` comment into the gap is an accepted limitation. For tools that count lines, joining, wrapping, or moving later comments can also change which statements the hint skips. That change in coverage is accepted. Comment reflow preserves coverage range markers.

ShellCheck directives are deliberately excluded from the [shared next-line pattern](../packages/utilities/src/constants/index.ts). `# shellcheck disable=…` continues to apply across intervening comment lines, so moving a comment between the directive and its command doesn’t change the suppression.

Semgrep checks a finding’s own line and the line immediately above it for `nosem` or `nosemgrep`, ignoring case. Moving a block comment’s closing `*/` onto its own line can separate a suppression from the code it covers. See [Semgrep’s matcher](https://github.com/semgrep/semgrep/blob/v1.187.0/src/reporting/Nosemgrep.ml#L154-L177).

After `sh-syntax` prints the script, the shell plugin groups consecutive full-line `#` comments at the same indentation into a block. Because shell has no block comments, a `# prettier-ignore` line protects its whole block from reflow, including the lines above and below the marker. `sh-syntax` still formats the command beneath the marker. The TypeScript plugin keeps its marker with the comment directly below it, preserves that comment as written, and can wrap the surrounding prose.

### Shell Directives

Of Prettier’s pragma options, the shell plugin honors only `requirePragma`. It formats a script that starts with `# @noformat` even with `checkIgnorePragma` enabled, and `insertPragma` adds no pragma.

Shell comment reflow skips [recognized scheduler lines](../packages/prettier-plugin-shell/src/constants/index.ts). For Slurm, that includes the `#SBATCH hetjob` boundary between job components and disabled options such as `# SBATCH --time=01:00:00`. LoadLeveler directives, Slurm burst buffer directives, Cobalt options, and Zsh completion headers receive ordinary comment formatting.

A trailing backslash continues a Torque PBS directive onto the next line, even without a `#PBS` marker. The plugin preserves comment lines in the continuation and avoids moving trailing comments into it.

Flux requires the same prefix and tag on every line of a triple-quoted value, including its closing line. For example, `# flux:` and `#flux:` are different sentinels. Shell comment reflow skips each recognized line. See the [Flux submission directive specification](https://flux-framework.readthedocs.io/projects/flux-rfc/en/latest/spec_36.html).

### TypeScript Limitations

The TypeScript plugin accepts these limitations.

- A comment containing a standalone `@flow` or `@noflow` token stays as written, wherever the comment appears. Reflow can change how many header comments precede the pragma, moving it into or out of the range [Flow scans for it](https://flow.org/en/docs/config/options/#toc-max-header-tokens).
- Comments in indented embeds, such as code blocks in Markdown list items, are measured from column 0 of the embedded code. The surrounding indentation can make the final lines exceed the requested print width.
- In the body of a doc comment, a line containing `|` outside code spans and inline tags counts as a Markdown table row. Prose on that line stays as written. A block tag’s opening line follows the tag’s own formatting rules, so the description after `@param {string | number}` can wrap.
- JetBrains inspection and language injection comments, JSHint directives, and TSLint directives receive ordinary comment formatting.
- When Prettier merges `@format` into an existing docblock with `insertPragma`, the plugin defers its comment edits for that run. On the next run, comments outside the docblock can wrap, move, or convert. The docblock’s prose stays as printed. The output is stable by the end of the second run after the merge.
