<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/kicksideai/docs/main/getting-started/assets/brand/kickside-logo-dark.png">
  <img src="https://raw.githubusercontent.com/kicksideai/docs/main/getting-started/assets/brand/kickside-logo-light.png" alt="KickSide" width="320">
</picture>

# KickSide documentation

Product guides, module authoring documentation, and reference pages in Markdown.

- [Getting started](getting-started/index.md): install, sign in, and add modules.
- [Using KickSide](using/index.md): agents, chat, knowledge, CRM, and workspace tools.
- [Building modules](building-modules/index.md): contracts, Lua APIs, web components, and testing.
- [Reference](reference/index.md): module catalog and public interfaces.

Shared brand images live in `getting-started/assets/brand/`. Product screenshots live in `using/assets/<repository>/`; the first-agent screenshot lives in `getting-started/assets/kickside/`. These images serve both the guides and the product repository READMEs.

![KickSide documentation home](https://raw.githubusercontent.com/kicksideai/docs/main/using/assets/docs/site.png)

[Documentation](https://github.com/kicksideai/docs) · [KickSide](https://kickside.ai)

## Module

The `kickside/docs` plugin ships these Markdown pages as registry documentation,
with a Documentation agent trait. `ListDocs` lists visible pages with section
counts and cursor paging; `ReadDoc` reads the Markdown at an exact page path.

With Wippy installed, run `make -C module lockrefresh` to resolve dependencies,
then `make -C module lint test` to validate the module and page catalog.

With Node.js 22 installed, run `node scripts/validate-docs.mjs` and
`node --test scripts/*.test.mjs` to validate `_index.yaml`, `[[Wiki]]` links,
relative links, and README rules, or `node scripts/sync-wiki-kb.mjs --dry-run --offline`
to preview syncing pages into a live `kb10` Wiki knowledge base via MCP.
