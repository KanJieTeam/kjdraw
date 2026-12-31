# Review a replacement drawing

[Manhattan exercise](../examples/base-review/index.html) · [中文示例](../examples/base-review/index.html?lang=zh-CN) · [Sample provenance](../examples/base-review/README.md)

1. Open the current base in the model space. Choose **Compare bases** and provide the previous DXF, or call `workbench.openBaseReview(previousDocument)`.
2. Check the alignment before comparing the outlines. If needed, expand **Align with control points**, enter two or more pairs of old and new coordinates, then recalculate. The panel shows the fit RMS. The geometric agreement check still applies. Review the matched and unmatched counts. Split view shares the alignment. Only comparable geometry appears in the comparison, so also inspect the source for objects excluded from the review.
3. Inspect annotations near changes. Confirm each text you want on the new base, or use **Mark changes** to draw revision clouds around changed extents. Open **Revision clouds** to focus a group and preview its yellow outline. Deselect unwanted groups before confirming. These are separate edits. Undo reverses a batch.
4. Save to a new file and reopen it before handoff.

The comparison uses layer, entity type and planar geometry. It handles lines, arcs, circles and supported lightweight polylines. It can miss a style-only change. It accepts up to 100,000 objects per side and 4,096 vertices per polyline. A weak or ambiguous automatic alignment can stop the operation. Clouds enclose groups of differences, which may include unchanged objects. Transfer is limited to selected plain XY TEXT annotations on a review layer, up to 256 per batch. It does not migrate arbitrary dimensions, blocks or external references. Recompute after changing either document.

## Delivery

Use **Drawing tools** or `workbench.openProfessionalTool()`. Pin up to six tools. Right-click the ribbon to access them. Preferences use local browser storage when available.

| Tool | Operation | Check before delivery |
| --- | --- | --- |
| 1 | Export a self-contained HTML viewer with layer visibility, zoom and two-point measurement | Measurements use the drawing's units. Inspect the SVG export report. Share only with recipients allowed to see all included layers. |
| 45 | Tile the model at a given number of paper millimetres per drawing unit | Select A0 through A4, orientation, overlap and scale. Check the resulting sheet count. Print at actual size with browser headers and margins off. |
| 46 | Build an HTML atlas from closed LWPOLYLINE frames on one layer | Each sheet uses the rectangular extent of its frame. Limit 128 pages and 32 million SVG characters per set. |
| 47 | Fit a similarity transform from point pairs | Paste four numbers per row or import a headerless CSV or TSV. Check RMS and download individual residuals as CSV. Disable suspect pairs manually. Two distinct source points are required. There is no CRS transformation. |
| 48 | Choose a model layer and download a GeoPackage in the browser. For the alternative CLI, use Node.js 22.13+ with SQLite | Only XY points, lines and straight lightweight polylines already in EPSG 3857 or 4326. The browser writer limits output to 128 MiB. The CLI refuses unsupported geometry and existing output paths. |

```sh
node node_modules/@kanjieteam/kjdraw/bin/kjdraw-geopackage.mjs input.dxf streets.gpkg 3857 "Roads"
```

## 中文

先打开新版图纸，在模型空间选择「双图左右并排审阅」，载入旧版。核对对齐结果和排除项后，可选择需要迁移的单行批注，也可逐组定位、预览和勾选修订云线。需要手动配准时可录入多组控制点，核对均方根误差。图册可选 A0 到 A4、方向和拼页重叠宽度。GeoPackage 可在浏览器中直接选择图层和坐标系下载。每批可撤销。比较范围限于支持的二维几何，仍需人工核对文字、样式、外部参照和复杂块。打印图册前先按实际尺寸试打一页。
