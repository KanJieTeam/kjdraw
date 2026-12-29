import type { KJDocument } from './document.js'
import { KJValidationError } from './errors.js'
import { deepFreeze, stableHash } from './utils.js'
import { bulgedArea } from './geometry/bulged-area.js'
import { quadraticRounder } from './geometry/dyadic-ratio.js'
import { dyadic } from './geometry/planar-certificate.js'
import { previewAlgebraicNetwork, type KJNetworkOptions, type KJNetworkPreview, type KJNetworkSource } from './planar-contours.js'

export interface KJRegionVertex {
  readonly x: number
  readonly y: number
  /** Signed tangent of one quarter of the sweep to the next vertex. */
  readonly bulge: number
  /** Original circle [cx,cy,r] or bulge [ax,ay,bx,by,m] for boundary picks. */
  readonly nativeArc?: readonly [number,number,number] | readonly [number,number,number,number,number]
}
export interface KJRegionRing {
  readonly vertices: readonly KJRegionVertex[]
  readonly sourceIds: readonly string[]
  readonly area: number
}
interface Checked {
  readonly status: 'verified_checked'
  readonly checksPassed: readonly string[]
  readonly sourceIds: readonly string[]
  readonly sourceEntityIds: readonly string[]
}
export interface KJDrawingRegion extends Checked {
  readonly id: string
  readonly outer: KJRegionRing
  readonly outerArea: number
  readonly holes: readonly KJRegionRing[]
  readonly netArea: number
}
export interface KJRegionReport extends Checked {
  readonly documentId: string
  readonly revision: number
  readonly units: string
  readonly regions: readonly KJDrawingRegion[]
  readonly stats: { readonly openEnds: number; readonly vertices: number; readonly edges: number; readonly closedRegions: number }
}
export interface KJRegionRequest {
  readonly ids?: readonly string[]
  readonly expectedRevision: number
}
function refuse(reason: string, code='precision_exhausted'): never {
  throw new KJValidationError(reason,{ status:'refused', code, reason })
}
type XY = readonly [number,number]
function arcPart(source: KJNetworkSource, a: XY, b: XY, backwards: boolean): number {
  let x: number, y: number, sign: number, maxSweep: number
  // Keep centres local to the first endpoint to avoid large world-coordinate sums.
  if ('center' in source) {
    x=source.center[0]-a[0]
    y=source.center[1]-a[1]
    sign=source.clockwise?-1:1
    maxSweep=Math.PI
  } else {
    const m=source.bulge
    if (!m) return 0
    const {start:p,end:q}=source
    const from=backwards?q:p, to=backwards?p:q
    if (a[0]===from[0] && a[1]===from[1] && b[0]===to[0] && b[1]===to[1]) return backwards?-m:m
    const dx=q[0]-p[0],dy=q[1]-p[1],k=(1/m-m)/4
    x=(p[0]-a[0])+dx/2-dy*k
    y=(p[1]-a[1])+dy/2+dx*k
    sign=Math.sign(m)
    maxSweep=4*Math.atan(Math.abs(m))
  }
  if (backwards) sign=-sign
  const dx=b[0]-a[0],dy=b[1]-a[1],r=Math.hypot(x,y),chord=Math.hypot(dx,dy)
  const error=32*Number.EPSILON*Math.max(...a.map(Math.abs),...b.map(Math.abs),r)
  if (!Number.isFinite(r) || !r || Math.abs(Math.hypot(dx-x,dy-y)-r)>error || chord<=error)
    refuse('Arc endpoints cannot be resolved in drawing coordinates')
  const cross=sign*(y*dx-x*dy), dot=r*r-(x*dx+y*dy)
  let sweep=Math.atan2(cross,dot)
  if (sweep<0) sweep+=2*Math.PI
  if (!Number.isFinite(sweep) || sweep<=0 || sweep>maxSweep+error/r*4 || sweep>=2*Math.PI)
    refuse('Arc subdivision cannot be represented as a bulge')
  return sign*(sweep===Math.PI?1:Math.tan(sweep/4))
}

// A face can contain spurs and walks touching themselves at a vertex.
// Pop individual simple cycles when the walk revisits a vertex. A bridge
// followed in both directions borders the same face and contributes no area.
function regionsOf({graph:g,sourceIds}: KJNetworkPreview, scope:string): KJDrawingRegion[] {
  const coords=g.points.map(p=>{
    const round=quadraticRounder(BigInt(p.r),BigInt(p.w))
    return [round(BigInt(p.x),BigInt(p.u),g.exponent),round(BigInt(p.y),BigInt(p.v),g.exponent)] as const
  })
  const distinct=new Set<string>()
  for (const [x,y] of coords) {
    const key=x+','+y
    if (!Number.isFinite(x) || !Number.isFinite(y) || distinct.has(key))
      refuse('Distinct vertices cannot be represented in drawing coordinates')
    distinct.add(key)
  }
  const origin=(h:number)=>h&1?g.edges[h>>1]!.to:g.edges[h>>1]!.from
  // An edge belongs to two walks. Reconstructing the reverse from the
  // other endpoint can yield a different last bit and leave a hairline gap.
  const edgeBulges=new Float64Array(g.edges.length).fill(NaN)
  function ring(path:number[]) {
    const ids=new Set<string>()
    const vertices=path.map(h=>{
      const edge=g.edges[h>>1]!, use=edge.uses[0]!
      for (const u of edge.uses) ids.add(sourceIds[u.source]!)
      const source=g.sources[use.source]!,a=coords[origin(h)]!
      let m=edgeBulges[h>>1]!
      if (Number.isNaN(m)) {
        m=arcPart(source,coords[edge.from]!,coords[edge.to]!,use.reverse)
        edgeBulges[h>>1]=m
      }
      if (!m) return {x:a[0],y:a[1],bulge:0}
      const nativeArc: NonNullable<KJRegionVertex['nativeArc']>='center' in source
        ? [source.center[0],source.center[1],source.radius]
        : [source.start[0],source.start[1],source.end[0],source.end[1],source.bulge]
      return {x:a[0],y:a[1],bulge:h&1?-m:m,nativeArc}
    })
    const area=bulgedArea(vertices.map(v=>[v.x,v.y]),vertices.map(v=>v.bulge))
    if (!Number.isFinite(area) || !area) refuse('A region has no representable area')
    return {vertices,sourceIds:[...ids],area}
  }
  const result:KJDrawingRegion[]=[]
  for (const face of g.faces) {
    if (face.shell===null) continue
    const loops: KJRegionRing[]=[]
    for (const id of [face.shell,...face.holes]) {
      const stack:number[]=[],active=new Map<number,number>()
      for (const h of g.walks[id]!) {
        active.set(origin(h),stack.length)
        stack.push(h)
        const begin=active.get(origin(h^1))
        if (begin===undefined) continue
        const cycle=stack.splice(begin)
        for (const k of cycle) active.delete(origin(k))
        if (cycle.length===2 && cycle[0]===(cycle[1]!^1)) continue
        loops.push(ring(cycle))
      }
      if (stack.length) refuse('Incomplete region walk','validation_failed')
    }
    const shells=loops.filter(r=>r.area>0)
    if (shells.length!==1) refuse('Cannot isolate a single region shell','validation_failed')
    const outer=shells[0]!,holes=loops.filter(r=>r.area<0).map(r=>({...r,area:-r.area}))
    // Sum all signed loops before the single binary64 rounding. The
    // straight bridges to and from each hole cancel exactly in bulgedArea.
    let netArea=outer.area
    if (holes.length) {
      const points:[number,number][]=[],bulges:number[]=[]
      for (const loop of loops) {
        for (const v of loop.vertices) { points.push([v.x,v.y]); bulges.push(v.bulge) }
        const first=loop.vertices[0]!
        points.push([first.x,first.y],points[0]!)
        bulges.push(0,0)
      }
      netArea=bulgedArea(points,bulges)
    }
    if (!(netArea>0)) refuse('Cannot distinguish hole area from outer area')
    const ids=[...new Set(loops.flatMap(r=>r.sourceIds))]
    result.push({id:'region-'+scope+'-'+(result.length+1),outer,holes,outerArea:outer.area,netArea,sourceIds:ids,sourceEntityIds:ids,
      status:'verified_checked',checksPassed:[...topology,'positive-net-area']})
  }
  return result
}
const topology=['directed-coverage','vertex-order','face-ownership'] as const

/** Extract all bounded faces. Area is in squared drawing units on the
 * returned binary64 rings. Status describes the listed checks only. */
export async function extractRegions(document:KJDocument,input:KJRegionRequest,options:KJNetworkOptions={}):Promise<KJRegionReport> {
  const ids=input.ids??document.listEntities({ownerId:document.spaces.modelSpaceId})
    .filter(e=>['LINE','CIRCLE','ARC','LWPOLYLINE','POLYLINE'].includes(e.type)).map(e=>e.id)
  const preview=await previewAlgebraicNetwork(document,{ids,expectedRevision:input.expectedRevision},options)
  const {graph:g,revision,units}=preview
  const degree=new Uint32Array(g.points.length)
  for(const e of g.edges){degree[e.from]=degree[e.from]!+1;degree[e.to]=degree[e.to]!+1}
  const selected=[...new Set(preview.sourceIds)]
  const regions=regionsOf(preview,stableHash([document.id,revision,selected]))
  return deepFreeze({documentId:document.id,revision,units,regions,sourceIds:selected,sourceEntityIds:selected,
    status:'verified_checked' as const,checksPassed:topology,
    stats:{openEnds:degree.filter(n=>n===1).length,vertices:g.points.length,edges:g.edges.length,closedRegions:regions.length}})
}

function getRegion(report: KJRegionReport,id:string):KJDrawingRegion {
  return report.regions.find(r=>r.id===id)??refuse('Unknown region in this selection','invalid_input')
}
export function holesOf(report:KJRegionReport,id:string):readonly KJRegionRing[]{return getRegion(report,id).holes}
export function netArea(report:KJRegionReport,id:string):number{return getRegion(report,id).netArea}

// A projected bulge (e.g. tan(pi/8)) need not pass through all original
// drawing points. Also reject picks on the input support within this arc.
function onNativeArc(s:NonNullable<KJRegionVertex['nativeArc']>,x:number,y:number):boolean {
  const values=[x,y,...s].map(dyadic)
  const scale=Math.min(...values.map(z=>z[1]))
  const num=(i:number)=>values[i]![0]<<BigInt(values[i]![1]-scale)
  const ax=num(2)-num(0),ay=num(3)-num(1)
  if (s.length===3) return ax*ax+ay*ay===num(4)**2n
  const bx=num(4)-num(0),by=num(5)-num(1)
  const [m,e]=values[6]!,n=m<<BigInt(Math.max(0,e)),d=1n<<BigInt(Math.max(0,-e))
  return 2n*n*d*(ax*bx+ay*by)===(d*d-n*n)*(ax*by-ay*bx)
}

// Winding of each chord plus its circular segment. All signs below use
// exact integer arithmetic on the published binary64 ring. On a chord
// (not on the arc), use the same symbolic (+e,+e²) displacement for both.
function contains(ring:KJRegionRing,[x,y]:XY):boolean {
  let winding=0
  const vs=ring.vertices
  const boundary=()=>refuse('Point lies on a boundary. Pick inside a region.','boundary_point')
  for (let i=0;i<vs.length;i++) {
    const a=vs[i]!,b=vs[(i+1)%vs.length]!
    const vals=[a.x,a.y,b.x,b.y,x,y].map(dyadic)
    const scale=Math.min(...vals.map(q=>q[1]))
    const num=(i:number)=>vals[i]![0]<<BigInt(vals[i]![1]-scale)
    const ax=num(0)-num(4),ay=num(1)-num(5),bx=num(2)-num(4),by=num(3)-num(5)
    if ((!ax&&!ay)||(!bx&&!by)) boundary()
    const det=ax*by-ay*bx, dot=ax*bx+ay*by
    const side=det||(ay-by)||(bx-ax)
    if (ay<=0n && by>0n && side>0n) winding++
    if (by<=0n && ay>0n && side<0n) winding--
    if (!a.bulge) {
      if (!det && dot<=0n) boundary()
      continue
    }
    const [m,e]=dyadic(a.bulge),n=m<<BigInt(Math.max(0,e)),d=1n<<BigInt(Math.max(0,-e))
    const power=2n*n*d*dot-(d*d-n*n)*det
    if (side*n<0n) {
      if (!power || (a.nativeArc && det && onNativeArc(a.nativeArc,x,y))) boundary()
      if (power*n<0n) winding+=n>0n?1:-1
    }
  }
  return winding!==0
}

/** Return the containing bounded face or null for the unbounded exterior.
 * Points on shared boundaries are explicitly ambiguous. */
export function regionAt(report:KJRegionReport,point:XY):KJDrawingRegion|null {
  if (!Array.isArray(point)||point.length!==2||!Number.isFinite(point[0])||!Number.isFinite(point[1]))
    refuse('Expected a finite XY point','invalid_input')
  let found: KJDrawingRegion|null=null
  for (const r of report.regions) if (contains(r.outer,point)&&!r.holes.some(h=>contains(h,point))) {
    if (found) refuse('Ambiguous region after projection','validation_failed')
    found=r
  }
  return found
}
