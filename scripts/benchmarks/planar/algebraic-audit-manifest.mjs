// Fixed inventory shared by the writer and offline reader. The reader
// checks local verifier/fixture bytes. It checks only the presence and
// form of hashes for the unavailable subject and comparison programs.
// The manifest is not a signature or a complete SDK dependency closure.
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'

const offline=[
  'network-audit','audit-geometry','audit-faces','audit-angle','audit-degrees','audit-topology',
  'audit-section-proof','audit-disk-proof','audit-distance-proof',
  'audit-order-events','audit-order-proof',
  'audit-rotation-rays','audit-rotation-proof',
  'audit-route-proof','audit-correspondence-proof',
  'audit-region','audit-region-cases','audit-region-loops','audit-region-proof',
  'audit-round','audit-round-coordinate','audit-round-bulge','audit-round-embedding',
  'audit-round-proof','audit-round-summary','audit-round-contact',
  'audit-tangent','audit-tangent-labels','audit-tangent-proof',
  'audit-deflection','audit-deflection-proof','audit-deflection-angle','audit-deflection-angle-proof',
  'audit-line-bends','audit-line-obstruction',
  'audit-repair','audit-repair-system','audit-repair-system-proof',
  'audit-repair-bulge','audit-repair-bulge-proof','audit-repair-pair',
  'audit-repair-grid','audit-repair-cycle','audit-repair-cycle-proof','audit-repair-discrete',
  'audit-recovery','audit-recovery-search','audit-recovery-contact','audit-recovery-drift',
  'audit-recovery-matching','audit-recovery-matching-proof',
  'audit-recovery-wide','audit-recovery-expand','audit-recovery-chain','audit-recovery-shells',
  'audit-recovery-radius','audit-recovery-shell-proof',
  'audit-layout','audit-layout-pair','audit-layout-cycle','audit-layout-grid',
  'audit-layout-placements','audit-layout-pair-proof',
  'audit-sweep','audit-sweep-bound','audit-sweep-proof','audit-sweep-paths','audit-sweep-triangle',
  'audit-sweep-polygon','audit-sweep-arm','audit-sweep-forest','audit-sweep-rings','audit-sweep-fit',
  'audit-sweep-corner','audit-sweep-cross','audit-sweep-island','audit-sweep-select',
  'audit-sweep-bridge','audit-sweep-pendant',
  'audit-sweep-flex','audit-sweep-spokes','audit-sweep-transversal',
  'audit-sweep-auxiliary',
  'audit-sweep-closure','audit-sweep-lengths','audit-sweep-bearings',
  'audit-sweep-long-bearings',
  'audit-manifest','audit-suites','audit-replay','arc-cases','circle-cases',
  'network-cases','grid-network','section-network','tips-network','pencil-network',
  'concurrent-network','coaxial-network',
].map(name=>'./algebraic-'+name+'.mjs').concat('./orthogonal-network.mjs')
const subjects=['index.js','assets/kjcontour.wasm','planar-contours.js','geometry/contour-wasm.js',
  'geometry/algebraic-boundary.js','geometry/angular-interval.js','geometry/angular-cuts.js',
  'geometry/arc-angle-units.js','geometry/arc-certificate.js','geometry/planar-certificate.js']
  .map(name=>'../../../packages/kjdraw-sdk/src/'+name)
const files=[...offline,'./algebraic-audit-regression.mjs','./algebraic-network-check.mjs',
  './algebraic-graph-check.mjs','./algebraic-network-region-check.mjs',...subjects]
const hash=data=>createHash('sha256').update(data).digest('hex')
const fileHash=path=>hash(readFileSync(new URL(path,import.meta.url)))
export const version=()=>Object.fromEntries(files.map(path=>[path,fileHash(path)]))
export const fingerprint=inventory=>hash(JSON.stringify(inventory))

export function checkManifest(manifest) {
  if (!manifest || typeof manifest!=='object') throw new Error('invalid manifest')
  const {files:inventory,node,versionSha256}=manifest
  if (Object.keys(manifest).length!==3 || typeof node!=='string' ||
    !/^v\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(node) || !inventory ||
    Object.keys(inventory).length!==files.length || !files.every(path=>
      Object.hasOwn(inventory,path) && typeof inventory[path]==='string' &&
      /^[0-9a-f]{64}$/.test(inventory[path])) || fingerprint(inventory)!==versionSha256)
    throw new Error('invalid manifest')
  for (const path of offline) {
    if (inventory[path]!==fileHash(path))
      throw new Error('offline verifier or fixture changed: '+path)
  }
  return versionSha256
}
