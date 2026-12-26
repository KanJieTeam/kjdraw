import { readdir, readFile, stat } from 'node:fs/promises'
import { resolve, relative, extname, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
const root = fileURLToPath(new URL('../', import.meta.url))
const failures = []
const publicBenchmarkReports = new Set(['docs/benchmarks/deepseek-2026-09-28.md', 'docs/benchmarks/deepseek-2026-09-29.md', 'docs/benchmarks/cross-model-2026-09-29.md', 'docs/benchmarks/multi-round-editor-soak.md', 'docs/benchmarks/token-efficiency-protocol.md', 'docs/benchmarks/token-efficiency-pilot-2026-09-29.md', 'docs/benchmarks/multiround-correctness-protocol.md', 'docs/benchmarks/hosted-ai-smoke-2026-10-06.md'])
const publicBenchmarkIndices = new Set(['docs/benchmarks/evidence/2026-09-28-deepseek-flash/README.md', 'docs/benchmarks/evidence/2026-09-29-deepseek-flash/README.md', 'docs/benchmarks/evidence/2026-09-29-cross-model/README.md', 'docs/benchmarks/evidence/2026-09-29-token-efficiency/README.md'])
// Explicitly reviewed synthetic hosted results, including harness failures.
// Freeze exact UTF-8/LF content; do not broadly permit development archives.
const benchmarkHashes = new Map([
  ['docs/benchmarks/evidence/2026-10-06-hosted-ai-smoke/circle-01.json', '8bc28acb34cd1284875ecf793e367192f4966f2189fffa6b908686acf35cda89'],
  ['docs/benchmarks/evidence/2026-10-06-hosted-ai-smoke/geology-01.json', 'd5cdb4659ebbe4dc0a88eedf9c872496c0f27e8ce4415635268b7e1a33076366'],
  ['docs/benchmarks/evidence/2026-10-06-hosted-ai-smoke/geology-02.json', '364627d29001ea76a63607878ac87a3d335ca744b5230789354a473dfc8515bb'],
  ['docs/benchmarks/evidence/2026-10-06-hosted-ai-smoke/geology-03.json', '5ce87c7ee4b19bcf7ad04a326f6b15224e9dba07beaba20d2ae9b22bc7822af2'],
  ['docs/benchmarks/evidence/2026-10-06-hosted-ai-smoke/geology-04.json', '37a4355d11fd8c3bf274baf5c6d83ffb99ca9cd91e9df860c938b2bc25713ca5'],
  ['docs/benchmarks/evidence/2026-10-06-hosted-ai-smoke/geology-05.json', '75ca545b88ad4359f211cf13e436625c55e5c06effc35dfbb35527c76ff49799'],
  ['docs/benchmarks/evidence/2026-10-06-hosted-ai-smoke/natural-language-03.json', '5b419e6cbeaa8f3bf0235664df8530d28f37874938e462541e41eaee36d5919f'],
  ['docs/benchmarks/evidence/2026-10-06-hosted-ai-smoke/all-runnable-01.json', 'aa37110c3477cfbc1d41b9f1cafd3dad37c76288715f373235fa36ecb41f25ff'],
  ['docs/benchmarks/evidence/2026-10-06-hosted-ai-smoke/native-query-identity-01.json', 'b8a2e7f5e871ae7b5df4ae4338390cbd11d08bf3ca42b2c2a1c3467b9d080eef'],
])
for (const index of publicBenchmarkIndices) {
  const content = await readFile(resolve(root, index), 'utf8')
  for (const [, name, digest] of content.matchAll(/^\| `([^`/\\]+\.zip)` \|[^\r\n]*\| `([0-9a-f]{64})` \|$/gm)) benchmarkHashes.set(`${dirname(index).replaceAll('\\', '/')}/${name}`, digest)
}
async function walk(dir = '') {
  const paths=[]
  for(const e of await readdir(resolve(root,dir),{withFileTypes:true})){
    if(['.git','.cache','node_modules','dist','target','test-results','playwright-report'].includes(e.name))continue
    const p=dir?`${dir}/${e.name}`:e.name
    if(e.isSymbolicLink())failures.push(`Symbolic link is not allowed in release: ${p}`)
    else if(e.isDirectory())paths.push(...await walk(p));else paths.push(p)
  }return paths
}
const files=await walk()
for(const required of ['LICENSE','NOTICE','README.md','README.en.md','CONTRIBUTING.md','SECURITY.md','SECURITY_ARCHITECTURE.md','docs/assets/hero.svg','docs/assets/mark.svg','docs/capability-matrix.md','docs/deployment.md','docs/open-source-boundary.md','web/public/kjcore/kjcore.wasm'])if(!files.includes(required))failures.push(`Missing ${required}`)
for(const p of files){
  if(/^docs\/product(?:\/|$)|^docs\/audits\/.*\d{4}-\d{2}-\d{2}/.test(p) || p.startsWith('docs/benchmarks/') && !publicBenchmarkReports.has(p) && !publicBenchmarkIndices.has(p) && !benchmarkHashes.has(p))failures.push(`Internal development material must remain outside the public repository: ${p}`)
  if(benchmarkHashes.has(p)){
    const bytes=await readFile(resolve(root,p))
    const hashedBytes = p.endsWith('.json') ? Buffer.from(bytes.toString('utf8').replaceAll('\r\n', '\n'), 'utf8') : bytes
    if(bytes.length>5_000_000 || createHash('sha256').update(hashedBytes).digest('hex')!==benchmarkHashes.get(p))failures.push(`Public benchmark archive size or SHA-256 mismatch: ${p}`)
  }
  if(/(^|\/)(storage|server|vendor|\.env)(\/|$)|\.(mdb|accdb|docx|dwg|exe|dll|pfx|pem)$/i.test(p))failures.push(`Excluded release path: ${p}`)
  if(!['.md','.json','.js','.mjs','.ts','.tsx','.rs','.toml','.yml','.yaml','.html','.css','.svg'].includes(extname(p)))continue
  const text=await readFile(resolve(root,p),'utf8')
  if(/-----BEGIN [A-Z ]*PRIVATE KEY-----|\bgh[pousr]_[A-Za-z0-9]{30,}|\bgithub_pat_[A-Za-z0-9_]{40,}/.test(text))failures.push(`Credential-shaped content: ${p}`)
  if(p!=='scripts/check.mjs'&&extname(p)!=='.md'&&/(?:KJDrawAssets|[A-Z]+DrawAssets|[A-Z]+_REVERSE|[A-Z]:\\product\\|\/product-ai\/tools\/kjdraw)/i.test(text))failures.push(`Downstream implementation reference in public code: ${p}`)
  if(extname(p)==='.md'){
    const links=[...text.matchAll(/\]\(([^)]+)\)/g),...text.matchAll(/(?:src|href)="([^"]+)"/g)].map(m=>m[1])
    for(let link of links){if(/^(https?:|mailto:|#)/.test(link))continue;link=decodeURIComponent(link.split(/[?#]/)[0]);if(!link)continue;const dest=resolve(root,p,'..',link);if(relative(root,dest).startsWith('..')){failures.push(`Link escapes repository: ${p} → ${link}`);continue}try{await stat(dest)}catch{failures.push(`Broken link: ${p} → ${link}`)}}
  }
}
for(const p of benchmarkHashes.keys())if(!files.includes(p))failures.push(`Missing public benchmark archive: ${p}`)
const pkg=JSON.parse(await readFile(resolve(root,'packages/kjdraw-sdk/package.json'),'utf8'))
const rootPkg=JSON.parse(await readFile(resolve(root,'package.json'),'utf8'))
const lockfile=JSON.parse(await readFile(resolve(root,'package-lock.json'),'utf8'))
if(pkg.license!=='Apache-2.0')failures.push('SDK license mismatch')
if(pkg.version!==rootPkg.version)failures.push(`Release version mismatch: root ${rootPkg.version}, SDK ${pkg.version}`)
if(pkg.dependencies && Object.keys(pkg.dependencies).length)failures.push('Review added SDK runtime dependencies and notices')
for(const path of Object.keys(lockfile.packages??{})){
  if(path.includes('.pnpm/')||/^[A-Za-z]:[\\/]/.test(path))failures.push(`Non-portable package-lock path: ${path}`)
}
function exportTargets(value){
  if(typeof value==='string')return [value]
  if(!value||typeof value!=='object')return []
  return Object.values(value).flatMap(exportTargets)
}
for(const path of exportTargets(pkg.exports)){try{await stat(resolve(root,'packages/kjdraw-sdk',path))}catch{failures.push(`Missing SDK export: ${path}`)}}
if(failures.length){console.error(failures.join('\n'));process.exit(1)}
console.log(`Release checks passed: ${files.length} files; local links, exports, excluded paths and credential patterns checked.`)
