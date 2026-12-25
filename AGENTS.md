# Agent instructions

## Canonical Module Wikipedia & Wiki tools

* **Module authoring source of truth:** [`building-modules/canonical-handbook.md`](building-modules/canonical-handbook.md) and [`building-modules/index.md`](building-modules/index.md).
* **In-app & MCP documentation tools:**
  * Installed `kickside/docs` plugin exposes `ListDocs` and `ReadDoc`.
  * Live `kb10` Wiki knowledge bases expose `ListWikiPages`, `ReadWikiPage`, and `GetWikiLinks`.
* **Maintenance scripts (pure Node.js 22 `.mjs`, zero `.py` files):**
  * `node scripts/validate-docs.mjs` — validates `_index.yaml`, navigation, H1 titles, `[[Wiki]]` cross-links, relative links, `README.md`, `wippy.yaml`, and optional `--kickside-app-docs <path>` parity against `kicksideai/kickside/app/src/app/docs`.
  * `node scripts/sync-wiki-kb.mjs --dry-run --offline` — previews or idempotently syncs `kicksideai/docs` into a live `kb10` Wiki KB via MCP (`ListWikiPages`, `EmbedContent`, `DeleteContent`).
  * `node --test scripts/*.test.mjs` — runs script unit tests.
  * `make -C module lint test` — runs Wippy Lua catalog and access tests.

## Commits and pull requests

* Write each commit message and each pull request title in the [Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/) format: `<type>[optional scope]: <description>`.
* Use one of these types: `feat`, `fix`, `perf`, `revert`, `docs`, `refactor`, `test`, `build`, `ci`, `chore`, `style`.
* Use the module directory name as the scope when the change is in one module. Example: `fix(<module>): keep the event order during replay`.
* For a breaking change, put `!` after the type or scope, or add a `BREAKING CHANGE:` footer.
* When you squash-merge a pull request, its title becomes the commit message. Keep the title in the same format.

## Releases

* [Release Please](https://github.com/googleapis/release-please) reads the commit messages on `main` to find the next version and to write the changelog. It opens one release pull request, and a merge of that pull request makes the tags and the GitHub releases.
* Do not change `CHANGELOG.md`, `version.txt`, or `.release-please-manifest.json` manually. Release Please changes them.
