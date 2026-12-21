<p align="center">
    <a href="https://github.com/standard-config/prettier">
        <img
            src="https://github.com/standard-config/.github/blob/main/.github/assets/standard-config-prettier@3x.png?raw=true"
            width="500"
            alt=""
        />
    </a>
</p>

<h1 align="center">@standard&#8209;config/prettier</h1>

<p align="center">TypeScript-first Prettier&nbsp;config.</p>

<p align="center">
    <a href="https://npmx.dev/package/@standard-config/prettier"
        ><img
            src="https://img.shields.io/npm/v/%40standard-config%2Fprettier?style=flat-square"
            alt=""
    /></a>
    <a href="https://github.com/standard-config/prettier/actions/workflows/test.yaml"
        ><img
            src="https://img.shields.io/github/actions/workflow/status/standard-config/prettier/test.yaml?style=flat-square"
            alt=""
    /></a>
    <a href="https://codecov.io/github/standard-config/prettier"
        ><img
            src="https://img.shields.io/codecov/c/github/standard-config/prettier?style=flat-square"
            alt=""
    /></a>
</p>

<div>&nbsp;</div>

## Overview

Standard Config extends Prettier with a suite of custom plugins developed and tested together. The project is working towards the ambitious goal of eliminating the need for third-party Prettier plugins entirely.

- Defaults to the high-performance [Oxc parser](https://oxc.rs/docs/guide/usage/parser.html) for TypeScript and JavaScript formatting.
- Formats shell scripts and Git hooks, with Bash and Zsh support.
- Brings consistent comment formatting to TypeScript, JavaScript, and shell scripts, including JSDoc and TSDoc comments.
- Sorts JSON files, with curated rules for `package.json`, `tsconfig.json`, and other common configuration files.
- Covers formatting details that Prettier doesn’t handle out of the box.

## Install

```sh
npm install --save-dev @standard-config/prettier
```

```sh
pnpm add --save-dev @standard-config/prettier
```

## Usage

Create your `prettier.config.ts`:

```ts
import { defineConfig } from '@standard-config/prettier';

export default defineConfig();
```

You can override the defaults by passing your own [config options](https://prettier.io/docs/options).

```ts
import { defineConfig } from '@standard-config/prettier';

export default defineConfig({
    printWidth: 100,
});
```

### .editorconfig

For a consistent editor experience, you can use the included [`.editorconfig`](https://editorconfig.org) file in addition to the Prettier configuration.

```sh
ln -s node_modules/@standard-config/prettier/.editorconfig
```

## Related

- [**@standard-config/oxlint**](https://github.com/standard-config/oxlint)
- [**@standard-config/tsconfig**](https://github.com/standard-config/tsconfig)
- [**prettier-plugin-json-jsonc**](https://github.com/porada/prettier-plugin-json-jsonc)
- [**prettier-plugin-markdown-html**](https://github.com/porada/prettier-plugin-markdown-html)
- [**prettier-plugin-yaml**](https://github.com/porada/prettier-plugin-yaml)

## License

MIT © [Dom Porada](https://dom.engineering)
