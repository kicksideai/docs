// SPDX-License-Identifier: LicenseRef-KickSide-Community-1.0
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  checkAppDocsParity,
  extractWikiLinks,
  validateDocsRepo,
} from './validate-docs.mjs'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function makeFixture(t, files) {
  const dir = mkdtempSync(join(tmpdir(), 'kickside-docs-validate-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const [rel, content] of Object.entries(files)) {
    const full = join(dir, rel)
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, content, 'utf8')
  }
  return dir
}

function baseFixture() {
  return {
    'wippy.yaml': [
      'organization: kickside',
      'module: docs',
      'exclude:',
      '  - "module/test/**"',
      '  - "scripts/**"',
      '',
    ].join('\n'),
    'README.md': '# KickSide docs\n\nUser-facing product documentation and module authoring reference for KickSide.\n\nSee [Home](index.md).\n',
    'index.md': '# Home\n\nWelcome. Read [[Guide]] or [Guide](building-modules/guide.md).\n\nInline example `[[Page#Section]]` is ignored.\n',
    'building-modules/guide.md': '# Guide\n\n## Details\n\nBack to [[Home]] and [[Guide#Details|the details]].\n',
    '_index.yaml': [
      "version: '1.0'",
      'namespace: kickside.docs',
      'entries:',
      '  - name: definition',
      '    kind: ns.definition',
      '    readme: file://README.md',
      '  - name: pages.index',
      '    kind: registry.entry',
      '    meta:',
      '      type: wippy.documentation.page',
      '    data:',
      '      path: index.md',
      '      title: Home',
      '      document_kind: guide',
      '      status: stable',
      '      content: file://index.md',
      '  - name: pages.building-modules.guide',
      '    kind: registry.entry',
      '    meta:',
      '      type: wippy.documentation.page',
      '    data:',
      '      path: building-modules/guide.md',
      '      title: Guide',
      '      document_kind: guide',
      '      status: stable',
      '      content: file://building-modules/guide.md',
      '  - name: navigation',
      '    kind: registry.entry',
      '    meta:',
      '      type: wippy.documentation.navigation',
      '    data:',
      '      items:',
      '        - title: Home',
      '          document: kickside.docs:pages.index',
      '        - title: Building modules',
      '          items:',
      '            - title: Guide',
      '              document: kickside.docs:pages.building-modules.guide',
      '',
    ].join('\n'),
  }
}

describe('validate-docs', () => {
  test('current kicksideai/docs repository passes with zero findings', () => {
    const res = validateDocsRepo(REPO_ROOT)
    assert.deepEqual(res.findings, [])
    assert.equal(res.ok, true)
    assert.ok(res.stats.pages >= 52)
    assert.equal(res.stats.pages, res.stats.navigation)
  })

  test('ignores [[Wiki]] examples inside inline code and fenced code blocks', () => {
    const md = [
      '# Example',
      'Inline `[[Page#Section]]` should not count.',
      '```markdown',
      '[[Fenced#Heading]]',
      '```',
      'Real link: [[Target#Real Heading|alias]].',
    ].join('\n')
    const links = extractWikiLinks(md)
    assert.deepEqual(links, [{ raw: 'Target#Real Heading|alias', page: 'Target', section: 'Real Heading' }])
  })

  test('passes on valid minimal fixture', t => {
    const dir = makeFixture(t, baseFixture())
    const res = validateDocsRepo(dir)
    assert.deepEqual(res.findings, [])
    assert.equal(res.ok, true)
  })

  test('rejects broken [[Wiki]] page and section links', t => {
    const files = baseFixture()
    files['index.md'] += '\nBroken [[Missing Page]] and [[Guide#Missing Section]].\n'
    const dir = makeFixture(t, files)
    const res = validateDocsRepo(dir)
    assert.equal(res.ok, false)
    assert.ok(res.findings.some(f => f.includes('Missing Page')))
    assert.ok(res.findings.some(f => f.includes('Missing Section')))
  })

  test('rejects broken relative markdown links', t => {
    const files = baseFixture()
    files['index.md'] += '\nSee [nope](building-modules/does-not-exist.md).\n'
    const dir = makeFixture(t, files)
    const res = validateDocsRepo(dir)
    assert.equal(res.ok, false)
    assert.ok(res.findings.some(f => f.includes('does-not-exist.md')))
  })

  test('rejects orphaned markdown files', t => {
    const files = baseFixture()
    files['building-modules/orphan.md'] = '# Orphan\n\nNot registered.\n'
    const dir = makeFixture(t, files)
    const res = validateDocsRepo(dir)
    assert.equal(res.ok, false)
    assert.ok(res.findings.some(f => f.includes('orphaned Markdown file') && f.includes('orphan.md')))
  })

  test('rejects H1 mismatch against _index.yaml title', t => {
    const files = baseFixture()
    files['building-modules/guide.md'] = '# Different Title\n\nBody.\n'
    const dir = makeFixture(t, files)
    const res = validateDocsRepo(dir)
    assert.equal(res.ok, false)
    assert.ok(res.findings.some(f => f.includes('does not match _index.yaml title')))
  })

  test('rejects navigation missing a registered page or referencing an unknown page', t => {
    const files = baseFixture()
    files['_index.yaml'] = files['_index.yaml'].replace(
      'document: kickside.docs:pages.building-modules.guide',
      'document: kickside.docs:pages.building-modules.ghost',
    )
    const dir = makeFixture(t, files)
    const res = validateDocsRepo(dir)
    assert.equal(res.ok, false)
    assert.ok(res.findings.some(f => f.includes('unknown page id')))
    assert.ok(res.findings.some(f => f.includes('missing from navigation')))
  })

  test('rejects .py files under zero-python policy', t => {
    const files = baseFixture()
    files['scripts/helper.py'] = 'print("nope")\n'
    const dir = makeFixture(t, files)
    const res = validateDocsRepo(dir)
    assert.equal(res.ok, false)
    assert.ok(res.findings.some(f => f.includes('zero-python policy')))
  })

  test('checkAppDocsParity detects legacy dashboards-plugin references and unmapped chapters', t => {
    const appDocs = makeFixture(t, {
      'kickside-development/00-canonical-model.md': '# Canonical\n\nUse `kickside/dashboards-plugin`.\n',
      'kickside-development/99-unmapped-chapter.md': '# Unmapped\n\nMissing in docs repo.\n',
    })
    const res = checkAppDocsParity(REPO_ROOT, appDocs)
    assert.equal(res.ok, false)
    assert.ok(res.findings.some(f => f.includes('legacy dashboards-plugin')))
    assert.ok(res.findings.some(f => f.includes('99-unmapped-chapter.md')))
  })
})
