// Generated from workbench.ts by scripts/build-typescript.mjs. Do not edit directly.
import { createToolDock } from './professional-tools.js';
import { openPlanToolsPanel } from './plan-tools.js';
import { openFormatTools } from './format-tools.js';
import { openBaseReviewPanel } from './base-review-panel.js';
import { draftingSnap, draftingCoordinate, openDraftingExtras } from './drafting-extras.js';
import { transferReviewNotes, addRevisionClouds } from './base-review.js';
import { openParameterPanel } from './parameter-panel.js';
import { hasRecoverySource } from './dxf-recovery.js';
import { KJAdapterError, KJValidationError } from './errors.js';
import { sceneCursor } from './snap-scene.js';
import { openDrawingInspection } from './drawing-inspection.js';
import { navigation } from './canvas-navigation.js';
import { aciColor, KJCanvasRenderer } from './canvas-renderer.js';
import { createDxfPreview } from './dxf-preview.js';
import { createKJDrawSDK } from './sdk.js';
import { KJDocument } from './document.js';
import { editEntityGrip } from './grips.js';
import { getDocumentSnapSettings, prepareSnapIndex, KJ_SNAP_MODES, nearestPointOnEntity2 } from './snapping.js';
import { openDrawingPrintWindow } from './print-export.js';
import { exportDrawingPng } from './drawing-image.js';
import { createIndustrySample } from './samples.js';
import { KJDRAW_THEME_CSS, kjdrawIcon } from './theme.js';
import { KJDRAW_LAYOUTS, normalizeWorkbenchLayout } from './layout.js';
import { createBoundaryEditSession } from './boundary-edit.js';
import { breakEntityPayloads, editPolylinePayload } from './editing.js';
import { KJ_MODIFICATION_DEFINITIONS, buildKJModificationCommand, getKJInteractiveModificationDefinition, getKJModificationDefinition, getKJModificationSelectionCenter, parseKJModificationCommandValues, previewKJModification, validateKJModificationSelection } from './modification-controls.js';
import { constrainOrthogonalDraftPoint, constrainPolarDraftPoint, createDraftingSession, isDraftPointInput, parseDraftCoordinate } from './drafting.js';
const copy = {
    en: {
        drawingSpace: 'Drawing space',
        modelSpace: 'Model',
        paperPreview: 'Paper preview · return to Model to edit',
        pageSetup: 'Page setup',
        dimensionStyles: 'Dimension styles',
        dimensionStylesDescription: 'Create, edit, or activate native dimension styles.',
        newDimensionStyle: 'New style',
        setCurrentStyle: 'Set current',
        currentStyle: 'Current',
        styleName: 'Style name',
        dimensionArrowSize: 'Arrow size',
        dimensionExtensionOffset: 'Extension-line offset',
        dimensionExtensionBeyond: 'Extension beyond dimension line',
        textStyles: 'Text styles',
        textStylesDescription: 'Manage local font references and native CAD text metrics. Font files are referenced, not embedded.',
        newTextStyle: 'New style',
        fontFamily: 'Font family / fallback name',
        fontFile: 'Local font file reference',
        bigFontFile: 'Big-font file reference',
        fixedTextHeight: 'Fixed height (0 = per object)',
        textWidthFactor: 'Width factor',
        textObliqueAngle: 'Oblique angle (degrees)',
        snapSettings: 'Object snap settings',
        snapSettingsDescription: 'Choose which native object snaps are active and the screen-pixel capture aperture.',
        snapModes: 'Object snap modes',
        snapAperture: 'Capture aperture (pixels)',
        snapApertureError: 'Capture aperture must be a positive number.',
        snapSettingsApplied: 'Object snap settings applied',
        pageDescription: 'Configure the selected sheet for DXF export. Blank fields keep existing values. This does not print the drawing.',
        pageSheet: 'Sheet',
        pageStale: 'The drawing changed. Close and reopen the dialog before applying.',
        pageWidth: 'Paper width (mm)',
        pageHeight: 'Paper height (mm)',
        pageLeft: 'Left margin (mm)',
        pageRight: 'Right margin (mm)',
        pageTop: 'Top margin (mm)',
        pageBottom: 'Bottom margin (mm)',
        pageUnits: 'Plot units',
        pageRotation: 'Rotation (counterclockwise)',
        pageNumerator: 'Custom scale: paper units',
        pageDenominator: 'Custom scale: drawing units',
        pageScaleNote: 'Choose Fit to paper or edit the custom ratio. Window coordinates use drawing units; physical offsets use millimeters.',
        pageUnchanged: 'Keep existing',
        pageInches: 'Inches',
        pageMm: 'Millimeters',
        pagePixels: 'Pixels',
        pageArea: 'Plot area',
        pageDisplay: 'Last display',
        pageExtents: 'Drawing extents',
        pageLimits: 'Drawing limits',
        pageView: 'Named view',
        pageWindow: 'Window',
        pageLayout: 'Layout',
        pageViewName: 'View name',
        pageMinX: 'Window minimum X',
        pageMinY: 'Window minimum Y',
        pageMaxX: 'Window maximum X',
        pageMaxY: 'Window maximum Y',
        pageOriginX: 'Origin X (mm)',
        pageOriginY: 'Origin Y (mm)',
        pageScaleMode: 'Scale mode',
        pageFit: 'Fit to paper',
        pageCustom: 'Custom ratio',
        openReadDxf: 'Reading and parsing DXF',
        openTags: 'tags',
        openSample: 'Sample preview',
        openFinalize: 'Finalizing drawing',
        openIndex: 'Building spatial index',
        open: 'Open',
        openSource: 'Reading file',
        openParse: 'Parsing drawing',
        openImport: 'Building drawing',
        openCancelHint: 'Esc cancels',
        openCancelled: 'Open cancelled',
        saveKjd: 'Save KJD',
        exportDxf: 'Export DXF',
        exportSvg: 'Export SVG',
        exportPng: 'Export PNG',
        print: 'Print / PDF',
        printOpened: 'Print dialog opened · choose Save as PDF for vector output',
        draw: 'Draw',
        modify: 'Modify',
        view: 'View',
        professional: 'More tools',
        baseReview: 'Compare bases',
        parameters: 'Parameters',
        inspectDrawing: 'Inspect',
        select: 'Select',
        pan: 'Pan',
        line: 'Line',
        polyline: 'Polyline',
        circle: 'Circle',
        arc: 'Arc',
        rectangle: 'Rectangle',
        text: 'Text',
        measure: 'Measure',
        undo: 'Undo',
        redo: 'Redo',
        erase: 'Delete',
        move: 'Move',
        copy: 'Copy',
        rotate: 'Rotate',
        offset: 'Offset',
        fit: 'Fit',
        grid: 'Grid',
        ortho: 'Ortho',
        orthoOn: 'Orthogonal drafting on',
        orthoOff: 'Orthogonal drafting off',
        orthoBusy: 'Finish or cancel the current operation before changing Ortho',
        polar: 'Polar',
        polarOn: 'Polar tracking on',
        polarOff: 'Polar tracking off',
        polarBusy: 'Finish or cancel the current operation before changing Polar tracking',
        layers: 'Layers',
        properties: 'Properties',
        noSelection: 'Select an object to inspect its properties.',
        drawing: 'Drawing',
        entities: 'entities',
        selected: 'selected',
        layer: 'Layer',
        textStyle: 'Text style',
        dimensionStyle: 'Dimension style',
        dimensionPrecision: 'Precision',
        dimensionScale: 'Overall scale',
        dimensionTextHeight: 'Dimension text height',
        dimensionTextOverride: 'Dimension text override',
        radius: 'Radius',
        apply: 'Apply',
        ready: 'Ready',
        readonly: 'Read only',
        linetypeScale: 'Entity linetype scale',
        globalLinetypeScale: 'Global linetype scale',
        blockCreate: 'Create block',
        blockCreateDescription: 'Turn the current selection into one native block. Selected INSERTs remain nested, and attributes remain editable.',
        blockName: 'Block name',
        blockBasePoint: 'Base point X, Y',
        blockAttributes: 'Attributes (one TAG=default per line)',
        blockInstanceAttributes: 'Instance attribute values',
        blockEditScope: 'Edit scope',
        blockInstanceScope: 'This instance',
        blockDefinitionScope: 'Shared definition',
        blockMember: 'Definition member',
        blockScopeHint: 'Instance changes affect this occurrence. Definition changes affect every instance.',
        hatchEdit: 'Edit hatch',
        hatchEditDescription: 'Edit this hatch in one undoable transaction. Polygon islands close automatically; do not repeat the first vertex.',
        hatchOperation: 'Operation',
        hatchUpdatePattern: 'Pattern only',
        hatchAddIsland: 'Add polygon island',
        hatchReplaceIsland: 'Replace with polygon',
        hatchAddSelected: 'Add exact selected boundary',
        hatchReplaceSelected: 'Replace with exact selected boundary',
        hatchSourceReview: 'Exact boundary sources',
        hatchRemoveIsland: 'Remove island',
        hatchIsland: 'Inner island',
        hatchVertices: 'Island vertices (x,y; x,y; …)',
        hatchPatternScale: 'Pattern scale',
        hatchPatternAngle: 'Pattern angle (degrees)',
        hatchNoIslands: 'No inner islands',
        hatchApply: 'Apply hatch edit',
        componentLibrary: 'Components',
        componentLibraryDescription: 'Search the versioned original catalog, review license and parameters, then insert a native editable block.',
        componentSearch: 'Search components',
        componentCategory: 'Category',
        componentAll: 'All categories',
        componentMechanical: 'Mechanical',
        componentArchitecture: 'Architecture',
        componentElectrical: 'Electrical',
        componentResults: 'Search results',
        componentLicense: 'License and source',
        componentPosition: 'Insertion X, Y',
        componentScale: 'Scale',
        componentRotation: 'Rotation (degrees)',
        componentParameters: 'Parameters',
        componentInsert: 'Insert component',
        previous: 'Previous',
        next: 'Next',
        firstPoint: 'Specify the first point',
        nextPoint: 'Specify the next point',
        finishPolyline: 'Click vertices · Enter or double-click to finish',
        arcStart: 'Specify arc start',
        arcEnd: 'Specify arc endpoint',
        textPrompt: 'Type TEXT followed by content, then click an insertion point',
        measured: 'Measured distance',
        unsupported: 'projection limits',
        theme: 'Theme',
        language: '中文',
        sample: 'Starter drawing',
        openFailed: 'Could not open drawing',
        command: 'Command',
        run: 'Run',
        commandHint: 'MOVE 10 0 · COPY 10 0 · ROTATE 15 · OFFSET 2 · SCALE 1.2',
        fileTooLarge: 'File exceeds the workbench limit',
        layout: 'Layout',
        layoutClassic: 'Classic',
        layoutCompact: 'Compact',
        layoutFocus: 'Focus',
        selectObjects: 'Select an object',
        basePoint: 'Specify the base point',
        destinationPoint: 'Specify the destination point',
        zoomIn: 'Zoom in',
        zoomOut: 'Zoom out',
        modifyTools: 'Edit tools',
        modifyTitle: 'Modify selection',
        modifyDescription: 'Choose an exact operation and enter its parameters.',
        cancel: 'Cancel',
        continueOnCanvas: 'Continue on canvas',
        selectionOrder: 'Selection order is significant for paired and boundary operations.',
        moreDraw: 'More',
        drawTitle: 'Drawing tools',
        drawDescription: 'Choose a primitive and configure its construction method.',
        startDrawing: 'Start drawing',
        drawingTool: 'Primitive',
        undoPoint: 'Undo point',
        finish: 'Finish',
        closeShape: 'Close',
        coordinateHint: 'x,y · @dx,dy · @distance<angle · distance · distance<angle · <angle',
        selectionHint: 'Drag blank space: left → right encloses, right → left crosses · Shift adds · Ctrl/⌘ removes · Ctrl/⌘+A selects all',
        windowSelection: 'Window: fully enclosed objects',
        crossingSelection: 'Crossing: enclosed or intersecting objects',
        gripHint: 'Drag a square grip to edit geometry · Esc cancels',
        gripEditing: 'Specify the new grip position · Esc cancels',
        gestureCancelled: 'Drawing or view changed — gesture cancelled',
        snapEndpoint: 'Endpoint',
        snapMidpoint: 'Midpoint',
        snapCenter: 'Center',
        snapQuadrant: 'Quadrant',
        snapIntersection: 'Intersection',
        snapPerpendicular: 'Perpendicular',
        snapTangent: 'Tangent',
        snapInsertion: 'Insertion',
        snapNode: 'Node',
        snapNearest: 'Nearest',
        fenceHint: 'Fence: click an open polyline · Enter selects · Backspace removes a point · Esc cancels · Shift/Ctrl/⌘ on first point adds/removes',
        fenceNeedsPoints: 'Fence selection needs at least two distinct points',
        showLayer: 'Show layer',
        hideLayer: 'Hide layer',
        lockLayer: 'Lock layer',
        unlockLayer: 'Unlock layer',
        freezeLayer: 'Freeze layer',
        thawLayer: 'Thaw layer',
        newLayer: 'New layer',
        editLayer: 'Layer settings',
        currentLayer: 'Current layer',
        setCurrentLayer: 'Set current',
        layerName: 'Layer name',
        layerColor: 'Color index (1–255)',
        layerLinetype: 'Linetype',
        layerLineweight: 'Lineweight',
        layerVisible: 'Visible',
        layerLocked: 'Locked',
        layerFrozen: 'Frozen',
        makeCurrent: 'Make current',
        byLayer: 'ByLayer',
        entityColor: 'Color',
        entityLinetype: 'Linetype',
        entityLineweight: 'Lineweight',
        editWorkflow: 'Workflow',
        boundaryWorkflow: 'Continuous · boundaries first',
        singleWorkflow: 'Single edit · target then boundaries',
        confirmBoundaries: 'Confirm boundaries',
        boundarySelectionHint: 'Click or drag to add boundaries · Ctrl/⌘ removes · Enter confirms',
        boundaryTargetHint: 'Click target portions repeatedly · Enter or Esc finishes',
        boundaryEmpty: 'No editable target here — pick another portion',
        boundaryBusy: 'Applying the edit…'
    },
    'zh-CN': {
        drawingSpace: '图纸空间',
        modelSpace: '模型',
        paperPreview: '纸空间只读预览 · 返回模型后编辑',
        pageSetup: '页面设置',
        dimensionStyles: '标注样式',
        dimensionStylesDescription: '创建、编辑或启用原生标注样式。',
        newDimensionStyle: '新建样式',
        setCurrentStyle: '设为当前',
        currentStyle: '当前',
        styleName: '样式名称',
        dimensionArrowSize: '箭头大小',
        dimensionExtensionOffset: '尺寸界线偏移',
        dimensionExtensionBeyond: '尺寸界线超出量',
        textStyles: '文字样式',
        textStylesDescription: '管理本地字体引用和原生 CAD 文字参数。字体文件仅引用，不会嵌入。',
        newTextStyle: '新建样式',
        fontFamily: '字体族 / 回退名称',
        fontFile: '本地字体文件引用',
        bigFontFile: '大字体文件引用',
        fixedTextHeight: '固定高度（0 表示按对象）',
        textWidthFactor: '宽度系数',
        textObliqueAngle: '倾斜角（度）',
        snapSettings: '对象捕捉设置',
        snapSettingsDescription: '选择启用的原生对象捕捉模式，并设置屏幕像素捕捉范围。',
        snapModes: '对象捕捉模式',
        snapAperture: '捕捉范围（像素）',
        snapApertureError: '捕捉范围必须是大于 0 的数字。',
        snapSettingsApplied: '对象捕捉设置已应用',
        pageDescription: '配置选定图纸的 DXF 导出参数。空字段保留已有值；本操作不执行打印。',
        pageSheet: '图纸布局',
        pageStale: '图档已变更，请关闭并重新打开对话框后再应用。',
        pageWidth: '纸张宽度（毫米）',
        pageHeight: '纸张高度（毫米）',
        pageLeft: '左边距（毫米）',
        pageRight: '右边距（毫米）',
        pageTop: '上边距（毫米）',
        pageBottom: '下边距（毫米）',
        pageUnits: '打印单位',
        pageRotation: '旋转（逆时针）',
        pageNumerator: '自定义比例：纸张单位',
        pageDenominator: '自定义比例：绘图单位',
        pageScaleNote: '可选适合纸张或编辑自定义比例。窗口坐标使用绘图单位，物理偏移使用毫米。',
        pageUnchanged: '保留已有值',
        pageInches: '英寸',
        pageMm: '毫米',
        pagePixels: '像素',
        pageArea: '打印范围',
        pageDisplay: '上次显示范围',
        pageExtents: '图形范围',
        pageLimits: '图形界限',
        pageView: '命名视图',
        pageWindow: '窗口',
        pageLayout: '布局',
        pageViewName: '视图名称',
        pageMinX: '窗口最小 X',
        pageMinY: '窗口最小 Y',
        pageMaxX: '窗口最大 X',
        pageMaxY: '窗口最大 Y',
        pageOriginX: '原点 X（毫米）',
        pageOriginY: '原点 Y（毫米）',
        pageScaleMode: '比例模式',
        pageFit: '适合纸张',
        pageCustom: '自定义比例',
        openReadDxf: '正在读取并解析 DXF',
        openTags: '组码',
        openSample: '抽样预览',
        openFinalize: '正在整理图纸',
        openIndex: '正在建立空间索引',
        open: '打开',
        openSource: '正在读取文件',
        openParse: '正在解析图纸',
        openImport: '正在构建图纸',
        openCancelHint: 'Esc 取消',
        openCancelled: '已取消打开',
        saveKjd: '保存 KJD',
        exportDxf: '导出 DXF',
        exportSvg: '导出 SVG',
        exportPng: '导出 PNG',
        print: '打印 / PDF',
        printOpened: '已打开打印对话框 · 选择另存为 PDF 可保留矢量',
        draw: '绘图',
        modify: '修改',
        view: '视图',
        professional: '更多工具',
        baseReview: '底图换版',
        parameters: '设计参数',
        inspectDrawing: '图纸分析',
        select: '选择',
        pan: '平移',
        line: '直线',
        polyline: '多段线',
        circle: '圆',
        arc: '圆弧',
        rectangle: '矩形',
        text: '文字',
        measure: '测距',
        undo: '撤销',
        redo: '重做',
        erase: '删除',
        move: '移动',
        copy: '复制',
        rotate: '旋转',
        offset: '偏移',
        fit: '全图',
        grid: '栅格',
        ortho: '正交',
        orthoOn: '正交绘图已开启',
        orthoOff: '正交绘图已关闭',
        orthoBusy: '请先完成或取消当前操作，再切换正交模式',
        polar: '极轴',
        polarOn: '极轴跟踪已开启',
        polarOff: '极轴跟踪已关闭',
        polarBusy: '请先完成或取消当前操作，再切换极轴跟踪',
        layers: '图层',
        properties: '特性',
        noSelection: '选择图元后可查看和修改属性。',
        drawing: '图纸',
        entities: '图元',
        selected: '已选择',
        layer: '图层',
        textStyle: '文字样式',
        dimensionStyle: '标注样式',
        dimensionPrecision: '标注精度',
        dimensionScale: '标注整体比例',
        dimensionTextHeight: '标注字高',
        dimensionTextOverride: '标注文字替代',
        radius: '半径',
        apply: '应用',
        ready: '就绪',
        readonly: '只读',
        linetypeScale: '对象线型比例',
        globalLinetypeScale: '全局线型比例',
        blockCreate: '创建图块',
        blockCreateDescription: '把当前选择转换为一个原生图块。选中的 INSERT 保持嵌套，属性仍可编辑。',
        blockName: '图块名称',
        blockBasePoint: '基点 X, Y',
        blockAttributes: '属性（每行一个 TAG=默认值）',
        blockInstanceAttributes: '实例属性值',
        blockEditScope: '修改范围',
        blockInstanceScope: '仅此实例',
        blockDefinitionScope: '共享块定义',
        blockMember: '定义成员',
        blockScopeHint: '实例修改仅影响当前对象；定义修改会影响全部实例。',
        hatchEdit: '编辑填充',
        hatchEditDescription: '在一个可撤销事务中修改当前填充。多边形内岛会自动闭合，请勿重复首点。',
        hatchOperation: '操作',
        hatchUpdatePattern: '仅修改图案',
        hatchAddIsland: '新增多边形内岛',
        hatchReplaceIsland: '替换为多边形',
        hatchAddSelected: '新增精确选中边界',
        hatchReplaceSelected: '替换为精确选中边界',
        hatchSourceReview: '精确边界来源',
        hatchRemoveIsland: '删除内岛',
        hatchIsland: '内岛边界',
        hatchVertices: '内岛顶点（x,y; x,y; …）',
        hatchPatternScale: '图案比例',
        hatchPatternAngle: '图案角度（度）',
        hatchNoIslands: '没有内岛',
        hatchApply: '应用填充修改',
        componentLibrary: '部件库',
        componentLibraryDescription: '搜索版本化原创目录，审查许可和参数后插入原生可编辑块。',
        componentSearch: '搜索部件',
        componentCategory: '类别',
        componentAll: '全部类别',
        componentMechanical: '机械',
        componentArchitecture: '建筑',
        componentElectrical: '电气',
        componentResults: '搜索结果',
        componentLicense: '许可与来源',
        componentPosition: '插入 X, Y',
        componentScale: '比例',
        componentRotation: '旋转角度（度）',
        componentParameters: '参数',
        componentInsert: '插入部件',
        previous: '上一页',
        next: '下一页',
        firstPoint: '指定第一个点',
        nextPoint: '指定下一个点',
        finishPolyline: '连续指定顶点 · Enter 或双击完成',
        arcStart: '指定圆弧起点',
        arcEnd: '指定圆弧端点',
        textPrompt: '输入 TEXT 和文字内容，再指定插入点',
        measured: '测量距离',
        unsupported: '投影限制',
        theme: '主题',
        language: 'EN',
        sample: '入门图纸',
        openFailed: '无法打开图纸',
        command: '命令',
        run: '执行',
        commandHint: 'MOVE 10 0 · COPY 10 0 · ROTATE 15 · OFFSET 2 · SCALE 1.2',
        fileTooLarge: '文件超过工作台限制',
        layout: '布局',
        layoutClassic: '经典',
        layoutCompact: '紧凑',
        layoutFocus: '专注',
        selectObjects: '选择对象',
        basePoint: '指定基点',
        destinationPoint: '指定目标点',
        zoomIn: '放大',
        zoomOut: '缩小',
        modifyTools: '编辑工具',
        modifyTitle: '修改选中对象',
        modifyDescription: '选择精确操作并输入参数。',
        cancel: '取消',
        continueOnCanvas: '到画布继续',
        selectionOrder: '成对操作和边界操作会按选择顺序执行。',
        moreDraw: '更多',
        drawTitle: '绘图工具',
        drawDescription: '选择基础图元并配置构造方式。',
        startDrawing: '开始绘图',
        drawingTool: '基础图元',
        undoPoint: '撤回点',
        finish: '完成',
        closeShape: '闭合',
        coordinateHint: 'x,y · @dx,dy · @距离<角度 · 距离 · 距离<角度 · <角度',
        selectionHint: '空白处拖动：左→右框选，右→左交叉选 · Shift 增选 · Ctrl/⌘ 减选 · Ctrl/⌘+A 全选',
        windowSelection: '框选：完全位于框内的对象',
        crossingSelection: '交叉选择：框内或与边界相交的对象',
        gripHint: '拖动方形夹点修改几何 · Esc 取消',
        gripEditing: '指定夹点的新位置 · Esc 取消',
        gestureCancelled: '图纸或视图已变化，操作已取消',
        snapEndpoint: '端点',
        snapMidpoint: '中点',
        snapCenter: '圆心',
        snapQuadrant: '象限点',
        snapIntersection: '交点',
        snapPerpendicular: '垂足',
        snapTangent: '切点',
        snapInsertion: '插入点',
        snapNode: '节点',
        snapNearest: '最近点',
        fenceHint: '围栏：连续点击折线点 · Enter 选择 · Backspace 撤回点 · Esc 取消 · 首点按 Shift 增选、Ctrl/⌘ 减选',
        fenceNeedsPoints: '围栏至少需要两个不同的点',
        showLayer: '显示图层',
        hideLayer: '隐藏图层',
        lockLayer: '锁定图层',
        unlockLayer: '解锁图层',
        freezeLayer: '冻结图层',
        thawLayer: '解冻图层',
        newLayer: '新建图层',
        editLayer: '图层设置',
        currentLayer: '当前图层',
        setCurrentLayer: '设为当前',
        layerName: '图层名称',
        layerColor: '颜色索引（1–255）',
        layerLinetype: '线型',
        layerLineweight: '线宽',
        layerVisible: '可见',
        layerLocked: '锁定',
        layerFrozen: '冻结',
        makeCurrent: '设为当前图层',
        byLayer: '随层',
        entityColor: '颜色',
        entityLinetype: '线型',
        entityLineweight: '线宽',
        editWorkflow: '工作模式',
        boundaryWorkflow: '连续编辑 · 先选边界',
        singleWorkflow: '单次编辑 · 先目标后边界',
        confirmBoundaries: '确认边界',
        boundarySelectionHint: '点击或框选添加边界 · Ctrl/⌘ 减选 · Enter 确认',
        boundaryTargetHint: '连续点选目标区段 · Enter 或 Esc 结束',
        boundaryEmpty: '这里没有可编辑目标，请重新点选区段',
        boundaryBusy: '正在应用修改…'
    }
};
const DRAFT_TOOLS = Object.freeze([
    'line',
    'polyline',
    'circle',
    'arc',
    'ellipse',
    'rectangle',
    'polygon',
    'point',
    'ray',
    'xline',
    'spline',
    'hatch',
    'dimension',
    'leader'
]);
const LAYER_LINEWEIGHTS = Object.freeze([
    -1,
    0,
    5,
    9,
    13,
    15,
    18,
    20,
    25,
    30,
    35,
    40,
    50,
    53,
    60,
    70,
    80,
    90,
    100,
    106,
    120,
    140,
    158,
    200,
    211
]);
const SNAP_MODE_COPY = Object.freeze({
    endpoint: 'snapEndpoint',
    midpoint: 'snapMidpoint',
    center: 'snapCenter',
    quadrant: 'snapQuadrant',
    intersection: 'snapIntersection',
    perpendicular: 'snapPerpendicular',
    tangent: 'snapTangent',
    insertion: 'snapInsertion',
    node: 'snapNode',
    nearest: 'snapNearest'
});
const DRAFT_COMMAND_TO_TOOL = new Map([
    [
        'P',
        'point'
    ],
    [
        'POINT',
        'point'
    ],
    [
        'RAY',
        'ray'
    ],
    [
        'XL',
        'xline'
    ],
    [
        'XLINE',
        'xline'
    ],
    [
        'EL',
        'ellipse'
    ],
    [
        'ELLIPSE',
        'ellipse'
    ],
    [
        'POL',
        'polygon'
    ],
    [
        'POLYGON',
        'polygon'
    ],
    [
        'SPL',
        'spline'
    ],
    [
        'SPLINE',
        'spline'
    ],
    [
        'H',
        'hatch'
    ],
    [
        'HATCH',
        'hatch'
    ],
    [
        'DIM',
        'dimension'
    ],
    [
        'DIMENSION',
        'dimension'
    ],
    [
        'LE',
        'leader'
    ],
    [
        'LEADER',
        'leader'
    ]
]);
const DIMENSION_COMMAND_TO_TYPE = new Map([
    [
        'DIMALIGNED',
        'ALIGNED'
    ],
    [
        'DIMLINEAR',
        'ROTATED'
    ],
    [
        'DIMRADIUS',
        'RADIUS'
    ],
    [
        'DIMDIAMETER',
        'DIAMETER'
    ],
    [
        'DIMANGULAR',
        'ANGULAR_3_POINT'
    ],
    [
        'DIMANGULAR3P',
        'ANGULAR_3_POINT'
    ]
]);
const draftToolText = Object.freeze({
    line: {
        en: 'Line',
        zh: '直线'
    },
    polyline: {
        en: 'Polyline',
        zh: '多段线'
    },
    circle: {
        en: 'Circle',
        zh: '圆'
    },
    arc: {
        en: 'Arc',
        zh: '圆弧'
    },
    ellipse: {
        en: 'Ellipse',
        zh: '椭圆'
    },
    rectangle: {
        en: 'Rectangle',
        zh: '矩形'
    },
    polygon: {
        en: 'Polygon',
        zh: '正多边形'
    },
    point: {
        en: 'Point',
        zh: '点'
    },
    ray: {
        en: 'Ray',
        zh: '射线'
    },
    xline: {
        en: 'Construction line',
        zh: '构造线'
    },
    spline: {
        en: 'Spline',
        zh: '样条曲线'
    },
    hatch: {
        en: 'Hatch',
        zh: '填充'
    },
    dimension: {
        en: 'Dimension',
        zh: '标注'
    },
    leader: {
        en: 'Leader',
        zh: '引线'
    }
});
const draftPointText = Object.freeze({
    start: {
        en: 'Specify the start point',
        zh: '指定起点'
    },
    end: {
        en: 'Specify the end point',
        zh: '指定终点'
    },
    vertex: {
        en: 'Specify the next vertex',
        zh: '指定下一顶点'
    },
    position: {
        en: 'Specify the position',
        zh: '指定位置'
    },
    origin: {
        en: 'Specify the origin',
        zh: '指定原点'
    },
    directionPoint: {
        en: 'Specify a point on the direction',
        zh: '指定方向上的一点'
    },
    center: {
        en: 'Specify the center',
        zh: '指定中心'
    },
    radiusPoint: {
        en: 'Specify a point on the radius',
        zh: '指定半径点'
    },
    diameterPoint1: {
        en: 'Specify the first diameter point',
        zh: '指定直径第一点'
    },
    diameterPoint2: {
        en: 'Specify the second diameter point',
        zh: '指定直径第二点'
    },
    throughPoint: {
        en: 'Specify a point on the arc',
        zh: '指定圆弧经过点'
    },
    solutionPoint: {
        en: 'Pick near the required tangent-circle solution',
        zh: '在所需相切圆解附近指定一点'
    },
    majorAxisPoint: {
        en: 'Specify the major-axis endpoint',
        zh: '指定长轴端点'
    },
    minorAxisPoint: {
        en: 'Specify the minor-axis endpoint',
        zh: '指定短轴端点'
    },
    firstCorner: {
        en: 'Specify the first corner',
        zh: '指定第一个角点'
    },
    oppositeCorner: {
        en: 'Specify the opposite corner',
        zh: '指定对角点'
    },
    controlPoint: {
        en: 'Specify the next control point',
        zh: '指定下一控制点'
    },
    ellipseArcStart: {
        en: 'Specify the elliptical-arc start direction',
        zh: '指定椭圆弧起点方向'
    },
    ellipseArcEnd: {
        en: 'Specify the elliptical-arc end direction (counter-clockwise)',
        zh: '指定椭圆弧终点方向（逆时针）'
    },
    polygonVertex: {
        en: 'Specify a vertex on the circumscribed circle',
        zh: '指定外接圆上的顶点'
    },
    polygonSideMidpoint: {
        en: 'Specify a side midpoint on the inscribed circle',
        zh: '指定内切圆上的边中点'
    },
    edgeStart: {
        en: 'Specify the first edge endpoint',
        zh: '指定边的第一个端点'
    },
    edgeEnd: {
        en: 'Specify the second edge endpoint',
        zh: '指定边的第二个端点'
    },
    boundaryPoint: {
        en: 'Specify the next boundary point',
        zh: '指定下一边界点'
    },
    extensionOrigin1: {
        en: 'Specify the first extension origin',
        zh: '指定第一尺寸界线原点'
    },
    extensionOrigin2: {
        en: 'Specify the second extension origin',
        zh: '指定第二尺寸界线原点'
    },
    placement: {
        en: 'Specify the dimension-line position',
        zh: '指定尺寸线位置'
    },
    angleVertex: {
        en: 'Three-point angle 1/4: vertex → first ray → second ray → arc position',
        zh: '三点角度 1/4：顶点 → 第一射线点 → 第二射线点 → 弧位置'
    },
    firstRayPoint: {
        en: '2/4: specify a point on the first ray',
        zh: '2/4：指定第一条射线上的点'
    },
    secondRayPoint: {
        en: '3/4: specify a point on the second ray',
        zh: '3/4：指定第二条射线上的点'
    },
    angularPlacement: {
        en: '4/4: place the angle arc; choose the opposite sector for a reflex angle',
        zh: '4/4：指定角度弧位置；在另一角域放置可标注反角'
    },
    oppositePoint: {
        en: 'Specify the opposite point',
        zh: '指定对侧点'
    },
    pointOnCircle: {
        en: 'Specify a point on the circle',
        zh: '指定圆上一点'
    },
    arrowPoint: {
        en: 'Specify the arrow point',
        zh: '指定箭头点'
    },
    leaderVertex: {
        en: 'Specify the next leader vertex',
        zh: '指定下一引线顶点'
    }
});
const WORKBENCH_STYLE = `
:host{display:block;position:relative;min-height:480px;color-scheme:light}
.kjwb{--surface:var(--kj-surface,#fff);--surface-subtle:var(--kj-surface-subtle,#eef1f5);--chrome:var(--kj-chrome,#f6f7f9);--border:var(--kj-border,#d9dee6);--text:var(--kj-text,#202936);--muted:var(--kj-muted,#637083);--action:var(--kj-action,#2863df);--action-soft:var(--kj-action-soft,#eaf1ff);--brand:var(--kj-brand,#bdf878);--radius:var(--kj-radius,6px);position:relative;width:100%;height:100%;min-height:480px;display:grid;grid-template-rows:44px 92px minmax(300px,1fr) 32px;background:var(--chrome);color:var(--text);font:13px/1.4 var(--kj-font,"Segoe UI","PingFang SC","Microsoft YaHei",system-ui,sans-serif);border:1px solid var(--border);overflow:hidden;isolation:isolate}
:host>.kjwb{position:absolute;inset:0;width:auto;height:auto}
/* Long status messages must never resize the canvas by expanding an implicit auto grid column. */
.kjwb{container:kjwb / inline-size;grid-template-columns:minmax(0,1fr);min-width:0}.kjwb :is(.appbar,.ribbon,.workspace,.statusbar){min-width:0}
.kjwb .appbar button,.kjwb .appbar .layout-select,.kjwb .appbar .brand{flex-shrink:0;white-space:nowrap}
.kjwb *{box-sizing:border-box}.kjwb :where(:not(svg):not(svg *)){all:revert;box-sizing:border-box}.kjwb button,.kjwb select,.kjwb input{font:inherit}.kjwb .appbar{display:flex;align-items:center;gap:6px;padding:0 10px;background:var(--chrome);border-bottom:1px solid var(--border)}
.kjwb .mark{display:grid;place-items:center;width:28px;height:28px;border-radius:var(--radius);background:var(--brand);color:#16220f;flex:0 0 auto}.kjwb .mark .icon{width:19px;height:19px}.kjwb .brand{font-size:14px;font-weight:700;letter-spacing:-.015em}.kjwb .docname{min-width:0;margin-left:8px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.kjwb .spacer{flex:1}
.kjwb button{min-height:32px;border:1px solid transparent;color:var(--text);background:transparent;border-radius:var(--radius);cursor:pointer}.kjwb button:hover:not(:disabled){background:var(--surface-subtle);border-color:var(--border)}.kjwb button:focus-visible{outline:2px solid var(--action);outline-offset:1px}.kjwb button:disabled{opacity:.38;cursor:default}.kjwb .icon{display:inline-grid;place-items:center;width:18px;height:18px;color:#526075;flex:0 0 auto}.kjwb .icon svg{display:block;width:100%;height:100%}
.kjwb .appbar button{height:32px;padding:0 9px;display:inline-flex;align-items:center;justify-content:center;gap:6px}.kjwb .layout-select{height:32px;max-width:112px;padding:0 26px 0 9px;border:1px solid var(--border);border-radius:var(--radius);background:var(--surface);color:var(--text)}.kjwb .primary{background:var(--action)!important;border-color:var(--action)!important;color:#fff!important}.kjwb .primary .icon{color:#fff}.kjwb .panel-toggle.active{background:var(--action-soft);border-color:#c8d8fa;color:var(--action)}.kjwb .panel-toggle.active .icon{color:var(--action)}
.kjwb .ribbon{display:flex;gap:0;background:var(--surface);border-bottom:1px solid var(--border);overflow-x:auto;overflow-y:hidden}.kjwb .group{display:flex;flex:0 0 auto;align-items:stretch;gap:2px;padding:8px 8px 22px;border-right:1px solid var(--border);position:relative}.kjwb .group>span{position:absolute;bottom:4px;left:0;right:0;text-align:center;font-size:12px;line-height:16px;letter-spacing:.02em;color:var(--muted)}
.kjwb .tool{flex:0 0 auto;min-width:54px;padding:5px 7px;display:grid;grid-template-rows:24px auto;place-items:center;align-content:center;gap:2px}.kjwb .tool .icon{width:21px;height:21px}.kjwb .tool small{font-size:12px;line-height:16px;white-space:nowrap;color:var(--text)}.kjwb .tool.active{background:var(--action-soft);border-color:#c8d8fa;color:var(--action)}.kjwb .tool.active .icon,.kjwb .tool.active small{color:var(--action)}
/* WebKit grid buttons need explicit intrinsic widths to keep groups from overlapping. */
.kjwb .group,.kjwb .tool{width:max-content}
.kjwb .workspace{min-height:0;display:grid;grid-template-columns:232px minmax(0,1fr) 260px}.kjwb .workspace.no-layers{grid-template-columns:minmax(0,1fr) 260px}.kjwb .workspace.no-inspector{grid-template-columns:232px minmax(0,1fr)}.kjwb .workspace.no-layers.no-inspector{grid-template-columns:minmax(0,1fr)}
.kjwb .side{min-width:0;background:var(--surface);border-right:1px solid var(--border);overflow:auto}.kjwb .side.right{border-right:0;border-left:1px solid var(--border)}.kjwb .side h2{height:40px;margin:0;padding:11px 12px;border-bottom:1px solid var(--border);font-size:12px;line-height:17px;font-weight:700;letter-spacing:.035em;color:var(--muted)}
.kjwb .layer{width:100%;min-height:38px;display:grid;grid-template-columns:22px minmax(0,1fr) auto;align-items:center;gap:7px;padding:6px 12px;border-bottom:1px solid var(--surface-subtle);text-align:left}.kjwb .layer:hover{background:var(--surface-subtle)}.kjwb .layer input{width:16px;height:16px;accent-color:var(--action)}.kjwb .layer span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.kjwb .layer small{min-width:24px;padding:1px 5px;border-radius:10px;background:var(--surface-subtle);color:var(--muted);font-size:12px;text-align:center}
.kjwb .layer-toolbar{display:flex;justify-content:flex-end;padding:6px 8px;border-bottom:1px solid var(--surface-subtle)}.kjwb .layer-toolbar button{width:auto;padding:0 9px}.kjwb .layer{grid-template-columns:26px minmax(0,1fr) 28px 28px 28px 28px auto;gap:3px;padding-inline:6px}.kjwb .layer-name{display:flex;align-items:center;gap:7px;min-width:0;cursor:pointer}.kjwb .layer-name input{flex:0 0 16px;margin:0}.kjwb .layer-name span{min-width:0}.kjwb .layer-swatch{width:12px;height:12px;border:1px solid var(--border);border-radius:2px;background:var(--layer-color)}.kjwb .layer-state{display:grid;place-items:center;width:28px;height:28px;min-height:28px;padding:4px;color:var(--muted)}.kjwb .layer-state[aria-pressed="true"]{color:var(--action);background:var(--action-soft)}.kjwb .layer-state .kj-icon{width:17px;height:17px}.kjwb .layer-current{font-size:15px}.kjwb .layer-current[aria-pressed="true"]{color:var(--action);font-weight:700}
.kjwb .canvas-wrap{position:relative;min-width:0;min-height:0;background:#081016;overflow:hidden}.kjwb.light .canvas-wrap{background:#f8fafc}.kjwb .canvas-wrap canvas{position:absolute;inset:0;display:block;width:100%;height:100%;touch-action:none}.kjwb .canvas-wrap .overlay{pointer-events:none}.kjwb .crosshair{cursor:crosshair!important}.kjwb .pan{cursor:grab!important}.kjwb .pan.dragging{cursor:grabbing!important}
.kjwb .navigator{position:absolute;z-index:4;right:12px;top:50%;transform:translateY(-50%);display:grid;gap:2px;padding:3px;border:1px solid var(--border);border-radius:var(--radius);background:#fffffff2;box-shadow:0 7px 22px #17233a24}.kjwb .navigator button{width:32px;height:32px;min-height:32px;padding:6px;display:grid;place-items:center}.kjwb .navigator button.active{background:var(--action-soft);border-color:#c8d8fa}.kjwb .navigator button.active .icon{color:var(--action)}
.kjwb .draft-actions{position:absolute;z-index:4;left:12px;top:12px;display:flex;gap:4px;padding:3px;border:1px solid var(--border);border-radius:var(--radius);background:#fffffff2;box-shadow:0 6px 18px #17233a1f}.kjwb .draft-actions button{height:32px;padding:0 10px}.kjwb .draft-actions button:disabled{display:none}
.kjwb .boundary-actions{flex-wrap:wrap;max-width:calc(100% - 24px);align-items:center}.kjwb .boundary-summary{min-width:0;padding:0 7px;font-size:12px;line-height:1.5;color:var(--muted);overflow-wrap:anywhere}
.kjwb .open-status{position:absolute;bottom:14px;left:50%;transform:translateX(-50%);z-index:6;width:min(700px,calc(100% - 24px));display:flex;align-items:center;gap:10px;padding:6px 8px 6px 12px;border:1px solid var(--border);border-radius:var(--radius);background:var(--surface);color:var(--text);box-shadow:0 8px 26px #17233a24;font-variant-numeric:tabular-nums}
.kjwb .open-status>div{flex:1;min-width:0;overflow-wrap:anywhere}.kjwb .open-status small{display:none;color:var(--muted);margin-right:8px}.kjwb [data-dxf-preview]~.open-status small{display:inline}
.kjwb .open-status button{flex:none;min-height:36px;padding:0 10px}.kjwb .open-status time{color:var(--muted);white-space:nowrap}
.kjwb .canvas-wrap:has(.open-status) :is(.command,.hint){display:none}
.kjwb .hint{position:absolute;left:12px;bottom:12px;max-width:min(540px,calc(100% - 24px));padding:7px 10px;border:1px solid var(--border);border-radius:var(--radius);background:#fffffff2;color:var(--muted);box-shadow:0 4px 16px #17233a14;pointer-events:none}.kjwb .snap{position:absolute;z-index:3;width:9px;height:9px;border:2px solid var(--brand);box-shadow:0 0 0 2px #20293680;transform:translate(-50%,-50%);pointer-events:none;display:none}.kjwb .snap::after{content:attr(data-label);position:absolute;left:12px;top:8px;padding:2px 5px;border-radius:3px;background:#202936e8;color:#fff;font:11px/15px var(--kj-sans,system-ui,sans-serif);white-space:nowrap}
.kjwb .command{position:absolute;left:50%;bottom:14px;transform:translateX(-50%);width:min(700px,calc(100% - 28px));min-height:40px;display:grid;grid-template-columns:auto 1fr auto;align-items:center;gap:8px;padding:3px 4px 3px 11px;border:1px solid var(--border);border-radius:var(--radius);background:#fffffff5;box-shadow:0 8px 26px #17233a24}.kjwb .command span{font:12px/16px var(--kj-mono,ui-monospace,SFMono-Regular,Consolas,monospace);font-weight:700;color:var(--muted);letter-spacing:.025em}.kjwb .command input{min-width:0;height:32px;border:0;outline:0;background:transparent;color:var(--text)}.kjwb .command input::placeholder{color:#8b96a6}.kjwb .command button{height:32px;padding:0 14px;background:var(--action);border-color:var(--action);color:#fff}.kjwb .command+.hint{bottom:60px}
.kjwb .inspector{padding:12px}.kjwb .empty{margin:2px 0;color:var(--muted);line-height:1.65}.kjwb .entity-title{padding-bottom:10px;border-bottom:1px solid var(--border);font-size:16px;font-weight:700;margin-bottom:8px}.kjwb .kv{display:grid;grid-template-columns:82px minmax(0,1fr);gap:9px;padding:8px 0;border-bottom:1px solid var(--surface-subtle)}.kjwb .kv span{color:var(--muted)}.kjwb .kv b{font-weight:600;overflow:hidden;text-overflow:ellipsis}.kjwb .field{display:grid;gap:6px;margin:12px 0}.kjwb .field span{font-size:12px;font-weight:600;color:var(--muted);letter-spacing:.025em}.kjwb .field input,.kjwb .field select{min-width:0;width:100%;height:32px;padding:0 9px;border:1px solid var(--border);border-radius:var(--radius);background:var(--surface);color:var(--text);outline:0}.kjwb .field input:focus,.kjwb .field select:focus{border-color:var(--action);box-shadow:0 0 0 2px var(--action-soft)}.kjwb .apply{width:100%;height:32px;background:var(--action);border-color:var(--action);color:#fff}.kjwb .warning{margin-top:12px;padding:9px;border:1px solid #e4b95f;border-radius:var(--radius);background:#fff8e8;color:#76530c;font-size:12px}
.kjwb .modify-dialog{width:min(480px,calc(100vw - 28px));max-height:min(680px,calc(100vh - 28px));padding:0;border:1px solid var(--border);border-radius:10px;background:var(--surface);color:var(--text);box-shadow:0 22px 70px #17233a42;overflow:hidden}.kjwb .modify-dialog::backdrop{background:#17233a66;backdrop-filter:blur(2px)}.kjwb .modify-form{display:grid;grid-template-rows:auto minmax(0,1fr) auto;max-height:inherit}.kjwb .modify-head{padding:18px 20px 12px;border-bottom:1px solid var(--border)}.kjwb .modify-head h2{margin:0 0 5px;font-size:18px;line-height:1.25}.kjwb .modify-head p,.kjwb .modify-description,.kjwb .modify-order{margin:0;color:var(--muted);line-height:1.55}.kjwb .modify-body{padding:15px 20px;overflow:auto}.kjwb .modify-body>.field{margin-top:0}.kjwb .modify-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 12px}.kjwb .modify-fields .field{margin:10px 0}.kjwb .modify-fields .check{display:flex;align-items:center;gap:9px;align-self:end;min-height:44px}.kjwb .modify-fields .check input{width:17px;height:17px;accent-color:var(--action)}.kjwb .modify-order{margin-top:10px;padding:9px 10px;border-radius:var(--radius);background:var(--surface-subtle);font-size:12px}.kjwb .modify-actions{display:flex;justify-content:flex-end;gap:8px;padding:12px 20px;border-top:1px solid var(--border);background:var(--chrome)}.kjwb .modify-actions button{padding:0 14px}.kjwb .modify-actions .confirm{background:var(--action);border-color:var(--action);color:#fff}@media(max-width:520px){.kjwb .modify-fields{grid-template-columns:1fr}}
.kjwb .hatch-dialog textarea{min-height:82px;padding:7px 9px;resize:vertical;font:inherit}.kjwb .hatch-dialog [data-hatch-error]:empty{display:none}.kjwb .hatch-dialog [data-hatch-error]{margin:8px 0 0;color:#b42318;font-size:12px}
.kjwb .draft-options:empty::after{content:'—';display:block;padding:8px 0;color:var(--muted)}
.kjwb .statusbar{container-type:inline-size;white-space:nowrap;overflow-x:auto;scrollbar-width:thin}
.kjwb .statusbar>:not(.message){flex-shrink:0}
@container(max-width:590px){.kjwb .statusbar [data-coordinate]{display:none}}
@container(max-width:440px){.kjwb .statusbar [data-revision],.kjwb .statusbar [data-zoom]{display:none}}
@container(max-width:310px){.kjwb .statusbar [data-count]{display:none}}
.kjwb .statusbar{display:flex;align-items:center;gap:14px;padding:0 10px;background:var(--chrome);border-top:1px solid var(--border);color:var(--muted);font:12px/1.3 var(--kj-mono,ui-monospace,SFMono-Regular,Consolas,monospace)}.kjwb .statusbar .message{min-width:0;flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.kjwb .statusbar b{color:var(--text);font-weight:600}.kjwb .statusbar .draft-toggle{height:24px;min-height:24px;padding:0 7px;border-color:var(--border);font:inherit}.kjwb .statusbar .draft-toggle[aria-pressed="true"]{color:var(--action);background:var(--action-soft);border-color:#c8d8fa}.kjwb .file-input{display:none}
.kjwb.layout-compact{grid-template-rows:44px 44px minmax(300px,1fr) 32px}.kjwb.layout-compact .group{align-items:center;padding:5px 6px}.kjwb.layout-compact .group>span{display:none}.kjwb.layout-compact .tool{min-width:auto;height:32px;display:inline-flex;grid-template-rows:none;gap:5px;padding:4px 8px}.kjwb.layout-compact .tool .icon{width:18px;height:18px}.kjwb.layout-focus{grid-template-rows:44px 0 minmax(300px,1fr) 32px}.kjwb.layout-focus .ribbon{visibility:hidden;overflow:hidden;pointer-events:none}.kjwb.layout-focus .workspace{grid-template-columns:minmax(0,1fr)!important}.kjwb.layout-focus .side,.kjwb.layout-focus .panel-toggle{display:none!important}
@media(max-width:980px){.kjwb .workspace,.kjwb .workspace.no-layers{grid-template-columns:minmax(0,1fr) 230px}.kjwb .workspace.no-inspector,.kjwb .workspace.no-layers.no-inspector{grid-template-columns:minmax(0,1fr)}.kjwb .side.layers{display:none}.kjwb .panel-toggle[data-action="toggle-layers"]{display:none}.kjwb .tool{min-width:50px;padding-inline:5px}}
@container kjwb (max-width:680px){.kjwb .workspace,.kjwb .workspace.no-layers,.kjwb .workspace.no-inspector,.kjwb .workspace.no-layers.no-inspector{grid-template-columns:minmax(0,1fr)}.kjwb .side.right{display:none}.kjwb .panel-toggle{display:none!important}.kjwb .hide-small{display:none!important}.kjwb .brand{font-size:13px}.kjwb .docname{display:none}.kjwb .group{padding-inline:4px}.kjwb .appbar{gap:3px;padding-inline:6px}.kjwb .layout-select{max-width:92px}}
@container kjwb (max-width:680px){.kjwb .appbar .file-action{width:32px;padding:0}.kjwb .appbar .file-action>[data-copy]{display:none}}
/* Preserve all file actions at phone widths; the mark still identifies the app. */
@container kjwb (max-width:460px){.kjwb .appbar .brand{display:none}.kjwb .appbar .layout-select{padding-inline:4px;max-width:100px}}
@container kjwb (max-width:340px){.kjwb .appbar .mark{display:none}.kjwb .appbar button{padding-inline:5px}.kjwb .appbar{padding-inline:3px}}
@container kjwb (max-width:1620px){
 .kjwb .appbar{gap:4px;padding-inline:6px}
 .kjwb .appbar .file-action,.kjwb .appbar .panel-toggle{padding-inline:6px}
 .kjwb .appbar :is([data-action="save-svg"],[data-action="save-png"],[data-action="print"]) svg{display:none}
 .kjwb .appbar .layout-select{padding-inline:6px}
 .kjwb .ribbon .group{padding-inline:4px}
}
@container kjwb (min-width:681px) and (max-width:1410px){
 .kjwb .appbar .file-action:not([data-action="save-svg"],[data-action="save-png"],[data-action="print"]){width:34px;padding:0}
 .kjwb .appbar .file-action:not([data-action="save-svg"],[data-action="save-png"],[data-action="print"])>[data-copy]{display:none}
}
@container kjwb (min-width:681px) and (max-width:966px){
 .kjwb .appbar .brand,.kjwb .appbar .docname{display:none}
 .kjwb .appbar{gap:2px;padding-inline:4px}
 .kjwb .appbar .panel-toggle svg{display:none}
 .kjwb .appbar button{padding-inline:4px}
 .kjwb .appbar .file-action{padding-inline:3px}
 .kjwb .appbar :is([data-action="save-svg"],[data-action="save-png"],[data-action="print"]) span{display:none}
 .kjwb .appbar [data-action="save-svg"]::after{content:'SVG'}
 .kjwb .appbar [data-action="save-png"]::after{content:'PNG'}
 .kjwb .appbar [data-action="print"]::after{content:'PDF'}
}
.kjwb .drawing-space{position:absolute;top:10px;left:10px;z-index:4;display:flex;align-items:center;flex-wrap:wrap;gap:8px;max-width:calc(100% - 70px);font-size:12px}.kjwb .drawing-space select{max-width:210px;min-height:30px;padding:4px 8px;color:var(--text);background:var(--surface);border:1px solid var(--border);border-radius:var(--radius)}.kjwb .drawing-space span{padding:5px 8px;background:var(--surface);color:var(--muted);border:1px solid var(--border);border-radius:var(--radius)}
`;
const WORKBENCH_CSS = `${KJDRAW_THEME_CSS}\n${WORKBENCH_STYLE}\n.kjwb [hidden]{display:none!important}.kjwb.no-toolbar{grid-template-rows:44px 0 minmax(300px,1fr) 32px}.kjwb.no-toolbar .ribbon{visibility:hidden;overflow:hidden;pointer-events:none}`;
const workbenchStyleSheets = new WeakMap();
function installWorkbenchStyles(container) {
    const scope = container.getRootNode();
    const target = scope instanceof ShadowRoot ? scope : container.ownerDocument;
    if ('adoptedStyleSheets' in target && typeof CSSStyleSheet !== 'undefined') {
        let sheet = workbenchStyleSheets.get(target);
        if (!sheet) {
            sheet = new CSSStyleSheet();
            sheet.replaceSync(WORKBENCH_CSS);
            workbenchStyleSheets.set(target, sheet);
        }
        if (!target.adoptedStyleSheets.includes(sheet)) target.adoptedStyleSheets = [
            ...target.adoptedStyleSheets,
            sheet
        ];
        return;
    }
    const style = container.ownerDocument.createElement('style');
    style.textContent = WORKBENCH_CSS;
    container.append(style);
}
function assertBrowser() {
    if (typeof document === 'undefined') throw new Error('KJDraw workbench requires a browser DOM');
}
function query(root, selector) {
    const element = root.querySelector(selector);
    if (!element) throw new Error(`KJDraw workbench element is missing: ${selector}`);
    return element;
}
function point(event, canvas) {
    const rect = canvas.getBoundingClientRect();
    return [
        event.clientX - rect.left,
        event.clientY - rect.top
    ];
}
function readableFileFormats(sdk) {
    const formats = new Set();
    for (const adapter of sdk.fileAdapters.list()){
        if (typeof adapter.read !== 'function') continue;
        for (const [format, descriptor] of Object.entries(adapter.formats)){
            if (descriptor.read.length && /^[A-Z0-9]+$/i.test(format)) formats.add(format.toUpperCase());
        }
    }
    const builtInOrder = new Map([
        [
            'DXF',
            0
        ],
        [
            'KJD',
            1
        ]
    ]);
    return [
        ...formats
    ].sort((left, right)=>(builtInOrder.get(left) ?? 2) - (builtInOrder.get(right) ?? 2) || left.localeCompare(right));
}
function readableFileAccept(sdk) {
    return readableFileFormats(sdk).map((format)=>`.${format.toLowerCase()}`).join(',');
}
function formatFromName(fileName, sdk) {
    const match = /\.([a-z0-9]+)$/i.exec(fileName);
    const extension = match?.[1]?.toUpperCase();
    return extension && readableFileFormats(sdk).includes(extension) ? extension : undefined;
}
function sourceByteLength(source) {
    if (source instanceof ArrayBuffer || ArrayBuffer.isView(source)) return source.byteLength;
    if (typeof Blob !== 'undefined' && source instanceof Blob) return source.size;
    return null;
}
const largeDxfCeiling = {
    maxBytes: 64 * 1024 ** 2,
    maxEntities: 1_000_000,
    maxTags: 8_000_000
};
function largeDxfReadOptions(options, hostLimit) {
    const limits = {
        ...largeDxfCeiling,
        maxBytes: Math.min(hostLimit, largeDxfCeiling.maxBytes)
    };
    const nested = options.limits;
    for (const key of Object.keys(limits)){
        for (const value of [
            options[key],
            nested?.[key]
        ]){
            if (value == null) continue;
            if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) throw new RangeError(`Invalid DXF limit: ${key}`);
            limits[key] = Math.min(limits[key], value);
        }
    }
    return {
        ...options,
        limits,
        dxfWorker: options.dxfWorker ?? true
    };
}
function entityIdsFromCommandResult(value) {
    const ids = new Set();
    const seen = new WeakSet();
    const visit = (candidate)=>{
        if (!candidate || typeof candidate !== 'object') return;
        if (seen.has(candidate)) return;
        seen.add(candidate);
        if (Array.isArray(candidate)) {
            for (const item of candidate)visit(item);
            return;
        }
        const record = candidate;
        if (record.kind === 'entity' && typeof record.id === 'string') {
            ids.add(record.id);
            return;
        }
        for (const item of Object.values(record))visit(item);
    };
    visit(value);
    return [
        ...ids
    ];
}
function downloadBytes(content, name, type) {
    let part;
    if (content instanceof Uint8Array) part = content;
    else if (content instanceof ArrayBuffer) part = content;
    else part = String(content ?? '');
    const url = URL.createObjectURL(new Blob([
        part
    ], {
        type
    }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url), 30_000);
}
async function starterDocument(sdk) {
    return createIndustrySample(sdk, 'sample-site-plan');
}
function availableDocumentId(sdk, prefix) {
    const base = `${prefix}-${Date.now()}`;
    let documentId = base;
    let copy = 2;
    while(sdk.documents.has(documentId))documentId = `${base}-${copy++}`;
    return documentId;
}
const workbenchDocumentLeases = new WeakMap();
function acquireDocumentLease(sdk, workbench, document1, generated) {
    let leases = workbenchDocumentLeases.get(sdk);
    if (!leases) {
        leases = new Map();
        workbenchDocumentLeases.set(sdk, leases);
    }
    const current = leases.get(document1);
    const lease = current ?? {
        document: document1,
        viewers: new Set(),
        generated: false
    };
    lease.generated ||= generated;
    lease.viewers.add(workbench);
    leases.set(document1, lease);
}
function releaseDocumentLease(sdk, workbench, document1) {
    const leases = workbenchDocumentLeases.get(sdk);
    const lease = leases?.get(document1);
    if (!leases || !lease) return;
    lease.viewers.delete(workbench);
    if (lease.viewers.size) return;
    leases.delete(document1);
    if (!leases.size) workbenchDocumentLeases.delete(sdk);
    if (lease.generated && sdk.documents.get(document1.id) === document1) sdk.closeDocument(document1.id);
}
function hasOtherDocumentViewer(sdk, workbench, document1) {
    const lease = workbenchDocumentLeases.get(sdk)?.get(document1);
    if (!lease) return false;
    for (const viewer of lease.viewers)if (viewer !== workbench) return true;
    return false;
}
export class KJDrawWorkbench {
    container;
    root;
    sdk;
    renderer;
    ready;
    #options;
    #locale;
    #theme;
    #layout;
    #drawingLayoutId = null;
    #tool = 'select';
    #canvas;
    #overlay;
    #overlayContext;
    #overlayObserver = null;
    #abort = new AbortController();
    #disposeDocument = null;
    #disposeSelection = null;
    #draftStart = null;
    #draftPoints = [];
    #cursorWorld = null;
    #draftInputDirection = null;
    #snapPreparation = null;
    #snapWorld = null;
    #snapMode = null;
    #snapCandidate = null;
    #pendingText = 'KJDraw';
    #pendingTextType = 'TEXT';
    #panStart = null;
    #activePointer = null;
    #selectionDrag = null;
    #boxSelection = null;
    #gripGesture = null;
    #fenceSelection = null;
    #fencePointer = null;
    #hoverGrip = null;
    #cancelledPointers = new Set();
    #ignoredPointers = new Set();
    #transformGesture = null;
    #modificationGesture = null;
    #pageBinding = null;
    #snapSettingsBinding = null;
    #dimensionStyleBinding = null;
    #textStyleBinding = null;
    #boundarySession = null;
    #boundaryPointer = null;
    #boundaryPreview = null;
    #gestureEpoch = 0;
    #draftGesture = null;
    #draftOptions = new Map();
    #message = '';
    #fileName = 'drawing.kjd';
    #maxFileBytes;
    #fileReadAbort = null;
    #leasedDocument = null;
    #commandQueue = Promise.resolve();
    #pendingCommandCount = 0;
    #commandInputVersion = 0;
    #commandSequence = 0;
    constructor(container, options = {}){
        assertBrowser();
        if (!(container instanceof HTMLElement) && !(container instanceof ShadowRoot)) throw new TypeError('KJDrawWorkbench requires an HTMLElement or ShadowRoot');
        this.container = container;
        this.#locale = options.locale ?? 'en';
        this.#theme = options.theme ?? 'dark';
        this.#layout = normalizeWorkbenchLayout(options.layout);
        this.#options = {
            ...options,
            layout: this.#layout
        };
        this.#maxFileBytes = Number(options.maxFileBytes ?? 64 * 1024 * 1024);
        if (!Number.isSafeInteger(this.#maxFileBytes) || this.#maxFileBytes <= 0) throw new RangeError('maxFileBytes must be a positive safe integer');
        this.sdk = options.sdk ?? createKJDrawSDK();
        installWorkbenchStyles(container);
        this.root = document.createElement('section');
        this.root.className = `kjwb ${this.#theme} layout-${this.#layout}${options.toolbar === false ? ' no-toolbar' : ''}`;
        this.root.tabIndex = 0;
        this.root.dataset.commandState = 'idle';
        this.root.setAttribute('aria-busy', 'false');
        this.root.innerHTML = this.#markup();
        const boundaryActions = document.createElement('div');
        boundaryActions.className = 'draft-actions boundary-actions';
        boundaryActions.dataset.boundaryActions = '';
        boundaryActions.hidden = true;
        boundaryActions.innerHTML = `<span class="boundary-summary" data-boundary-summary></span><button type="button" data-action="boundary-confirm" data-copy="confirmBoundaries">${this.#t('confirmBoundaries')}</button><button type="button" data-action="boundary-finish" data-copy="finish">${this.#t('finish')}</button><button type="button" data-action="boundary-cancel" data-copy="cancel">${this.#t('cancel')}</button>`;
        query(this.root, '.canvas-wrap').append(boundaryActions);
        container.append(this.root);
        this.#canvas = query(this.root, 'canvas[data-canvas]');
        this.#overlay = query(this.root, 'canvas[data-overlay]');
        const overlayContext = this.#overlay.getContext('2d');
        if (!overlayContext) throw new Error('Canvas 2D overlay is unavailable');
        this.#overlayContext = overlayContext;
        this.renderer = new KJCanvasRenderer(this.#canvas, {
            theme: this.#theme,
            grid: options.grid ?? true,
            padding: 82
        });
        navigation.get(this.renderer).enable();
        if (typeof ResizeObserver !== 'undefined') {
            this.#overlayObserver = new ResizeObserver(()=>this.#drawOverlay());
            this.#overlayObserver.observe(this.#canvas);
        }
        this.#bind();
        const initialDocument = options.document === undefined ? 'sample' : options.document;
        this.ready = this.#initialize(initialDocument);
    }
    get document() {
        return this.renderer.document;
    }
    get #selection() {
        return this.document ? this.sdk.getSelectionManager(this.document.id)?.active ?? null : null;
    }
    get locale() {
        return this.#locale;
    }
    get theme() {
        return this.#theme;
    }
    get layout() {
        return this.#layout;
    }
    get drawingLayoutId() {
        return this.#drawingLayoutId;
    }
    get spaceId() {
        return this.renderer.spaceId ?? this.document?.spaces.modelSpaceId ?? null;
    }
    get paperPreview() {
        return this.#drawingLayoutId !== null;
    }
    get #readOnly() {
        return this.#options.readonly === true || this.paperPreview;
    }
    get tool() {
        return this.#tool;
    }
    setDrawingLayout(layoutId) {
        if (this.#abort.signal.aborted) throw new Error('KJDraw workbench has been disposed');
        const drawing = this.document;
        if (!drawing) throw new Error('No active KJDraw document');
        const layout = layoutId === null ? null : this.#paperLayouts().find((item)=>item.id === layoutId);
        if (layoutId !== null && !layout) throw new RangeError('Drawing layout must be an existing paper-space layout');
        if (this.#drawingLayoutId === layoutId) return this;
        this.#cancelGesture();
        this.#drawingLayoutId = layoutId;
        this.renderer.setSpace(layout ? String(layout.payload.blockRecordId) : null);
        this.#selection?.clear();
        this.renderer.setSelection([]);
        this.setTool('select');
        this.#refreshDocumentPanels();
        this.renderer.fit();
        this.#refreshViewport();
        this.#setMessage(this.#t(this.paperPreview ? 'paperPreview' : 'ready'));
        this.root.dispatchEvent(new CustomEvent('kjdraw:space', {
            detail: {
                document: drawing,
                layoutId,
                spaceId: this.spaceId,
                readonly: this.#readOnly
            },
            bubbles: true,
            composed: true
        }));
        return this;
    }
    #paperLayouts() {
        const drawing = this.document;
        if (!drawing) return [];
        const spaces = drawing.spaces, result = [];
        for (const id of spaces.layoutIds){
            const layout = drawing.getObject(id), ownerId = String(layout?.payload.blockRecordId ?? ''), owner = drawing.getObject(ownerId);
            if (layout?.kind === 'layout' && !layout.erased && owner?.kind === 'block-record' && !owner.erased && owner.payload.isSpace === true && spaces.paperSpaceIds.includes(ownerId)) result.push(layout);
        }
        return result.sort((a, b)=>Number(a.payload.tabOrder ?? 0) - Number(b.payload.tabOrder ?? 0));
    }
    #syncDrawingLayouts() {
        const layouts = this.#paperLayouts();
        if (this.#drawingLayoutId !== null && !layouts.some((layout)=>layout.id === this.#drawingLayoutId)) {
            this.#cancelGesture();
            this.#drawingLayoutId = null;
            this.renderer.setSpace(null);
            this.#selection?.clear();
            this.renderer.setSelection([]);
            this.setTool('select');
            this.renderer.fit();
        }
        const select = this.root.querySelector('[data-drawing-layout]');
        if (select) {
            const rows = [
                {
                    id: '',
                    name: this.#t('modelSpace')
                },
                ...layouts.map((layout)=>({
                        id: layout.id,
                        name: String(layout.name ?? layout.id)
                    }))
            ];
            select.replaceChildren(...rows.map((row)=>{
                const option = document.createElement('option');
                option.value = row.id;
                option.textContent = row.name;
                return option;
            }));
            select.value = this.#drawingLayoutId ?? '';
            select.setAttribute('aria-label', this.#t('drawingSpace'));
            select.title = this.#t('drawingSpace');
        }
        this.root.dataset.drawingSpace = this.paperPreview ? 'paper' : 'model';
        const notice = this.root.querySelector('[data-paper-preview]');
        if (notice) {
            notice.hidden = !this.paperPreview;
            notice.textContent = this.#t('paperPreview');
        }
    }
    #syncEditability() {
        const allowed = this.paperPreview ? [
            'select',
            'fence',
            'pan'
        ] : [
            'select',
            'fence',
            'pan',
            'measure'
        ];
        for (const button of this.root.querySelectorAll('[data-command-template],[data-action="erase"],[data-action="modify"],[data-action="draft"],[data-action="block-create"],[data-action="component-library"],[data-action="page-setup"],[data-action="dimension-styles"],[data-action="text-styles"],[data-tool]'))button.disabled = this.#readOnly && !allowed.includes(button.dataset.tool ?? '');
        const command = this.root.querySelector('[data-command]'), run = this.root.querySelector('[data-action="run-command"]');
        if (command) command.disabled = this.paperPreview;
        if (run) run.disabled = this.paperPreview;
    }
    setOptions(options) {
        if (this.#abort.signal.aborted) throw new Error('KJDraw workbench has been disposed');
        if (options.maxFileBytes !== undefined) {
            const nextLimit = Number(options.maxFileBytes);
            if (!Number.isSafeInteger(nextLimit) || nextLimit <= 0) throw new RangeError('maxFileBytes must be a positive safe integer');
            this.#maxFileBytes = nextLimit;
        }
        this.#options = {
            ...this.#options,
            ...options
        };
        if (options.layout !== undefined) this.setLayout(options.layout);
        if (options.readonly === true) this.#cancelGesture();
        if (options.grid !== undefined) this.renderer.setGrid(options.grid);
        const workspace = query(this.root, '.workspace');
        workspace.classList.toggle('no-layers', this.#options.showLayers === false);
        workspace.classList.toggle('no-inspector', this.#options.showInspector === false);
        this.root.classList.toggle('no-toolbar', this.#options.toolbar === false);
        query(this.root, '.side.layers').hidden = this.#options.showLayers === false;
        query(this.root, '.side.right').hidden = this.#options.showInspector === false;
        const layersToggle = this.root.querySelector('[data-action="toggle-layers"]');
        const inspectorToggle = this.root.querySelector('[data-action="toggle-inspector"]');
        const syncPanelToggle = (button, visible)=>{
            if (!button) return;
            button.classList.toggle('active', visible);
            button.setAttribute('aria-pressed', String(visible));
        };
        syncPanelToggle(layersToggle, this.#options.showLayers !== false);
        syncPanelToggle(inspectorToggle, this.#options.showInspector !== false);
        this.#syncEditability();
        if (this.#readOnly && ![
            'select',
            'fence',
            'pan',
            'measure'
        ].includes(this.#tool)) this.setTool('select');
        this.#refreshDocumentPanels();
        this.renderer.resize();
        this.#drawOverlay();
        return this;
    }
    setLocale(locale) {
        if (locale !== 'en' && locale !== 'zh-CN') throw new RangeError(`Unsupported KJDraw workbench locale: ${String(locale)}`);
        this.#locale = locale;
        this.#initDock();
        this.#boundarySession?.setLocale(locale === 'zh-CN' ? 'zh' : 'en');
        this.#updateCopy();
        this.#refreshDocumentPanels();
        this.#syncBoundaryActions();
        const modificationPoint = this.#modificationGesture?.definition.pointKeys[this.#modificationGesture.points.length];
        this.#setMessage(this.#draftGesture ? this.#draftPrompt(this.#draftGesture.session.state.nextPoint) : this.#boundarySession ? this.#boundaryPrompt() : modificationPoint ? this.#localizedControlText(modificationPoint.label) : this.#fenceSelection ? this.#t('fenceHint') : this.#tool === 'select' ? this.#t('selectionHint') : this.#t('ready'));
        return this;
    }
    snapshot() {
        const drawing = this.document;
        return Object.freeze({
            locale: this.#locale,
            theme: this.#theme,
            layout: this.#layout,
            drawingLayoutId: this.drawingLayoutId,
            spaceId: this.spaceId,
            paperPreview: this.paperPreview,
            tool: this.#tool,
            documentId: drawing?.id ?? null,
            revision: drawing?.revision ?? 0,
            entityCount: drawing?.listEntities().length ?? 0,
            selectedIds: Object.freeze([
                ...this.#selection?.ids ?? []
            ]),
            render: this.renderer.report
        });
    }
    setTheme(theme) {
        if (theme !== 'dark' && theme !== 'light') throw new RangeError(`Unsupported KJDraw workbench theme: ${String(theme)}`);
        this.#theme = theme;
        this.root.classList.toggle('dark', theme === 'dark');
        this.root.classList.toggle('light', theme === 'light');
        this.renderer.setTheme(theme);
        const toggle = this.root.querySelector('[data-action="theme"]');
        const toggleIcon = toggle?.querySelector('[data-theme-icon]');
        if (toggleIcon) toggleIcon.innerHTML = kjdrawIcon(theme === 'dark' ? 'sun' : 'moon');
        this.#refreshViewport();
        return this;
    }
    setLayout(value) {
        if (this.#abort.signal.aborted) throw new Error('KJDraw workbench has been disposed');
        const layout = normalizeWorkbenchLayout(value);
        if (layout !== this.#layout) {
            if (this.#boundarySession) this.#cancelGesture();
            else this.#cancelPointer();
        }
        this.#layout = layout;
        this.#options = {
            ...this.#options,
            layout
        };
        for (const candidate of KJDRAW_LAYOUTS)this.root.classList.toggle(`layout-${candidate}`, candidate === layout);
        const select = this.root.querySelector('[data-layout]');
        if (select) select.value = layout;
        this.renderer.resize();
        this.#drawOverlay();
        return this;
    }
    setTool(tool) {
        const tools = [
            'select',
            'fence',
            'pan',
            ...DRAFT_TOOLS,
            'text',
            'measure',
            'move',
            'copy'
        ];
        if (!tools.includes(tool)) throw new RangeError(`Unsupported KJDraw workbench tool: ${String(tool)}`);
        if (this.#readOnly && !(this.paperPreview ? [
            'select',
            'fence',
            'pan'
        ] : [
            'select',
            'fence',
            'pan',
            'measure'
        ]).includes(tool)) {
            this.#setMessage(this.#t(this.paperPreview ? 'paperPreview' : 'readonly'));
            return this;
        }
        this.#cancelGesture();
        this.#tool = tool;
        if (tool === 'fence' && this.document) this.#fenceSelection = {
            document: this.document,
            revision: this.document.revision,
            points: [],
            operation: 'replace'
        };
        if (tool === 'move' || tool === 'copy') this.#beginTransformGesture(tool);
        if (DRAFT_TOOLS.includes(tool)) this.#beginDraftGesture(tool);
        this.#canvas.classList.toggle('crosshair', DRAFT_TOOLS.includes(tool) || [
            'fence',
            'text',
            'measure',
            'move',
            'copy'
        ].includes(tool));
        this.#canvas.classList.toggle('pan', tool === 'pan');
        for (const button of this.root.querySelectorAll('[data-tool]'))button.classList.toggle('active', button.dataset.tool === tool);
        this.#hideSnap();
        this.#drawOverlay();
        this.#setMessage(this.#draftGesture ? this.#draftPrompt(this.#draftGesture.session.state.nextPoint) : tool === 'fence' ? this.#t('fenceHint') : tool === 'select' ? this.#t('selectionHint') : tool === 'text' ? this.#t('textPrompt') : tool === 'move' || tool === 'copy' ? this.#selection?.size ? this.#t('basePoint') : this.#t('selectObjects') : this.#t('firstPoint'));
        this.#syncDraftActions();
        return this;
    }
    async setDocument(document1) {
        this.#fileReadAbort?.abort();
        return this.#setDocument(document1, false);
    }
    async #setDocument(document1, generated) {
        if (this.#abort.signal.aborted) throw new Error('KJDraw workbench has been disposed');
        const registered = this.sdk.documents.get(document1.id);
        if (registered && registered !== document1) throw new Error(`A different KJDraw document is already attached with id: ${document1.id}`);
        if (this.document !== document1) this.#cancelGesture();
        if (!registered) this.sdk.attachDocument(document1);
        this.sdk.setActiveDocument(document1.id);
        const previousLease = this.#leasedDocument;
        const acquire = previousLease !== document1;
        if (acquire) acquireDocumentLease(this.sdk, this, document1, generated);
        try {
            this.#drawingLayoutId = null;
            this.renderer.setDocument(document1, {
                spaceId: null,
                fit: true
            });
            this.#subscribeDocument(document1);
            const selection = this.sdk.getSelectionManager(document1.id)?.active;
            const modelIds = selection?.ids.filter((id)=>document1.getObject(id)?.ownerId === document1.spaces.modelSpaceId) ?? [];
            if (selection && modelIds.length !== selection.ids.length) selection.replace(modelIds);
            if (modelIds.length) this.renderer.setSelection(modelIds);
            if (DRAFT_TOOLS.includes(this.#tool)) this.#beginDraftGesture(this.#tool);
            if (this.#tool === 'fence') this.#fenceSelection = {
                document: document1,
                revision: document1.revision,
                points: [],
                operation: 'replace'
            };
            this.#leasedDocument = document1;
            if (previousLease && previousLease !== document1) releaseDocumentLease(this.sdk, this, previousLease);
            this.#fileName = `${document1.id}.kjd`;
            this.#refreshDocumentPanels();
            this.#refreshViewport();
            this.root.dispatchEvent(new CustomEvent('kjdraw:document', {
                detail: {
                    document: document1
                },
                bubbles: true,
                composed: true
            }));
            return this;
        } catch (error) {
            if (acquire) releaseDocumentLease(this.sdk, this, document1);
            throw error;
        }
    }
    async #openPickedFile(file) {
        const confirm = this.#options.confirmLargeDxf;
        const regular = ()=>this.open(file, {
                fileName: file.name
            });
        if (!confirm || file.size > Math.min(this.#maxFileBytes, largeDxfCeiling.maxBytes) || formatFromName(file.name, this.sdk) !== 'DXF' || this.sdk.fileAdapters.find({
            format: 'DXF'
        })?.id !== 'kanjie.dxf.ascii') {
            await regular();
            return;
        }
        let reason = 'size';
        if (file.size <= 20 * 1024 ** 2) {
            try {
                await regular();
                return;
            } catch (error) {
                if (!(error instanceof KJAdapterError) || !(error.cause instanceof KJValidationError)) throw error;
                const match = /^DXF (tag|entity) count exceeds the [0-9]+ read limit$/.exec(error.cause.message);
                if (!match) throw error;
                reason = match[1] === 'tag' ? 'tag' : 'entity';
            }
        }
        this.#fileReadAbort?.abort();
        const request = new AbortController();
        this.#fileReadAbort = request;
        try {
            const approved = await confirm(Object.freeze({
                fileName: file.name,
                bytes: file.size,
                reason,
                signal: request.signal
            }));
            if (request.signal.aborted || this.#abort.signal.aborted) return;
            if (approved !== true) {
                this.#setMessage(this.#t('openCancelled'));
                return;
            }
        } finally{
            if (this.#fileReadAbort === request) this.#fileReadAbort = null;
        }
        await this.open(file, {
            fileName: file.name,
            largeDxf: true
        });
    }
    async open(source, options = {}) {
        if (this.#abort.signal.aborted) throw new Error('KJDraw workbench has been disposed');
        const byteLength = sourceByteLength(source);
        if (byteLength != null && byteLength > this.#maxFileBytes) throw new RangeError(`${this.#t('fileTooLarge')}: ${byteLength.toLocaleString()} > ${this.#maxFileBytes.toLocaleString()} bytes`);
        if (options.signal?.aborted) throw new DOMException('Open aborted', 'AbortError');
        const fileName = options.fileName ?? (typeof File !== 'undefined' && source instanceof File ? source.name : undefined);
        const large = options.largeDxf === true;
        const format = options.format ?? formatFromName((large ? fileName : options.fileName) ?? '', this.sdk);
        if (large) {
            if (format?.toUpperCase() !== 'DXF' || this.sdk.fileAdapters.find({
                ...options,
                format,
                operation: 'read'
            })?.id !== 'kanjie.dxf.ascii') {
                throw new TypeError('largeDxf requires the built-in DXF reader and a DXF filename or format');
            }
            options = largeDxfReadOptions(options, this.#maxFileBytes);
        }
        this.#fileReadAbort?.abort();
        const controller = new AbortController();
        this.#fileReadAbort = controller;
        const abort = ()=>controller.abort();
        options.signal?.addEventListener('abort', abort, {
            once: true
        });
        const preview = createDxfPreview(this.#canvas, this.#theme);
        let status = format?.toUpperCase() === 'DXF' ? this.#dxfOpenStatus(controller) : null;
        const clear = ()=>{
            preview.dispose();
            status?.dispose();
        };
        controller.signal.addEventListener('abort', clear, {
            once: true
        });
        let drawing;
        try {
            drawing = await this.sdk.readDetachedDocument(source, {
                ...options,
                ...format === undefined ? {} : {
                    format
                },
                signal: controller.signal,
                onProgress: (progress)=>{
                    if (controller.signal.aborted || this.#fileReadAbort !== controller) return;
                    if (!format && progress.unit === 'tags') status ??= this.#dxfOpenStatus(controller);
                    if (status) status.progress(progress);
                    else if (format) this.#showFileProgress(progress);
                    options.onProgress?.(progress);
                },
                onDxfPreview: (segments)=>{
                    if (controller.signal.aborted || this.#fileReadAbort !== controller) return;
                    if (!format) status ??= this.#dxfOpenStatus(controller);
                    preview.push(segments);
                    options.onDxfPreview?.(segments);
                }
            });
            try {
                if (status) {
                    controller.signal.throwIfAborted();
                    status.index();
                    await this.renderer.prepareDocument(drawing, {
                        spaceId: null,
                        signal: controller.signal
                    });
                }
                controller.signal.throwIfAborted();
            } catch (error) {
                if (this.sdk.documents.get(drawing.id) !== drawing) drawing.unbindAuthority();
                throw error;
            }
        } catch (error) {
            if (controller.signal.aborted) {
                if (this.#fileReadAbort === controller && !this.#abort.signal.aborted) this.#setMessage(this.#t('openCancelled'));
                throw new DOMException('Open aborted', 'AbortError');
            }
            if (status) this.#setMessage(this.#t('openFailed'));
            throw error;
        } finally{
            if (this.#fileReadAbort === controller) this.#fileReadAbort = null;
            options.signal?.removeEventListener('abort', abort);
            controller.signal.removeEventListener('abort', clear);
            clear();
        }
        try {
            const previous = this.sdk.documents.get(drawing.id);
            if (previous && previous !== drawing) {
                if (previous !== this.document) throw new Error(`Another drawing is already open with id: ${drawing.id}`);
                if (hasOtherDocumentViewer(this.sdk, this, previous)) {
                    throw new Error(`Drawing ${drawing.id} is shared by another KJDraw workbench; load it as a separate document before reopening`);
                }
                this.#releaseCurrentDocumentLease();
                this.sdk.closeDocument(drawing.id);
            }
            await this.#setDocument(drawing, large && !previous);
        } catch (error) {
            if (this.sdk.documents.get(drawing.id) !== drawing) drawing.unbindAuthority();
            if (status && !this.#fileReadAbort) this.#setMessage(this.#t('openFailed'));
            throw error;
        }
        this.#fileName = fileName ?? `${drawing.id}.${String(format ?? (status ? 'dxf' : 'kjd')).toLowerCase()}`;
        this.#setMessage(`${this.#t('open')} · ${this.#fileName}`);
        return drawing;
    }
    openBaseReview(previous) {
        const drawing = this.document;
        const active = ()=>drawing && this.document === drawing && this.spaceId === drawing.modelSpaceId && this.sdk.documents.get(drawing.id) === drawing && !this.#abort.signal.aborted ? drawing : null;
        return openBaseReviewPanel({
            root: this.root,
            getDocument: active,
            locale: this.#locale,
            theme: this.#theme,
            signal: this.#abort.signal,
            ...previous ? {
                previous
            } : {},
            ...!this.#readOnly && !this.paperPreview ? {
                onClouds: async (review, signal, indices)=>{
                    if (active() !== drawing || !drawing || this.#readOnly) throw Error('Reopen the review');
                    await addRevisionClouds(drawing, review, {
                        approved: true,
                        signal,
                        indices
                    });
                    this.#refreshViewport();
                },
                onApply: async (review, ids, signal)=>{
                    const doc = active();
                    if (!doc || this.#readOnly || this.paperPreview) throw new Error('Review is no longer editable');
                    await transferReviewNotes(doc, review, {
                        ids,
                        approved: true,
                        signal
                    });
                    this.#refreshViewport();
                }
            } : {}
        });
    }
    #proDock;
    #initDock() {
        this.#proDock?.disconnect();
        return this.#proDock = createToolDock({
            root: this.root,
            locale: this.#locale,
            signal: this.#abort.signal,
            getDocument: ()=>this.document,
            open: (n)=>{
                try {
                    this.openProfessionalTool(n);
                } catch (error) {
                    this.#setMessage(String(error));
                }
            }
        });
    }
    openProfessionalTool(operation = 23) {
        const getDocument = ()=>this.spaceId === this.document?.modelSpaceId ? this.document : null;
        const canEdit = ()=>!!getDocument() && !this.#readOnly;
        const options = {
            root: this.root,
            getDocument,
            getSelection: ()=>this.#selection?.ids ?? [],
            locale: this.#locale,
            signal: this.#abort.signal,
            canEdit,
            onApplied: ()=>{
                this.renderer.render();
                this.#refreshViewport();
            },
            operation
        };
        if (!Number.isInteger(operation) || operation < 1 || operation > 48) throw Error('Invalid drawing tool');
        if (operation === 2 || operation === 3) return this.openBaseReview();
        if (operation >= 5 && operation <= 11) return openFormatTools(options);
        if (operation >= 12 && operation <= 34 && operation !== 23) return openDraftingExtras(this, this.#abort.signal, canEdit, operation);
        if (operation >= 35 && operation <= 44) return openPlanToolsPanel({
            ...options,
            selection: options.getSelection(),
            theme: this.#theme,
            backend: this.sdk.contourBackend
        });
        return (this.#proDock ?? this.#initDock()).show(operation);
    }
    openParameters() {
        const space = this.spaceId;
        return openParameterPanel({
            root: this.root,
            locale: this.#locale,
            theme: this.#theme,
            signal: this.#abort.signal,
            getDocument: ()=>this.spaceId === space ? this.document : null,
            selection: this.#selection?.ids ?? [],
            ...!this.#readOnly && space === this.document?.spaces.modelSpaceId ? {
                apply: (command, args, expectedRevision)=>this.execute(command, args, {
                        expectedRevision
                    })
            } : {}
        });
    }
    openInspection({ view, operation, preview } = {}) {
        const space = this.spaceId;
        return openDrawingInspection({
            root: this.root,
            getDocument: ()=>this.spaceId === space ? this.document : null,
            getSelection: ()=>this.#selection?.ids ?? [],
            locale: this.#locale,
            theme: this.#theme,
            backend: this.sdk.contourBackend,
            signal: this.#abort.signal,
            ...view ? {
                view
            } : {},
            ...operation ? {
                operation
            } : {},
            ...preview ? {
                preview
            } : {},
            ...!this.#readOnly ? {
                apply: async (request)=>{
                    const command = request.operation === 'offset' ? 'CONTOUROFFSET' : 'CONTOURBOOLEAN';
                    return this.execute(command, {
                        ...request
                    }, {
                        expectedRevision: request.expectedRevision
                    });
                }
            } : {}
        });
    }
    async execute(command, args = {}, options = {}) {
        if (this.#abort.signal.aborted) throw new Error('KJDraw workbench has been disposed');
        if (this.paperPreview && command.toUpperCase() !== 'SELECT') throw new Error(this.#t('paperPreview'));
        if (this.paperPreview && (!Array.isArray(args.ids) || args.ids.some((id)=>this.document?.getObject(String(id))?.ownerId !== this.spaceId))) throw new Error('Selection must belong to the displayed paper space');
        if (this.#readOnly && ![
            'SELECT',
            'SELECTBYPROPERTY',
            'QSELECT',
            'SEARCH',
            'FIND',
            'LENGTH',
            'AREA',
            'DISTANCE',
            'NEAREST',
            'INTERSECT',
            'ANGLE'
        ].includes(command.toUpperCase())) throw new Error('This editor is read only');
        const drawing = this.document;
        if (!drawing) throw new Error('No active KJDraw document');
        if (this.sdk.documents.get(drawing.id) !== drawing) throw new Error('This drawing was closed or replaced by the host; setDocument before editing');
        this.#activateDocument();
        const receipt = await this.sdk.executeCommand(this.sdk.createCommandEnvelope(command, args, {
            document: drawing,
            expectedRevision: options.expectedRevision ?? drawing.revision,
            origin: 'ui'
        }));
        this.#setMessage(`${command} · REV ${drawing.revision}`);
        this.#refreshViewport();
        return receipt;
    }
    async save(format = 'KJD', options = {}) {
        if (this.#abort.signal.aborted) throw new Error('KJDraw workbench has been disposed');
        const drawing = this.document;
        if (!drawing) throw new Error('No active KJDraw document');
        const output = await this.sdk.writeDocument(drawing, {
            ...options,
            format,
            ...format === 'SVG' ? {
                layoutId: options.layoutId ?? this.#drawingLayoutId ?? drawing.spaces.activeLayoutId
            } : {},
            ...format === 'DXF' && options.version == null ? {
                version: '2018'
            } : {}
        });
        if (this.#abort.signal.aborted) throw new Error('KJDraw workbench has been disposed');
        if (options.download !== false) {
            const extension = format.toLowerCase();
            const base = (options.fileName ?? this.#fileName).replace(/\.[^.]+$/, '') || drawing.id;
            downloadBytes(output, `${base}.${extension}`, format === 'DXF' ? 'application/dxf' : format === 'SVG' ? 'image/svg+xml' : 'application/vnd.kanjie.kjdraw+json');
        }
        this.#setMessage(`${format} · ${drawing.fingerprint()}`);
        return output;
    }
    async print(options = {}) {
        if (this.#abort.signal.aborted) throw new Error('KJDraw workbench has been disposed');
        const drawing = this.document;
        if (!drawing) throw new Error('No active KJDraw document');
        const layout = this.#drawingLayoutId;
        const output = await openDrawingPrintWindow(drawing, {
            ...options,
            layoutId: options.layoutId ?? layout ?? drawing.spaces.activeLayoutId,
            locale: this.#locale,
            title: options.title ?? this.#fileName,
            ...this.root.ownerDocument.defaultView ? {
                ownerWindow: this.root.ownerDocument.defaultView
            } : {},
            isCurrent: ()=>!this.#abort.signal.aborted && this.document === drawing && this.#drawingLayoutId === layout
        });
        if (!this.#abort.signal.aborted && this.document === drawing) this.#setMessage(this.#t('printOpened'));
        return output;
    }
    async exportPng(options = {}) {
        if (this.#abort.signal.aborted) throw new Error('KJDraw workbench has been disposed');
        const drawing = this.document;
        if (!drawing) throw new Error('No active KJDraw document');
        const selectedLayout = this.#drawingLayoutId;
        const layoutId = options.layoutId ?? selectedLayout ?? drawing.spaces.activeLayoutId;
        const output = await exportDrawingPng(drawing, {
            layoutId,
            ...options.maxEdge === undefined ? {} : {
                maxEdge: options.maxEdge
            },
            ...options.theme === undefined ? {} : {
                theme: options.theme
            },
            ...options.allowPartial === undefined ? {} : {
                allowPartial: options.allowPartial
            }
        });
        if (this.#abort.signal.aborted) throw new Error('KJDraw workbench has been disposed');
        if (this.document !== drawing || options.layoutId === undefined && this.#drawingLayoutId !== selectedLayout) throw new Error('Drawing or selected layout changed during PNG export');
        if (options.download !== false) {
            const encoded = output.dataUrl.slice('data:image/png;base64,'.length);
            const ownerWindow = this.root.ownerDocument.defaultView;
            if (!ownerWindow) throw new Error('PNG download requires a browser window');
            const binary = ownerWindow.atob(encoded), bytes = new Uint8Array(binary.length);
            for(let index = 0; index < binary.length; index++)bytes[index] = binary.charCodeAt(index);
            const base = (options.fileName ?? this.#fileName).replace(/\.[^.]+$/, '') || drawing.id;
            downloadBytes(bytes, `${base}.png`, output.mimeType);
        }
        this.#setMessage(`${output.pixelWidth} × ${output.pixelHeight} px · PNG`);
        return output;
    }
    dispose() {
        if (this.#abort.signal.aborted) return;
        this.#fileReadAbort?.abort();
        this.#fileReadAbort = null;
        this.#cancelGesture();
        this.#abort.abort();
        this.#snapPreparation?.abort();
        this.#disposeDocument?.();
        this.#disposeDocument = null;
        this.#disposeSelection?.();
        this.#disposeSelection = null;
        this.#overlayObserver?.disconnect();
        this.#overlayObserver = null;
        this.renderer.dispose();
        this.root.remove();
        this.#releaseCurrentDocumentLease();
    }
    async #initialize(input) {
        try {
            const drawing = input && typeof input === 'object' ? input : input === 'blank' || input === null ? this.sdk.createDocument({
                documentId: availableDocumentId(this.sdk, 'drawing'),
                units: 'millimeter'
            }) : await starterDocument(this.sdk);
            const generated = input === null || typeof input === 'string';
            if (this.#abort.signal.aborted) {
                if (generated) {
                    if (this.sdk.documents.get(drawing.id) === drawing) this.sdk.closeDocument(drawing.id);
                }
                return this;
            }
            await this.#setDocument(drawing, generated);
            this.#setMessage(this.#t('selectionHint'));
            return this;
        } catch (error) {
            this.#handleError(error);
            throw error;
        }
    }
    #markup() {
        const t = (key)=>this.#t(key);
        const icon = (name, attributes = '')=>`<span class="icon" aria-hidden="true" ${attributes}>${kjdrawIcon(name)}</span>`;
        const readonly = this.#readOnly === true;
        const showLayers = this.#options.showLayers !== false;
        const showInspector = this.#options.showInspector !== false;
        const layoutCopy = {
            classic: 'layoutClassic',
            compact: 'layoutCompact',
            focus: 'layoutFocus'
        };
        return `<header class="appbar"><span class="mark" aria-hidden="true">${icon('logo')}</span><span class="brand">KJDraw</span><span class="docname" data-document-name>${t('sample')}</span><span class="spacer"></span>
        <input class="file-input" type="file" accept="${readableFileAccept(this.sdk)}" aria-label="${t('open')}" data-file>
        <select class="layout-select" data-layout aria-label="${t('layout')}" title="${t('layout')}">${KJDRAW_LAYOUTS.map((layout)=>`<option value="${layout}" data-copy="${layoutCopy[layout]}"${layout === this.#layout ? ' selected' : ''}>${t(layoutCopy[layout])}</option>`).join('')}</select>
        <button type="button" class="panel-toggle hide-small ${showLayers ? 'active' : ''}" data-action="toggle-layers" aria-pressed="${showLayers}">${icon('layers')}<span data-copy="layers">${t('layers')}</span></button>
        <button type="button" class="panel-toggle hide-small ${showInspector ? 'active' : ''}" data-action="toggle-inspector" aria-pressed="${showInspector}">${icon('panel')}<span data-copy="properties">${t('properties')}</span></button>
        <button type="button" class="file-action" data-action="open" data-copy-title="open" aria-label="${t('open')}" title="${t('open')}">${icon('open')}<span data-copy="open">${t('open')}</span></button><button type="button" class="file-action hide-small" data-action="save-kjd" data-copy-title="saveKjd" aria-label="${t('saveKjd')}" title="${t('saveKjd')}">${icon('save')}<span data-copy="saveKjd">${t('saveKjd')}</span></button><button type="button" class="file-action primary" data-action="save-dxf" data-copy-title="exportDxf" aria-label="${t('exportDxf')}" title="${t('exportDxf')}">${icon('export')}<span data-copy="exportDxf">${t('exportDxf')}</span></button><button type="button" data-action="theme" data-copy-title="theme" title="${t('theme')}">${icon(this.#theme === 'dark' ? 'sun' : 'moon', 'data-theme-icon')}</button><button type="button" data-action="language"><span data-copy="language">${t('language')}</span></button>
        <button type="button" class="file-action hide-small" data-action="save-svg" data-copy-title="exportSvg" title="${t('exportSvg')}" aria-label="${t('exportSvg')}">${icon('export')}<span data-copy="exportSvg">${t('exportSvg')}</span></button>
        <button type="button" class="file-action hide-small" data-action="save-png" data-copy-title="exportPng" title="${t('exportPng')}" aria-label="${t('exportPng')}">${icon('export')}<span data-copy="exportPng">${t('exportPng')}</span></button>
        <button type="button" class="file-action hide-small" data-action="print" data-copy-title="print" title="${t('print')}" aria-label="${t('print')}">${icon('export')}<span data-copy="print">${t('print')}</span></button>
        <button type="button" class="file-action" data-action="page-setup" data-copy-title="pageSetup" title="${t('pageSetup')}" aria-label="${t('pageSetup')}" ${readonly ? 'disabled' : ''}>${icon('panel')}<span data-copy="pageSetup">${t('pageSetup')}</span></button>
        <button type="button" class="file-action hide-small" data-action="dimension-styles" data-copy-title="dimensionStyles" title="${t('dimensionStyles')}" aria-label="${t('dimensionStyles')}" ${readonly ? 'disabled' : ''}>${icon('measure')}<span data-copy="dimensionStyles">${t('dimensionStyles')}</span></button>
        <button type="button" class="file-action hide-small" data-action="text-styles" data-copy-title="textStyles" title="${t('textStyles')}" aria-label="${t('textStyles')}" ${readonly ? 'disabled' : ''}>${icon('text')}<span data-copy="textStyles">${t('textStyles')}</span></button>
      </header>
      <nav class="ribbon" aria-label="CAD tools">
        <div class="group"><button type="button" class="tool active" data-tool="select">${icon('select')}<small data-copy="select">${t('select')}</small></button><button type="button" class="tool" data-tool="pan">${icon('pan')}<small data-copy="pan">${t('pan')}</small></button><span data-copy="view">${t('view')}</span></div>
        <div class="group"><button type="button" class="tool" data-tool="point" ${readonly ? 'disabled' : ''}>${icon('point')}<small data-draft-label="point">${this.#localizedControlText(draftToolText.point)}</small></button><button type="button" class="tool" data-tool="line" ${readonly ? 'disabled' : ''}>${icon('line')}<small data-copy="line">${t('line')}</small></button><button type="button" class="tool" data-tool="polyline" ${readonly ? 'disabled' : ''}>${icon('polyline')}<small data-copy="polyline">${t('polyline')}</small></button><button type="button" class="tool" data-tool="circle" ${readonly ? 'disabled' : ''}>${icon('circle')}<small data-copy="circle">${t('circle')}</small></button><button type="button" class="tool" data-tool="arc" ${readonly ? 'disabled' : ''}>${icon('arc')}<small data-copy="arc">${t('arc')}</small></button><button type="button" class="tool" data-tool="ellipse" ${readonly ? 'disabled' : ''}>${icon('ellipse')}<small data-draft-label="ellipse">${this.#localizedControlText(draftToolText.ellipse)}</small></button><button type="button" class="tool" data-tool="rectangle" ${readonly ? 'disabled' : ''}>${icon('rectangle')}<small data-copy="rectangle">${t('rectangle')}</small></button><button type="button" class="tool" data-tool="polygon" ${readonly ? 'disabled' : ''}>${icon('rectangle')}<small data-draft-label="polygon">${this.#localizedControlText(draftToolText.polygon)}</small></button><button type="button" class="tool" data-tool="dimension" ${readonly ? 'disabled' : ''}>${icon('measure')}<small data-draft-label="dimension">${this.#localizedControlText(draftToolText.dimension)}</small></button><button type="button" class="tool" data-tool="leader" ${readonly ? 'disabled' : ''}>${icon('text')}<small data-draft-label="leader">${this.#localizedControlText(draftToolText.leader)}</small></button><button type="button" class="tool" data-tool="text" ${readonly ? 'disabled' : ''}>${icon('text')}<small data-copy="text">${t('text')}</small></button><button type="button" class="tool" data-action="block-create" ${readonly ? 'disabled' : ''}>${icon('plus')}<small data-copy="blockCreate">${t('blockCreate')}</small></button><button type="button" class="tool" data-action="component-library" ${readonly ? 'disabled' : ''}>${icon('layers')}<small data-copy="componentLibrary">${t('componentLibrary')}</small></button><button type="button" class="tool" data-action="draft" ${readonly ? 'disabled' : ''}>${icon('plus')}<small data-copy="moreDraw">${t('moreDraw')}</small></button><span data-copy="draw">${t('draw')}</span></div>
        <div class="group"><button type="button" class="tool" data-tool="move" ${readonly ? 'disabled' : ''}>${icon('move')}<small data-copy="move">${t('move')}</small></button><button type="button" class="tool" data-tool="copy" ${readonly ? 'disabled' : ''}>${icon('copy')}<small data-copy="copy">${t('copy')}</small></button><button type="button" class="tool" data-action="modify" ${readonly ? 'disabled' : ''}>${icon('rotate')}<small data-copy="modifyTools">${t('modifyTools')}</small></button><button type="button" class="tool" data-action="undo" ${readonly ? 'disabled' : ''}>${icon('undo')}<small data-copy="undo">${t('undo')}</small></button><button type="button" class="tool" data-action="redo" ${readonly ? 'disabled' : ''}>${icon('redo')}<small data-copy="redo">${t('redo')}</small></button><button type="button" class="tool" data-action="erase" ${readonly ? 'disabled' : ''}>${icon('delete')}<small data-copy="erase">${t('erase')}</small></button><span data-copy="modify">${t('modify')}</span></div>
        <div class="group"><button type="button" class="tool" data-action="professional">${icon('area')}<small data-copy="professional">${t('professional')}</small></button><div class="kj-pins"></div><button type="button" class="tool" data-action="base-review">${icon('area')}<small data-copy="baseReview">${t('baseReview')}</small></button><button type="button" class="tool" data-action="parameters">${icon('measure')}<small data-copy="parameters">${t('parameters')}</small></button><button type="button" class="tool" data-action="inspect-drawing">${icon('area')}<small data-copy="inspectDrawing">${t('inspectDrawing')}</small></button><button type="button" class="tool" data-action="fit">${icon('fit')}<small data-copy="fit">${t('fit')}</small></button><button type="button" class="tool" data-action="grid">${icon('grid')}<small data-copy="grid">${t('grid')}</small></button><button type="button" class="tool" data-action="snap-settings" ${readonly ? 'disabled' : ''}>${icon('point')}<small data-copy="snapSettings">${t('snapSettings')}</small></button><button type="button" class="tool" data-tool="measure">${icon('measure')}<small data-copy="measure">${t('measure')}</small></button><span data-copy="view">${t('view')}</span></div>
      </nav>
      <div class="workspace ${this.#options.showLayers === false ? 'no-layers' : ''} ${this.#options.showInspector === false ? 'no-inspector' : ''}">
        <aside class="side layers" ${this.#options.showLayers === false ? 'hidden' : ''}><h2 data-copy="layers">${t('layers')}</h2><div data-layers></div></aside>
        <main class="canvas-wrap"><div class="drawing-space"><select data-drawing-layout></select><span data-paper-preview role="status" hidden></span></div><canvas class="cad-canvas" data-canvas aria-label="KJDraw CAD canvas"></canvas><canvas class="overlay" data-overlay aria-hidden="true"></canvas><span class="snap" data-snap></span><nav class="navigator" aria-label="${t('view')}"><button type="button" class="active" data-tool="select" data-copy-title="select" title="${t('select')}">${icon('select')}</button><button type="button" data-tool="pan" data-copy-title="pan" title="${t('pan')}">${icon('pan')}</button><button type="button" data-action="nav-fit" data-copy-title="fit" title="${t('fit')}">${icon('fit')}</button><button type="button" data-action="zoom-in" data-copy-title="zoomIn" title="${t('zoomIn')}">${icon('zoom-in')}</button><button type="button" data-action="zoom-out" data-copy-title="zoomOut" title="${t('zoomOut')}">${icon('zoom-out')}</button></nav><div class="draft-actions" data-draft-actions hidden><button type="button" data-action="draft-undo" data-copy="undoPoint">${t('undoPoint')}</button><button type="button" data-action="draft-finish" data-copy="finish">${t('finish')}</button><button type="button" data-action="draft-close" data-copy="closeShape">${t('closeShape')}</button></div><div class="command"><span data-copy="command">${t('command')}</span><input data-command aria-label="${t('command')}" placeholder="${t('commandHint')}" autocomplete="off"><button type="button" data-action="run-command" data-copy="run">${t('run')}</button></div><div class="hint" data-hint>${t('ready')}</div></main>
        <aside class="side right" ${this.#options.showInspector === false ? 'hidden' : ''}><h2 data-copy="properties">${t('properties')}</h2><div class="inspector" data-inspector><p class="empty">${t('noSelection')}</p></div></aside>
      </div>
      <footer class="statusbar"><span class="message" data-message>${readonly ? t('readonly') : t('ready')}</span><span data-hatch-warning role="status" hidden></span><span data-coordinate>X 0.000 · Y 0.000</span><span data-selection>0 ${t('selected')}</span><b data-count>0 ${t('entities')}</b><span data-revision>REV 0</span><button type="button" class="draft-toggle" data-action="ortho" aria-pressed="false"><span data-copy="ortho">${t('ortho')}</span></button><button type="button" class="draft-toggle" data-action="polar" aria-pressed="false"><span data-copy="polar">${t('polar')}</span></button><span data-zoom>100%</span></footer>
      <dialog class="modify-dialog" data-modification-dialog aria-label="${t('modifyTitle')}">
        <div class="modify-form" data-modification-form>
          <header class="modify-head"><h2 data-copy="modifyTitle">${t('modifyTitle')}</h2><p data-copy="modifyDescription">${t('modifyDescription')}</p></header>
          <div class="modify-body"><label class="field"><span data-copy="modifyTools">${t('modifyTools')}</span><select data-modification>${KJ_MODIFICATION_DEFINITIONS.map((definition)=>`<option value="${definition.id}">${this.#localizedControlText(definition.label)}</option>`).join('')}</select></label><p class="modify-description" data-modification-description></p><div class="modify-fields" data-modification-fields></div><p class="modify-order" data-copy="selectionOrder">${t('selectionOrder')}</p></div>
          <footer class="modify-actions"><button type="button" data-action="cancel-modification" data-copy="cancel">${t('cancel')}</button><button type="button" class="confirm" data-action="start-modification" data-copy="continueOnCanvas">${t('continueOnCanvas')}</button></footer>
        </div>
      </dialog>
      <dialog class="modify-dialog" data-draft-dialog aria-label="${t('drawTitle')}">
        <div class="modify-form" data-draft-form>
          <header class="modify-head"><h2 data-copy="drawTitle">${t('drawTitle')}</h2><p data-copy="drawDescription">${t('drawDescription')}</p></header>
          <div class="modify-body"><label class="field"><span data-copy="drawingTool">${t('drawingTool')}</span><select data-draft-tool>${DRAFT_TOOLS.map((tool)=>`<option value="${tool}">${this.#localizedControlText(draftToolText[tool])}</option>`).join('')}</select></label><div class="modify-fields draft-options" data-draft-options></div></div>
          <footer class="modify-actions"><button type="button" data-action="cancel-draft" data-copy="cancel">${t('cancel')}</button><button type="button" class="confirm" data-action="start-draft" data-copy="startDrawing">${t('startDrawing')}</button></footer>
        </div>
      </dialog>
      <dialog class="modify-dialog" data-page-dialog aria-label="${t('pageSetup')}">
        <div class="modify-form" data-page-form>
          <header class="modify-head"><h2 data-copy="pageSetup">${t('pageSetup')}</h2><p data-copy="pageDescription">${t('pageDescription')}</p></header>
          <div class="modify-body"><label class="field"><span data-copy="pageSheet">${t('pageSheet')}</span><select data-page-sheet></select></label><div class="modify-fields" data-page-fields></div><p class="modify-order" data-copy="pageScaleNote">${t('pageScaleNote')}</p><p role="alert" data-page-error></p></div>
          <footer class="modify-actions"><button type="button" data-action="cancel-page" data-copy="cancel">${t('cancel')}</button><button type="button" data-action="apply-page" class="confirm" data-copy="apply">${t('apply')}</button></footer>
        </div>
      </dialog>
      <dialog class="modify-dialog" data-snap-settings-dialog aria-label="${t('snapSettings')}">
        <div class="modify-form">
          <header class="modify-head"><h2 data-copy="snapSettings">${t('snapSettings')}</h2><p data-copy="snapSettingsDescription">${t('snapSettingsDescription')}</p></header>
          <div class="modify-body"><p class="modify-description" data-copy="snapModes">${t('snapModes')}</p><div class="modify-fields" data-snap-modes>${KJ_SNAP_MODES.map((mode)=>`<label class="check"><input type="checkbox" data-snap-mode="${mode}"><span data-copy="${SNAP_MODE_COPY[mode]}">${t(SNAP_MODE_COPY[mode])}</span></label>`).join('')}</div><label class="field"><span data-copy="snapAperture">${t('snapAperture')}</span><input type="number" min="0.000001" step="any" required data-snap-aperture></label><p role="alert" data-snap-settings-error></p></div>
          <footer class="modify-actions"><button type="button" data-action="cancel-snap-settings" data-copy="cancel">${t('cancel')}</button><button type="button" class="confirm" data-action="apply-snap-settings" data-copy="apply">${t('apply')}</button></footer>
        </div>
      </dialog>
      <dialog class="modify-dialog" data-dimension-style-dialog aria-label="${t('dimensionStyles')}">
        <div class="modify-form" data-dimension-style-form>
          <header class="modify-head"><h2 data-copy="dimensionStyles">${t('dimensionStyles')}</h2><p data-copy="dimensionStylesDescription">${t('dimensionStylesDescription')}</p></header>
          <div class="modify-body"><label class="field"><span data-copy="dimensionStyles">${t('dimensionStyles')}</span><select data-dimension-style-record></select></label><div class="modify-fields" data-dimension-style-fields></div><p role="alert" data-dimension-style-error></p></div>
          <footer class="modify-actions"><button type="button" data-action="cancel-dimension-style" data-copy="cancel">${t('cancel')}</button><button type="button" data-action="new-dimension-style" data-copy="newDimensionStyle">${t('newDimensionStyle')}</button><button type="button" data-action="set-current-dimension-style" data-copy="setCurrentStyle">${t('setCurrentStyle')}</button><button type="button" class="confirm" data-action="save-dimension-style" data-copy="apply">${t('apply')}</button></footer>
        </div>
      </dialog>
      <dialog class="modify-dialog" data-text-style-dialog aria-label="${t('textStyles')}">
        <div class="modify-form" data-text-style-form>
          <header class="modify-head"><h2 data-copy="textStyles">${t('textStyles')}</h2><p data-copy="textStylesDescription">${t('textStylesDescription')}</p></header>
          <div class="modify-body"><label class="field"><span data-copy="textStyles">${t('textStyles')}</span><select data-text-style-record></select></label><div class="modify-fields" data-text-style-fields></div><p role="alert" data-text-style-error></p></div>
          <footer class="modify-actions"><button type="button" data-action="cancel-text-style" data-copy="cancel">${t('cancel')}</button><button type="button" data-action="new-text-style" data-copy="newTextStyle">${t('newTextStyle')}</button><button type="button" data-action="set-current-text-style" data-copy="setCurrentStyle">${t('setCurrentStyle')}</button><button type="button" class="confirm" data-action="save-text-style" data-copy="apply">${t('apply')}</button></footer>
        </div>
      </dialog>`;
    }
    #bind() {
        const signal = this.#abort.signal;
        query(this.root, '[data-drawing-layout]').addEventListener('change', (event)=>{
            void this.#run(()=>this.setDrawingLayout(event.currentTarget.value || null));
        }, {
            signal
        });
        const snapSettingsDialog = query(this.root, '[data-snap-settings-dialog]');
        const snapSettingsButton = query(this.root, '[data-action="snap-settings"]');
        snapSettingsButton.addEventListener('click', ()=>void this.#run(()=>this.#openSnapSettings()), {
            signal
        });
        query(this.root, '[data-action="cancel-snap-settings"]').addEventListener('click', ()=>snapSettingsDialog.close(), {
            signal
        });
        query(this.root, '[data-action="apply-snap-settings"]').addEventListener('click', ()=>void this.#applySnapSettings(), {
            signal
        });
        snapSettingsDialog.addEventListener('close', ()=>{
            this.#snapSettingsBinding = null;
            queueMicrotask(()=>{
                if (!this.#abort.signal.aborted && snapSettingsButton.isConnected) snapSettingsButton.focus();
            });
        }, {
            signal
        });
        snapSettingsDialog.addEventListener('keydown', (event)=>{
            if (event.key === 'Enter' && event.target === query(snapSettingsDialog, '[data-snap-aperture]')) {
                event.preventDefault();
                event.stopPropagation();
                if (!event.repeat && !event.isComposing) void this.#applySnapSettings();
            }
        }, {
            signal
        });
        const pageDialog = query(this.root, '[data-page-dialog]');
        query(this.root, '[data-action="page-setup"]').addEventListener('click', ()=>this.#openPageSetup(), {
            signal
        });
        query(this.root, '[data-action="cancel-page"]').addEventListener('click', ()=>pageDialog.close(), {
            signal
        });
        pageDialog.addEventListener('close', ()=>{
            this.#pageBinding = null;
        }, {
            signal
        });
        query(this.root, '[data-page-sheet]').addEventListener('change', ()=>this.#loadPageSheet(), {
            signal
        });
        query(this.root, '[data-action="apply-page"]').addEventListener('click', ()=>void this.#applyPageSetup(), {
            signal
        });
        pageDialog.addEventListener('keydown', (event)=>{
            if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
                event.preventDefault();
                event.stopPropagation();
                if (!event.repeat && !event.isComposing) void this.#applyPageSetup();
            }
        }, {
            signal
        });
        const dimensionStyleDialog = query(this.root, '[data-dimension-style-dialog]');
        query(this.root, '[data-action="dimension-styles"]').addEventListener('click', ()=>this.#openDimensionStyles(), {
            signal
        });
        query(this.root, '[data-action="cancel-dimension-style"]').addEventListener('click', ()=>dimensionStyleDialog.close(), {
            signal
        });
        query(this.root, '[data-action="new-dimension-style"]').addEventListener('click', ()=>this.#newDimensionStyle(), {
            signal
        });
        query(this.root, '[data-action="set-current-dimension-style"]').addEventListener('click', ()=>void this.#setCurrentDimensionStyle(), {
            signal
        });
        query(this.root, '[data-action="save-dimension-style"]').addEventListener('click', ()=>void this.#saveDimensionStyle(), {
            signal
        });
        query(this.root, '[data-dimension-style-record]').addEventListener('change', (event)=>{
            if (this.#dimensionStyleBinding) this.#dimensionStyleBinding.recordId = event.currentTarget.value || null;
            this.#renderDimensionStyleForm();
        }, {
            signal
        });
        dimensionStyleDialog.addEventListener('close', ()=>{
            this.#dimensionStyleBinding = null;
        }, {
            signal
        });
        const textStyleDialog = query(this.root, '[data-text-style-dialog]');
        query(this.root, '[data-action="text-styles"]').addEventListener('click', ()=>this.#openTextStyles(), {
            signal
        });
        query(this.root, '[data-action="cancel-text-style"]').addEventListener('click', ()=>textStyleDialog.close(), {
            signal
        });
        query(this.root, '[data-action="new-text-style"]').addEventListener('click', ()=>this.#newTextStyle(), {
            signal
        });
        query(this.root, '[data-action="set-current-text-style"]').addEventListener('click', ()=>void this.#setCurrentTextStyle(), {
            signal
        });
        query(this.root, '[data-action="save-text-style"]').addEventListener('click', ()=>void this.#saveTextStyle(), {
            signal
        });
        query(this.root, '[data-text-style-record]').addEventListener('change', (event)=>{
            if (this.#textStyleBinding) this.#textStyleBinding.recordId = event.currentTarget.value || null;
            this.#renderTextStyleForm();
        }, {
            signal
        });
        textStyleDialog.addEventListener('close', ()=>{
            this.#textStyleBinding = null;
        }, {
            signal
        });
        this.root.addEventListener('focusin', ()=>this.#activateDocument(), {
            signal
        });
        this.root.addEventListener('pointerdown', ()=>this.#activateDocument(), {
            signal
        });
        for (const button of this.root.querySelectorAll('[data-tool]'))button.addEventListener('click', ()=>{
            if (button.dataset.tool === 'text') this.#pendingTextType = 'TEXT';
            this.setTool(button.dataset.tool);
        }, {
            signal
        });
        query(this.root, '[data-layout]').addEventListener('change', (event)=>this.setLayout(event.currentTarget.value), {
            signal
        });
        for (const button of this.root.querySelectorAll('[data-command-template]'))button.addEventListener('click', ()=>{
            const input = query(this.root, '[data-command]');
            input.value = button.dataset.commandTemplate ?? '';
            input.focus();
            input.select();
        }, {
            signal
        });
        const fileInput = query(this.root, '[data-file]');
        query(this.root, '[data-action="open"]').addEventListener('click', ()=>{
            this.#syncReadableFileFormats();
            fileInput.click();
        }, {
            signal
        });
        fileInput.addEventListener('change', (event)=>{
            const input = event.currentTarget;
            const file = input.files?.[0];
            if (!file) return;
            void this.#run(async ()=>{
                try {
                    await this.#openPickedFile(file);
                } catch (error) {
                    if (!(error instanceof DOMException && error.name === 'AbortError')) throw error;
                } finally{
                    input.value = '';
                }
            });
        }, {
            signal
        });
        query(this.root, '[data-action="save-kjd"]').addEventListener('click', ()=>void this.#run(()=>this.save('KJD')), {
            signal
        });
        query(this.root, '[data-action="save-dxf"]').addEventListener('click', ()=>void this.#run(async ()=>{
                const drawing = this.document;
                if (!drawing || !hasRecoverySource(drawing)) return this.save('DXF');
                const message = this.#locale === 'zh-CN' ? '原图含失效引用。是否另存恢复副本？仅支持直线、点、圆和圆弧的坐标修改。将保留失效引用，并在需要时补上文件结束标记。无法找回缺失对象。其他修改请保存为 KJD。' : 'Save a recovery copy? This drawing has missing references. Only LINE, POINT, CIRCLE and ARC coordinate edits can be saved. Missing links stay unresolved and file terminators may be appended. Save KJD for other edits.';
                if (!globalThis.confirm(message) || this.document !== drawing) return;
                return this.save('DXF', {
                    dxfMissingReferences: 'preserve',
                    fileName: this.#fileName.replace(/\.[^.]+$/, '') + '-recovered.dxf'
                });
            }), {
            signal
        });
        query(this.root, '[data-action="save-svg"]').addEventListener('click', ()=>void this.#run(()=>this.save('SVG')), {
            signal
        });
        query(this.root, '[data-action="save-png"]').addEventListener('click', ()=>void this.#run(()=>this.exportPng()), {
            signal
        });
        query(this.root, '[data-action="print"]').addEventListener('click', ()=>void this.#run(()=>this.print()), {
            signal
        });
        query(this.root, '[data-action="undo"]').addEventListener('click', ()=>void this.#run(()=>this.execute('UNDO')), {
            signal
        });
        query(this.root, '[data-action="redo"]').addEventListener('click', ()=>void this.#run(()=>this.execute('REDO')), {
            signal
        });
        this.#initDock();
        const menu = query(this.root, '[data-action="professional"]');
        menu.addEventListener('click', ()=>this.openProfessionalTool(), {
            signal
        });
        query(this.root, '[data-action="base-review"]').addEventListener('click', ()=>{
            if (this.document && this.spaceId === this.document.modelSpaceId) this.openBaseReview();
            else this.#setMessage(this.#t('paperPreview'));
        }, {
            signal
        });
        query(this.root, '[data-action="parameters"]').addEventListener('click', ()=>{
            if (this.document) this.openParameters();
        }, {
            signal
        });
        query(this.root, '[data-action="inspect-drawing"]').addEventListener('click', ()=>{
            if (this.document) this.openInspection();
        }, {
            signal
        });
        query(this.root, '[data-action="erase"]').addEventListener('click', ()=>void this.#eraseSelection(), {
            signal
        });
        query(this.root, '[data-action="modify"]').addEventListener('click', ()=>this.#openModificationDialog(), {
            signal
        });
        query(this.root, '[data-action="boundary-confirm"]').addEventListener('click', ()=>void this.#run(()=>this.#confirmBoundaryEdit()), {
            signal
        });
        query(this.root, '[data-action="boundary-finish"]').addEventListener('click', ()=>this.#finishBoundaryEdit(), {
            signal
        });
        query(this.root, '[data-action="boundary-cancel"]').addEventListener('click', ()=>this.setTool('select'), {
            signal
        });
        const modificationDialog = query(this.root, '[data-modification-dialog]');
        query(this.root, '[data-modification]').addEventListener('change', ()=>this.#renderModificationForm(), {
            signal
        });
        query(this.root, '[data-action="cancel-modification"]').addEventListener('click', ()=>modificationDialog.close(), {
            signal
        });
        query(this.root, '[data-action="start-modification"]').addEventListener('click', ()=>void this.#run(()=>this.#startModification()), {
            signal
        });
        modificationDialog.addEventListener('cancel', ()=>{
            this.#modificationGesture = null;
            this.#drawOverlay();
        }, {
            signal
        });
        query(this.root, '[data-action="draft"]').addEventListener('click', ()=>this.#openDraftDialog(), {
            signal
        });
        query(this.root, '[data-action="block-create"]').addEventListener('click', ()=>this.#openBlockCreator(), {
            signal
        });
        query(this.root, '[data-action="component-library"]').addEventListener('click', ()=>void this.#openComponentLibrary(), {
            signal
        });
        const draftDialog = query(this.root, '[data-draft-dialog]');
        query(this.root, '[data-draft-tool]').addEventListener('change', ()=>this.#renderDraftForm(), {
            signal
        });
        query(this.root, '[data-action="cancel-draft"]').addEventListener('click', ()=>draftDialog.close(), {
            signal
        });
        query(this.root, '[data-action="start-draft"]').addEventListener('click', ()=>void this.#run(()=>this.#startDraftFromDialog()), {
            signal
        });
        query(this.root, '[data-action="draft-undo"]').addEventListener('click', ()=>this.#undoDraftPoint(), {
            signal
        });
        query(this.root, '[data-action="draft-finish"]').addEventListener('click', ()=>void this.#finishDraft(false), {
            signal
        });
        query(this.root, '[data-action="draft-close"]').addEventListener('click', ()=>void this.#finishDraft(true), {
            signal
        });
        query(this.root, '[data-action="toggle-layers"]').addEventListener('click', ()=>this.setOptions({
                showLayers: this.#options.showLayers === false
            }), {
            signal
        });
        query(this.root, '[data-action="toggle-inspector"]').addEventListener('click', ()=>this.setOptions({
                showInspector: this.#options.showInspector === false
            }), {
            signal
        });
        query(this.root, '[data-action="fit"]').addEventListener('click', ()=>{
            this.renderer.fit();
            this.#refreshViewport();
        }, {
            signal
        });
        query(this.root, '[data-action="nav-fit"]').addEventListener('click', ()=>{
            this.renderer.fit();
            this.#refreshViewport();
        }, {
            signal
        });
        query(this.root, '[data-action="zoom-in"]').addEventListener('click', ()=>{
            this.renderer.zoomAt(1.25, [
                this.#canvas.clientWidth / 2,
                this.#canvas.clientHeight / 2
            ]);
            this.#refreshViewport();
        }, {
            signal
        });
        query(this.root, '[data-action="zoom-out"]').addEventListener('click', ()=>{
            this.renderer.zoomAt(0.8, [
                this.#canvas.clientWidth / 2,
                this.#canvas.clientHeight / 2
            ]);
            this.#refreshViewport();
        }, {
            signal
        });
        query(this.root, '[data-action="grid"]').addEventListener('click', ()=>{
            this.renderer.setGrid(!this.renderer.grid);
            this.#refreshViewport();
        }, {
            signal
        });
        query(this.root, '[data-action="ortho"]').addEventListener('click', ()=>void this.#toggleOrtho(), {
            signal
        });
        query(this.root, '[data-action="polar"]').addEventListener('click', ()=>void this.#togglePolar(), {
            signal
        });
        query(this.root, '[data-action="theme"]').addEventListener('click', ()=>this.setTheme(this.#theme === 'dark' ? 'light' : 'dark'), {
            signal
        });
        query(this.root, '[data-action="language"]').addEventListener('click', ()=>this.setLocale(this.#locale === 'en' ? 'zh-CN' : 'en'), {
            signal
        });
        const commandInput = query(this.root, '[data-command]');
        commandInput.addEventListener('input', ()=>{
            this.#commandInputVersion += 1;
        }, {
            signal
        });
        query(this.root, '[data-action="run-command"]').addEventListener('click', ()=>this.#enqueueCommand(), {
            signal
        });
        commandInput.addEventListener('keydown', (event)=>{
            if (event.key === 'Enter') {
                event.preventDefault();
                this.#enqueueCommand();
            }
        }, {
            signal
        });
        this.#canvas.addEventListener('wheel', (event)=>{
            event.preventDefault();
            if (this.#selectionDrag || this.#boxSelection || this.#gripGesture || event.buttons !== 0) return;
            this.renderer.zoomAt(Math.exp(-event.deltaY * 0.0015), point(event, this.#canvas), {
                render: false
            });
            navigation.get(this.renderer).draw(()=>this.#refreshViewport());
            this.#refreshViewport();
        }, {
            signal,
            passive: false
        });
        this.#canvas.addEventListener('pointerdown', (event)=>this.#pointerDown(event), {
            signal
        });
        this.#canvas.addEventListener('pointermove', (event)=>this.#pointerMove(event), {
            signal
        });
        this.#canvas.addEventListener('pointerup', (event)=>void this.#pointerUp(event), {
            signal
        });
        this.#canvas.addEventListener('pointercancel', (event)=>{
            if (this.#ignoredPointers.delete(event.pointerId) || this.#isForeignPointer(event)) return;
            this.#cancelledPointers.add(event.pointerId);
            if (this.#fenceSelection) this.setTool('select');
            else this.#cancelPointer();
            this.#hideSnap();
            this.#drawOverlay();
        }, {
            signal
        });
        this.#canvas.addEventListener('lostpointercapture', (event)=>{
            if ([
                this.#boundaryPointer?.pointerId,
                this.#selectionDrag?.pointerId,
                this.#boxSelection?.pointerId,
                this.#gripGesture?.pointerId,
                this.#fencePointer,
                this.#activePointer
            ].includes(event.pointerId)) {
                this.#cancelPointer();
                this.#hideSnap();
                this.#drawOverlay();
            }
        }, {
            signal
        });
        this.#canvas.addEventListener('pointerleave', (event)=>{
            if (this.#ignoredPointers.has(event.pointerId) || this.#isForeignPointer(event)) return;
            if (this.#gripGesture || this.#boxSelection || this.#selectionDrag) return;
            this.#cursorWorld = null;
            this.#hoverGrip = null;
            this.#clearBoundaryPreview();
            this.#hideSnap();
            this.#drawOverlay();
        }, {
            signal
        });
        this.#canvas.addEventListener('dblclick', (event)=>{
            const session = this.#draftGesture?.session;
            if (!session) return;
            const points = session.points, previous = points.at(-2), last = points.at(-1);
            if (previous && last && Math.hypot(last[0] - previous[0], last[1] - previous[1]) <= 1e-9) {
                session.undoPoint();
                this.#syncDraftActions();
                this.#drawOverlay();
            }
            if (session.state.canFinish) {
                event.preventDefault();
                void this.#finishDraft(false);
            }
        }, {
            signal
        });
        this.root.addEventListener('keydown', (event)=>{
            if (event.target instanceof Element && event.target.closest('dialog,[role="dialog"]')) {
                if (event.key === 'Backspace' && !event.target.closest('input,textarea,[contenteditable]:not([contenteditable="false"])')) event.preventDefault();
                return;
            }
            if (event.key === 'F8') {
                event.preventDefault();
                void this.#toggleOrtho();
                return;
            }
            if (event.key === 'F10') {
                event.preventDefault();
                void this.#togglePolar();
                return;
            }
            if (event.key === 'Escape' && this.#fileReadAbort) {
                event.preventDefault();
                this.#fileReadAbort.abort();
                return;
            }
            if (event.key === 'Escape') {
                this.setTool('select');
                return;
            }
            if (event.target instanceof Element && event.target.closest('input,textarea,select,[contenteditable="true"]')) return;
            if (this.#boundarySession && event.key === 'Enter') {
                event.preventDefault();
                if (this.#boundarySession.state.phase === 'boundaries') void this.#run(()=>this.#confirmBoundaryEdit());
                else if (this.#boundarySession.state.phase === 'targets') this.#finishBoundaryEdit();
                return;
            }
            if (this.#boundarySession && ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a' || event.key === 'Delete' || event.key === 'Backspace')) {
                event.preventDefault();
                return;
            }
            if (this.#fenceSelection && event.key === 'Enter') {
                event.preventDefault();
                void this.#finishFence();
                return;
            }
            if (this.#fenceSelection && event.key === 'Backspace') {
                event.preventDefault();
                this.#fenceSelection.points.pop();
                this.#drawOverlay();
                return;
            }
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
                event.preventDefault();
                this.setTool('select');
                void this.#run(()=>this.execute('SELECT', {
                        ids: [
                            ...this.renderer.selectAll()
                        ],
                        operation: 'replace'
                    }));
                return;
            }
            if (event.key === 'Enter' && this.#draftGesture?.session.state.canFinish) {
                event.preventDefault();
                void this.#finishDraft(false);
                return;
            }
            if (event.key.toLowerCase() === 'c' && this.#draftGesture?.session.state.canClose && !event.ctrlKey && !event.metaKey && !event.altKey) {
                event.preventDefault();
                void this.#finishDraft(true);
                return;
            }
            if (event.key === 'Backspace' && this.#draftGesture?.session.points.length) {
                event.preventDefault();
                this.#undoDraftPoint();
                return;
            }
            if (!this.#readOnly && (event.key === 'Delete' || event.key === 'Backspace')) {
                event.preventDefault();
                void this.#eraseSelection();
            }
            if (!this.#readOnly && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
                event.preventDefault();
                void this.#run(()=>this.execute(event.shiftKey ? 'REDO' : 'UNDO'));
            }
            if (!this.#readOnly && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') {
                event.preventDefault();
                void this.#run(()=>this.execute('REDO'));
            }
            if (event.ctrlKey || event.metaKey || event.altKey) return;
            if (event.key.toLowerCase() === 'f') {
                this.renderer.fit();
                this.#refreshViewport();
            }
        }, {
            signal
        });
    }
    #subscribeDocument(drawing) {
        this.#disposeDocument?.();
        this.#disposeSelection?.();
        this.#disposeDocument = drawing.on('document:change', ()=>{
            const boundary = this.#boundarySession;
            if (boundary && boundary.state.phase !== 'applying' && !boundary.isCurrent()) {
                this.setTool('select');
                this.#setMessage(this.#t('gestureCancelled'));
            }
            const gesture = this.#gripGesture ?? this.#boxSelection ?? this.#selectionDrag;
            if (gesture && !this.#pointerBindingIsCurrent(gesture)) {
                this.#cancelPointer();
                this.#setMessage(this.#t('gestureCancelled'));
            }
            if (this.#fenceSelection && this.#fenceSelection.revision !== drawing.revision) {
                this.setTool('select');
                this.#setMessage(this.#t('gestureCancelled'));
            }
            this.#refreshDocumentPanels();
            const change = {
                document: drawing,
                revision: drawing.revision,
                entityCount: drawing.listEntities().length
            };
            this.#options.onChange?.(change);
            this.root.dispatchEvent(new CustomEvent('kjdraw:change', {
                detail: change,
                bubbles: true,
                composed: true
            }));
        });
        const selection = this.sdk.getSelectionManager(drawing.id)?.active;
        this.#disposeSelection = selection?.onChange(()=>{
            if (this.#boxSelection) this.#cancelPointer();
            this.#hoverGrip = null;
            this.renderer.setSelection(selection.ids);
            this.#refreshSelectionPanels();
            this.#refreshGripPreview();
            this.#drawOverlay();
            this.root.dispatchEvent(new CustomEvent('kjdraw:selection', {
                detail: {
                    document: drawing,
                    ids: selection.ids
                },
                bubbles: true,
                composed: true
            }));
        }) ?? null;
    }
    #activateDocument() {
        const drawing = this.document;
        if (!drawing || this.sdk.documents.get(drawing.id) !== drawing || this.sdk.activeDocumentId === drawing.id) return;
        this.sdk.setActiveDocument(drawing.id);
    }
    #releaseCurrentDocumentLease() {
        const drawing = this.#leasedDocument;
        if (!drawing) return;
        this.#leasedDocument = null;
        releaseDocumentLease(this.sdk, this, drawing);
    }
    #enqueueCommand() {
        const input = query(this.root, '[data-command]');
        const raw = input.value.trim();
        const inputVersion = this.#commandInputVersion;
        const sequence = ++this.#commandSequence;
        if (raw) input.value = '';
        this.#pendingCommandCount += 1;
        this.root.dataset.commandState = 'busy';
        this.root.setAttribute('aria-busy', 'true');
        const run = async ()=>{
            try {
                if (this.#abort.signal.aborted) return;
                const consumed = await this.#runCommand(raw);
                if (!this.#abort.signal.aborted && !consumed && sequence === this.#commandSequence && this.#commandInputVersion === inputVersion && !input.value) input.value = raw;
            } catch (error) {
                if (this.#abort.signal.aborted) return;
                this.#handleError(error);
                if (sequence === this.#commandSequence && this.#commandInputVersion === inputVersion && !input.value) input.value = raw;
            } finally{
                this.#pendingCommandCount -= 1;
                if (!this.#pendingCommandCount) {
                    this.root.dataset.commandState = 'idle';
                    this.root.setAttribute('aria-busy', 'false');
                }
            }
        };
        this.#commandQueue = this.#commandQueue.then(run, run);
    }
    async #runCommand(raw) {
        if (this.paperPreview) {
            this.#setMessage(this.#t('paperPreview'));
            return false;
        }
        if (!raw) {
            if (this.#boundarySession) {
                if (this.#boundarySession.state.phase === 'boundaries') await this.#run(()=>this.#confirmBoundaryEdit());
                else if (this.#boundarySession.state.phase === 'targets') this.#finishBoundaryEdit();
                return true;
            }
            if (this.#fenceSelection) {
                await this.#finishFence();
                return true;
            }
            if (this.#draftGesture?.session.state.canFinish) await this.#finishDraft(false);
            return true;
        }
        if (this.#draftGesture) {
            const draftCommand = raw.toUpperCase();
            if ([
                'C',
                'CLOSE'
            ].includes(draftCommand)) return this.#finishDraft(true);
            if ([
                'F',
                'FINISH',
                'DONE'
            ].includes(draftCommand)) return this.#finishDraft(false);
            if ([
                'U',
                'BACK'
            ].includes(draftCommand)) {
                this.#undoDraftPoint();
                return true;
            }
            if ([
                'ESC',
                'CANCEL'
            ].includes(draftCommand)) {
                this.setTool('select');
                return true;
            }
        }
        if (this.#modificationGesture && (/^@?[^,]+,[^,]+$/.test(raw) || /^@[^<]+<[^<]+$/.test(raw))) {
            const result = await this.#run(()=>this.#addModificationCoordinate(raw));
            return result !== null;
        }
        if (this.#draftGesture && isDraftPointInput(raw)) {
            const accepted = await this.#addDraftCoordinate(raw);
            return accepted || !/^\s*(?:\d+(?:\.\d+)?|\.\d+|<[-+]?\d+(?:\.\d+)?)\s*$/.test(raw);
        }
        const separator = raw.search(/\s/);
        const command = (separator < 0 ? raw : raw.slice(0, separator)).toUpperCase();
        const remainder = separator < 0 ? '' : raw.slice(separator).trim();
        const tokens = remainder ? remainder.split(/\s+/) : [];
        const values = tokens.map(Number);
        const finiteValues = (count)=>{
            if (values.length !== count || values.some((value)=>!Number.isFinite(value))) throw new Error(`${command} expects ${count} numeric values`);
            return values;
        };
        const selectedIds = ()=>{
            const ids = [
                ...this.#selection?.ids ?? []
            ];
            if (!ids.length) throw new Error(`${command} requires a selection`);
            return ids;
        };
        const result = await this.#run(async ()=>{
            if (command === 'FIT' || command === 'EXTENTS') {
                this.renderer.fit();
                this.#refreshViewport();
                return;
            }
            if (command === 'LTSCALE') {
                const [value] = finiteValues(1);
                if (value <= 0) throw new Error('LTSCALE expects one positive numeric value');
                await this.execute('SETVAR', {
                    name: 'LTSCALE',
                    value
                });
                return;
            }
            if (command === 'POLAR') {
                const mode = String(tokens[0] ?? '').toUpperCase();
                let enabled = !this.#polarEnabled(), angle = this.#polarAngle();
                if (mode === 'ON' || mode === 'OFF') {
                    if (tokens.length > 2) throw new Error('POLAR expects ON|OFF and an optional angle from 0 to 180 degrees');
                    enabled = mode === 'ON';
                    if (tokens[1] !== undefined) angle = Number(tokens[1]);
                } else if (tokens.length) {
                    if (tokens.length !== 1) throw new Error('POLAR expects an angle, or ON|OFF followed by an optional angle');
                    enabled = true;
                    angle = Number(tokens[0]);
                }
                if (!Number.isFinite(angle) || angle <= 0 || angle > 180) throw new Error('POLAR angle must be greater than 0 and at most 180 degrees');
                await this.execute('POLAR', {
                    enabled,
                    angleIncrement: angle
                });
                return;
            }
            if (remainder.startsWith('{')) {
                if (this.#readOnly && ![
                    'SELECT',
                    'SELECTBYPROPERTY',
                    'QSELECT'
                ].includes(command)) throw new Error(this.#t('readonly'));
                const parsed = JSON.parse(remainder);
                if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Command JSON arguments must be an object');
                await this.execute(command, parsed);
                return;
            }
            if (this.#readOnly && ![
                'PAN',
                'SELECT',
                'SELECTBYPROPERTY',
                'QSELECT',
                'FENCE',
                'MEASURE'
            ].includes(command)) throw new Error(this.#t('readonly'));
            if ((command === 'TRIM' || command === 'EXTEND') && !tokens.length) {
                this.#beginBoundaryEdit(command === 'TRIM' ? 'trim' : 'extend');
                return;
            }
            if (command === 'PAN' || command === 'SELECT' || command === 'FENCE' || command === 'MEASURE') {
                this.setTool(command.toLowerCase());
                return;
            }
            if (command === 'PL' || command === 'PLINE' || command === 'POLYLINE') {
                if (!tokens.length) {
                    this.setTool('polyline');
                    return;
                }
                if (values.length < 4 || values.length % 2 !== 0 || values.some((value)=>!Number.isFinite(value))) throw new Error('POLYLINE expects at least two x y pairs');
                const vertices = Array.from({
                    length: values.length / 2
                }, (_, index)=>({
                        point: [
                            values[index * 2],
                            values[index * 2 + 1],
                            0
                        ]
                    }));
                await this.execute('CREATE', {
                    type: 'LWPOLYLINE',
                    payload: {
                        vertices,
                        closed: false,
                        ...this.#activeLayerPayload()
                    }
                });
                return;
            }
            const draftCommand = DRAFT_COMMAND_TO_TOOL.get(command);
            if (draftCommand) {
                if (draftCommand === 'polygon' && tokens.length) {
                    if (tokens.length > 2) throw new Error('POLYGON expects sides and optional INSCRIBED, CIRCUMSCRIBED, or EDGE mode');
                    const sides = Number(tokens[0]);
                    if (!Number.isInteger(sides) || sides < 3 || sides > 1024) throw new RangeError('POLYGON sides must be an integer from 3 to 1024');
                    const modeToken = String(tokens[1] ?? 'INSCRIBED').toUpperCase();
                    const polygonModes = {
                        I: 'inscribed',
                        INSCRIBED: 'inscribed',
                        C: 'circumscribed',
                        CIRCUMSCRIBED: 'circumscribed',
                        E: 'edge',
                        EDGE: 'edge'
                    };
                    const polygonMode = polygonModes[modeToken];
                    if (!polygonMode) throw new Error('POLYGON mode must be INSCRIBED, CIRCUMSCRIBED, or EDGE');
                    this.#draftOptions.set('polygon', {
                        sides,
                        polygonMode
                    });
                } else if (tokens.length) throw new Error(`${command} uses the drawing options panel or canvas coordinates`);
                this.setTool(draftCommand);
                return;
            }
            if (command === 'L' || command === 'LINE') {
                if (!tokens.length) {
                    this.setTool('line');
                    return;
                }
                const [x1, y1, x2, y2] = finiteValues(4);
                await this.execute('CREATE', {
                    type: 'LINE',
                    payload: {
                        start: [
                            x1,
                            y1,
                            0
                        ],
                        end: [
                            x2,
                            y2,
                            0
                        ],
                        ...this.#activeLayerPayload()
                    }
                });
                return;
            }
            if (command === 'CIRCLETTR') {
                const [radius] = finiteValues(1);
                this.#draftOptions.set('circle', this.#circleTangentOptions(radius));
                this.setTool('circle');
                return;
            }
            if (command === 'CIRCLE2P' || command === 'CIRCLE3P') {
                if (tokens.length) throw new Error(`${command} accepts canvas or command-line coordinates after activation`);
                this.#draftOptions.set('circle', {
                    circleMode: command === 'CIRCLE2P' ? '2-point' : '3-point'
                });
                this.setTool('circle');
                return;
            }
            if (command === 'ARC3P') {
                if (tokens.length) throw new Error('ARC3P accepts canvas or command-line coordinates after activation');
                this.#draftOptions.set('arc', {
                    arcMode: '3-point'
                });
                this.setTool('arc');
                return;
            }
            if (command === 'ELLIPSEARC') {
                if (tokens.length) throw new Error('ELLIPSEARC accepts canvas or command-line coordinates after activation');
                this.#draftOptions.set('ellipse', {
                    ellipseMode: 'arc'
                });
                this.setTool('ellipse');
                return;
            }
            const dimensionPreset = DIMENSION_COMMAND_TO_TYPE.get(command);
            if (dimensionPreset) {
                if (tokens.length) throw new Error(`${command} accepts canvas or command-line coordinates after activation`);
                this.#draftOptions.set('dimension', {
                    ...this.#draftOptions.get('dimension'),
                    dimensionType: dimensionPreset
                });
                this.setTool('dimension');
                return;
            }
            if (command === 'C' || command === 'CIRCLE') {
                if (!tokens.length) {
                    this.setTool('circle');
                    return;
                }
                const [x, y, radius] = finiteValues(3);
                if (radius <= 0) throw new Error('CIRCLE radius must be positive');
                await this.execute('CREATE', {
                    type: 'CIRCLE',
                    payload: {
                        center: [
                            x,
                            y,
                            0
                        ],
                        radius,
                        ...this.#activeLayerPayload()
                    }
                });
                return;
            }
            if (command === 'REC' || command === 'RECTANG' || command === 'RECTANGLE') {
                if (!tokens.length) {
                    this.setTool('rectangle');
                    return;
                }
                const [x1, y1, x2, y2] = finiteValues(4);
                const vertices = [
                    [
                        x1,
                        y1,
                        0
                    ],
                    [
                        x2,
                        y1,
                        0
                    ],
                    [
                        x2,
                        y2,
                        0
                    ],
                    [
                        x1,
                        y2,
                        0
                    ]
                ].map((value)=>({
                        point: value
                    }));
                await this.execute('CREATE', {
                    type: 'LWPOLYLINE',
                    payload: {
                        vertices,
                        closed: true,
                        ...this.#activeLayerPayload()
                    }
                });
                return;
            }
            if (command === 'A' || command === 'ARC') {
                if (!tokens.length) {
                    this.setTool('arc');
                    return;
                }
                const [cx, cy, sx, sy, ex, ey] = finiteValues(6);
                const radius = Math.hypot(sx - cx, sy - cy);
                if (radius <= 1e-12) throw new Error('ARC start point must differ from its center');
                await this.execute('CREATE', {
                    type: 'ARC',
                    payload: {
                        center: [
                            cx,
                            cy,
                            0
                        ],
                        radius,
                        startAngle: Math.atan2(sy - cy, sx - cx),
                        endAngle: Math.atan2(ey - cy, ex - cx),
                        clockwise: false,
                        ...this.#activeLayerPayload()
                    }
                });
                return;
            }
            if (command === 'T' || command === 'TEXT' || command === 'MT' || command === 'MTEXT') {
                const textType = command === 'MT' || command === 'MTEXT' ? 'MTEXT' : 'TEXT';
                const x = Number(tokens[0]), y = Number(tokens[1]);
                if (tokens.length >= 3 && Number.isFinite(x) && Number.isFinite(y)) {
                    const text = tokens.slice(2).join(' ');
                    await this.execute('CREATE', {
                        type: textType,
                        payload: {
                            position: [
                                x,
                                y,
                                0
                            ],
                            text,
                            height: Math.max(1, 16 / this.renderer.camera.scale),
                            rotation: 0,
                            ...textType === 'MTEXT' ? {
                                attachmentPoint: 1
                            } : {},
                            ...this.#activeTextPayload()
                        }
                    });
                } else {
                    this.#pendingText = remainder || 'KJDraw';
                    this.#pendingTextType = textType;
                    this.setTool('text');
                }
                return;
            }
            if (command === 'E' || command === 'ERASE' || command === 'DELETE') {
                await this.#eraseSelection();
                return;
            }
            if (command === 'M' || command === 'MOVE' || command === 'CO' || command === 'CP' || command === 'COPY') {
                if (!tokens.length) {
                    this.setTool(command === 'M' || command === 'MOVE' ? 'move' : 'copy');
                    return;
                }
                const [dx, dy] = finiteValues(2);
                await this.execute(command === 'M' || command === 'MOVE' ? 'MOVE' : 'COPY', {
                    ids: selectedIds(),
                    dx,
                    dy
                });
                return;
            }
            if (command === 'BR' || command === 'BREAK') {
                if (tokens.length) throw new Error('BREAK uses the selected entity and canvas points');
                const ids = selectedIds();
                if (ids.length !== 1) throw new Error('BREAK requires exactly one selected entity');
                const target = this.document?.getObject(ids[0]);
                const ellipseSpan = target?.type === 'ELLIPSE' ? Number(target.payload.endParameter ?? Math.PI * 2) - Number(target.payload.startParameter ?? 0) : 0;
                const twoPoint = target?.type === 'CIRCLE' || target?.type === 'ELLIPSE' && Math.abs(ellipseSpan - Math.PI * 2) <= 1e-10 || [
                    'LWPOLYLINE',
                    'POLYLINE'
                ].includes(target?.type ?? '') && target?.payload.closed === true;
                this.#openModificationDialog(twoPoint ? 'break-two-point' : 'break');
                return;
            }
            const interactiveModification = getKJInteractiveModificationDefinition(command);
            if (interactiveModification) {
                const preset = parseKJModificationCommandValues(interactiveModification.id, tokens, this.#locale === 'zh-CN' ? 'zh' : 'en');
                this.#openModificationDialog(interactiveModification.id, preset);
                return;
            }
            if (command === 'RO' || command === 'ROTATE') {
                const [angleDegrees] = finiteValues(1);
                const ids = selectedIds();
                await this.execute('ROTATE', {
                    ids,
                    angleDegrees,
                    center: this.#selectionCenter(ids)
                });
                return;
            }
            if (command === 'SC' || command === 'SCALE') {
                const [factor] = finiteValues(1);
                const ids = selectedIds();
                await this.execute('SCALE', {
                    ids,
                    factor,
                    center: this.#selectionCenter(ids)
                });
                return;
            }
            if (!remainder) {
                await this.execute(command);
                return;
            }
            throw new Error(`${command} arguments must use JSON, for example: ${command} {"id":"..."}`);
        });
        return result !== null;
    }
    #draftPrompt(role) {
        return role ? this.#localizedControlText(draftPointText[role]) : this.#t('ready');
    }
    #beginDraftGesture(tool) {
        const drawing = this.document;
        if (!drawing) {
            this.#draftGesture = null;
            return;
        }
        const configured = this.#draftOptions.get(tool) ?? {};
        const session = createDraftingSession(tool, {
            ...configured,
            payload: {
                ...this.#activeLayerPayload(),
                ...configured.payload ?? {}
            }
        });
        this.#draftGesture = {
            document: drawing,
            revision: drawing.revision,
            session
        };
        this.#draftInputDirection = null;
        this.#syncDraftActions();
    }
    #syncDraftActions() {
        const host = this.root.querySelector('[data-draft-actions]');
        if (!host) return;
        const state = this.#draftGesture?.session.state;
        const variableLength = state?.maximumPoints === null, closable = Boolean(state && [
            'polyline',
            'spline',
            'hatch'
        ].includes(state.tool));
        host.hidden = !state || !variableLength && !state.points.length;
        const undo = host.querySelector('[data-action="draft-undo"]');
        const finish = host.querySelector('[data-action="draft-finish"]');
        const close = host.querySelector('[data-action="draft-close"]');
        if (undo) {
            undo.hidden = !state;
            undo.disabled = !state?.points.length;
        }
        if (finish) {
            finish.hidden = !variableLength;
            finish.disabled = !state?.canFinish;
        }
        if (close) {
            close.hidden = !closable;
            close.disabled = !state?.canClose;
        }
        const command = this.root.querySelector('[data-command]');
        if (command) command.placeholder = state ? this.#t('coordinateHint') : this.#t('commandHint');
    }
    async #commitDraft(gesture, spec) {
        if (this.document !== gesture.document) {
            this.#cancelGesture();
            return;
        }
        const points = gesture.session.points;
        const pointReferences = gesture.session.pointReferences;
        const variableLength = gesture.session.state.maximumPoints === null;
        const receipt = await this.#run(()=>spec.type === 'LEADER' ? this.execute('LEADER', {
                ...spec.payload,
                ...spec.options?.ownerId ? {
                    ownerId: spec.options.ownerId
                } : {}
            }, {
                expectedRevision: gesture.revision
            }) : this.execute('CREATE', {
                type: spec.type,
                payload: spec.payload,
                ...spec.options ? {
                    options: spec.options
                } : {}
            }, {
                expectedRevision: gesture.revision
            }));
        if (this.document !== gesture.document) return;
        if (!receipt) {
            this.#beginDraftGesture(gesture.session.tool);
            const retryPoints = variableLength ? points : points.slice(0, -1);
            for (const [index, point] of retryPoints.entries())this.#draftGesture?.session.addPoint(point, pointReferences[index] ?? null);
            this.renderer.render();
            this.#syncDraftActions();
            this.#drawOverlay();
            return;
        }
        this.#beginDraftGesture(gesture.session.tool);
        this.#cursorWorld = null;
        this.#setMessage(this.#draftPrompt(this.#draftGesture?.session.state.nextPoint ?? null));
        this.#drawOverlay();
    }
    async #addDraftPoint(world, reference = null) {
        const gesture = this.#draftGesture;
        if (!gesture || gesture.document !== this.document) {
            this.#cancelGesture();
            return;
        }
        const result = await this.#run(()=>({
                spec: gesture.session.addPoint(world, reference)
            }));
        if (!result) return;
        const { spec } = result;
        this.#draftInputDirection = null;
        if (spec) {
            await this.#commitDraft(gesture, spec);
            return;
        }
        if (spec === null && gesture.session.state.status !== 'collecting') return;
        this.#setMessage(this.#draftPrompt(gesture.session.state.nextPoint));
        this.#syncDraftActions();
        this.#drawOverlay();
    }
    async #addDraftCoordinate(value) {
        const gesture = this.#draftGesture;
        if (!gesture || gesture.document !== this.document) {
            this.#cancelGesture();
            return false;
        }
        const result = await this.#run(()=>({
                spec: gesture.session.addInput(draftingCoordinate(gesture.document, value), this.#draftInputDirection ?? undefined)
            }));
        if (!result) return false;
        const { spec } = result;
        this.#draftInputDirection = null;
        if (spec) {
            await this.#commitDraft(gesture, spec);
            return true;
        }
        if (spec === null && gesture.session.state.status !== 'collecting') return true;
        this.#setMessage(this.#draftPrompt(gesture.session.state.nextPoint));
        this.#syncDraftActions();
        this.#drawOverlay();
        return true;
    }
    async #finishDraft(close) {
        const gesture = this.#draftGesture;
        if (!gesture || gesture.document !== this.document) return false;
        const spec = await this.#run(()=>close ? gesture.session.close() : gesture.session.finish());
        if (!spec) return false;
        await this.#commitDraft(gesture, spec);
        return true;
    }
    #undoDraftPoint() {
        const gesture = this.#draftGesture;
        if (!gesture?.session.points.length) return;
        gesture.session.undoPoint();
        this.#draftInputDirection = null;
        this.#setMessage(this.#draftPrompt(gesture.session.state.nextPoint));
        this.#syncDraftActions();
        this.#drawOverlay();
    }
    #draftField(host, key, labelText, options) {
        const label = document.createElement('label');
        label.className = 'field';
        const text = document.createElement('span');
        text.textContent = this.#localizedControlText(labelText);
        const input = options.type === 'textarea' ? document.createElement('textarea') : document.createElement('input');
        if (input instanceof HTMLInputElement) input.type = options.type ?? 'number';
        input.value = options.value;
        input.required = options.required ?? true;
        input.dataset.draftOption = key;
        if (input instanceof HTMLInputElement) {
            if (options.min !== undefined) input.min = String(options.min);
            if (options.max !== undefined) input.max = String(options.max);
            if (options.step !== undefined) input.step = String(options.step);
        }
        label.append(text, input);
        host.append(label);
    }
    #draftSelect(host, key, labelText, values, selected) {
        const label = document.createElement('label');
        label.className = 'field';
        const text = document.createElement('span');
        text.textContent = this.#localizedControlText(labelText);
        const select = document.createElement('select');
        select.dataset.draftOption = key;
        for (const value of values){
            const option = document.createElement('option');
            option.value = value.value;
            option.textContent = this.#localizedControlText(value.label);
            option.selected = option.value === selected;
            select.append(option);
        }
        label.append(text, select);
        host.append(label);
    }
    #draftCheck(host, key, labelText, checked) {
        const label = document.createElement('label');
        label.className = 'check';
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.checked = checked;
        input.dataset.draftOption = key;
        const text = document.createElement('span');
        text.textContent = this.#localizedControlText(labelText);
        label.append(input, text);
        host.append(label);
    }
    #renderDraftForm() {
        const select = query(this.root, '[data-draft-tool]');
        for (const option of select.options)option.textContent = this.#localizedControlText(draftToolText[option.value]);
        const tool = select.value;
        const configured = this.#draftOptions.get(tool) ?? {};
        const host = query(this.root, '[data-draft-options]');
        host.replaceChildren();
        if (tool === 'circle') this.#draftSelect(host, 'circleMode', {
            en: 'Construction',
            zh: '构造方式'
        }, [
            {
                value: 'center-radius',
                label: {
                    en: 'Center + radius',
                    zh: '圆心 + 半径点'
                }
            },
            {
                value: '2-point',
                label: {
                    en: 'Two-point diameter',
                    zh: '两点直径'
                }
            },
            {
                value: '3-point',
                label: {
                    en: 'Three points',
                    zh: '三点圆'
                }
            },
            {
                value: 'tangent-tangent-radius',
                label: {
                    en: 'Tangent, tangent, radius (2 selected lines/circles/arcs)',
                    zh: '相切、相切、半径（先选两条直线/圆/圆弧）'
                }
            }
        ], configured.circleMode ?? 'center-radius');
        if (tool === 'circle') this.#draftField(host, 'circleRadius', {
            en: 'TTR radius',
            zh: '相切圆半径'
        }, {
            value: String(configured.circleRadius ?? 10),
            min: Number.EPSILON,
            step: 'any'
        });
        if (tool === 'arc') this.#draftSelect(host, 'arcMode', {
            en: 'Construction',
            zh: '构造方式'
        }, [
            {
                value: 'center-start-end',
                label: {
                    en: 'Center, start, end',
                    zh: '圆心、起点、终点'
                }
            },
            {
                value: '3-point',
                label: {
                    en: 'Start, through, end',
                    zh: '起点、经过点、终点'
                }
            }
        ], configured.arcMode ?? 'center-start-end');
        if (tool === 'ellipse') this.#draftSelect(host, 'ellipseMode', {
            en: 'Construction',
            zh: '构造方式'
        }, [
            {
                value: 'full',
                label: {
                    en: 'Full ellipse',
                    zh: '完整椭圆'
                }
            },
            {
                value: 'arc',
                label: {
                    en: 'Elliptical arc (5 points)',
                    zh: '椭圆弧（五点）'
                }
            }
        ], configured.ellipseMode ?? 'full');
        if (tool === 'polygon') {
            this.#draftSelect(host, 'polygonMode', {
                en: 'Construction',
                zh: '构造方式'
            }, [
                {
                    value: 'inscribed',
                    label: {
                        en: 'Center + vertex (inscribed)',
                        zh: '中心 + 顶点（内接）'
                    }
                },
                {
                    value: 'circumscribed',
                    label: {
                        en: 'Center + side midpoint (circumscribed)',
                        zh: '中心 + 边中点（外切）'
                    }
                },
                {
                    value: 'edge',
                    label: {
                        en: 'First + second edge endpoint',
                        zh: '边的两个端点'
                    }
                }
            ], configured.polygonMode ?? 'inscribed');
            this.#draftField(host, 'sides', {
                en: 'Sides',
                zh: '边数'
            }, {
                value: String(configured.sides ?? 6),
                min: 3,
                max: 1024,
                step: 1
            });
        }
        if (tool === 'spline') this.#draftField(host, 'splineDegree', {
            en: 'Degree',
            zh: '次数'
        }, {
            value: String(configured.splineDegree ?? 3),
            min: 1,
            max: 10,
            step: 1
        });
        if (tool === 'hatch') {
            this.#draftField(host, 'patternName', {
                en: 'Pattern',
                zh: '图案'
            }, {
                type: 'text',
                value: String(configured.patternName ?? 'SOLID')
            });
            this.#draftField(host, 'patternScale', {
                en: 'Pattern scale',
                zh: '图案比例'
            }, {
                value: String(configured.patternScale ?? 1),
                min: Number.EPSILON,
                step: 'any'
            });
            this.#draftField(host, 'patternAngleDegrees', {
                en: 'Pattern angle (°)',
                zh: '图案角度（°）'
            }, {
                value: String(Number(configured.patternAngle ?? 0) * 180 / Math.PI),
                step: 1
            });
            this.#draftCheck(host, 'solid', {
                en: 'Solid fill',
                zh: '实体填充'
            }, configured.solid ?? true);
        }
        if (tool === 'dimension') {
            const styleTable = this.document?.getTable('dimensionStyles');
            const styleId = configured.styleId ?? styleTable?.currentId ?? styleTable?.records[0]?.id ?? '';
            const style = styleTable?.records.find((record)=>record.id === styleId);
            this.#draftSelect(host, 'dimensionType', {
                en: 'Dimension type',
                zh: '标注类型'
            }, [
                {
                    value: 'ALIGNED',
                    label: {
                        en: 'Aligned',
                        zh: '对齐'
                    }
                },
                {
                    value: 'ROTATED',
                    label: {
                        en: 'Rotated',
                        zh: '线性'
                    }
                },
                {
                    value: 'RADIUS',
                    label: {
                        en: 'Radius',
                        zh: '半径'
                    }
                },
                {
                    value: 'DIAMETER',
                    label: {
                        en: 'Diameter',
                        zh: '直径'
                    }
                },
                {
                    value: 'ANGULAR_3_POINT',
                    label: {
                        en: 'Three-point angle (including reflex)',
                        zh: '三点角度（含反角）'
                    }
                }
            ], configured.dimensionType ?? 'ALIGNED');
            this.#draftField(host, 'rotationDegrees', {
                en: 'Rotation (°)',
                zh: '旋转角度（°）'
            }, {
                value: String(Number(configured.rotation ?? 0) * 180 / Math.PI),
                step: 1
            });
            this.#draftSelect(host, 'styleId', {
                en: 'Dimension style',
                zh: '标注样式'
            }, (styleTable?.records ?? []).map((record)=>({
                    value: record.id,
                    label: {
                        en: record.name ?? 'STANDARD',
                        zh: record.name ?? 'STANDARD'
                    }
                })), styleId);
            this.#draftField(host, 'precision', {
                en: 'Precision',
                zh: '标注精度'
            }, {
                value: String(configured.precision ?? style?.payload.decimalPlaces ?? 2),
                min: 0,
                max: 8,
                step: 1
            });
            this.#draftField(host, 'overallScale', {
                en: 'Overall scale',
                zh: '标注整体比例'
            }, {
                value: String(configured.overallScale ?? style?.payload.overallScale ?? 1),
                min: Number.EPSILON,
                step: 'any'
            });
            this.#draftField(host, 'textHeight', {
                en: 'Text height',
                zh: '标注字高'
            }, {
                value: String(configured.textHeight ?? style?.payload.textHeight ?? 2.5),
                min: Number.EPSILON,
                step: 'any'
            });
            this.#draftField(host, 'textOverride', {
                en: 'Text override (<> = measured value)',
                zh: '文字替代（<> 为测量值）'
            }, {
                type: 'text',
                value: String(configured.textOverride ?? ''),
                required: false
            });
        }
        if (tool === 'leader') {
            const styleTable = this.document?.getTable('textStyles'), styleId = configured.styleId ?? styleTable?.currentId ?? styleTable?.records[0]?.id ?? '';
            this.#draftField(host, 'leaderText', {
                en: 'Annotation text',
                zh: '引线文字'
            }, {
                type: 'textarea',
                value: String(configured.leaderText ?? 'Note')
            });
            this.#draftSelect(host, 'styleId', {
                en: 'Text style',
                zh: '文字样式'
            }, (styleTable?.records ?? []).map((record)=>({
                    value: record.id,
                    label: {
                        en: record.name ?? 'STANDARD',
                        zh: record.name ?? 'STANDARD'
                    }
                })), styleId);
            this.#draftField(host, 'textHeight', {
                en: 'Text height',
                zh: '文字高度'
            }, {
                value: String(configured.textHeight ?? 2.5),
                min: Number.EPSILON,
                step: 'any'
            });
            this.#draftField(host, 'leaderWidth', {
                en: 'Text width (blank = auto)',
                zh: '文字宽度（留空自动）'
            }, {
                value: configured.leaderWidth == null ? '' : String(configured.leaderWidth),
                min: Number.EPSILON,
                step: 'any',
                required: false
            });
            this.#draftField(host, 'leaderRotationDegrees', {
                en: 'Rotation (°)',
                zh: '旋转角度（°）'
            }, {
                value: String(Number(configured.leaderRotation ?? 0) * 180 / Math.PI),
                step: 'any'
            });
            this.#draftSelect(host, 'leaderAttachmentPoint', {
                en: 'Text attachment',
                zh: '文字对齐'
            }, [
                {
                    value: '1',
                    label: {
                        en: 'Top left',
                        zh: '左上'
                    }
                },
                {
                    value: '2',
                    label: {
                        en: 'Top center',
                        zh: '中上'
                    }
                },
                {
                    value: '3',
                    label: {
                        en: 'Top right',
                        zh: '右上'
                    }
                },
                {
                    value: '4',
                    label: {
                        en: 'Middle left',
                        zh: '左中'
                    }
                },
                {
                    value: '5',
                    label: {
                        en: 'Middle center',
                        zh: '居中'
                    }
                },
                {
                    value: '6',
                    label: {
                        en: 'Middle right',
                        zh: '右中'
                    }
                },
                {
                    value: '7',
                    label: {
                        en: 'Bottom left',
                        zh: '左下'
                    }
                },
                {
                    value: '8',
                    label: {
                        en: 'Bottom center',
                        zh: '中下'
                    }
                },
                {
                    value: '9',
                    label: {
                        en: 'Bottom right',
                        zh: '右下'
                    }
                }
            ], String(configured.leaderAttachmentPoint ?? 7));
            this.#draftCheck(host, 'arrowEnabled', {
                en: 'Arrowhead',
                zh: '显示箭头'
            }, configured.arrowEnabled !== false);
        }
    }
    #openDraftDialog(tool) {
        if (this.#readOnly) {
            this.#setMessage(this.#t('readonly'));
            return;
        }
        if (this.#draftGesture?.session.points.length) {
            this.#setMessage(this.#locale === 'zh-CN' ? '请先完成或按 Esc 取消当前绘图' : 'Finish the current drawing or press Esc to cancel it first');
            return;
        }
        this.setTool('select');
        const select = query(this.root, '[data-draft-tool]');
        if (tool) select.value = tool;
        this.#renderDraftForm();
        const dialog = query(this.root, '[data-draft-dialog]');
        if (!dialog.open) dialog.showModal();
    }
    #startDraftFromDialog() {
        const form = query(this.root, '[data-draft-form]');
        const invalid = form.querySelector('input:invalid,select:invalid,textarea:invalid');
        if (invalid) {
            invalid.reportValidity();
            return;
        }
        const tool = query(form, '[data-draft-tool]').value;
        const value = (key)=>query(form, `[data-draft-option="${key}"]`).value;
        const checked = (key)=>query(form, `[data-draft-option="${key}"]`).checked;
        let options = {};
        if (tool === 'circle') {
            const circleMode = value('circleMode');
            options = circleMode === 'tangent-tangent-radius' ? this.#circleTangentOptions(Number(value('circleRadius'))) : {
                circleMode
            };
        }
        if (tool === 'arc') options = {
            arcMode: value('arcMode')
        };
        if (tool === 'ellipse') options = {
            ellipseMode: value('ellipseMode')
        };
        if (tool === 'polygon') options = {
            sides: Number(value('sides')),
            polygonMode: value('polygonMode')
        };
        if (tool === 'spline') options = {
            splineDegree: Number(value('splineDegree'))
        };
        if (tool === 'hatch') options = {
            patternName: value('patternName'),
            patternScale: Number(value('patternScale')),
            patternAngle: Number(value('patternAngleDegrees')) * Math.PI / 180,
            solid: checked('solid')
        };
        if (tool === 'dimension') {
            const styleId = value('styleId'), style = this.document?.getObject(styleId);
            options = {
                dimensionType: value('dimensionType'),
                rotation: Number(value('rotationDegrees')) * Math.PI / 180,
                styleId,
                styleName: style?.name ?? 'STANDARD',
                precision: Number(value('precision')),
                overallScale: Number(value('overallScale')),
                textHeight: Number(value('textHeight')),
                textOverride: value('textOverride') || null
            };
        }
        if (tool === 'leader') options = {
            leaderText: value('leaderText'),
            styleId: value('styleId'),
            textHeight: Number(value('textHeight')),
            leaderWidth: value('leaderWidth') ? Number(value('leaderWidth')) : null,
            leaderRotation: Number(value('leaderRotationDegrees')) * Math.PI / 180,
            leaderAttachmentPoint: Number(value('leaderAttachmentPoint')),
            arrowEnabled: checked('arrowEnabled')
        };
        this.#draftOptions.set(tool, options);
        query(this.root, '[data-draft-dialog]').close();
        this.setTool(tool);
    }
    #localizedControlText(value) {
        return this.#locale === 'zh-CN' ? value.zh : value.en;
    }
    #circleTangentOptions(radius) {
        const drawing = this.document, ids = [
            ...this.#selection?.ids ?? []
        ];
        if (!drawing || ids.length !== 2) throw new Error(this.#locale === 'zh-CN' ? '相切圆需要先选择两个可编辑的直线、圆或圆弧' : 'TTR circle requires exactly two selected editable LINE, CIRCLE, or ARC entities');
        const entities = ids.map((id)=>drawing.getObject(id));
        for (const entity of entities){
            const layer = entity?.payload.layerId ? drawing.getObject(String(entity.payload.layerId)) : null;
            if (!entity || entity.kind !== 'entity' || ![
                'LINE',
                'CIRCLE',
                'ARC'
            ].includes(entity.type) || entity.ownerId !== drawing.spaces.modelSpaceId || entity.payload.visible === false || entity.payload.locked === true || entity.payload.frozen === true || layer?.payload.visible === false || layer?.payload.locked === true || layer?.payload.frozen === true) throw new Error(this.#locale === 'zh-CN' ? '相切圆仅支持模型空间中两个可编辑的直线、圆或圆弧' : 'TTR circle supports two editable model-space LINE, CIRCLE, or ARC entities');
        }
        const reference = (entity)=>entity.type === 'LINE' ? {
                type: 'LINE',
                start: entity.payload.start.slice(0, 2),
                end: entity.payload.end.slice(0, 2)
            } : entity.type === 'ARC' ? {
                type: 'ARC',
                center: entity.payload.center.slice(0, 2),
                radius: Number(entity.payload.radius),
                startAngle: Number(entity.payload.startAngle),
                endAngle: Number(entity.payload.endAngle)
            } : {
                type: 'CIRCLE',
                center: entity.payload.center.slice(0, 2),
                radius: Number(entity.payload.radius)
            };
        const references = [
            reference(entities[0]),
            reference(entities[1])
        ];
        return {
            circleMode: 'tangent-tangent-radius',
            circleTangentReferences: references,
            circleRadius: radius
        };
    }
    #openTextStyles() {
        const drawing = this.document;
        if (!drawing || this.#readOnly || this.#abort.signal.aborted) return;
        this.#cancelGesture();
        const table = drawing.getTable('textStyles');
        if (!table) return;
        this.#textStyleBinding = {
            document: drawing,
            revision: drawing.revision,
            recordId: table.currentId ?? table.records[0]?.id ?? null
        };
        const select = query(this.root, '[data-text-style-record]');
        select.replaceChildren(...table.records.map((record)=>new Option(`${record.name ?? record.id}${record.id === table.currentId ? ` · ${this.#t('currentStyle')}` : ''}`, record.id)));
        select.value = this.#textStyleBinding.recordId ?? '';
        this.#renderTextStyleForm();
        query(this.root, '[data-text-style-dialog]').showModal();
    }
    #newTextStyle() {
        if (!this.#textStyleBinding) return;
        this.#textStyleBinding.recordId = null;
        query(this.root, '[data-text-style-record]').value = '';
        this.#renderTextStyleForm();
        query(this.root, '[data-text-style-field="name"]').focus();
    }
    #renderTextStyleForm() {
        const binding = this.#textStyleBinding;
        if (!binding) return;
        const table = binding.document.getTable('textStyles');
        if (!table) return;
        const record = binding.recordId ? table.records.find((candidate)=>candidate.id === binding.recordId) : null;
        const values = {
            fontFamily: 'sans-serif',
            fontFile: null,
            bigFontFile: null,
            fixedHeight: 0,
            widthFactor: 1,
            obliqueAngle: 0,
            ...record?.payload ?? {}
        };
        const host = query(this.root, '[data-text-style-fields]');
        host.replaceChildren();
        const add = (key, copyKey, value, options = {})=>{
            const label = document.createElement('label');
            label.className = 'field';
            const span = document.createElement('span');
            span.dataset.copy = copyKey;
            span.textContent = this.#t(copyKey);
            const input = document.createElement('input');
            input.type = options.type ?? 'text';
            input.value = value;
            input.required = options.required ?? true;
            input.dataset.textStyleField = key;
            if (options.min !== undefined) input.min = String(options.min);
            if (options.max !== undefined) input.max = String(options.max);
            if (options.step !== undefined) input.step = options.step;
            label.append(span, input);
            host.append(label);
        };
        add('name', 'styleName', record?.name ?? `TEXTSTYLE-${table.records.length + 1}`);
        add('fontFamily', 'fontFamily', String(values.fontFamily ?? 'sans-serif'));
        add('fontFile', 'fontFile', String(values.fontFile ?? ''), {
            required: false
        });
        add('bigFontFile', 'bigFontFile', String(values.bigFontFile ?? ''), {
            required: false
        });
        add('fixedHeight', 'fixedTextHeight', String(values.fixedHeight), {
            type: 'number',
            min: 0,
            max: 1e12,
            step: 'any'
        });
        add('widthFactor', 'textWidthFactor', String(values.widthFactor), {
            type: 'number',
            min: Number.EPSILON,
            max: 1e12,
            step: 'any'
        });
        add('obliqueDegrees', 'textObliqueAngle', String(Number(values.obliqueAngle) * 180 / Math.PI), {
            type: 'number',
            min: -89.999999,
            max: 89.999999,
            step: 'any'
        });
        query(this.root, '[data-text-style-error]').textContent = '';
        query(this.root, '[data-action="set-current-text-style"]').disabled = !record || table.currentId === record.id || this.#readOnly;
    }
    #textStyleProperties() {
        const form = query(this.root, '[data-text-style-form]'), invalid = form.querySelector('input:invalid');
        if (invalid) {
            invalid.reportValidity();
            return null;
        }
        const read = (key)=>query(form, `[data-text-style-field="${key}"]`).value;
        return {
            name: read('name').trim(),
            fontFamily: read('fontFamily').trim(),
            fontFile: read('fontFile').trim() || null,
            bigFontFile: read('bigFontFile').trim() || null,
            fixedHeight: Number(read('fixedHeight')),
            widthFactor: Number(read('widthFactor')),
            obliqueAngle: Number(read('obliqueDegrees')) * Math.PI / 180
        };
    }
    async #saveTextStyle() {
        const binding = this.#textStyleBinding, dialog = query(this.root, '[data-text-style-dialog]');
        if (!binding || !dialog.open) return;
        const values = this.#textStyleProperties();
        if (!values) return;
        const button = query(dialog, '[data-action="save-text-style"]');
        button.disabled = true;
        try {
            if (this.#readOnly) throw new Error(this.#t('readonly'));
            if (this.document !== binding.document || binding.document.revision !== binding.revision) throw new Error(this.#t('pageStale'));
            const { name, ...properties } = values;
            await this.execute('TEXTSTYLE', binding.recordId ? {
                operation: 'update',
                id: binding.recordId,
                newName: name,
                properties
            } : {
                operation: 'create',
                name,
                properties
            }, {
                expectedRevision: binding.revision
            });
            dialog.close();
        } catch (error) {
            query(dialog, '[data-text-style-error]').textContent = error instanceof Error ? error.message : String(error);
        } finally{
            button.disabled = false;
        }
    }
    async #setCurrentTextStyle() {
        const binding = this.#textStyleBinding, dialog = query(this.root, '[data-text-style-dialog]');
        if (!binding?.recordId || !dialog.open) return;
        const button = query(dialog, '[data-action="set-current-text-style"]');
        button.disabled = true;
        try {
            if (this.#readOnly) throw new Error(this.#t('readonly'));
            if (this.document !== binding.document || binding.document.revision !== binding.revision) throw new Error(this.#t('pageStale'));
            await this.execute('TEXTSTYLE', {
                operation: 'set-current',
                id: binding.recordId
            }, {
                expectedRevision: binding.revision
            });
            dialog.close();
        } catch (error) {
            query(dialog, '[data-text-style-error]').textContent = error instanceof Error ? error.message : String(error);
        } finally{
            button.disabled = false;
        }
    }
    #openDimensionStyles() {
        const drawing = this.document;
        if (!drawing || this.#readOnly || this.#abort.signal.aborted) return;
        this.#cancelGesture();
        const table = drawing.getTable('dimensionStyles');
        if (!table) return;
        this.#dimensionStyleBinding = {
            document: drawing,
            revision: drawing.revision,
            recordId: table.currentId ?? table.records[0]?.id ?? null
        };
        const select = query(this.root, '[data-dimension-style-record]');
        select.replaceChildren(...table.records.map((record)=>new Option(`${record.name ?? record.id}${record.id === table.currentId ? ` · ${this.#t('currentStyle')}` : ''}`, record.id)));
        select.value = this.#dimensionStyleBinding.recordId ?? '';
        this.#renderDimensionStyleForm();
        query(this.root, '[data-dimension-style-dialog]').showModal();
    }
    #newDimensionStyle() {
        const binding = this.#dimensionStyleBinding;
        if (!binding) return;
        binding.recordId = null;
        query(this.root, '[data-dimension-style-record]').value = '';
        this.#renderDimensionStyleForm();
        query(this.root, '[data-dimension-style-field="name"]').focus();
    }
    #renderDimensionStyleForm() {
        const binding = this.#dimensionStyleBinding;
        if (!binding) return;
        const table = binding.document.getTable('dimensionStyles');
        if (!table) return;
        const record = binding.recordId ? table.records.find((candidate)=>candidate.id === binding.recordId) : null;
        const defaults = {
            decimalPlaces: 2,
            overallScale: 1,
            textHeight: 2.5,
            arrowSize: 2.5,
            extensionOffset: .625,
            extensionBeyond: 1.25
        };
        const values = {
            ...defaults,
            ...record?.payload ?? {}
        };
        const host = query(this.root, '[data-dimension-style-fields]');
        host.replaceChildren();
        const add = (key, copyKey, value, options = {})=>{
            const label = document.createElement('label');
            label.className = 'field';
            const span = document.createElement('span');
            span.dataset.copy = copyKey;
            span.textContent = this.#t(copyKey);
            const input = document.createElement('input');
            input.type = options.type ?? 'number';
            input.value = value;
            input.required = true;
            input.dataset.dimensionStyleField = key;
            if (options.min !== undefined) input.min = String(options.min);
            if (options.max !== undefined) input.max = String(options.max);
            if (options.step !== undefined) input.step = options.step;
            label.append(span, input);
            host.append(label);
        };
        const newName = `DIMSTYLE-${table.records.length + 1}`;
        add('name', 'styleName', record?.name ?? newName, {
            type: 'text'
        });
        add('precision', 'dimensionPrecision', String(values.decimalPlaces), {
            min: 0,
            max: 8,
            step: '1'
        });
        add('overallScale', 'dimensionScale', String(values.overallScale), {
            min: Number.EPSILON,
            max: 1e12,
            step: 'any'
        });
        add('textHeight', 'dimensionTextHeight', String(values.textHeight), {
            min: Number.EPSILON,
            max: 1e12,
            step: 'any'
        });
        add('arrowSize', 'dimensionArrowSize', String(values.arrowSize), {
            min: Number.EPSILON,
            max: 1e12,
            step: 'any'
        });
        add('extensionOffset', 'dimensionExtensionOffset', String(values.extensionOffset), {
            min: 0,
            max: 1e12,
            step: 'any'
        });
        add('extensionBeyond', 'dimensionExtensionBeyond', String(values.extensionBeyond), {
            min: 0,
            max: 1e12,
            step: 'any'
        });
        query(this.root, '[data-dimension-style-error]').textContent = '';
        const current = table.currentId === record?.id;
        query(this.root, '[data-action="set-current-dimension-style"]').disabled = !record || current || this.#readOnly;
    }
    #dimensionStyleProperties() {
        const form = query(this.root, '[data-dimension-style-form]');
        const invalid = form.querySelector('input:invalid');
        if (invalid) {
            invalid.reportValidity();
            return null;
        }
        const read = (key)=>query(form, `[data-dimension-style-field="${key}"]`).value;
        return {
            name: read('name').trim(),
            precision: Number(read('precision')),
            overallScale: Number(read('overallScale')),
            textHeight: Number(read('textHeight')),
            arrowSize: Number(read('arrowSize')),
            extensionOffset: Number(read('extensionOffset')),
            extensionBeyond: Number(read('extensionBeyond'))
        };
    }
    async #saveDimensionStyle() {
        const binding = this.#dimensionStyleBinding, dialog = query(this.root, '[data-dimension-style-dialog]');
        if (!binding || !dialog.open) return;
        const values = this.#dimensionStyleProperties();
        if (!values) return;
        const button = query(dialog, '[data-action="save-dimension-style"]');
        button.disabled = true;
        try {
            if (this.#readOnly) throw new Error(this.#t('readonly'));
            if (this.document !== binding.document || binding.document.revision !== binding.revision) throw new Error(this.#t('pageStale'));
            const { name, ...properties } = values;
            await this.execute('DIMSTYLE', binding.recordId ? {
                operation: 'update',
                id: binding.recordId,
                newName: name,
                properties
            } : {
                operation: 'create',
                name,
                properties
            }, {
                expectedRevision: binding.revision
            });
            dialog.close();
        } catch (error) {
            query(dialog, '[data-dimension-style-error]').textContent = error instanceof Error ? error.message : String(error);
        } finally{
            button.disabled = false;
        }
    }
    async #setCurrentDimensionStyle() {
        const binding = this.#dimensionStyleBinding, dialog = query(this.root, '[data-dimension-style-dialog]');
        if (!binding?.recordId || !dialog.open) return;
        const button = query(dialog, '[data-action="set-current-dimension-style"]');
        button.disabled = true;
        try {
            if (this.#readOnly) throw new Error(this.#t('readonly'));
            if (this.document !== binding.document || binding.document.revision !== binding.revision) throw new Error(this.#t('pageStale'));
            const record = binding.document.getObject(binding.recordId);
            await this.execute('DIMSTYLE', {
                operation: 'set-current',
                id: binding.recordId
            }, {
                expectedRevision: binding.revision
            });
            const configured = this.#draftOptions.get('dimension') ?? {};
            this.#draftOptions.set('dimension', {
                ...configured,
                styleId: binding.recordId,
                styleName: record?.name ?? 'STANDARD'
            });
            dialog.close();
        } catch (error) {
            query(dialog, '[data-dimension-style-error]').textContent = error instanceof Error ? error.message : String(error);
        } finally{
            button.disabled = false;
        }
    }
    #openSnapSettings() {
        const drawing = this.document;
        if (!drawing || this.#readOnly || this.#abort.signal.aborted) return;
        this.#cancelGesture();
        const settings = getDocumentSnapSettings(drawing);
        this.#snapSettingsBinding = {
            document: drawing,
            revision: drawing.revision
        };
        const dialog = query(this.root, '[data-snap-settings-dialog]');
        for (const input of dialog.querySelectorAll('[data-snap-mode]'))input.checked = settings.modes.includes(input.dataset.snapMode);
        query(dialog, '[data-snap-aperture]').value = String(settings.aperture);
        query(dialog, '[data-snap-settings-error]').textContent = '';
        dialog.showModal();
        queueMicrotask(()=>dialog.querySelector('[data-snap-mode]')?.focus());
    }
    async #applySnapSettings() {
        const binding = this.#snapSettingsBinding, dialog = query(this.root, '[data-snap-settings-dialog]');
        if (!binding || !dialog.open) return;
        const button = query(dialog, '[data-action="apply-snap-settings"]');
        if (button.disabled) return;
        const aperture = query(dialog, '[data-snap-aperture]'), error = query(dialog, '[data-snap-settings-error]');
        error.textContent = '';
        if (!aperture.checkValidity() || !(Number(aperture.value) > 0)) {
            error.textContent = this.#t('snapApertureError');
            aperture.reportValidity();
            return;
        }
        button.disabled = true;
        try {
            if (this.#readOnly) throw new Error(this.#t('readonly'));
            if (this.document !== binding.document || binding.document.revision !== binding.revision) throw new Error(this.#t('pageStale'));
            const modes = [
                ...dialog.querySelectorAll('[data-snap-mode]:checked')
            ].map((input)=>input.dataset.snapMode);
            await this.execute('SNAPSETTINGS', {
                modes,
                radius: Number(aperture.value)
            }, {
                expectedRevision: binding.revision
            });
            dialog.close();
            this.#setMessage(this.#t('snapSettingsApplied'));
        } catch (reason) {
            const message = reason instanceof Error ? reason.message : String(reason);
            error.textContent = message;
            this.#setMessage(message);
        } finally{
            button.disabled = false;
        }
    }
    #openPageSetup() {
        const drawing = this.document;
        if (!drawing || this.#readOnly || this.#abort.signal.aborted) return;
        this.#cancelGesture();
        this.#pageBinding = {
            document: drawing,
            revision: drawing.revision,
            layoutId: '',
            settings: {}
        };
        const select = query(this.root, '[data-page-sheet]');
        select.replaceChildren(...drawing.spaces.layoutIds.map((id)=>new Option(drawing.getObject(id)?.name ?? id, id)));
        select.value = drawing.spaces.activeLayoutId;
        this.#loadPageSheet();
        query(this.root, '[data-page-dialog]').showModal();
    }
    #loadPageSheet() {
        const binding = this.#pageBinding;
        if (!binding) return;
        const id = query(this.root, '[data-page-sheet]').value;
        const layout = binding.document.getObject(id);
        if (!layout || layout.kind !== 'layout') return;
        binding.layoutId = id;
        binding.settings = {
            ...layout.payload.dxfPlotSettings
        };
        const fields = query(this.root, '[data-page-fields]');
        fields.replaceChildren();
        const numbers = [
            [
                'paperWidth',
                'pageWidth',
                0
            ],
            [
                'paperHeight',
                'pageHeight',
                0
            ],
            [
                'marginLeft',
                'pageLeft',
                0
            ],
            [
                'marginRight',
                'pageRight',
                0
            ],
            [
                'marginTop',
                'pageTop',
                0
            ],
            [
                'marginBottom',
                'pageBottom',
                0
            ],
            [
                'scaleNumerator',
                'pageNumerator',
                .000000001
            ],
            [
                'scaleDenominator',
                'pageDenominator',
                .000000001
            ],
            [
                'windowMinX',
                'pageMinX',
                null
            ],
            [
                'windowMinY',
                'pageMinY',
                null
            ],
            [
                'windowMaxX',
                'pageMaxX',
                null
            ],
            [
                'windowMaxY',
                'pageMaxY',
                null
            ],
            [
                'originX',
                'pageOriginX',
                null
            ],
            [
                'originY',
                'pageOriginY',
                null
            ]
        ];
        const labelFor = (key, text)=>{
            const label = document.createElement('label');
            label.className = 'field';
            const span = document.createElement('span');
            span.dataset.copy = text;
            span.textContent = this.#t(text);
            label.append(span);
            fields.append(label);
            return label;
        };
        for (const [key, text, minimum] of numbers){
            const input = document.createElement('input');
            input.type = 'number';
            input.step = 'any';
            if (minimum !== null) input.min = String(minimum);
            input.dataset.pageField = key;
            input.value = binding.settings[key] === undefined ? '' : String(binding.settings[key]);
            input.placeholder = this.#t('pageUnchanged');
            labelFor(key, text).append(input);
        }
        for (const [key, text, values] of [
            [
                'paperUnits',
                'pageUnits',
                [
                    this.#t('pageInches'),
                    this.#t('pageMm'),
                    this.#t('pagePixels')
                ]
            ],
            [
                'rotation',
                'pageRotation',
                [
                    '0°',
                    '90°',
                    '180°',
                    '270°'
                ]
            ],
            [
                'plotType',
                'pageArea',
                [
                    this.#t('pageDisplay'),
                    this.#t('pageExtents'),
                    this.#t('pageLimits'),
                    this.#t('pageView'),
                    this.#t('pageWindow'),
                    this.#t('pageLayout')
                ]
            ]
        ]){
            const select = document.createElement('select');
            select.dataset.pageField = key;
            select.add(new Option(this.#t('pageUnchanged'), ''));
            values.forEach((value, index)=>select.add(new Option(value, String(index))));
            select.value = binding.settings[key] === undefined ? '' : String(binding.settings[key]);
            labelFor(key, text).append(select);
        }
        const view = document.createElement('input');
        view.type = 'text';
        view.dataset.pageField = 'viewName';
        view.value = binding.settings.viewName ?? '';
        labelFor('viewName', 'pageViewName').append(view);
        const scale = document.createElement('select');
        scale.dataset.pageScaleMode = '';
        for (const [value, text] of [
            [
                '',
                'pageUnchanged'
            ],
            [
                'fit',
                'pageFit'
            ],
            [
                'custom',
                'pageCustom'
            ]
        ])scale.add(new Option(this.#t(text), value));
        scale.value = binding.settings.flags === undefined ? '' : !(binding.settings.flags & 16) ? 'custom' : binding.settings.standardScaleType === 0 ? 'fit' : '';
        scale.dataset.initial = scale.value;
        labelFor('scaleMode', 'pageScaleMode').append(scale);
        const update = ()=>{
            const area = query(fields, '[data-page-field="plotType"]').value;
            for (const input of fields.querySelectorAll('[data-page-field^="window"]')){
                input.disabled = area !== '4';
                input.required = area === '4';
            }
            view.disabled = area !== '3';
            view.required = area === '3';
            for (const input of fields.querySelectorAll('[data-page-field^="scale"]'))input.disabled = scale.value === 'fit';
        };
        query(fields, '[data-page-field="plotType"]').addEventListener('change', update);
        scale.addEventListener('change', update);
        for (const input of fields.querySelectorAll('[data-page-field^="scale"]'))input.addEventListener('input', ()=>{
            scale.value = 'custom';
            update();
        });
        update();
        query(this.root, '[data-page-error]').textContent = '';
    }
    async #applyPageSetup() {
        const binding = this.#pageBinding, dialog = query(this.root, '[data-page-dialog]');
        if (!binding || !dialog.open) return;
        const button = query(dialog, '[data-action="apply-page"]');
        if (button.disabled) return;
        const invalid = dialog.querySelector('input:invalid,select:invalid');
        if (invalid) {
            invalid.reportValidity();
            return;
        }
        button.disabled = true;
        try {
            if (this.#readOnly) throw new Error(this.#t('readonly'));
            if (this.document !== binding.document || binding.document.revision !== binding.revision) throw new Error(this.#t('pageStale'));
            const patch = {};
            for (const input of dialog.querySelectorAll('[data-page-field]')){
                if (input.disabled || !input.value.trim()) continue;
                const key = input.dataset.pageField, value = key === 'viewName' ? input.value : Number(input.value);
                if (value !== binding.settings[key]) patch[key] = value;
            }
            const scale = query(dialog, '[data-page-scale-mode]');
            if (scale.value === 'fit' && scale.value !== scale.dataset.initial) {
                patch.flags = (binding.settings.flags ?? 0) & 1024 | 20;
                patch.standardScaleType = 0;
            } else if (scale.value === 'custom' && scale.value !== scale.dataset.initial || patch.scaleNumerator !== undefined || patch.scaleDenominator !== undefined) patch.flags = (binding.settings.flags ?? 0) & (4 | 1024);
            if (Object.keys(patch).length) await this.execute('PAGESETUP', {
                layoutId: binding.layoutId,
                dxf: patch
            }, {
                expectedRevision: binding.revision
            });
            dialog.close();
        } catch (error) {
            query(dialog, '[data-page-error]').textContent = error instanceof Error ? error.message : String(error);
        } finally{
            button.disabled = false;
        }
    }
    #renderModificationForm() {
        const select = query(this.root, '[data-modification]');
        const id = select.value;
        const target = this.document?.getObject(this.#selection?.ids[0] ?? '');
        const definition = getKJModificationDefinition(id, target?.type);
        for (const option of select.options){
            const candidate = KJ_MODIFICATION_DEFINITIONS.find((value)=>value.id === option.value);
            if (candidate) option.textContent = this.#localizedControlText(candidate.label);
        }
        const description = query(this.root, '[data-modification-description]');
        description.textContent = this.#localizedControlText(definition.description);
        const fields = query(this.root, '[data-modification-fields]');
        const previousWorkflow = fields.querySelector('[data-boundary-workflow]')?.value;
        fields.replaceChildren();
        if (id === 'trim' || id === 'extend') {
            const label = document.createElement('label');
            label.className = 'field';
            label.style.gridColumn = '1 / -1';
            const text = document.createElement('span');
            text.textContent = this.#t('editWorkflow');
            const workflow = document.createElement('select');
            workflow.dataset.boundaryWorkflow = '';
            workflow.setAttribute('aria-label', this.#t('editWorkflow'));
            for (const [value, key] of [
                [
                    'boundaries',
                    'boundaryWorkflow'
                ],
                [
                    'single',
                    'singleWorkflow'
                ]
            ]){
                const option = document.createElement('option');
                option.value = value;
                option.textContent = this.#t(key);
                workflow.append(option);
            }
            workflow.value = previousWorkflow ?? ((this.#selection?.size ?? 0) >= 2 ? 'single' : 'boundaries');
            const updateDescription = ()=>{
                description.textContent = workflow.value === 'boundaries' ? `${this.#t('boundarySelectionHint')} · ${this.#t('boundaryTargetHint')}` : this.#localizedControlText(definition.description);
            };
            workflow.addEventListener('change', updateDescription, {
                signal: this.#abort.signal
            });
            updateDescription();
            label.append(text, workflow);
            fields.append(label);
        }
        for (const field of definition.fields){
            const label = document.createElement('label');
            if (field.type === 'boolean') {
                label.className = 'check';
                const input = document.createElement('input');
                input.type = 'checkbox';
                input.checked = Boolean(field.default);
                input.dataset.modificationField = field.key;
                const text = document.createElement('span');
                text.textContent = this.#localizedControlText(field.label);
                label.append(input, text);
            } else {
                label.className = 'field';
                const text = document.createElement('span');
                text.textContent = this.#localizedControlText(field.label);
                const input = document.createElement('input');
                input.type = 'number';
                input.required = true;
                input.value = String(field.default);
                input.step = String(field.step ?? (field.type === 'integer' ? 1 : 'any'));
                if (field.min !== undefined) input.min = String(field.min);
                if (field.max !== undefined) input.max = String(field.max);
                input.dataset.modificationField = field.key;
                label.append(text, input);
            }
            fields.append(label);
        }
        const submit = query(this.root, '[data-action="start-modification"]');
        const copyKey = definition.pointKeys.length ? 'continueOnCanvas' : 'apply';
        submit.dataset.copy = copyKey;
        submit.textContent = this.#t(copyKey);
    }
    #openModificationDialog(id, preset = {}) {
        if (this.#readOnly) {
            this.#setMessage(this.#t('readonly'));
            return;
        }
        this.setTool('select');
        const select = query(this.root, '[data-modification]');
        if (id) select.value = id;
        query(this.root, '[data-modification-fields]').replaceChildren();
        this.#renderModificationForm();
        for (const [key, value] of Object.entries(preset)){
            const input = this.root.querySelector(`[data-modification-field="${key}"]`);
            if (!input) continue;
            if (input.type === 'checkbox') input.checked = Boolean(value);
            else input.value = String(value);
        }
        const dialog = query(this.root, '[data-modification-dialog]');
        if (!dialog.open) dialog.showModal();
    }
    #validateModificationSelection(definition, ids, drawing) {
        validateKJModificationSelection(definition, ids.map((id)=>drawing.getObject(id)), this.#locale === 'zh-CN' ? 'zh' : 'en');
    }
    async #startModification() {
        const form = query(this.root, '[data-modification-form]');
        const invalid = form.querySelector('input:invalid,select:invalid');
        if (invalid) {
            invalid.reportValidity();
            return;
        }
        const drawing = this.document;
        if (!drawing) throw new Error('No active KJDraw document');
        const definition = getKJModificationDefinition(query(this.root, '[data-modification]').value, drawing.getObject(this.#selection?.ids[0] ?? '')?.type);
        if ((definition.id === 'trim' || definition.id === 'extend') && form.querySelector('[data-boundary-workflow]')?.value === 'boundaries') {
            this.#beginBoundaryEdit(definition.id);
            return;
        }
        const ids = Object.freeze([
            ...this.#selection?.ids ?? []
        ]);
        this.#validateModificationSelection(definition, ids, drawing);
        const values = {};
        for (const field of definition.fields){
            const input = query(form, `[data-modification-field="${field.key}"]`);
            values[field.key] = field.type === 'boolean' ? input.checked : Number(input.value);
        }
        const gesture = {
            document: drawing,
            revision: drawing.revision,
            ids,
            definition,
            values: Object.freeze(values),
            selectionCenter: this.#selectionCenter(ids),
            points: []
        };
        this.#modificationGesture = gesture;
        query(this.root, '[data-modification-dialog]').close();
        if (!definition.pointKeys.length) {
            await this.#commitModification(gesture);
            return;
        }
        this.#setMessage(this.#localizedControlText(definition.pointKeys[0].label));
        this.#drawOverlay();
    }
    async #commitModification(gesture) {
        const epoch = this.#gestureEpoch;
        if (this.#modificationGesture === gesture) this.#modificationGesture = null;
        if (this.document !== gesture.document) return;
        const built = await this.#run(()=>buildKJModificationCommand(gesture.definition.id, {
                ids: gesture.ids,
                values: gesture.values,
                points: gesture.points,
                selectionCenter: gesture.selectionCenter
            }));
        if (epoch !== this.#gestureEpoch || this.document !== gesture.document || gesture.document.revision !== gesture.revision) return;
        if (!built) {
            if (gesture.definition.pointKeys.length) {
                if (gesture.points.length) gesture.points.pop();
                gesture.revision = gesture.document.revision;
                this.#modificationGesture = gesture;
            }
            this.#drawOverlay();
            return;
        }
        const request = built;
        const receipt = await this.#run(()=>this.execute(request.command, request.arguments, {
                expectedRevision: gesture.revision
            }));
        if (epoch !== this.#gestureEpoch || this.document !== gesture.document) return;
        if (!receipt) {
            if (gesture.document.revision !== gesture.revision) {
                this.setTool('select');
                return;
            }
            if (gesture.definition.pointKeys.length) {
                if (gesture.points.length) gesture.points.pop();
                gesture.revision = gesture.document.revision;
                this.#modificationGesture = gesture;
            }
            this.#drawOverlay();
            return;
        }
        const ids = entityIdsFromCommandResult(receipt.result);
        if (ids.length) await this.sdk.executeCommand('SELECT', {
            ids,
            operation: 'replace'
        }, {
            document: gesture.document
        });
        this.setTool('select');
        this.#setMessage(`${request.command} · REV ${gesture.document.revision}`);
    }
    async #addModificationPoint(world) {
        const gesture = this.#modificationGesture;
        if (!gesture || this.document !== gesture.document) {
            this.#cancelGesture();
            return;
        }
        gesture.points.push(world);
        const next = gesture.definition.pointKeys[gesture.points.length];
        if (next) {
            this.#setMessage(this.#localizedControlText(next.label));
            this.#drawOverlay();
            return;
        }
        await this.#commitModification(gesture);
    }
    async #addModificationCoordinate(value) {
        const gesture = this.#modificationGesture;
        if (!gesture || gesture.document !== this.document) {
            this.#cancelGesture();
            return;
        }
        await this.#addModificationPoint(parseDraftCoordinate(draftingCoordinate(gesture.document, value), gesture.points.at(-1)));
    }
    #beginBoundaryEdit(operation) {
        if (this.#readOnly) throw new Error(this.#t('readonly'));
        const drawing = this.document;
        if (!drawing) throw new Error('No active KJDraw document');
        const ids = [
            ...this.#selection?.ids ?? []
        ];
        this.setTool('select');
        this.#boundarySession = createBoundaryEditSession(operation, {
            document: drawing,
            boundaryIds: ids,
            locale: this.#locale === 'zh-CN' ? 'zh' : 'en',
            isDocumentCurrent: ()=>this.document === drawing && this.sdk.documents.get(drawing.id) === drawing && !this.#readOnly && !this.#abort.signal.aborted
        });
        this.#canvas.classList.add('crosshair');
        this.#syncBoundaryActions();
        this.#setMessage(this.#boundaryPrompt());
        this.#drawOverlay();
    }
    #boundaryPrompt() {
        const session = this.#boundarySession;
        if (!session) return this.#t('ready');
        return session.state.phase === 'boundaries' ? `${session.prompt} · ${this.#t('boundarySelectionHint')}` : session.prompt;
    }
    #syncBoundaryActions() {
        const host = this.root.querySelector('[data-boundary-actions]');
        if (!host) return;
        const state = this.#boundarySession?.state;
        const phase = state?.phase;
        host.hidden = !phase || phase === 'finished' || phase === 'cancelled';
        host.dataset.boundaryStage = phase ?? 'idle';
        query(host, '[data-boundary-summary]').textContent = !state ? '' : this.#locale === 'zh-CN' ? `${state.operation === 'trim' ? '修剪' : '延伸'} · ${state.boundaryIds.length} 条边界 · ${state.committedCount} 次` : `${state.operation.toUpperCase()} · ${state.boundaryIds.length} ${state.boundaryIds.length === 1 ? 'boundary' : 'boundaries'} · ${state.committedCount} ${state.committedCount === 1 ? 'edit' : 'edits'}`;
        const confirm = query(host, '[data-action="boundary-confirm"]');
        const finish = query(host, '[data-action="boundary-finish"]');
        confirm.hidden = phase !== 'boundaries';
        finish.hidden = phase === 'boundaries';
        finish.disabled = phase === 'applying';
        this.#refreshSelectionPanels();
    }
    #confirmBoundaryEdit() {
        const session = this.#boundarySession;
        if (!session || session.state.phase !== 'boundaries') return;
        session.confirmBoundaries();
        this.#cancelPointer();
        this.#syncBoundaryActions();
        this.#setMessage(this.#boundaryPrompt());
        this.#drawOverlay();
        this.root.focus({
            preventScroll: true
        });
    }
    #finishBoundaryEdit() {
        const session = this.#boundarySession;
        if (!session || session.state.phase === 'applying') return;
        session.finish();
        const message = session.prompt;
        this.setTool('select');
        this.#setMessage(message);
    }
    #clearBoundaryPreview() {
        const hadPreview = this.#boundaryPreview !== null;
        this.#boundaryPreview = null;
        if (hadPreview) this.renderer.render();
    }
    #splinePointerPoint(entity, world) {
        if (entity?.type !== 'SPLINE') return world;
        const nearest = nearestPointOnEntity2(entity, world);
        if (nearest.distance > 9 / this.renderer.camera.scale) return world;
        return [
            nearest.point[0],
            nearest.point[1]
        ];
    }
    #previewBoundaryTarget(location) {
        this.#clearBoundaryPreview();
        const session = this.#boundarySession;
        if (!session || session.state.phase !== 'targets') return;
        if (!session.isCurrent()) {
            this.setTool('select');
            this.#setMessage(this.#t('gestureCancelled'));
            return;
        }
        const hit = this.renderer.hitTest(location, 9);
        if (!hit || session.state.boundaryIds.includes(hit.entity.id)) {
            this.#setMessage(session.prompt);
            return;
        }
        try {
            const preview = session.preview(hit.entity.id, this.#splinePointerPoint(hit.entity, this.renderer.screenToWorld(location)));
            this.#boundaryPreview = preview;
            this.renderer.drawPreview(preview.pieces, this.#theme === 'dark' ? '#8fc0ff' : '#175fc8');
            this.#setMessage(session.prompt);
        } catch (error) {
            this.#setMessage(error instanceof Error ? error.message : String(error));
        }
    }
    async #boundaryPointerUp(gesture, location) {
        const session = this.#boundarySession;
        if (!session || session.state.phase !== gesture.phase) return;
        if (!session.isCurrent() || !this.#pointerBindingIsCurrent(gesture)) {
            this.setTool('select');
            this.#setMessage(this.#t('gestureCancelled'));
            return;
        }
        try {
            if (gesture.phase === 'boundaries') {
                const dragged = Math.hypot(location[0] - gesture.baseScreen[0], location[1] - gesture.baseScreen[1]) >= 3;
                const hit = dragged ? null : this.renderer.hitTest(location, 9, {
                    includeLocked: true
                });
                const found = dragged ? this.renderer.selectBox(gesture.baseScreen, location, {
                    includeLocked: true
                }) : hit ? [
                    hit.entity.id
                ] : [];
                const ids = gesture.operation === 'remove' ? session.state.boundaryIds.filter((id)=>!found.includes(id)) : [
                    ...new Set([
                        ...session.state.boundaryIds,
                        ...found
                    ])
                ];
                session.setBoundaries(ids);
                await this.execute('SELECT', {
                    ids,
                    operation: 'replace'
                }, {
                    expectedRevision: gesture.revision
                });
            } else {
                const hit = this.renderer.hitTest(location, 9);
                if (!hit) {
                    this.#setMessage(this.#t('boundaryEmpty'));
                    return;
                }
                const preview = session.preview(hit.entity.id, this.#splinePointerPoint(hit.entity, this.renderer.screenToWorld(location)));
                this.#clearBoundaryPreview();
                const applying = session.apply(preview, (request)=>this.execute(request.command, request.arguments, {
                        expectedRevision: request.expectedRevision
                    }));
                this.#syncBoundaryActions();
                this.#setMessage(session.prompt);
                await applying;
            }
            if (this.#boundarySession !== session) return;
            if (!session.isCurrent()) {
                this.setTool('select');
                this.#setMessage(this.#t('gestureCancelled'));
                return;
            }
            this.#syncBoundaryActions();
            this.#setMessage(this.#boundaryPrompt());
        } catch (error) {
            if (this.#boundarySession !== session) return;
            if (!session.isCurrent()) this.setTool('select');
            this.#handleError(error);
            this.#syncBoundaryActions();
        } finally{
            if (this.#boundarySession === session) this.#drawOverlay();
        }
    }
    #activeLayerPayload() {
        const layerId = this.document?.getTable('layers')?.currentId;
        return layerId ? {
            layerId
        } : {};
    }
    #activeTextPayload() {
        const styleId = this.document?.getTable('textStyles')?.currentId;
        return {
            ...this.#activeLayerPayload(),
            ...styleId ? {
                styleId
            } : {}
        };
    }
    #selectionCenter(ids) {
        const drawing = this.document;
        if (!drawing) return [
            0,
            0
        ];
        const entities = ids.flatMap((id)=>{
            const entity = drawing.getObject(id);
            return entity?.kind === 'entity' ? [
                entity
            ] : [];
        });
        return getKJModificationSelectionCenter(entities);
    }
    #selectionBounds(ids) {
        const drawing = this.document;
        if (!drawing) return null;
        const values = [];
        const add = (value)=>{
            if (!Array.isArray(value)) return;
            const x = Number(value[0]), y = Number(value[1]);
            if (Number.isFinite(x) && Number.isFinite(y)) values.push([
                x,
                y
            ]);
        };
        for (const id of ids){
            const entity = drawing.getObject(id);
            if (!entity || entity.kind !== 'entity') continue;
            const payload = entity.payload;
            for (const key of [
                'start',
                'end',
                'center',
                'position',
                'insertionPoint',
                'origin',
                'textPosition'
            ])add(payload[key]);
            for (const key of [
                'vertices',
                'controlPoints',
                'fitPoints',
                'definitionPoints'
            ]){
                if (Array.isArray(payload[key])) for (const vertex of payload[key])add(vertex && typeof vertex === 'object' && 'point' in vertex ? vertex.point : vertex);
            }
            if ((entity.type === 'CIRCLE' || entity.type === 'ARC') && Array.isArray(payload.center)) {
                const x = Number(payload.center[0]), y = Number(payload.center[1]), radius = Math.abs(Number(payload.radius));
                if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(radius)) {
                    values.push([
                        x - radius,
                        y - radius
                    ], [
                        x + radius,
                        y + radius
                    ]);
                }
            }
        }
        if (!values.length) return null;
        const xs = values.map((value)=>value[0]), ys = values.map((value)=>value[1]);
        return {
            minX: Math.min(...xs),
            minY: Math.min(...ys),
            maxX: Math.max(...xs),
            maxY: Math.max(...ys)
        };
    }
    #orthoEnabled() {
        return Number(this.document?.header.systemVariables.ORTHOMODE ?? 0) !== 0;
    }
    #polarEnabled() {
        return Number(this.document?.header.systemVariables.POLARMODE ?? 0) !== 0;
    }
    #polarAngle() {
        const angle = Number(this.document?.header.systemVariables.POLARANG ?? 45);
        return angle > 0 && angle <= 180 && Number.isFinite(angle) ? angle : 45;
    }
    #orthoBase() {
        if (this.#gripGesture) return [
            this.#gripGesture.grip.point[0],
            this.#gripGesture.grip.point[1]
        ];
        if (this.#selectionDrag) return this.#selectionDrag.baseWorld;
        if (this.#transformGesture?.base) return this.#transformGesture.base;
        const modificationPoint = this.#modificationGesture?.points.at(-1);
        if (modificationPoint) return modificationPoint;
        const draftPoint = this.#draftGesture?.session.points.at(-1);
        if (draftPoint) return [
            draftPoint[0],
            draftPoint[1]
        ];
        return this.#draftPoints.at(-1) ?? this.#draftStart;
    }
    #constrainPointer(world, snapped) {
        if (snapped) return snapped;
        const base = this.#orthoBase();
        if (!base) return world;
        if (this.#orthoEnabled()) return constrainOrthogonalDraftPoint(world, base);
        if (this.#polarEnabled()) return constrainPolarDraftPoint(world, base, this.#polarAngle());
        return world;
    }
    #syncOrtho() {
        const button = this.root.querySelector('[data-action="ortho"]');
        if (!button) return;
        const enabled = this.#orthoEnabled();
        button.disabled = this.#readOnly;
        button.setAttribute('aria-pressed', String(enabled));
        button.title = this.#t(enabled ? 'orthoOn' : 'orthoOff');
        button.setAttribute('aria-label', button.title);
    }
    #syncPolar() {
        const button = this.root.querySelector('[data-action="polar"]');
        if (!button) return;
        const enabled = this.#polarEnabled(), angle = this.#polarAngle();
        button.disabled = this.#readOnly;
        button.setAttribute('aria-pressed', String(enabled));
        button.dataset.angle = String(angle);
        button.title = `${this.#t(enabled ? 'polarOn' : 'polarOff')} · ${angle}° · F10`;
        button.setAttribute('aria-label', button.title);
    }
    async #toggleOrtho() {
        if (this.#readOnly || !this.document) return;
        if (this.#draftGesture || this.#transformGesture || this.#modificationGesture || this.#gripGesture || this.#selectionDrag || this.#boundarySession || this.#fenceSelection) {
            this.#setMessage(this.#t('orthoBusy'));
            return;
        }
        await this.#run(()=>this.execute('ORTHO', {
                enabled: !this.#orthoEnabled()
            }));
    }
    async #togglePolar() {
        if (this.#readOnly || !this.document) return;
        if (this.#draftGesture || this.#transformGesture || this.#modificationGesture || this.#gripGesture || this.#selectionDrag || this.#boundarySession || this.#fenceSelection) {
            this.#setMessage(this.#t('polarBusy'));
            return;
        }
        await this.#run(()=>this.execute('POLAR', {
                enabled: !this.#polarEnabled(),
                angleIncrement: this.#polarAngle()
            }));
    }
    #snapAt(world, excludeIds = []) {
        if (this.paperPreview) {
            this.#snapMode = null;
            this.#snapCandidate = null;
            return null;
        }
        const drawing = this.document;
        if (!drawing) {
            this.#snapMode = null;
            this.#snapCandidate = null;
            return null;
        }
        let settings;
        try {
            settings = getDocumentSnapSettings(drawing);
        } catch  {
            this.#snapMode = null;
            this.#snapCandidate = null;
            return null;
        }
        if (!settings.modes.length) {
            this.#snapMode = null;
            this.#snapCandidate = null;
            return null;
        }
        const referencePoint = this.#orthoBase();
        const candidate = draftingSnap(sceneCursor(world, this.renderer), {
            document: drawing,
            ...excludeIds.length ? {
                excludeEntityIds: excludeIds
            } : {},
            radius: settings.aperture / this.renderer.camera.scale,
            modes: settings.modes,
            spaceId: this.spaceId ?? drawing.spaces.modelSpaceId,
            ...referencePoint ? {
                referencePoint
            } : {}
        }, this.sdk);
        this.#snapMode = candidate?.mode ?? null;
        this.#snapCandidate = candidate ?? null;
        return candidate ? [
            candidate.point[0],
            candidate.point[1]
        ] : null;
    }
    #dimensionPointReference(candidate, role) {
        if (this.#draftGesture?.session.tool !== 'dimension' || !candidate || candidate.entityIds.length !== 1) return null;
        if (!role || role === 'placement' || role === 'angularPlacement') return null;
        const source = this.document?.getObject(candidate.entityIds[0]);
        if (!source || source.kind !== 'entity' || source.erased || source.ownerId !== (this.spaceId ?? this.document?.spaces.modelSpaceId)) return null;
        if (candidate.mode === 'endpoint') {
            if ((source.type === 'LINE' || source.type === 'ARC') && (candidate.role === 'start' || candidate.role === 'end')) {
                return {
                    entityId: source.id,
                    feature: candidate.role
                };
            }
            if (source.type === 'LWPOLYLINE' && Number.isSafeInteger(candidate.vertexIndex) && Number(candidate.vertexIndex) >= 0) {
                const vertices = source.payload.vertices;
                if (!Array.isArray(vertices) || vertices.some((vertex)=>Number(vertex && typeof vertex === 'object' && 'bulge' in vertex ? vertex.bulge : 0) !== 0)) return null;
                return {
                    entityId: source.id,
                    feature: 'vertex',
                    vertexIndex: Number(candidate.vertexIndex)
                };
            }
            return null;
        }
        if (candidate.mode === 'center' && (source.type === 'CIRCLE' || source.type === 'ARC')) return {
            entityId: source.id,
            feature: 'center'
        };
        if (source.type !== 'CIRCLE' || ![
            'quadrant',
            'nearest',
            'perpendicular',
            'tangent'
        ].includes(candidate.mode)) return null;
        const center = source.payload.center;
        if (!Array.isArray(center)) return null;
        const angle = candidate.angle ?? Math.atan2(candidate.point[1] - Number(center[1]), candidate.point[0] - Number(center[0]));
        if (!Number.isFinite(angle)) return null;
        return {
            entityId: source.id,
            feature: 'curve',
            angle
        };
    }
    #showSnap(world) {
        const marker = this.root.querySelector('[data-snap]');
        if (!marker || !world) {
            this.#hideSnap();
            return;
        }
        this.#snapWorld = world;
        const labels = {
            endpoint: 'snapEndpoint',
            midpoint: 'snapMidpoint',
            center: 'snapCenter',
            quadrant: 'snapQuadrant',
            intersection: 'snapIntersection',
            perpendicular: 'snapPerpendicular',
            tangent: 'snapTangent',
            insertion: 'snapInsertion',
            node: 'snapNode',
            nearest: 'snapNearest'
        };
        const label = this.#snapMode && labels[this.#snapMode] ? this.#t(labels[this.#snapMode]) : '';
        marker.dataset.mode = this.#snapMode ?? '';
        marker.dataset.label = label;
        if (label) marker.setAttribute('aria-label', label);
        else marker.removeAttribute('aria-label');
        const screen = this.renderer.worldToScreen(world);
        marker.style.display = 'block';
        marker.style.left = `${screen[0]}px`;
        marker.style.top = `${screen[1]}px`;
    }
    #hideSnap() {
        this.#snapWorld = null;
        this.#snapMode = null;
        this.#snapCandidate = null;
        const marker = this.root.querySelector('[data-snap]');
        if (marker) {
            marker.style.display = 'none';
            delete marker.dataset.mode;
            delete marker.dataset.label;
            marker.removeAttribute('aria-label');
        }
    }
    #pointerDown(event) {
        const owner = this.#pointerOwnerId();
        if (owner !== null) {
            if (owner !== event.pointerId) this.#ignoredPointers.add(event.pointerId);
            return;
        }
        if (event.pointerType === 'touch' && !event.isPrimary) {
            this.#ignoredPointers.add(event.pointerId);
            return;
        }
        this.#ignoredPointers.delete(event.pointerId);
        this.root.focus({
            preventScroll: true
        });
        this.#cancelledPointers.delete(event.pointerId);
        const location = point(event, this.#canvas);
        if (this.#gripGesture || this.#boxSelection || this.#selectionDrag || this.#activePointer !== null || this.#fencePointer !== null) return;
        if (event.button === 1 || this.#tool === 'pan') {
            event.preventDefault();
            this.#panStart = location;
            this.#activePointer = event.pointerId;
            this.#canvas.setPointerCapture(event.pointerId);
            this.#canvas.classList.add('dragging');
            return;
        }
        navigation.get(this.renderer).finish();
        if (event.button === 0 && this.#boundarySession) {
            const phase = this.#boundarySession.state.phase, drawing = this.document;
            if (!drawing || phase !== 'boundaries' && phase !== 'targets') return;
            this.#boundaryPointer = {
                pointerId: event.pointerId,
                document: drawing,
                revision: drawing.revision,
                view: this.#viewIdentity(),
                baseScreen: location,
                currentScreen: location,
                phase,
                operation: event.ctrlKey || event.metaKey ? 'remove' : 'add'
            };
            this.#canvas.setPointerCapture(event.pointerId);
            event.preventDefault();
            return;
        }
        if (event.button === 0 && this.#fenceSelection) {
            this.#fencePointer = event.pointerId;
            this.#canvas.setPointerCapture(event.pointerId);
            return;
        }
        if (event.button === 0 && this.#tool === 'select' && !this.#modificationGesture) {
            const drawing = this.document;
            if (!drawing) return;
            const selection = this.#selection;
            const operation = event.ctrlKey || event.metaKey ? 'remove' : event.shiftKey ? 'add' : 'replace';
            const binding = {
                pointerId: event.pointerId,
                document: drawing,
                revision: drawing.revision,
                view: this.#viewIdentity(),
                baseScreen: location
            };
            const grip = operation === 'replace' && !this.#readOnly && selection?.size === 1 ? this.renderer.hitGrip(location, 7) : null;
            const entity = grip ? drawing.getObject(grip.entityId) : null;
            if (grip && entity?.kind === 'entity') {
                this.#gripGesture = {
                    ...binding,
                    grip,
                    entity,
                    currentWorld: [
                        grip.point[0],
                        grip.point[1]
                    ]
                };
                this.#canvas.setPointerCapture(event.pointerId);
                this.#canvas.classList.add('dragging');
                this.#setMessage(this.#t('gripEditing'));
                event.preventDefault();
                return;
            }
            const hit = this.renderer.hitTest(location, 9);
            if (!hit) {
                this.#boxSelection = {
                    ...binding,
                    currentScreen: location,
                    operation
                };
                this.#canvas.setPointerCapture(event.pointerId);
                this.#hoverGrip = null;
                this.#hideSnap();
                event.preventDefault();
                return;
            }
            if (operation === 'replace' && !this.#readOnly && selection?.has(hit.entity.id)) {
                const baseWorld = this.renderer.screenToWorld(location);
                const editable = new Set(this.renderer.selectAll());
                this.#selectionDrag = {
                    ...binding,
                    ids: Object.freeze(selection.ids.filter((id)=>editable.has(id))),
                    baseWorld,
                    currentWorld: baseWorld
                };
                this.#canvas.setPointerCapture(event.pointerId);
                this.#canvas.classList.add('dragging');
                event.preventDefault();
            }
        }
    }
    #pointerMove(event) {
        if (this.#ignoredPointers.has(event.pointerId) || this.#isForeignPointer(event)) return;
        const location = point(event, this.#canvas), rawWorld = this.renderer.screenToWorld(location);
        const coordinate = this.root.querySelector('[data-coordinate]');
        if (coordinate) coordinate.textContent = `X ${rawWorld[0].toFixed(3)} · Y ${rawWorld[1].toFixed(3)}`;
        if (this.#boundarySession && !this.#panStart) {
            if (this.#boundaryPointer) this.#boundaryPointer.currentScreen = location;
            this.#cursorWorld = rawWorld;
            this.#hoverGrip = null;
            this.#previewBoundaryTarget(location);
            this.#hideSnap();
            this.#drawOverlay();
            return;
        }
        const pointerGesture = this.#gripGesture ?? this.#boxSelection ?? this.#selectionDrag;
        if (pointerGesture && !this.#pointerBindingIsCurrent(pointerGesture)) {
            this.#cancelPointer();
            this.#setMessage(this.#t('gestureCancelled'));
            this.#drawOverlay();
            return;
        }
        if (this.#boxSelection?.pointerId === event.pointerId) {
            this.#boxSelection.currentScreen = location;
            this.#setMessage(this.#t(location[0] >= this.#boxSelection.baseScreen[0] ? 'windowSelection' : 'crossingSelection'));
            this.#drawOverlay();
            return;
        }
        if (this.#gripGesture?.pointerId === event.pointerId) {
            const snapped = this.#snapAt(rawWorld, [
                this.#gripGesture.grip.entityId
            ]);
            this.#gripGesture.currentWorld = this.#constrainPointer(rawWorld, snapped);
            this.#cursorWorld = this.#gripGesture.currentWorld;
            this.#showSnap(snapped);
            this.#refreshGripPreview();
            this.#drawOverlay();
            return;
        }
        if (this.#selectionDrag?.pointerId === event.pointerId) {
            this.#selectionDrag.currentWorld = this.#constrainPointer(rawWorld, null);
            this.#cursorWorld = this.#selectionDrag.currentWorld;
            this.#hideSnap();
            this.#drawOverlay();
            return;
        }
        if (this.#panStart && this.#activePointer === event.pointerId) {
            this.renderer.panBy(location[0] - this.#panStart[0], location[1] - this.#panStart[1], {
                render: false
            });
            navigation.get(this.renderer).draw(()=>this.#refreshViewport());
            this.#panStart = location;
            this.#cursorWorld = null;
            this.#hideSnap();
            this.#refreshViewport();
            return;
        }
        const drawingTool = this.#draftGesture !== null || this.#modificationGesture !== null || [
            'text',
            'measure',
            'move',
            'copy'
        ].includes(this.#tool);
        this.#hoverGrip = this.#tool === 'select' && !this.#readOnly && this.#selection?.size === 1 ? this.renderer.hitGrip(location, 7) : null;
        this.#canvas.style.cursor = this.#hoverGrip ? 'crosshair' : '';
        const directPick = [
            'PEDIT',
            'BREAK'
        ].includes(this.#modificationGesture?.definition.command ?? '');
        const snapped = drawingTool && !directPick ? this.#snapAt(rawWorld) : null;
        this.#cursorWorld = this.#constrainPointer(rawWorld, snapped);
        if (this.#modificationGesture && [
            'BREAK',
            'TRIM'
        ].includes(this.#modificationGesture.definition.command)) {
            const source = this.document?.getObject(this.#modificationGesture.ids[0]) ?? null;
            if (source?.type === 'SPLINE') {
                try {
                    this.#cursorWorld = this.#splinePointerPoint(source, rawWorld);
                } catch  {
                    this.#cursorWorld = rawWorld;
                }
            }
        }
        if (this.#draftGesture) this.#draftInputDirection = this.#cursorWorld;
        if (coordinate) coordinate.textContent = `X ${this.#cursorWorld[0].toFixed(3)} · Y ${this.#cursorWorld[1].toFixed(3)}`;
        this.#showSnap(snapped);
        this.#drawOverlay();
    }
    async #pointerUp(event) {
        if (this.#ignoredPointers.delete(event.pointerId) || this.#isForeignPointer(event)) return;
        if (this.#cancelledPointers.delete(event.pointerId)) return;
        if (this.#boundaryPointer?.pointerId === event.pointerId) {
            const gesture = this.#boundaryPointer;
            this.#boundaryPointer = null;
            if (this.#canvas.hasPointerCapture(event.pointerId)) this.#canvas.releasePointerCapture(event.pointerId);
            await this.#boundaryPointerUp(gesture, point(event, this.#canvas));
            return;
        }
        if (this.#fencePointer === event.pointerId) {
            this.#fencePointer = null;
            if (this.#canvas.hasPointerCapture(event.pointerId)) this.#canvas.releasePointerCapture(event.pointerId);
        }
        if (this.#boxSelection?.pointerId === event.pointerId) {
            const box = this.#boxSelection, location = point(event, this.#canvas);
            this.#boxSelection = null;
            if (this.#canvas.hasPointerCapture(event.pointerId)) this.#canvas.releasePointerCapture(event.pointerId);
            if (this.#pointerBindingIsCurrent(box)) {
                const dragged = Math.hypot(location[0] - box.baseScreen[0], location[1] - box.baseScreen[1]) >= 3;
                if (dragged || box.operation === 'replace') {
                    const ids = dragged ? this.renderer.selectBox(box.baseScreen, location) : [];
                    await this.#run(()=>this.execute('SELECT', {
                            ids: [
                                ...ids
                            ],
                            operation: box.operation
                        }, {
                            expectedRevision: box.revision
                        }));
                }
                this.#setMessage(this.#selection?.size === 1 ? this.#t('gripHint') : this.#t('selectionHint'));
            } else this.#setMessage(this.#t('gestureCancelled'));
            this.#drawOverlay();
            return;
        }
        if (this.#gripGesture?.pointerId === event.pointerId) {
            const gesture = this.#gripGesture, location = point(event, this.#canvas);
            const rawWorld = this.renderer.screenToWorld(location);
            const destination = this.#constrainPointer(rawWorld, this.#snapAt(rawWorld, [
                gesture.grip.entityId
            ]));
            this.#gripGesture = null;
            if (this.#canvas.hasPointerCapture(event.pointerId)) this.#canvas.releasePointerCapture(event.pointerId);
            this.#canvas.classList.remove('dragging');
            this.#hoverGrip = null;
            this.#hideSnap();
            this.renderer.render();
            if (this.#pointerBindingIsCurrent(gesture) && !this.#readOnly) {
                if (Math.hypot(location[0] - gesture.baseScreen[0], location[1] - gesture.baseScreen[1]) >= 3) {
                    await this.#run(()=>this.execute('GRIPEDIT', {
                            id: gesture.entity.id,
                            gripId: gesture.grip.id,
                            point: [
                                destination[0],
                                destination[1],
                                gesture.grip.point[2]
                            ]
                        }, {
                            expectedRevision: gesture.revision
                        }));
                }
            } else this.#setMessage(this.#t('gestureCancelled'));
            this.#drawOverlay();
            return;
        }
        if (this.#selectionDrag?.pointerId === event.pointerId) {
            const drag = this.#selectionDrag;
            const location = point(event, this.#canvas);
            const destination = this.#constrainPointer(this.renderer.screenToWorld(location), null);
            this.#selectionDrag = null;
            if (this.#canvas.hasPointerCapture(event.pointerId)) this.#canvas.releasePointerCapture(event.pointerId);
            this.#canvas.classList.remove('dragging');
            const screenDistance = Math.hypot(location[0] - drag.baseScreen[0], location[1] - drag.baseScreen[1]);
            if (screenDistance >= 3 && this.#pointerBindingIsCurrent(drag) && drag.ids.length) {
                await this.#run(()=>this.execute('MOVE', {
                        ids: [
                            ...drag.ids
                        ],
                        dx: destination[0] - drag.baseWorld[0],
                        dy: destination[1] - drag.baseWorld[1]
                    }, {
                        expectedRevision: drag.revision
                    }));
            }
            this.#cursorWorld = destination;
            this.#drawOverlay();
            return;
        }
        if (this.#activePointer === event.pointerId) {
            this.#cancelPointer();
            return;
        }
        if (this.#boundarySession) return;
        if (event.button !== 0 || !this.document) return;
        const location = point(event, this.#canvas);
        const rawWorld = this.renderer.screenToWorld(location);
        const directPick = [
            'PEDIT',
            'BREAK'
        ].includes(this.#modificationGesture?.definition.command ?? '');
        const snapped = (this.#draftGesture !== null || this.#modificationGesture !== null || [
            'text',
            'measure',
            'move',
            'copy'
        ].includes(this.#tool)) && !directPick ? this.#snapAt(rawWorld) : null;
        const world = this.#constrainPointer(rawWorld, snapped);
        this.#cursorWorld = world;
        if (this.#fenceSelection) {
            const fence = this.#fenceSelection;
            if (fence.document !== this.document || fence.document.revision !== fence.revision) {
                this.setTool('select');
                return;
            }
            if (!fence.points.length) fence.operation = event.ctrlKey || event.metaKey ? 'remove' : event.shiftKey ? 'add' : 'replace';
            const previous = fence.points.at(-1);
            if (!previous || Math.hypot(previous[0] - rawWorld[0], previous[1] - rawWorld[1]) > 1e-12) fence.points.push(rawWorld);
            this.#setMessage(this.#t('fenceHint'));
            this.#drawOverlay();
            return;
        }
        if (this.#draftGesture) {
            const role = this.#draftGesture.session.state.nextPoint;
            await this.#addDraftPoint(world, snapped ? this.#dimensionPointReference(this.#snapCandidate, role) : null);
            return;
        }
        if (this.#modificationGesture) {
            const source = this.document?.getObject(this.#modificationGesture.ids[0]) ?? null;
            const picked = [
                'BREAK',
                'TRIM'
            ].includes(this.#modificationGesture.definition.command) ? this.#splinePointerPoint(source, source?.type === 'SPLINE' ? rawWorld : world) : world;
            await this.#addModificationPoint(picked);
            return;
        }
        if (this.#tool === 'select') {
            const hit = this.renderer.hitTest(location, 9);
            if ((event.shiftKey || event.ctrlKey || event.metaKey) && !hit) return;
            const operation = event.ctrlKey || event.metaKey ? 'remove' : event.shiftKey ? 'add' : 'replace';
            await this.#run(()=>this.execute('SELECT', {
                    ids: hit ? [
                        hit.entity.id
                    ] : [],
                    operation
                }));
            this.#setMessage(this.#selection?.size === 1 && !this.#readOnly ? this.#t('gripHint') : this.#t('selectionHint'));
            return;
        }
        if (this.#tool === 'pan') return;
        if (this.#tool === 'move' || this.#tool === 'copy') {
            const operationTool = this.#tool;
            let gesture = this.#transformGesture;
            if (!gesture) {
                const drawing = this.document;
                const ids = [
                    ...this.#selection?.ids ?? []
                ];
                if (ids.length) {
                    this.#beginTransformGesture(operationTool, ids);
                    gesture = this.#transformGesture;
                } else {
                    const hit = this.renderer.hitTest(location, 9);
                    if (!hit) {
                        this.#setMessage(this.#t('selectObjects'));
                        return;
                    }
                    await this.sdk.executeCommand('SELECT', {
                        ids: [
                            hit.entity.id
                        ],
                        operation: 'replace'
                    }, {
                        document: drawing
                    });
                    if (this.document !== drawing) return;
                    this.#beginTransformGesture(operationTool, [
                        hit.entity.id
                    ]);
                    this.#setMessage(this.#t('basePoint'));
                    this.#drawOverlay();
                    return;
                }
            }
            if (!gesture || gesture.document !== this.document) {
                this.#cancelGesture();
                this.#setMessage(this.#t('selectObjects'));
                return;
            }
            if (!gesture.base) {
                gesture.base = world;
                this.#setMessage(this.#t('destinationPoint'));
                this.#drawOverlay();
                return;
            }
            const base = gesture.base;
            this.#transformGesture = null;
            const result = await this.#run(()=>this.execute(gesture.operation, {
                    ids: [
                        ...gesture.ids
                    ],
                    dx: world[0] - base[0],
                    dy: world[1] - base[1]
                }, {
                    expectedRevision: gesture.revision
                }));
            if (result) {
                const operation = gesture.operation;
                this.setTool('select');
                this.#setMessage(`${operation} · REV ${this.document?.revision ?? 0}`);
            }
            this.#drawOverlay();
            return;
        }
        if (this.#tool === 'text') {
            if (this.#readOnly) return;
            await this.#run(()=>this.execute('CREATE', {
                    type: this.#pendingTextType,
                    payload: {
                        position: [
                            ...world,
                            0
                        ],
                        text: this.#pendingText,
                        height: Math.max(1, 16 / this.renderer.camera.scale),
                        rotation: 0,
                        ...this.#pendingTextType === 'MTEXT' ? {
                            attachmentPoint: 1
                        } : {},
                        ...this.#activeTextPayload()
                    }
                }));
            this.#setMessage(this.#t('textPrompt'));
            this.#drawOverlay();
            return;
        }
        if (this.#tool === 'polyline') {
            const previous = this.#draftPoints.at(-1);
            if (!previous || Math.hypot(previous[0] - world[0], previous[1] - world[1]) > 1e-12) this.#draftPoints.push(world);
            this.#setMessage(this.#draftPoints.length < 2 ? this.#t('nextPoint') : this.#t('finishPolyline'));
            this.#drawOverlay();
            return;
        }
        if (this.#tool === 'arc') {
            this.#draftPoints.push(world);
            if (this.#draftPoints.length === 1) this.#setMessage(this.#t('arcStart'));
            else if (this.#draftPoints.length === 2) this.#setMessage(this.#t('arcEnd'));
            else {
                const [center, start, end] = this.#draftPoints;
                this.#draftPoints = [];
                const radius = Math.hypot(start[0] - center[0], start[1] - center[1]);
                if (radius <= 1e-12) {
                    this.#handleError(new Error('ARC start point must differ from its center'));
                    this.#drawOverlay();
                    return;
                }
                await this.#run(()=>this.execute('CREATE', {
                        type: 'ARC',
                        payload: {
                            center: [
                                ...center,
                                0
                            ],
                            radius,
                            startAngle: Math.atan2(start[1] - center[1], start[0] - center[0]),
                            endAngle: Math.atan2(end[1] - center[1], end[0] - center[0]),
                            clockwise: false,
                            ...this.#activeLayerPayload()
                        }
                    }));
                this.#setMessage(this.#t('firstPoint'));
            }
            this.#drawOverlay();
            return;
        }
        if (!this.#draftStart) {
            this.#draftStart = world;
            this.#setMessage(this.#t('nextPoint'));
            this.#drawOverlay();
            return;
        }
        const start = this.#draftStart;
        this.#draftStart = null;
        if (this.#tool === 'measure') {
            const distance = Math.hypot(world[0] - start[0], world[1] - start[1]);
            this.#setMessage(`${this.#t('measured')}: ${distance.toFixed(3)}`);
            this.#drawOverlay();
            return;
        }
        if (this.#readOnly) return;
        let type = 'LINE', payload = {
            start: [
                ...start,
                0
            ],
            end: [
                ...world,
                0
            ],
            ...this.#activeLayerPayload()
        };
        if (this.#tool === 'circle') {
            type = 'CIRCLE';
            payload = {
                center: [
                    ...start,
                    0
                ],
                radius: Math.hypot(world[0] - start[0], world[1] - start[1]),
                ...this.#activeLayerPayload()
            };
        } else if (this.#tool === 'rectangle') {
            type = 'LWPOLYLINE';
            payload = {
                vertices: [
                    [
                        start[0],
                        start[1],
                        0
                    ],
                    [
                        world[0],
                        start[1],
                        0
                    ],
                    [
                        world[0],
                        world[1],
                        0
                    ],
                    [
                        start[0],
                        world[1],
                        0
                    ]
                ].map((value)=>({
                        point: value
                    })),
                closed: true,
                ...this.#activeLayerPayload()
            };
        }
        await this.#run(()=>this.execute('CREATE', {
                type,
                payload
            }));
        this.#setMessage(this.#t('firstPoint'));
        this.#drawOverlay();
    }
    async #finishPolyline() {
        if (this.#readOnly) return;
        if (this.#draftPoints.length < 2) {
            this.#setMessage(this.#t('nextPoint'));
            return;
        }
        const vertices = this.#draftPoints.map((value)=>({
                point: [
                    value[0],
                    value[1],
                    0
                ]
            }));
        this.#draftPoints = [];
        await this.#run(()=>this.execute('CREATE', {
                type: 'LWPOLYLINE',
                payload: {
                    vertices,
                    closed: false,
                    ...this.#activeLayerPayload()
                }
            }));
        this.#setMessage(this.#t('firstPoint'));
        this.#drawOverlay();
    }
    #cancelPointer() {
        if (this.#panStart) navigation.get(this.renderer).finish();
        const ids = [
            this.#activePointer,
            this.#selectionDrag?.pointerId,
            this.#boxSelection?.pointerId,
            this.#gripGesture?.pointerId,
            this.#fencePointer,
            this.#boundaryPointer?.pointerId
        ];
        const hadGripPreview = this.#gripGesture !== null;
        this.#activePointer = null;
        this.#panStart = null;
        this.#selectionDrag = null;
        this.#boxSelection = null;
        this.#gripGesture = null;
        this.#hoverGrip = null;
        this.#fencePointer = null;
        this.#boundaryPointer = null;
        this.#clearBoundaryPreview();
        for (const id of ids)if (id != null) {
            this.#cancelledPointers.add(id);
            if (this.#canvas.hasPointerCapture(id)) this.#canvas.releasePointerCapture(id);
        }
        this.#canvas.classList.remove('dragging');
        this.#canvas.style.cursor = '';
        if (hadGripPreview) this.renderer.render();
    }
    #pointerOwnerId() {
        return this.#boundaryPointer?.pointerId ?? this.#gripGesture?.pointerId ?? this.#boxSelection?.pointerId ?? this.#selectionDrag?.pointerId ?? this.#fencePointer ?? this.#activePointer;
    }
    #isForeignPointer(event) {
        const owner = this.#pointerOwnerId();
        return event.pointerType === 'touch' && !event.isPrimary || owner !== null && owner !== event.pointerId;
    }
    #viewIdentity() {
        const rect = this.#canvas.getBoundingClientRect(), camera = this.renderer.camera;
        return [
            camera.centerX,
            camera.centerY,
            camera.scale,
            rect.left,
            rect.top,
            rect.width,
            rect.height
        ].join(':');
    }
    #pointerBindingIsCurrent(binding) {
        return this.document === binding.document && this.sdk.documents.get(binding.document.id) === binding.document && binding.document.revision === binding.revision && binding.view === this.#viewIdentity();
    }
    #refreshGripPreview() {
        const gesture = this.#gripGesture;
        if (!gesture) return;
        this.renderer.render();
        try {
            const payload = editEntityGrip(gesture.entity, gesture.grip.id, [
                ...gesture.currentWorld,
                gesture.grip.point[2]
            ]);
            this.renderer.drawPreview([
                {
                    type: gesture.entity.type,
                    payload
                }
            ], this.#theme === 'dark' ? '#8fc0ff' : '#175fc8');
        } catch  {}
    }
    async #finishFence() {
        const fence = this.#fenceSelection;
        if (!fence) return;
        if (fence.points.length < 2) {
            this.#setMessage(this.#t('fenceNeedsPoints'));
            return;
        }
        if (fence.document !== this.document || fence.document.revision !== fence.revision || this.sdk.documents.get(fence.document.id) !== fence.document) {
            this.setTool('select');
            this.#setMessage(this.#t('gestureCancelled'));
            return;
        }
        const ids = this.renderer.selectFence(fence.points.map((value)=>this.renderer.worldToScreen(value)));
        this.#fenceSelection = null;
        await this.#run(()=>this.execute('SELECT', {
                ids: [
                    ...ids
                ],
                operation: fence.operation
            }, {
                expectedRevision: fence.revision
            }));
        if (this.document === fence.document) this.setTool('select');
    }
    #beginTransformGesture(tool, ids = this.#selection?.ids ?? []) {
        const drawing = this.document;
        this.#transformGesture = drawing && ids.length ? {
            document: drawing,
            revision: drawing.revision,
            ids: Object.freeze([
                ...ids
            ]),
            operation: tool === 'move' ? 'MOVE' : 'COPY',
            base: null
        } : null;
    }
    #cancelGesture() {
        this.#gestureEpoch += 1;
        const hadBoundarySession = this.#boundarySession !== null;
        this.#boundarySession?.cancel();
        this.#boundarySession = null;
        if (hadBoundarySession) this.#canvas.classList.remove('crosshair');
        this.#draftGesture?.session.cancel();
        this.#draftGesture = null;
        this.#draftInputDirection = null;
        this.#draftStart = null;
        this.#draftPoints = [];
        this.#transformGesture = null;
        this.#modificationGesture = null;
        this.#fenceSelection = null;
        const dialog = this.root.querySelector('[data-modification-dialog]');
        if (dialog?.open) dialog.close();
        const draftDialog = this.root.querySelector('[data-draft-dialog]');
        if (draftDialog?.open) draftDialog.close();
        const pageDialog = this.root.querySelector('[data-page-dialog]');
        if (pageDialog?.open) pageDialog.close();
        this.#pageBinding = null;
        const snapSettingsDialog = this.root.querySelector('[data-snap-settings-dialog]');
        if (snapSettingsDialog?.open) snapSettingsDialog.close();
        this.#snapSettingsBinding = null;
        const dimensionStyleDialog = this.root.querySelector('[data-dimension-style-dialog]');
        if (dimensionStyleDialog?.open) dimensionStyleDialog.close();
        this.#dimensionStyleBinding = null;
        const textStyleDialog = this.root.querySelector('[data-text-style-dialog]');
        if (textStyleDialog?.open) textStyleDialog.close();
        this.#textStyleBinding = null;
        this.#cancelPointer();
        this.#hideSnap();
        this.#syncDraftActions();
        this.#syncBoundaryActions();
        this.#drawOverlay();
    }
    async #eraseSelection() {
        if (this.#boundarySession) return;
        const ids = this.#selection?.ids ?? [];
        const drawing = this.document;
        if (!ids.length || this.#readOnly || !drawing) return;
        const receipt = await this.#run(()=>this.execute('ERASE', {
                ids
            }));
        if (!receipt) return;
        await this.sdk.executeCommand('SELECT', {
            ids: [],
            operation: 'clear'
        }, {
            document: drawing
        });
    }
    #drawOverlay() {
        const rect = this.#canvas.getBoundingClientRect();
        const width = Math.max(1, this.#canvas.width), height = Math.max(1, this.#canvas.height);
        if (this.#overlay.width !== width) this.#overlay.width = width;
        if (this.#overlay.height !== height) this.#overlay.height = height;
        const context = this.#overlayContext;
        const cssWidth = Math.max(1, rect.width || this.#canvas.clientWidth || width);
        const cssHeight = Math.max(1, rect.height || this.#canvas.clientHeight || height);
        context.setTransform(width / cssWidth, 0, 0, height / cssHeight, 0, 0);
        context.clearRect(0, 0, cssWidth, cssHeight);
        const cursor = this.#cursorWorld;
        const draft = this.#draftGesture;
        if (draft && draft.document === this.document) {
            const preview = draft.session.preview(cursor ?? undefined);
            if (preview) this.renderer.drawPreview([
                preview
            ], this.#theme === 'dark' ? '#8fc4ff' : '#2863df', [
                0,
                0
            ], [], context);
        }
        const modification = this.#modificationGesture;
        if (modification) {
            this.renderer.render();
            const points = [
                ...modification.points
            ];
            if (cursor && points.length < modification.definition.pointKeys.length) points.push(cursor);
            try {
                if ([
                    'PEDIT',
                    'BREAK'
                ].includes(modification.definition.command) && cursor) {
                    const request = buildKJModificationCommand(modification.definition.id, {
                        ids: modification.ids,
                        values: modification.values,
                        points,
                        selectionCenter: modification.selectionCenter
                    });
                    const target = modification.document.getObject(modification.ids[0]);
                    if (!target || target.kind !== 'entity') throw new Error('Modification target is unavailable');
                    const directPreview = modification.definition.command === 'PEDIT' ? [
                        {
                            type: target.type,
                            payload: editPolylinePayload(target, request.arguments)
                        }
                    ] : breakEntityPayloads(target, request.arguments);
                    this.renderer.drawPreview(directPreview, this.#theme === 'dark' ? '#8fc0ff' : '#175fc8');
                    this.#overlay.dataset.modificationPreviewCount = String(directPreview.length);
                    this.#overlay.dataset.modificationPreviewOmitted = '0';
                } else {
                    const preview = points.length === modification.definition.pointKeys.length ? previewKJModification(modification.definition.id, {
                        ids: modification.ids,
                        values: modification.values,
                        points,
                        selectionCenter: modification.selectionCenter
                    }, modification.ids.flatMap((id)=>{
                        const entity = modification.document.getObject(id);
                        if (!entity) return [];
                        const layer = modification.document.getObject(String(entity.payload.layerId ?? ''));
                        return layer ? [
                            entity,
                            layer
                        ] : [
                            entity
                        ];
                    })) : null;
                    if (preview) {
                        if (preview.before.length) this.renderer.drawPreview(preview.before, '#ff7077');
                        if (preview.after.length) this.renderer.drawPreview(preview.after, this.#theme === 'dark' ? '#8fc4ff' : '#2863df');
                        this.#overlay.dataset.modificationPreviewCount = String(preview.after.length);
                        this.#overlay.dataset.modificationPreviewOmitted = String(preview.omittedCount);
                    } else {
                        this.#overlay.dataset.modificationPreviewCount = '0';
                        this.#overlay.dataset.modificationPreviewOmitted = '0';
                    }
                }
            } catch  {
                this.#overlay.dataset.modificationPreviewCount = '0';
                this.#overlay.dataset.modificationPreviewOmitted = '0';
            }
        } else {
            delete this.#overlay.dataset.modificationPreviewCount;
            delete this.#overlay.dataset.modificationPreviewOmitted;
        }
        const screen = (value)=>this.renderer.worldToScreen(value);
        context.save();
        context.strokeStyle = this.#theme === 'dark' ? '#a4ef55' : '#1769e0';
        context.fillStyle = context.strokeStyle;
        context.lineWidth = 1.5;
        context.setLineDash([
            6,
            4
        ]);
        const grips = this.#tool === 'select' && !this.#readOnly && !this.#modificationGesture && !this.#boundarySession && (this.#selection?.size === 1 || this.#gripGesture) && !this.#boxSelection && !this.#selectionDrag ? this.renderer.getGrips(this.#gripGesture ? [
            this.#gripGesture.entity.id
        ] : undefined) : [];
        this.#overlay.dataset.gripCount = String(grips.length);
        this.#overlay.dataset.boundaryPreviewCount = String(this.#boundaryPreview?.pieces.length ?? 0);
        context.setLineDash([]);
        for (const grip of grips){
            const active = this.#gripGesture?.grip.id === grip.id && this.#gripGesture.grip.entityId === grip.entityId;
            const hover = this.#hoverGrip?.id === grip.id && this.#hoverGrip.entityId === grip.entityId;
            const position = screen(active ? this.#gripGesture.currentWorld : [
                grip.point[0],
                grip.point[1]
            ]);
            context.fillStyle = active || hover ? '#ffb547' : '#3985ed';
            context.strokeStyle = this.#theme === 'dark' ? '#c6ddff' : '#123b76';
            context.lineWidth = 1;
            context.fillRect(position[0] - 4, position[1] - 4, 8, 8);
            context.strokeRect(position[0] - 4, position[1] - 4, 8, 8);
        }
        const selectionBox = this.#boxSelection ?? (this.#boundaryPointer?.phase === 'boundaries' ? this.#boundaryPointer : null);
        if (selectionBox) {
            const { baseScreen: first, currentScreen: last } = selectionBox;
            const crossing = last[0] < first[0];
            this.#overlay.dataset.selectionMode = crossing ? 'crossing' : 'window';
            context.strokeStyle = crossing ? '#43c58b' : '#559bff';
            context.fillStyle = crossing ? 'rgba(67,197,139,0.14)' : 'rgba(85,155,255,0.14)';
            context.lineWidth = 1;
            context.setLineDash(crossing ? [
                6,
                4
            ] : []);
            const x = Math.min(first[0], last[0]), y = Math.min(first[1], last[1]), width = Math.abs(last[0] - first[0]), height = Math.abs(last[1] - first[1]);
            context.fillRect(x, y, width, height);
            context.strokeRect(x, y, width, height);
            context.restore();
            return;
        }
        delete this.#overlay.dataset.selectionMode;
        context.strokeStyle = this.#theme === 'dark' ? '#a4ef55' : '#1769e0';
        context.fillStyle = context.strokeStyle;
        context.lineWidth = 1.5;
        context.setLineDash([
            6,
            4
        ]);
        if (this.#gripGesture) {
            const start = screen([
                this.#gripGesture.grip.point[0],
                this.#gripGesture.grip.point[1]
            ]), end = screen(this.#gripGesture.currentWorld);
            context.beginPath();
            context.moveTo(start[0], start[1]);
            context.lineTo(end[0], end[1]);
            context.stroke();
            context.restore();
            return;
        }
        const transformBase = this.#selectionDrag?.baseWorld ?? this.#transformGesture?.base ?? null;
        const transformCursor = this.#selectionDrag?.currentWorld ?? cursor;
        if (this.#fenceSelection) {
            const points = cursor ? [
                ...this.#fenceSelection.points,
                cursor
            ] : this.#fenceSelection.points;
            context.strokeStyle = '#43c58b';
            context.beginPath();
            points.forEach((value, index)=>{
                const p = screen(value);
                if (index === 0) context.moveTo(p[0], p[1]);
                else context.lineTo(p[0], p[1]);
            });
            context.stroke();
            context.setLineDash([]);
            for (const value of this.#fenceSelection.points){
                const p = screen(value);
                context.strokeRect(p[0] - 3, p[1] - 3, 6, 6);
            }
        } else if (transformBase && transformCursor) {
            const start = screen(transformBase), end = screen(transformCursor);
            const dx = transformCursor[0] - transformBase[0], dy = transformCursor[1] - transformBase[1];
            context.beginPath();
            context.moveTo(start[0], start[1]);
            context.lineTo(end[0], end[1]);
            context.stroke();
            context.setLineDash([]);
            context.beginPath();
            context.arc(end[0], end[1], 3, 0, Math.PI * 2);
            context.fill();
            const bounds = this.#selectionBounds(this.#selectionDrag?.ids ?? this.#transformGesture?.ids ?? []);
            if (bounds) {
                const first = screen([
                    bounds.minX + dx,
                    bounds.maxY + dy
                ]), second = screen([
                    bounds.maxX + dx,
                    bounds.minY + dy
                ]);
                const x = Math.min(first[0], second[0]), y = Math.min(first[1], second[1]);
                const width = Math.abs(second[0] - first[0]), height = Math.abs(second[1] - first[1]);
                context.globalAlpha = 0.82;
                context.strokeRect(x - 3, y - 3, Math.max(6, width + 6), Math.max(6, height + 6));
                context.globalAlpha = 1;
            }
            context.font = '12px ui-monospace, SFMono-Regular, Consolas, monospace';
            context.fillText(`Δ ${dx.toFixed(3)}, ${dy.toFixed(3)}`, end[0] + 8, end[1] - 8);
            context.setLineDash([
                6,
                4
            ]);
        } else if (this.#draftGesture?.session.points.length) {
            const points = cursor ? [
                ...this.#draftGesture.session.points,
                cursor
            ] : this.#draftGesture.session.points;
            context.beginPath();
            points.forEach((value, index)=>{
                const projected = screen(value);
                if (index === 0) context.moveTo(projected[0], projected[1]);
                else context.lineTo(projected[0], projected[1]);
            });
            context.stroke();
            for (const value of this.#draftGesture.session.points){
                const projected = screen(value);
                context.strokeRect(projected[0] - 3, projected[1] - 3, 6, 6);
            }
        } else if (this.#modificationGesture?.points.length) {
            const points = cursor ? [
                ...this.#modificationGesture.points,
                cursor
            ] : this.#modificationGesture.points;
            context.beginPath();
            points.forEach((value, index)=>{
                const projected = screen(value);
                if (index === 0) context.moveTo(projected[0], projected[1]);
                else context.lineTo(projected[0], projected[1]);
            });
            context.stroke();
            for (const value of this.#modificationGesture.points){
                const projected = screen(value);
                context.strokeRect(projected[0] - 3, projected[1] - 3, 6, 6);
            }
        } else if (this.#tool === 'polyline' && this.#draftPoints.length) {
            const points = cursor ? [
                ...this.#draftPoints,
                cursor
            ] : this.#draftPoints;
            context.beginPath();
            points.forEach((value, index)=>{
                const projected = screen(value);
                if (index === 0) context.moveTo(projected[0], projected[1]);
                else context.lineTo(projected[0], projected[1]);
            });
            context.stroke();
        } else if (this.#tool === 'arc' && this.#draftPoints.length && cursor) {
            const center = this.#draftPoints[0], centerScreen = screen(center);
            if (this.#draftPoints.length === 1) {
                const end = screen(cursor);
                context.beginPath();
                context.moveTo(centerScreen[0], centerScreen[1]);
                context.lineTo(end[0], end[1]);
                context.stroke();
            } else {
                const start = this.#draftPoints[1];
                const radius = Math.hypot(start[0] - center[0], start[1] - center[1]);
                const startAngle = Math.atan2(start[1] - center[1], start[0] - center[0]);
                const endAngle = Math.atan2(cursor[1] - center[1], cursor[0] - center[0]);
                context.beginPath();
                context.arc(centerScreen[0], centerScreen[1], radius * this.renderer.camera.scale, -startAngle, -endAngle, true);
                context.stroke();
            }
        } else if (this.#draftStart && cursor) {
            const start = screen(this.#draftStart), end = screen(cursor);
            if (this.#tool === 'circle') {
                context.beginPath();
                context.arc(start[0], start[1], Math.hypot(end[0] - start[0], end[1] - start[1]), 0, Math.PI * 2);
                context.stroke();
            } else if (this.#tool === 'rectangle') {
                context.strokeRect(start[0], start[1], end[0] - start[0], end[1] - start[1]);
            } else {
                context.beginPath();
                context.moveTo(start[0], start[1]);
                context.lineTo(end[0], end[1]);
                context.stroke();
            }
        } else if (this.#tool === 'text' && cursor) {
            const insertion = screen(cursor);
            context.setLineDash([]);
            context.font = '13px ui-monospace, SFMono-Regular, Consolas, monospace';
            context.fillText(this.#pendingText, insertion[0] + 5, insertion[1] - 5);
            context.beginPath();
            context.moveTo(insertion[0] - 4, insertion[1]);
            context.lineTo(insertion[0] + 4, insertion[1]);
            context.moveTo(insertion[0], insertion[1] - 4);
            context.lineTo(insertion[0], insertion[1] + 4);
            context.stroke();
        }
        context.setLineDash([]);
        for (const value of this.#draftPoints){
            const projected = screen(value);
            context.strokeRect(projected[0] - 3, projected[1] - 3, 6, 6);
        }
        context.restore();
    }
    #refreshViewport() {
        this.#refreshHatchWarning();
        const zoom = this.root.querySelector('[data-zoom]');
        if (zoom) zoom.textContent = `${Math.round(this.renderer.camera.scale * 100)}%`;
        if (this.#snapWorld) this.#showSnap(this.#snapWorld);
        this.#drawOverlay();
    }
    #refreshSelectionPanels() {
        const selection = this.#selection;
        const output = this.root.querySelector('[data-selection]');
        if (output) output.textContent = `${selection?.size ?? 0} ${this.#t('selected')}`;
        const erase = this.root.querySelector('[data-action="erase"]');
        if (erase) erase.disabled = this.#readOnly === true || this.#boundarySession !== null || !selection?.size;
        this.#refreshInspector();
    }
    #refreshDocumentPanels() {
        const drawing = this.document;
        if (!drawing) return;
        this.#syncDrawingLayouts();
        this.#syncEditability();
        const name = this.root.querySelector('[data-document-name]');
        if (name) name.textContent = this.#options.title ?? String(drawing.metadata.title ?? drawing.id);
        const count = drawing.listEntities().length;
        this.#snapPreparation?.abort();
        this.#snapPreparation = null;
        if (count >= 4096 && !this.paperPreview) {
            const controller = this.#snapPreparation = new AbortController();
            const spaceId = this.spaceId ?? drawing.spaces.modelSpaceId;
            requestAnimationFrame(()=>{
                if (controller.signal.aborted || this.renderer.canSnapScene(drawing, spaceId)) return;
                try {
                    if (!getDocumentSnapSettings(drawing).modes.length) return;
                } catch  {
                    return;
                }
                void prepareSnapIndex(drawing, {
                    spaceId,
                    signal: controller.signal
                }).catch(()=>{});
            });
        }
        const set = (selector, value)=>{
            const element = this.root.querySelector(selector);
            if (element) element.textContent = value;
        };
        set('[data-count]', `${count.toLocaleString()} ${count === 1 && this.#locale === 'en' ? 'entity' : this.#t('entities')}`);
        set('[data-revision]', `REV ${drawing.revision}`);
        const undo = this.root.querySelector('[data-action="undo"]'), redo = this.root.querySelector('[data-action="redo"]');
        if (undo) undo.disabled = this.#readOnly === true || !drawing.history.canUndo;
        if (redo) redo.disabled = this.#readOnly === true || !drawing.history.canRedo;
        this.#syncOrtho();
        this.#syncPolar();
        this.#refreshLayers();
        this.#refreshSelectionPanels();
        this.#refreshViewport();
    }
    #refreshLayers() {
        const host = this.root.querySelector('[data-layers]'), drawing = this.document;
        if (!host || !drawing) return;
        host.replaceChildren();
        const toolbar = document.createElement('div');
        toolbar.className = 'layer-toolbar';
        const create = document.createElement('button');
        create.type = 'button';
        create.dataset.action = 'new-layer';
        create.textContent = `+ ${this.#t('newLayer')}`;
        create.disabled = this.#readOnly === true;
        create.addEventListener('click', ()=>this.#openLayerEditor(), {
            signal: this.#abort.signal
        });
        toolbar.append(create);
        host.append(toolbar);
        const counts = new Map();
        for (const entity of drawing.listEntities())counts.set(String(entity.payload.layerId ?? ''), (counts.get(String(entity.payload.layerId ?? '')) ?? 0) + 1);
        for (const layer of drawing.getTable('layers')?.records ?? []){
            const row = document.createElement('div');
            row.className = 'layer';
            row.dataset.layerId = layer.id;
            const current = document.createElement('button');
            current.type = 'button';
            current.className = 'layer-state layer-current';
            current.dataset.layerCurrent = layer.id;
            const isCurrent = drawing.getTable('layers')?.currentId === layer.id;
            current.textContent = isCurrent ? '●' : '○';
            current.disabled = this.#readOnly === true || isCurrent;
            current.title = `${this.#t(isCurrent ? 'currentLayer' : 'setCurrentLayer')}: ${layer.name ?? '0'}`;
            current.setAttribute('aria-label', current.title);
            current.setAttribute('aria-pressed', String(isCurrent));
            current.addEventListener('click', ()=>void this.#run(()=>this.execute('LAYERCURRENT', {
                        id: layer.id
                    })), {
                signal: this.#abort.signal
            });
            const label = document.createElement('label');
            label.className = 'layer-name';
            const input = document.createElement('input');
            input.type = 'checkbox';
            input.checked = layer.payload.visible !== false;
            input.disabled = this.#readOnly === true;
            input.title = `${this.#t(input.checked ? 'hideLayer' : 'showLayer')}: ${layer.name ?? '0'}`;
            input.setAttribute('aria-label', input.title);
            input.addEventListener('change', ()=>void this.#run(()=>this.execute('LAYERUPDATE', {
                        id: layer.id,
                        patch: {
                            visible: input.checked
                        }
                    })), {
                signal: this.#abort.signal
            });
            const swatch = document.createElement('i');
            swatch.className = 'layer-swatch';
            swatch.style.background = layer.payload.trueColor == null ? aciColor(layer.payload.color ?? 7, this.#options.theme) : `#${Number(layer.payload.trueColor).toString(16).padStart(6, '0')}`;
            const name = document.createElement('span');
            name.textContent = layer.name ?? '0';
            name.title = name.textContent;
            const count = document.createElement('small');
            count.textContent = String(counts.get(layer.id) ?? 0);
            label.append(input, swatch, name);
            const controls = [
                'locked',
                'frozen'
            ].map((property)=>{
                const active = layer.payload[property] === true;
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'layer-state';
                button.dataset.layerProperty = property;
                button.disabled = this.#readOnly === true;
                button.title = `${this.#t(property === 'locked' ? active ? 'unlockLayer' : 'lockLayer' : active ? 'thawLayer' : 'freezeLayer')}: ${layer.name ?? '0'}`;
                button.setAttribute('aria-label', button.title);
                button.setAttribute('aria-pressed', String(active));
                button.innerHTML = property === 'locked' ? kjdrawIcon(active ? 'lock' : 'unlock') : active ? '<svg class="kj-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2v20M3.34 7l17.32 10M3.34 17 20.66 7M9 4l3 3 3-3M9 20l3-3 3 3M3.5 10.5l4-1-1-4M17.5 18.5l-1-4 4-1M6.5 18.5l1-4-4-1M20.5 10.5l-4-1 1-4"/></svg>' : kjdrawIcon('sun');
                button.addEventListener('click', ()=>void this.#run(()=>this.execute('LAYERUPDATE', {
                            id: layer.id,
                            patch: {
                                [property]: !active
                            }
                        })), {
                    signal: this.#abort.signal
                });
                return button;
            });
            const edit = document.createElement('button');
            edit.type = 'button';
            edit.className = 'layer-state';
            edit.dataset.layerEdit = layer.id;
            edit.textContent = '⋯';
            edit.disabled = this.#readOnly === true;
            edit.title = `${this.#t('editLayer')}: ${layer.name ?? '0'}`;
            edit.setAttribute('aria-label', edit.title);
            edit.addEventListener('click', ()=>this.#openLayerEditor(layer), {
                signal: this.#abort.signal
            });
            row.append(current, label, ...controls, edit, count);
            host.append(row);
        }
    }
    async #openComponentLibrary() {
        const drawing = this.document;
        if (!drawing || this.#readOnly) return;
        const revision = drawing.revision;
        const dialog = document.createElement('dialog');
        dialog.className = 'modify-dialog component-dialog';
        dialog.dataset.componentDialog = '';
        dialog.innerHTML = '<form method="dialog" class="modify-form"><header class="modify-head"><h2>' + this.#t('componentLibrary') + '</h2><p>' + this.#t('componentLibraryDescription') + '</p></header><div class="modify-body"><div class="modify-fields"><label class="field"><span>' + this.#t('componentSearch') + '</span><input type="search" data-component-query></label><label class="field"><span>' + this.#t('componentCategory') + '</span><select data-component-category><option value="">' + this.#t('componentAll') + '</option><option value="mechanical">' + this.#t('componentMechanical') + '</option><option value="architecture">' + this.#t('componentArchitecture') + '</option><option value="electrical">' + this.#t('componentElectrical') + '</option></select></label></div><button type="button" data-component-search>' + this.#t('componentSearch') + '</button><label class="field"><span>' + this.#t('componentResults') + '</span><select data-component-results size="3"></select></label><p class="modify-order" data-component-description></p><p class="modify-order" data-component-license></p><fieldset><legend>' + this.#t('componentParameters') + '</legend><div class="modify-fields" data-component-parameters></div></fieldset><div class="modify-fields"><label class="field"><span>' + this.#t('componentPosition') + '</span><input data-component-position value="0, 0" required></label><label class="field"><span>' + this.#t('componentScale') + '</span><input data-component-scale type="number" min="0.000001" max="1000000" step="any" value="1" required></label><label class="field"><span>' + this.#t('componentRotation') + '</span><input data-component-rotation type="number" min="-360" max="360" step="any" value="0" required></label></div><div><button type="button" data-component-previous>' + this.#t('previous') + '</button><button type="button" data-component-next>' + this.#t('next') + '</button></div><p role="alert" data-component-error></p></div><footer class="modify-actions"><button type="button" data-component-cancel>' + this.#t('cancel') + '</button><button type="button" class="confirm" data-component-insert>' + this.#t('componentInsert') + '</button></footer></form>';
        this.root.append(dialog);
        const queryInput = query(dialog, '[data-component-query]'), category = query(dialog, '[data-component-category]');
        const results = query(dialog, '[data-component-results]'), description = query(dialog, '[data-component-description]');
        const license = query(dialog, '[data-component-license]'), parameterHost = query(dialog, '[data-component-parameters]');
        const previous = query(dialog, '[data-component-previous]'), next = query(dialog, '[data-component-next]');
        let page = null, cursor = null, cursors = [];
        const item = ()=>page?.items.find((candidate)=>candidate.id === results.value) ?? null;
        const syncItem = ()=>{
            const selected = item();
            parameterHost.replaceChildren();
            if (!selected) {
                description.textContent = '';
                license.textContent = '';
                return;
            }
            const zh = this.#locale === 'zh-CN';
            description.textContent = (zh ? selected.description.zh : selected.description.en) + ` · ${selected.id}@${selected.version}`;
            license.textContent = `${this.#t('componentLicense')}: ${selected.license.spdx} · ${selected.license.source} · ${selected.license.sourceUrl}`;
            for (const parameter of selected.parameters){
                const field = document.createElement('label');
                field.className = 'field';
                const label = document.createElement('span');
                label.textContent = `${zh ? parameter.label.zh : parameter.label.en} (${parameter.unit})`;
                const input = document.createElement('input');
                input.type = 'number';
                input.step = parameter.integer ? '1' : 'any';
                input.min = String(parameter.minimum);
                input.max = String(parameter.maximum);
                input.value = String(parameter.default);
                input.dataset.componentParameter = parameter.name;
                field.append(label, input);
                parameterHost.append(field);
            }
        };
        const load = async (targetCursor, remember = true)=>{
            const result = await this.sdk.executeCommand('COMPONENTSEARCH', {
                query: queryInput.value,
                category: category.value,
                locale: this.#locale,
                limit: 3,
                ...targetCursor === null ? {} : {
                    cursor: targetCursor
                }
            }, {
                document: drawing
            });
            page = result;
            cursor = targetCursor;
            if (remember && cursors.at(-1) !== targetCursor) cursors.push(targetCursor);
            results.replaceChildren(...result.items.map((entry)=>{
                const option = document.createElement('option');
                option.value = entry.id;
                option.textContent = `${this.#locale === 'zh-CN' ? entry.title.zh : entry.title.en} · ${entry.license.spdx}`;
                return option;
            }));
            if (result.items.length) results.value = result.items[0].id;
            previous.disabled = cursors.length < 2;
            next.disabled = result.nextCursor === null;
            syncItem();
        };
        const close = ()=>{
            if (dialog.open) dialog.close();
            else dialog.remove();
        };
        dialog.addEventListener('close', ()=>dialog.remove(), {
            once: true
        });
        query(dialog, '[data-component-cancel]').addEventListener('click', close);
        results.addEventListener('change', syncItem);
        query(dialog, '[data-component-search]').addEventListener('click', ()=>void this.#run(async ()=>{
                cursors = [];
                await load(null);
            }));
        next.addEventListener('click', ()=>void this.#run(async ()=>{
                if (page?.nextCursor) await load(page.nextCursor);
            }));
        previous.addEventListener('click', ()=>void this.#run(async ()=>{
                if (cursors.length > 1) {
                    cursors.pop();
                    await load(cursors.at(-1) ?? null, false);
                }
            }));
        query(dialog, '[data-component-insert]').addEventListener('click', ()=>void this.#run(async ()=>{
                const selected = item();
                if (!selected) throw new Error(this.#t('componentResults'));
                const coordinates = query(dialog, '[data-component-position]').value.split(/[ ,]+/).filter(Boolean).map(Number);
                if (coordinates.length !== 2 || coordinates.some((value)=>!Number.isFinite(value))) throw new Error(this.#t('componentPosition'));
                const parameters = Object.fromEntries([
                    ...parameterHost.querySelectorAll('[data-component-parameter]')
                ].map((input)=>[
                        input.dataset.componentParameter,
                        Number(input.value)
                    ]));
                await this.execute('COMPONENTINSERT', {
                    componentId: selected.id,
                    version: selected.version,
                    units: drawing.header.units,
                    parameters,
                    position: coordinates,
                    scale: Number(query(dialog, '[data-component-scale]').value),
                    rotation: Number(query(dialog, '[data-component-rotation]').value) * Math.PI / 180
                }, {
                    expectedRevision: revision
                });
                close();
            }));
        dialog.showModal();
        await this.#run(()=>load(null));
    }
    #openBlockCreator() {
        const drawing = this.document, ids = [
            ...this.#selection?.ids ?? []
        ];
        if (!drawing || this.#readOnly) return;
        if (!ids.length) {
            this.#setMessage(this.#t('selectObjects'));
            return;
        }
        const revision = drawing.revision;
        const dialog = document.createElement('dialog');
        dialog.className = 'modify-dialog block-create-dialog';
        dialog.dataset.blockCreateDialog = '';
        dialog.innerHTML = '<form method="dialog" class="modify-form"><header class="modify-head"><h2>' + this.#t('blockCreate') + '</h2><p>' + this.#t('blockCreateDescription') + '</p></header><div class="modify-body"><label class="field"><span>' + this.#t('blockName') + '</span><input data-block-name required maxlength="128"></label><label class="field"><span>' + this.#t('blockBasePoint') + '</span><input data-block-base value="0, 0" required></label><label class="field"><span>' + this.#t('blockAttributes') + '</span><textarea data-block-attributes></textarea></label><p role="alert" data-block-error></p></div><footer class="modify-actions"><button type="button" data-block-cancel>' + this.#t('cancel') + '</button><button type="button" class="confirm" data-block-apply>' + this.#t('blockCreate') + '</button></footer></form>';
        this.root.append(dialog);
        const close = ()=>{
            if (dialog.open) dialog.close();
            else dialog.remove();
        };
        dialog.addEventListener('close', ()=>dialog.remove(), {
            once: true
        });
        query(dialog, '[data-block-cancel]').addEventListener('click', close);
        query(dialog, '[data-block-apply]').addEventListener('click', ()=>void this.#run(async ()=>{
                const coordinates = query(dialog, '[data-block-base]').value.split(/[ ,]+/).filter(Boolean).map(Number);
                if (coordinates.length !== 2 || coordinates.some((value)=>!Number.isFinite(value))) throw new Error(this.#t('blockBasePoint'));
                const attributeDefinitions = query(dialog, '[data-block-attributes]').value.split(/\r?\n/).map((value)=>value.trim()).filter(Boolean).map((value, index)=>{
                    const separator = value.indexOf('='), tag = (separator < 0 ? value : value.slice(0, separator)).trim(), defaultValue = separator < 0 ? '' : value.slice(separator + 1);
                    return {
                        tag,
                        defaultValue,
                        position: [
                            0,
                            -(index + 1) * 4,
                            0
                        ]
                    };
                });
                const receipt = await this.execute('BLOCKCREATE', {
                    name: query(dialog, '[data-block-name]').value,
                    ids,
                    basePoint: coordinates,
                    attributeDefinitions
                }, {
                    expectedRevision: revision
                });
                const result = receipt.result;
                if (result.insert) this.#selection?.replace([
                    result.insert.id
                ]);
                close();
            }));
        dialog.showModal();
        query(dialog, '[data-block-name]').focus();
    }
    #openHatchEditor(entity, sourceIds = []) {
        const drawing = this.document;
        if (!drawing || entity.type !== 'HATCH' || this.#readOnly) return;
        const revision = drawing.revision;
        const loops = entity.payload.boundaryLoops ?? [];
        const innerIndexes = loops.map((loop, index)=>loop.external === false ? index : -1).filter((index)=>index >= 0);
        const dialog = document.createElement('dialog');
        dialog.className = 'modify-dialog hatch-dialog';
        dialog.dataset.hatchEditDialog = '';
        const sources = sourceIds.map((id)=>drawing.getObject(id)).filter((value)=>value?.kind === 'entity' && !value.erased);
        const review = sources.length ? '<p class="modify-order" data-hatch-source-review><strong>' + this.#t('hatchSourceReview') + ':</strong> ' + sources.map((value)=>value.type + ' · ' + value.handle).join(' · ') + '</p>' : '';
        dialog.innerHTML = '<form method="dialog" class="modify-form"><header class="modify-head"><h2>' + this.#t('hatchEdit') + '</h2><p>' + this.#t('hatchEditDescription') + '</p></header><div class="modify-body">' + review + '<label class="field"><span>' + this.#t('hatchOperation') + '</span><select data-hatch-operation></select></label><label class="field" data-hatch-island-field><span>' + this.#t('hatchIsland') + '</span><select data-hatch-island></select></label><label class="field" data-hatch-vertices-field><span>' + this.#t('hatchVertices') + '</span><textarea data-hatch-vertices></textarea></label><div class="modify-fields"><label class="field"><span>' + this.#t('hatchPatternScale') + '</span><input data-hatch-scale type="number" min="0.000000001" step="any" required></label><label class="field"><span>' + this.#t('hatchPatternAngle') + '</span><input data-hatch-angle type="number" step="any" required></label></div><p role="alert" data-hatch-error></p></div><footer class="modify-actions"><button type="button" data-hatch-cancel>' + this.#t('cancel') + '</button><button type="button" class="confirm" data-hatch-apply>' + this.#t('hatchApply') + '</button></footer></form>';
        this.root.append(dialog);
        const operation = query(dialog, '[data-hatch-operation]');
        for (const [value, label, disabled] of [
            [
                'update-pattern',
                this.#t('hatchUpdatePattern'),
                false
            ],
            [
                'add-island',
                this.#t('hatchAddIsland'),
                false
            ],
            [
                'replace-island',
                this.#t('hatchReplaceIsland'),
                innerIndexes.length === 0
            ],
            [
                'add-selected',
                this.#t('hatchAddSelected'),
                sources.length === 0
            ],
            [
                'replace-selected',
                this.#t('hatchReplaceSelected'),
                sources.length === 0 || innerIndexes.length === 0
            ],
            [
                'remove-island',
                this.#t('hatchRemoveIsland'),
                innerIndexes.length === 0
            ]
        ]){
            const option = document.createElement('option');
            option.value = value;
            option.textContent = label;
            option.disabled = disabled;
            operation.append(option);
        }
        const island = query(dialog, '[data-hatch-island]');
        if (innerIndexes.length) for (const index of innerIndexes){
            const option = document.createElement('option');
            option.value = String(index);
            option.textContent = String(index);
            island.append(option);
        }
        else {
            const option = document.createElement('option');
            option.textContent = this.#t('hatchNoIslands');
            option.disabled = true;
            island.append(option);
        }
        const vertices = query(dialog, '[data-hatch-vertices]');
        const vertexText = (index)=>{
            const source = loops[index]?.vertices;
            if (!Array.isArray(source)) return '';
            return source.map((value)=>{
                const candidate = value;
                const point = Array.isArray(value) ? value : candidate?.point;
                return Array.isArray(point) ? String(Number(point[0])) + ',' + String(Number(point[1])) : '';
            }).filter(Boolean).join('; ');
        };
        const sync = ()=>{
            const needsIsland = operation.value === 'replace-island' || operation.value === 'replace-selected' || operation.value === 'remove-island';
            const needsVertices = operation.value === 'add-island' || operation.value === 'replace-island';
            query(dialog, '[data-hatch-island-field]').hidden = !needsIsland;
            query(dialog, '[data-hatch-vertices-field]').hidden = !needsVertices;
            if (operation.value === 'replace-island') vertices.value = vertexText(Number(island.value));
            else if (operation.value === 'add-island') vertices.value = '';
        };
        query(dialog, '[data-hatch-scale]').value = String(Number(entity.payload.patternScale ?? 1));
        query(dialog, '[data-hatch-angle]').value = String(Number(entity.payload.patternAngle ?? 0) * 180 / Math.PI);
        const close = ()=>{
            if (dialog.open) dialog.close();
            else dialog.remove();
        };
        operation.addEventListener('change', sync);
        island.addEventListener('change', ()=>{
            if (operation.value === 'replace-island') vertices.value = vertexText(Number(island.value));
        });
        query(dialog, '[data-hatch-cancel]').addEventListener('click', close);
        dialog.addEventListener('close', ()=>dialog.remove(), {
            once: true
        });
        query(dialog, '[data-hatch-apply]').addEventListener('click', ()=>void this.#run(async ()=>{
                const parseVertices = ()=>vertices.value.split(/[;\n]+/).map((value)=>value.trim()).filter(Boolean).map((value, index)=>{
                        const values = value.split(/[ ,]+/).filter(Boolean).map(Number);
                        if (values.length !== 2 || values.some((item)=>!Number.isFinite(item))) throw new Error('HATCHEDIT: island vertex ' + index + ' must contain finite x,y coordinates');
                        return values;
                    });
                const exactSource = operation.value === 'add-selected' || operation.value === 'replace-selected';
                const command = {
                    id: entity.id,
                    operation: operation.value.replace('-selected', '-island'),
                    patternScale: Number(query(dialog, '[data-hatch-scale]').value),
                    patternAngle: Number(query(dialog, '[data-hatch-angle]').value) * Math.PI / 180
                };
                if (operation.value === 'replace-island' || operation.value === 'replace-selected' || operation.value === 'remove-island') command.loopIndex = Number(island.value);
                if (operation.value === 'add-island' || operation.value === 'replace-island') command.vertices = parseVertices();
                if (exactSource) command.sourceIds = sources.map((value)=>value.id);
                await this.execute('HATCHEDIT', command, {
                    expectedRevision: revision
                });
                close();
            }));
        if (sources.length) operation.value = 'add-selected';
        sync();
        dialog.showModal();
    }
    #openLayerEditor(layer) {
        const drawing = this.document;
        if (!drawing || this.#readOnly) return;
        const dialog = document.createElement('dialog');
        dialog.className = 'modify-dialog';
        dialog.dataset.layerDialog = layer?.id ?? 'new';
        const form = document.createElement('form');
        form.className = 'modify-form';
        form.method = 'dialog';
        const head = document.createElement('div');
        head.className = 'modify-head';
        const heading = document.createElement('h2');
        heading.textContent = this.#t(layer ? 'editLayer' : 'newLayer');
        head.append(heading);
        const body = document.createElement('div');
        body.className = 'modify-body modify-fields';
        const addField = (key, control)=>{
            const label = document.createElement('label');
            label.className = control instanceof HTMLInputElement && control.type === 'checkbox' ? 'check' : 'field';
            const span = document.createElement('span');
            span.textContent = this.#t(key);
            label.append(span, control);
            body.append(label);
        };
        const name = document.createElement('input');
        name.name = 'name';
        name.value = String(layer?.name ?? '');
        name.required = true;
        name.maxLength = 255;
        name.dataset.layerName = '';
        addField('layerName', name);
        const color = document.createElement('input');
        color.name = 'color';
        color.type = 'number';
        color.min = '1';
        color.max = '255';
        color.step = '1';
        color.value = String(layer?.payload.color ?? 7);
        color.dataset.layerColor = '';
        addField('layerColor', color);
        const linetype = document.createElement('select');
        linetype.name = 'linetypeId';
        linetype.dataset.layerLinetype = '';
        for (const item of drawing.getTable('linetypes')?.records ?? []){
            const option = document.createElement('option');
            option.value = item.id;
            option.textContent = String(item.name ?? 'CONTINUOUS');
            option.selected = item.id === (layer?.payload.linetypeId ?? drawing.getTable('linetypes')?.currentId);
            linetype.append(option);
        }
        addField('layerLinetype', linetype);
        const lineweight = document.createElement('select');
        lineweight.name = 'lineweight';
        lineweight.dataset.layerLineweight = '';
        for (const value of LAYER_LINEWEIGHTS){
            const option = document.createElement('option');
            option.value = String(value);
            option.textContent = value === -1 ? this.#t('byLayer') : value === 0 ? '0.00 mm' : `${(value / 100).toFixed(2)} mm`;
            option.selected = value === Number(layer?.payload.lineweight ?? -1);
            lineweight.append(option);
        }
        addField('layerLineweight', lineweight);
        const checks = [
            [
                'visible',
                'layerVisible',
                layer?.payload.visible !== false
            ],
            [
                'locked',
                'layerLocked',
                layer?.payload.locked === true
            ],
            [
                'frozen',
                'layerFrozen',
                layer?.payload.frozen === true
            ],
            [
                'current',
                'makeCurrent',
                drawing.getTable('layers')?.currentId === layer?.id
            ]
        ];
        for (const [fieldName, key, checked] of checks){
            const input = document.createElement('input');
            input.type = 'checkbox';
            input.name = fieldName;
            input.checked = checked;
            input.dataset.layerProperty = fieldName;
            addField(key, input);
        }
        const actions = document.createElement('div');
        actions.className = 'modify-actions';
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.textContent = this.#t('cancel');
        cancel.addEventListener('click', ()=>dialog.close());
        const apply = document.createElement('button');
        apply.type = 'submit';
        apply.className = 'confirm';
        apply.textContent = this.#t('apply');
        actions.append(cancel, apply);
        form.append(head, body, actions);
        dialog.append(form);
        this.root.append(dialog);
        dialog.addEventListener('close', ()=>dialog.remove(), {
            once: true
        });
        form.addEventListener('submit', (event)=>{
            event.preventDefault();
            const args = {
                name: name.value,
                color: Number(color.value),
                linetypeId: linetype.value,
                lineweight: Number(lineweight.value),
                visible: form.elements.namedItem('visible').checked,
                locked: form.elements.namedItem('locked').checked,
                frozen: form.elements.namedItem('frozen').checked,
                current: form.elements.namedItem('current').checked
            };
            const operation = layer ? this.execute('LAYERUPDATE', {
                id: layer.id,
                newName: args.name,
                patch: {
                    color: args.color,
                    trueColor: null,
                    linetypeId: args.linetypeId,
                    lineweight: args.lineweight,
                    visible: args.visible,
                    locked: args.locked,
                    frozen: args.frozen
                },
                current: args.current
            }) : this.execute('LAYERNEW', args);
            void this.#run(async ()=>{
                await operation;
                dialog.close();
            });
        });
        dialog.showModal();
        name.focus();
    }
    #refreshInspector() {
        const host = this.root.querySelector('[data-inspector]'), drawing = this.document;
        if (!host || !drawing) return;
        host.replaceChildren();
        const selectedEntities = (this.#selection?.ids ?? []).map((id)=>drawing.getObject(id)).filter((item)=>item?.kind === 'entity');
        const entity = selectedEntities.at(-1) ?? null;
        if (!entity || entity.kind !== 'entity') {
            const scaleField = document.createElement('label');
            scaleField.className = 'field';
            const label = document.createElement('span');
            label.textContent = this.#t('globalLinetypeScale');
            const scale = document.createElement('input');
            scale.type = 'number';
            scale.min = '0.000001';
            scale.step = '0.1';
            scale.value = String(drawing.header.systemVariables.LTSCALE ?? 1);
            scale.disabled = this.#readOnly === true;
            scale.dataset.property = 'global-linetype-scale';
            scaleField.append(label, scale);
            host.append(scaleField);
            if (!this.#readOnly) {
                const apply = document.createElement('button');
                apply.type = 'button';
                apply.className = 'apply';
                apply.textContent = this.#t('apply');
                apply.addEventListener('click', ()=>void this.#run(()=>this.execute('SETVAR', {
                            name: 'LTSCALE',
                            value: Number(scale.value)
                        })), {
                    signal: this.#abort.signal
                });
                host.append(apply);
            }
            const empty = document.createElement('p');
            empty.className = 'empty';
            empty.textContent = this.#t('noSelection');
            host.append(empty);
            return;
        }
        const multiple = selectedEntities.length > 1;
        const selectedHatches = selectedEntities.filter((item)=>item.type === 'HATCH');
        const editableHatch = selectedHatches.length === 1 ? selectedHatches[0] : null;
        const hatchSourceIds = editableHatch ? selectedEntities.filter((item)=>item.id !== editableHatch.id).map((item)=>item.id) : [];
        const title = document.createElement('div');
        title.className = 'entity-title';
        title.textContent = multiple ? `${selectedEntities.length} ${this.#t('selected')}` : entity.type;
        host.append(title, this.#kv('Handle', entity.handle), this.#kv(this.#t('layer'), drawing.getObject(String(entity.payload.layerId ?? ''))?.name ?? '0'));
        const layerField = document.createElement('label');
        layerField.className = 'field';
        layerField.innerHTML = `<span>${this.#t('layer')}</span>`;
        const layerSelect = document.createElement('select');
        layerSelect.disabled = this.#readOnly === true;
        layerSelect.dataset.property = 'layer';
        const layerIds = new Set(selectedEntities.map((item)=>String(item.payload.layerId ?? '')));
        const commonLayerId = layerIds.size === 1 ? [
            ...layerIds
        ][0] : '';
        if (!commonLayerId) {
            const option = document.createElement('option');
            option.value = '';
            option.textContent = '—';
            option.selected = true;
            option.disabled = true;
            layerSelect.append(option);
        }
        for (const layer of drawing.getTable('layers')?.records ?? []){
            const option = document.createElement('option');
            option.value = layer.id;
            option.textContent = layer.name ?? '0';
            option.selected = commonLayerId === layer.id;
            option.disabled = layer.id !== commonLayerId && (layer.payload.visible === false || layer.payload.locked === true || layer.payload.frozen === true);
            layerSelect.append(option);
        }
        let blockScopeSelect = null;
        let blockMemberSelect = null;
        let blockMembers = [];
        let blockMemberValueInput = null;
        let blockMemberValueField = null;
        let blockMemberTransformField = null;
        let blockMemberPositionInput = null;
        let blockMemberScaleInput = null;
        let blockMemberRotationInput = null;
        let instanceAttributeField = null;
        const instanceAttributeInputs = [];
        if (!multiple && entity.type === 'INSERT') {
            const definition = drawing.getObject(String(entity.payload.blockRecordId ?? ''));
            if (definition?.kind === 'block-record' && definition.payload.isSpace !== true) {
                blockMembers = (definition.payload.entityIds ?? []).map((id)=>drawing.getObject(id)).filter((item)=>item?.kind === 'entity' && !item.erased);
                host.append(this.#kv(this.#t('blockDefinitionScope'), definition.name ?? definition.id));
                const scopeField = document.createElement('label');
                scopeField.className = 'field';
                scopeField.innerHTML = `<span>${this.#t('blockEditScope')}</span>`;
                blockScopeSelect = document.createElement('select');
                blockScopeSelect.dataset.blockScope = '';
                for (const [value, label] of Object.entries({
                    instance: this.#t('blockInstanceScope'),
                    definition: this.#t('blockDefinitionScope')
                })){
                    const option = document.createElement('option');
                    option.value = value;
                    option.textContent = label;
                    if (value === 'definition') option.disabled = blockMembers.length === 0;
                    blockScopeSelect.append(option);
                }
                scopeField.append(blockScopeSelect);
                host.append(scopeField);
                const memberField = document.createElement('label');
                memberField.className = 'field';
                memberField.hidden = true;
                memberField.innerHTML = `<span>${this.#t('blockMember')}</span>`;
                blockMemberSelect = document.createElement('select');
                blockMemberSelect.dataset.blockMember = '';
                for (const member of blockMembers){
                    const option = document.createElement('option');
                    option.value = member.id;
                    option.textContent = `${member.type} · ${member.handle}`;
                    blockMemberSelect.append(option);
                }
                memberField.append(blockMemberSelect);
                host.append(memberField);
                blockMemberValueField = document.createElement('label');
                blockMemberValueField.className = 'field';
                blockMemberValueField.hidden = true;
                const memberValueLabel = document.createElement('span');
                blockMemberValueField.append(memberValueLabel);
                blockMemberValueInput = document.createElement('input');
                blockMemberValueInput.disabled = this.#readOnly === true;
                blockMemberValueField.append(blockMemberValueInput);
                host.append(blockMemberValueField);
                blockMemberTransformField = document.createElement('fieldset');
                blockMemberTransformField.hidden = true;
                const transformLegend = document.createElement('legend');
                transformLegend.textContent = this.#t('blockMember');
                blockMemberTransformField.append(transformLegend);
                for (const [label, kind] of [
                    [
                        this.#t('componentPosition'),
                        'position'
                    ],
                    [
                        this.#t('componentScale'),
                        'scale'
                    ],
                    [
                        this.#t('componentRotation'),
                        'rotation'
                    ]
                ]){
                    const field = document.createElement('label');
                    field.className = 'field';
                    const title = document.createElement('span');
                    title.textContent = label;
                    const input = document.createElement('input');
                    input.dataset.blockMemberTransform = kind;
                    input.disabled = this.#readOnly === true;
                    if (kind !== 'position') input.type = 'number';
                    field.append(title, input);
                    blockMemberTransformField.append(field);
                    if (kind === 'position') blockMemberPositionInput = input;
                    else if (kind === 'scale') blockMemberScaleInput = input;
                    else blockMemberRotationInput = input;
                }
                host.append(blockMemberTransformField);
                const attached = (entity.payload.attributeIds ?? []).map((id)=>drawing.getObject(id)).filter((item)=>item?.type === 'ATTRIB' && item.payload.parentInsertId === entity.id);
                if (attached.length) {
                    instanceAttributeField = document.createElement('fieldset');
                    const legend = document.createElement('legend');
                    legend.textContent = this.#t('blockInstanceAttributes');
                    instanceAttributeField.append(legend);
                    for (const attribute of attached){
                        const field = document.createElement('label');
                        field.className = 'field';
                        const label = document.createElement('span');
                        label.textContent = String(attribute.payload.tag ?? '');
                        const input = document.createElement('input');
                        input.value = String(attribute.payload.text ?? '');
                        input.dataset.blockAttribute = String(attribute.payload.tag ?? '');
                        input.disabled = this.#readOnly === true;
                        instanceAttributeInputs.push(input);
                        field.append(label, input);
                        instanceAttributeField.append(field);
                    }
                    host.append(instanceAttributeField);
                }
                const syncScope = ()=>{
                    const definitionMode = blockScopeSelect?.value === 'definition';
                    memberField.hidden = !definitionMode;
                    const target = definitionMode ? blockMembers.find((item)=>item.id === blockMemberSelect?.value) : entity;
                    if (target?.payload.layerId) layerSelect.value = String(target.payload.layerId);
                    if (instanceAttributeField) instanceAttributeField.hidden = definitionMode;
                    if (blockMemberValueField && blockMemberValueInput) {
                        const text = target && [
                            'TEXT',
                            'MTEXT',
                            'ATTDEF'
                        ].includes(target.type), radius = target && [
                            'CIRCLE',
                            'ARC'
                        ].includes(target.type);
                        blockMemberValueField.hidden = !definitionMode || !(text || radius);
                        memberValueLabel.textContent = this.#t(text ? 'text' : 'radius');
                        blockMemberValueInput.type = radius ? 'number' : 'text';
                        blockMemberValueInput.value = String(text ? target?.payload.text ?? '' : target?.payload.radius ?? '');
                    }
                    if (blockMemberTransformField && blockMemberPositionInput && blockMemberScaleInput && blockMemberRotationInput) {
                        const nested = definitionMode && target?.type === 'INSERT';
                        blockMemberTransformField.hidden = !nested;
                        if (nested) {
                            const position = Array.isArray(target.payload.position) ? target.payload.position : [
                                0,
                                0
                            ];
                            const scale = Array.isArray(target.payload.scale) ? target.payload.scale : [
                                1,
                                1,
                                1
                            ];
                            blockMemberPositionInput.value = `${Number(position[0] ?? 0)}, ${Number(position[1] ?? 0)}`;
                            blockMemberScaleInput.value = String(Number(scale[0] ?? 1));
                            blockMemberRotationInput.value = String(Number(target.payload.rotation ?? 0) * 180 / Math.PI);
                        }
                    }
                };
                blockScopeSelect.addEventListener('change', syncScope, {
                    signal: this.#abort.signal
                });
                blockMemberSelect.addEventListener('change', syncScope, {
                    signal: this.#abort.signal
                });
                const note = document.createElement('div');
                note.className = 'warning';
                note.dataset.blockScope = '';
                note.textContent = this.#t('blockScopeHint');
                host.append(note);
            }
        }
        layerField.append(layerSelect);
        host.append(layerField);
        const styleSelect = (property, labelText, values, selectedValues)=>{
            const field = document.createElement('label');
            field.className = 'field';
            const span = document.createElement('span');
            span.textContent = labelText;
            const select = document.createElement('select');
            select.dataset.property = property;
            select.disabled = this.#readOnly === true;
            if (selectedValues.size !== 1) {
                const option = document.createElement('option');
                option.value = '';
                option.textContent = '—';
                option.selected = true;
                option.disabled = true;
                select.append(option);
            }
            const common = selectedValues.size === 1 ? [
                ...selectedValues
            ][0] : '';
            for (const [value, text] of values){
                const option = document.createElement('option');
                option.value = value;
                option.textContent = text;
                option.selected = value === common;
                select.append(option);
            }
            field.append(span, select);
            host.append(field);
            return {
                select,
                common
            };
        };
        const colors = styleSelect('color', this.#t('entityColor'), [
            [
                '256',
                this.#t('byLayer')
            ],
            ...Array.from({
                length: 255
            }, (_, index)=>[
                    String(index + 1),
                    String(index + 1)
                ])
        ], new Set(selectedEntities.map((item)=>String(item.payload.color ?? 256))));
        const linetypes = styleSelect('linetype', this.#t('entityLinetype'), [
            [
                '',
                this.#t('byLayer')
            ],
            ...(drawing.getTable('linetypes')?.records ?? []).map((item)=>[
                    item.id,
                    String(item.name ?? 'CONTINUOUS')
                ])
        ], new Set(selectedEntities.map((item)=>String(item.payload.linetypeId ?? ''))));
        const lineweights = styleSelect('lineweight', this.#t('entityLineweight'), LAYER_LINEWEIGHTS.map((value)=>[
                String(value),
                value === -1 ? this.#t('byLayer') : value === 0 ? '0.00 mm' : `${(value / 100).toFixed(2)} mm`
            ]), new Set(selectedEntities.map((item)=>String(item.payload.lineweight ?? -1))));
        const scaleValues = new Set(selectedEntities.map((item)=>String(item.payload.linetypeScale ?? 1))), commonLinetypeScale = scaleValues.size === 1 ? [
            ...scaleValues
        ][0] : '';
        const scaleField = document.createElement('label');
        scaleField.className = 'field';
        const scaleLabel = document.createElement('span');
        scaleLabel.textContent = this.#t('linetypeScale');
        const linetypeScale = document.createElement('input');
        linetypeScale.type = 'number';
        linetypeScale.min = '0.000001';
        linetypeScale.step = '0.1';
        linetypeScale.value = commonLinetypeScale;
        linetypeScale.placeholder = '—';
        linetypeScale.disabled = this.#readOnly === true;
        linetypeScale.dataset.property = 'linetype-scale';
        scaleField.append(scaleLabel, linetypeScale);
        host.append(scaleField);
        const textEntities = selectedEntities.filter((item)=>[
                'TEXT',
                'MTEXT',
                'ATTDEF',
                'ATTRIB'
            ].includes(item.type));
        let textStyleSelect = null;
        let commonTextStyleId = '';
        if (textEntities.length === selectedEntities.length) {
            const styleTable = drawing.getTable('textStyles');
            const styleIds = new Set(textEntities.map((item)=>String(item.payload.styleId ?? styleTable?.currentId ?? '')));
            commonTextStyleId = styleIds.size === 1 ? [
                ...styleIds
            ][0] : '';
            const field = document.createElement('label');
            field.className = 'field';
            field.innerHTML = `<span>${this.#t('textStyle')}</span>`;
            textStyleSelect = document.createElement('select');
            textStyleSelect.disabled = this.#readOnly === true;
            textStyleSelect.dataset.property = 'text-style';
            if (!commonTextStyleId) {
                const option = document.createElement('option');
                option.value = '';
                option.textContent = '—';
                option.selected = true;
                option.disabled = true;
                textStyleSelect.append(option);
            }
            for (const style of styleTable?.records ?? []){
                const option = document.createElement('option');
                option.value = style.id;
                option.textContent = style.name ?? 'STANDARD';
                option.selected = commonTextStyleId === style.id;
                textStyleSelect.append(option);
            }
            field.append(textStyleSelect);
            host.append(field);
        }
        let dimensionFields = null;
        if (!multiple && entity.type === 'DIMENSION') {
            const styleTable = drawing.getTable('dimensionStyles');
            const currentStyleId = String(entity.payload.styleId ?? styleTable?.currentId ?? '');
            const currentStyle = drawing.getObject(currentStyleId);
            const field = (labelText, input)=>{
                const label = document.createElement('label');
                label.className = 'field';
                const text = document.createElement('span');
                text.textContent = labelText;
                label.append(text, input);
                host.append(label);
            };
            const style = document.createElement('select');
            style.disabled = this.#readOnly === true;
            style.dataset.property = 'dimension-style';
            for (const record of styleTable?.records ?? []){
                const option = document.createElement('option');
                option.value = record.id;
                option.textContent = record.name ?? 'STANDARD';
                option.selected = record.id === currentStyleId;
                style.append(option);
            }
            field(this.#t('dimensionStyle'), style);
            const number = (property, value, min, max, step = '0.1')=>{
                const input = document.createElement('input');
                input.type = 'number';
                input.required = true;
                input.min = String(min);
                input.step = step;
                input.value = String(value);
                input.disabled = this.#readOnly === true;
                input.dataset.property = property;
                if (max !== undefined) input.max = String(max);
                return input;
            };
            const precision = number('dimension-precision', entity.payload.precision ?? currentStyle?.payload.decimalPlaces ?? 2, -1, 8, '1');
            const scale = number('dimension-scale', entity.payload.overallScale ?? currentStyle?.payload.overallScale ?? 1, Number.EPSILON, undefined, 'any');
            const textHeight = number('dimension-text-height', entity.payload.textHeight ?? currentStyle?.payload.textHeight ?? 2.5, Number.EPSILON, undefined, 'any');
            const textOverride = document.createElement('input');
            textOverride.type = 'text';
            textOverride.value = String(entity.payload.textOverride ?? '');
            textOverride.disabled = this.#readOnly === true;
            textOverride.dataset.property = 'dimension-text-override';
            field(this.#t('dimensionPrecision'), precision);
            field(this.#t('dimensionScale'), scale);
            field(this.#t('dimensionTextHeight'), textHeight);
            field(this.#t('dimensionTextOverride'), textOverride);
            dimensionFields = {
                style,
                precision,
                scale,
                textHeight,
                textOverride
            };
        }
        let valueInput = null;
        let textFields = null;
        let leaderFields = null;
        if (!multiple && (entity.type === 'CIRCLE' || entity.type === 'ARC')) {
            const field = document.createElement('label');
            field.className = 'field';
            field.innerHTML = `<span>${this.#t('radius')}</span>`;
            valueInput = document.createElement('input');
            valueInput.type = 'number';
            valueInput.min = '0.000001';
            valueInput.step = '0.1';
            valueInput.value = String(entity.payload.radius ?? '');
            valueInput.disabled = this.#readOnly === true;
            field.append(valueInput);
            host.append(field);
        } else if (!multiple && [
            'TEXT',
            'MTEXT',
            'ATTDEF',
            'ATTRIB'
        ].includes(entity.type)) {
            const field = document.createElement('label');
            field.className = 'field';
            field.innerHTML = `<span>${this.#t('text')}</span>`;
            valueInput = document.createElement(entity.type === 'MTEXT' ? 'textarea' : 'input');
            valueInput.value = String(entity.payload.text ?? '');
            valueInput.disabled = this.#readOnly === true;
            field.append(valueInput);
            host.append(field);
            const textField = (labelText, control)=>{
                const label = document.createElement('label');
                label.className = 'field';
                const span = document.createElement('span');
                span.textContent = labelText;
                label.append(span, control);
                host.append(label);
            };
            const height = document.createElement('input');
            height.type = 'number';
            height.required = true;
            height.min = String(Number.EPSILON);
            height.step = 'any';
            height.value = String(entity.payload.height ?? 2.5);
            height.disabled = this.#readOnly === true;
            height.dataset.property = 'text-height';
            const rotation = document.createElement('input');
            rotation.type = 'number';
            rotation.required = true;
            rotation.step = 'any';
            rotation.value = String(Number(entity.payload.rotation ?? 0) * 180 / Math.PI);
            rotation.disabled = this.#readOnly === true;
            rotation.dataset.property = 'text-rotation';
            const alignment = document.createElement('select');
            alignment.disabled = this.#readOnly === true;
            alignment.dataset.property = 'text-alignment';
            if (entity.type === 'MTEXT') {
                for (const [value, en, zh] of [
                    [
                        1,
                        'Top left',
                        '左上'
                    ],
                    [
                        2,
                        'Top center',
                        '中上'
                    ],
                    [
                        3,
                        'Top right',
                        '右上'
                    ],
                    [
                        4,
                        'Middle left',
                        '左中'
                    ],
                    [
                        5,
                        'Middle center',
                        '居中'
                    ],
                    [
                        6,
                        'Middle right',
                        '右中'
                    ],
                    [
                        7,
                        'Bottom left',
                        '左下'
                    ],
                    [
                        8,
                        'Bottom center',
                        '中下'
                    ],
                    [
                        9,
                        'Bottom right',
                        '右下'
                    ]
                ])alignment.add(new Option(this.#locale === 'zh-CN' ? zh : en, String(value), false, Number(entity.payload.attachmentPoint ?? 1) === value));
            } else {
                const selected = `${entity.payload.horizontalAlignment ?? 0}:${entity.payload.verticalAlignment ?? 0}`;
                for (const [value, en, zh] of [
                    [
                        '0:0',
                        'Left baseline',
                        '左基线'
                    ],
                    [
                        '0:2',
                        'Left middle',
                        '左中'
                    ],
                    [
                        '0:3',
                        'Left top',
                        '左上'
                    ],
                    [
                        '1:0',
                        'Center baseline',
                        '中基线'
                    ],
                    [
                        '1:2',
                        'Center middle',
                        '居中'
                    ],
                    [
                        '1:3',
                        'Center top',
                        '中上'
                    ],
                    [
                        '2:0',
                        'Right baseline',
                        '右基线'
                    ],
                    [
                        '2:2',
                        'Right middle',
                        '右中'
                    ],
                    [
                        '2:3',
                        'Right top',
                        '右上'
                    ]
                ])alignment.add(new Option(this.#locale === 'zh-CN' ? zh : en, value, false, selected === value));
            }
            textField(this.#locale === 'zh-CN' ? '文字高度' : 'Text height', height);
            textField(this.#locale === 'zh-CN' ? '旋转角（度）' : 'Rotation (degrees)', rotation);
            textField(this.#locale === 'zh-CN' ? '对齐' : 'Alignment', alignment);
            textFields = {
                height,
                rotation,
                alignment
            };
        } else if (!multiple && entity.type === 'LEADER') {
            const annotation = entity.payload.annotationId ? drawing.getObject(String(entity.payload.annotationId)) : null;
            const add = (labelText, control)=>{
                const label = document.createElement('label');
                label.className = control.type === 'checkbox' ? 'check' : 'field';
                const span = document.createElement('span');
                span.textContent = labelText;
                label.append(span, control);
                host.append(label);
            };
            const text = document.createElement('textarea');
            text.value = String(annotation?.payload.text ?? entity.payload.text ?? '');
            text.dataset.property = 'leader-text';
            const style = document.createElement('select');
            style.dataset.property = 'leader-style';
            const styleId = String(annotation?.payload.styleId ?? drawing.getTable('textStyles')?.currentId ?? '');
            for (const record of drawing.getTable('textStyles')?.records ?? [])style.add(new Option(record.name ?? 'STANDARD', record.id, false, record.id === styleId));
            const height = document.createElement('input');
            height.type = 'number';
            height.required = true;
            height.min = String(Number.EPSILON);
            height.step = 'any';
            height.value = String(annotation?.payload.height ?? entity.payload.textHeight ?? 2.5);
            height.dataset.property = 'leader-height';
            const width = document.createElement('input');
            width.type = 'number';
            width.min = String(Number.EPSILON);
            width.step = 'any';
            width.placeholder = this.#locale === 'zh-CN' ? '自动' : 'Auto';
            width.value = annotation?.payload.width == null ? '' : String(annotation.payload.width);
            width.dataset.property = 'leader-width';
            const rotation = document.createElement('input');
            rotation.type = 'number';
            rotation.required = true;
            rotation.step = 'any';
            rotation.value = String(Number(annotation?.payload.rotation ?? 0) * 180 / Math.PI);
            rotation.dataset.property = 'leader-rotation';
            const attachment = document.createElement('select');
            attachment.dataset.property = 'leader-attachment';
            for (const [value, en, zh] of [
                [
                    1,
                    'Top left',
                    '左上'
                ],
                [
                    2,
                    'Top center',
                    '中上'
                ],
                [
                    3,
                    'Top right',
                    '右上'
                ],
                [
                    4,
                    'Middle left',
                    '左中'
                ],
                [
                    5,
                    'Middle center',
                    '居中'
                ],
                [
                    6,
                    'Middle right',
                    '右中'
                ],
                [
                    7,
                    'Bottom left',
                    '左下'
                ],
                [
                    8,
                    'Bottom center',
                    '中下'
                ],
                [
                    9,
                    'Bottom right',
                    '右下'
                ]
            ])attachment.add(new Option(this.#locale === 'zh-CN' ? zh : en, String(value), false, Number(annotation?.payload.attachmentPoint ?? 7) === value));
            const arrow = document.createElement('input');
            arrow.type = 'checkbox';
            arrow.checked = entity.payload.arrowEnabled !== false;
            arrow.dataset.property = 'leader-arrow';
            add(this.#locale === 'zh-CN' ? '引线文字' : 'Leader text', text);
            add(this.#t('textStyle'), style);
            add(this.#locale === 'zh-CN' ? '文字高度' : 'Text height', height);
            add(this.#locale === 'zh-CN' ? '文字宽度' : 'Text width', width);
            add(this.#locale === 'zh-CN' ? '旋转角（度）' : 'Rotation (degrees)', rotation);
            add(this.#locale === 'zh-CN' ? '文字对齐' : 'Text attachment', attachment);
            add(this.#locale === 'zh-CN' ? '显示箭头' : 'Arrowhead', arrow);
            leaderFields = {
                text,
                style,
                height,
                width,
                rotation,
                attachment,
                arrow
            };
        }
        if (!this.#readOnly && editableHatch) {
            const editHatch = document.createElement('button');
            editHatch.type = 'button';
            editHatch.className = 'apply';
            editHatch.dataset.action = 'edit-hatch';
            editHatch.textContent = this.#t('hatchEdit');
            editHatch.addEventListener('click', ()=>this.#openHatchEditor(editableHatch, hatchSourceIds), {
                signal: this.#abort.signal
            });
            host.append(editHatch);
        }
        if (!this.#readOnly) {
            const apply = document.createElement('button');
            apply.type = 'button';
            apply.className = 'apply';
            apply.textContent = this.#t('apply');
            apply.addEventListener('click', ()=>void this.#run(async ()=>{
                    const payload = {};
                    if (layerSelect.value && layerSelect.value !== commonLayerId) payload.layerId = layerSelect.value;
                    if (colors.select.value && colors.select.value !== colors.common) {
                        payload.color = Number(colors.select.value);
                        payload.trueColor = null;
                    }
                    if (linetypes.select.value !== linetypes.common) {
                        payload.linetypeId = linetypes.select.value || null;
                        payload.linetypeName = linetypes.select.value ? drawing.getObject(linetypes.select.value)?.name : 'BYLAYER';
                    }
                    if (lineweights.select.value && lineweights.select.value !== lineweights.common) payload.lineweight = Number(lineweights.select.value);
                    if (linetypeScale.value && linetypeScale.value !== commonLinetypeScale) payload.linetypeScale = Number(linetypeScale.value);
                    if (textStyleSelect?.value && textStyleSelect.value !== commonTextStyleId) payload.styleId = textStyleSelect.value;
                    if (multiple) {
                        if (Object.keys(payload).length) await this.execute('PROPERTIES', {
                            ids: selectedEntities.map((item)=>item.id),
                            patch: {
                                payload
                            }
                        });
                        return;
                    }
                    if (leaderFields) {
                        const invalid = [
                            leaderFields.height,
                            leaderFields.width,
                            leaderFields.rotation
                        ].find((input)=>!input.checkValidity());
                        if (!leaderFields.text.value.trim() || invalid) {
                            invalid?.reportValidity();
                            return;
                        }
                        await this.execute('LEADEREDIT', {
                            id: entity.id,
                            vertices: entity.payload.vertices,
                            textPosition: entity.payload.textPosition,
                            text: leaderFields.text.value,
                            styleId: leaderFields.style.value,
                            textHeight: Number(leaderFields.height.value),
                            width: leaderFields.width.value ? Number(leaderFields.width.value) : null,
                            rotation: Number(leaderFields.rotation.value) * Math.PI / 180,
                            attachmentPoint: Number(leaderFields.attachment.value),
                            arrowEnabled: leaderFields.arrow.checked,
                            layerId: layerSelect.value
                        });
                        return;
                    }
                    if (valueInput && (entity.type === 'CIRCLE' || entity.type === 'ARC')) payload.radius = Number(valueInput.value);
                    if (valueInput && [
                        'TEXT',
                        'MTEXT',
                        'ATTDEF',
                        'ATTRIB'
                    ].includes(entity.type)) payload.text = valueInput.value;
                    if (textFields) {
                        const invalid = [
                            textFields.height,
                            textFields.rotation
                        ].find((input)=>!input.checkValidity());
                        if (invalid) {
                            invalid.reportValidity();
                            return;
                        }
                        payload.height = Number(textFields.height.value);
                        payload.rotation = Number(textFields.rotation.value) * Math.PI / 180;
                        if (entity.type === 'MTEXT') payload.attachmentPoint = Number(textFields.alignment.value);
                        else {
                            const [horizontal, vertical] = textFields.alignment.value.split(':').map(Number);
                            payload.horizontalAlignment = horizontal;
                            payload.verticalAlignment = vertical;
                            if (horizontal || vertical) payload.alignmentPoint = payload.alignmentPoint ?? payload.position;
                        }
                    }
                    if (dimensionFields) {
                        const inputs = [
                            dimensionFields.precision,
                            dimensionFields.scale,
                            dimensionFields.textHeight
                        ];
                        const invalid = inputs.find((input)=>!input.checkValidity());
                        if (invalid) {
                            invalid.reportValidity();
                            return;
                        }
                        const style = drawing.getObject(dimensionFields.style.value);
                        payload.styleId = dimensionFields.style.value;
                        payload.styleName = style?.name ?? 'STANDARD';
                        payload.precision = Number(dimensionFields.precision.value);
                        payload.overallScale = Number(dimensionFields.scale.value);
                        payload.textHeight = Number(dimensionFields.textHeight.value);
                        payload.textOverride = dimensionFields.textOverride.value || null;
                    }
                    if (entity.type === 'INSERT' && blockScopeSelect?.value === 'definition') {
                        const definitionId = String(entity.payload.blockRecordId ?? ''), memberId = blockMemberSelect?.value;
                        if (!memberId) throw new Error('Select a block definition member to edit');
                        const member = blockMembers.find((item)=>item.id === memberId);
                        if (member && blockMemberValueInput && [
                            'TEXT',
                            'MTEXT',
                            'ATTDEF'
                        ].includes(member.type)) payload.text = blockMemberValueInput.value;
                        if (member && blockMemberValueInput && [
                            'CIRCLE',
                            'ARC'
                        ].includes(member.type)) payload.radius = Number(blockMemberValueInput.value);
                        if (member?.type === 'INSERT' && blockMemberPositionInput && blockMemberScaleInput && blockMemberRotationInput) {
                            const position = blockMemberPositionInput.value.split(/[ ,]+/).filter(Boolean).map(Number);
                            if (position.length !== 2 || position.some((value)=>!Number.isFinite(value))) throw new Error(this.#t('componentPosition'));
                            payload.position = position;
                            payload.scale = Number(blockMemberScaleInput.value);
                            payload.rotation = Number(blockMemberRotationInput.value) * Math.PI / 180;
                        }
                        await this.execute('BLOCKDEFINITIONUPDATE', {
                            blockRecordId: definitionId,
                            id: memberId,
                            patch: {
                                payload
                            }
                        });
                    } else if (entity.type === 'INSERT') {
                        const attributeValues = Object.fromEntries(instanceAttributeInputs.map((input)=>[
                                input.dataset.blockAttribute,
                                input.value
                            ]));
                        await this.execute('BLOCKINSTANCEUPDATE', {
                            id: entity.id,
                            ...Object.keys(payload).length ? {
                                patch: {
                                    payload
                                }
                            } : {},
                            ...instanceAttributeInputs.length ? {
                                attributeValues
                            } : {}
                        });
                    } else if (Object.keys(payload).length) await this.execute('PROPERTIES', {
                        id: entity.id,
                        patch: {
                            payload
                        }
                    });
                }), {
                signal: this.#abort.signal
            });
            host.append(apply);
        }
        if (this.renderer.report.unsupported) {
            const warning = document.createElement('div');
            warning.className = 'warning';
            warning.textContent = `${this.renderer.report.unsupportedTypes.join(', ')} · ${this.#t('unsupported')}`;
            host.append(warning);
        }
        const warning = document.createElement('div');
        warning.className = 'warning';
        warning.dataset.hatchWarning = '';
        warning.setAttribute('role', 'status');
        host.append(warning);
        this.#refreshHatchWarning();
    }
    #refreshHatchWarning() {
        const warning = this.root.querySelector('[data-hatch-warning]');
        if (!warning) return;
        const denseHatches = this.renderer.report.hatchDiagnostics?.filter((item)=>item.reason === 'budget').length ?? 0;
        const { unsupported, unsupportedTypes, approximated, approximateTypes } = this.renderer.report;
        warning.hidden = denseHatches === 0 && !unsupported;
        warning.title = [
            unsupported ? unsupportedTypes.join(', ') : '',
            approximated ? (this.#locale === 'zh-CN' ? '近似显示 ' : 'Approximate ') + approximateTypes.join(', ') : ''
        ].filter(Boolean).join(' · ');
        if (!denseHatches) warning.textContent = '';
        if (denseHatches) {
            warning.textContent = this.#locale === 'zh-CN' ? `${denseHatches} 个填充过密，当前仅显示部分图案。请放大查看。` : `${denseHatches} dense hatches are partially displayed. Zoom in to inspect their patterns.`;
        }
        if (unsupported) warning.textContent += (denseHatches ? ' · ' : '') + (this.#locale === 'zh-CN' ? '当前视图未显示 ' + unsupported + ' 个对象' : unsupported + ' unsupported in view');
    }
    #kv(label, value) {
        const row = document.createElement('div');
        row.className = 'kv';
        const key = document.createElement('span');
        key.textContent = label;
        const output = document.createElement('b');
        output.textContent = String(value ?? '—');
        row.append(key, output);
        return row;
    }
    #updateCopy() {
        this.root.lang = this.#locale;
        for (const element of this.root.querySelectorAll('[data-copy]')){
            const key = element.dataset.copy;
            if (Object.prototype.hasOwnProperty.call(copy.en, key)) element.textContent = this.#t(key);
        }
        for (const element of this.root.querySelectorAll('[data-copy-title]')){
            const key = element.dataset.copyTitle;
            if (!Object.prototype.hasOwnProperty.call(copy.en, key)) continue;
            element.title = this.#t(key);
            element.setAttribute('aria-label', this.#t(key));
        }
        for (const element of this.root.querySelectorAll('[data-draft-label]')){
            const tool = element.dataset.draftLabel;
            if (draftToolText[tool]) element.textContent = this.#localizedControlText(draftToolText[tool]);
        }
        const file = this.root.querySelector('[data-file]');
        if (file) {
            file.setAttribute('aria-label', this.#t('open'));
            this.#syncReadableFileFormats();
        }
        const layout = this.root.querySelector('[data-layout]');
        if (layout) {
            layout.setAttribute('aria-label', this.#t('layout'));
            layout.title = this.#t('layout');
        }
        const command = this.root.querySelector('[data-command]');
        if (command) {
            command.setAttribute('aria-label', this.#t('command'));
            command.placeholder = this.#t('commandHint');
        }
        this.#renderModificationForm();
        this.#renderDraftForm();
        const modificationDialog = this.root.querySelector('[data-modification-dialog]');
        if (modificationDialog) modificationDialog.setAttribute('aria-label', this.#t('modifyTitle'));
        const draftDialog = this.root.querySelector('[data-draft-dialog]');
        if (draftDialog) draftDialog.setAttribute('aria-label', this.#t('drawTitle'));
        const pageDialog = this.root.querySelector('[data-page-dialog]');
        if (pageDialog) pageDialog.setAttribute('aria-label', this.#t('pageSetup'));
        const snapSettingsDialog = this.root.querySelector('[data-snap-settings-dialog]');
        if (snapSettingsDialog) snapSettingsDialog.setAttribute('aria-label', this.#t('snapSettings'));
        this.#syncDraftActions();
        this.#canvas.setAttribute('aria-label', `${this.#t('drawing')} · KJDraw CAD`);
    }
    #t(key) {
        return String(copy[this.#locale][key]);
    }
    #syncReadableFileFormats() {
        const file = this.root.querySelector('[data-file]');
        if (file) file.accept = readableFileAccept(this.sdk);
    }
    #dxfOpenStatus(controller) {
        const panel = this.root.ownerDocument.createElement('div');
        panel.className = 'open-status';
        panel.innerHTML = `<div><small>${this.#t('openSample')}</small><span role="status"></span></div><time aria-hidden="true"></time><button type="button" data-cancel-open>${this.#t('cancel')}</button>`;
        this.#canvas.parentElement.append(panel);
        const label = query(panel, '[role=status]');
        const elapsed = query(panel, 'time');
        const cancel = query(panel, '[data-cancel-open]');
        cancel.title = this.#t('openCancelHint');
        cancel.onclick = ()=>controller.abort();
        const start = performance.now();
        const timer = setInterval(()=>{
            elapsed.textContent = Math.floor((performance.now() - start) / 1000) + ' s';
        }, 1000);
        const count = new Intl.NumberFormat(this.#locale);
        let bytes = '';
        const show = (stage, text)=>{
            panel.dataset.openStage = stage;
            label.textContent = text;
            this.#setMessage(text + ' · ' + this.#t('openCancelHint'));
        };
        show('source', this.#t('openSource'));
        return {
            progress: ({ phase, completed, total, unit })=>{
                if (phase === 'import' && total !== undefined && completed >= total) {
                    show('finalize', this.#t('openFinalize'));
                    return;
                }
                const amount = count.format(completed) + (total === undefined ? '' : ' / ' + count.format(total));
                if (phase === 'import') {
                    show(phase, this.#t('openImport') + ' · ' + amount + ' ' + this.#t('entities'));
                    return;
                }
                if (unit === 'bytes') bytes = amount + ' B';
                const detail = bytes || (unit === 'tags' ? amount + ' ' + this.#t('openTags') : '');
                show(phase, this.#t('openReadDxf') + (detail ? ' · ' + detail : ''));
            },
            index: ()=>show('index', this.#t('openIndex')),
            dispose: ()=>{
                clearInterval(timer);
                panel.remove();
            }
        };
    }
    #showFileProgress(progress) {
        const label = this.#t(progress.phase === 'source' ? 'openSource' : progress.phase === 'parse' ? 'openParse' : 'openImport');
        const amount = progress.total && progress.total > 0 ? `${Math.min(100, Math.floor(progress.completed / progress.total * 100))}%` : progress.completed.toLocaleString();
        this.#setMessage(`${label} · ${amount} · ${this.#t('openCancelHint')}`);
    }
    #setMessage(value) {
        this.#message = value;
        const message = this.root.querySelector('[data-message]');
        if (message) message.textContent = value;
        const hint = this.root.querySelector('[data-hint]');
        if (hint) hint.textContent = value;
    }
    #handleError(error) {
        this.#setMessage(error instanceof Error ? error.message : String(error));
        this.#options.onError?.(error);
        this.root.dispatchEvent(new CustomEvent('kjdraw:error', {
            detail: error,
            bubbles: true,
            composed: true
        }));
    }
    async #run(operation) {
        try {
            return await operation();
        } catch (error) {
            this.#handleError(error);
            return null;
        }
    }
}
export function mountKJDrawWorkbench(container, options = {}) {
    return new KJDrawWorkbench(container, options);
}
export function defineKJDrawWorkbenchElement(tagName = 'kjdraw-workbench') {
    assertBrowser();
    const normalized = String(tagName).trim().toLowerCase();
    const existing = customElements.get(normalized);
    if (existing) return existing;
    class KJDrawWorkbenchElement extends HTMLElement {
        instance = null;
        connectedCallback() {
            if (this.instance) return;
            const root = this.shadowRoot ?? this.attachShadow({
                mode: 'open'
            });
            const locale = this.getAttribute('locale') === 'zh-CN' ? 'zh-CN' : 'en';
            const theme = this.getAttribute('theme') === 'light' ? 'light' : 'dark';
            this.instance = mountKJDrawWorkbench(root, {
                locale,
                theme,
                readonly: this.hasAttribute('readonly')
            });
        }
        disconnectedCallback() {
            this.instance?.dispose();
            this.instance = null;
        }
    }
    customElements.define(normalized, KJDrawWorkbenchElement);
    return KJDrawWorkbenchElement;
}
