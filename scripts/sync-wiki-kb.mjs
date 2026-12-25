// SPDX-License-Identifier: LicenseRef-KickSide-Community-1.0
// Idempotently syncs kicksideai/docs pages (in _index.yaml navigation order) into
// a live KickSide kb10 Wiki knowledge base via MCP JSON-RPC tools:
//   - ListWikiPages  (inspect existing wiki pages)
//   - EmbedContent   (create/update pages keyed by deterministic external_id + SHA-256 external_version)
//   - DeleteContent  (optional --prune for removed kickside-docs:* pages)
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseDocsIndex } from './validate-docs.mjs'

export const EXTERNAL_ID_PREFIX = 'kickside-docs:'

export function hashContent(content) {
  return 'sha256:' + createHash('sha256').update(String(content ?? ''), 'utf8').digest('hex')
}

export function sectionOf(pagePath) {
  const slash = pagePath.indexOf('/')
  return slash >= 0 ? pagePath.slice(0, slash) : ''
}

export function loadDocsCatalog(rootDir, { section = null } = {}) {
  const index = parseDocsIndex(readFileSync(join(rootDir, '_index.yaml'), 'utf8'))
  const byId = new Map(index.pages.map(p => [p.id, p]))
  const orderedIds = index.navigation.length > 0 ? index.navigation : index.pages.map(p => p.id)

  const docs = []
  let order = 0
  for (const id of orderedIds) {
    const page = byId.get(id)
    if (!page) continue
    const sec = sectionOf(page.path)
    if (section && sec !== section) continue
    const content = readFileSync(join(rootDir, page.path), 'utf8')
    order += 1
    docs.push({
      id: page.id,
      path: page.path,
      title: page.title,
      section: sec,
      nav_order: order,
      external_id: `${EXTERNAL_ID_PREFIX}${page.path}`,
      external_version: hashContent(content),
      content,
    })
  }
  return docs
}

/**
 * Parses existing synced pages from a ListWikiPages MCP tool response.
 * Supports both structured JSON objects and markdown summaries returned by kb10.
 */
export function parseExistingPages(mcpResult) {
  const existingByExternalId = new Map()
  const existingByTitle = new Map()

  const structured = mcpResult?.structuredContent ?? mcpResult
  const list = Array.isArray(structured?.pages)
    ? structured.pages
    : Array.isArray(structured)
      ? structured
      : null

  if (list) {
    for (const row of list) {
      if (!row || typeof row !== 'object') continue
      if (typeof row.external_id === 'string' && row.external_id) {
        existingByExternalId.set(row.external_id, {
          external_id: row.external_id,
          external_version: row.external_version ?? null,
          title: row.title ?? '',
          page_id: row.page_id ?? row.id ?? null,
        })
      }
      if (typeof row.title === 'string' && row.title) {
        existingByTitle.set(row.title.toLowerCase(), {
          title: row.title,
          page_id: row.page_id ?? row.id ?? null,
          external_id: row.external_id ?? null,
          external_version: row.external_version ?? null,
        })
      }
    }
    return { existingByExternalId, existingByTitle }
  }

  // Fallback: extract text content from standard MCP content array
  const text = Array.isArray(mcpResult?.content)
    ? mcpResult.content.filter(c => c?.type === 'text').map(c => c.text).join('\n')
    : typeof mcpResult === 'string'
      ? mcpResult
      : ''

  for (const line of text.split('\n')) {
    // Matches kb10 ListWikiPages lines such as `- <uuid> · <title>` or `- [<title>] (<uuid>)`
    const dotMatch = line.match(/^\s*[-*]\s+([0-9a-f-]{36})\s+[·|—-]\s+(.+?)(?:\s+\(|$)/i)
    if (dotMatch) {
      const title = dotMatch[2].trim()
      existingByTitle.set(title.toLowerCase(), {
        title,
        page_id: dotMatch[1],
        external_id: null,
        external_version: null,
      })
    }
  }
  return { existingByExternalId, existingByTitle }
}

export function computeSyncPlan(docs, { existingByExternalId = new Map(), existingByTitle = new Map(), prune = false } = {}) {
  const create = []
  const update = []
  const unchanged = []
  const remove = []
  const wantedExternalIds = new Set(docs.map(d => d.external_id))

  for (const doc of docs) {
    const prev = existingByExternalId.get(doc.external_id) ?? existingByTitle.get(doc.title.toLowerCase())
    if (!prev) {
      create.push(doc)
    } else if (prev.external_version && prev.external_version === doc.external_version) {
      unchanged.push(doc)
    } else {
      update.push(doc)
    }
  }

  if (prune) {
    for (const [extId, prev] of existingByExternalId.entries()) {
      if (extId.startsWith(EXTERNAL_ID_PREFIX) && !wantedExternalIds.has(extId)) {
        remove.push(prev)
      }
    }
  }

  return { create, update, unchanged, remove }
}

export async function callMcpTool({ mcpUrl, token, toolName, args, fetchImpl = fetch, requestId = 1 }) {
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  }
  if (token) headers.Authorization = `Bearer ${token}`

  const res = await fetchImpl(mcpUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: requestId,
      method: 'tools/call',
      params: { name: toolName, arguments: args },
    }),
  })

  if (!res.ok) {
    const body = await res.text()
    throw new Error(`MCP ${toolName} HTTP ${res.status}: ${body.slice(0, 300)}`)
  }
  const payload = await res.json()
  if (payload?.error) {
    throw new Error(`MCP ${toolName} RPC error ${payload.error.code ?? ''}: ${payload.error.message ?? JSON.stringify(payload.error)}`)
  }
  if (payload?.result?.isError) {
    const msg = payload.result?.content?.map(c => c.text).join(' ') || 'tool returned isError=true'
    throw new Error(`MCP ${toolName} tool error: ${msg}`)
  }
  return payload.result
}

export async function syncWikiKb({
  rootDir,
  kbId,
  mcpUrl = null,
  token = null,
  section = null,
  dryRun = false,
  offline = false,
  prune = false,
  fetchImpl = fetch,
}) {
  const docs = loadDocsCatalog(rootDir, { section })
  let existing = { existingByExternalId: new Map(), existingByTitle: new Map() }
  let reqId = 1

  if (!(dryRun && offline)) {
    if (!mcpUrl) throw new Error('missing --mcp-url (or KICKSIDE_MCP_URL); pass --dry-run --offline to preview locally')
    if (!kbId) throw new Error('missing --kb-id (or KICKSIDE_WIKI_KB_ID)')
    const listed = await callMcpTool({
      mcpUrl,
      token,
      toolName: 'ListWikiPages',
      args: { kb_id: kbId },
      fetchImpl,
      requestId: reqId++,
    })
    existing = parseExistingPages(listed)
  }

  const plan = computeSyncPlan(docs, { ...existing, prune })
  const executed = { created: [], updated: [], deleted: [] }

  if (!dryRun) {
    for (const [bucket, target] of [[plan.create, executed.created], [plan.update, executed.updated]]) {
      for (const doc of bucket) {
        await callMcpTool({
          mcpUrl,
          token,
          toolName: 'EmbedContent',
          args: {
            kb_id: kbId,
            title: doc.title,
            content: doc.content,
            content_type: 'text/markdown',
            external_id: doc.external_id,
            external_version: doc.external_version,
            metadata: {
              source_repo: 'kicksideai/docs',
              path: doc.path,
              section: doc.section,
              nav_order: doc.nav_order,
              document_id: doc.id,
            },
            source_ref: {
              kind: 'git_doc',
              repo: 'kicksideai/docs',
              path: doc.path,
            },
          },
          fetchImpl,
          requestId: reqId++,
        })
        target.push(doc.path)
      }
    }

    for (const stale of plan.remove) {
      await callMcpTool({
        mcpUrl,
        token,
        toolName: 'DeleteContent',
        args: {
          kb_id: kbId,
          external_id: stale.external_id,
        },
        fetchImpl,
        requestId: reqId++,
      })
      executed.deleted.push(stale.external_id)
    }
  }

  return {
    dryRun,
    offline: dryRun && offline,
    kbId: kbId ?? null,
    totalDocs: docs.length,
    plan: {
      create: plan.create.map(d => ({ path: d.path, title: d.title, external_id: d.external_id, external_version: d.external_version })),
      update: plan.update.map(d => ({ path: d.path, title: d.title, external_id: d.external_id, external_version: d.external_version })),
      unchanged: plan.unchanged.map(d => ({ path: d.path, title: d.title, external_id: d.external_id })),
      remove: plan.remove.map(d => ({ external_id: d.external_id, title: d.title })),
    },
    executed,
  }
}

function parseCliArgs(argv) {
  const opts = {
    rootDir: resolve(dirname(fileURLToPath(import.meta.url)), '..'),
    mcpUrl: process.env.KICKSIDE_MCP_URL || null,
    token: process.env.KICKSIDE_MCP_TOKEN || null,
    kbId: process.env.KICKSIDE_WIKI_KB_ID || null,
    section: null,
    dryRun: false,
    offline: false,
    prune: false,
    json: false,
    help: false,
  }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--root' && argv[i + 1]) opts.rootDir = resolve(argv[++i])
    else if (arg === '--mcp-url' && argv[i + 1]) opts.mcpUrl = argv[++i]
    else if (arg === '--token' && argv[i + 1]) opts.token = argv[++i]
    else if (arg === '--kb-id' && argv[i + 1]) opts.kbId = argv[++i]
    else if (arg === '--section' && argv[i + 1]) opts.section = argv[++i]
    else if (arg === '--dry-run') opts.dryRun = true
    else if (arg === '--offline') opts.offline = true
    else if (arg === '--prune') opts.prune = true
    else if (arg === '--json') opts.json = true
    else if (arg === '--help' || arg === '-h') opts.help = true
    else throw new Error(`unknown argument: ${arg}`)
  }
  return opts
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const opts = parseCliArgs(process.argv.slice(2))
    if (opts.help) {
      console.log([
        'Usage: node scripts/sync-wiki-kb.mjs [options]',
        '',
        'Options:',
        '  --mcp-url <url>     KickSide MCP endpoint URL (or KICKSIDE_MCP_URL)',
        '  --token <token>     Bearer token for MCP endpoint (or KICKSIDE_MCP_TOKEN)',
        '  --kb-id <uuid>      Target kb10 Wiki KB component ID (or KICKSIDE_WIKI_KB_ID)',
        '  --section <name>    Optional section filter (e.g. building-modules)',
        '  --dry-run           Compute and display sync plan without mutating the KB',
        '  --offline           With --dry-run, skip ListWikiPages network call',
        '  --prune             Delete stale kickside-docs:* entries removed from _index.yaml',
        '  --json              Output machine-readable JSON summary',
        '  --root <dir>        Override docs repository root directory',
      ].join('\n'))
      process.exit(0)
    }

    const summary = await syncWikiKb(opts)
    if (opts.json) {
      console.log(JSON.stringify(summary, null, 2))
    } else {
      const mode = summary.dryRun ? (summary.offline ? 'DRY-RUN (offline)' : 'DRY-RUN') : 'APPLIED'
      console.log(
        `[${mode}] kb10 Wiki sync: ${summary.totalDocs} docs ` +
        `(create=${summary.plan.create.length}, update=${summary.plan.update.length}, ` +
        `unchanged=${summary.plan.unchanged.length}, remove=${summary.plan.remove.length})`
      )
    }
  } catch (err) {
    console.error(`ERROR: ${err instanceof Error ? err.message : String(err)}`)
    process.exit(1)
  }
}
