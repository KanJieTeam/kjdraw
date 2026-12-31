# KJDraw 字体与文件工具

在工作台打开对应编号，或调用 `editor.workbench.openProfessionalTool(编号)`。读取文件、查看预览和下载副本均在本地完成。文字转换、外参绑定和布局导入需要可编辑的图纸，并在点击确认后提交一笔可撤销事务。图纸版本变化后，请重新打开面板。

| 编号 | 使用方式 | 输出和限制 |
| --- | --- | --- |
| 05 | 选择本机有权使用的 SHX 字库，核对字形数量和笔画样本，确认加载。 | 按文字样式中的文件名匹配，忽略目录与大小写。支持 shapes 1.0/1.1、unifont 1.0 横排笔画。暂不支持 Bigfont 和竖排布局。缺字时画布将该文字段回退到系统字体。字库仅当前会话可用，单个文件上限 16 MiB。 |
| 06 | 选中一个 TEXT 或 MTEXT，核对轮廓后添加矢量，再另存为 DXF 或 KJD。 | 生成同一空间、同一图层的轻量多段线并保留原文字。已加载的 SHX 输出笔画中心线，弧段离散化。系统字体在浏览器中按 192 px 字号追踪像素边界，轮廓受本机字体影响。缺失 SHX 字形时停止。 |
| 07 | 选中一段文字，检查单字分组后确认拆分。 | 按 Unicode 字素划分，保留空格形成的间距。每个可见字素成为可移动的 TEXT。多行文字支持普通分行和自动换行，行内切换字体的复杂格式需先分成独立对象。无浏览器且无 SHX 时，间距采用近似字宽。 |
| 08 | 直接下载当前图的二进制 DXF，或选择一份本地 DXF，核对识别结果后下载另一种编码的副本。 | 支持 R12 短组码和新版双字节组码。DXF 导入器也能直接识别二进制文件。面板按 SDK 的 DXF 文档读写能力重建副本，原文件保持不变。二进制格式不写 999 注释。 |
| 09 | 先挂接外参，选中要绑定的挂接及其对应的本地源 DXF，确认绑定。 | 源模型空间作为普通块插入，保留挂接位置、缩放和旋转。复制依赖图层、样式、嵌套块及资源，重名时添加 $1、$2 等后缀。请核对所选源文件，绑定后不再跟随外部文件更新。嵌套挂接需在源图先行绑定。 |
| 10 | 选择源 DXF，从下拉框选择源布局，核对纸空间对象数后导入。 | 复制纸空间对象、页面设置、图块依赖、视口及裁剪边界。视口查看目标图模型，冻结图层优先匹配目标图同名图层。目标图当前布局保持不变。 |
| 11 | 选择 PLT、HPGL、HP2、HPG 或 PRN，核对对象数和未完整支持的指令。下载 DXF，或进入打印预览后选择另存为 PDF。 | 基准为每毫米 40 个绘图仪单位。支持 PA、PR、PU、PD、SP、IP、线性 SC、CI、AA、AR、EA、ER、SI、DI、DT 和 LB 等。按笔号分层，圆弧离散为折线，RA/RR 仅保留轮廓。PE 编码、多页分隔和复杂绘图样式未完整支持。打印以图形范围外加 5 mm 边距为纸张，需浏览器允许弹窗。 |

## SDK 示例

```js
const adapter = createDXFFileAdapter()
const source = await adapter.read(new Uint8Array(await file.arrayBuffer()), {})
const binary = encodeBinaryDXF(await adapter.write(source, { version: '2018' }))
const text = decodeBinaryDXF(binary)

registerShxFont(font.name, await font.arrayBuffer())
await vectorizeText(drawing, selectedId, { keepOriginal: true })
await splitText(drawing, selectedId)
unregisterShxFont(font.name)

await bindXref(drawing, referenceId, source)
await importPaperLayout(drawing, source, paperLayoutId)
const plot = await readHPGL(await plotFile.arrayBuffer())
const dxf = await adapter.write(plot.document, {})
```

`isBinaryDXF(bytes)` 可用于检查文件头。`inspectShxFont(name, bytes)` 只检查字库，不注册。`planTextConversion(drawing, id, 'split')` 和 `planTextConversion(drawing, id, 'vectorize')` 返回待生成图元，不修改文档。

## TRACE 和 MULTILEADER 代理显示

DXF TRACE 保持原代理身份。画布仅在显示时依次使用第 1、2、4、3 个顶点填充，同一投影用于范围计算和选取。第 3、4 点重合时显示三角形。缺失、重复或异常坐标、自交、非默认 OCS、不同高程和非零厚度不参与此投影。原始标签及扩展数据保留在代理上，继续走既有 DXF 回写路径。

DXF MULTILEADER 支持平面直线引线和 MTEXT 文字组合。画布临时生成引线、折线段、默认实心箭头、适用的下划线和文字。字体度量和引线样式按近似预览处理。选取后仍指向原代理对象。明确引用唯一空白 `_NONE` 块时隐藏箭头，并保留可安全复用的原块表句柄，使重新打开的图纸能识别此引用。自定义箭头、曲线引线、断线、多栏、文字遮罩、块内容和无效上下文保留为未支持。

## 验证范围

执行 `node --test tests/format-tools.spec.mjs tests/format-tools-trace.spec.mjs tests/format-tools-multileader.spec.mjs`。测试使用合成字形、图纸和绘图仪指令，覆盖笔画和回退、文字排版与撤销、二进制标签及损坏数据、跨文档依赖、DXF 重开、SVG 打印内容、代理投影与扩展标签回写。

另在本地 Chrome 验证七个工具面板、只读状态与文件下载，并用 ezdxf 1.4.5 生成 R12、R2000、R2018 的二进制直线和文字样图，检查 SDK 读取、重编码并由 ezdxf 再次读取的结果。打印测试覆盖矢量打印内容生成，未自动操作系统打印对话框。
