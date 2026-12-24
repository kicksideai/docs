# Knowledge bases

The Knowledge module manages resources; a separately installed engine supplies ingestion, retrieval, and detail views.

1. Open **Knowledge** and choose **New knowledge base**.
2. Select a knowledge base type (an installed engine) and enter the requested name and settings.
3. Open the created base and use the engine's available content or ingestion controls.
4. Inspect its processing state and counts before querying newly added content.
5. Add a knowledge capability to an agent and select the base. Test a question about content in that base.

Share a base with users or groups through its share control. The agent's execution identity needs access to the base. Deleting a base removes its contents through the engine's lifecycle.

Uploaded files and integration sources feed knowledge through supported ingestion and automation paths. Engine-specific configuration, views, and model requirements follow the selected engine.

## Wiki browsing tools

When a Wiki knowledge base (`kb10`) is installed, attach the **Wiki Reader** capability (`kickside.kb10.traits:wiki_reader`) to an agent or MCP credential so it can navigate pages deterministically:

- **`ListWikiPages`** — list the wiki page hierarchy in sidebar order (Home, pinned pages, parents, and children) with heading counts, incoming/outgoing link counts, and topics. Pass `parent_page_id` to list direct children.
- **`ReadWikiPage`** — read a full page (with its `## Sections` `#slug` index) or pass `section` (slug or heading title) to fetch one section only.
- **`GetWikiLinks`** — inspect incoming backlinks, outgoing `[[Page#Section]]` links, and topics for one wiki page.

With no KB attached, discover accessible bases with `FindKnowledgeBases` first and pass the exact `kb_id`. With multiple KBs attached, always pass `kb_id`. See the [Canonical module, component, and connection handbook](../building-modules/canonical-handbook.md) for writing wiki-friendly cross-linked module docs.

See [uploads](uploads.md), [automations](automations-and-workflows.md), and [resource access](users.md).
