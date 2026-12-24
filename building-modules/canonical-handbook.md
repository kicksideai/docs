# Canonical module, component, and connection handbook

This handbook is the single canonical blueprint for building production KickSide **modules**, **components**, and **connections** (providers) that install cleanly via Hub/Keeper, survive multi-node clustering, pass security and dual-engine tests, and expose clean MCP and agent surfaces.

Use it alongside the deeper guides linked below — and when browsing in a KickSide Wiki knowledge base (`kb10`), jump between topics using `[[Page#Section]]` links and `ReadWikiPage` `#slug` anchors.

> Related: [Build a module](index.md) · [Module layout](module-layout.md) · [Contracts and ports](contracts-and-ports.md) · [Threads, events, and projections](threads-events-projections.md) · [Security and module access](security-and-module-access.md) · [Agents, skills, and models](agents-skills-models.md) · [Connections and integrations](connections-and-integrations.md) · [Frontend and web components](frontend.md) · [Testing and migrations](testing.md) · [Packaging and installation](publishing.md) · [Module review checklist](checklists.md)

---

## Module and directory layout

Every KickSide module is an independently versioned Hub package with one root `ns.definition`, declarative registry entries under `src/`, optional built frontend assets in `static/`, and an isolated test harness in `test/`.

```text
wippy.yaml                    # Package identity, license, embed: [ui_fs], exclude_meta
LICENSE                       # Full license text matching SPDX header
README.md                     # User/operator setup, capabilities, and development commands
CHANGELOG.md                  # Managed exclusively by Release Please
release-please-config.json    # Use generic markers on wippy.yaml so SPDX headers stay intact
Makefile                      # setup, lint, typecheck, build, test, test-pg, lockrefresh
src/
  _index.yaml                 # Root namespace, ns.dependency, fs.directory (ui_fs), http.static
  types.lua                   # Shared Lua type annotations
  api/                        # HTTP endpoints calling the domain service (never raw SQL)
  persist/                    # Migrations, repositories, SQLite/PostgreSQL queries
  projections/                # Idempotent projection workers (meta.type: projection.worker)
  security/                   # module_access policies, private companions, user_security_scope
  traits/                     # agent.trait entries and meta.type: tool function entries
  blocks/                     # Optional Workflow Blocks / dataflow sinks & sources
  ui/                         # Optional view.component & nav_provider declarations
ui/                           # Optional frontend source (Vue 3 + @kickside/ui-kit)
static/                       # Built, committed frontend bundle served by ui_fs
test/
  wippy.yaml                  # Standalone harness supplying host requirements
  .wippy.yaml                 # Local runtime test config
  _index.yaml                 # Test namespace & database/router/bootloader wiring
  src/                        # Unit, integration, dual-DB, and negative-auth Lua tests
```

### Key layout rules

- **SPDX headers everywhere:** Add `SPDX-License-Identifier: LicenseRef-KickSide-Community-1.0` (or the module's declared license) to source files, YAML manifests, and READMEs as required by repository policy.
- **Release Please & SPDX preservation:** Never hand-edit `CHANGELOG.md`, `version.txt`, or `.release-please-manifest.json`. When bumping `version:` inside `wippy.yaml`, configure Release Please with `extra-files` using a generic updater (or `# x-release-please-version` marker) instead of a YAML re-serializer that strips leading SPDX comment headers.
- **`wippy.yaml` packaging hygiene:** Declare `embed: [<ns>:ui_fs]` for any committed `static/` bundle, set `exclude_meta.type: [test, test_helper, test_support]`, and exclude `test/**`, `wippy.lock`, `.wippy/**`, source maps, and local runtime state.
- **Zero Python (`.py`) policy:** Author tooling, checks, fixtures, and tests in **Lua** (module/harness/AQA) and **Node.js `.mjs`** (build/CI/verification scripts). Do not introduce new `.py` files.
- **Single-responsibility layering:** API handlers, agent tools, MCP calls, and Workflow Blocks are thin adapters that validate input and call the same domain service. Repositories own SQL; product defaults live in registry entries, never seed SQL.

See [[Module layout]] (`module-layout.md`) and [[Packaging and installation]] (`publishing.md`).

---

## Backend canonical architecture

### Dual-engine SQL (SQLite and PostgreSQL)

- **Parameterize every query** using `?` placeholders and release database connections on every return and error path.
- **Bind SQL NULL explicitly with `sql.as.null()`:** In Lua table updates/inserts, `nil` removes a key instead of writing `NULL`. Always use `value or sql.as.null()` for nullable columns so clearing a field actually persists on both SQLite and PostgreSQL.
- **Engine-specific migrations:** Declare `function.lua` entries with `meta.type: migration` and a UTC timestamp. Ordering uses timestamp then entry ID (`depends_on` does not order migrations). Branch cleanly for SQLite vs PostgreSQL DDL differences (types, JSON/text, partial indexes, foreign keys). Forward migrations must be idempotent, resumable, and preserve existing data and published interfaces.

### Clustered singletons and supervision

- **`CONSISTENT` singletons with transient-Raft tolerance:** When calling or registering a `CONSISTENT` singleton process across a multi-node cluster, leader elections and SWIM-vs-Raft convergence windows can transiently return retryable unavailability errors. Use **bounded retry with jitter/backoff** on lookup/call — never crash or permanently poison a worker on a brief leader transition.
- **Handle remote lifecycle signals explicitly:** Any waiter, subscriber, or client monitoring a remote singleton (such as a projection cursor broker) must break and re-attach immediately on **all three** process termination events:
  - `process.event.EXIT`
  - `process.event.LINK_DOWN`
  - `process.event.MONITOR_DOWN`
  Missing `MONITOR_DOWN` leaves callers stalled until timeout after an abrupt node `SIGKILL`.
- **Idempotent projection workers:** Projection workers (`meta.type: projection.worker`) may replay leased ranges after failover. Make writes idempotent, release SQL connections before returning or spawning child processes, and acknowledge only committed `last_seq`. Call `component.set_meta` for derived public display metadata.

### Core contracts and KickSide sharing ACLs

- **`kickside.contract:component`:** Model first-class user resources (boards, CRMs, dashboards, knowledge bases, connections) as Components with stable IDs and primary threads.
- **`kickside.contract:deletable`:** Implement deletion through the owning lifecycle contract so cascade cleanup, background jobs, and retryable fences stay consistent across nodes.
- **`kickside.data:readable`:** Implement `kickside.data:readable` on queryable business datasets so Dashboards, Workflows, exports, and analytical agent traits consume module data without touching private SQL tables.
- **Authoritative ACL enforcement (`READ` / `WRITE` / `DELETE` / `ADMIN`):**
  - Check component access on every API route, contract call, tool, and MCP invocation — never trust client-supplied IDs or trait configuration as authorization.
  - **Hide non-existence as `404`:** When a caller requests a resource ID that either does not exist or that they are not permitted to read, return `404` (`errors.NOT_FOUND`) rather than leaking existence with `403`.
- **Least-privilege security policies (no namespace wildcards):**
  - A selectable `security.policy` (`meta.intent: module_access`) enumerates **exact endpoint and tool IDs**.
  - **Never use namespace wildcards** such as `<module>:*` on internal functions, repositories, or helper entries.
  - Publish `user_security_scope` (`meta.value_kind: security.scope`, defaulting to `kickside.security.groups:members`) and keep private companion policies separate from user-selectable policies.

See [[Threads, events, and projections]] (`threads-events-projections.md`), [[Contracts and ports]] (`contracts-and-ports.md`), and [[Security and module access]] (`security-and-module-access.md`).

---

## MCP, agent traits, approvals, and Wiki tools

### Tool declaration rules

Every agent/MCP tool is a `function.lua` entry with:

- `meta.type: tool`
- `meta.public: true` — required for canonical public tool discovery (`tool_visibility.lua` and `platform/mcp` trait expansion). Omitting `meta.public: true` hides the tool from standalone public pickers even when a public trait bundles it.
- `meta.title`, `meta.llm_alias`, `meta.llm_description`
- Strict JSON `input_schema` and `output_schema` (`additionalProperties: false` wherever feasible)
- `meta.mcp.required_scopes`:
  - Read-only tools: `[state.read]`
  - State-mutating / external-write tools: `[state.write]` (include `state.read` only if the tool also requires read scope)
- Explicit `imports` and `modules` (never ambient globals)

### Presets and traits

- **`mcp.preset` bundles:** Declare `meta.type: mcp.preset` entries (for example `reader` vs `builder` / `writer`) so administrators can mint least-privilege MCP credentials without manually picking individual tool IDs.
- **`agent.trait` capability packs:** Declare `meta.type: agent.trait`, `meta.public: true`, `meta.icon`, `meta.tags`, `meta.comment`, concise `prompt`, and exact `tools` IDs. Configured traits also declare `meta.context_schema` and `meta.web_component`.
- **Caller identity propagation:** Tools always run under the caller's live actor and security scope (including deferred Automation/Channel principals). Trait configuration *selects* target resources; it never *grants* access to them.
- **Human approval gates for risky writes:** Route destructive, irreversible, financial, or external-broadcast mutations through **Inbox approval** (`kickside.inbox.sink:inbox_sink` / Inbox Decision block in Workflows) and separate read vs write tools and grants so operators can grant Read independently of Write.

### Knowledge and Wiki browsing tools (`kb10` + `docs`)

KickSide workers and agents read documentation and team Wiki knowledge bases through two complementary read-only traits:

1. **Documentation trait (`kickside.docs.traits:docs_reader`):**
   - `ListDocs` — browse pages by section with cursor paging and section counts.
   - `ReadDoc` — read exact Markdown content at a page path returned by `ListDocs`.
2. **Wiki Reader trait (`kickside.kb10.traits:wiki_reader`):**
   - `ListWikiPages` — list the wiki hierarchy in sidebar order (Home, pinned, parents, children) with heading counts, link counts, and topics.
   - `ReadWikiPage` — read a full page (with its `## Sections` `#slug` index) or pass `section` to fetch one heading subtree cheaply.
   - `GetWikiLinks` — inspect incoming backlinks, outgoing `[[Page#Section]]` links, and topics for one wiki page.

When writing documentation intended for Wiki ingestion:

- Use clear `# H1` titles (matching `_index.yaml` `data.title` verbatim in `kicksideai/docs`).
- Use stable `##` / `###` headings so `#slug` lookups stay deterministic.
- Cross-link concepts using `[[Page#Section]]` syntax alongside relative Markdown links so both static docs viewers and `kb10`'s `GetWikiLinks` graph expose rich navigation.
- When multiple KBs exist, discover IDs with `FindKnowledgeBases` and pass the exact `kb_id` to `ListWikiPages`, `ReadWikiPage`, and `GetWikiLinks`.

See [[Agents, skills, and models]] (`agents-skills-models.md`) and [[Knowledge bases]] (`../using/knowledge.md`).

---

## Frontend and UI architecture

- **Design system and themes:** Use **`@kickside/ui-kit`** semantic tokens (`--kx-*` shell/control/border/shadow/typography tokens and `--p-*` surface/palette tokens). Never hard-code light-only or dark-only colors; verify full **Dark + Light** contrast parity.
- **Web Components & lazy Vue loading:** Keep the registered entrypoint minimal (`webComponent()`, `define(import.meta.url, Element)`). Lazy-load the root Vue 3 application and plugins behind a dynamic `import()` (`vueConfig.lazyConfig` for pages/panels). Externalize only the host's declared shared packages.
- **Serving via `ui_fs`:** Declare `fs.directory` named `ui_fs` pointing at `./static`, pair it with `http.static` using the host-supplied server requirement, embed `ui_fs` in `wippy.yaml`, and commit the compiled `static/` output.
- **Navigation and shell integration:** Register sidebar entries through `kickside.ui:nav_provider` / `ui.nav_item` (`render: component`, `component_tag`). Reuse the shell's **native Share and Delete dialogs** rather than inventing custom modal clones.
- **Responsive layout standards:** Full-page roots use `display: block; height: 100%; min-height: 0` with internal scrolling. Verify layout, overflow, tables, drawers, and touch targets at **three canonical breakpoints: `1440px` (desktop), `1024px` (compact laptop/tablet landscape), and `390px` (mobile)**.

See [[Frontend and web components]] (`frontend.md`).

---

## Connection and provider blueprint

When building an external integration (`kickside/<provider>`):

1. **Contract bindings:** Implement `kickside.connection:connection` (`get_status`, `test_connection`, `discover_resources`) with `meta.provider`, `meta.class: [connection]`, and `meta.credential_schema` (driving both UI form and server allowlist). Add `reply_provider` (`send_reply`, `update_reply`, `send_status`) for messaging channels.
2. **Auth storage:** Reuse `kickside.oauth:base_connector` for OAuth2/3LO flows. Store API keys, client secrets, and tokens in encrypted private component context or OAuth storage — never in public metadata, logs, or tool outputs.
3. **SSRF guard on outbound HTTP:** Enforce public `https` on port `443` for user-supplied endpoints (unless explicitly opted into self-hosted mode by admin policy). Block loopback (`127.0.0.0/8`, `::1`), RFC 1918 private ranges, link-local / cloud metadata (`169.254.169.254`), and strip `Authorization` headers across cross-host redirects.
4. **Read/write tool split:** Publish separate Reader and Writer traits/tools (`state.read` vs `state.write`) backed by separate permission grants so users can safely attach read-only integrations to exploratory agents.
5. **Hidden / picker `connection_id` selection:** Bind connection selection via the trait's `context_schema` picker (`web_component`) rather than asking users or models to paste raw credentials or guess internal IDs. When multiple connections exist, require an unambiguous ID and fail closed otherwise.
6. **Deterministic stand-in tests:** Include a local fake HTTP/GraphQL/webhook stand-in in `test-support/` or `test/` so unit, pagination, retry, error-mapping, and auth-failure tests run deterministically with zero external network calls.

See [[Connections and integrations]] (`connections-and-integrations.md`).

---

## Testing, AQA, and release gate

A module is not ready to merge or publish until **all** of these pass:

1. **Lint & static checks:** `make lint` (`wippy lint` over the module namespace) and `make typecheck` (for UI/TS code) pass with zero errors.
2. **Dual-engine unit & integration tests:** Run **both SQLite** (`foreign_keys: true`) **and PostgreSQL** (`make test-pg`) for any module that touches SQL, migrations, projections, or locking. Test idempotency, retries, duplicate delivery, rollback, deletion, and forward migration from the prior published version.
3. **Mandatory negative-auth & multi-user isolation tests:** Every auth-gated route, contract method, tool, and MCP call must have explicit tests asserting:
   - Unauthenticated / missing-scope actor is denied.
   - Member **without** component `READ`/`WRITE`/`DELETE`/`ADMIN` gets `404` (non-existence hiding) or denial as specified.
   - User A cannot read, mutate, delete, or list User B's private resources or connections.
4. **AQA Lua SDK verification:** Add end-to-end user/browser/cluster scenarios in Lua using the canonical AQA SDK conventions (`aqa/verify`) for user-facing modules and clustered state paths (`needs-cluster` where multi-node failover/quorum matters).
5. **Published-source / Hub parity:** Ensure `wippy.yaml` excludes `test/**` and local state, embeds `static/` via `ui_fs`, and passes Hub packaging checks (`published-source.mjs` where enabled) with **`0 .py` files**.
6. **Conventional Commits & Release Please:** PR titles and squash commits follow Conventional Commits (`feat(<module>): ...`, `fix(<module>): ...`, `docs(<module>): ...`). Release Please opens the release PR, updates versions/changelog while preserving SPDX headers, tags the release, and publishes to the Hub.

See [[Testing and migrations]] (`testing.md`), [[Packaging and installation]] (`publishing.md`), and [[Module review checklist]] (`checklists.md`).

---

## Quick canonical review map

| Area | Must verify | Reference |
| --- | --- | --- |
| Layout & packaging | `wippy.yaml`, `SPDX`, `embed: [ui_fs]`, generic Release Please marker, `0 .py` | [[Canonical module, component, and connection handbook#Module and directory layout]] |
| Database & clustering | SQLite + PG migrations, `sql.as.null()`, `CONSISTENT` retry, `MONITOR_DOWN` handling | [[Canonical module, component, and connection handbook#Backend canonical architecture]] |
| Contracts & ACLs | `component`, `deletable`, `data:readable`, `404` non-existence hiding, exact IDs (no `*`) | [[Canonical module, component, and connection handbook#Core contracts and KickSide sharing ACLs]] |
| MCP, traits & Wiki | `meta.public: true`, `state.read`/`state.write`, `mcp.preset`, `Inbox` approvals, `wiki_reader` | [[Canonical module, component, and connection handbook#MCP, agent traits, approvals, and Wiki tools]] |
| Frontend & UI | `--kx-*`/`--p-*`, Dark+Light, lazy Vue, `ui_fs`, Share/Delete dialogs, `1440`/`1024`/`390` | [[Canonical module, component, and connection handbook#Frontend and UI architecture]] |
| Connections | `connection`/`reply_provider`, OAuth/secret storage, SSRF `https:443`, read/write split | [[Canonical module, component, and connection handbook#Connection and provider blueprint]] |
| Verification | `wippy lint`, SQLite + PG, negative-auth/multi-user isolation, AQA Lua, Hub parity | [[Canonical module, component, and connection handbook#Testing, AQA, and release gate]] |
