import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, normalize, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repositoryRoot = fileURLToPath(new URL('../', import.meta.url))
const packageRoot = join(repositoryRoot, 'packages', 'kjdraw-sdk')
const declarationsRoot = join(packageRoot, 'types')
const publishedDocsRoot = join(repositoryRoot, 'docs', 'latest', 'api')
const guideSourcePath = join(repositoryRoot, 'docs', 'site', 'api', 'editor-api.json')
const check = process.argv.includes('--check')
const outputArgument = process.argv.find(value => value.startsWith('--output='))
const outputRoot = outputArgument ? resolve(process.cwd(), outputArgument.slice('--output='.length)) : publishedDocsRoot

if (outputArgument?.slice('--output='.length) === '') throw new Error('--output requires a directory')

const packageJson = JSON.parse(await readFile(join(packageRoot, 'package.json'), 'utf8'))
const guideSource = await readFile(guideSourcePath, 'utf8')
const editorGuide = JSON.parse(guideSource)

function invariant(condition, message) {
  if (!condition) throw new Error(message)
}

function typesTarget(value) {
  if (typeof value === 'string') return value
  if (!value || typeof value !== 'object') return null
  if (typeof value.types === 'string') return value.types
  for (const child of Object.values(value)) {
    const target = typesTarget(child)
    if (target) return target
  }
  return null
}

function moduleLabel(exportPath) {
  return exportPath === '.' ? packageJson.name : `${packageJson.name}/${exportPath.slice(2)}`
}

function slug(value) {
  return String(value)
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'root'
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function declarationKind(statement) {
  return statement.match(/^export\s+(?:declare\s+)?(?:abstract\s+)?(class|interface|type|function|const|let|var|enum|namespace)\b/)?.[1]
    ?? (statement.startsWith('export default') ? 'default' : 'export')
}

function declarationName(statement) {
  return statement.match(/^export\s+(?:declare\s+)?(?:abstract\s+)?(?:class|interface|type|function|const|let|var|enum|namespace)\s+([A-Za-z_$][\w$]*)/)?.[1]
    ?? statement.match(/^export\s+default\s+(?:declare\s+)?(?:class|function)?\s*([A-Za-z_$][\w$]*)?/)?.[1]
    ?? 'default'
}

function topLevelExports(source) {
  const positions = []
  let braces = 0
  let quote = ''
  let lineComment = false
  let blockComment = false
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]
    const next = source[index + 1]
    if (lineComment) {
      if (char === '\n') lineComment = false
      continue
    }
    if (blockComment) {
      if (char === '*' && next === '/') { blockComment = false; index += 1 }
      continue
    }
    if (quote) {
      if (char === '\\') { index += 1; continue }
      if (char === quote) quote = ''
      continue
    }
    if (char === '/' && next === '/') { lineComment = true; index += 1; continue }
    if (char === '/' && next === '*') { blockComment = true; index += 1; continue }
    if (char === '"' || char === "'" || char === '`') { quote = char; continue }
    if (char === '{') { braces += 1; continue }
    if (char === '}') { braces -= 1; continue }
    if (braces !== 0 || !source.startsWith('export', index)) continue
    const before = source[index - 1]
    const after = source[index + 6]
    if ((!before || !/[\w$]/.test(before)) && (!after || !/[\w$]/.test(after))) positions.push(index)
  }
  return positions
}

function exportedStatements(source) {
  return topLevelExports(source)
    .map(start => source.slice(start, exportStatementEnd(source, start)).trim())
    .filter(Boolean)
}

function exportStatementEnd(source, start) {
  const prefix = source.slice(start, start + 160)
  const blockDeclaration = /^export\s+(?:(?:default|declare|abstract)\s+)*(?:class|interface|enum|namespace)\b/.test(prefix)
  let curly = 0
  let round = 0
  let square = 0
  let sawBlock = false
  let quote = ''
  let lineComment = false
  let blockComment = false
  for (let index = start; index < source.length; index += 1) {
    const char = source[index]
    const next = source[index + 1]
    if (lineComment) {
      if (char === '\n') lineComment = false
      continue
    }
    if (blockComment) {
      if (char === '*' && next === '/') { blockComment = false; index += 1 }
      continue
    }
    if (quote) {
      if (char === '\\') { index += 1; continue }
      if (char === quote) quote = ''
      continue
    }
    if (char === '/' && next === '/') { lineComment = true; index += 1; continue }
    if (char === '/' && next === '*') { blockComment = true; index += 1; continue }
    if (char === '"' || char === "'" || char === '`') { quote = char; continue }
    if (char === '{') { curly += 1; sawBlock = true; continue }
    if (char === '}') {
      curly -= 1
      if (blockDeclaration && sawBlock && curly === 0 && round === 0 && square === 0) {
        return index + 1 + (source[index + 1] === ';' ? 1 : 0)
      }
      continue
    }
    if (char === '(') { round += 1; continue }
    if (char === ')') { round -= 1; continue }
    if (char === '[') { square += 1; continue }
    if (char === ']') { square -= 1; continue }
    if (!blockDeclaration && char === ';' && curly === 0 && round === 0 && square === 0) return index + 1
  }
  return source.length
}

function resolveDeclaration(fromFile, specifier) {
  const direct = resolve(dirname(fromFile), specifier.replace(/\.js$/i, '.d.ts'))
  const candidates = [direct, `${direct}.d.ts`, join(direct, 'index.d.ts')]
  const match = candidates.find(candidate => existsSync(candidate))
  if (!match) throw new Error(`Cannot resolve declaration re-export ${specifier} from ${relative(repositoryRoot, fromFile)}`)
  if (relative(declarationsRoot, match).startsWith('..')) throw new Error(`Declaration re-export escapes types/: ${match}`)
  return match
}

const parsedFiles = new Map()
async function parseFile(filePath, stack = []) {
  const absolute = normalize(filePath)
  if (parsedFiles.has(absolute)) return parsedFiles.get(absolute)
  if (stack.includes(absolute)) throw new Error(`Circular declaration export: ${[...stack, absolute].join(' -> ')}`)
  const source = await readFile(absolute, 'utf8')
  const records = []
  for (const statement of exportedStatements(source)) {
    const star = statement.match(/^export\s+\*\s+from\s+['"]([^'"]+)['"]\s*;/)
    if (star) {
      records.push(...await parseFile(resolveDeclaration(absolute, star[1]), [...stack, absolute]))
      continue
    }
    const named = statement.match(/^export\s*{([\s\S]*?)}\s*(?:from\s+['"]([^'"]+)['"])?\s*;/)
    if (named) {
      const upstream = named[2] ? await parseFile(resolveDeclaration(absolute, named[2]), [...stack, absolute]) : []
      for (const item of named[1].split(',').map(value => value.trim()).filter(Boolean)) {
        const match = item.replace(/^type\s+/, '').match(/^([\w$]+)(?:\s+as\s+([\w$]+))?$/)
        if (!match) continue
        const sourceName = match[1]
        const name = match[2] ?? sourceName
        const original = upstream.find(record => record.name === sourceName)
        records.push(original
          ? { ...original, name }
          : { name, kind: 'export', declaration: statement, source: relative(declarationsRoot, absolute).replaceAll('\\', '/') })
      }
      continue
    }
    records.push({
      name: declarationName(statement),
      kind: declarationKind(statement),
      declaration: statement,
      source: relative(declarationsRoot, absolute).replaceAll('\\', '/'),
    })
  }
  const deduplicated = []
  for (const record of records) {
    const existing = deduplicated.find(candidate => candidate.name === record.name)
    if (existing) existing.declaration = `${existing.declaration}\n${record.declaration}`
    else deduplicated.push(record)
  }
  parsedFiles.set(absolute, deduplicated)
  return deduplicated
}

const modules = []
for (const [exportPath, exportValue] of Object.entries(packageJson.exports ?? {})) {
  const target = typesTarget(exportValue)
  invariant(target, `Package export ${exportPath} has no TypeScript declaration target`)
  const declarationPath = resolve(packageRoot, target)
  invariant(existsSync(declarationPath), `Missing declaration target for ${exportPath}: ${target}`)
  const id = exportPath === '.' ? 'root' : slug(exportPath.slice(2))
  const symbols = (await parseFile(declarationPath)).map(symbol => ({
    ...symbol,
    anchor: `${id}-${slug(symbol.kind)}-${slug(symbol.name)}`,
  })).sort((left, right) => left.name.localeCompare(right.name, 'en'))
  invariant(symbols.length, `Package export ${exportPath} exposes no documented symbols`)
  modules.push({
    exportPath,
    packageName: moduleLabel(exportPath),
    declaration: target.replace(/^\.\//, ''),
    anchor: `module-${id}`,
    symbols,
  })
}

const sourceFiles = [...new Set(modules.flatMap(module => module.symbols.map(symbol => symbol.source)))].sort()
const sourceHash = createHash('sha256')
for (const source of sourceFiles) {
  sourceHash.update(source).update('\0').update(await readFile(join(declarationsRoot, source))).update('\0')
}
const api = {
  schema: 'com.kanjie.kjdraw.api-reference@1',
  package: packageJson.name,
  version: packageJson.version,
  source: 'packages/kjdraw-sdk/types',
  sourceDigest: `sha256:${sourceHash.digest('hex')}`,
  modules,
}

const searchIndex = {
  schema: 'com.kanjie.kjdraw.api-search-index@1',
  package: api.package,
  version: api.version,
  sourceDigest: api.sourceDigest,
  entries: modules.flatMap(module => module.symbols.map(symbol => ({
    name: symbol.name,
    kind: symbol.kind,
    module: module.packageName,
    href: `./api/reference/#${symbol.anchor}`,
    anchor: symbol.anchor,
    summary: symbol.declaration.replace(/\s+/g, ' ').slice(0, 220),
  }))),
}

invariant(editorGuide.schema === 'com.kanjie.kjdraw.editor-api-guide@1', 'Unexpected Editor API guide schema')
for (const field of ['title', 'lead']) {
  invariant(editorGuide[field]?.en && editorGuide[field]?.zh, `Editor API guide is missing bilingual ${field}`)
}
for (const collection of ['options', 'properties', 'methods', 'events']) {
  invariant(Array.isArray(editorGuide[collection]) && editorGuide[collection].length, `Editor API guide has no ${collection}`)
  const names = editorGuide[collection].map(entry => entry.name)
  invariant(new Set(names).size === names.length, `Editor API guide repeats a ${collection} name`)
  for (const entry of editorGuide[collection]) {
    invariant(entry.en && entry.zh, `${collection}.${entry.name} needs English and Chinese descriptions`)
  }
}

const editorModule = modules.find(module => module.exportPath === './editor')
const rootModule = modules.find(module => module.exportPath === '.')
invariant(editorModule, 'The package must export ./editor')
invariant(rootModule?.symbols.some(symbol => symbol.name === editorGuide.symbol), `${editorGuide.symbol} must be exported from the package root`)
const findEditorSymbol = name => editorModule.symbols.find(symbol => symbol.name === name)?.declaration ?? ''
const optionsDeclaration = findEditorSymbol('KJDrawEditorOptions')
const classDeclaration = findEditorSymbol(editorGuide.class)
const eventsDeclaration = findEditorSymbol('KJDrawEditorEvents')
invariant(optionsDeclaration && classDeclaration && eventsDeclaration, 'Editor declarations are incomplete')
for (const option of editorGuide.options) {
  invariant(new RegExp(`\\b${escapeRegExp(option.name)}\\?\\s*:`).test(optionsDeclaration), `Documented option ${option.name} is missing from KJDrawEditorOptions`)
  invariant(option.type && option.default, `Documented option ${option.name} needs a type and default`)
}
for (const property of editorGuide.properties) {
  invariant(new RegExp(`\\b(?:get\\s+|readonly\\s+)?${escapeRegExp(property.name)}\\b`).test(classDeclaration), `Documented property ${property.name} is missing from KJDrawEditor`)
  invariant(property.type, `Documented property ${property.name} needs a type`)
}
for (const method of editorGuide.methods) {
  invariant(new RegExp(`\\b${escapeRegExp(method.name)}(?:<[^\\n(]*>)?\\s*\\(`).test(classDeclaration), `Documented method ${method.name} is missing from KJDrawEditor`)
  invariant(method.signature && method.parameters && method.returns, `Documented method ${method.name} is incomplete`)
}
for (const event of editorGuide.events) {
  invariant(new RegExp(`\\b${escapeRegExp(event.name)}\\s*:`).test(eventsDeclaration), `Documented event ${event.name} is missing from KJDrawEditorEvents`)
  invariant(event.payload && event.callback, `Documented event ${event.name} is incomplete`)
}

const editorGuideDigest = `sha256:${createHash('sha256')
  .update(guideSource.replaceAll('\r\n', '\n'))
  .update('\0')
  .update(api.sourceDigest)
  .digest('hex')}`
const editorApi = {
  ...editorGuide,
  package: packageJson.name,
  version: packageJson.version,
  source: 'docs/site/api/editor-api.json',
  sourceDigest: editorGuideDigest,
}

// A published release artifact remains installable while the registry publication is pending.
const installFromRelease = editorGuide.distribution?.version === packageJson.version
  && editorGuide.distribution?.channel === 'github-release'
const sourceCandidate = editorGuide.distribution?.version === packageJson.version
  && editorGuide.distribution?.channel === 'source'
const installTarget = installFromRelease
  ? `https://github.com/KanJieTeam/kjdraw/releases/download/v${packageJson.version}/kanjieteam-kjdraw-${packageJson.version}.tgz`
  : sourceCandidate ? `${packageJson.name}@next` : `${packageJson.name}@${packageJson.version}`
const installCommand = `npm install ${installTarget}`

const localized = (en, zh, tag = 'span') => `<${tag} class="lang-en">${escapeHtml(en)}</${tag}><${tag} class="lang-zh">${escapeHtml(zh)}</${tag}>`
const permalink = (anchor, label) => `<a class="permalink" href="#${anchor}" aria-label="Link to ${escapeHtml(label)}"></a>`
const codeBlock = (code, language = 'ts') => `<pre data-language="${escapeHtml(language)}"><button class="copy" type="button" data-copy-code>Copy</button><code>${escapeHtml(code)}</code></pre>`

const optionRows = editorGuide.options.map(option => {
  const anchor = `option-${slug(option.name)}`
  return `<tr id="${anchor}" data-api-entry data-name="${escapeHtml(option.name)}" data-kind="option" data-search="${escapeHtml(`${option.name} ${option.type} ${option.en} ${option.zh}`.toLowerCase())}"><td><a href="#${anchor}"><code>${escapeHtml(option.name)}</code></a></td><td><code>${escapeHtml(option.type)}</code></td><td><code>${escapeHtml(option.default)}</code></td><td>${localized(option.en, option.zh)}</td></tr>`
}).join('\n')

const propertyRows = editorGuide.properties.map(property => {
  const anchor = `property-${slug(property.name)}`
  return `<tr id="${anchor}" data-api-entry data-name="${escapeHtml(property.name)}" data-kind="property" data-search="${escapeHtml(`${property.name} ${property.type} ${property.en} ${property.zh}`.toLowerCase())}"><td><a href="#${anchor}"><code>${escapeHtml(property.name)}</code></a></td><td><code>${escapeHtml(property.type)}</code></td><td>${localized(property.en, property.zh)}</td></tr>`
}).join('\n')

const methodCards = editorGuide.methods.map(method => {
  const anchor = `method-${slug(method.name)}`
  return `<section class="api-method" id="${anchor}" data-api-entry data-name="${escapeHtml(method.name)}" data-kind="method" data-search="${escapeHtml(`${method.name} ${method.signature} ${method.parameters} ${method.returns} ${method.en} ${method.zh}`.toLowerCase())}"><div class="api-method-head"><h3><code>editor.${escapeHtml(method.signature)}</code></h3><a href="#${anchor}" aria-label="Link to ${escapeHtml(method.name)}">↗</a></div><p>${localized(method.en, method.zh)}</p><dl><div><dt>${localized('Parameters', '参数')}</dt><dd><code>${escapeHtml(method.parameters)}</code></dd></div><div><dt>${localized('Returns', '返回')}</dt><dd><code>${escapeHtml(method.returns)}</code></dd></div></dl></section>`
}).join('\n')

const eventRows = editorGuide.events.map(event => {
  const anchor = `event-${slug(event.name)}`
  return `<tr id="${anchor}" data-api-entry data-name="${escapeHtml(event.name)}" data-kind="event" data-search="${escapeHtml(`${event.name} ${event.payload} ${event.callback} ${event.en} ${event.zh}`.toLowerCase())}"><td><a href="#${anchor}"><code>${escapeHtml(event.name)}</code></a></td><td><code>${escapeHtml(event.payload)}</code></td><td><code>${escapeHtml(event.callback)}</code></td><td>${localized(event.en, event.zh)}</td></tr>`
}).join('\n')

const editorHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="description" content="KJDraw Editor API: mount a complete CAD editor and control drawings, files, commands and selection.">
  <title>Editor API · KJDraw</title>
  <link rel="icon" href="../../assets/mark.svg" type="image/svg+xml">
  <link rel="stylesheet" href="../style.css">
  <link rel="stylesheet" href="./style.css">
</head>
<body>
  <header class="topbar">
    <a class="brand" href="../"><img src="../../assets/mark.svg" alt=""><b>KJDraw</b><span>Editor API</span></a>
    <nav class="product-nav api-product-nav" aria-label="KJDraw products"><a href="../">${localized('Overview', '概览')}</a><a href="../quickstart/">${localized('Guides', '指南')}</a><a href="../showcase/">${localized('Showcase', '案例')}</a><a class="active" href="./">API</a></nav>
    <div class="api-search-wrap">
      <label class="api-search"><span aria-hidden="true">⌕</span><input id="api-search" type="search" autocomplete="off" placeholder="Search Editor API" aria-label="Search Editor API"><kbd>/</kbd></label>
      <div id="api-results" class="api-results" hidden></div>
    </div>
    <nav class="top-links"><a href="../../../">${localized('Playground', '在线体验')}</a><a href="https://github.com/KanJieTeam/kjdraw">GitHub</a><button id="language" type="button">中文</button></nav>
  </header>
  <div class="api-shell">
    <aside class="api-sidebar">
      <div class="version"><span>${localized('DOCUMENT VERSION', '文档版本')}</span><strong>v${escapeHtml(packageJson.version)}</strong></div>
      <div class="api-tree-label">${localized('Editor API', '编辑器 API')}</div>
      <nav>
        <a class="active" href="#overview">${localized('Editor API overview', 'Editor API 简介')}</a>
        <a href="#quickstart">${localized('Quickstart', '快速接入')}</a>
        <a href="#options">${localized('Options', '选项')}</a>
        <a href="#properties">${localized('Properties', '属性')}</a>
        <a href="#methods">${localized('Methods', '方法')}</a>
        <a href="#events">${localized('Events', '事件')}</a>
      </nav>
      <div class="api-tree-label">${localized('Frameworks', '框架集成')}</div>
      <nav>
        <a href="#frameworks">React / Vue</a>
        <a href="#advanced">${localized('Advanced access', '高级入口')}</a>
      </nav>
      <div class="api-tree-label">${localized('Reference', '参考')}</div>
      <nav><a class="reference-link" href="./reference/">${localized('All package exports', '全部包导出')} <span>→</span></a></nav>
    </aside>
    <main class="api-main">
      <article>
        <section class="api-hero" id="overview">
          <div class="api-breadcrumb"><a href="../">KJDraw</a><span>/</span><a href="../quickstart/">${localized('Guides', '指南')}</a><span>/</span><strong>API</strong></div>
          <div class="api-hero-row"><div><p class="eyebrow">@kanjieteam/kjdraw</p>
          <h1>${localized(editorGuide.title.en, editorGuide.title.zh)}</h1></div><button class="api-page-action" type="button" data-copy-value="https://kanjieteam.github.io/kjdraw/docs/latest/api/">${localized('Copy link', '复制链接')}</button></div>
          <p class="lead">${localized(editorGuide.lead.en, editorGuide.lead.zh)}</p>
          <div class="install"><code>${escapeHtml(installCommand)}</code><button type="button" data-copy-value="${escapeHtml(installCommand)}">Copy</button></div>
${installFromRelease ? `          <p>${localized('Install the published GitHub release package. npm registry publication is pending.', '安装已发布的 GitHub Release 包；npm 仓库发布尚待完成。')}</p>` : ''}
${sourceCandidate ? `          <p class="api-distribution-note">${localized(`These docs describe the ${packageJson.version} source candidate. Run npm view @kanjieteam/kjdraw@next version before installing. If next is older than ${packageJson.version}, use the source checkout for version-marked APIs.`, `本文档描述 ${packageJson.version} 源码候选版。安装前运行 npm view @kanjieteam/kjdraw@next version；如果 next 早于 ${packageJson.version}，请使用源码构建版调用对应 API。`)}</p>` : ''}
        </section>

        <section id="quickstart">
          <h2>${localized('Quickstart', '快速接入')}${permalink('quickstart', 'Quickstart')}</h2>
          <p>${localized('Give the host element a height, create the editor, then wait for ready before using the current drawing.', '先给容器设置高度，创建编辑器，再等待 ready 完成后操作当前图档。')}</p>
          ${codeBlock(editorGuide.containerCode, 'html')}
          ${codeBlock(editorGuide.quickstartCode, 'ts')}
        </section>

        <section id="options">
          <h2>Options${permalink('options', 'Options')}</h2>
          <p>${localized('Pass these values as the second argument to createKJDrawEditor().', '将这些选项作为 createKJDrawEditor() 的第二个参数传入。')}</p>
          <div class="table-wrap"><table><thead><tr><th>${localized('Option', '选项')}</th><th>Type</th><th>${localized('Default', '默认值')}</th><th>${localized('Purpose', '用途')}</th></tr></thead><tbody>${optionRows}</tbody></table></div>
        </section>

        <section id="properties">
          <h2>Properties${permalink('properties', 'Properties')}</h2>
          <p>${localized('Read current editor state and reach lower-level integration points when needed.', '读取当前编辑器状态，并在需要时进入更底层的集成入口。')}</p>
          <div class="table-wrap"><table><thead><tr><th>Property</th><th>Type</th><th>${localized('Purpose', '用途')}</th></tr></thead><tbody>${propertyRows}</tbody></table></div>
        </section>

        <section id="methods">
          <h2>Methods${permalink('methods', 'Methods')}</h2>
          <p>${localized('File operations and edits that return promises can be awaited in application workflows.', '文件操作与返回 Promise 的编辑方法可直接纳入应用异步流程。')}</p>
          <div class="api-method-list">${methodCards}</div>
        </section>

        <section id="events">
          <h2>Events${permalink('events', 'Events')}</h2>
          <p>${localized('Use constructor callbacks for common events or editor.on() for every event.', '常用事件可通过初始化回调处理，全部事件都可用 editor.on() 订阅。')}</p>
          ${codeBlock(`const off = editor.on('selectionchange', ({ ids }) => {\n  console.log(ids)\n})\n\n// Later\noff()`, 'ts')}
          <div class="table-wrap"><table><thead><tr><th>Event</th><th>Payload</th><th>${localized('Callback', '快捷回调')}</th><th>${localized('When', '触发时机')}</th></tr></thead><tbody>${eventRows}</tbody></table></div>
        </section>

        <section id="frameworks">
          <h2>React / Vue${permalink('frameworks', 'React and Vue')}</h2>
          <div class="framework-grid">
            <div><h3>React</h3>${codeBlock(editorGuide.reactCode, 'tsx')}<p><a href="../react/">${localized('React guide', 'React 指南')} →</a></p></div>
            <div><h3>Vue</h3>${codeBlock(editorGuide.vueCode, 'vue')}<p><a href="../vue/">${localized('Vue guide', 'Vue 指南')} →</a></p></div>
          </div>
        </section>

        <section id="advanced">
          <h2>${localized('Advanced access', '高级入口')}${permalink('advanced', 'Advanced access')}</h2>
          <div class="advanced-grid">
            <a href="./reference/#editor-class-kjdraweditor"><strong>KJDrawEditor</strong><span>${localized('Full generated class declaration', '完整自动生成类声明')}</span></a>
            <a href="./reference/#editor-interface-kjdraweditoroptions"><strong>KJDrawEditorOptions</strong><span>${localized('Exact option declaration', '精确选项声明')}</span></a>
            <a href="./reference/#core-class-kjdrawsdk"><strong>Core / headless</strong><span>${localized('Documents, commands and automation', '图档、命令与自动化')}</span></a>
            <a href="./reference/"><strong>${localized('Complete reference', '完整 API 参考')}</strong><span>${localized('Every public package export', '全部公开包导出')}</span></a>
          </div>
        </section>
      </article>
    </main>
    <aside class="api-toc"><b>${localized('On this page', '本页目录')}</b><span class="api-toc-caption">${localized('Editor API', '编辑器 API')}</span><a href="#overview">${localized('Overview', '概览')}</a><a href="#quickstart">${localized('Quickstart', '快速接入')}</a><a href="#options">${localized('Options', '选项')}</a><a href="#properties">${localized('Properties', '属性')}</a><a href="#methods">${localized('Methods', '方法')}</a><div class="api-toc-methods">${editorGuide.methods.map(method => `<a href="#method-${slug(method.name)}">${escapeHtml(method.name)}()</a>`).join('')}</div><a href="#events">${localized('Events', '事件')}</a><a href="#frameworks">React / Vue</a><a href="#advanced">${localized('Advanced access', '高级入口')}</a></aside>
  </div>
  <script type="module" src="./app.js"></script>
</body>
</html>
`

const editorAppJs = `const legacyAnchors=new Set(${JSON.stringify(searchIndex.entries.map(entry => entry.anchor))})
if(location.hash&&legacyAnchors.has(location.hash.slice(1)))location.replace('./reference/'+location.hash)
const html=document.documentElement,input=document.getElementById('api-search'),results=document.getElementById('api-results')
let locale=localStorage.getItem('kjdraw.docs.language')||(navigator.language.toLowerCase().startsWith('zh')?'zh':'en')
function applyLanguage(){html.dataset.locale=locale;html.lang=locale==='zh'?'zh-CN':'en';document.getElementById('language').textContent=locale==='zh'?'EN':'中文';input.placeholder=locale==='zh'?'搜索 Editor API':'Search Editor API'}
document.getElementById('language').onclick=()=>{locale=locale==='zh'?'en':'zh';localStorage.setItem('kjdraw.docs.language',locale);applyLanguage()}
for(const button of document.querySelectorAll('[data-copy-code]'))button.onclick=async()=>copy(button,button.nextElementSibling.textContent)
for(const button of document.querySelectorAll('[data-copy-value]'))button.onclick=async()=>copy(button,button.dataset.copyValue)
async function copy(button,value){await navigator.clipboard.writeText(value);const old=button.textContent;button.textContent=locale==='zh'?'已复制':'Copied';setTimeout(()=>button.textContent=old,1200)}
const curated=[...document.querySelectorAll('[data-api-entry]')].map(element=>({name:element.dataset.name,kind:element.dataset.kind,module:'Editor API',href:'#'+element.id,summary:element.dataset.search}))
let reference=[]
fetch('./search-index.json').then(response=>response.json()).then(data=>{reference=data.entries.map(entry=>({...entry,href:entry.href.replace(/^\\.\\/api\\//,'./')}));render()}).catch(()=>{})
function render(){const terms=input.value.trim().toLowerCase().split(/\\s+/).filter(Boolean);if(!terms.length){results.hidden=true;results.replaceChildren();return}const matches=[...curated,...reference].filter(entry=>terms.every(term=>(entry.name+' '+entry.kind+' '+entry.module+' '+entry.summary).toLowerCase().includes(term))).slice(0,18);results.innerHTML=matches.length?matches.map(entry=>'<a href="'+entry.href+'"><span><b>'+escape(entry.name)+'</b><small>'+escape(entry.module)+'</small></span><em>'+escape(entry.kind)+'</em></a>').join(''):'<p>'+(locale==='zh'?'未找到匹配 API':'No matching API')+'</p>';results.hidden=false}
function escape(value){const span=document.createElement('span');span.textContent=value;return span.innerHTML}
input.addEventListener('input',render);input.addEventListener('focus',render);document.addEventListener('click',event=>{if(!event.target.closest('.api-search-wrap'))results.hidden=true});window.addEventListener('keydown',event=>{if(event.key==='/'&&!/input|textarea|select/i.test(document.activeElement?.tagName)){event.preventDefault();input.focus()}if(event.key==='Escape')results.hidden=true})
results.addEventListener('click',event=>{if(event.target.closest('a'))results.hidden=true})
const tocLinks=[...document.querySelectorAll('.api-toc a')]
const tocSections=tocLinks.map(link=>document.getElementById(link.getAttribute('href').slice(1))).filter(Boolean)
const tocObserver=new IntersectionObserver(entries=>{for(const entry of entries){if(entry.isIntersecting){for(const link of tocLinks)link.classList.toggle('active',link.getAttribute('href')==='#'+entry.target.id)}}},{rootMargin:'-18% 0px -68% 0px',threshold:0})
for(const section of tocSections)tocObserver.observe(section)
applyLanguage()
`

const editorCss = `.api-breadcrumb{display:flex;align-items:center;gap:9px;margin-bottom:18px;color:#718096;font-size:12px}.api-breadcrumb a{color:#66758c}.api-breadcrumb strong{color:#25334a;font-weight:600}.api-hero-row{display:flex;align-items:flex-start;justify-content:space-between;gap:20px;margin-bottom:12px}.api-hero-row h1{margin:5px 0 0}.api-hero-row .eyebrow{margin:0;color:#56709a;font-size:11px}.api-page-action{flex:none;margin-top:8px;padding:7px 10px;border:1px solid #dbe2ec;border-radius:7px;background:#fff;color:#536276;font-size:12px;cursor:pointer}.api-page-action:hover{border-color:#9fb4d6;background:#f6f8fc}.api-distribution-note{max-width:800px;margin:13px 0 0;padding:10px 13px;border-left:2px solid #b5c8e8;background:#f8faff;color:#526174;font-size:12px;line-height:1.55}.api-product-nav{display:flex;align-items:center;gap:2px}.api-product-nav a{padding:6px 9px;border-radius:7px;color:#5b6573;font-size:12px}.api-product-nav a:hover,.api-product-nav a.active{background:#eef2f7;color:#17212b}@media(max-width:920px){.api-product-nav{display:none}}.api-shell{padding-top:60px}.api-sidebar{position:fixed;top:60px;bottom:0;width:260px;padding:24px 20px;border-right:1px solid var(--line);background:#fff;overflow:auto}.api-sidebar .version strong{display:block;font:13px Consolas,monospace;color:#26334a}.api-sidebar nav{display:flex;flex-direction:column;gap:2px}.api-sidebar nav a{padding:8px 9px;border-left:2px solid transparent;color:#505b6b;font-size:13px}.api-sidebar nav a:hover{border-left-color:var(--blue);background:#f2f6ff;color:#174dbd}.api-sidebar .reference-link{display:flex;justify-content:space-between;margin-top:14px;padding-top:13px;border-top:1px solid var(--line);color:#174dbd}.api-main{display:block;max-width:1220px;margin-left:260px;padding:58px 58px 110px}.api-main article{max-width:1100px;margin:auto}.api-hero{padding-bottom:38px;border-bottom:1px solid var(--line)}.api-hero .lead{max-width:820px;margin-bottom:22px;padding:0;border:0}.install{width:max-content;max-width:100%;display:flex;align-items:center;gap:24px;padding:12px 13px 12px 17px;border:1px solid #cad7f5;border-radius:8px;background:#f3f7ff}.install code{overflow:auto;color:#174dbd;font:13px Consolas,monospace}.install button{border:0;background:transparent;color:#2863f0;cursor:pointer}.api-main section{scroll-margin-top:85px}.api-main section>h2{display:flex;align-items:center}.permalink{margin-left:9px;color:transparent}.api-main section>h2:hover .permalink,.permalink:focus{color:#9ab3ec}.table-wrap tr{scroll-margin-top:82px}.table-wrap tr:target{background:#eff5ff;box-shadow:inset 3px 0 #2863f0}.table-wrap td:first-child{white-space:nowrap}.wide-table{width:calc(100vw - 380px);max-width:1100px}.framework-grid{display:grid;grid-template-columns:1fr 1fr;gap:18px}.framework-grid>div{min-width:0}.framework-grid pre{height:390px}.advanced-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}.advanced-grid>a{display:flex;flex-direction:column;gap:6px;padding:17px;border:1px solid var(--line);border-radius:8px;text-decoration:none}.advanced-grid>a:hover{border-color:#9db8f5;background:#f7f9ff}.advanced-grid span{color:#6d7786;font-size:12px}.api-search-wrap{position:relative;width:min(460px,38vw)}.api-search{height:36px;display:flex;align-items:center;gap:9px;padding:0 11px;border:1px solid #d7dde7;border-radius:7px;background:var(--soft);color:#6d7787}.api-search input{min-width:0;flex:1;border:0;outline:0;background:transparent;font-size:13px}.api-search kbd{padding:2px 6px;border:1px solid #d8dee7;border-radius:4px;background:#fff;font:10px Consolas,monospace}.api-results{position:absolute;z-index:50;top:42px;left:0;right:0;max-height:430px;padding:7px;border:1px solid #cbd3df;border-radius:8px;background:#fff;overflow:auto;box-shadow:0 20px 55px #10182826}.api-results a{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px;border-radius:6px}.api-results a:hover{background:#eff4ff}.api-results b,.api-results small{display:block}.api-results small{max-width:300px;margin-top:3px;color:#7a8492;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.api-results em{padding:3px 6px;border-radius:4px;background:#edf1f6;color:#6f7988;font:normal 9px Consolas,monospace}.api-results p{padding:4px 8px}@media(max-width:920px){.api-sidebar{display:none}.api-main{margin-left:0;padding:42px 24px 80px}.wide-table{width:100%}.framework-grid{grid-template-columns:1fr}.framework-grid pre{height:auto}.api-search-wrap{margin-left:auto;width:42px}.api-search{justify-content:center;padding:0}.api-search input,.api-search kbd{display:none}.api-search-wrap:focus-within{position:absolute;left:12px;right:12px;width:auto}.api-search-wrap:focus-within .api-search{background:#fff}.api-search-wrap:focus-within input,.api-search-wrap:focus-within kbd{display:block}.api-results{top:42px}.advanced-grid{grid-template-columns:1fr}}@media(max-width:620px){.api-main{padding-left:18px;padding-right:18px}.advanced-grid{grid-template-columns:1fr}.top-links>a{display:none}}@media(max-width:920px){.api-search-wrap{width:min(180px,46vw)}.api-search-wrap .api-search input{display:block}.api-search-wrap .api-search kbd{display:none}}`

const referenceNavigation = modules.map(module => `<a href="#${module.anchor}"><code>${escapeHtml(module.packageName.replace(`${packageJson.name}/`, './'))}</code></a>`).join('\n')
function symbolImport(symbol, module) {
  // Grouped type re-exports have no single importable symbol; do not invent one.
  if (symbol.name === 'default') return null
  const importKind = ['interface', 'type'].includes(symbol.kind) ? 'import type' : 'import'
  return `${importKind} { ${symbol.name} } from '${module.packageName}'`
}

const referenceSections = modules.map(module => `<section class="api-module" id="${module.anchor}" data-module="${escapeHtml(module.packageName)}">
  <header class="module-header"><div><p class="eyebrow">PACKAGE EXPORT</p><h2><code>${escapeHtml(module.packageName)}</code></h2></div>${permalink(module.anchor, module.packageName)}</header>
  <p class="module-source">${localized('Declaration', '类型声明')} <code>${escapeHtml(module.declaration)}</code></p>
  <div class="api-symbols">
    ${module.symbols.map(symbol => `<article class="api-symbol" id="${symbol.anchor}">
      <header><div><span class="kind">${escapeHtml(symbol.kind)}</span><h3>${escapeHtml(symbol.name)}</h3></div>${permalink(symbol.anchor, symbol.name)}</header>
      ${symbolImport(symbol, module) ? `<div class="symbol-import"><code>${escapeHtml(symbolImport(symbol, module))}</code><button type="button" data-copy-import="${escapeHtml(symbolImport(symbol, module))}">${localized('Copy import', '复制导入')}</button></div>` : ''}
      <details class="symbol-declaration" data-symbol="${symbol.anchor}"><summary>${localized('Type declaration', '类型声明')}</summary></details>
      <p class="source-path">${escapeHtml(symbol.source)}</p>
    </article>`).join('\n')}
  </div>
</section>`).join('\n')

const referenceHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="description" content="Complete generated TypeScript API reference for ${escapeHtml(packageJson.name)}.">
  <title>Complete API Reference · KJDraw</title>
  <link rel="icon" href="../../../assets/mark.svg" type="image/svg+xml">
  <link rel="stylesheet" href="../../style.css">
  <link rel="stylesheet" href="./style.css">
</head>
<body>
  <header class="topbar">
    <a class="brand" href="../"><img src="../../../assets/mark.svg" alt=""><b>KJDraw</b><span>Reference</span></a>
    <nav class="product-nav api-product-nav" aria-label="KJDraw products"><a href="../../">${localized('Overview', '概览')}</a><a href="../../quickstart/">${localized('Guides', '指南')}</a><a href="../../showcase/">${localized('Showcase', '案例')}</a><a class="active" href="../">API</a></nav>
    <label class="api-search"><span aria-hidden="true">⌕</span><input id="api-search" type="search" autocomplete="off" placeholder="Search package exports" aria-label="Search complete API reference"><kbd>/</kbd></label>
    <nav class="top-links"><a href="../">Editor API</a><a href="../../">${localized('Guides', '指南')}</a><a href="../../showcase/">${localized('Showcase', '案例')}</a><a href="https://github.com/KanJieTeam/kjdraw">GitHub</a><button id="language" type="button">中文</button></nav>
  </header>
  <div class="reference-shell">
    <aside class="reference-sidebar"><div class="version"><span>TYPE REFERENCE</span><strong>v${escapeHtml(packageJson.version)}</strong></div><nav>${referenceNavigation}</nav></aside>
    <main class="reference-main"><article>
      <section class="reference-intro" id="api-reference"><p class="eyebrow">TYPESCRIPT</p><h1>${localized('Complete API reference', '完整 API 参考')}</h1><p class="lead">${localized('Browse the declarations for the root package and every public subpath. Start with the Editor API for application integration.', '浏览根包及每个公开子路径的类型声明；应用接入请先从 Editor API 开始。')}</p><p class="reference-load-note">${localized('Search includes every public declaration. Expand a symbol to load its type signature; browser Find only sees signatures already opened.', '站内搜索覆盖全部公开声明。展开符号时加载完整类型；浏览器页内查找仅能找到已展开的声明。')}</p><a class="primary-link" href="../">${localized('Open Editor API', '打开 Editor API')} →</a></section>
      <div id="reference-search-status" class="reference-search-status" role="status" hidden><span class="lang-en">Full declaration search is unavailable while offline. Check your connection and retry.</span><span class="lang-zh">离线时无法搜索完整类型声明。请检查网络后重试。</span><button id="retry-reference-search" type="button">${localized('Retry search', '重试搜索')}</button></div>
      <div id="empty-state" hidden><h2>${localized('No matching API', '未找到匹配 API')}</h2></div>
      ${referenceSections}
    </article></main>
    <aside class="api-toc reference-toc" aria-label="Current module symbols"><b>${localized('In this module', '当前模块')}</b><span id="reference-toc-title"></span><nav id="reference-toc-links"></nav></aside>
  </div>
  <script type="module" src="./app.js"></script>
</body>
</html>
`

const referenceAppJs = `const html=document.documentElement,input=document.getElementById('api-search'),modules=[...document.querySelectorAll('.api-module')],empty=document.getElementById('empty-state'),searchStatus=document.getElementById('reference-search-status')
let locale=localStorage.getItem('kjdraw.docs.language')||(navigator.language.toLowerCase().startsWith('zh')?'zh':'en')
function applyLanguage(){html.dataset.locale=locale;html.lang=locale==='zh'?'zh-CN':'en';document.getElementById('language').textContent=locale==='zh'?'EN':'中文';input.placeholder=locale==='zh'?'搜索全部包导出':'Search package exports'}
document.getElementById('language').onclick=()=>{locale=locale==='zh'?'en':'zh';localStorage.setItem('kjdraw.docs.language',locale);applyLanguage()}
document.addEventListener('click',async event=>{const button=event.target.closest('[data-copy-code]');if(!button)return;await navigator.clipboard.writeText(button.nextElementSibling.textContent);const old=button.textContent;button.textContent=locale==='zh'?'已复制':'Copied';setTimeout(()=>button.textContent=old,1200)})
let referencePromise
function loadReference(){
  if(!referencePromise)referencePromise=fetch('./api-reference.json').then(response=>{if(!response.ok)throw new Error('API reference unavailable');return response.json()}).then(data=>{
    const declarations=new Map(),searchText=new Map()
    for(const module of data.modules)for(const symbol of module.symbols){declarations.set(symbol.anchor,symbol.declaration);searchText.set(symbol.anchor,(symbol.name+' '+symbol.kind+' '+module.packageName+' '+symbol.declaration).toLowerCase())}
    return {declarations,searchText}
  }).catch(error=>{referencePromise=null;throw error})
  return referencePromise
}
document.addEventListener('toggle',async event=>{
  const details=event.target
  if(!details.matches?.('.symbol-declaration')||!details.open||details.dataset.loaded||details.dataset.loading)return
  details.dataset.loading='true'
  details.querySelector('.declaration-status')?.remove()
  const status=document.createElement('p')
  status.className='declaration-status'
  status.textContent=locale==='zh'?'正在加载类型声明…':'Loading type declaration…'
  details.append(status)
  try{
    const {declarations}=await loadReference()
    const declaration=declarations.get(details.dataset.symbol)
    if(!declaration)throw new Error('Declaration not found')
    const pre=document.createElement('pre')
    pre.dataset.language='ts'
    const button=document.createElement('button')
    button.className='copy'
    button.type='button'
    button.dataset.copyCode=''
    button.textContent='Copy'
    const code=document.createElement('code')
    code.textContent=declaration
    pre.append(button,code)
    status.replaceWith(pre)
    details.dataset.loaded='true'
  }catch{status.textContent=locale==='zh'?'类型声明暂时无法加载，请重试。':'Could not load declaration. Close and reopen to retry.'}
  delete details.dataset.loading
},true)
for(const button of document.querySelectorAll('[data-copy-import]'))button.onclick=async()=>{await navigator.clipboard.writeText(button.dataset.copyImport);const old=button.innerHTML;button.textContent=locale==='zh'?'已复制':'Copied';setTimeout(()=>button.innerHTML=old,1200)}
const toc=document.querySelector('.reference-toc'),tocTitle=document.getElementById('reference-toc-title'),tocLinks=document.getElementById('reference-toc-links')
function updateReferenceToc(){
  const visible=modules.filter(module=>!module.hidden)
  const current=visible.filter(module=>module.getBoundingClientRect().top<150).at(-1)??visible[0]
  if(!current){toc.hidden=true;return}
  toc.hidden=false
  const symbols=[...current.querySelectorAll('.api-symbol:not([hidden])')]
  const key=current.id+':'+symbols.map(symbol=>symbol.id).join(',')
  if(toc.dataset.key===key)return
  toc.dataset.key=key
  tocTitle.textContent=current.querySelector('.module-header h2')?.textContent??''
  tocLinks.replaceChildren()
  for(const symbol of symbols){
    const link=document.createElement('a')
    link.href='#'+symbol.id
    link.textContent=symbol.querySelector('h3')?.textContent??symbol.id
    tocLinks.append(link)
  }
}
let tocFrame=0
addEventListener('scroll',()=>{if(tocFrame)return;tocFrame=requestAnimationFrame(()=>{tocFrame=0;updateReferenceToc()})},{passive:true})
let searchEpoch=0
async function search(){
  const epoch=++searchEpoch
  const terms=input.value.trim().toLowerCase().split(/\\s+/).filter(Boolean)
  const url=new URL(location.href)
  if(input.value)url.searchParams.set('q',input.value)
  else url.searchParams.delete('q')
  history.replaceState(null,'',url)
  searchStatus.hidden=true
  let fullSearch
  if(terms.length){
    try{fullSearch=(await loadReference()).searchText}
    catch{
      if(epoch!==searchEpoch)return
      for(const module of modules){module.hidden=false;for(const symbol of module.querySelectorAll('.api-symbol'))symbol.hidden=false}
      empty.hidden=true
      searchStatus.hidden=false
      updateReferenceToc()
      return
    }
  }
  if(epoch!==searchEpoch)return
  let visible=0
  for(const module of modules){
    let moduleVisible=0
    for(const symbol of module.querySelectorAll('.api-symbol')){
      const haystack=fullSearch?.get(symbol.id)??(terms.length?(symbol.querySelector("h3").textContent+" "+symbol.querySelector(".kind").textContent+" "+module.dataset.module).toLowerCase():"")
      const show=terms.every(term=>haystack.includes(term))
      symbol.hidden=!show
      if(show)moduleVisible+=1
    }
    module.hidden=moduleVisible===0
    visible+=moduleVisible
  }
  empty.hidden=visible!==0
  updateReferenceToc()
}
document.getElementById('retry-reference-search').onclick=search;
input.value=new URL(location.href).searchParams.get('q')??'';input.addEventListener('input',search);search();window.addEventListener('keydown',event=>{if(event.key==='/'&&!/input|textarea|select/i.test(document.activeElement?.tagName)){event.preventDefault();input.focus()}});applyLanguage()
`

const referenceCss = `.api-product-nav{display:flex;align-items:center;gap:2px}.api-product-nav a{padding:6px 9px;border-radius:7px;color:#5b6573;font-size:12px}.api-product-nav a:hover,.api-product-nav a.active{background:#eef2f7;color:#17212b}@media(max-width:920px){.api-product-nav{display:none}}.reference-shell{padding-top:60px}.reference-sidebar{position:fixed;top:60px;bottom:0;width:285px;padding:24px 20px;border-right:1px solid var(--line);background:#fff;overflow:auto}.reference-sidebar .version strong{display:block;font:13px Consolas,monospace;color:#26334a}.reference-sidebar nav{display:flex;flex-direction:column}.reference-sidebar nav a{padding:7px 9px;border-left:2px solid transparent;color:#526071;font-size:12px}.reference-sidebar nav a:hover{border-left-color:var(--blue);background:#f2f6ff;color:#174dbd}.reference-sidebar nav code{font-size:11px}.reference-main{display:block;max-width:1240px;margin-left:285px;padding:58px 54px 100px}.reference-main article{max-width:1060px;margin:auto}.reference-intro{padding-bottom:42px;margin-bottom:44px;border-bottom:1px solid var(--line)}.reference-intro .lead{margin-bottom:20px;padding:0;border:0}.primary-link{display:inline-flex;padding:10px 13px;border:1px solid #adc3f5;border-radius:6px;background:#f3f7ff;text-decoration:none}.api-search{width:min(500px,42vw);height:36px;display:flex;align-items:center;gap:9px;padding:0 11px;border:1px solid #d7dde7;border-radius:7px;background:var(--soft);color:#6d7787}.api-search input{min-width:0;flex:1;border:0;outline:0;background:transparent;font-size:13px}.api-search kbd{padding:2px 6px;border:1px solid #d8dee7;border-radius:4px;background:#fff;font:10px Consolas,monospace}.api-module{scroll-margin-top:82px}.module-header,.api-symbol>header{display:flex;align-items:flex-start;justify-content:space-between;gap:16px}.module-header h2{margin:0}.module-header h2 code{font-size:22px}.module-source{margin-top:7px;font-size:12px}.api-symbols{display:grid;gap:12px;margin-top:25px}.api-symbol{scroll-margin-top:82px;padding:18px 18px 12px;border:1px solid var(--line);border-radius:7px;background:#fff}.api-symbol:target{border-color:#78a0ff;box-shadow:0 0 0 3px #2863f014}.api-symbol>header>div{display:flex;align-items:center;gap:9px}.api-symbol h3{margin:0;font:600 16px Consolas,monospace;color:#1d2736}.kind{padding:3px 6px;border-radius:3px;background:#eef3ff;color:#2454b7;font:9px Consolas,monospace;text-transform:uppercase}.permalink{color:#a5acb6}.api-symbol pre{max-height:360px;margin:14px 0 8px;font-size:12px;white-space:pre-wrap}.source-path{margin:0;color:#9299a3;font:10px Consolas,monospace}#empty-state{padding:60px 20px;text-align:center}.api-symbol[hidden],.api-module[hidden]{display:none}@media(max-width:880px){.reference-sidebar{display:none}.reference-main{margin-left:0;padding:40px 20px 70px}.api-search{margin-left:auto;width:42px;justify-content:center}.api-search input,.api-search kbd{display:none}.api-search:focus-within{position:absolute;left:12px;right:12px;width:auto;background:#fff}.api-search:focus-within input,.api-search:focus-within kbd{display:block}}@media(max-width:880px){.api-search{width:min(180px,46vw)}.api-search input{display:block}.api-search kbd{display:none}}`

const apiLayoutCss = `
:root{--api-header:64px;--api-sidebar:256px;font-family:"Inter Variable",Inter,"Noto Sans SC","Microsoft YaHei UI","Segoe UI",Arial,sans-serif}
.topbar{height:var(--api-header);padding:0 24px;background:#fffffffa}
.brand{width:var(--api-sidebar);gap:8px}.brand img{width:25px;height:25px}.brand b{font-size:15px}.brand>span{font-size:11px}
.api-shell,.reference-shell{max-width:1536px;margin:0 auto;padding-top:var(--api-header)}
.api-sidebar,.reference-sidebar{top:var(--api-header);left:max(0px,calc((100vw - 1536px)/2));bottom:0;width:var(--api-sidebar);padding:24px 14px 24px 18px;background:#f8f9fb;overflow:auto}
.api-sidebar nav a,.reference-sidebar nav a{border-left:0;border-radius:6px;font-size:12px}.api-sidebar nav a:hover,.reference-sidebar nav a:hover{border-left:0;background:#eaf0ff}
.api-main,.reference-main{max-width:none;width:calc(100% - 304px);margin-left:304px;padding:32px 24px 96px}
.api-main article,.reference-main article{max-width:800px;margin:0}
.api-hero,.reference-intro{padding-bottom:26px}.api-hero h1,.reference-intro h1{font-size:32px;line-height:1.25}
.api-hero .lead,.reference-intro .lead{font-size:15px;line-height:1.7}
.wide-table{width:100%;max-width:none}.api-search-wrap,.api-search{width:min(430px,36vw)}
.api-method-list{display:grid;gap:0;margin-top:22px;border-top:1px solid #e3e8ed}
.api-method{padding:23px 0 25px;border-bottom:1px solid #e3e8ed;scroll-margin-top:82px}
.api-method:target{border-radius:6px;background:#f5f8ff;box-shadow:0 0 0 12px #f5f8ff}
.api-method-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px}
.api-method-head h3{margin:0;color:#182333;font-size:17px}.api-method-head code{font:600 17px/1.5 Consolas,monospace;overflow-wrap:anywhere}
.api-method-head>a{font-size:15px;color:#8c99a8}.api-method>p{margin:8px 0 12px;color:#536171;font-size:13px}
.api-method dl{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px;margin:0}
.api-method dl>div{min-width:0;padding:11px 13px;border:1px solid #e4e9ef;border-radius:6px;background:#f8fafc}
.api-method dt{margin-bottom:6px;color:#718093;font-size:11px}.api-method dd{margin:0;color:#25354a;font-size:12px;overflow-wrap:anywhere}.api-method dd code{font:12px/1.5 Consolas,monospace}
.api-toc{position:fixed;top:106px;left:calc(max(0px,(100vw - 1536px)/2) + 1160px);width:240px;max-height:calc(100vh - 126px);overflow:auto;display:flex;flex-direction:column;gap:9px;padding-left:18px;border-left:1px solid #e2e7ed;font-size:12px;color:#657182}
.api-toc b{margin-bottom:7px;color:#26323f}.api-toc a:hover{color:#1d56bc}.api-toc-methods{display:flex;flex-direction:column;gap:7px;padding-left:12px;border-left:1px solid #e5eaf0;color:#7a8694}
@media(max-width:1439px){.api-toc{display:none}}
@media(max-width:1023px){.api-sidebar,.reference-sidebar{display:none}.api-main,.reference-main{width:auto;margin-left:0;padding:32px 24px 80px}.api-main article,.reference-main article{max-width:800px;margin:0 auto}}
@media(max-width:767px){.topbar{height:64px;padding:0 16px}.brand{width:auto}.top-links{margin-left:auto;gap:10px}.top-links>a{display:none}.api-search-wrap,.api-search{width:min(170px,42vw)}.api-main,.reference-main{padding:26px 16px 72px}.framework-grid,.advanced-grid,.api-method dl{grid-template-columns:1fr}.wide-table{width:100%}}
`

const referenceTocCss = `
.reference-toc{gap:7px}.reference-toc>span{font:11px/1.45 Consolas,monospace;color:#8a95a2;overflow-wrap:anywhere}.reference-toc nav{display:flex;flex-direction:column;gap:2px;margin-top:6px}.reference-toc nav a{display:block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:5px 3px;color:#667486;text-decoration:none;font:11px/1.4 Consolas,monospace}.reference-toc nav a:hover{color:#1d56bc;background:#f3f7ff}
.symbol-import{display:flex;align-items:center;justify-content:space-between;gap:12px;min-width:0;margin-top:15px;padding:10px 12px;border:1px solid #e0e6ed;border-radius:6px;background:#f8fafc}
.symbol-import code{font:12px/1.5 Consolas,monospace;overflow-wrap:anywhere}
.symbol-import button{flex:none;padding:5px 8px;border:1px solid #d7e1ed;border-radius:5px;background:#fff;color:#2454b7;font-family:inherit;font-size:11px;line-height:1.4;cursor:pointer}
.symbol-import button:hover,.symbol-import button:focus-visible{border-color:#89aaf0;background:#eef4ff}
.symbol-declaration{margin-top:10px}.symbol-declaration summary{width:max-content;cursor:pointer;color:#516275;font-size:12px}.symbol-declaration summary:hover{color:#1d56bc}
.symbol-declaration pre{max-width:100%;max-height:none;overflow:auto}.symbol-declaration pre code{overflow-wrap:anywhere}
.api-symbols{grid-template-columns:minmax(0,1fr)}.api-symbol,.api-module{min-width:0}.module-header h2,.module-source{overflow-wrap:anywhere}
.reference-search-status{display:flex;align-items:center;gap:12px;margin:0 0 24px;padding:12px 14px;border:1px solid #e8c69f;border-radius:7px;background:#fffaf3;color:#714c25;font-size:13px;line-height:1.5}.reference-search-status[hidden]{display:none}.reference-search-status button{flex:none;margin-left:auto;padding:5px 9px;border:1px solid #d7ab76;border-radius:5px;background:#fff;color:#714c25;font:inherit;cursor:pointer}.reference-search-status button:hover,.reference-search-status button:focus-visible{border-color:#8d5b27;background:#fff1de}
.symbol-import code{min-width:0}.api-symbol>header>div{min-width:0;flex-wrap:wrap}.api-symbol h3,.source-path{overflow-wrap:anywhere}.source-path{margin-top:10px}
`
const apiDocsPolish = `
.api-tree-label{margin:22px 8px 8px;color:#9099a7;font-size:11px;font-weight:600;letter-spacing:.04em;text-transform:uppercase}.api-sidebar nav a.active{background:#eaf0ff;color:#1d56bc;font-weight:600}.api-sidebar .reference-link{display:flex;justify-content:space-between;margin-top:4px;padding-top:9px;border-top:0;color:#526071}.api-breadcrumb{display:flex;align-items:center;gap:8px;margin-bottom:22px;color:#8793a1;font-size:12px}.api-breadcrumb a{color:#657386;text-decoration:none}.api-breadcrumb a:hover{color:#1d56bc}.api-breadcrumb strong{color:#25344b;font-weight:600}.api-hero-row{display:flex;align-items:flex-start;justify-content:space-between;gap:20px}.api-page-action{flex:none;border:1px solid #d7dee8;border-radius:7px;background:#fff;color:#596779;padding:7px 10px;font-size:12px;cursor:pointer}.api-page-action:hover{border-color:#9bb7f0;color:#1d56bc;background:#f7faff}.api-main section{padding-top:35px}.api-main section:first-of-type{padding-top:0}.api-main section>h2{margin-top:0;padding-top:0}.api-main section>h2::after{content:'';display:inline-block;width:26px;height:1px;margin:5px 0 0 9px;background:#9bb8f5}.api-toc-caption{margin:-2px 0 3px;color:#9aa5b2;font-size:11px}.api-toc a{padding:2px 0;color:#657182;text-decoration:none}.api-toc a.active{color:#1d56bc;font-weight:600}.api-toc a.active::before{content:'';display:inline-block;width:2px;height:13px;margin-right:7px;vertical-align:-2px;border-radius:2px;background:#2863f0}.api-toc-methods a{font-size:11px}
`
const outputs = new Map([
  ['api-reference.json', `${JSON.stringify(api, null, 2)}\n`],
  ['editor-api.json', `${JSON.stringify(editorApi, null, 2)}\n`],
  ['search-index.json', `${JSON.stringify(searchIndex, null, 2)}\n`],
  ['index.html', editorHtml],
  ['app.js', editorAppJs],
  ['style.css', `${editorCss}\n${apiLayoutCss}\n${apiDocsPolish}`],
  ['reference/api-reference.json', `${JSON.stringify(api, null, 2)}\n`],
  ['reference/index.html', referenceHtml.replace(/^[ \t]+$/gm, '')],
  ['reference/app.js', referenceAppJs],
  ['reference/style.css', `${referenceCss}\n${apiLayoutCss}\n${referenceTocCss}`],
])

async function listRelativeFiles(root, current = root) {
  if (!existsSync(current)) return []
  const files = []
  for (const entry of await readdir(current, { withFileTypes: true })) {
    const absolute = join(current, entry.name)
    if (entry.isDirectory()) files.push(...await listRelativeFiles(root, absolute))
    else files.push(relative(root, absolute).replaceAll('\\', '/'))
  }
  return files
}

async function writeOutputs(root) {
  await rm(root, { recursive: true, force: true })
  for (const [name, content] of outputs) {
    const destination = join(root, name)
    await mkdir(dirname(destination), { recursive: true })
    await writeFile(destination, content)
  }
}

async function verifyOutputs(root) {
  const stale = []
  for (const [name, content] of outputs) {
    const generated = await readFile(join(root, name), 'utf8').catch(() => null)
    if (generated !== content) stale.push(name)
  }
  for (const name of await listRelativeFiles(root)) if (!outputs.has(name)) stale.push(name)
  if (stale.length) {
    throw new Error(`Generated API documentation is incomplete:\n${[...new Set(stale)].sort().map(name => `- ${name}`).join('\n')}`)
  }
}

if (check) {
  if (outputArgument) {
    await verifyOutputs(outputRoot)
    console.log(`Verified generated Editor API and complete reference for ${modules.length} package exports.`)
  } else {
    const temporaryRoot = await mkdtemp(join(tmpdir(), 'kjdraw-api-docs-'))
    try {
      await writeOutputs(temporaryRoot)
      await verifyOutputs(temporaryRoot)
      console.log(`Generated and verified Editor API and complete reference for ${modules.length} package exports in a temporary directory.`)
    } finally {
      await rm(temporaryRoot, { recursive: true, force: true })
    }
  }
} else {
  await writeOutputs(outputRoot)
  console.log(`Built Editor API and complete reference for ${modules.length} package exports.`)
}
