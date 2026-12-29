---
slug: components
title.en: Embed drawing panels
title.zh: 嵌入图纸组件
summary.en: Connect a drawing summary, searchable entity list and local inspection to one editor.
summary.zh: 给网页中的同一个编辑器接入图纸统计、图元查找和图纸分析。
---
:::en
## Try the panels {#try}

[Open the interactive example](../../../examples/components/index.html). Select the six holes, locate a circle in the list and inspect the selection. Try a narrower window or switch the theme. Read-only mode keeps the drawing available for inspection.

In **Net area**, switch from **Through holes** to **Counterbores**. The center hole stays the same. The six wider openings leave less material on the counterbored face. Select the eight circles to see which outlines were measured. This is a projected area, not the volume removed.

- **Drawing summary** counts the drawing's live entities, including entities in block definitions. It shows units, revision, selection size and the distribution by type and layer.
- **Find entities** lists visible entities in the active space. Filter by type and layer or search for text and handles. Each page has up to 20 results. Choose one to replace the selection and center its bounds without changing the zoom. Unbounded objects may have no center.
- **Inspect drawing** opens [region, contour and file checks](../../latest/geometry/). Preview a contour operation before confirming it. A read-only editor cannot create contours.

The summary can count more objects than the list. For example, freezing a layer removes its contents from the list while the drawing still owns them.

## Connect to an editor {#mount}

Give the canvas a height. Place the side panels beside or below it. They subscribe to the same editor and can be removed separately.

```html
<div id="drawing" style="height: 540px"></div>
<aside id="stats"></aside>
<aside id="objects"></aside>
```

```js
import { createKJDrawEditor, createDrawingSummary, createEntityBrowser } from '@kanjieteam/kjdraw'

const editor = createKJDrawEditor('#drawing', { theme: 'light' })
await editor.ready
const stats = createDrawingSummary(document.getElementById('stats'), editor)
const objects = createEntityBrowser(document.getElementById('objects'), editor)

function unmount() {
  objects.dispose()
  stats.dispose()
  editor.dispose()
}
```

For a strict content security policy, put the height in a same-origin CSS file. Each panel accepts an optional third argument with `theme` and `locale`. Omit it to follow the editor. Call `refresh()` after external changes and `dispose()` on unmount. For [React](../../../examples/starters/react-browser/), return the cleanup function from the effect. In [Vue](../../../examples/starters/vue-browser/), use onUnmounted. A [plain JavaScript example](../../../examples/starters/vanilla-browser/) is available too.
:::
:::zh
## 试用组件 {#try}

[打开组件示例](../../../examples/components/index.html?lang=zh)。选中六个孔，从列表定位一个圆，再分析当前选择。可以缩窄窗口、切换主题，或在只读模式下检查图纸。

在 **净面积** 中从 **通孔投影** 切换到 **沉孔面投影**。中心孔不变，周围六个开孔的直径变大，正面剩余的材料面积随之减小。选中八个圆就能核对本次计算用到的外缘、中心孔和六个开孔。这里计算的是投影面积，不涉及孔深。

- **图纸统计** 统计整张图中的有效图元，包括块定义内部的图元。查看单位、修订号、选中数量以及图元类型和图层分布。
- **图元查找** 列出当前空间可见的图元。可按类型和图层筛选，按文字和编号搜索。每页最多 20 项，点击一项会替换当前选择，并将图元范围居中，保持缩放比例。无界对象可能没有可定位的中心。
- **图纸分析** 提供[区域、轮廓和文件检查](../../latest/geometry/?lang=zh)。先预览轮廓运算，确认后再写入。只读编辑器不会生成轮廓。

图纸统计的数量可能大于查找列表中的数量。例如，冻结图层后，图元会从可见列表中消失，仍保留在图纸中。

## 接入已有网页 {#mount}

给画布设置高度，将统计和查找面板放在画布旁边或下方。两个面板使用同一个编辑器，可以分别卸载。

```html
<div id="drawing" style="height: 540px"></div>
<aside id="stats"></aside>
<aside id="objects"></aside>
```

```js
import { createKJDrawEditor, createDrawingSummary, createEntityBrowser } from '@kanjieteam/kjdraw'

const editor = createKJDrawEditor('#drawing', { locale: 'zh-CN', theme: 'light' })
await editor.ready
const stats = createDrawingSummary(document.getElementById('stats'), editor)
const objects = createEntityBrowser(document.getElementById('objects'), editor)

function unmount() {
  objects.dispose()
  stats.dispose()
  editor.dispose()
}
```

如果网站限制内联样式，请将画布高度写进同源 CSS 文件。组件第三个参数可指定 `theme` 和 `locale`，省略时跟随编辑器。外部数据变化后可调用 `refresh()`，卸载时调用 `dispose()`。[React](../../../examples/starters/react-browser/) 可在 effect 中返回清理函数，[Vue](../../../examples/starters/vue-browser/) 可使用 onUnmounted。也可以直接运行[原生 JavaScript 示例](../../../examples/starters/vanilla-browser/)。
:::
