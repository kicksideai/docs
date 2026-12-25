# Contributing to KickSide Documentation

Follow the [organization contribution guide](https://github.com/kicksideai/.github/blob/main/CONTRIBUTING.md),
[Code of Conduct](https://github.com/kicksideai/.github/blob/main/CODE_OF_CONDUCT.md), and
[CLA](https://github.com/kicksideai/.github/blob/main/CLA.md). The CLA check on your pull
request explains how to sign.

## Source of truth

`kicksideai/docs` is the canonical public product documentation and Module Wikipedia
(`building-modules/canonical-handbook.md` and `building-modules/`). Every page lives as
a Markdown file registered in `_index.yaml` under `wippy.documentation.page` and ordered
in `kickside.docs:navigation`.

## Development and validation

Install Wippy, Node.js 22, and Make. All maintenance scripts are pure Node.js (`.mjs`)
with zero Python (`.py`) files.

From the repository root, run:

```sh
node scripts/validate-docs.mjs
node --test scripts/*.test.mjs
make -C module lockrefresh
make -C module lint test
```

To verify parity against the embedded application handbook in a local checkout of
`kicksideai/kickside`:

```sh
node scripts/validate-docs.mjs --kickside-app-docs ../kickside/app/src/app/docs
```

To preview or sync pages into a live KickSide `kb10` Wiki knowledge base via MCP:

```sh
node scripts/sync-wiki-kb.mjs --dry-run --offline
node scripts/sync-wiki-kb.mjs --mcp-url "$KICKSIDE_MCP_URL" --token "$KICKSIDE_MCP_TOKEN" --kb-id "$KICKSIDE_WIKI_KB_ID" --dry-run
```

## Pull requests

Create a focused branch and submit a GitHub pull request using Conventional Commits
(`docs: ...`, `feat(docs): ...`, `fix(docs): ...`). Ensure every new Markdown page has a
matching H1 title, `_index.yaml` page entry, navigation entry, and valid `[[Wiki]]` and
relative links.
