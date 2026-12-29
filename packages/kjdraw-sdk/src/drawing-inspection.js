// Generated from drawing-inspection.ts by scripts/build-typescript.mjs. Do not edit directly.
import { inspectRegions } from './drawing-region-client.js';
import { regionAt } from './planar-regions.js';
import { fillRegion } from './planar-region-fill.js';
import { auditDrawing, verifyDrawingDXF } from './drawing-review.js';
import { previewPlanarContourEdit } from './planar-contours.js';
const panelCss = `
dialog.kj-inspect {
  --ki-bg:#fff;--ki-text:#152439;--ki-sub:#53657d;--ki-line:#d8e0eb;--ki-soft:#f3f6fb;--ki-accent:#215fe2;--ki-danger:#a63324;
  color-scheme:light;box-sizing:border-box;position:fixed;inset:0;margin:auto;padding:0;width:min(580px,94vw);max-width:94vw;
  min-width:0;min-height:0;height:auto;max-height:90vh;max-height:90dvh;overflow:auto;overscroll-behavior:contain;border:1px solid var(--ki-line);border-radius:12px;
  background:var(--ki-bg);color:var(--ki-text);font:14px/1.5 system-ui,sans-serif;text-align:left;letter-spacing:normal;text-transform:none;white-space:normal;
  box-shadow:0 16px 64px #08193433;
}
dialog.kj-inspect[open]{display:flex;flex-direction:column}
dialog.kj-inspect > :is(.ki-top,.ki-tabs,.ki-bottom){flex:none}
dialog.kj-inspect .ki-body{min-height:0;overflow:auto;overscroll-behavior:contain;overflow-wrap:anywhere}
dialog.kj-inspect .ki-selection{display:none}
dialog.kj-inspect[data-mode=dark]{--ki-bg:#162133;--ki-text:#edf3ff;--ki-sub:#b4c1d4;--ki-line:#39495e;--ki-soft:#202e43;--ki-accent:#90b7ff;--ki-danger:#ffa99a;color-scheme:dark}
dialog.kj-inspect::backdrop{background:rgb(5 17 36 / 38%)}
dialog.kj-inspect *{box-sizing:border-box}
dialog.kj-inspect .ki-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
dialog.kj-inspect .ki-box{padding:18px 22px}
dialog.kj-inspect .ki-top{justify-content:space-between;padding-bottom:12px}
dialog.kj-inspect strong{font-size:17px;font-weight:600}
dialog.kj-inspect .ki-sub{color:var(--ki-sub);font-size:13px;line-height:1.6;overflow-wrap:anywhere}
dialog.kj-inspect .ki-tabs{display:flex;overflow-x:auto;border-bottom:1px solid var(--ki-line);padding:0 14px}
dialog.kj-inspect :is(button,select,input){display:inline-flex;align-items:center;justify-content:center;gap:5px;position:static;margin:0;min-width:0;max-width:100%;min-height:36px;height:auto;width:auto;padding:7px 12px;border:1px solid var(--ki-line);border-radius:6px;background:var(--ki-bg);color:var(--ki-text);font:inherit;line-height:1.35;letter-spacing:normal;text-transform:none}
dialog.kj-inspect button{cursor:pointer;white-space:nowrap}
dialog.kj-inspect .ki-tabs button{border:0;border-bottom:2px solid transparent;border-radius:0;color:var(--ki-sub);min-width:max-content;padding:10px}
dialog.kj-inspect .ki-tabs button[aria-pressed=true]{color:var(--ki-accent);border-bottom-color:currentColor}
dialog.kj-inspect button:enabled:hover{background:var(--ki-soft);color:var(--ki-accent)}
dialog.kj-inspect .ki-primary{background:#245adc;color:#fff;border-color:transparent}
dialog.kj-inspect .ki-primary:enabled:hover{background:#1b48bc;color:white}
dialog.kj-inspect button:disabled{opacity:.55;cursor:default}
dialog.kj-inspect :is(button,select,input):focus-visible{outline:2px solid var(--ki-accent);outline-offset:-2px}
dialog.kj-inspect .ki-controls{margin:12px 0}
dialog.kj-inspect .ki-controls input{width:120px}
dialog.kj-inspect .ki-result{padding:12px 0 4px;overflow-wrap:anywhere}
dialog.kj-inspect .ki-result:empty{display:none}
dialog.kj-inspect .ki-result[data-error=true]{color:var(--ki-danger)}
dialog.kj-inspect .ki-row:has(.ki-stat){align-items:flex-start;margin-bottom:12px}
dialog.kj-inspect .ki-stat{flex:1;min-width:70px;font-size:12px;color:var(--ki-sub)}
dialog.kj-inspect .ki-stat:last-child{flex:1.6}
dialog.kj-inspect .ki-stat b{display:block;color:var(--ki-text);font:600 21px/1.45 system-ui,sans-serif;font-variant-numeric:tabular-nums}
dialog.kj-inspect .ki-bottom{justify-content:flex-end;border-top:1px solid var(--ki-line);padding:14px 22px}
dialog.kj-inspect .ki-result svg{display:block;position:static;width:100%;max-width:none;height:168px;max-height:none;background:var(--ki-soft);color:var(--ki-accent);border-radius:8px;margin-bottom:12px}
dialog.kj-inspect svg path{fill:currentColor;stroke:currentColor;fill-rule:evenodd;vector-effect:non-scaling-stroke}
dialog.kj-inspect svg.ki-map{cursor:crosshair}
dialog.kj-inspect .ki-map path{fill-opacity:.025;stroke:var(--ki-sub);stroke-width:1.25}
dialog.kj-inspect .ki-map path[data-selected=true]{fill-opacity:.24;stroke:currentColor;stroke-width:2}
dialog.kj-inspect select.ki-region{display:block;width:100%;text-overflow:ellipsis;margin:6px 0}
dialog.kj-inspect ol{padding-left:20px;max-height:180px;overflow:auto}
dialog.kj-inspect li{margin-bottom:5px}
@media(max-width:500px){
  dialog.kj-inspect .ki-stat b{font-size:17px}
  dialog.kj-inspect .ki-stat{min-width:56px}
  dialog.kj-inspect .ki-stat:last-child{flex:2.3;min-width:132px}
  dialog.kj-inspect .ki-stats-4{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px 12px}
  dialog.kj-inspect .ki-stats-4 .ki-stat{min-width:0}
  dialog.kj-inspect .ki-box{padding:12px 14px}
  dialog.kj-inspect .ki-bottom{padding:10px;gap:6px}
  dialog.kj-inspect .ki-bottom button{padding:8px;font-size:13px}
  dialog.kj-inspect .ki-selection:not(:empty){display:block}
  dialog.kj-inspect .ki-tabs{padding:0 6px}
  dialog.kj-inspect .ki-tabs button{padding:9px 6px;font-size:13px}
}
@media(max-width:400px){
  dialog.kj-inspect .ki-tabs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}
  dialog.kj-inspect .ki-tabs button{min-width:0;white-space:normal;padding:6px}
}
@media(max-height:440px){
  dialog.kj-inspect{max-height:96vh;max-height:96dvh}
  dialog.kj-inspect .ki-box,dialog.kj-inspect .ki-bottom{padding:6px 12px}
  dialog.kj-inspect .ki-tabs button{padding-block:5px}
  dialog.kj-inspect .ki-result svg{height:120px}
}
@media(max-height:280px){
  dialog.kj-inspect .ki-body{flex:none;overflow:visible}
}
`;
const inspectorSheets = new WeakMap();
function attachStyle(root, dialog) {
    const target = root.getRootNode();
    const Sheet = root.ownerDocument.defaultView?.CSSStyleSheet;
    if (Sheet && 'adoptedStyleSheets' in target) {
        let sheet = inspectorSheets.get(target);
        if (!sheet) {
            sheet = new Sheet();
            sheet.replaceSync(panelCss);
            inspectorSheets.set(target, sheet);
        }
        if (!target.adoptedStyleSheets.includes(sheet)) target.adoptedStyleSheets = [
            ...target.adoptedStyleSheets,
            sheet
        ];
    } else {
        const css = root.ownerDocument.createElement('style');
        css.textContent = panelCss;
        dialog.append(css);
    }
}
function contourImage(dom, groups, label) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = dom.createElementNS(ns, 'svg');
    const xy = (v)=>'point' in v ? v.point : [
            v.x,
            v.y
        ];
    const [ox, oy] = xy(groups[0][0].vertices[0]);
    let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity;
    const paths = groups.map((rings)=>{
        const path = dom.createElementNS(ns, 'path');
        const commands = [];
        for (const { vertices } of rings){
            for (const [index, vertex] of vertices.entries()){
                const { bulge = 0 } = vertex;
                const a = xy(vertex), b = xy(vertices[(index + 1) % vertices.length]);
                const x = a[0] - ox, y = oy - a[1], u = b[0] - ox, v = oy - b[1];
                if (index === 0) commands.push('M', String(x), String(y));
                const k = Math.abs(bulge);
                const radius = k ? Math.hypot(u - x, v - y) * (k + 1 / k) / 4 : 0;
                const dx = k > 1 ? 2 * radius : Math.abs(v - y) * k / 2;
                const dy = k > 1 ? 2 * radius : Math.abs(u - x) * k / 2;
                left = Math.min(left, Math.min(x, u) - dx);
                right = Math.max(right, Math.max(x, u) + dx);
                bottom = Math.min(bottom, Math.min(y, v) - dy);
                top = Math.max(top, Math.max(y, v) + dy);
                commands.push(radius ? 'A ' + [
                    radius,
                    radius,
                    0,
                    Number(k > 1),
                    Number(bulge < 0)
                ].join(' ') : 'L', String(u), String(v));
            }
            commands.push('Z');
        }
        path.setAttribute('d', commands.join(' '));
        path.setAttribute('fill-rule', 'evenodd');
        path.setAttribute('fill', 'currentColor');
        path.setAttribute('fill-opacity', '0.14');
        path.setAttribute('stroke', 'currentColor');
        path.setAttribute('stroke-width', '1.7');
        path.setAttribute('vector-effect', 'non-scaling-stroke');
        svg.append(path);
        return path;
    });
    const pad = Math.max(right - left, top - bottom) * .085;
    if (!Number.isFinite(pad) || pad <= 0) throw new Error(label);
    svg.setAttribute('viewBox', [
        left - pad,
        bottom - pad,
        right - left + 2 * pad,
        top - bottom + 2 * pad
    ].join(' '));
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', label);
    return {
        svg,
        paths,
        ox,
        oy
    };
}
export function openDrawingInspection(options) {
    const { root, getDocument, getSelection, signal } = options;
    signal?.throwIfAborted();
    const doc = getDocument();
    if (!doc) throw new Error('No active KJDraw document');
    const dom = root.ownerDocument, revision = doc.revision, ids = [
        ...getSelection()
    ];
    const units = doc.header.units;
    const unitLabel = {
        millimeter: 'mm',
        meter: 'm',
        centimeter: 'cm',
        inch: 'in',
        foot: 'ft'
    }[units] ?? units;
    const zh = options.locale === 'zh-CN';
    const t = (en, cn)=>zh ? cn : en;
    const views = {
        network: t('Regions', '区域分析'),
        contours: t('Contours', '轮廓运算'),
        audit: t('Drawing audit', '图纸检查'),
        dxf: t('DXF check', 'DXF 回读')
    };
    const stale = t('Drawing or selection changed. Close and reopen to check again.', '图纸或选择已变化，请关闭后重新检查。');
    const node = (tag, text = '', classes = '')=>{
        const el = dom.createElement(tag);
        if (classes) el.className = classes;
        el.textContent = text;
        return el;
    };
    function button(label, run, key) {
        const el = node('button', label);
        el.type = 'button';
        el.dataset.inspection = key;
        el.addEventListener('click', run);
        return el;
    }
    const dialog = node('dialog', '', 'kj-inspect');
    dialog.dataset.mode = options.theme ?? 'light';
    const title = t('Inspect drawing', '图纸分析');
    dialog.setAttribute('aria-label', title);
    const head = node('div', '', 'ki-box ki-row ki-top');
    head.append(node('strong', title), node('span', t(ids.length + ' selected', '已选 ' + ids.length + ' 项') + ' · REV ' + revision, 'ki-sub'));
    const tabs = node('div', '', 'ki-tabs'), body = node('div', '', 'ki-box ki-body');
    const hint = node('div', '', 'ki-sub');
    const controls = node('div', '', 'ki-controls ki-row');
    const result = node('div', '', 'ki-result');
    result.setAttribute('role', 'status');
    result.setAttribute('aria-live', 'polite');
    const foot = node('div', '', 'ki-row ki-bottom');
    const close = button(t('Close', '关闭'), ()=>dialog.close(), 'close');
    const run = button('', ()=>void calculate(), 'run');
    let pending;
    const cancel = button(t('Cancel analysis', '取消分析'), ()=>pending?.abort(), 'cancel');
    const add = button(t('Create contours', '生成轮廓'), ()=>void commit(), 'apply');
    const fill = button(t('Fill region', '填充区域'), ()=>void commitFill(), 'fill');
    fill.className = add.className = 'ki-primary';
    const operation = node('select');
    operation.setAttribute('aria-label', t('Contour operation', '轮廓运算类型'));
    for (const [value, label] of Object.entries({
        offset: t('Offset', '偏移'),
        union: t('Union', '并集'),
        intersection: t('Intersection', '交集'),
        difference: t('Difference', '差集')
    })){
        const option = node('option', label);
        option.value = value;
        operation.append(option);
    }
    if (options.operation) operation.value = options.operation;
    const distance = node('input');
    distance.type = 'number';
    distance.setAttribute('aria-label', t('Offset distance', '偏移距离'));
    distance.value = '1';
    distance.step = 'any';
    const reverse = button(t('Swap order', '交换顺序'), ()=>{
        reversed = !reversed;
        reset();
    }, 'reverse');
    let reversed = false, view = options.view ?? (ids.length ? 'network' : 'audit');
    let approved;
    let selected;
    let busy = false, writing = false;
    const current = ()=>{
        if (doc !== getDocument() || doc.revision !== revision) return false;
        const active = getSelection();
        return ids.length === active.length && ids.every((id, i)=>active[i] === id);
    };
    function activeIds() {
        return reversed && operation.value === 'difference' ? [
            ...ids
        ].reverse() : [
            ...ids
        ];
    }
    function setBusy(value) {
        busy = value;
        for (const el of dialog.querySelectorAll('button,select,input')){
            el.disabled = value && (el !== close || writing);
        }
        result.setAttribute('aria-busy', String(value));
    }
    function clear() {
        result.replaceChildren();
        result.dataset.error = 'false';
        approved = undefined;
        selected = undefined;
        fill.remove();
        add.remove();
        run.className = 'ki-primary';
    }
    function reset() {
        clear();
        const focused = controls.querySelector(':focus');
        controls.replaceChildren();
        body.scrollTop = 0;
        hint.textContent = ({
            network: t('Select lines, arcs, circles or 2D polylines in one space. Open gaps stay open.', '请在同一空间选择直线、圆弧、圆或二维多段线。开口不会自动闭合。'),
            contours: t('Use closed lightweight polylines or circles with matching styles and explicit units.', '请选择样式一致的闭合轻量多段线或圆，并确保图纸已设置单位。'),
            audit: t('Check the whole drawing for duplicate objects, short segments, missing references and overlaps. No automatic repairs.', '检查整张图的重复对象、短边、关联缺失和重叠问题。不会自动修复。'),
            dxf: t('Write and reopen ASCII DXF in memory. Compare counts, handles, layers and supported geometry. No file is uploaded.', '在本机内存中写出并重新打开 ASCII DXF，比对数量、句柄、图层及支持的几何字段。文件不会上传。')
        })[view];
        run.textContent = view === 'contours' ? t('Preview', '预览') : view === 'network' ? t('Analyze', '分析') : t('Run check', '开始检查');
        run.disabled = (view === 'network' || view === 'contours') && !ids.length;
        if (view === 'contours') {
            controls.append(operation);
            if (operation.value === 'offset') {
                controls.append(distance, node('span', unitLabel, 'ki-sub'));
                hint.textContent += t(' Positive expands, negative shrinks.', '正值外扩，负值内缩。');
            } else if (ids.length !== 2) {
                hint.textContent += t(' Select exactly two objects.', '此运算需要两个对象。');
                run.disabled = true;
            } else if (operation.value === 'difference') {
                const [a, b] = activeIds().map((id)=>doc.getObject(id)?.handle ?? id);
                controls.append(node('span', '#' + a + ' − #' + b), reverse);
            }
        }
        if (focused && controls.contains(focused)) focused.focus();
        for (const tab of tabs.querySelectorAll('button'))tab.setAttribute('aria-pressed', String(tab.dataset.inspection === view));
    }
    function stats(values) {
        const row = node('div', '', values.length === 4 ? 'ki-row ki-stats-4' : 'ki-row');
        for (const [name, value] of values){
            const cell = node('div', name, 'ki-stat');
            cell.append(node('b', String(value)));
            row.append(cell);
        }
        result.append(row);
    }
    function issues(messages) {
        if (messages.length) {
            const list = node('ol');
            for (const item of messages.slice(0, 50))list.append(node('li', item));
            result.append(list);
            if (messages.length > 50) result.append(node('div', t('Showing the first 50 items.', '仅显示前 50 项。'), 'ki-sub'));
        }
    }
    function failed(error) {
        clear();
        result.dataset.error = 'true';
        result.textContent = error instanceof Error ? error.message : String(error);
    }
    function networkStats({ closedRegions, openEnds, vertices, edges }) {
        stats([
            [
                t('Closed regions', '闭合区域'),
                closedRegions
            ],
            [
                t('Open ends', '开放端点'),
                openEnds
            ],
            [
                t('Vertices', '顶点'),
                vertices
            ],
            [
                t('Edges', '边'),
                edges
            ]
        ]);
    }
    function showRegions(report) {
        const { regions } = report;
        if (!regions.length) return;
        const { svg, paths, ox, oy } = contourImage(dom, regions.map((r)=>[
                r.outer,
                ...r.holes
            ]), t('Region preview', '区域预览'));
        svg.classList.add('ki-map');
        const list = node('select', '', 'ki-region');
        list.dataset.inspection = 'region';
        list.setAttribute('aria-label', t('Region, net area and holes', '区域、净面积及孔洞'));
        for (const [i, region] of regions.entries()){
            const n = region.holes.length;
            const area = Number(region.netArea.toPrecision(8)) + ' ' + unitLabel + '²';
            const label = t('Region ', '区域 ') + (i + 1) + '  ·  ' + t('Net ', '净面积 ') + area + '  ·  ' + n + t(n === 1 ? ' hole' : ' holes', ' 孔');
            const item = node('option', label);
            item.value = region.id;
            list.append(item);
        }
        const summary = node('div', '', 'ki-selection');
        const note = node('div', '', 'ki-sub');
        let active;
        function choose(index, message = '') {
            if (!dialog.open || !result.contains(svg) || writing) return;
            if (!current()) {
                failed(new Error(stale));
                return;
            }
            active?.removeAttribute('data-selected');
            active = paths[index];
            active?.setAttribute('data-selected', 'true');
            list.selectedIndex = index;
            const region = regions[index];
            selected = region ? {
                report,
                id: region.id
            } : undefined;
            summary.textContent = list.options[index]?.text ?? '';
            note.textContent = message || t('Pick a region in the preview or list.', '点选预览图或从列表选择区域。');
            if (selected && options.apply) {
                foot.append(fill);
                run.className = '';
            } else {
                fill.remove();
                run.className = 'ki-primary';
            }
        }
        list.addEventListener('change', ()=>choose(list.selectedIndex));
        svg.addEventListener('click', (event)=>{
            if (busy) return;
            const matrix = svg.getScreenCTM();
            if (!matrix) return;
            const cursor = svg.createSVGPoint();
            cursor.x = event.clientX;
            cursor.y = event.clientY;
            const p = cursor.matrixTransform(matrix.inverse());
            try {
                const hit = regionAt(report, [
                    ox + p.x,
                    oy - p.y
                ]);
                if (hit) choose(regions.findIndex((r)=>r.id === hit.id));
                else choose(-1, t('Outside all regions. Pick inside a boundary.', '未选中区域，请点在轮廓内部。'));
            } catch  {
                choose(-1, t('Pick inside a region, away from its edge.', '请避开边界，点在区域内部。'));
            }
        });
        result.append(svg, list, summary, note);
        choose(0);
    }
    async function commitFill() {
        if (busy || !selected || !doc || !options.apply || !dialog.open || view !== 'network') return;
        const { report, id } = selected;
        selected = undefined;
        writing = true;
        setBusy(true);
        try {
            if (!current() || signal?.aborted || report.revision !== revision) throw new Error(stale);
            await fillRegion(doc, report, id, options.backend);
            dialog.close();
        } catch (error) {
            failed(error);
        } finally{
            writing = false;
            setBusy(false);
        }
    }
    async function analyze(followFocus) {
        if (!doc) return;
        const job = pending = new AbortController();
        run.replaceWith(cancel);
        if (followFocus) cancel.focus();
        const changed = ()=>job.abort(new Error(stale));
        const off = doc.on('document:change', changed);
        const timer = setInterval(()=>{
            if (!dialog.open || !dialog.isConnected || !current()) changed();
        }, 200);
        try {
            const response = await inspectRegions(doc, {
                ids,
                expectedRevision: revision
            }, job.signal, options.regionWorker, options.backend);
            if (job.signal.aborted || !dialog.open || !current()) throw new Error(stale);
            result.replaceChildren();
            if (response.type === 'counts') {
                networkStats(response.stats);
                result.append(node('div', t('Region preview unavailable. ', '区域无法预览。') + response.reason, 'ki-sub'));
            } else {
                const report = response.report;
                if (report.documentId !== doc.id || report.revision !== revision || report.units !== units || report.status !== 'verified_checked' || report.sourceIds.length !== ids.length || !report.sourceIds.every((id, i)=>id === ids[i])) throw new Error(stale);
                networkStats(report.stats);
                showRegions(report);
            }
        } catch (error) {
            if (!dialog.open || signal?.aborted) return;
            if (!current() || job.signal.reason instanceof Error && job.signal.reason.message === stale) failed(new Error(stale));
            else if (job.signal.aborted) result.textContent = t('Analysis cancelled.', '已取消分析。');
            else failed(error);
        } finally{
            clearInterval(timer);
            off();
            pending = undefined;
            cancel.replaceWith(run);
        }
    }
    async function calculate() {
        if (busy || !doc) return;
        const followFocus = dialog.matches(':focus-within');
        clear();
        setBusy(true);
        result.textContent = t('Checking…', '正在检查…');
        try {
            if (!current()) throw new Error(stale);
            if (view === 'network') {
                await analyze(followFocus);
            } else if (view === 'contours') {
                const op = operation.value;
                if (units === 'unitless') throw new Error(t('Set drawing units before generating contours.', '请先设置图纸单位，再进行轮廓运算。'));
                if (op === 'offset' && (!Number.isFinite(distance.valueAsNumber) || !distance.valueAsNumber)) {
                    throw new Error(t('Enter a nonzero offset distance.', '请输入非零偏移距离。'));
                }
                const request = {
                    operation: op,
                    units,
                    ids: activeIds(),
                    expectedRevision: revision,
                    ...op === 'offset' ? {
                        distance: distance.valueAsNumber
                    } : {}
                };
                const preview = await previewPlanarContourEdit(doc, request, options.backend);
                if (!dialog.open || !current()) throw new Error(stale);
                result.replaceChildren();
                const rings = preview.contours, holes = rings.filter((r)=>r.hole).length;
                if (!rings.length) {
                    result.textContent = t('Empty result. No contours to create.', '结果为空，没有可生成的轮廓。');
                    return;
                }
                result.append(contourImage(dom, [
                    rings
                ], t('Contour preview', '轮廓预览')).svg);
                stats([
                    [
                        t('Outer rings', '外环'),
                        rings.length - holes
                    ],
                    [
                        t('Holes', '孔洞'),
                        holes
                    ],
                    [
                        t('Area', '面积'),
                        Number(preview.area.toPrecision(8)) + ' ' + unitLabel + '²'
                    ]
                ]);
                if (options.apply) {
                    result.append(node('div', t('Keep the originals and add all rings in one undoable edit.', '保留原图元，新增的全部轮廓可一次撤销。'), 'ki-sub'));
                    approved = {
                        ...request,
                        expectedGeometryDigest: preview.receipt.geometryDigest
                    };
                    run.className = '';
                    foot.append(add);
                }
            } else if (view === 'audit') {
                const findings = auditDrawing(doc);
                result.replaceChildren();
                stats([
                    [
                        t('Errors', '错误'),
                        findings.filter((f)=>f.severity === 'error').length
                    ],
                    [
                        t('Warnings', '警告'),
                        findings.filter((f)=>f.severity === 'warning').length
                    ]
                ]);
                if (findings.some((f)=>f.code === 'audit-truncated')) result.append(node('div', t('Check incomplete. Limit reached.', '已达到检查上限，仍有项目未检查。')));
                issues(findings.map((f)=>f.message + ' ' + f.entityIds.map((id)=>'#' + doc.getObject(id)?.handle).join(', ')));
            } else {
                const check = await verifyDrawingDXF(doc);
                if (!dialog.open || !current()) throw new Error(stale);
                result.replaceChildren();
                stats([
                    [
                        t('Source', '原图元'),
                        check.sourceCount
                    ],
                    [
                        t('Reopened', '重开后'),
                        check.reopenedCount
                    ],
                    [
                        t('Selected checks', '所列检查'),
                        check.ok ? t('Passed', '通过') : t('Review', '需复核')
                    ]
                ]);
                issues(check.issues);
            }
        } catch (error) {
            failed(error);
        } finally{
            setBusy(false);
            if (followFocus && dialog.open && (!dialog.matches(':focus-within') || dialog.matches(':focus'))) {
                const next = result.querySelector('select.ki-region') ?? run;
                next.focus();
            }
        }
    }
    async function commit() {
        if (busy || !approved || !options.apply || !dialog.open) return;
        const request = approved;
        approved = undefined;
        writing = true;
        setBusy(true);
        try {
            if (!current() || signal?.aborted || operation.value !== request.operation || request.operation === 'offset' && distance.valueAsNumber !== request.distance) throw new Error(stale);
            await options.apply(request);
            dialog.close();
        } catch (error) {
            failed(error);
        } finally{
            writing = false;
            setBusy(false);
        }
    }
    for (const key of Object.keys(views)){
        tabs.append(button(views[key], ()=>{
            view = key;
            reset();
        }, key));
    }
    operation.addEventListener('change', reset);
    distance.addEventListener('input', clear);
    dialog.addEventListener('keydown', (event)=>event.stopPropagation());
    dialog.addEventListener('cancel', (event)=>{
        if (writing) event.preventDefault();
    });
    const remove = ()=>{
        pending?.abort();
        signal?.removeEventListener('abort', remove);
        if (dialog.open) dialog.close();
        dialog.remove();
    };
    signal?.addEventListener('abort', remove, {
        once: true
    });
    dialog.addEventListener('close', remove, {
        once: true
    });
    body.append(hint, controls, result);
    foot.append(close, run);
    dialog.lang = zh ? 'zh-CN' : 'en';
    attachStyle(root, dialog);
    dialog.append(head, tabs, body, foot);
    reset();
    tabs.querySelector('[aria-pressed=true]')?.setAttribute('autofocus', '');
    root.append(dialog);
    try {
        dialog.showModal();
    } catch (error) {
        remove();
        throw error;
    }
    if (options.preview && !run.disabled) void calculate();
    return dialog;
}
