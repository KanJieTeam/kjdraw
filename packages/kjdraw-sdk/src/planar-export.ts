import { KJValidationError } from './errors.js'
import { KJDocument } from './document.js'
import { createDXFFileAdapter } from './dxf-adapter.js'
import { createKJDFileAdapter } from './kjd-adapter.js'
import { comparePlanarContourReadback, computePlanarContours, type KJPlanarContour, type KJPlanarContourGeometry, type KJPlanarContourRequest, type KJPlanarReadbackReport, type KJContourBackendOptions } from './planar-contours.js'

export interface KJCheckedContourExport {
  readonly format: 'DXF' | 'KJD'
  readonly units: string
  readonly data: string
  readonly geometry: KJPlanarContourGeometry
  readonly readback: KJPlanarReadbackReport
}

/** Return a standalone drawing only after reopening and checking all
 * oriented XY cycles, multiplicities, bulges and canonical drawing units. */
export async function exportCheckedPlanarContours(
  input: KJPlanarContourRequest,
  format: 'DXF' | 'KJD',
  units: string,
  options: KJContourBackendOptions = {},
): Promise<KJCheckedContourExport> {
  if (format !== 'DXF' && format !== 'KJD') throw new KJValidationError('Expected DXF or KJD output')
  if (typeof units !== 'string' || !units.trim()) throw new KJValidationError('Expected explicit drawing units')
  const geometry = await computePlanarContours(input, options)
  const doc = KJDocument.create({ units })
  if (geometry.contours.length) {
    await doc.transact('Create native contour boundaries', tx => {
      for (const ring of geometry.contours) {
        const vertices = ring.vertices.map(({ point, bulge }) => ({ point: [...point], bulge: bulge ?? 0 }))
        tx.createEntity('LWPOLYLINE', { closed: true, vertices })
      }
    })
  }
  const adapter = format === 'DXF' ? createDXFFileAdapter() : createKJDFileAdapter()
  const context = format === 'DXF' ? { format, version: '2018' } : { format }
  const data = await adapter.write!(doc, context)
  const reopened = await adapter.read!(data, context)
  const fail = (reason: string): never => {
    throw new KJValidationError('Contour readback failed for ' + format + ' (' + reason + ')', { code: 'validation_failed', format })
  }
  if (reopened.header.units !== units) fail('units')
  const contours = reopened.listEntities().map(({ type, payload }) => {
    if (type !== 'LWPOLYLINE' || payload.closed !== true || !Array.isArray(payload.vertices)) return fail('polyline')
    return { closed: true, vertices: payload.vertices } as KJPlanarContour
  })
  const report = comparePlanarContourReadback(geometry.contours, contours)
  if (report.status !== 'verified_checked') fail('oriented cycles')
  const readback = Object.freeze({ ...report,
    checksPassed: Object.freeze([...report.checksPassed, 'units']),
    omitted: Object.freeze(report.omitted.filter(name => name !== 'units')),
  })
  return Object.freeze({ format, units, data, geometry, readback })
}
