# Project Documentation

See [`AGENTS.md`](../AGENTS.md) for project instructions.

## Accepted Limitations

### Comment Placement

- **Code layout.** [Prettier’s line breaks and line endings](#directive-targets) can change which code a line-based directive covers even with comment formatting disabled. A converted directive can also lead to [parentheses around a ternary branch](#typescript-limitations).
- **Comment grouping.** Joining [touching multi-line JSDoc comments](#touching-block-comments) can add earlier paragraphs to a declaration’s documentation when TypeScript previously showed only the last comment.
- **Embedded code.** The enclosing document’s printer can push [shell comments](#shell-indentation) and [TypeScript comments](#typescript-limitations) past `printWidth`. It can also place a [converted directive in an HTML attribute](#embedded-code) on the line of code below it.
- **Header scanning.** Moving lines around [editor modelines](#editor-modelines) or a [Flow pragma](#typescript-limitations) can change which settings the reader sees. Emacs file-local variable blocks receive ordinary comment formatting.
- **Invalid printer output.** In a conditional type, Prettier can move a multi-line comment from after `extends` to before it and print invalid TypeScript if the type starts on the line after `*/`. In a child of another element or a fragment, Prettier can move a comment out of the closing tag into rendered text. For example, `</b // a note` followed by `>` can become `</b> // a note`. A `>` in the comment can make the output invalid. Prettier can delay printing a line comment until it reaches a line break. The comment can end up inside a JSX attribute string or another comment, including when a semicolon moves. If the inner comment ends in `*/`, it closes the outer block early. The parser can reject the result on the next pass. The TypeScript parser can also reject a re-export after Prettier moves a multi-line block comment from inside an empty `with {}` clause to just before it. Prettier can reverse consecutive line comments between a JSX attribute’s `=` and its value. In an indexed access type, moving a block comment across `[` can turn the index into executable code. For example, TypeScript can read `[K];` as a separate statement. Moving the comment across `is` in a type predicate can cause a syntax error. Between adjacent interpolations in a template literal type, Prettier can move a line comment into the earlier interpolation and comment out the closing brace. After a decorator, Prettier can move a JSDoc comment such as `/** @type {Foo} */` between `private` and the member name. If the name starts on the next line, TypeScript can read the modifier as a separate field.
- **Ignored code.** Prettier can throw when `// prettier-ignore` precedes an empty function body. An ignore directive before a function or a `try`, `catch`, or `finally` block can leave a comment unprinted. The same can happen when an ignore directive between the brackets of a TypeScript array type follows a parenthesized union with a trailing line comment. Before a function body or a block in a switch clause, an ignore directive can move on the second pass and leave the block unprotected. In TypeScript, ignoring a JSDoc-style type such as `!B` or `?B` can add another copy of the operator on each pass. An ignore directive on an immediately invoked function expression can make Prettier drop required parentheses, leaving invalid code.
- **Lint markers.** Forming a final [`no default` marker](#default-case-comments) or removing an empty final `//` after one can exempt a switch from `default-case`. Comment edits can also make [`no-fallthrough` recognize a marker](#fall-through-comments) for the first time.
- **Line counts.** A blank line after [`cspell:disable-next-line`](#next-line-directives) can change coverage of the following line. Joining, wrapping, or moving later comments can change which lines a counted [coverage hint](#coverage-hints) covers.

### Comment Reflow

- **Comment placement.** In both plugins, moving a trailing comment can put it inside an earlier unclosed code fence or turn a trailing reference definition into a link target for earlier text. An aligned continuation can also stay behind above the next statement or property. Alignment alone can’t distinguish a continuation from a comment about the next line.
- **Comment syntax.** [Converting `//` to block form](#directive-conversion) can activate bare ESLint or Oxlint enable and disable directives and ESLint settings. Converting part of a multi-comment directive can broaden a suppression or leave a rule setting incomplete. Converting `eslint-env` triggers an error in ESLint 10.
- **Commented-out code.** Both plugins can join or wrap disabled code that reads as a Markdown paragraph. Removing the comment markers afterward can turn two commands into one or leave a statement inside a trailing comment. The plugins preserve [Markdown code blocks](#markdown-in-comments). They don’t try to distinguish unmarked commands or statements from prose.
- **Decorative markers.** Rows of dots, plus signs, or hashes can join neighboring prose. The TypeScript plugin treats repeated slashes as the comment marker. A slash-only divider can disappear, and `///usr/local/bin` can lose the slash before `usr`. Write `// /usr/local/bin` to keep it.
- **Directives between lines of prose.** An author can interrupt a paragraph or list with a directive. Spacing around that directive can detach a nested list or turn an indented continuation into a code block. This allowance covers only interruptions already in the input. The plugins must still protect directive targets and avoid introducing interruptions through reflow or movement.
- **Formatting passes.** Prettier can [keep moving comments](#formatting-stability) over several passes or alternate between JSX and a type assertion. Changes in comment placement or JSX detection can defer a comment edit until the following pass. Several trailing comments in one statement can move on successive passes. [Merging `@format` into a docblock](#typescript-limitations) can defer reflow until the next pass.
- **JSDoc code blocks.** The plugin preserves the blocks Prettier identifies in the [Markdown it receives](#markdown-in-comments). It doesn’t guarantee how documentation tools interpret their contents. For example, TypeScript can read `@param` inside a fenced example as a real tag. This allowance covers only the contents of the example. Real tags after the example still need protection.
- **JSDoc hover text and navigation.** TypeScript can omit a space at a line break after an intact `{@link}` in a tag description. Existing breaks in [tags the plugin preserves](../AGENTS.md#plugins) can also affect TypeScript. It can join words in `@author` or include a leading `*` in the hover text when an `@see` description starts on the next line. In `@see`, TypeScript can read two words as one name, as in `Foo. Bar`. A break inside a spaced member name such as `Foo . Bar` can make TypeScript read the member as description text, so Go to Definition no longer finds it. TypeScript can also read a scoped package name as a tag. In a description ending with a line like `--- @scope/pkg`, joining that line to the one above can turn a heading into prose in hover text.
- **Liquid in comments.** In either plugin, a line break after `%}` or `}}` can make Prettier read everything from the matching `{%` or `{{` through that line as one Liquid block. This can happen when the delimiters appear in separate paragraphs of a list item or another block separates them. Both plugins protect adjacent paragraphs outside lists. If the opening delimiter appears below the first line of its paragraph, the next paragraph can take a second pass to wrap. Liquid spanning several paragraphs in comments is too rare to warrant further handling.
- **Malformed documentation.** Matching a documentation tool’s error recovery is best effort. Wrapping can change how TypeScript reads an incomplete type or an unclosed inline tag. For example, a break after `@this.` in a link label can change the receiver type TypeScript infers from the invalid declaration. A formatting change that breaks a valid declaration still counts as a defect.
- **Markdown in comments.** Reflow can join or split rows of ASCII diagrams and tables that [Prettier’s Markdown parser](#markdown-in-comments) reads as prose. Without a blank line after prose, the parser can treat a line starting with `0.` or `2.` as part of the same paragraph. A line starting with `$$` can open a math block that extends to the end of the comment. Within a paragraph, the parser can read text between two occurrences of `$$` as inline math. The plugins wrap this text at single spaces. They can split text inside backticks or join lines that end in a backslash or two spaces.
- **Operators in prose.** In TypeScript `//` comments, a standalone `=`, `===`, or `--` can leave a paragraph unwrapped. A break could put the operator on a line by itself and create a heading or divider. Allowing more joins here could also combine commented-out assignments.
- **Parameter defaults.** A regular expression in a default can hide a closing bracket. The plugin doesn’t parse expressions, so an unquoted slash or backslash in a bracketed parameter name keeps the description on its original lines. This can leave long lines after defaults such as `./dist`, `application/json`, or `Date.now()/1000`.
- **Protected text.** The [TypeScript plugin](#typescript-limitations) skips comment edits throughout input containing its literal `U+0001` position marker. The plugin leaves [comments in numeric arrays](#formatting-stability) to Prettier. JetBrains inspection and language injection comments, JSHint directives, and TSLint directives receive ordinary formatting.
- **Quoted tag descriptions.** In `@param [pattern=/\]/] > Matches a trailing bracket.`, the escaped bracket obscures where the default ends. The plugin can leave the next `@param` directly below the quote because it doesn’t parse the expression. Starting the quote on its own line makes the boundary clear.
- **Raw HTML in Markdown.** Comment reflow can change line breaks in HTML elements and attribute values. Existing safeguards cover some cases, but neither plugin guarantees that the HTML renders the same way.
- **Shell indentation.** After a continued command, `sh-syntax` can align a newly wrapped comment with the next group on a later pass. A reference definition separated from prose only by indentation can then become part of the paragraph. A blank comment line keeps the groups apart.
- **Shell markers.** `##` and `#:` comments and continued `#PBS` directives can [prevent code formatting throughout the script](#shell-directives). In a continued `#PBS` directive, `sh-syntax` can strip indentation from the final comment line and change a quoted argument. `sh-syntax` formats the command beneath [`# prettier-ignore`](#next-line-directives) before the shell plugin skips the marker’s printed comment block. The plugin honors only `requirePragma` among Prettier’s pragma options. Scheduler directives outside the [protected forms](#shell-directives) and Zsh completion headers receive ordinary formatting.
- **Tabs in JSDoc summaries.** When locating tags and wrapping prose, the plugin treats one tab immediately after `*` as a separator, regardless of `tabWidth`. Both steps need the same indentation so they agree on where a code fence ends. Further indentation belongs to Markdown. A paragraph starting after such a tab stays as written because other readers can treat it as code. Merging can change the margin, so the plugin merges [touching JSDoc comments](#touching-block-comments) only when their text reads as prose with or without the tab. When a space precedes the tab and the [summary margin](#comment-formatting) is uncertain, TypeScript can still show list prose as indented code and reflow can collapse spaces in it. Removing a tab from a continuation can let another item wrap on the second pass.
- **Whitespace.** In shell prose, non-ASCII whitespace can let wrapping [isolate a directive](#directive-creation-with-unicode-whitespace), such as a region marker or Bats tag. Forming `# prettier-ignore` can stop reflow of a shell comment block. [Trimming whitespace at a new line ending](#whitespace-at-the-ends-of-words) can change layout after the second pass or turn prose into a list item, heading, or separator.
- **Wiki links.** Comment reflow can split `[[Formatter Settings]]` across lines. Prettier’s Markdown parser then reads it as plain text.

### Configuration and Tooling

- **AST comparison.** Prettier’s `--debug-check` can report a mismatch for stable shell output when source positions change, the printer omits optional semicolons, or the plugin moves or wraps comments. Ignoring all positions would hide differences in meaning. For example, `for x; do echo "$x"; done` iterates over the positional parameters, while `for x in; do echo "$x"; done` has no items. The parser records the presence of `in` in its position field, `inPos`.
- **File matching.** Case differences can keep a recognized file from receiving its [override options](#file-name-overrides). [EditorConfig exceptions](../packages/prettier/bin/generate-editorconfig.ts) in hook directories match only ASCII case variants of built-in names. For example, `JaKefile` with `U+212A` gets shell indentation even though Prettier recognizes it as JavaScript.
- **Option defaults.** Editor tooltips for inherited options can show the upstream default even when [Standard Config sets a different value](#config-contract).
- **Runtime requirements.** Workspace tests require a Node.js version that Vite+ supports and that provides `mkdtempDisposableSync`, available since Node.js 24.4.0. The published package supports Node.js 24.0.0 and later.

### JSON Key Sorting

With the [default plugin lists](#config-contract), [sorting](#json-sorting) requires the JSON override and the `json` parser, or the separate `json-stringify` sorter for `package.json`. Reordering keys can [change how a tool interprets them](#json-key-order) or [separate properties from a heading or range directive](#comments-in-sorted-json).

During [range formatting](#range-formatting), either sorter can reorder keys outside the selection. The recursive sorter can also sort an ignored property value or array element when Prettier reprints it separately.

### Parser and Printer Differences

- **JSX detection.** When Prettier can try both TypeScript and TSX, the plugin limits [comment edits](#formatting-stability) to preserve how the code parses. In files with JSX, it leaves comments containing `</` or `/>` intact. It leaves all comments in a JSX file intact if a backtick appears from the first JSX element or fragment onward or if `/*` appears anywhere outside a block comment. After Prettier moves a comment or joins lines, TypeScript can read either as the start of a template literal or block comment that spans later lines. In files without JSX, it leaves all comments intact if the code contains a type assertion or generic arrow function and `</` or `/>` appears anywhere in the file.
- **Node ranges.** [Oxc output](#oxc-parser-parity) can differ when a built-in parser includes a neighboring comment in a node’s range.
- **Parser delegation.** If a later plugin [calls the TypeScript plugin’s parser](#config-contract), the TypeScript plugin can select that same later parser and throw `Recursive parser delegation`.
- **Shell dialects.** [Shell detection](#shell-language-selection) can misclassify dotless hooks. If the file name and extension select no dialect, the `sh` parser falls back to Bash for unsupported interpreters, for unrecognized paths such as `/opt/homebrew/bin/zsh`, and for `env` shebangs with an option or assignment before the interpreter. The fallback can reject a script or change its meaning. For example, Bash treats mksh’s `|&` coprocess operator as a pipe for both output streams.
- **Shell formatting.** Edits near or before the cursor can [shift its position](#shell-cursor-offsets). [Partial ranges](#range-formatting) leave shell code as written while Prettier still applies `endOfLine`.
- **Shell here-documents.** When a subshell, command or process substitution, array, `[[ … ]]` expression, or `let` command starts after a here-document redirection on the same line, `sh-syntax` can leave the here-document empty or fill it with commands that follow. The shell can then interpret the original contents as commands or array elements. On later passes, `sh-syntax` can add delimiters or fail to parse its own output.
- **Shell line continuations.** A backslash line continuation inside `:-`, `:+`, or a Zsh modifier such as `:u` can [turn a parameter expansion into a slice](#shell-parameter-expansion-operands).
- **Shell parsing.** In Zsh, `sh-syntax` can remove the space before an anonymous function at the start of a command substitution or subshell. For example, it prints `x=$( () { print hi; } )` as `x=$(() { print hi; })`, then reads the opening `$((` as arithmetic and rejects its own output. The error appears on the second pass, or on the first if the plugin reparses the output to find comments. Putting the function on its own line avoids the ambiguity.
- **Type grouping.** Prettier can change the grouping of [JSDoc-style `?` and `!` types](#jsdoc-style-types) or move a comment. A second pass can change or reject the output, including when `semi: false` drops a required semicolon after a postfix `?`.
- **TypeScript parsing.** Without a file extension that selects TypeScript or TSX, the parsers can [interpret the same code differently](#oxc-parser-parity). They can [disagree on whether `await` is a name or an operator](#oxc-parser-parity). The `oxc-ts` output can be invalid TypeScript. A line break after `await` can also make `oxc-ts` split an `await using` declaration. With a top-level `await`, `typescript` can repeat all or part of the last statement, including in HTML `<script type="application/x-typescript">` blocks. The parsers also differ on whitespace. `oxc-ts` rejects `U+0085` and `U+200B` where `typescript` accepts them.

## Architecture

### Config Contract

In the [base config](../packages/prettier/src/base-config/index.ts), a top-level value is the default wherever Prettier or a plugin reads the option. A built-in override sets a value only for the files it matches.

A value can move to the top level only if the override matches every file in which Prettier or a plugin can read the option. The [JSON sorters](#json-sorting) are the only plugins that read `jsonRecursiveSort`, `jsonSortOrder`, or `packageSortOrder`, and each runs only where its override enables it. YAML formatting also runs inside other files, so moving `yamlCollectionStyle: 'block'` to the top level would reformat YAML front matter in Markdown.

`defineConfig` appends the caller’s `plugins` and `overrides` to the corresponding top-level arrays. It also appends the caller’s top-level `plugins` to every built-in override that sets `plugins`. Each list preserves the caller’s order and any duplicates. For every other top-level key, the caller’s value replaces the base value, even when both are arrays.

The shell and TypeScript plugins each support only one registration per formatting call. This limit covers repeated entries for the same object and separately loaded copies of any version.

When Prettier selects a TypeScript plugin parser, it [delegates `preprocess` and `parse`](../packages/prettier-plugin-typescript/src/plugin-hooks/index.ts) to the nearest earlier parser registered under the selected name. Both hooks share that parser, even when it’s loaded lazily. If it omits `preprocess`, no earlier preprocessor runs. By default, the plugin uses the earlier parser’s location functions during delegation and after a successful parse. An override of `options.locStart` or `options.locEnd` takes precedence and carries over between hooks.

Earlier parsers must use the same `astFormat` and leave `options.plugins`, `options.parser`, and `options.astFormat` unchanged. If a later plugin registers the same name, Prettier selects that plugin’s parser instead.

Only independent parsers are supported. Regardless of registration order, other plugins must not copy, inherit from, wrap, re-register, or call the TypeScript plugin’s parsers.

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

[`transformConfig`](../packages/prettier/src/transform-config/index.ts) prepends a plugin to every `plugins` list, even an empty one. It declares every shipped plugin’s options so Prettier recognizes options such as `jsonSortOrder` when formatting a TypeScript file. Prettier uses the last plugin’s definition of each option across languages unless Prettier core defines it. Active plugins take precedence over these fallback declarations.

### Oxc Parser Inference

The TypeScript plugin’s [`languages` export](../packages/prettier-plugin-typescript/src/index.ts) reuses Prettier’s JavaScript, JSX, TypeScript, and TSX definitions, changing only their parser lists. Prettier can then infer `oxc` or `oxc-ts` from the same extensions and file names, including `Jakefile`, without separate `parser` overrides in the base config.

When plugins declare the same file extension, Prettier checks later plugins first. A competing entry can select `babel` or `typescript`. Formatting tests can’t detect that fallback when both parsers produce identical output, so the [config’s inference test](../packages/prettier/src/define-config/index.test.ts) checks the parser name that `getFileInfo` infers from the config’s plugin list.

Prettier selects `babel` explicitly for plain `<script>` blocks in Vue and HTML and for MDX imports and exports. It selects `typescript` for HTML `<script type="application/x-typescript">` blocks. Wrapping both built-in parsers keeps comment reflow active in these embeds, which bypass file name inference.

Prettier’s MDX parser reads an import or export block as a paragraph if a comment moves above its opening `import` or `export`. When the parent parser is `mdx` and the embedded parser is `babel`, the plugin therefore keeps trailing comments from moving ahead of the first token. JavaScript and TypeScript fences normally use Oxc, so their comments can still move. A third-party language entry that selects `babel` for an MDX fence gives its first statement the same protection.

### Oxc Parser Parity

The [**Oxc parser parity**](../AGENTS.md#plugins) rule preserves the formatting users get from Prettier’s built-in parsers. For example, `babel` keeps the parentheses in `/** @type {T} */ (obj.key) = value`. Using `@prettier/plugin-oxc` as the reference would drop them.

For code both parsers accept, only the cases described below justify different output.

When the file path leaves both TypeScript and TSX possible, the parsers can try the same languages in the same order but disagree on whether the first one accepts the input. Only differences caused by that choice fall outside parity. For example, without a file path, `typescript` reads `x = <T>x < /T>/g; // </T>` as a type assertion and a comparison with a regular expression. `oxc-ts` reads a JSX element followed by division. A `.ts` path selects the type assertion for both.

When whitespace or a comment separates a JSX attribute’s `=` from its quoted value, TypeScript can read escape sequences in the value as it would in a string literal. For example, it can read `\n` as a line feed. `oxc-ts` keeps Oxc’s JSX interpretation in that case. The exception covers only differences caused by this reading of the escapes.

When Oxc and TypeScript disagree on whether `await` is a name or an operator, `oxc-ts` keeps Oxc’s interpretation. The exception covers only output differences caused by that disagreement.

For example, in a `.cts` file containing `export {};` followed by `await(1);`, `oxc-ts` prints `(await)(1);` as a function call. Prettier’s built-in `typescript` parser prints `await 1;`. With `module: "NodeNext"`, TypeScript 6.0.3 reports TS1109 (expected an expression) on the first output and TS1309 (top-level `await` in a CommonJS module) on the second. It reports neither diagnostic on the original input.

In a `.mts` file containing `export declare class T extends (await(Object)) {}`, `oxc-ts` reads `await(Object)` as a call and prints `extends await(Object)`. The built-in `typescript` parser reads `await` as an operator and prints `extends (await Object)`. With `module: "NodeNext"`, TypeScript 6.0.3 accepts the input and the built-in output but reports TS1005 (expected a semicolon) on the `oxc-ts` output. Oxc rejects the built-in output at `await`.

Both Prettier parsers accept a `.ts` file consisting of `await` on one line and `using x = foo();` on the next. The `typescript` parser prints `await using x = foo();`. The `oxc-ts` parser prints `(await);` on its own line followed by `using x = foo();`. The exception covers this split wherever both parsers accept the input. At the top level of a `.mts` file or inside an async function, `oxc-ts` rejects the example.

ECMAScript requires `await` and `using` on the same line in an `await using` declaration. In module context, TypeScript 6.0.3 parses the original as one declaration with asynchronous disposal. It reports TS1109 (`Expression expected.`) at `(await);` in the `oxc-ts` output. If the compiler emits JavaScript despite that error, it registers `x` for synchronous disposal.

When a line break separates a top-level `await` from its operand, the built-in `typescript` parser can read all or part of the last statement twice. In this `.ts` example, the first statement spans the whole expression and the second covers just `foo();`.

```text
(await // x
 y).foo();
```

If `const z = 1;` follows the call on the next line, the parser reads the call once and the declaration twice. Both copies of the declaration cover the same source range. The `oxc-ts` parser reads each statement once in both examples.

With `typescript`, Prettier adds one copy of `foo();` or `const z = 1;` per pass, regardless of `tsCommentWrap`. The same duplication occurs in HTML `<script type="application/x-typescript">` blocks under the default config. A line break after `await` isn’t required. With `export {};`, `await { a: 1 };`, and `bar();` on separate lines, the built-in parser reads `bar();` twice.

`oxc-ts` follows TypeScript’s case-sensitive rule for declaration file suffixes. Oxc accepts `export const a: string;` in `foo.d.ts` and reports a missing initializer in both `foo.D.TS` and `foo.ts`. Prettier’s built-in `typescript` parser prints it in all three. The two rejections fall outside the parity rule, which covers only code both parsers accept.

The parsers also differ on which characters count as whitespace. If a `.ts` file contains `var x;` with `U+0085` (NEXT LINE) or `U+200B` (ZERO WIDTH SPACE) in place of the space, `typescript` prints `var x;` and `oxc-ts` reports an invalid character at column 4.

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

With reflow off, the parser parity tests require output to stay identical on a second pass. With reflow on, the plugin tests compare each Oxc pass with the corresponding pass through the wrapped built-in parser, including [delayed comment edits](#formatting-stability).

A minor release of `oxc-parser` can change the syntax tree. Checking parity before adopting it helps catch changes in how Prettier prints the same code. For each new type in the parser’s `visitorKeys`, the [node-type coverage test](../packages/prettier-plugin-typescript/src/create-oxc-parser/index.test.ts) requires a parity case that produces it unless the test documents an exception. From the repository root, `pnpm test:oxc-parser` compares one formatting pass per parser on JavaScript and TypeScript files in installed dependencies, using the config’s formatting options with comment reflow off.

### Range Formatting

Prettier selects nodes for range formatting by [parser name](#oxc-parser-parity) in JavaScript and TypeScript (including `oxc` and `oxc-ts`), JSON, GraphQL, and Vue. When `rangeStart` or `rangeEnd` selects only part of a shell file, Prettier leaves the shell code as written and still applies `endOfLine`. Prettier alone also leaves CSS, Markdown, and YAML syntax as written for a partial range.

The TypeScript plugin skips comment edits for partial ranges. If Prettier expands the selection and reparses text identical to the whole file, the plugin applies its usual comment edits on that pass.

Prettier parses a selected statement separately from the enclosing code. If Oxc accepts the file but reports a syntax error on the selection, the plugin retries the selection with Prettier’s `babel` parser for JavaScript or `typescript` parser for TypeScript. For example, `new.target` can lose its enclosing function, `yield` its generator, and a `const` declaration its ambient namespace.

Both [JSON sorters](#json-sorting) operate on the text Prettier reprints. Selecting a whole property can cause Prettier to reprint its enclosing object and the sorter to reorder siblings outside the selection. Selecting just the object value can limit sorting to that value. In `package.json`, selecting one `files` entry can reorder even top-level keys and dependencies.

If Prettier reprints an object in a property or an array separately from its `prettier-ignore` marker, the recursive sorter can reorder that value. A later whole-file pass respects the marker and keeps the sorted text. In the other tested ranges, a subsequent whole-file pass matched whole-file formatting of the original. The tests preserved keys, values, and comments apart from reordering.

### Shared Constants Without Module Load Work

The shell and TypeScript plugins import shared patterns from `@standard-config/utilities/constants`. The [**Shared constants**](../AGENTS.md#plugins) constraint prevents those imports from triggering unrelated initialization or introducing a dependency that one plugin can’t load.

`@standard-config/utilities/get-supported-language-patterns` awaits Prettier’s `getSupportInfo()` at module load. The config defines the `GLOB_SET_*` constants that use this helper in `packages/prettier/src/constants`, so importing shared patterns doesn’t trigger that lookup.

The EditorConfig generator builds shell patterns from the languages exported by `prettier-plugin-shell`. Moving that lookup into utilities would create a workspace dependency cycle because the shell plugin already depends on utilities.

### Shell Code Simplification

The shell plugin leaves `sh-syntax` simplification off in scripts and shell code fences because its rewrites can change Bash output. With `n='1 + 2'`, removing the `$` from `$(( $n * 2 ))` changes the result from `5` to `6`. Collapsing the nested subshell in `( (echo "$BASH_SUBSHELL") )` changes its output from `2` to `1`.

### Shell Cursor Offsets

The [shell printer](../packages/prettier-plugin-shell/src/index.ts) prints the entire file from its source text. Prettier has no printed shell token to track, so `formatWithCursor` compares the original and formatted text to place the cursor. In `echo abcd # one two three four`, offset `7` is inside `abcd`. Moving the comment above the command sends the cursor to offset `0`, at the start of the comment. With `shCommentWrap: 'none'`, the comment stays on the command line and the cursor stays at `7`.

### Shell Indentation

Shell scripts can’t be reliably identified by file name alone because Prettier also recognizes them by their shebang. `prettier-plugin-shell` therefore applies `shTabWidth` and `shUseTabs` in its printer, allowing the config’s global indentation defaults to serve other languages without relying on file name overrides to identify shell scripts.

The shell plugin wraps comments in fenced code before the enclosing document’s printer adds indentation or block quote markers. These prefixes can push a comment past `printWidth`, for example in a Markdown list or footnote.

### Shell Language Selection

Even closely related shells need separate formatting tests, so the plugin limits support to Bash, Bats, `sh`, and Zsh.

The shell plugin maintains its own [`Shell` language entry](../packages/prettier-plugin-shell/src/index.ts) independently of GitHub Linguist. Its file names, extensions, and interpreters must reliably identify shell scripts. Formatting data files as Bash can silently change their contents. For example, Bash treats an unquoted `&` in a dotenv URL as a shell operator, so the formatter splits the value across lines.

To [select a `sh-syntax` variant](../packages/prettier-plugin-shell/src/infer-variant/index.ts), the `sh` parser first checks the file name and extension, matching both case-insensitively as Prettier does. If neither selects a variant, it checks the shebang and falls back to Bash.

In a shebang, the `sh` parser recognizes `bats` or `zsh` under `/bin/`, `/usr/bin/`, or `/usr/local/bin/`. It also recognizes `env` in those directories when only spaces or tabs separate it from the interpreter name. An intervening option or assignment prevents a match. With `#!/usr/bin/env -S zsh -f` and no file name that selects a dialect, `sh` falls back to Bash and can reject Zsh syntax. Prettier likewise reads the first word after `/usr/bin/env` when inferring a parser from a shebang. For an otherwise unrecognized dotless file, it finds no parser for `-S`. Either a `.zsh` extension or an explicit `zsh` parser setting selects Zsh regardless of that shebang.

The `.zsh` and `.zsh-theme` extensions, Zsh startup names such as `.zshrc` and `zshrc`, and a recognized `zsh` shebang all identify the `LangZsh` variant. Formatting these scripts as Zsh preserves the command existence check `$+commands[git]` and the hyphenated key in `${hook_com[branch-replace]}`.

In Markdown and MDX, Prettier passes the fence body and the enclosing document’s path to the embedded parser. Without a shebang, the `sh` parser would fall back to Bash. Bash rejects a Bats `@test` block, so Prettier would leave the fence unformatted. Separate language entries map the `bats` and `zsh` fence labels to parsers of the same names. Each selects its dialect for parsing, printing, and comment formatting. File names, extensions, and interpreters stay on the `Shell` entry so Prettier’s `getFileInfo` continues to report `sh` for standalone files in both dialects.

The plugin omits ambiguous extensions such as `.cgi`, which can also identify Perl or Python scripts. It omits generated wrappers such as `gradlew` by name because regeneration overwrites formatting changes. Tool names such as `husky` serve as aliases so existing Markdown code fences still format as shell scripts.

The hook rule matches dotless filenames directly inside `.hooks`, `.husky`, and `.vite-hooks`, so a `pre-commit` script can format as shell without a shebang. Requiring a dotless name keeps shell formatting from changing patterns in files such as `.husky/.gitignore`. Prettier checks the hook path before the interpreter. Repositories with a non-shell hook at a matching path can set its parser explicitly or exclude it from formatting.

### Shell Option Types

The shell plugin adds its [public options](../packages/prettier-plugin-shell/src/types/index.ts) to Prettier’s `Options` interface. It keeps [`ShellOptions`](../packages/prettier-plugin-shell/src/types/shell.ts) separate because even an indirect type import can pull `sh-syntax` into the config’s published declarations. Consumers would then need Node.js types for `Buffer` and `node:fs`. The [consumer typecheck](../packages/tests/tsconfig.consumer.json) compiles the example config against the built declarations without Node.js types.

### Shell Parameter Expansion Operands

When a backslash line continuation splits `:-` or `:+`, the Bash, Bats, and Zsh variants of `sh-syntax` can turn a default or alternative value into a slice, even after a bare parameter name. The printer keeps the continuation and inserts a space before the sign. For example, with `a=abcdef`, splitting `${a:-1}` after the colon gives `abcdef` before formatting and `f` afterward.

In Zsh, a continuation immediately after the first colon can also affect modifiers such as `:h`, `:l`, and `:u`. After a subscripted parameter such as `arr[@]` or a nested expansion such as `${arr[@]}`, `sh-syntax` can insert a space before the continuation. Inside a block or command substitution, it can indent the continued line even after a bare name. Either change can make Zsh read `u` as a slice offset instead of applying the uppercase modifier `:u`.

## Comment Formatting

The shell and TypeScript plugins use the same [Markdown rules](#markdown-in-comments) for comment text. Each plugin handles the syntax and placement of comments in its language.

The plugins hide inline tags such as `{@link Foo | the full guide}` from Prettier’s Markdown parser so the pipe can’t turn prose into a table. A tag can span lines within one paragraph. A closing brace in a later block can’t complete it. Each tag stays together even if it exceeds `printWidth` because breaking the label across lines can change TypeScript’s hover text.

The [TypeScript comment printer](../packages/prettier-plugin-typescript/src/print-comments/index.ts) gives Prettier words to fit at the indentation where each paragraph prints. Consecutive `//` comments can join when Prettier attaches them to the same node in the same position.

Markdown allows a quoted paragraph to continue on a line without a `>` marker. A JSDoc or TSDoc block tag can start there if the line begins in paragraph text, even within emphasis. The [documentation tag rules](../AGENTS.md#plugins) protect tags whose line breaks can affect [hover text and navigation](#comment-reflow).

Prettier can include a tag line in a table, heading, or HTML block where TypeScript still reads a real tag. For example, an `@example` line immediately below a table can be its last row. The plugin keeps the block intact and leaves the rest of the section as written so reflow can’t join lines of example code or change a default value.

TypeScript can read a JSDoc tag after prose or another tag on the same line. Wrapping its type can change a signature, even when the type starts on the next line. The plugin keeps the rest of the section as written from the line with the embedded tag. This can leave later paragraphs over `printWidth` when TypeScript reads a mention such as `@Input` or `@keyframes` as a tag.

TypeScript can read `@scope` in `npm install @scope/package` as a tag even inside a code span. After the first tag, a line break can change whether backticks hide a later tag or disable a link. If a summary contains a possible block tag followed by another tag or link, the plugin skips wrapping paragraphs that mix backticks with either form.

In a tag description, the plugin checks whether joining lines or breaking between words could leave an odd number of backticks on a line. TypeScript ignores backticks inside an active link label. An odd number before the opening brace can turn the link into literal text, so the plugin checks each side of the link separately.

A parameter type can come before or after its name. The plugin keeps the original text when punctuation obscures a tag boundary, a qualified name spans several words, or a type or bracketed name doesn’t end at a word boundary on the tag line. It also preserves complex `@template` declarations, documented default values, and tags that allow types without braces.

Only a description that starts on the tag line can wrap. Its first paragraph uses a hanging indent of `tabWidth` spaces, capped at four. Later paragraphs, examples, and lists that start below the tag keep their layout.

TypeScript includes the dash after a parameter name in the description. As in `@returns - …`, Markdown can read it as a list marker. When text follows the dash on the same line, the plugin keeps the first word with it so wrapping can’t leave an empty item or merge the next list into the paragraph. When the dash ends the line, the plugin preserves an indented example below it, even when the hanging indent would make the example look like prose.

Removing padding before a description or breaking after an initial inline link can turn a list or reference definition into code in TypeScript’s hover text. Above an indented block, the plugin keeps the first word with the opening link and any separator dash, even past `printWidth`. If a line break already separates them, the plugin leaves the description as written.

A tag anywhere on the opening `/**` line can set the margin for later tags too. Otherwise the opening margin applies only until the first block tag. Even with the opener on its own line, padding before the first word or a standalone inline link can shift the margin. The plugin treats the margin as uncertain whenever a summary starts with an inline tag. Before joining an indented continuation, it checks whether the line could start a separate block or contain literal spaces in a code span. The plugin keeps the opening line in place if any block or paragraph that shares its margin still has extra indentation. That includes the indentation of a nested list marker, even when the item’s text wraps.

### Directive Conversion

Before the first code token, TypeScript triple-slash directives such as `/// <reference … />` and `/// <amd-module … />` take precedence over Markdown. An eligible directive below either header can convert on the first pass. After code, the same text can start an HTML example.

The TypeScript plugin leaves directives in Markdown examples as line comments. This includes code spans, fenced and indented code blocks, math blocks, and tables. A directive directly below a table can belong to its last row even without a pipe. A blank comment line ends the table before the directive.

Inline math allows directive conversion because the parser can read ordinary identifiers such as `$$props` and `$$slots` as its delimiters. Converting a directive to a block comment ends the group of line comments. The plugin checks later directives against the Markdown in the remaining group.

In `all` and `full-line` modes, [`wrapComments`](../packages/prettier-plugin-typescript/src/wrap-comments/index.ts) can convert an own-line `//` directive matched by [`BLOCK_DIRECTIVE_PATTERN`](../packages/prettier-plugin-typescript/src/constants/index.ts) to `/* … */`. Trailing directives and [fall-through markers](#fall-through-comments) keep their comment form. So do directives attached to the start of a block outside a statement list, including a function or control flow body and a lone block in a switch clause. A next-line directive can also stay in line comment form when it shares a syntax node with another comment and converting it could change its target. Same-line lint directives and next-line directives, including coverage hints, keep their form inside empty parameter lists, within import or export specifiers, or when attached to the end of a specifier. When another comment moves, Prettier can put a converted directive on the same line as its target. A next-line directive attached to the end of a switch clause keeps its form even when it stands alone. Otherwise, moving a neighboring comment can trigger conversion on a later pass.

The plugin leaves comments in nested JSX closing tags to Prettier. When Prettier moves a comment onto a line with code, the plugin can skip converting later directives in the group to preserve a suppression’s target. When a line suppression targets a statement or list item, the plugin can also skip conversion in a group of line comments following a block comment inside it. Prettier can move the group across a token on each pass and change which code the suppression covers.

The conversion policy deliberately includes bare `eslint-disable` and `eslint-enable` (without `-line` or `-next-line`), their `oxlint-` forms, and ESLint configuration comments: `eslint` rule settings, `eslint-env`, `exported`, `global`, and `globals`. Converting `//` to `/* … */` can activate previously ignored settings or suppressions, giving ESLint directives the block form their authors presumably intended. A `// global …` line intended as prose can consequently become a declaration. This is an accepted consequence.

[ESLint 10 reports `/* eslint-env */` comments as errors](https://eslint.org/docs/latest/use/migrate-to-10.0.0#-eslint-env-comments-are-reported-as-errors). `eslint-env` is deliberately converted for consistency, with these errors accepted as a consequence.

The plugin recognizes an `eslint` rule setting when the first rule’s colon is followed on the same line by optional spaces or tabs and any non-whitespace character, even a comma. When an unfinished setting such as `// eslint no-console:` starts a paragraph, the plugin keeps that line as written so reflow cannot complete the setting.

When a directive’s rule or name list spans several `//` comments, only the eligible directive line converts. The plugin formats the lines that continue the list as ordinary comments. This partial conversion is an accepted limitation. A bare `// eslint-disable` above rule names can become `/* eslint-disable */` and suppress every rule, whether the names are indented or not. If a rule setting is split inside an array, the converted line can contain an incomplete setting that ESLint cannot parse.

#### Embedded Code

In embedded code, the enclosing document’s printer can change where a converted directive appears. Inside an attribute, it can put the converted block comment on the same line as the code below it.

This happened in short native `onclick` handlers in HTML, Vue templates, and raw HTML in Markdown. The Vue example kept the line comment with [`v-on:click` or `@click`](https://vuejs.org/guide/essentials/event-handling.html).

For `prettier-ignore`, the target stays the same because [Prettier ignores the next syntax node](https://prettier.io/docs/ignore#javascript). In all three `onclick` examples, `/* prettier-ignore */ foo( a,b );` leaves the call untouched just as `// prettier-ignore` does on the line above it.

Under [**Supported inputs**](../AGENTS.md#plugins), the project accepts this layout for the following comments because the cited guides don’t document their use inside native HTML handler values.

- [Biome](https://biomejs.dev/guides/suppressions/) suppressions, [ESLint](https://eslint.org/docs/latest/use/configure/plugins#specify-a-processor) and [Oxlint](https://oxc.rs/docs/guide/usage/linter#what-oxlint-supports) directives, and [fall-through markers](#fall-through-comments). Biome and [Vue’s ESLint plugin](https://eslint.vuejs.org/rules/comment-directive.html) describe HTML comments. ESLint delegates code extraction to processors, and Oxlint lints only `<script>` blocks in Vue files.
- Coverage hints in [c8](https://github.com/bcoe/c8#ignoring-uncovered-lines-functions-and-blocks), [Istanbul](https://github.com/istanbuljs/nyc#parsing-hints-ignoring-lines), [Node.js](https://nodejs.org/api/test.html#collecting-code-coverage), and [Vitest’s V8 provider](https://vitest.dev/guide/coverage.html#ignoring-code).
- JSX pragmas in [Babel](https://babeljs.io/docs/babel-plugin-transform-react-jsx) and [TypeScript](https://www.typescriptlang.org/tsconfig/jsx.html), and [TypeScript suppressions](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-3-9.html#-ts-expect-error-comments).

#### Fall-Through Comments

For `no-fallthrough`, ESLint and Oxlint check the last comment before a later `case` or `default`, or just inside the closing brace of a block that forms the whole preceding clause. ESLint’s default pattern, `/falls?\s?through/iu`, is case-insensitive and allows at most one whitespace character between the words. ESLint looks for the phrase anywhere in the body and excludes its own directive comments. Oxlint’s default matcher trims the comment body, lowercases ASCII letters, and accepts only `fall through`, `falls through`, `fallthrough`, or `fallsthrough`. See the [ESLint matcher](https://github.com/eslint/eslint/blob/v10.14.0/lib/rules/no-fallthrough.js#L18-L77) and the [Oxlint matcher](https://github.com/oxc-project/oxc/blob/oxlint_v1.95.0/crates/oxc_linter/src/rules/eslint/no_fallthrough.rs#L409-L451).

The plugin uses ESLint’s default pattern and directive exclusion at both positions. When it recognizes a marker on input, it preserves the comment text and keeps the marker last.

Formatting a comment so that `no-fallthrough` recognizes a marker for the first time is an accepted limitation. Joining `// falls` and `// through`, wrapping prose, collapsing whitespace, or reflowing a block comment can form the phrase. Removing a final empty `//` after a marker or moving a trailing comment containing the phrase into the last position can also make the marker count.

#### Default-Case Comments

With the default options for `default-case`, [ESLint](https://github.com/eslint/eslint/blob/v10.14.0/lib/rules/default-case.js#L84-L92) checks the last comment after the final `case` clause and tests its trimmed body against `/^no default$/iu`. [Oxlint](https://github.com/oxc-project/oxc/blob/oxlint_v1.96.0/crates/oxc_linter/src/rules/eslint/default_case.rs#L155-L171) checks the last comment between the start of the final `case` and the end of the switch. It compares the trimmed body with `no default`, ignoring ASCII case. Neither linter reads a comment after the switch’s closing brace, even on the same line.

The plugin keeps a matching `//` comment separate from neighboring prose and leaves it trailing when it follows code. It preserves the text of matching block comments, including multi-line markers. These text checks also apply outside switches. Comments matched only by a custom `commentPattern` receive ordinary formatting.

With `tsCommentWrap: 'all'` or `'full-line'`, either linter can recognize a marker for the first time. Reflow can join neighboring lines such as `// no` and `// default` into a final marker or remove an empty final `//` after an existing marker.

### Directive Names in Prose

The shell and TypeScript plugins match markers in any letter case when the match only keeps a comment as written. The exceptions are [editor modelines](#editor-modelines) and the following directive names, which can also start ordinary prose.

- In ESLint configuration comments, the exceptions are `eslint` followed by a space or tab, `exported`, `global`, and `globals`.
- Shell comments recognize bare `bats`, `region`, and `shellcheck`. Shell scheduler lines recognize `flux:`, `FLUX:`, and `OAR`.
- In TypeScript `//` comments, the exception is `region` without a `#` prefix.

With other spellings, comments such as `# Flux: the rate of flow` and `// Global counter` receive ordinary prose formatting. They can wrap, join neighboring lines, or move above code.

When deciding whether a word can start a wrapped line, the plugins ignore case if any marker beginning with that word ignores case. For example, only lowercase `bats` counts as a directive on its own, but `bats file_tags=` and `bats test_tags=` match in any letter case. When `Bats` is a separate word, the shell plugin keeps it on the preceding line to avoid creating either tag directive.

#### Directive Creation With Unicode Whitespace

The shell plugin splits words at ASCII spaces and tabs. Other whitespace can stay attached to a word and allow a break that an ordinary space would prevent.

In shell prose, wrapping can put `prettier-ignore` on its own comment line when the whitespace immediately after it stays attached to the word during reflow and [`sh-syntax` trims it at line end](#whitespace-at-the-ends-of-words). The first pass leaves the whitespace in place. On the next pass `sh-syntax` removes it and the plugin [skips the whole comment block during reflow](#next-line-directives). The shell command beneath it still formats on each pass.

Wrapping can also isolate `region` or `endregion` with Unicode whitespace before or after it. When `sh-syntax` trims the line on the next pass, the plugin separates the marker from neighboring prose with empty `#` lines. Shell reflow can also form a `#region` marker or a line beginning with the words of a Bats `bats file_tags=` or `bats test_tags=` directive while the whitespace is still present.

### Directive Targets

Prettier can change which code a line-based directive covers by breaking a statement across lines or changing the line endings. For example, at `printWidth: 25`, Prettier breaks `foo && console.log(veryLongIdentifier);` after `&&`. An `eslint-disable-next-line no-console` directive above the statement then covers the line with `foo &&` and leaves the call exposed.

The plugins accept changes in coverage from code layout or line endings that occur with comment formatting disabled. If a plugin changes a supported directive’s coverage by reflowing, moving, or converting a comment, that change is a defect unless a recorded exception applies.

### Editor Modelines

The shell and TypeScript plugins skip [recognized Emacs and Vim modelines](../packages/utilities/src/editor-directives/index.ts) when wrapping or moving comments. Their shared `EDITOR_MODELINE_PATTERN` follows the editors’ case-sensitive syntax. Capitalized `Vim` counts only when the first word after the colon begins with `set`, as in `Vim: set ts=4:`. The shell reflow guard also matches `-*-`, `vi:`, and `vim:` exactly. Text beginning with `Ex:` or `VI:` wraps as ordinary prose.

The underlying printer can still place a trailing comment on another line. The plugins accept two effects of line placement. Adding a blank line after a shebang moves an Emacs `-*-` modeline from the second line to the third, where Emacs ignores it. Changing the number of lines around Vim modelines can change which settings Vim reads or the order it applies them in. Emacs file-local variable blocks receive ordinary comment formatting.

### Formatting Stability

An empty `//` can be the line a suppression covers. Removing it while moving a trailing comment or converting a directive can put a different comment under that suppression. The [**Comment reflow tests**](../AGENTS.md#plugins) check placement on the first pass because formatting the result again can leave the suppression on the wrong target.

The shell and TypeScript plugins leave trailing prose in place when moving it would join a protected comment block, such as one containing `# prettier-ignore` or `//!`. On `else` and `elif` lines, the shell plugin checks the block below the branch because the prose would move into the branch body.

The TypeScript plugin [locates comments](../packages/prettier-plugin-typescript/src/find-comments/index.ts) in a marked print of the original code. When it proposes moves or conversions, it checks them together in a second marked print. The plugin skips all moves and conversions for that input if comments print out of order or inside one another, a suppression’s target changes, or Prettier places an edited comment after code or in a protected group. It also skips moves and conversions that change whether Prettier detects Flow, including on the printed text. The printer can still wrap independent prose. Neither marked print becomes the input to the final print.

Prettier can attach comments separated by syntax to the same node, then print them together. Wrapping can reorder their text on later passes. The plugin leaves the node’s comments to Prettier in this case. A leading comment and a trailing comment on opposite sides of the node can still wrap independently.

Prettier packs the elements of numeric arrays into rows. A change to a comment can change how many elements share the line a suppression covers. The plugin leaves all comments inside these arrays to Prettier, including in arrays with signed numbers.

Prettier can print a single-line block comment inline inside an otherwise empty object, object pattern, type literal, enum, or array. Expanding the comment can move code off a suppressed line. The plugin leaves these block comments and all comments in empty arrays to Prettier.

In an abstract method signature, Prettier can move a comment on the return type past a comment on the method name. Splitting the latter into several lines can reverse their order on a later pass. Until the comments move apart, the plugin can join prose in `//` comments on the method name but keeps each paragraph on one line. If a next-line directive covers the method, the plugin leaves the signature’s comments to Prettier. The plugin also keeps comments on the name intact if they can move below a directive in the signature or on the same line as its closing semicolon.

The following changes can take more than two passes.

- Prettier can move comments in a numeric array over several passes. There’s no fixed pass limit for these changes as long as the array matches Prettier alone on every pass.
- Prettier can move a single comment or a group of line and block comments over several passes. For example, comments between a colon and a type can settle after several passes in an interface or alternate between two positions indefinitely in a mapped type. These extra passes are acceptable only if the comments’ placement matches Prettier alone on each pass. If the first pass joins prose on an abstract method’s name or converts a directive in the group, compare later placement with Prettier alone starting from that pass’s output. This exception covers placement alone. The plugin must still preserve code, comment text, and directive targets. Independent comments follow the usual formatting rules.
- With `'all'`, moving one trailing comment can let Prettier join lines and make another trailing comment in the same statement eligible to move. Each such move can take another pass.
- When Prettier alone changes a comment’s placement, a move, conversion, or reflow that depends on the new placement can take one more pass. Compare with `tsCommentWrap: 'none'` on the same input and options. If Prettier settles on the second pass, the edit must settle on the third. For example, Prettier can move `// c8 ignore next` from a `case` label to its own line. Converting it to `/* c8 ignore next */` on the following pass can activate the hint for the statement below it.
- When Prettier alternates between reading the same code as JSX and as a TypeScript type assertion, that code and its comments must match Prettier alone on every pass. This includes a comment containing the closing JSX tag. Independent comments outside both the JSX element and the type assertion follow the usual rules, even in the same statement. Supplying a `.ts` or `.tsx` file path can resolve the ambiguity.
- When Prettier alone stops reading a tag as JSX on the second pass, a move, conversion, or reflow previously blocked by the [JSX safeguards](#parser-and-printer-differences) can take a third pass. For example, after joining lines, Prettier can read from the slash in `</kbd>` to the first slash in a trailing `//` comment as a regular expression. Without a file path, this can leave invalid TSX. Use a `.tsx` file path to keep the JSX interpretation.

Run `node packages/prettier-plugin-typescript/bin/compare-comment-wrapping.ts typescript 80 <files…>` from the repository root to compare `all` and `full-line` with `none`. Substitute `babel`, `oxc`, or `oxc-ts` for the other parsers. The script skips inputs that fail with `none` and compares first-pass code lines after removing parser-identified comments and blank lines. It flags any change on the fourth pass. Check these changes and delayed edits against the criteria above. Matching code lines alone cannot establish that directives still cover the same code.

On every pass, the TypeScript plugin formats JavaScript and TypeScript comments on lines delimited by line feeds (LF). When Prettier preserves `U+2028` or `U+2029`, the separator stays inside the same line. A next-line directive protects even a trailing `//` comment after the separator.

Two checks follow another reader’s line boundaries. To find a TypeScript suppression on the last line of a block comment, `getLastCommentLine` also splits at CR, `U+2028`, and `U+2029`. To decide whether to try TSX first, the Oxc parser wrapper follows Prettier’s `isProbablyJsx` heuristic, whose patterns can match at the start of a line after either separator.

Prettier counts only spaces and tabs as indentation when deciding whether a comment is on its own line. The plugin uses the same rule for comment reflow. If the indentation includes other ECMAScript whitespace, such as `U+00A0`, the first pass can leave a directive as `//`, adjacent prose lines separate, or a JSDoc comment unwrapped. When Prettier reindents the comment with spaces or tabs and keeps it on its own line, the plugin makes the deferred edit on the second pass.

The [`@format` merge exception](#typescript-limitations) changes when stability is measured. A second pass changes or rejects the output for [some JSDoc-style types](#jsdoc-style-types). The project also accepts the loss of [whitespace at the ends of words](#whitespace-at-the-ends-of-words), the later layout changes it causes, and the [documented cases where wrapping forms a directive from prose](#directive-creation-with-unicode-whitespace). The other criteria in [**General formatter defects**](../AGENTS.md#plugins) apply on every pass. The directive target rule in [**Whole comments**](../AGENTS.md#plugins) applies to the plugins’ comment edits on every pass.

Before adding a line to a paragraph, [`selectProse`](../packages/utilities/src/format-comment-block/index.ts) checks whether joining lines or collapsing spaces would create a directive. Some directives can start mid-sentence. For example, joining a line ending in `cspell:` to one beginning with `words` can turn prose into a word list. When the plugin recognizes a directive in the proposed text, the line stays as written on its own. Starting a new paragraph with that line could change where the next formatting pass splits the paragraph.

#### JSDoc-Style Types

The plugin follows Prettier’s printer for JSDoc-style `?` and `!` types. A second-pass change, a second-pass parse failure, or a change in comment placement falls within this limitation when Prettier alone reproduces it with its built-in `typescript` parser, the same input, and the same formatting options.

Both `typescript` and `oxc-ts` accept these markers in `.ts` type aliases. The TypeScript 6.0.3 checker reports TS17020 on `?T` and `!T` and TS17019 on `T?` and `T!` in that position.

The [parity rule](#oxc-parser-parity) applies on every pass for which both parsers accept the input. If they print the same text and only one accepts it on the next pass, that next pass falls outside the rule. For example, both print `type A = ?(?A);` as `type A = ??A;`. On the next pass `typescript` repeats the output and `oxc-ts` rejects it. In a type argument such as `Array<?(?A)>`, both reject the resulting `Array<??A>`.

Removing parentheses can change which type a marker applies to, reverse the order of markers, or expose a token sequence neither parser accepts. For example, `(?B)[]` becomes `?B[]`, making the array nullable. A postfix `?` immediately before brackets, as in `B?[]` or `B?[K]`, can make the result invalid. Reprinting can also restore parentheses around a `typeof` operand or move a comment inside the parentheses around a union.

With `semi: false`, Prettier can omit a required separator after a postfix `?` in an alias, class, or interface. Both parsers reject the result when the following statement or member needs that separator. The alias alone can stay stable, as can an alias before a statement with a leading semicolon.

#### Whitespace at the Ends of Words

The shell plugin splits prose at ASCII spaces and tabs. Other whitespace can stay attached to a word. When reflow puts it at a line ending, `sh-syntax` can trim it on the next pass, leaving room for another word. Each new break can expose more whitespace. The project accepts further changes to line breaks from this mechanism without a fixed pass limit.

The effect can occur in full-line prose, lists, and trailing comments moved above code. A new line break can turn prose into a list item, heading, or separator. For example, isolating `---` can form a heading underline or thematic break. List continuations can change indentation on a later pass.

This occurs with `U+000B`, `U+000C`, `U+0085`, `U+00A0`, `U+1680`, `U+2000`–`U+200A`, `U+2028`, `U+2029`, `U+202F`, `U+205F`, and `U+3000`. The shell printer preserves `U+FEFF`.

The TypeScript plugin trims trailing whitespace from `//` comments before checking whether to reflow them. It skips reflow for a line or block comment that still contains a character matching JavaScript’s `\s` other than a space, tab, or line feed. The pattern includes `U+2028` and `U+2029`. It excludes `U+0085`, so comments containing that character can still wrap. The plugin decides separately whether to move a trailing comment.

### Markdown in Comments

The shell and TypeScript plugins pass each comment group to [Prettier’s Markdown parser](../packages/utilities/src/parse-markdown/index.ts) as a fragment. Prettier identifies blocks and inline markup. The plugins wrap the original prose at the comment’s final indentation, including paragraphs in list items. They preserve other blocks as the parser reads them. For example, a table can include rows without pipes, and padding after a list marker can start a code block.

Outside lists and tag descriptions, the plugins preserve lines with extra indentation even when the parser includes them in a paragraph. The indentation can mark an example or align text with the line above. Inside a code span that crosses a line break, even partial list indentation can be literal. The plugins keep the original lines when the parser retains that whitespace or the alignment is ambiguous. When a type or name precedes a description, the plugin joins split code spans only for simple parameters and return values. A separator dash can count as part of the text, and a bracketed name can obscure where alignment starts.

Task lists, strikethrough, and automatic links follow the same Markdown rules. The plugins leave rendering to documentation tools. The following features have limited or no support beyond the structure Prettier recognizes. See [Comment Reflow](#comment-reflow) for known limitations.

| Feature | Scope in Comments |
| --- | --- |
| Footnotes | The plugins wrap prose around references such as `[^1]` and leave footnote definitions as written. They don’t resolve references or renumber notes. |
| Front matter | A leading `---` can’t open file front matter and hide examples from directive checks. |
| Liquid | The plugins keep recognized inline expressions such as `{{ user.name }}` together. They don’t interpret templates or match tags across blocks. |
| Math | The plugins preserve math blocks. Inline `$$x + y$$` can wrap at single spaces. The parser reads `$x$` as ordinary text. The plugins don’t interpret formulas. |
| MDX | The plugins parse JSX and expressions in comments as Markdown. They don’t apply MDX syntax rules. |
| Raw HTML | Raw HTML is unsupported. The plugins still preserve blocks that Prettier identifies as HTML. |
| Wiki links | Wiki links are unsupported. Reflow can break a link across lines. |

Other extensions follow the Markdown structure Prettier finds. A GitHub alert is a block quote and a fenced Mermaid diagram is a code block. When Prettier reads a `:::tip` block as prose, reflow can join both markers and the text between them into one paragraph.

### Next-Line Directives

The TypeScript plugin protects comments after a next-line directive through the first line of code, including intervening directives and comments separated by blank lines. Only a single-line `/* prettier-ignore */` or an uncounted, single-line `/* istanbul ignore next */` can end this protection on the directive’s own line. For an own-line `//` version of either directive, the next code line can end protection even inside an expression. A multi-line block can end with another suppression, so the plugin keeps the following line protected.

Prettier can pull the rest of a declaration or statement onto a directive’s line, sometimes over several passes. For example, a method’s `() {` can join a directive after its name. When a directive can move this way, the plugin protects comments through the first line of the next statement, case, or member. When syntax follows a directive on the same line, Prettier can also move the directive past a comma or brace and onto the next item’s line. Protection then extends through the first line of the following item. A conditional branch can move onto the directive’s line, so prose after the conditional can stay unwrapped. A complete list item followed by a forced line break or the closing brace of a block can also end protection.

When Prettier attaches nearby comments to different nodes, it can print them in a different order. For example, a directive after a detached comma can move above comments on the next element. The plugin protects preceding full-line prose that can move below the directive and skips intervening code on the way to the directive’s node. It keeps a trailing `//` directive before a closing delimiter in line form because a block comment can join the next comment on a later pass.

The shell plugin protects only the line directly below `cspell:disable-next-line`, even when that line is empty. With CRLF line endings, CSpell’s matcher reaches only the empty line. With LF or CR line endings, it can skip one empty line and ignore text on the following line. Converting CRLF to LF can therefore extend the suppression to that text. Converting LF to CRLF can expose it again, as can the shell plugin wrapping a comment on that line or moving a trailing comment above its code. Both gains and losses of coverage across the empty line are accepted. See [CSpell’s next-line matcher](https://github.com/streetsidesoftware/cspell/blob/v10.6.0/packages/cspell-lib/src/lib/Settings/RegExpPatterns.ts#L15).

For detect-secrets to recognize a C-style `pragma: allowlist nextline secret`, the line must start with `/*` and end with `*/`, apart from leading or trailing spaces and tabs. A bare `* pragma: allowlist nextline secret` continuation can reflow as prose. See the [detect-secrets allowlist matcher](https://github.com/Yelp/detect-secrets/blob/v1.5.0/detect_secrets/filters/allowlist.py#L72-L87).

When `sh-syntax` prints a command, `else`, or `elif …; then` directly below a next-line directive, such as `# prettier-ignore` on its own line, the shell plugin leaves any trailing comment on that line.

ShellCheck directives are deliberately excluded from the [shared next-line pattern](../packages/utilities/src/constants/index.ts). `# shellcheck disable=…` continues to apply across intervening comment lines, so moving a comment between the directive and its command doesn’t change the suppression.

Semgrep [matches `nosem` and `nosemgrep` regardless of case](https://github.com/semgrep/semgrep/blob/v1.187.0/src/reporting/Nosemgrep.ml#L58-L78). On the finding’s line, the marker must immediately follow an ASCII space. On the line immediately above the finding, no ASCII letter or digit may precede the marker. Moving a block comment’s closing `*/` onto its own line can separate a suppression from the code it covers.

After `sh-syntax` prints the script, the shell plugin groups consecutive full-line `#` comments at the same indentation into a block. Because shell has no block comments, a `# prettier-ignore` line protects its whole block from reflow, including the lines above and below the marker. `sh-syntax` still formats the command beneath the marker. The TypeScript plugin keeps its marker with the comment directly below it, preserves that comment as written, and can wrap the surrounding prose.

#### Coverage Hints

The TypeScript plugin applies the same protection through the first line of code after a coverage hint, including counted hints such as `/* c8 ignore next 2 */`. Vitest’s V8 provider also counts lines for `/* istanbul ignore next 1 */`, even when code follows the hint on the same line. For tools that count lines, joining, wrapping, or moving later comments can also change which statements the hint skips. That change in coverage is accepted. Comment reflow preserves range markers and counted hints even when Prettier joins them to another comment.

### Shell Directives

After parsing both the original script and the `sh-syntax` output, the shell plugin checks `##` and `#:` comments and continued `#PBS` directives. If it can’t match the comments or safely restore their placement, it discards the output and works from the original script. It can still add a blank line after the shebang, move trailing comments, and reflow prose.

Of Prettier’s pragma options, the shell plugin honors only `requirePragma`. It formats a script that starts with `# @noformat` even with `checkIgnorePragma` enabled, and `insertPragma` adds no pragma.

The shell plugin recognizes the following [scheduler markers](../packages/prettier-plugin-shell/src/constants/index.ts) at the start of a comment. Any combination of extra `#` characters, spaces, and tabs may appear between the opening `#` and the marker, as in the disabled Slurm option `# SBATCH --time=01:00:00`. The plugin skips matching full-line comments during reflow and leaves matching trailing comments on the same line as the code.

- `$` followed by optional spaces or tabs, then a dash immediately followed by an ASCII letter.
- `BSUB`, `MSUB`, `PBS`, `PJM`, or `SBATCH` in any letter case, or uppercase `OAR`, followed by optional spaces or tabs and a dash. A single or double quote may appear immediately before the dash.
- `flux:` or `FLUX:` in exactly those spellings.
- `SBATCH` and `hetjob` in any letter case, separated by one or more spaces or tabs. A space, tab, or the end of the line must follow `hetjob`. Slurm uses `#SBATCH hetjob` to separate job components.

Other scheduler directives, including LoadLeveler directives, Slurm burst buffer directives, and Cobalt options, receive ordinary comment formatting, as do Zsh completion headers.

A trailing backslash continues a Torque PBS directive onto the next line, even without a `#PBS` marker. The plugin skips comment reflow in the continuation and avoids moving trailing comments into it. `sh-syntax` can still remove indentation from the final comment line, which can change a quoted argument.

Flux requires the same prefix and tag on every line of a triple-quoted value, including its closing line. For example, `# flux:` and `#flux:` are different sentinels. Shell comment reflow skips each recognized line. See the [Flux submission directive specification](https://flux-framework.readthedocs.io/projects/flux-rfc/en/latest/spec_36.html).

### Touching Block Comments

Prettier’s built-in parsers merge multi-line block comments when their delimiters touch and every line of each block starts with `*`, ignoring indentation and the `/` at each end of the block. The star in a plain `/*` opener counts. The [block comment formatter](../packages/prettier-plugin-typescript/src/format-block-comment/index.ts) checks each comment before deciding whether to [join the paragraphs or separate the comments](../AGENTS.md#plugins).

Joining JSDoc paragraphs lets TypeScript show them together in the hover text. Merging a plain comment and a JSDoc comment would either hide documentation from TypeScript or add the plain text to it. TypeScript can read a scoped package name such as `@scope/package` as a JSDoc tag even after prose on the same line. Merging the next comment would add it to the tag’s description. A suppression can share a line with text in another comment or target its first line, so even separating the comments can change what the suppression covers.

### TypeScript Limitations

The TypeScript plugin accepts these limitations.

- A comment containing a standalone `@flow` or `@noflow` token stays as written, wherever the comment appears. Reflow can change how many header comments precede the pragma, moving it into or out of the range [Flow scans for it](https://flow.org/en/docs/config/options/#toc-max-header-tokens).
- A literal `U+0001` anywhere in the source passed to a wrapped parser prevents the TypeScript plugin from locating comments, because it uses that character to mark their positions. The plugin skips comment reflow, trailing comment moves, and directive conversions throughout that input. Prettier still formats the code, and the plugin still adds a blank line after a shebang. The textual escape `\u0001` allows comment formatting as usual.
- The enclosing document’s printer can indent [embedded code](#embedded-code) enough to push a comment past `printWidth`. For example, a single word can exceed the remaining width in a Markdown list inside a tagged template. A layout difference from `tsCommentWrap: 'none'` confined to embedded code is acceptable if it preserves comment text and [supported directives’ targets](#directive-targets) and settles by the second pass.
- With `experimentalTernaries: true`, [converting a directive](#directive-conversion) can make Prettier add parentheses around a ternary branch. The parentheses and accompanying line breaks may differ from `tsCommentWrap: 'none'` only if the expression keeps its meaning, the directive keeps its target, and the output settles by the second pass.
- JetBrains inspection and language injection comments, JSHint directives, and TSLint directives receive ordinary comment formatting.
- When Prettier merges `@format` into an existing docblock with `insertPragma`, the plugin defers its comment edits for that run. On the next run, comments outside the docblock can wrap, move, or convert. The docblock’s prose stays as printed. The output is stable by the end of the second run after the merge.

### Whitespace Before Directives

The shell and TypeScript plugins recognize a supported directive after any whitespace its reader skips between the comment opener and the directive on the same line. If several tools read the same directive, the plugins protect its text and target whenever any of them recognizes it.

For a recognized `//` directive, the [conversion rules](#directive-conversion) apply as they would with an ordinary space after `//`. Conversion removes any initial run of spaces and tabs after `//` and preserves all remaining whitespace before the directive. For example, ESLint accepts a no-break space before `global` and reads the declaration once the comment converts.

c8 and the Node.js test runner require exactly one ASCII space between `/*` and a coverage hint. Replacing other whitespace with a space can activate the hint.

The TypeScript plugin keeps `//#` and `//@` source map comments as written, including any ECMAScript whitespace after the marker. Inserting a space between `//` and the marker would prevent readers from recognizing the directive. For `sourceMappingURL`, ECMA-426 allows zero or more whitespace characters after either marker. TypeScript requires exactly one ASCII space.

Node.js uses V8 to read `sourceMappingURL` and `sourceURL` in modules. V8 accepts either marker followed by exactly one ECMAScript whitespace character, such as a no-break space. It also reads `debugId` after `#` with that same spacing. For evaluated code, the Node.js source map cache looks for `//#` or `/*#` followed by one or more whitespace characters before `sourceMappingURL` or `sourceURL`.
