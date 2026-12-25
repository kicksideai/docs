// SPDX-License-Identifier: LicenseRef-KickSide-Community-1.0
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  EXTERNAL_ID_PREFIX,
  computeSyncPlan,
  loadDocsCatalog,
  syncWikiKb,
} from './sync-wiki-kb.mjs'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

async function startMockMcpServer(t, initialPages = []) {
  const calls = []
  const store = new Map(initialPages.map(p => [p.external_id, { ...p }]))

  const server = createServer((req, res) => {
    let body = ''
    req.on('data', chunk => { body += chunk })
    req.on('end', () => {
      const rpc = JSON.parse(body)
      const { name, arguments: args } = rpc.params
      calls.push({ name, args, auth: req.headers.authorization ?? null })

      if (name === 'ListWikiPages') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({
          jsonrpc: '2.0',
          id: rpc.id,
          result: {
            structuredContent: { pages: [...store.values()] },
          },
        }))
        return
      }
      if (name === 'EmbedContent') {
        store.set(args.external_id, {
          external_id: args.external_id,
          external_version: args.external_version,
          title: args.title,
          kb_id: args.kb_id,
        })
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({
          jsonrpc: '2.0',
          id: rpc.id,
          result: { structuredContent: { success: true, status: 'queued', external_id: args.external_id } },
        }))
        return
      }
      if (name === 'DeleteContent') {
        store.delete(args.external_id)
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({
          jsonrpc: '2.0',
          id: rpc.id,
          result: { structuredContent: { success: true, external_id: args.external_id } },
        }))
        return
      }
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ jsonrpc: '2.0', id: rpc.id, error: { code: -32601, message: `unknown tool ${name}` } }))
    })
  })

  await new Promise(resolveListen => server.listen(0, '127.0.0.1', resolveListen))
  t.after(() => server.close())
  const { port } = server.address()
  return { url: `http://127.0.0.1:${port}/mcp`, calls, store }
}

describe('sync-wiki-kb', () => {
  test('loadDocsCatalog reads all registered pages in navigation order with deterministic hashes', () => {
    const docs = loadDocsCatalog(REPO_ROOT)
    assert.ok(docs.length >= 52)
    assert.equal(docs[0].path, 'index.md')
    assert.ok(docs.every(d => d.external_id === `${EXTERNAL_ID_PREFIX}${d.path}`))
    assert.ok(docs.every(d => /^sha256:[0-9a-f]{64}$/.test(d.external_version)))

    const bm = loadDocsCatalog(REPO_ROOT, { section: 'building-modules' })
    assert.ok(bm.length >= 25)
    assert.ok(bm.every(d => d.section === 'building-modules'))
    assert.ok(bm.some(d => d.path === 'building-modules/canonical-handbook.md'))
  })

  test('offline --dry-run computes full create plan without network calls', async () => {
    const res = await syncWikiKb({
      rootDir: REPO_ROOT,
      section: 'building-modules',
      dryRun: true,
      offline: true,
    })
    assert.equal(res.dryRun, true)
    assert.equal(res.offline, true)
    assert.equal(res.plan.create.length, res.totalDocs)
    assert.equal(res.executed.created.length, 0)
  })

  test('idempotent live sync creates once, skips unchanged on re-run, updates changed, and prunes removed', async t => {
    const docs = loadDocsCatalog(REPO_ROOT, { section: 'reference' })
    assert.ok(docs.length >= 5)
    const staleEntry = {
      external_id: `${EXTERNAL_ID_PREFIX}reference/removed-page.md`,
      external_version: 'sha256:deadbeef',
      title: 'Removed page',
    }
    const changedEntry = {
      external_id: docs[0].external_id,
      external_version: 'sha256:outdated',
      title: docs[0].title,
    }
    const unchangedEntry = {
      external_id: docs[1].external_id,
      external_version: docs[1].external_version,
      title: docs[1].title,
    }

    const mock = await startMockMcpServer(t, [staleEntry, changedEntry, unchangedEntry])

    // 1. Dry-run against live MCP server must only call ListWikiPages (zero writes).
    const dry = await syncWikiKb({
      rootDir: REPO_ROOT,
      kbId: 'kb-wiki-1',
      mcpUrl: mock.url,
      token: 'test-token',
      section: 'reference',
      dryRun: true,
      prune: true,
    })
    assert.equal(dry.plan.create.length, docs.length - 2)
    assert.equal(dry.plan.update.length, 1)
    assert.equal(dry.plan.unchanged.length, 1)
    assert.equal(dry.plan.remove.length, 1)
    assert.equal(mock.calls.length, 1)
    assert.equal(mock.calls[0].name, 'ListWikiPages')
    assert.equal(mock.calls[0].auth, 'Bearer test-token')

    // 2. Real sync creates missing, updates changed, prunes stale.
    const applied = await syncWikiKb({
      rootDir: REPO_ROOT,
      kbId: 'kb-wiki-1',
      mcpUrl: mock.url,
      token: 'test-token',
      section: 'reference',
      dryRun: false,
      prune: true,
    })
    assert.equal(applied.executed.created.length, docs.length - 2)
    assert.equal(applied.executed.updated.length, 1)
    assert.deepEqual(applied.executed.deleted, [staleEntry.external_id])

    // 3. Re-running sync is a 100% idempotent no-op.
    const callsBefore = mock.calls.length
    const rerun = await syncWikiKb({
      rootDir: REPO_ROOT,
      kbId: 'kb-wiki-1',
      mcpUrl: mock.url,
      token: 'test-token',
      section: 'reference',
      dryRun: false,
      prune: true,
    })
    assert.equal(rerun.plan.create.length, 0)
    assert.equal(rerun.plan.update.length, 0)
    assert.equal(rerun.plan.unchanged.length, docs.length)
    assert.equal(rerun.plan.remove.length, 0)
    assert.equal(mock.calls.length, callsBefore + 1) // Only ListWikiPages
  })

  test('computeSyncPlan ignores non-kickside-docs pages during prune', () => {
    const existingByExternalId = new Map([
      ['user-manual:custom.md', { external_id: 'user-manual:custom.md', title: 'Custom' }],
      [`${EXTERNAL_ID_PREFIX}old.md`, { external_id: `${EXTERNAL_ID_PREFIX}old.md`, title: 'Old' }],
    ])
    const plan = computeSyncPlan([], { existingByExternalId, prune: true })
    assert.deepEqual(plan.remove.map(r => r.external_id), [`${EXTERNAL_ID_PREFIX}old.md`])
  })
})
