---
slug: geometry
title.en: Inspect a drawing
title.zh: 图纸分析
summary.en: Find closed regions, preview a cut and check the DXF without leaving the editor.
summary.zh: 在编辑器里找闭合区域，预览开孔结果，检查 DXF 回读。
---
:::en
## Make a washer {#washer}

[Open the example](../../../examples/geometry/index.html). It starts with two concentric circles of radius 20 and 8 mm, plus a line through the center.

To try a fill first, check the net area of the two circles, then fill the ring. Its center should stay empty. Choose **Undo** to return to the three original objects before following the steps below. The region analysis in step 2 includes the dividing line.

1. Choose **Preview cut**. The outer circle comes first. The preview shows one outer ring, one hole and 1,055.5751 mm² of material. **Swap order** and preview again to see why the reverse cut is empty.
2. Choose **Close** and **Analyze regions** on the original drawing. The line divides the inner disk and the annulus into four bounded regions. The two ends outside the disk stay open.
3. Choose **Preview cut** again, then **Create contours**. The three sources remain. Two closed contours are added in one edit. **Undo** and **Redo** remove and restore both together.
4. Choose **Check DXF**. Five entities should reopen. Compare the listed checks with the [exchange limits](https://github.com/KanJieTeam/kjdraw/blob/main/docs/planar-contours.md) before delivery.

## Inspect your own drawing {#inspect}

In the live editor, select the objects, then choose **Inspect → Inspect drawing**. In an embedded editor, use **Inspect** on the toolbar. The drawing audit and DXF check work without a selection.

- **Regions** reads lines, arcs, circles and supported 2D polylines in the same space. It reports bounded regions, open ends, vertices and edges. It leaves gaps open.
- **Contours** previews offset, union, intersection or difference. Use supported closed lightweight polylines or circles with matching styles and explicit drawing units. For a Boolean operation select two objects. Check the handles before subtracting. Positive offset expands the region, negative contracts it.
- **Drawing audit** reports issues such as duplicates and short segments. An incomplete check or a truncated list needs review. It never deletes objects.
- **DXF check** writes and reopens ASCII DXF in memory using KJDraw. It checks counts, handles, layers and supported geometry. It cannot establish that another application will render or reopen the file identically.

When a preview is refused, check the geometry and units. If the selection or drawing changed, reopen the panel for a fresh preview. Read-only hosts can inspect without creating geometry.

## Open the panel from your app {#embed}

With an editor from [Quick start](../../latest/quickstart/), wait for it to be ready and select two supported entities in the canvas. Call this from your own button:

```js
editor.workbench.openInspection({
  view: 'contours',
  operation: 'difference',
  preview: true,
})
```

Use `view: 'network'`, `'audit'` or `'dxf'` for the other checks. For a custom host, import `openDrawingInspection` from `@kanjieteam/kjdraw` and supply `root`, `getDocument` and `getSelection`. Omit `apply` to disable writes. For a bundled app, serve the matching `src/assets/kjcontour.wasm` and configure the SDK's `contourBackend.wasmUrl`.

For a headless workflow, use `previewAlgebraicNetwork` or `previewPlanarContourEdit` from `@kanjieteam/kjdraw/planar-contours`. Keep the revision and geometry digest from the preview when applying an edit. See the [SDK example](https://github.com/KanJieTeam/kjdraw/tree/main/packages/kjdraw-sdk#cut-a-hole-and-check-the-dxf).
:::
:::zh
## 用两个圆画一个垫圈 {#washer}

[打开示例](../../../examples/geometry/index.html?lang=zh)。图纸上有两个半径分别为 20 和 8 毫米的同心圆，还有一条穿过圆心的直线。

先看两个圆算出的净面积，再填充圆环。中心孔应保持空白。点 **撤销** 回到原来的三个图元，再按下面的步骤试一次。第 2 步分析区域时会把穿过圆心的直线也算进去。

1. 点 **预览开孔**。外圆减内圆，得到一个外环、一个孔洞，材料面积为 1,055.5751 mm²。点 **交换顺序** 再预览，看看为什么反过来相减会得到空结果。
2. 关闭窗口，点 **分析闭合区域**。直线将内圆和圆环分别分成两半，共有四个闭合区域，伸出外圆的两个端点保持开放。
3. 再次点 **预览开孔**，确认后点 **生成轮廓**。原有三个图元保留，新增两个闭合轮廓。一次撤销或重做就能移除或恢复这两个轮廓。
4. 点 **检查 DXF 回读**，重开后应有五个图元。交付前请核对[支持范围](https://github.com/KanJieTeam/kjdraw/blob/main/docs/planar-contours.md)。

## 检查自己的图纸 {#inspect}

在线编辑器里选中对象后点 **测量 → 图纸分析**。在嵌入式编辑器里，点工具栏的 **图纸分析**。检查整张图纸或 DXF 回读时可以不选对象。

- **区域分析** 读取同一空间内的直线、圆弧、圆和支持的二维多段线，统计闭合区域、开放端点、顶点和边。缝隙不会自动闭合。
- **轮廓运算** 支持偏移、并集、交集和差集预览。请使用样式一致的闭合轻量多段线或圆，并先设置图纸单位。布尔运算选择两个对象，做差集时先看清对象编号和相减顺序。偏移正值外扩，负值内缩。
- **图纸检查** 列出重复对象、短边等问题。遇到检查上限或列表截断时需要继续复核。检查不会删除对象。
- **DXF 回读** 使用 KJDraw 在本机内存写出并重开 ASCII DXF，比对图元数量、句柄、图层和支持的几何字段。其他应用中的显示和复开效果还需单独验证。

如果预览被拒绝，请检查几何形状和单位。如果图纸或选择已变化，请重新打开面板预览。只读模式只提供检查和预览。

## 在自己的网页中打开面板 {#embed}

按[快速上手](../../latest/quickstart/?lang=zh)创建编辑器。等待加载完成，在画布上选好两个对象，然后在自己的按钮事件里调用：

```js
editor.workbench.openInspection({
  view: 'contours',
  operation: 'difference',
  preview: true,
})
```

其他检查可将 `view` 设为 `'network'`、`'audit'` 或 `'dxf'`。自定义宿主可从 `@kanjieteam/kjdraw` 导入 `openDrawingInspection`，提供 `root`、`getDocument` 和 `getSelection`。省略 `apply` 即可禁用写入。打包部署时，请托管同一版本的 `src/assets/kjcontour.wasm` 并配置 SDK 的 `contourBackend.wasmUrl`。

无需界面时，从 `@kanjieteam/kjdraw/planar-contours` 调用 `previewAlgebraicNetwork` 或 `previewPlanarContourEdit`。应用编辑时保留预览的修订号和几何摘要。参阅 [SDK 示例](https://github.com/KanJieTeam/kjdraw/tree/main/packages/kjdraw-sdk#cut-a-hole-and-check-the-dxf)。
:::
