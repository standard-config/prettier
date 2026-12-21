# Project Documentation

See [`AGENTS.md`](../AGENTS.md) for project instructions.

## Accepted Limitations

- Changing line placement around [editor modelines](#editor-modelines) can change which settings Emacs or Vim reads. Emacs file-local variable blocks receive ordinary comment formatting.
- Comment edits can make [`no-fallthrough` recognize a marker](#fall-through-comments) for the first time.
- [Converting ESLint directives](#directive-conversion) that span several comments can broaden a suppression or leave a rule setting incomplete. Converting `eslint-env` triggers an error in ESLint 10.
- Converting [`eslint-disable`, `eslint-enable`, their Oxlint equivalents, or an ESLint configuration comment](#directive-conversion) from `//` to block form can activate a previously ignored suppression or setting.
- [`cspell:disable-next-line` followed by an empty line](#next-line-directives) can gain or lose coverage of text on the following line.
- Editor tooltips for inherited options can show the default from Prettier or a plugin even when [Standard Config sets a different value](#config-contract).
- [EditorConfig exceptions](../packages/prettier/bin/generate-editorconfig.ts) in hook directories match only ASCII case variants of Prettier’s built-in file names. For example, `JaKefile` with a Kelvin sign (U+212A) gets shell indentation even though Prettier recognizes it as JavaScript.
- File names that Prettier recognizes can miss an [override pattern](#file-name-overrides) because of case and lose that override’s formatting options.
- [Formatting some comments takes a second pass](#formatting-stability) when Prettier changes the indentation or line breaks on the first pass. Comments between an interface property’s colon and its type can take a third pass.
- If a shebang names an unsupported shell, the [`sh` parser falls back to Bash](#shell-language-selection) unless the file name or extension selects a dialect. It can reject the script or change its meaning. For example, Bash reads mksh’s `|&` coprocess operator as a pipe for both standard output and standard error.
- If an [`env` shebang](#shell-language-selection) puts an option or assignment before the interpreter, the `sh` parser falls back to Bash unless the file name selects a dialect.
- If Prettier moves a directive off its target on the second pass with `tsCommentWrap: 'none'`, [the same move can happen on the first pass with `tsCommentWrap: 'all'`](#formatting-stability).
- In an HTML attribute value, [a converted directive](#embedded-code) can move from its own line onto the line of code below it.
- Joining [touching multi-line JSDoc comments](#touching-block-comments) can add earlier paragraphs to a declaration’s documentation when TypeScript previously showed only the last comment.
- JSON keeps its key order with the [default plugin lists](#config-contract) unless the file name selects the [JSON override](#json-sorting) and Prettier uses the `json` parser, or `package.json` uses its separate `json-stringify` sorter.
- Moving a `//` comment from a switch’s closing brace below a [`no default` marker](#default-case-comments) can end the switch’s `default-case` exemption in ESLint or Oxlint. Forming a final marker from neighboring text or removing an empty final `//` after a marker can make the switch exempt.
- [Oxc output](#oxc-parser-parity) can differ from the built-in parser’s output when the built-in parser includes a neighboring comment in a node’s range.
- [`oxc-ts` can split a declaration that `typescript` keeps together](#oxc-parser-parity) when `await` and `using x = foo();` occupy successive lines. The split occurs where `oxc-ts` accepts the input and parses `await` as an identifier, including at the top level of a `.ts` file. In module context, TypeScript reports a syntax error on the split output.
- [`oxc-ts` rejects U+0085 and U+200B](#oxc-parser-parity) where Prettier’s `typescript` parser accepts them as whitespace.
- [Partial ranges in shell files](#range-formatting) leave the shell code as written while Prettier still applies `endOfLine`.
- Prettier can change the grouping of [JSDoc-style nullable and non-nullable types](#jsdoc-style-types) or move a comment. The output can change or fail to parse on the next pass, including when Prettier omits a required semicolon after a postfix `?` with `semi: false`.
- [Prettier’s code layout and line endings](#directive-targets) can change which code a line-based directive covers even with comment formatting disabled.
- Prettier’s `typescript` parser can [repeat all or part of the last statement](#oxc-parser-parity) when a line break separates a top-level `await` from its operand. This also affects HTML `<script type="application/x-typescript">` blocks.
- [Range formatting](#range-formatting) with either JSON sorter can reorder keys outside the selection. The recursive sorter can also sort an ignored property’s value when Prettier reprints that value separately.
- Shell formatting can [move the cursor away from its original text](#shell-cursor-offsets) when the text before or around it changes.
- [Shell language selection](#shell-language-selection) can classify a dotless, non-shell hook as a shell script.
- Shell printers can [change a parameter expansion’s operand or operator](#shell-parameter-expansion-operands) when a backslash continues the line in or around an operator following a subscripted parameter or nested Zsh expansion. A split `@Q` can make the second pass fail. A continuation inside `:-` or `:+` can turn the expansion into a slice even after a bare name.
- Shell scripts with [`# prettier-ignore`](#next-line-directives) still pass through `sh-syntax`, which formats the command beneath the marker. The shell plugin then skips the marker’s printed comment block during reflow.
- Sorting JSON keys can [change the behavior of tools that use key order](#json-key-order) or [separate a group of properties from its heading or range directive](#comments-in-sorted-json).
- The shell plugin honors only `requirePragma` among Prettier’s pragma options. Scheduler directives outside the [protected forms](#shell-directives) and Zsh completion headers receive ordinary comment formatting.
- The TypeScript plugin can [initialize a lazy wrapper again](../packages/prettier-plugin-typescript/src/plugin-hooks/index.ts) when it looks for an earlier parser, including during comment formatting. The resolver checks the last matching parser because a wrapper can remove itself from the plugin list before delegating. If the last match after removal is another wrapper that spreads Standard Config’s parser or inherits from it, the resolver can mistake it for the selected wrapper and skip its hooks.
- The workspace tests require a Node.js version that Vite+ supports and that provides `mkdtempDisposableSync`, available since Node.js 24.4.0. The published package supports Node.js 24.0.0 and later.
- [TypeScript comment formatting](#typescript-limitations) can leave lines over the print width in indented embeds or split a statement around a moved comment in embedded code. It can also change whether Flow sees a header pragma. A `|` interpreted as a table separator in a doc comment can leave prose unwrapped. JetBrains inspection and language injection comments, JSHint directives, and TSLint directives receive ordinary formatting. Merging `@format` into a docblock can defer reflow until the next pass.
- When `//` or shell `#` prose contains non-ASCII whitespace beside a directive name, wrapping can [isolate an ESLint configuration keyword, coverage hint, region marker, or Bats tag](#directive-creation-with-unicode-whitespace). In shell, wrapping can also form `# prettier-ignore` and stop reflow of the surrounding comment block.
- When blank lines separate a [coverage hint](#coverage-hints) from its code, reflow can move the code’s trailing `//` comment into the gap. Joining, wrapping, or moving later comments can also change the lines a counted hint covers.
- With a [literal U+0001 in its input](#typescript-limitations), the TypeScript plugin skips comment edits throughout that input.
- Wrapping immediately after a word that ends in [whitespace the printer trims](#whitespace-at-the-ends-of-words) can change a comment’s layout after the second pass or turn prose into a list item, heading, or separator.

## Architecture

### Config Contract

In the [base config](../packages/prettier/src/base-config/index.ts), a top-level value is the default wherever Prettier or a plugin reads the option. A built-in override sets a value only for the files it matches.

A value can move to the top level only if the override matches every file in which Prettier or a plugin can read the option. The [JSON sorters](#json-sorting) are the only plugins that read `jsonRecursiveSort`, `jsonSortOrder`, or `packageSortOrder`, and each runs only where its override enables it. YAML formatting also runs inside other files, so moving `yamlCollectionStyle: 'block'` to the top level would reformat YAML front matter in Markdown.

`defineConfig` appends the caller’s `plugins` and `overrides` to the corresponding top-level arrays. It also appends the caller’s top-level `plugins` to every built-in override that sets `plugins`. Each list preserves the caller’s order and any duplicates. For every other top-level key, the caller’s value replaces the base value, even when both are arrays.

The shell and TypeScript plugins each support only one registration per formatting call. This limit covers repeated entries for the same object and separately loaded copies of any version.

Each override in `StandardConfig` requires `files` and `options`. To keep glob lists consistent across tools, `files` and the optional `excludeFiles` take arrays even for a single pattern.

At the top level, `undefined` removes the base value for that key. `defineConfig` rejects `null` with a `TypeError`. Removing a formatting option or `plugins` leaves the built-in overrides intact. `plugins: undefined` leaves only the [option declarations](#override-plugin-lists) in the top-level plugin list. `overrides: undefined` removes all built-in overrides.

Prettier applies the top-level options first, then each matching override in order. The last value for each option wins. The caller’s overrides follow the built-in ones, so a matching entry in `overrides` can change a file-specific setting.

| Caller’s Top-Level Setting | Examples That Use It | Settings in Matching Overrides |
| --- | --- | --- |
| `htmlFragmentPrintWidth: 40` | `unmatched.txt` with `--parser markdown` | Markdown files keep `Infinity`. |
| `htmlFragmentSingleAttributePerLine: false` | [`DOC.MD`](#file-name-overrides) | Markdown files keep `true`. |
| `printWidth: 120` | TypeScript files | CSS and HTML files keep `100`. |
| `proseWrap: 'always'` | YAML files and Markdown embedded in other files | Markdown and MDX files keep `'never'`. |
| `yamlCollectionStyle: 'flow'` | Embedded YAML, such as front matter in Markdown | YAML files keep `'block'`. |

`prettier-plugin-markdown-html` reads the two HTML fragment options only when `markdown` or `remark` parses the whole file. The caller’s top-level values apply only to Markdown files outside the override’s patterns. Prettier resolves both values for MDX files, but the `mdx` parser doesn’t use them.

The JSON and `package.json` overrides each set `plugins`. For matching files, as elsewhere, the caller’s plugins take precedence over Standard Config’s plugins when both define the same parser, language, or option. A caller’s `json` parser can replace the [JSON sorter](#json-sorting), and a `json-stringify` parser can replace the `package.json` sorter. If a caller’s plugin redeclares an option, Prettier validates its value against the caller’s declaration.

### File Name Overrides

The config uses [`getSupportedLanguagePatterns`](../packages/utilities/src/get-supported-language-patterns/index.ts) to build [language patterns](../packages/prettier/src/constants/index.ts) that mirror the file names and extensions Prettier lists. These patterns trigger formatting edits, so they follow Prettier’s case-sensitive override matching as the [**Case-insensitive patterns**](../AGENTS.md#plugins) rule requires. Prettier detects languages case-insensitively, so it can recognize a file even when a difference in case prevents an individual override pattern from matching.

For example, `tsconfig.json` gets its curated key order. `TSCONFIG.json` still matches `*.json` and gets generic JSON sorting. With an uppercase extension, `tsconfig.JSON`, `TSCONFIG.JSON`, `data.JSON`, and `PACKAGE.JSON` keep their key order. The CSS, HTML, Markdown, and YAML overrides likewise skip uppercase extensions. The global shell and TypeScript plugins give `SCRIPT.SH` and `INDEX.TS` the same options as their lowercase names.

### JSON Sorting

The [base config](../packages/prettier/src/base-config/index.ts) enables `prettier-plugin-sort-json` for files matching the JSON override, which excludes `package.json` and the YAML patterns. The sorter registers only the `json` parser. With the default parser for each file and no [caller plugins](#config-contract), both `data.json` and `data.webmanifest` sort. Several other names match the override but keep their key order. Prettier uses `jsonc` for `data.jsonc` and `data.code-workspace`, and `json-stringify` for `composer.json`, `package-lock.json`, and `data.importmap`. A `.json5` file falls outside the override, as does JSON in a Markdown or MDX fence. Selecting the `json` parser for a file named `data.txt` also leaves its keys in written order.

The sorter orders object keys recursively, including keys in objects inside arrays. Array elements keep their order. The base config puts `$schema` first and defines curated key orders for named files. Whole-file formatting preserves [nodes marked with `prettier-ignore`](#comments-in-sorted-json).

The `package.json` override loads `prettier-plugin-pkg` for the `json-stringify` parser. Whole-file formatting sorts top-level keys and selected fields, including keys in `dependencies` and `scripts` and the entries in the `files` array. It preserves key order within `browser`, `exports` (including export conditions), `imports`, and `typesVersions`, as well as in tool settings such as `jest.moduleNameMapper` and `lint-staged`.

#### Comments in Sorted JSON

The [**Whole comments**](../AGENTS.md#plugins) protection applies only to the shell and TypeScript plugins’ comment edits. Comments in sorted JSON follow the sorter’s attachment rules. In a whole-file pass, the recursive sorter moves a leading comment with its property. It can sit on the opening-brace line before the first property, directly above a key, or immediately before a key as a block comment on the same line. A next-line directive above a property moves with it. A trailing comment after a property on the same line, or a comment after the last property inside an object, stays with the preceding property.

A heading can move with the first property in its group while the other properties sort elsewhere. Likewise, `cspell:disable` and `cspell:enable` can end up around different properties or in reverse order. In the surveyed layouts, whole-file formatting kept every comment and the second pass reproduced the first.

With the recursive sorter, whole-file formatting prints the node marked with `prettier-ignore` as written, including its internal key order. The marker can precede the root object, a property, a property value, or an array element. A marked property can move with its marker when its siblings sort. [Formatting a range](#range-formatting) can reprint that property’s value separately.

#### JSON Key Order

Sorting can change a tool’s behavior wherever it assigns meaning to the order of object keys. TypeScript 6.0.3 prefers the matching `paths` wildcard with the longest prefix before `*` and breaks a tie in written order. For example, a project uses `"module": "esnext"`, `"moduleResolution": "bundler"`, and `"paths": {"foo/*.js": ["./preferred/*"], "foo/*": ["./fallback/*"]}`. With both target files present, TypeScript resolves `foo/bar.js` to `preferred/bar.ts`. Sorting puts `foo/*` first, and the same import resolves to `fallback/bar.ts`. In `jest.config.json`, sorting can likewise reorder overlapping `moduleNameMapper` patterns. [Jest uses the first match](https://jestjs.io/docs/configuration#modulenamemapper-objectstring-string--arraystring).

### Override Plugin Lists

When a matching override sets `plugins`, Prettier replaces the entire list. The base config deliberately omits the shell and TypeScript plugins from the JSON and `package.json` overrides. Both overrides include the [caller’s top-level plugins](#config-contract). Files with a curated `jsonSortOrder`, such as `tsconfig.json`, inherit the JSON override’s list. `defineConfig` never appends top-level plugins to the caller’s own overrides.

Prettier checks every option in effect for a file against its active plugins. That includes options from earlier matching overrides, such as the Markdown override’s `shUseTabs` setting.

[`transformConfig`](../packages/prettier/src/transform-config/index.ts) prepends a plugin to every `plugins` list, even an empty one. It declares every shipped plugin’s options so Prettier recognizes options such as `jsonSortOrder` when formatting a TypeScript file. Prettier uses the last declaration of each plugin option, so active plugins take precedence over these fallback declarations.

### Oxc Parser Inference

The TypeScript plugin’s [`languages` export](../packages/prettier-plugin-typescript/src/index.ts) reuses Prettier’s JavaScript, JSX, TypeScript, and TSX definitions, changing only their parser lists. Prettier can then infer `oxc` or `oxc-ts` from the same extensions and file names, including `Jakefile`, without separate `parser` overrides in the base config.

When plugins declare the same file extension, Prettier checks later plugins first. A competing entry can select `babel` or `typescript`. Formatting tests can’t detect that fallback when both parsers produce identical output, so the [config’s inference test](../packages/prettier/src/define-config/index.test.ts) checks the parser name that `getFileInfo` infers from the config’s plugin list.

Prettier selects `babel` explicitly for plain `<script>` blocks in Vue and HTML and for MDX imports and exports. It selects `typescript` for HTML `<script type="application/x-typescript">` blocks. Wrapping both built-in parsers keeps comment reflow active in these embeds, which bypass file name inference.

Prettier’s MDX parser reads an import or export block as a paragraph if a comment moves above its opening `import` or `export`. When the parent parser is `mdx` and the embedded parser is `babel`, the plugin therefore keeps trailing comments from moving ahead of the first token. JavaScript and TypeScript fences normally use Oxc, so their comments can still move. A third-party language entry that selects `babel` for an MDX fence gives its first statement the same protection.

### Oxc Parser Parity

The [**Oxc parser parity**](../AGENTS.md#plugins) rule preserves the formatting users get from Prettier’s built-in parsers. For example, `babel` keeps the parentheses in `/** @type {T} */ (obj.key) = value`. Using `@prettier/plugin-oxc` as the reference would drop them.

For code both parsers accept, only the declaration split, statement duplication, and node range differences described below can justify different output.

Both Prettier parsers accept a `.ts` file consisting of `await` on one line and `using x = foo();` on the next. The `typescript` parser prints `await using x = foo();`. The `oxc-ts` parser prints `(await);` on its own line followed by `using x = foo();`. The exception covers this split wherever both parsers accept the input. At the top level of a `.mts` file or inside an async function, `oxc-ts` rejects the example.

ECMAScript requires `await` and `using` on the same line in an `await using` declaration. In module context, TypeScript 6.0.3 parses the original as one declaration with asynchronous disposal. It reports TS1109 (`Expression expected.`) at `(await);` in the `oxc-ts` output. If the compiler emits JavaScript despite that error, it registers `x` for synchronous disposal.

When a line break separates a top-level `await` from its operand, the built-in `typescript` parser can read all or part of the last statement twice. In this `.ts` example, the first statement spans the whole expression and the second covers just `foo();`.

```text
(await // x
 y).foo();
```

If `const z = 1;` follows the call on the next line, the parser reads the call once and the declaration twice. Both copies of the declaration cover the same source range. The `oxc-ts` parser reads each statement once in both examples.

With `typescript`, plain Prettier adds one copy of `foo();` or `const z = 1;` per pass. With `tsCommentWrap: 'all'`, the plugin first formats the code to locate the trailing comment. That pass and the final print each add a copy. The same duplication occurs in HTML `<script type="application/x-typescript">` blocks under the default config. Keeping `await` and its operand on the same line avoids it.

`oxc-ts` follows TypeScript’s case-sensitive rule for declaration file suffixes. Oxc accepts `export const a: string;` in `foo.d.ts` and reports a missing initializer in both `foo.D.TS` and `foo.ts`. Prettier’s built-in `typescript` parser prints it in all three. The two rejections fall outside the parity rule, which covers only code both parsers accept.

The parsers also differ on which characters count as whitespace. If a `.ts` file contains `var x;` with U+0085 (NEXT LINE) or U+200B (ZERO WIDTH SPACE) in place of the space, `typescript` prints `var x;` and `oxc-ts` reports an invalid character at column 4.

Prettier uses node ranges to attach comments, copy source text for `prettier-ignore`, and select statements for range formatting. The range exception applies to Babel’s `import` identifier in `import /* c */ .meta.url`. Its range includes the comment and the space before the dot, and Prettier throws because the comment went unprinted. For JSDoc-style types such as `!string`, `?string`, `?`, and `*`, the `typescript` parser can likewise start the node range at a preceding comment. With default options, Prettier prints `let x: /* c */ !string;` as `let x: !/* c */ string;`.

When a comment printed directly before a `?` or `!` type falls inside its built-in range, Prettier can keep the comment with the type. The accurate `oxc-ts` range lets the printer attach the comment as it would before an ordinary type. For example, when `// prettier-ignore` is on its own line just inside the opening parenthesis, directly above `A  & B`, both parsers print this interface on the first pass with `tsCommentWrap: 'none'`.

```text
interface I {
  a: // prettier-ignore
  (A  & B)?;
  b: V;
}
```

In this output the built-in type range starts at `// prettier-ignore`, and the Oxc range starts at `(`. On the next pass `typescript` keeps the directive with the type and preserves the spaces in `A  & B`. With `oxc-ts`, Prettier prints `a: (A & B)?; // prettier-ignore`. The intersection loses its ignore protection.

The parser names `oxc` and `oxc-ts` matter even when the syntax tree stays the same. Prettier recognizes a fixed set of parser names when it selects the statements to format in a range. Its `estree` printer also checks the parser name when deciding which property keys to quote. When the JavaScript adapter delegates a Flow file to Babel, it must pass `babel-flow` to the printer as well. Otherwise the file can parse correctly but print different property quotes.

Prettier’s built-in parsers set the private `__contentEnd` field on certain node types. It marks the end of the last token before a trailing semicolon or, when there is none, the end of the node. When `prettier-ignore` covers a statement with this field, the `estree` printer copies the source up to that position, then applies its semicolon rules. For example, it prints `export const a = 1;` with `semi: true` and `export const a = 1` with `semi: false`, regardless of whether the input had a semicolon.

Prettier 3.10.3 omits `__contentEnd` on exports of classes, enums, functions with bodies, interfaces, modules, and namespaces. Under `prettier-ignore`, the printer copies the full source range of each such export. It adds no semicolon to `export class A {}`. In `export declare module "foo";`, the semicolon falls inside the export’s range, so the printer keeps it even with `semi: false`.

The [statement-end cases](../packages/prettier-plugin-typescript/src/oxc-parity-cases/index.ts) compare comment placement and ignored statements across both parsers in a pair. The published config’s Prettier peer range starts at the oldest version verified with these private printer conventions.

The adapter matches the built-in parsers’ [grouping of touching block comments](#touching-block-comments).

With reflow off, the parser parity tests require output to stay identical on a second pass. With reflow on, the first pass can move a trailing line comment above a JSDoc comment. The next pass can then expand the JSDoc comment because it now occupies a line of its own. This happens even with a built-in parser, so the plugin tests compare each Oxc pass with the corresponding pass through the wrapped built-in parser.

The `~` range for `oxc-parser` admits patch fixes. A new minor release can change the syntax tree, so adopting it calls for checking parity again. For each new type in the parser’s `visitorKeys`, the [node-type coverage test](../packages/prettier-plugin-typescript/src/create-oxc-parser/index.test.ts) requires a parity case that produces it unless the test documents an exception. From the repository root, `pnpm test:oxc-parser` compares one formatting pass per parser on JavaScript and TypeScript files in installed dependencies, using the config’s formatting options with comment reflow off.

### Range Formatting

Prettier selects nodes for range formatting by [parser name](#oxc-parser-parity) in JavaScript and TypeScript (including `oxc` and `oxc-ts`), JSON, GraphQL, and Vue. When `rangeStart` or `rangeEnd` selects only part of a shell file, Prettier leaves the shell code as written and still applies `endOfLine`. Prettier alone also leaves CSS, Markdown, and YAML syntax as written for a partial range.

With either [JSON sorter](#json-sorting), sorting applies to the text Prettier reprints, which can extend beyond the requested range. For a `data.json` containing `{"z":{"y":1,"b":2},"a":{"d":1,"c":2}}`, selecting the whole `"a":{"d":1,"c":2}` property sorted the root and both nested objects. Selecting only `{"d":1,"c":2}` sorted that value alone. Selecting the final `2` left the input as written. Prettier alone reprinted the same enclosing object for the whole property and kept its key order. In a `package.json` with `"files": ["z", "a"]`, selecting the first string reordered top-level keys and entries in `dependencies`.

For the tested ranges in JSON with and without comments, formatting preserved the original keys and values, allowing for reordering, and kept any comments. The recursive sorter can sort the object value of a property marked with `prettier-ignore` when Prettier reprints the value separately from the marker. When a tested range sorted a marked value, a later whole-file pass kept that sorted text. For every other range tested, formatting the result as a whole file produced the same text as whole-file formatting of the original input.

### Shared Constants Without Module Load Work

The shell and TypeScript plugins import shared patterns from `@standard-config/utilities/constants`. The [**Shared constants**](../AGENTS.md#plugins) constraint prevents those imports from triggering unrelated initialization or introducing a dependency that one plugin can’t load.

`@standard-config/utilities/get-supported-language-patterns` awaits Prettier’s `getSupportInfo()` at module load. The config defines the `GLOB_SET_*` constants that use this helper in `packages/prettier/src/constants`, so importing shared patterns doesn’t trigger that lookup.

The config builds `GLOB_SET_SHELL` from the languages exported by `prettier-plugin-shell`. Moving that lookup into utilities would create a workspace dependency cycle because the shell plugin already depends on utilities.

### Shell Code Simplification

The shell plugin leaves `sh-syntax` simplification off in scripts and shell code fences because its rewrites can change Bash output. With `n='1 + 2'`, removing the `$` from `$(( $n * 2 ))` changes the result from `5` to `6`. Collapsing the nested subshell in `( (echo "$BASH_SUBSHELL") )` changes its output from `2` to `1`.

### Shell Cursor Offsets

The [shell printer](../packages/prettier-plugin-shell/src/index.ts) prints the entire file from its source text. Prettier has no printed shell token to track, so `formatWithCursor` compares the original and formatted text to place the cursor. In `echo abcd # one two three four`, offset `7` is inside `abcd`. Moving the comment above the command sends the cursor to offset `0`, at the start of the comment. With `shCommentWrap: 'none'`, the comment stays on the command line and the cursor stays at `7`.

### Shell Indentation

Shell scripts can’t be reliably identified by file name alone because Prettier also recognizes them by their shebang. `prettier-plugin-shell` therefore applies `shTabWidth` and `shUseTabs` in its printer, allowing the config’s global indentation defaults to serve other languages without relying on file name overrides to identify shell scripts.

### Shell Language Selection

Even closely related shells need separate formatting tests, so the plugin limits support to Bash, Bats, `sh`, and Zsh.

The shell plugin maintains its own [`Shell` language entry](../packages/prettier-plugin-shell/src/index.ts) independently of GitHub Linguist. Its file names, extensions, and interpreters must reliably identify shell scripts. Formatting data files as Bash can silently change their contents. For example, Bash treats an unquoted `&` in a dotenv URL as a shell operator, so the formatter splits the value across lines.

To [select a `sh-syntax` variant](../packages/prettier-plugin-shell/src/infer-variant/index.ts), the `sh` parser first checks the file name and extension, matching both case-insensitively as Prettier does. If neither selects a variant, it checks the shebang and falls back to Bash.

In a shebang, the `sh` parser recognizes `bats` or `zsh` under `/bin/`, `/usr/bin/`, or `/usr/local/bin/`. It also recognizes `env` in those directories when only spaces or tabs separate it from the interpreter name. An intervening option or assignment prevents a match. With `#!/usr/bin/env -S zsh -f` and no file name that selects a dialect, `sh` falls back to Bash and can reject Zsh syntax. Prettier likewise reads the first word after `/usr/bin/env` when inferring a parser from a shebang. For an otherwise unrecognized dotless file, it finds no parser for `-S`. Either a `.zsh` extension or an explicit `zsh` parser setting selects Zsh regardless of that shebang.

The `.zsh` and `.zsh-theme` extensions, Zsh startup names such as `.zshrc` and `zshrc`, and a recognized `zsh` shebang all identify the `LangZsh` variant. Formatting these scripts as Zsh preserves the command existence check `$+commands[git]` and the hyphenated key in `${hook_com[branch-replace]}`.

In Markdown and MDX, Prettier passes the fence body and the enclosing document’s path to the embedded parser. Without a shebang, the `sh` parser would fall back to Bash. Bash rejects a Bats `@test` block, so Prettier would leave the fence unformatted. Separate language entries map the `bats` and `zsh` fence labels to parsers of the same names. Each selects its dialect for parsing, printing, and comment formatting. File names, extensions, and interpreters stay on the `Shell` entry so Prettier’s `getFileInfo` continues to report `sh` for standalone files in both dialects.

The plugin omits ambiguous extensions such as `.cgi`, which can also identify Perl or Python scripts. It omits generated wrappers such as `gradlew` by name because regeneration overwrites formatting changes. Tool names such as `husky` serve as aliases so existing Markdown code fences still format as shell scripts.

The hook rule matches dotless filenames directly inside `.hooks`, `.husky`, and `.vite-hooks`, so a `pre-commit` script can format as shell without a shebang. Requiring a dotless name keeps shell formatting from changing patterns in files such as `.husky/.gitignore`. Prettier checks the hook path before the interpreter. Repositories with a non-shell hook at a matching path can set its parser explicitly or exclude it from formatting.

### Shell Parameter Expansion Operands

With simplification off, the Bash, Bats, and Zsh variants of `sh-syntax` 0.8.7 can change an operand or operator after a subscripted parameter such as `arr[@]` or `arr[1]`. In Zsh, the operator can also follow a nested expansion such as `${arr[@]}`. The affected region for a backslash line continuation starts just before the closing `]` or inner `}` directly preceding the operator, runs through the operator (including between its characters), and ends at the start of the operand. A continuation before the `]` in `[@]` can affect all three variants. Before the `]` in a numeric subscript such as `[1]`, it can affect Zsh and leaves the operand intact in Bash and Bats. Numeric slices preserve their offsets and lengths.

The first pass can insert a space and any continued-line indentation at the start of the operand, even inside double quotes. This affects default, assignment, error, and alternative values, as well as removal and substitution patterns. It can change case-modification patterns in the Bash and Bats variants. In Zsh, it can change a filter pattern after `:#` or invalidate an array name after `:|` or `:*`. For example, with `arr=(foo1 bar1)`, `${arr[@]#foo}` removes the `foo` prefix from `foo1`. A continuation immediately after `#` makes the printed pattern start with a space, so `foo1` stays intact. A continuation between the slashes in `//` can likewise add a space to the start of the pattern while leaving the operator intact. For these word and pattern operands, the second pass joins the lines and keeps the added whitespace. The third pass produces the same text.

The position of the continuation also determines whether the operator itself changes.

- A continuation inside `##`, `%%`, `/#`, or `/%` can split the operator. The same applies to `^^` and `,,` in Bash and Bats. The second pass joins the lines with a space between the operator’s characters, leaving the second character in the pattern. The third pass produces the same text. Anchored substitutions `/#` and `/%` can also split when the continuation falls just before the operator or just before an affected closing delimiter. A continuation after the intact operator preserves the anchor.
- In the experimental Zsh variant, a continuation inside the uppercase modifier `:u` after a subscripted parameter or nested expansion can turn the modifier into a slice with offset `u`. The printer keeps the continuation, and the output is stable after the first pass. A continuation before `:` or before the preceding closing delimiter preserves the modifier.
- With `@Q` in the Bash and Bats variants, a continuation before `@`, between `@` and `Q`, or at an affected closing bracket can make the printer insert a space after `@`. The second pass rejects ` Q` as an invalid `@` expansion operator.

When a continuation splits `:-` or `:+`, all three `sh-syntax` variants read the split forms they accept as slices, even after a bare parameter name. The printer keeps the continuation and inserts a space before the offset. Bash and Zsh then read a slice where the input supplied a default or alternative value. The printed form is stable after the first pass. With a bare name, the other tested continuations preserve the operand when the parser accepts the input. In particular, splitting the Zsh modifier `:u` after a bare name leaves the modifier intact.

## Comment Formatting

### Directive Conversion

The TypeScript plugin’s conversion rules are defined by [`formatGroup`](../packages/prettier-plugin-typescript/src/wrap-comments/index.ts) and [`moveTrailingComments`](../packages/prettier-plugin-typescript/src/move-trailing-comments/index.ts). They cover directives matched by [`BLOCK_DIRECTIVE_PATTERN`](../packages/prettier-plugin-typescript/src/constants/index.ts), trailing suppressions, and qualifying fall-through comments.

The conversion policy deliberately includes bare `eslint-disable` and `eslint-enable` (without `-line` or `-next-line`), their `oxlint-` forms, and ESLint configuration comments: `eslint` rule settings, `eslint-env`, `exported`, `global`, and `globals`. Converting `//` to `/* … */` can activate previously ignored settings or suppressions, giving ESLint directives the block form their authors presumably intended. A `// global …` line intended as prose can consequently become a declaration. This is an accepted consequence.

[ESLint 10 reports `/* eslint-env */` comments as errors](https://eslint.org/docs/latest/use/migrate-to-10.0.0#-eslint-env-comments-are-reported-as-errors). `eslint-env` is deliberately converted for consistency, with these errors accepted as a consequence.

The plugin recognizes an `eslint` rule setting when the first rule’s colon is followed on the same line by optional spaces or tabs and any non-whitespace character, even a comma. When an unfinished setting such as `// eslint no-console:` starts a paragraph, the plugin keeps that line as written so reflow cannot complete the setting.

When a directive’s rule or name list spans several `//` comments, only the eligible directive line converts. The plugin formats the lines that continue the list as ordinary comments. This partial conversion is an accepted limitation. A bare `// eslint-disable` above rule names can become `/* eslint-disable */` and suppress every rule, whether the names are indented or not. If a rule setting is split inside an array, the converted line can contain an incomplete setting that ESLint cannot parse.

#### Embedded Code

Whenever Prettier calls the parser with `parentParser` set, the TypeScript plugin skips all trailing `//` conversions, including suppressions and fall-through comments. The [surrounding file’s layout](#typescript-limitations) can split a line that would stay intact in the plugin’s conversion check. A directive that covered the whole statement could then cover only its last line.

For example, the rule applies inside a `<script>` element in an HTML template literal. Statements in the surrounding JavaScript file still follow the [standalone conversion check](#formatting-stability).

Directives on their own lines remain eligible for conversion with `tsCommentWrap: 'all'` or `'full-line'`. In the embedded examples tested, these conversions preserved the code layout outside HTML attribute values.

Inside an attribute, the parent printer can put the converted block comment on the same line as the code below it. This happened in short native `onclick` handlers in HTML, Vue templates, and raw HTML in Markdown. The Vue example kept the line comment with [`v-on:click` or `@click`](https://vuejs.org/guide/essentials/event-handling.html).

For `prettier-ignore`, the target stays the same because [Prettier ignores the next syntax node](https://prettier.io/docs/ignore#javascript). In all three `onclick` examples, `/* prettier-ignore */ foo( a,b );` leaves the call untouched just as `// prettier-ignore` does on the line above it.

Under [**Supported inputs**](../AGENTS.md#plugins), the project accepts this layout for the following comments because the cited guides don’t document their use inside native HTML handler values.

- [Biome](https://biomejs.dev/guides/suppressions/) suppressions, [ESLint](https://eslint.org/docs/latest/use/configure/plugins#specify-a-processor) and [Oxlint](https://oxc.rs/docs/guide/usage/linter#what-oxlint-supports) directives, and [fall-through markers](#fall-through-comments). Biome and [Vue’s ESLint plugin](https://eslint.vuejs.org/rules/comment-directive.html) describe HTML comments. ESLint delegates code extraction to processors, and Oxlint lints only `<script>` blocks in Vue files.
- Coverage hints in [c8](https://github.com/bcoe/c8#ignoring-uncovered-lines-functions-and-blocks), [Istanbul](https://github.com/istanbuljs/nyc#parsing-hints-ignoring-lines), [Node.js](https://nodejs.org/api/test.html#collecting-code-coverage), and [Vitest’s V8 provider](https://vitest.dev/guide/coverage.html#ignoring-code).
- JSX pragmas in [Babel](https://babeljs.io/docs/babel-plugin-transform-react-jsx) and [TypeScript](https://www.typescriptlang.org/tsconfig/jsx.html), and [TypeScript suppressions](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-3-9.html#-ts-expect-error-comments).

#### Fall-Through Comments

For `no-fallthrough`, ESLint and Oxlint check the last comment before a later `case` or `default`, or just inside the closing brace of a block that forms the whole preceding clause. ESLint’s default pattern, `/falls?\s?through/iu`, is case-insensitive and allows at most one whitespace character between the words. ESLint looks for the phrase anywhere in the body and excludes its own directive comments. Oxlint’s default matcher trims the comment body, lowercases ASCII letters, and accepts only `fall through`, `falls through`, `fallthrough`, or `fallsthrough`. See the [ESLint matcher](https://github.com/eslint/eslint/blob/v10.14.0/lib/rules/no-fallthrough.js#L18-L77) and the [Oxlint matcher](https://github.com/oxc-project/oxc/blob/oxlint_v1.95.0/crates/oxc_linter/src/rules/eslint/no_fallthrough.rs#L409-L451).

The plugin uses ESLint’s default pattern and directive exclusion at both positions. When it recognizes a marker on input, it preserves the comment text and keeps the marker last. An eligible `//` marker can convert to block form when its entire text matches the pattern. A marker covered by a directive keeps its original form.

Formatting a comment so that `no-fallthrough` recognizes a marker for the first time is an accepted limitation. Joining `// falls` and `// through`, wrapping prose, collapsing whitespace, or reflowing a block comment can form the phrase. Removing a final empty `//` after a marker or moving a trailing comment containing the phrase into the last position can also make the marker count. When reflow forms an exact marker in an eligible group of `//` comments, the plugin can convert it to block form in the same pass. An exact marker formed by moving a trailing comment can convert on the next pass. The output is stable after the second pass.

#### Default-Case Comments

With the default options for `default-case`, [ESLint](https://github.com/eslint/eslint/blob/v10.14.0/lib/rules/default-case.js#L84-L92) checks the last comment after the final `case` clause and tests its trimmed body against `/^no default$/iu`. [Oxlint](https://github.com/oxc-project/oxc/blob/oxlint_v1.96.0/crates/oxc_linter/src/rules/eslint/default_case.rs#L155-L171) checks the last comment between the start of the final `case` and the end of the switch. It compares the trimmed body with `no default`, ignoring ASCII case. Neither linter reads a comment after the switch’s closing brace, even on the same line.

The plugin keeps a matching `//` comment separate from neighboring prose and leaves it trailing when it follows code. It preserves the text of matching block comments, including multi-line markers. These text checks also apply outside switches. Comments matched only by a custom `commentPattern` receive ordinary formatting.

An ordinary `//` comment trailing the closing brace can move inside the switch, below a marker. This happens only with `tsCommentWrap: 'all'`. A linter that recognized the marker on input then reports a missing `default` only if the new last comment fails its check. This loss of exemption is an accepted limitation. If reflow turns the moved comment into `no default`, the switch stays exempt.

With `tsCommentWrap: 'all'` or `'full-line'`, either linter can recognize a marker for the first time. Reflow can join neighboring lines such as `// no` and `// default` into a final marker or remove an empty final `//` after an existing marker.

### Directive Names in Prose

The shell and TypeScript plugins match markers in any letter case when the match only keeps a comment as written. The exceptions are [editor modelines](#editor-modelines) and the following directive names, which can also start ordinary prose.

- In ESLint configuration comments, the exceptions are `eslint` followed by a space or tab, `exported`, `global`, and `globals`.
- Shell comments recognize bare `bats`, `region`, and `shellcheck`. Shell scheduler lines recognize `flux:`, `FLUX:`, and `OAR`.
- In TypeScript `//` comments, the exception is `region` without a `#` prefix.

With other spellings, comments such as `# Flux: the rate of flow` and `// Global counter` receive ordinary prose formatting. They can wrap, join neighboring lines, or move above code.

When deciding whether a word can start a wrapped line, the plugins ignore case if any marker beginning with that word ignores case. For example, only lowercase `bats` counts as a directive on its own, but `bats file_tags=` and `bats test_tags=` match in any letter case. When `Bats` is a separate word, the shell plugin keeps it on the preceding line to avoid creating either tag directive.

#### Directive Creation With Unicode Whitespace

For the directive forms below, the checks that keep wrapping from creating a directive treat only ASCII spaces and tabs as word separators. Other whitespace can stay attached to a word and allow a break that an ordinary space would prevent.

In shell prose, wrapping can put `prettier-ignore` on its own comment line when the whitespace immediately after it stays attached to the word during reflow and [`sh-syntax` trims it at line end](#whitespace-at-the-ends-of-words). The first pass leaves the whitespace in place. On the next pass `sh-syntax` removes it and the plugin [skips the whole comment block during reflow](#next-line-directives). The shell command beneath it still formats on each pass.

- In `//` prose, wrapping can isolate `eslint-env`, `exported`, `global`, or `globals` when Prettier trims whitespace after the keyword. On the next pass the TypeScript plugin converts that line to a block comment containing only the keyword, such as `/* global */`. Any names on the next line stay in a separate `//` comment.
- Wrapping can also isolate `c8 ignore next`, `istanbul ignore next`, or `v8 ignore next` on the first pass with the whitespace still present. For example, U+00A0, U+3000, or U+FEFF can follow `c8` either alone or before an ASCII space. The coverage hint matcher in `ast-v8-to-istanbul` accepts these forms as `next` hints.
- In `//` and shell prose, wrapping can put `region` or `endregion` on its own line with Unicode whitespace before the word. TypeScript outlining requires a leading `#` on the marker. In shell, wrapping can also isolate a bare region marker with the whitespace after it. When `sh-syntax` trims the line on the next pass, the plugin separates the marker from neighboring prose with empty `#` lines. Shell reflow can also form a `#region` marker or a line beginning with the words of a Bats `bats file_tags=` or `bats test_tags=` directive while the whitespace is still present.

The corresponding ASCII-space examples kept the directive text in prose. In the surveyed inputs, wrapping created none of the tested CSpell directives, ESLint or Oxlint suppressions, ShellCheck annotations, source map comments, or TypeScript suppressions. The tested starred block comments and JSDoc comments also produced no new directives.

### Directive Targets

Prettier can change which code a line-based directive covers by breaking a statement across lines or changing the line endings. For example, at `printWidth: 25`, Prettier breaks `foo && console.log(veryLongIdentifier);` after `&&`. An `eslint-disable-next-line no-console` directive above the statement then covers the line with `foo &&` and leaves the call exposed.

The plugins accept changes in coverage from code layout or line endings that occur with comment formatting disabled. If a plugin changes a supported directive’s coverage by reflowing, moving, or converting a comment, that change is a defect unless a recorded exception applies.

### Editor Modelines

The shell and TypeScript plugins skip [recognized Emacs and Vim modelines](../packages/utilities/src/editor-directives/index.ts) when wrapping or moving comments. Their shared `EDITOR_MODELINE_PATTERN` follows the editors’ case-sensitive syntax. Capitalized `Vim` counts only when the first word after the colon begins with `set`, as in `Vim: set ts=4:`. The shell reflow guard also matches `-*-`, `vi:`, and `vim:` exactly. Text beginning with `Ex:` or `VI:` wraps as ordinary prose.

The underlying printer can still place a trailing comment on another line. The plugins accept two effects of line placement. Adding a blank line after a shebang moves an Emacs `-*-` modeline from the second line to the third, where Emacs ignores it. Changing the number of lines around Vim modelines can change which settings Vim reads or the order it applies them in. Emacs file-local variable blocks receive ordinary comment formatting.

### Formatting Stability

An empty `//` can be the line a suppression covers. Removing it while moving a trailing comment or converting a directive can put a different comment under that suppression. The [**Comment reflow tests**](../AGENTS.md#plugins) check placement on the first pass because formatting the result again can leave the suppression on the wrong target.

The extra formatting passes in [`wrapComments`](../packages/prettier-plugin-typescript/src/wrap-comments/index.ts) are intentional. The plugin bases its edits on the lines Prettier prints for the parser’s input, before any [surrounding layout](#typescript-limitations) applies. It formats the edited code again to check the result. If a conversion would move a directive off the code it covers on that pass, the plugin keeps it as `//`. The plugin leaves a trailing comment in place if moving it would put that comment or the next standalone comment after code.

With `tsCommentWrap: 'all'`, Prettier can print its own output again within one call to `format()`. If it moves a `prettier-ignore` off its target on that second print, it can format the formerly ignored code during the first call. This happens in the [postfix `?` interface member](#oxc-parser-parity) with `oxc-ts` and in the same member written as `(A  & B)[]` with the built-in `typescript` parser. In both examples, Prettier moves the directive after the member’s semicolon and formats the intersection before the plugin edits any comment text. On the next call, the plugin converts the trailing directive to `/* prettier-ignore */`.

With `tsCommentWrap: 'full-line'` or `tsCommentWrap: 'none'`, both examples keep the target on the first pass. Prettier moves the directive after the semicolon and formats the intersection on the second pass. The directive stays a `//` comment through the third pass. In the same layout with just `(A  & B)`, both parsers keep the target and repeat the first-pass output in all three modes.

For a new case, the target loss falls within this limitation when two passes with `tsCommentWrap: 'none'` reproduce the first pass with `tsCommentWrap: 'all'`, apart from documented plugin edits. The comparison uses the same input, parser, and other formatting options. If the first pass with `'all'` loses a target that both passes with `'none'` preserve, that loss is a defect under the [directive target rule](#directive-targets).

Prettier can take three passes to place two consecutive `//` comments between an interface property’s colon and its type. For example, start with `a:`, `// intro`, `// next`, and `T;` on separate lines. Prettier moves `// intro` onto the property line on the first pass, prints `a: // next // intro` on the second, and prints `a: T; // next // intro` on the third. The project accepts this behavior with `tsCommentWrap: 'none'` or `'full-line'`, which match Prettier alone. With `'all'`, this example stabilizes on the second pass.

In standalone code, the plugin tries the remaining trailing directive conversions together in each round. It compares the code Prettier prints on each candidate’s line with a version that keeps all candidates as `//` and includes the same other edits. If one conversion changes the code on another directive’s line, both can stay as `//` even when one could convert on its own without changing the code.

On every pass, the TypeScript plugin formats JavaScript and TypeScript comments on lines delimited by line feeds (LF). When Prettier preserves U+2028 or U+2029, the separator stays inside the same line. For example, the plugin moves an eligible trailing comment above the entire line, including the code before the separator. A next-line directive protects even a trailing `//` comment after the separator. If Prettier prints a line break containing LF in its place, the plugin may take a second pass to convert a directive, move a trailing comment, or reflow nearby prose.

Two checks follow another reader’s line boundaries. To find a TypeScript suppression on the last line of a block comment, `getLastCommentLine` also splits at CR, U+2028, and U+2029. To decide whether to try TSX first, the Oxc parser wrapper follows Prettier’s `isProbablyJsx` heuristic, whose patterns can match at the start of a line after either separator.

Prettier counts only spaces and tabs as indentation when deciding whether a comment is on its own line. The plugin uses the same rule for comment reflow. If the indentation includes other ECMAScript whitespace, such as U+00A0, the first pass can leave a directive as `//`, adjacent prose lines separate, or a JSDoc comment unwrapped. When Prettier reindents the comment with spaces or tabs and keeps it on its own line, the plugin makes the deferred edit on the second pass. If Prettier prints the comment after the preceding code on the same line, the plugin formats it as that code’s trailing comment on the first pass.

The [`@format` merge exception](#typescript-limitations) changes when stability is measured. For [shell parameter expansions with a backslash line continuation](#shell-parameter-expansion-operands), the second pass can join the lines or reject the `@Q` form printed on the first pass. A second pass changes or rejects the output for [some JSDoc-style types](#jsdoc-style-types). The project also accepts the loss of [whitespace at the ends of words](#whitespace-at-the-ends-of-words), the later layout changes it causes, and the [documented cases where wrapping forms a directive from prose](#directive-creation-with-unicode-whitespace). The other criteria in [**General formatter defects**](../AGENTS.md#plugins) apply on every pass. The directive target rule in [**Whole comments**](../AGENTS.md#plugins) applies to the plugins’ comment edits on every pass.

Before adding a line to a paragraph, [`parseNodes`](../packages/utilities/src/format-comment-block/index.ts) checks whether joining lines or collapsing spaces would create a directive. Some directives can start mid-sentence. For example, joining a line ending in `cspell:` to one beginning with `words` can turn prose into a word list. When the plugin recognizes a directive in the proposed text, the line stays as written on its own. Starting a new paragraph with that line could change where the next formatting pass splits the paragraph.

#### JSDoc-Style Types

The plugin follows Prettier’s printer for JSDoc-style `?` and `!` types. A second-pass change, a second-pass parse failure, or a change in comment placement falls within this limitation when Prettier alone reproduces it with its built-in `typescript` parser, the same input, and the same formatting options.

Both `typescript` and `oxc-ts` accept these markers in `.ts` type aliases. The TypeScript 6.0.3 checker reports TS17020 on `?T` and `!T` and TS17019 on `T?` and `T!` in that position.

If both parsers print the same text on the first pass but only one accepts it on the next, that text falls outside [the parity rule for code both parsers accept](#oxc-parser-parity). For example, both parsers print `type A = ?(?A);` as `type A = ??A;`. On the next pass `typescript` repeats that output and `oxc-ts` reports `Unexpected token`. The same difference occurs in variable, parameter, and return annotations and in a union member, array element, `keyof` operand, or indexed access.

On any pass where both parsers accept the input, different output is a parity defect unless one of the [recorded exceptions](#oxc-parser-parity) applies.

Both parsers print `!((A | B)[])` as `!(A | B)[]`. The input marks the array non-nullable. In the output, `!` applies to its elements. A prefix `?` can move in the other direction. Both parsers print `(?B)[]` as `?B[]` and `(?B)[K]` as `?B[K]`, making the whole array or indexed access nullable. In a type alias, `!(A?)` becomes `!A?` and `(?A)!` becomes `?A!`, reversing the order in which the markers apply. Both parsers repeat the first-pass text in these examples.

Both parsers print `Array<?(?A)>` as `Array<??A>` and reject the result on the next pass. The `typescript` parser reports `'>' expected.` and `oxc-ts` reports `Unexpected token`.

When the first pass puts a postfix `?` immediately before array brackets or an index, both parsers reject the result on the next pass. For example, `((B)?)[]` becomes `B?[]` and `((B)?)[K]` becomes `B?[K]`. The same failure occurs with `!(A?)` before brackets, as in `(!(A?))[]`. In a function return type, both parsers print `function f(): !(A?) {}` as `function f(): !A? {}` and reject it on the next pass.

With a prefix `?` on a `typeof` operand, `(?(typeof x))[]` becomes `?typeof x[]` on the first pass and `?(typeof x)[]` on the second. For `(?(typeof x))[K]`, the passes produce `?typeof x[K]` and then `?(typeof x)[K]`. Both parsers repeat the second-pass output on the third pass.

With `tsCommentWrap: 'none'`, both parsers print `(?(A | B) /* c */)[]` as `?(A | B) /* c */[]` on the first pass. On the second pass the comment moves inside the parentheses, giving `?(A | B /* c */)[]`. The third pass repeats the second.

With `semi: false`, Prettier can omit the semicolon after a postfix `?` type even when the following code needs that separator. For example, both parsers print `type A = B?;` followed by `let b: C;` on the next line without either semicolon. In `class K { a: B?; b: C; }` and `interface I { a: B?; b: C }`, both print `a: B?` and `b: C` on separate lines without a semicolon between them. Both parsers reject all three outputs on the second pass.

The alias alone stays `type A = B?` on later passes. It also stays printable when the next statement gets a leading semicolon, as in `;[a] = b`. With `?B`, `!B`, or `B!` in the alias, both parsers keep the first-pass output when `let b: C;` follows.

#### Whitespace at the Ends of Words

The shell and TypeScript plugins split prose into words at ASCII spaces and tabs. For example, a no-break space (U+00A0) between a word and either delimiter stays attached to the word. If wrapping breaks there, the printer can trim the no-break space from the end of the line. The next pass may then fit another word on that line. In JSDoc, whitespace at an original line ending or after the final word can also change the layout on a later pass. Those positions stayed stable in the surveyed `//`, starred non-doc block, and shell comments, as did whitespace at the start or in the middle of ordinary words.

Both plugins showed later changes with U+00A0, U+1680, U+2000–U+200A, U+202F, U+205F, and U+3000. The TypeScript plugin also showed them with U+FEFF, and with U+2028 or U+2029 inside starred block comments and JSDoc. The latter two characters terminate a `//` comment. Prettier trimmed vertical tab (U+000B) and form feed (U+000C) without a later layout change in the TypeScript examples. In shell, U+000B, U+000C, U+0085, U+2028, and U+2029 also caused later changes. The shell printer preserved U+FEFF.

For the TypeScript plugin, Prettier trims the line after reflow on the same pass. For the shell plugin, `sh-syntax` trims before reflow, so a character that wrapping places at the end of a line can survive until the next pass. Each new break can expose another character. The project accepts further changes to the line breaks without a fixed pass limit. Reflow can turn prose into a list item, a heading, or a separator inside the comment. For example, isolating `---` can form a heading underline or a thematic break. A later pass can change the indentation of list continuations. In shell, list items and separators can first appear after the next trim.

The effect occurs in `//` and shell `#` comments on their own lines, including indented comments and list items. It also occurs in trailing comments moved above code. The TypeScript plugin also reflows starred block prose, single-line JSDoc, JSDoc descriptions and lists, and the prose in tag descriptions. In the surveyed inputs, plain unstarred block comments, `/*!` banners, protected directives, and code spans stayed stable. The examples tested with wrapping disabled (`none`) kept their first-pass layout, as did the trailing `//` and shell `#` examples tested with `full-line`.

### Next-Line Directives

The shell and TypeScript plugins protect only the line directly below `cspell:disable-next-line`, even when that line is empty. With CRLF line endings, CSpell’s matcher reaches only the empty line. With LF or CR line endings, it can skip one empty line and ignore text on the following line. Converting CRLF to LF can therefore extend the suppression to that text. Converting LF to CRLF can expose it again, as can wrapping a comment on that line or moving a trailing comment above its code. Both gains and losses of coverage across the empty line are accepted. See [CSpell’s next-line matcher](https://github.com/streetsidesoftware/cspell/blob/v10.6.0/packages/cspell-lib/src/lib/Settings/RegExpPatterns.ts#L15).

For detect-secrets to recognize a C-style `pragma: allowlist nextline secret`, the line must start with the `/*` opener after any indentation and include the closing `*/`. A bare `* pragma: allowlist nextline secret` continuation can reflow as prose. See the [detect-secrets allowlist matcher](https://github.com/Yelp/detect-secrets/blob/v1.5.0/detect_secrets/filters/allowlist.py#L72-L87).

When `sh-syntax` prints a command, `else`, or `elif …; then` directly below a next-line directive such as `# prettier-ignore`, the shell plugin leaves any trailing comment on that line.

ShellCheck directives are deliberately excluded from the [shared next-line pattern](../packages/utilities/src/constants/index.ts). `# shellcheck disable=…` continues to apply across intervening comment lines, so moving a comment between the directive and its command doesn’t change the suppression.

Semgrep checks a finding’s own line and the line immediately above it for `nosem` or `nosemgrep`, ignoring case. Moving a block comment’s closing `*/` onto its own line can separate a suppression from the code it covers. See [Semgrep’s matcher](https://github.com/semgrep/semgrep/blob/v1.187.0/src/reporting/Nosemgrep.ml#L154-L177).

After `sh-syntax` prints the script, the shell plugin groups consecutive full-line `#` comments at the same indentation into a block. Because shell has no block comments, a `# prettier-ignore` line protects its whole block from reflow, including the lines above and below the marker. `sh-syntax` still formats the command beneath the marker. The TypeScript plugin keeps its marker with the comment directly below it, preserves that comment as written, and can wrap the surrounding prose.

#### Coverage Hints

The TypeScript plugin keeps a comment directly below a next-line coverage hint as written. If code is directly below the hint, its trailing comment stays on that line. Both protections apply to counted hints such as `/* c8 ignore next 2 */`. When one or more blank lines separate a hint from its code, moving the code’s trailing `//` comment into the gap is an accepted limitation. For tools that count lines, joining, wrapping, or moving later comments can also change which statements the hint skips. That change in coverage is accepted. Comment reflow preserves coverage range markers.

### Shell Directives

Of Prettier’s pragma options, the shell plugin honors only `requirePragma`. It formats a script that starts with `# @noformat` even with `checkIgnorePragma` enabled, and `insertPragma` adds no pragma.

The shell plugin recognizes the following [scheduler markers](../packages/prettier-plugin-shell/src/constants/index.ts) at the start of a comment. Any combination of extra `#` characters, spaces, and tabs may appear between the opening `#` and the marker, as in the disabled Slurm option `# SBATCH --time=01:00:00`. The plugin skips matching full-line comments during reflow and leaves matching trailing comments on the same line as the code.

- `$` followed by optional spaces or tabs, then a dash immediately followed by an ASCII letter.
- `BSUB`, `MSUB`, `PBS`, `PJM`, or `SBATCH` in any letter case, or uppercase `OAR`, followed by optional spaces or tabs and a dash. A single or double quote may appear immediately before the dash.
- `flux:` or `FLUX:` in exactly those spellings.
- `SBATCH` and `hetjob` in any letter case, separated by one or more spaces or tabs. A space, tab, or the end of the line must follow `hetjob`. Slurm uses `#SBATCH hetjob` to separate job components.

Other scheduler directives, including LoadLeveler directives, Slurm burst buffer directives, and Cobalt options, receive ordinary comment formatting, as do Zsh completion headers.

A trailing backslash continues a Torque PBS directive onto the next line, even without a `#PBS` marker. The plugin preserves comment lines in the continuation and avoids moving trailing comments into it.

Flux requires the same prefix and tag on every line of a triple-quoted value, including its closing line. For example, `# flux:` and `#flux:` are different sentinels. Shell comment reflow skips each recognized line. See the [Flux submission directive specification](https://flux-framework.readthedocs.io/projects/flux-rfc/en/latest/spec_36.html).

### Touching Block Comments

Prettier’s built-in parsers merge two multi-line block comments when their delimiters touch and every line of each block starts with `*`, ignoring indentation and the `/` at each end of the block. The star in a plain `/*` opener counts. The [block comment formatter](../packages/prettier-plugin-typescript/src/format-block-comment/index.ts) checks each comment before joining the paragraphs. Merging a plain comment and a JSDoc comment would either hide documentation from TypeScript or add the plain text to it. A suppression can share a line with text in another comment or target its first line, so reflowing even an adjacent paragraph can change what the suppression covers.

### TypeScript Limitations

The TypeScript plugin accepts these limitations.

- A comment containing a standalone `@flow` or `@noflow` token stays as written, wherever the comment appears. Reflow can change how many header comments precede the pragma, moving it into or out of the range [Flow scans for it](https://flow.org/en/docs/config/options/#toc-max-header-tokens).
- A literal U+0001 anywhere in the source passed to a wrapped parser prevents the TypeScript plugin from locating comments, because it uses that character to mark their positions. The plugin skips comment reflow, trailing comment moves, and directive conversions throughout that input. Prettier still formats the code, and the plugin still adds a blank line after a shebang. The textual escape `\u0001` allows comment formatting as usual.
- Comments in [embedded code](#embedded-code) are measured and placed by formatting that code alone, starting at column 0 without the parent printer’s rules. Indentation added by the parent, as in a Markdown list item, can push a line past `printWidth`.

    Prettier omits the semicolon after a lone JSX element in a Markdown or MDX fence. For example, `<Foo bar baz="…" />` spans 80 columns when the value of `baz` is 62 ASCII letters. In an unindented `jsx` or `tsx` fence at `printWidth: 80`, the element and a trailing `// note about it` stay on one line with `tsCommentWrap: 'none'` or `'full-line'`. With `'all'`, the semicolon in the standalone print pushes the element over the limit. The plugin moves the comment just before `/>`, and the element stays split in the fence.

    A layout difference from `tsCommentWrap: 'none'` falls within these limitations if it occurs only in embedded code, involves no trailing conversion, loses or duplicates no comment text, and is stable by the second pass. These layout exceptions, including the [attribute case](#embedded-code), don’t allow changes to a [supported directive’s target](#directive-targets).

- In the body of a doc comment, a line containing `|` outside code spans and inline tags counts as a Markdown table row. Prose on that line stays as written. A block tag’s opening line follows the tag’s own formatting rules, so the description after `@param {string | number}` can wrap.
- JetBrains inspection and language injection comments, JSHint directives, and TSLint directives receive ordinary comment formatting.
- When Prettier merges `@format` into an existing docblock with `insertPragma`, the plugin defers its comment edits for that run. On the next run, comments outside the docblock can wrap, move, or convert. The docblock’s prose stays as printed. The output is stable by the end of the second run after the merge.

### Whitespace Before Directives

The shell and TypeScript plugins recognize a supported directive after any whitespace its reader skips between the comment opener and the directive on the same line. If several tools read the same directive, the plugins protect its text and target whenever any of them recognizes it.

For a recognized `//` directive, the [conversion rules](#directive-conversion) apply as they would with an ordinary space after `//`. Conversion removes any initial run of spaces and tabs after `//` and preserves all remaining whitespace before the directive. For example, ESLint accepts a no-break space before `global` and reads the declaration once the comment converts.

c8 and the Node.js test runner require exactly one ASCII space between `/*` and a coverage hint. Replacing other whitespace with a space can activate the hint.

The TypeScript plugin keeps `//#` and `//@` source map comments as written, including any ECMAScript whitespace after the marker. Inserting a space between `//` and the marker would prevent readers from recognizing the directive. For `sourceMappingURL`, ECMA-426 allows zero or more whitespace characters after either marker. TypeScript requires exactly one ASCII space.

Node.js uses V8 to read `sourceMappingURL` and `sourceURL` in modules. V8 accepts either marker followed by exactly one ECMAScript whitespace character, such as a no-break space. It also reads `debugId` after `#` with that same spacing. For evaluated code, the Node.js source map cache looks for `//#` or `/*#` followed by one or more whitespace characters before `sourceMappingURL` or `sourceURL`.
