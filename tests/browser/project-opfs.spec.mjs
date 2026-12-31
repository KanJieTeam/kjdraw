import { test, expect } from '@playwright/test'

test('large OPFS backup survives interrupted replacement and reopens with live design bindings', async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName !== 'chromium',
    'This test exercises the Chromium OPFS writable-stream path',
  )
  test.setTimeout(180000)
  await page.goto('/packages/kjdraw-sdk/src/version.js')
  const result = await page.evaluate(
    async (count) => {
      const {
        KJDocument,
        createEntityBatch,
        dimensionDriveDefinition,
        createDesignRelations,
        updateDesignRelations,
        openKjpPackage,
        prepareKjpPackage,
      } = await import('/packages/kjdraw-sdk/src/index.js')
      const root = await navigator.storage.getDirectory()
      const name = 'kjdraw-' + crypto.randomUUID()
      const dir = await root.getDirectoryHandle(name, { create: true })
      try {
        const doc = KJDocument.create({ documentId: 'floor', units: 'millimeter' })
        await doc.transact('Survey', (transaction) => {
          const entities = Array.from({ length: count }, (_, i) => ({
            type: 'LINE',
            options: { id: 'line' + i },
            payload: { start: [1e7, i, 0], end: [1e7 + 10, i, 0] },
          }))
          createEntityBatch({ document: doc, transaction }, { entities })
        })
        await doc.transact('Dimension', (tx) =>
          createDesignRelations(
            doc,
            tx,
            'Spacing',
            dimensionDriveDefinition(doc, {
              driverId: 'line0',
              dependents: [{ id: 'line1', relationship: 'parallel' }],
            }),
            'spacing',
          ),
        )
        const file = await dir.getFileHandle('project.kjp', { create: true })
        const save = async (cancel) => {
          const controller = new AbortController()
          const plan = await prepareKjpPackage(
            { drawings: [doc], projectId: 'site' },
            {
              signal: controller.signal,
              async stageDrawing({ metadata, batches }) {
                const stage = await dir.getFileHandle('floor.tmp', { create: true })
                const stream = await stage.createWritable()
                try {
                  await stream.write(metadata.slice(0, -2))
                  let first = true
                  for (const batch of batches) {
                    await stream.write((first ? '' : ',') + batch.slice(1, -1))
                    first = false
                  }
                  await stream.write('}}')
                  await stream.close()
                  return stage.getFile()
                } catch (e) {
                  await stream.abort()
                  throw e
                }
              },
            },
          )
          const writer = await file.createWritable()
          let written = 0
          try {
            for await (const part of plan.chunks()) {
              await writer.write(part)
              written += part.byteLength
              if (cancel) controller.abort()
            }
            controller.signal.throwIfAborted()
            if (written !== plan.byteLength) throw new Error('Incomplete archive')
            await writer.close()
            return written
          } catch (err) {
            await writer.abort()
            if (cancel && err.name === 'AbortError' && written > 0 && written < plan.byteLength)
              return written
            throw err
          } finally {
            await dir.removeEntry('floor.tmp')
          }
        }
        const t0 = performance.now()
        const bytes = await save(false)
        const original = new Uint8Array(await (await file.getFile()).arrayBuffer())
        const saveMs = performance.now() - t0
        await doc.transact('Resize', (tx) =>
          updateDesignRelations(doc, tx, 'spacing', { length: 14 }),
        )
        const cancelledBytes = await save(true)
        const kept = new Uint8Array(await (await file.getFile()).arrayBuffer())
        const identical = original.length === kept.length && kept.every((n, i) => n === original[i])
        const t1 = performance.now()
        const restored = (await openKjpPackage(kept)).activeDocument
        const openMs = performance.now() - t1
        const ends = () =>
          ['line0', 'line1', 'line2'].map((id) => restored.getObject(id).payload.end[0] - 1e7)
        const before = ends()
        await restored.transact('Edit after reopen', (tx) =>
          updateDesignRelations(restored, tx, 'spacing', { length: 17 }),
        )
        const after = ends()
        await restored.undo()
        const remaining = []
        for await (const n of dir.keys()) remaining.push(n)
        return {
          bytes,
          saveMs,
          openMs,
          cancelledBytes,
          identical,
          remaining,
          before,
          after,
          undo: ends(),
          count: restored.listEntityIds().length,
        }
      } finally {
        await root.removeEntry(name, { recursive: true })
      }
    },
    Number(process.env.KJDRAW_BACKUP_ENTITIES ?? 5000),
  )
  console.log('OPFS', JSON.stringify(result))
  expect(result.identical).toBe(true)
  expect(result.count).toBe(Number(process.env.KJDRAW_BACKUP_ENTITIES ?? 5000))
  expect(result.cancelledBytes).toBeLessThan(result.bytes)
  expect(result.remaining).toEqual(['project.kjp'])
  expect(result.before).toEqual([10, 10, 10])
  expect(result.after).toEqual([17, 17, 10])
  expect(result.undo).toEqual(result.before)
})
