export * from './format-tools-binary.js'
export * from './format-tools-shx.js'
export * from './format-tools-hpgl.js'
export * from './format-tools-transfer.js'
export * from './format-tools-text.js'

import type { KJDocument } from './document.js'
import { createDXFFileAdapter } from './dxf-adapter.js'
import { openDrawingPrintPreview } from './print-export.js'
import { encodeBinaryDXF, isBinaryDXF } from './format-tools-binary.js'
import { inspectShxFont, registerShxFont } from './format-tools-shx.js'
import { planTextConversion, splitText, vectorizeText } from './format-tools-text.js'
import { bindXref, importPaperLayout } from './format-tools-transfer.js'
import { readHPGL } from './format-tools-hpgl.js'

export interface KJFormatToolsOptions {
  root: HTMLElement | ShadowRoot
  getDocument(): KJDocument | null
  getSelection(): readonly string[]
  locale: 'zh-CN' | 'en'
  signal: AbortSignal
  canEdit(): boolean
  onApplied(): void
  operation: number
}

export function openFormatTools(options: KJFormatToolsOptions): HTMLDialogElement {
  const { root, operation: op, signal } = options,
    dom = root.ownerDocument
  const t = (zh: string, en: string) => (options.locale === 'zh-CN' ? zh : en)
  const titles = [
    t('本地加载 SHX 字库', 'Load a local SHX font'),
    t('文字转矢量', 'Vectorize text'),
    t('拆成单字', 'Split text'),
    t('二进制 DXF 读写', 'Binary DXF'),
    t('外参绑定成普通块', 'Bind an external reference'),
    t('跨文件导入布局', 'Import paper layout'),
    t('HPGL/2 转换', 'Convert HPGL/2'),
  ]
  const title = titles[op - 5]
  if (!title || signal.aborted) throw Error('Unknown or cancelled format operation')
  const drawing = options.getDocument(),
    revision = drawing?.revision,
    selection = options.getSelection()
  const dialog = dom.createElement('dialog')
  dialog.setAttribute('aria-label', title)
  dialog.className = 'kj-format-tools'
  dialog.style.cssText =
    'width:min(520px,88vw);max-height:85vh;padding:22px;border:1px solid #879994;border-radius:12px;background:Canvas;color:CanvasText;font:14px/1.55 system-ui;box-shadow:0 14px 60px #0003'
  const make = <T extends keyof HTMLElementTagNameMap>(
    tag: T,
    text = '',
    parent: HTMLElement = dialog,
  ) => {
    const node = dom.createElement(tag)
    node.textContent = text
    parent.append(node)
    return node
  }
  const close = make('button', t('关闭', 'Close'))
  close.type = 'button'
  close.style.float = 'right'
  close.onclick = () => dialog.close()
  make('h2', title).style.cssText = 'margin:0 0 12px;font-size:18px'
  const notes = [
    t(
      '仅本次会话使用。按文件名匹配文字样式，缺字时整段使用系统字体。',
      'Session only. Styles match by filename. Missing glyphs fall back to the system font for the run.',
    ),
    t(
      '选择一个文字对象。SHX 生成笔画，系统字体按 192 px 字号拟合轮廓。保留原文字。',
      'Select one text object. SHX uses strokes. System outlines are traced at 192 px. Original text is kept.',
    ),
    t(
      '将一个文字对象替换成可独立移动的单字，空格保留间距。',
      'Replace one text object with individual characters, retaining spaces as gaps.',
    ),
    t(
      '可下载当前图纸的二进制副本，也可检查本地 DXF 并转换编码。',
      'Download a binary copy of this drawing, or select a local DXF to inspect and transcode.',
    ),
    t(
      '选定已挂接外参和对应 DXF。按原插入点、旋转和比例绑定，并移除该挂接。',
      'Select the attached reference and its source DXF. Binding retains placement and removes the link.',
    ),
    t(
      '选择源 DXF 和布局。复制纸空间及依赖，视口查看当前模型。',
      'Choose a DXF and layout. Paper graphics and dependencies are copied. Viewports use the current model.',
    ),
    t(
      '绘图仪单位按 40 单位/mm 处理。曲线可离散化，导出前请核对未完整支持的指令。',
      '40 plotter units/mm. Arcs may be flattened. Check incomplete commands before export.',
    ),
  ]
  make('p', notes[op - 5])
  const controls = make('div'),
    preview = make('div'),
    summary = make('output'),
    actions = make('div')
  controls.style.cssText = actions.style.cssText =
    'display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin:10px 0'
  summary.style.cssText = 'display:block;white-space:pre-wrap;overflow-wrap:anywhere'
  summary.setAttribute('aria-live', 'polite')
  const message = (value: string) => {
    summary.textContent = value
  }
  const adapter = createDXFFileAdapter()
  const stale = () =>
    signal.aborted ||
    !dialog.open ||
    options.getDocument() !== drawing ||
    drawing?.revision !== revision
  let generation = 0,
    busy = false
  const report = (error: unknown) => message(error instanceof Error ? error.message : String(error))
  const button = (label: string, work: () => unknown, edit = false) => {
    const b = make('button', label, actions)
    b.type = 'button'
    b.style.cssText = 'padding:7px 12px;border:1px solid #73948d;border-radius:6px;cursor:pointer'
    b.disabled = edit && !options.canEdit()
    b.onclick = async () => {
      if (busy) return
      busy = true
      b.disabled = true
      try {
        if (stale() || (edit && !options.canEdit()))
          throw Error(
            t(
              '图纸已更改或只读，请重新打开。',
              'Drawing changed or is read-only. Reopen this tool.',
            ),
          )
        await work()
        if (edit || op === 5) {
          if (!signal.aborted && options.getDocument() === drawing) options.onApplied()
          dialog.close()
        }
      } catch (error) {
        report(error)
      } finally {
        busy = false
        b.disabled = edit && !options.canEdit()
      }
    }
    return b
  }
  const save = (file: string, data: string | Uint8Array) => {
    if (stale()) return
    const url = URL.createObjectURL(
      new Blob([typeof data === 'string' ? data : data.slice().buffer], {
        type: 'application/octet-stream',
      }),
    )
    const link = dom.createElement('a')
    link.href = url
    link.download = file
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 30000)
  }
  const showPaths = (paths: number[][][]) => {
    preview.replaceChildren()
    const canvas = make('canvas', '', preview)
    canvas.width = 800
    canvas.height = 250
    canvas.style.cssText = 'display:block;width:100%;background:#f5f8f8;border-radius:6px'
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    let l = Infinity,
      b = Infinity,
      r = -Infinity,
      h = -Infinity
    for (const line of paths)
      for (const v of line) {
        l = Math.min(l, v[0]!)
        b = Math.min(b, v[1]!)
        r = Math.max(r, v[0]!)
        h = Math.max(h, v[1]!)
      }
    const s = Math.min(750 / Math.max(1e-9, r - l), 210 / Math.max(1e-9, h - b))
    ctx.lineWidth = 2
    ctx.strokeStyle = '#08685d'
    ctx.beginPath()
    for (const line of paths)
      line.forEach(([x, y], i) => {
        const u = 400 + (x! - (l + r) / 2) * s,
          v = 125 - (y! - (b + h) / 2) * s
        if (i) ctx.lineTo(u, v)
        else ctx.moveTo(u, v)
      })
    ctx.stroke()
  }
  const choose = (items: [string, string][], label: string, parent: HTMLElement = controls) => {
    const select = make('select', '', parent)
    select.setAttribute('aria-label', label)
    select.style.maxWidth = '100%'
    for (const [id, name] of items) make('option', name, select).value = id
    return select
  }
  root.append(dialog)
  const abort = () => {
    dialog.close()
    dialog.remove()
  }
  signal.addEventListener('abort', abort, { once: true })
  dialog.addEventListener(
    'close',
    () => {
      generation++
      signal.removeEventListener('abort', abort)
      dialog.remove()
    },
    { once: true },
  )
  dialog.showModal()
  try {
    if (op === 6 || op === 7) {
      if (!drawing || selection.length !== 1)
        throw Error(t('请先选择一个文字对象。', 'Select one text entity first.'))
      const id = selection[0]!,
        plan = planTextConversion(drawing, id, op === 6 ? 'vectorize' : 'split')
      if (op === 6)
        showPaths(
          plan.parts.map(({ payload }) => {
            const path = payload.vertices as number[][]
            return payload.closed ? [...path, path[0]!] : path
          }),
        )
      else
        make(
          'p',
          plan.parts
            .slice(0, 128)
            .map((p) => p.payload.text)
            .join('  ·  '),
          preview,
        ).style.overflowWrap = 'anywhere'
      message(
        t(
          '可见字符 ' + plan.count + '，生成对象 ' + plan.parts.length,
          'Visible characters ' + plan.count + ' • New objects ' + plan.parts.length,
        ),
      )
      button(
        op === 6 ? t('确认添加矢量', 'Add vectors') : t('确认拆分', 'Split text'),
        () => (op === 6 ? vectorizeText(drawing, id) : splitText(drawing, id)),
        true,
      )
      return dialog
    }
    const xrefs =
      op === 9 && drawing
        ? choose(
            Object.entries(drawing.snapshot().resources.externalReferences).map(([id, v]) => [
              id,
              String((v as { name?: string }).name ?? id),
            ]),
            t('已挂接外参', 'Attached reference'),
          )
        : null
    if (op === 9 && !xrefs?.value) throw Error(t('请先挂接外参。', 'Attach a reference first.'))
    const file = make('input', '', controls)
    file.type = 'file'
    file.accept = op === 5 ? '.shx' : op === 11 ? '.plt,.hpgl,.hp2,.hpg,.prn' : '.dxf'
    file.setAttribute('aria-label', title)
    file.style.maxWidth = '100%'
    if (op === 8 && drawing)
      button(t('下载当前图纸的二进制 DXF', 'Download current drawing as binary DXF'), async () =>
        save('drawing-binary.dxf', encodeBinaryDXF(await adapter.write!(drawing, {}))),
      )
    file.onchange = async () => {
      const n = ++generation,
        source = file.files?.[0]
      preview.replaceChildren()
      actions.replaceChildren()
      if (!source) return
      try {
        message(t('正在读取…', 'Reading…'))
        if (source.size > 64 * 1024 ** 2)
          throw Error(t('文件超过 64 MiB。', 'File exceeds 64 MiB.'))
        const bytes = new Uint8Array(await source.arrayBuffer()),
          base = source.name.replace(/\.[^.]*$/, '')
        if (n !== generation || stale()) return
        if (op === 5) {
          const info = inspectShxFont(source.name, bytes)
          showPaths(info.paths)
          message(info.name + ' · ' + info.glyphCount + t(' 个字形', ' glyphs'))
          button(t('确认加载至当前会话', 'Load for this session'), () =>
            registerShxFont(source.name, bytes),
          )
          return
        }
        const plot = op === 11 ? await readHPGL(bytes) : null
        const src = plot?.document ?? (await adapter.read!(bytes, { signal }))
        if (n !== generation || stale()) return
        const description = src.listEntities().length + t(' 个对象', ' entities')
        message(description)
        if (op === 11 && plot) {
          if (plot.warnings.length)
            message(
              description +
                t('\n未完整支持的指令 ', '\nIncomplete commands ') +
                plot.warnings.join(', '),
            )
          button(t('下载 DXF', 'Download DXF'), async () =>
            save(base + '.dxf', await adapter.write!(src, {})),
          )
          button(t('打印预览 / 另存为 PDF', 'Print preview / Save as PDF'), () =>
            openDrawingPrintPreview(src, {
              layoutId: src.spaces.activeLayoutId,
              locale: options.locale,
            }),
          )
        } else if (op === 8) {
          const binary = isBinaryDXF(bytes)
          message((binary ? 'Binary DXF' : 'ASCII DXF') + ' · ' + description)
          button(
            binary
              ? t('下载文本 DXF', 'Download ASCII DXF')
              : t('下载二进制 DXF', 'Download binary DXF'),
            async () => {
              const ascii = await adapter.write!(src, {})
              save(
                base + (binary ? '-ascii' : '-binary') + '.dxf',
                binary ? ascii : encodeBinaryDXF(ascii),
              )
            },
          )
        } else if (op === 9 && drawing && xrefs) {
          button(
            t('确认绑定并移除挂接', 'Bind and remove link'),
            () => bindXref(drawing, xrefs.value, src),
            true,
          )
        } else if (op === 10 && drawing) {
          const layouts = src.spaces.layoutIds
            .map((id) => src.getObject(id)!)
            .filter((r) => src.spaces.paperSpaceIds.includes(String(r.payload.blockRecordId)))
          if (!layouts.length)
            throw Error(t('源文件没有纸空间布局。', 'No paper layouts in source.'))
          const layout = choose(
            layouts.map((r) => [r.id, String(r.name)]),
            t('源布局', 'Source layout'),
            preview,
          )
          layout.onchange = () =>
            message(
              String(
                src.getObject(String(src.getObject(layout.value)?.payload.blockRecordId))?.payload
                  .entityIds?.length ?? 0,
              ) + t(' 个纸空间对象', ' paper entities'),
            )
          layout.dispatchEvent(new Event('change'))
          button(
            t('确认导入布局', 'Import layout'),
            () => importPaperLayout(drawing, src, layout.value),
            true,
          )
        }
      } catch (error) {
        if (n === generation) report(error)
      }
    }
  } catch (error) {
    report(error)
  }
  return dialog
}
