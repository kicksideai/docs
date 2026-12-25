// SPDX-License-Identifier: LicenseRef-KickSide-Community-1.0
// Validates kicksideai/docs catalog integrity, README metadata, [[Wiki]] cross-links,
// relative Markdown/asset links, zero-Python policy, and optional parity against
// kicksideai/kickside's embedded app/src/app/docs/kickside-development/ wiki.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, extname, join, posix, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const MIN_README_CHARS = 80
const ROOT_EXCLUDED_MARKDOWN = new Set([
  'README.md',
  'AGENTS.md',
  'CONTRIBUTING.md',
  'CHANGELOG.md',
])
const SKIP_DIRS = new Set(['.git', '.wippy', 'node_modules', '.codex'])
const DEV_STUB_PATTERNS = [
  { label: 'delegates to package README', re: /See the package README\b/i },
  { label: 'internal source-tree heading', re: /^#\s+.+\bsource\s*$/im },
]
const FORBIDDEN_LEGACY_PATTERNS = [
  { label: 'legacy dashboards-plugin package', re: /\bkickside\/dashboards-plugin\b/ },
  { label: 'legacy dashboards_plugin namespace', re: /\bkickside\.dashboards_plugin\b/ },
  { label: 'legacy wippy/dashboards package', re: /\bwippy\/dashboards\b/ },
  { label: 'legacy spiralscout/storage package', re: /\bspiralscout\/storage\b/ },
]

// Chapters in kickside/app/src/app/docs/kickside-development/ that intentionally
// remain internal-only application notes rather than public Module Wikipedia pages.
const INTERNAL_ONLY_APP_DOCS = new Set([
  '11-design-gaps.md',
  'index-by-module.md',
  'index-by-task.md',
])

const APP_TO_DOCS_MAP = new Map([
  ['developer-handbook.md', 'building-modules/index.md'],
  ['07-frontend-and-web-components.md', 'building-modules/frontend.md'],
  ['glossary.md', 'reference/glossary.md'],
  ['0001-registry-document-catalog.md', 'reference/documentation-catalog.md'],
])

function unquoteYaml(raw) {
  const s = raw.trim()
  if ((s.startsWith("'") && s.endsWith("'")) || (s.startsWith('"') && s.endsWith('"'))) {
    return s.slice(1, -1).replace(/''/g, "'").replace(/\\"/g, '"')
  }
  return s
}

function stripInlineComment(value) {
  const trimmed = value.trim()
  if (trimmed.startsWith("'") || trimmed.startsWith('"')) return trimmed
  const hash = trimmed.indexOf(' #')
  return hash >= 0 ? trimmed.slice(0, hash).trim() : trimmed
}

/**
 * Focused, zero-dependency parser for kicksideai/docs/_index.yaml.
 * Extracts namespace, ns.definition, wippy.documentation.page entries, and navigation items.
 */
export function parseDocsIndex(yamlText) {
  const lines = String(yamlText ?? '').replace(/\r\n/g, '\n').split('\n')
  let namespace = ''
  let definition = null
  const pages = []
  const navigation = []
  let hasNavigation = false

  // Split top-level entries under `entries:` (2-space indented `- name: ...` or 0-space `- name: ...`)
  const entryBlocks = []
  let inEntries = false
  let entryIndent = null
  let current = null

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    if (!inEntries) {
      const nsMatch = line.match(/^namespace:\s*(.+)$/)
      if (nsMatch) namespace = unquoteYaml(stripInlineComment(nsMatch[1]))
      if (/^entries:\s*$/.test(line)) inEntries = true
      continue
    }
    if (line.trim() === '' || line.trimStart().startsWith('#')) {
      if (current) current.lines.push(line)
      continue
    }
    const itemMatch = line.match(/^(\s*)-\s+(.+)$/)
    if (itemMatch && (entryIndent === null || itemMatch[1].length === entryIndent)) {
      if (entryIndent === null) entryIndent = itemMatch[1].length
      current = { startLine: i + 1, indent: entryIndent, lines: [line] }
      entryBlocks.push(current)
    } else if (current) {
      current.lines.push(line)
    }
  }

  for (const block of entryBlocks) {
    const baseIndent = block.indent
    let name = ''
    let kind = ''
    let readme = ''
    let metaType = ''
    const data = {}
    let section = null
    let sectionIndent = -1
    let inNavItems = false
    const navItems = []

    for (const rawLine of block.lines) {
      const trimmed = rawLine.trim()
      if (!trimmed || trimmed.startsWith('#')) continue
      const indent = rawLine.match(/^(\s*)/)[1].length
      const normalized = indent === baseIndent && trimmed.startsWith('- ')
        ? ' '.repeat(baseIndent + 2) + trimmed.slice(2)
        : rawLine
      const effIndent = normalized.match(/^(\s*)/)[1].length
      const content = normalized.trim()

      if (effIndent === baseIndent + 2) {
        section = null
        sectionIndent = -1
        inNavItems = false
        const kv = content.match(/^([A-Za-z0-9_.-]+):\s*(.*)$/)
        if (!kv) continue
        const [, key, rest] = kv
        const val = unquoteYaml(stripInlineComment(rest))
        if (key === 'name') name = val
        else if (key === 'kind') kind = val
        else if (key === 'readme') readme = val
        else if (key === 'meta' || key === 'data') {
          section = key
          sectionIndent = effIndent
        }
        continue
      }

      if (section === 'meta' && effIndent > sectionIndent) {
        const kv = content.match(/^([A-Za-z0-9_.-]+):\s*(.*)$/)
        if (kv && kv[1] === 'type') metaType = unquoteYaml(stripInlineComment(kv[2]))
        continue
      }

      if (section === 'data' && effIndent > sectionIndent) {
        if (content === 'items:') {
          inNavItems = true
          continue
        }
        if (inNavItems) {
          const docMatch = content.match(/^(?:-\s+)?document:\s*(.+)$/)
          if (docMatch) {
            navItems.push(unquoteYaml(stripInlineComment(docMatch[1])))
          }
          continue
        }
        const kv = content.match(/^([A-Za-z0-9_.-]+):\s*(.*)$/)
        if (kv) {
          data[kv[1]] = unquoteYaml(stripInlineComment(kv[2]))
        }
      }
    }

    if (kind === 'ns.definition') {
      definition = { name, kind, readme, line: block.startLine }
    } else if (kind === 'registry.entry' && metaType === 'wippy.documentation.page') {
      pages.push({
        id: `${namespace}:${name}`,
        name,
        path: data.path ?? '',
        title: data.title ?? '',
        document_kind: data.document_kind ?? '',
        status: data.status ?? '',
        content: data.content ?? '',
        line: block.startLine,
      })
    } else if (kind === 'registry.entry' && metaType === 'wippy.documentation.navigation') {
      hasNavigation = true
      navigation.push(...navItems)
    }
  }

  return { namespace, definition, pages, hasNavigation, navigation }
}

export function parseWippyExclude(yamlText) {
  const lines = String(yamlText ?? '').replace(/\r\n/g, '\n').split('\n')
  const excludes = []
  let inExclude = false
  for (const line of lines) {
    if (!inExclude) {
      if (/^exclude:\s*$/.test(line.trim())) inExclude = true
      continue
    }
    if (!line.trim() || line.trimStart().startsWith('#')) continue
    if (!/^\s/.test(line)) break
    const m = line.match(/^\s*-\s+(.+)$/)
    if (m) excludes.push(unquoteYaml(stripInlineComment(m[1])))
  }
  return excludes
}

export function stripCodeFromMarkdown(markdown) {
  // Remove fenced code blocks (``` or ~~~) first, then inline backtick spans.
  const withoutFences = String(markdown ?? '')
    .replace(/^```[\s\S]*?^```[ \t]*$/gm, '')
    .replace(/^~~~[\s\S]*?^~~~[ \t]*$/gm, '')
  return withoutFences.replace(/`[^`\n]+`/g, '')
}

export function extractHeadings(markdown) {
  const clean = stripCodeFromMarkdown(markdown)
  const headings = []
  for (const m of clean.matchAll(/^(#{1,6})\s+(.+?)\s*$/gm)) {
    headings.push({ level: m[1].length, text: m[2].replace(/\s+#+\s*$/, '').trim() })
  }
  return headings
}

export function extractWikiLinks(markdown) {
  const clean = stripCodeFromMarkdown(markdown)
  const links = []
  for (const m of clean.matchAll(/\[\[([^\]]+)\]\]/g)) {
    const raw = m[1].trim()
    const [targetPart] = raw.split('|')
    const hashIdx = targetPart.indexOf('#')
    const page = (hashIdx >= 0 ? targetPart.slice(0, hashIdx) : targetPart).trim()
    const section = (hashIdx >= 0 ? targetPart.slice(hashIdx + 1) : '').trim()
    links.push({ raw, page, section })
  }
  return links
}

export function extractRelativeLinks(markdown) {
  const clean = stripCodeFromMarkdown(markdown)
  const links = []
  for (const m of clean.matchAll(/!?\[[^\]]*\]\(([^)]+)\)/g)) {
    const rawHref = m[1].trim().split(/\s+/)[0]
    if (!rawHref) continue
    if (/^(?:https?:|mailto:|tel:|data:|#)/i.test(rawHref)) continue
    const [pathOnly] = rawHref.split('#')
    const [cleanPath] = pathOnly.split('?')
    if (cleanPath) links.push({ raw: rawHref, path: cleanPath })
  }
  return links
}

function walkRepoFiles(rootDir, relPrefix = '') {
  const full = relPrefix ? join(rootDir, relPrefix) : rootDir
  if (!existsSync(full)) return []
  const out = []
  for (const entry of readdirSync(full, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue
    const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) out.push(...walkRepoFiles(rootDir, rel))
    else out.push(rel)
  }
  return out.sort()
}

export function validateDocsRepo(rootDir) {
  const findings = []
  const allFiles = walkRepoFiles(rootDir)
  const fileSet = new Set(allFiles)

  // 1. Zero Python (.py) policy
  const pyFiles = allFiles.filter(f => f.endsWith('.py'))
  for (const f of pyFiles) {
    findings.push(`zero-python policy violated: ${f}`)
  }

  // 2. wippy.yaml exclude rules
  const wippyPath = join(rootDir, 'wippy.yaml')
  if (!existsSync(wippyPath)) {
    findings.push('missing wippy.yaml at repository root')
  } else {
    const excludes = new Set(parseWippyExclude(readFileSync(wippyPath, 'utf8')))
    if (!excludes.has('module/test/**')) {
      findings.push('wippy.yaml exclude must include "module/test/**"')
    }
    if (existsSync(join(rootDir, 'scripts')) && !excludes.has('scripts/**')) {
      findings.push('wippy.yaml exclude must include "scripts/**" when scripts/ is present')
    }
  }

  // 3. _index.yaml parsing
  const indexPath = join(rootDir, '_index.yaml')
  if (!existsSync(indexPath)) {
    findings.push('missing _index.yaml at repository root')
    return { ok: false, findings, stats: { pages: 0, wikiLinks: 0, relativeLinks: 0 } }
  }
  const parsed = parseDocsIndex(readFileSync(indexPath, 'utf8'))

  // 4. ns.definition & README.md check
  if (!parsed.definition) {
    findings.push('_index.yaml is missing ns.definition entry')
  } else if (parsed.definition.readme !== 'file://README.md') {
    findings.push(`_index.yaml ns.definition readme is "${parsed.definition.readme}", expected "file://README.md"`)
  }
  const readmePath = join(rootDir, 'README.md')
  if (!existsSync(readmePath)) {
    findings.push('README.md is missing at repository root')
  } else {
    const readme = readFileSync(readmePath, 'utf8')
    const stripped = readme.replace(/^(?:\s*<!--[\s\S]*?-->\s*)+/, '').trim()
    if (stripped.length < MIN_README_CHARS) {
      findings.push(`README.md is too short (${stripped.length} chars, minimum ${MIN_README_CHARS})`)
    }
    if (!/^#{1,3}\s+\S/m.test(stripped)) {
      findings.push('README.md must include a markdown heading')
    }
    for (const { label, re } of DEV_STUB_PATTERNS) {
      if (re.test(readme)) {
        findings.push(`README.md appears to be internal dev stub (${label})`)
      }
    }
  }

  // 5. Documentation pages validation
  const seenIds = new Set()
  const seenPaths = new Set()
  const pageByPath = new Map()
  const titleToPath = new Map()
  const headingsByPath = new Map()
  const contentsByPath = new Map()

  for (const page of parsed.pages) {
    if (seenIds.has(page.id)) findings.push(`duplicate documentation page id: ${page.id}`)
    seenIds.add(page.id)

    if (!page.path || !page.path.endsWith('.md')) {
      findings.push(`${page.id}: invalid path "${page.path}"`)
      continue
    }
    if (seenPaths.has(page.path)) findings.push(`duplicate documentation page path: ${page.path}`)
    seenPaths.add(page.path)

    const expectedId = `${parsed.namespace}:pages.${page.path.replace(/\.md$/, '').replaceAll('/', '.')}`
    if (page.id !== expectedId) {
      findings.push(`${page.id}: expected canonical id "${expectedId}" for path "${page.path}"`)
    }
    if (page.content !== `file://${page.path}`) {
      findings.push(`${page.id}: content "${page.content}" must be "file://${page.path}"`)
    }
    if (page.document_kind !== 'guide') {
      findings.push(`${page.id}: document_kind is "${page.document_kind}", expected "guide"`)
    }
    if (page.status !== 'stable') {
      findings.push(`${page.id}: status is "${page.status}", expected "stable"`)
    }

    const fullPath = join(rootDir, page.path)
    if (!existsSync(fullPath)) {
      findings.push(`${page.id}: missing Markdown file "${page.path}"`)
      continue
    }
    const content = readFileSync(fullPath, 'utf8')
    contentsByPath.set(page.path, content)
    pageByPath.set(page.path, page)

    const headings = extractHeadings(content)
    const h1 = headings.find(h => h.level === 1)?.text
    if (!h1) {
      findings.push(`${page.path}: missing H1 ("# Title") heading`)
    } else if (h1 !== page.title) {
      findings.push(`${page.path}: H1 "${h1}" does not match _index.yaml title "${page.title}"`)
    }
    if (h1) titleToPath.set(h1.toLowerCase(), page.path)
    headingsByPath.set(page.path, new Set(headings.map(h => h.text.toLowerCase())))

    for (const { label, re } of FORBIDDEN_LEGACY_PATTERNS) {
      if (re.test(content)) {
        findings.push(`${page.path}: contains forbidden legacy reference (${label})`)
      }
    }
  }

  // 6. Orphaned .md files check
  for (const rel of allFiles) {
    if (extname(rel) !== '.md') continue
    if (ROOT_EXCLUDED_MARKDOWN.has(rel)) continue
    if (rel.startsWith('module/')) continue
    if (!pageByPath.has(rel)) {
      findings.push(`orphaned Markdown file not registered in _index.yaml: ${rel}`)
    }
  }

  // 7. Navigation parity check
  if (!parsed.hasNavigation) {
    findings.push('_index.yaml is missing wippy.documentation.navigation entry')
  } else {
    const navSeen = new Set()
    for (const id of parsed.navigation) {
      if (!seenIds.has(id)) {
        findings.push(`navigation references unknown page id: ${id}`)
      }
      if (navSeen.has(id)) {
        findings.push(`navigation references duplicate page id: ${id}`)
      }
      navSeen.add(id)
    }
    for (const id of seenIds) {
      if (!navSeen.has(id)) {
        findings.push(`registered page missing from navigation: ${id}`)
      }
    }
  }

  // 8. [[Wiki]] links and relative Markdown links
  let wikiLinksCount = 0
  let relativeLinksCount = 0
  for (const [pagePath, content] of contentsByPath.entries()) {
    for (const wl of extractWikiLinks(content)) {
      wikiLinksCount += 1
      if (!wl.page) {
        if (!headingsByPath.get(pagePath)?.has(wl.section.toLowerCase())) {
          findings.push(`${pagePath}: broken self [[Wiki]] link "[[${wl.raw}]]"`)
        }
        continue
      }
      const targetPath = titleToPath.get(wl.page.toLowerCase())
      if (!targetPath) {
        findings.push(`${pagePath}: broken [[Wiki]] link "[[${wl.raw}]]" (no page with H1 "${wl.page}")`)
      } else if (wl.section && !headingsByPath.get(targetPath)?.has(wl.section.toLowerCase())) {
        findings.push(`${pagePath}: broken [[Wiki]] section link "[[${wl.raw}]]" (heading "${wl.section}" not found in ${targetPath})`)
      }
    }
    const baseDir = dirname(pagePath) === '.' ? '' : dirname(pagePath)
    for (const rl of extractRelativeLinks(content)) {
      relativeLinksCount += 1
      const resolved = posix.normalize(baseDir ? posix.join(baseDir, rl.path) : rl.path)
      if (resolved.startsWith('..') || !fileSet.has(resolved)) {
        findings.push(`${pagePath}: broken relative link "${rl.raw}" (resolved: "${resolved}")`)
      }
    }
  }

  if (existsSync(readmePath)) {
    const readme = readFileSync(readmePath, 'utf8')
    for (const rl of extractRelativeLinks(readme)) {
      relativeLinksCount += 1
      const resolved = posix.normalize(rl.path)
      if (resolved.startsWith('..') || !fileSet.has(resolved)) {
        findings.push(`README.md: broken relative link "${rl.raw}" (resolved: "${resolved}")`)
      }
    }
  }

  return {
    ok: findings.length === 0,
    findings,
    stats: {
      pages: parsed.pages.length,
      navigation: parsed.navigation.length,
      wikiLinks: wikiLinksCount,
      relativeLinks: relativeLinksCount,
    },
  }
}

/**
 * Checks parity between kicksideai/docs and kicksideai/kickside's embedded
 * app/src/app/docs/ directory (module folder vs application wiki).
 */
export function checkAppDocsParity(docsRoot, appDocsDir) {
  const findings = []
  const devDir = join(appDocsDir, 'kickside-development')
  if (!existsSync(devDir)) {
    return { ok: false, findings: [`missing kickside-development directory at ${devDir}`], matched: 0 }
  }

  const docsIndex = parseDocsIndex(readFileSync(join(docsRoot, '_index.yaml'), 'utf8'))
  const registeredPaths = new Set(docsIndex.pages.map(p => p.path))
  const appFiles = walkRepoFiles(appDocsDir).filter(f => f.endsWith('.md'))
  let matched = 0

  for (const rel of appFiles) {
    const full = join(appDocsDir, rel)
    const content = readFileSync(full, 'utf8')
    for (const { label, re } of FORBIDDEN_LEGACY_PATTERNS) {
      if (re.test(content)) {
        findings.push(`app/docs/${rel}: contains forbidden legacy reference (${label})`)
      }
    }
    if (rel.startsWith('kickside-development/frontend/')) continue
    const base = posix.basename(rel)
    if (INTERNAL_ONLY_APP_DOCS.has(base)) continue

    let expected = APP_TO_DOCS_MAP.get(base)
    if (!expected) {
      const slug = /^\d{2}-/.test(base) ? base.slice(3) : base
      expected = `building-modules/${slug}`
    }
    if (!registeredPaths.has(expected)) {
      findings.push(`app/docs/${rel}: no corresponding registered page "${expected}" in kicksideai/docs/_index.yaml`)
    } else {
      matched += 1
    }
  }

  if (!registeredPaths.has('building-modules/canonical-handbook.md')) {
    findings.push('kicksideai/docs is missing building-modules/canonical-handbook.md')
  }

  return { ok: findings.length === 0, findings, matched }
}

function parseCliArgs(argv) {
  const opts = { root: resolve(dirname(fileURLToPath(import.meta.url)), '..'), appDocs: null }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--root' && argv[i + 1]) opts.root = resolve(argv[++i])
    else if (arg === '--kickside-app-docs' && argv[i + 1]) opts.appDocs = resolve(argv[++i])
    else if (arg === '--help' || arg === '-h') opts.help = true
  }
  return opts
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opts = parseCliArgs(process.argv.slice(2))
  if (opts.help) {
    console.log('Usage: node scripts/validate-docs.mjs [--root <docs-dir>] [--kickside-app-docs <kickside/app/src/app/docs>]')
    process.exit(0)
  }

  const result = validateDocsRepo(opts.root)
  let ok = result.ok
  const allFindings = [...result.findings]

  let parity = null
  if (opts.appDocs) {
    parity = checkAppDocsParity(opts.root, opts.appDocs)
    if (!parity.ok) ok = false
    allFindings.push(...parity.findings)
  }

  if (!ok) {
    for (const f of allFindings) console.error(`ERROR: ${f}`)
    process.exit(1)
  }

  const paritySuffix = parity ? `, app-wiki parity=${parity.matched} mapped chapters` : ''
  console.log(
    `Docs validation passed (${result.stats.pages} pages, ${result.stats.navigation} nav entries, ` +
    `${result.stats.wikiLinks} [[Wiki]] links, ${result.stats.relativeLinks} relative links${paritySuffix}).`
  )
}
