// Generated from plan-tools.ts by scripts/build-typescript.mjs. Do not edit directly.
import { planViewport } from './plan-tools-view.js';
export * from './plan-tools-topology.js';
export * from './plan-tools-constraints.js';
export * from './plan-tools-solve.js';
import { inspectPlanNetwork, inspectPlanFaces, inspectPlanLayers, previewPlanEdit, applyPlanEdit } from './plan-tools-topology.js';
import { readPlanModel, setPlanArray, setPlanConstraints } from './plan-tools-constraints.js';
import { solvePlanConstraints } from './plan-tools-solve.js';
const style = `
dialog.kj-plan {width:min(950px,94vw);max-height:91dvh;box-sizing:border-box;overflow:auto;margin:auto;padding:20px;border:1px solid #8195a766;border-radius:12px;background:#fff;color:#192f43;font:14px/1.5 system-ui,sans-serif}
dialog.kj-plan.dark{background:#152532;color:#eef5fc;color-scheme:dark}
.kj-plan::backdrop{background:#06142788}
.kj-plan :is(header,footer){display:flex;align-items:center;flex-wrap:wrap;gap:10px}
.kj-plan h2{font-size:18px;margin:0 auto 0 0}
.kj-plan :is(button,input,select,textarea){font:inherit;box-sizing:border-box;min-width:0;border:1px solid #859bad88;border-radius:6px;padding:6px 9px;background:Canvas;color:CanvasText}
.kj-plan button:not(:disabled){cursor:pointer}
.kj-plan button:not(:disabled):hover{background:#205284;color:white;border-color:#5bc3ff}
.kj-plan [data-plan=apply]{background:#1764cf;color:white}
.kj-plan button:disabled{opacity:.45}
.kj-plan section{display:grid;grid-template-columns:minmax(0,1fr) minmax(240px,34%);gap:16px;margin:14px 0}
.kj-plan aside{max-height:53dvh;overflow:auto;display:flex;gap:9px;flex-direction:column;overflow-wrap:anywhere}
.kj-plan label :is(input,select,textarea){display:block;width:100%;margin-top:3px}
.kj-plan canvas{cursor:crosshair;width:100%;height:clamp(230px,52dvh,490px);display:block;border-radius:8px;background:#0f1e2e}
.kj-plan output{white-space:pre-wrap;display:block;max-height:15dvh;overflow:auto;overflow-wrap:anywhere;margin:10px 0}
.kj-plan canvas{touch-action:none}
.kj-plan nav,.kj-plan .pick-tools{display:flex;align-items:center;gap:5px;flex-wrap:wrap}
.kj-plan nav{margin-top:7px}
.kj-plan nav button,.kj-plan .pick-tools button{padding:4px 8px;font-size:13px}
.kj-plan nav small{font-variant-numeric:tabular-nums;margin-left:auto}
.kj-plan button[aria-pressed=true]{background:#1067b8;color:white;border-color:#398fe1}
.kj-plan .pick-hint{display:block;min-height:22px;margin-top:5px}
.kj-plan .issue-list{display:flex;flex-direction:column;max-height:17dvh;overflow:auto;gap:4px;margin:0 0 12px}
.kj-plan .issue-list button{text-align:left;overflow-wrap:anywhere}
.kj-plan .issue-list:empty{display:none}
.kj-plan .issue-list button[aria-current=true]{border-color:#e18718;box-shadow:inset 3px 0 #e18718}
.kj-plan [data-problem]{border-color:#f58c42}
.kj-plan [data-plan=remove]{text-align:left}
.kj-plan footer small{margin-right:auto}
@media(max-width:720px){.kj-plan section{grid-template-columns:1fr}.kj-plan canvas{height:30dvh}.kj-plan aside{max-height:32dvh}}
`;
const sheets = new WeakMap();
function stroke(e) {
    const p = e.payload;
    const xy = (point)=>{
        const [x, y] = point;
        return [
            x,
            y
        ];
    };
    if (e.type === 'LINE') return [
        {
            points: [
                xy(p.start),
                xy(p.end)
            ]
        }
    ];
    if (e.type === 'POINT') return [
        {
            points: [
                xy(p.position)
            ]
        }
    ];
    if (e.type === 'CIRCLE') return [
        {
            points: [
                xy(p.center)
            ],
            radius: Number(p.radius)
        }
    ];
    if ([
        'LWPOLYLINE',
        'POLYLINE'
    ].includes(e.type)) return [
        {
            points: p.vertices.map((v)=>xy(v.point)),
            closed: !!p.closed
        }
    ];
    return [];
}
export function openPlanToolsPanel(options) {
    const { root, signal } = options, dom = root.ownerDocument;
    const doc = options.getDocument();
    if (!doc || signal?.aborted) throw Error('No active model');
    const revision = doc.revision, rows = doc.listEntities({
        ownerId: doc.modelSpaceId
    }), model = readPlanModel(doc);
    const layers = doc.getTable('layers').records.filter((e)=>!e.erased);
    const t = (en, zh)=>options.locale === 'zh-CN' ? zh : en;
    function make(tag, parent, text = '') {
        const el = dom.createElement(tag);
        el.textContent = text;
        parent.append(el);
        return el;
    }
    const dialog = make('dialog', root);
    dialog.className = 'kj-plan ' + (options.theme ?? 'light');
    const tree = root.getRootNode(), Sheet = dom.defaultView?.CSSStyleSheet;
    if (Sheet && 'adoptedStyleSheets' in tree) {
        let sheet = sheets.get(tree);
        if (!sheet) {
            sheet = new Sheet();
            sheet.replaceSync(style);
            sheets.set(tree, sheet);
        }
        if (!tree.adoptedStyleSheets.includes(sheet)) tree.adoptedStyleSheets = [
            ...tree.adoptedStyleSheets,
            sheet
        ];
    } else make('style', dialog, style);
    const title = t('Topology and constraints', '拓扑与几何约束');
    dialog.setAttribute('aria-label', title);
    const header = make('header', dialog);
    make('h2', header, title);
    const operation = make('select', header);
    operation.dataset.plan = 'operation';
    operation.setAttribute('aria-label', t('Tool', '工具'));
    const names = [
        t('Network nodes', '线网悬端与伪节点'),
        t('Parcel coverage', '面缝隙与重叠'),
        t('Layer rules', '跨层规则'),
        t('Move shared edge', '移动共享边'),
        t('Trace route', '沿线网追踪'),
        t('Avoid overlaps', '避让重叠面'),
        t('Solve geometry', '联立求解'),
        t('Geometry relations', '几何关系'),
        t('Diagnose constraints', '约束诊断'),
        t('Associative array', '关联阵列')
    ];
    names.forEach((s, i)=>make('option', operation, i + 35 + ' · ' + s).value = String(i + 35));
    operation.value = String(options.operation ?? 35);
    const button = (parent, name, key)=>{
        const b = make('button', parent, name);
        b.type = 'button';
        b.dataset.plan = key;
        return b;
    };
    const close = button(header, t('Close', '关闭'), 'close');
    const body = make('section', dialog), plot = make('div', body), canvas = make('canvas', plot), fields = make('aside', body);
    const view = planViewport(canvas);
    const nav = make('nav', plot);
    const fit = button(nav, t('Fit all', '全图'), 'fit');
    const focus = button(nav, t('Fit preview', '查看预览'), 'focus');
    const minus = button(nav, '−', 'zoom-out'), plus = button(nav, '+', 'zoom-in');
    minus.setAttribute('aria-label', t('Zoom out', '缩小'));
    plus.setAttribute('aria-label', t('Zoom in', '放大'));
    const pan = button(nav, t('Pan', '平移'), 'pan');
    const position = make('small', nav);
    const hint = make('small', plot);
    hint.className = 'pick-hint';
    const tools = make('div', plot);
    tools.className = 'pick-tools';
    canvas.setAttribute('aria-label', t('Drawing preview. Wheel to zoom, middle-drag to pan.', '图形预览，滚轮缩放，中键拖动平移'));
    const status = make('output', dialog);
    status.setAttribute('aria-live', 'polite');
    const issuesBox = make('div', dialog);
    issuesBox.className = 'issue-list';
    const footer = make('footer', dialog);
    make('small', footer, t('Gray · drawing   Blue · picked   Green · preview   Orange · issue', '灰色为原图，蓝色为已选，绿色为预览，橙色为问题或分叉'));
    const run = button(footer, t('Preview', '预览检查'), 'preview');
    const apply = button(footer, t('Apply', '确认应用'), 'apply');
    let generation = 0, commit = null;
    let picks;
    const geometry = rows.flatMap((e)=>stroke(e).map((s)=>({
                ...s,
                id: e.id
            })));
    const rowById = new Map(rows.map((e)=>[
            e.id,
            e
        ]));
    let scene = geometry, ink = [], accents = [], cursor = [];
    let mode = '', panning = false;
    const allowed = new Map();
    const modes = new Map();
    const setMode = (key)=>{
        mode = key;
        panning = false;
        cursor = [];
        pan.setAttribute('aria-pressed', 'false');
        canvas.style.cursor = 'crosshair';
        for (const [id, m] of modes)m.button.setAttribute('aria-pressed', String(id === key));
        hint.textContent = modes.get(key)?.tip ?? '';
        paint();
    };
    function pickMode(id, label, tip) {
        const b = button(tools, label, 'pick-' + id);
        modes.set(id, {
            button: b,
            tip
        });
        b.onclick = ()=>{
            if ([
                'layer',
                'other',
                'target'
            ].includes(id)) {
                scene = geometry;
                view.fit(scene);
            } else if (isLayerMode()) {
                restoreScene();
                view.fit(scene);
            }
            setMode(id);
        };
        return b;
    }
    function paint(extra = ink) {
        ink = extra;
        const all = [
            ...scene,
            ...accents,
            ...ink,
            ...cursor
        ];
        focus.disabled = !ink.length && !accents.length;
        view.draw(all);
    }
    function fitView() {
        view.fit([
            ...scene,
            ...ink
        ]);
        paint();
    }
    fit.onclick = fitView;
    focus.onclick = ()=>{
        view.fit(ink.length ? ink : accents);
        paint();
    };
    minus.onclick = ()=>{
        view.zoom(0.65);
        paint();
    };
    plus.onclick = ()=>{
        view.zoom(1.55);
        paint();
    };
    pan.onclick = ()=>{
        if (panning) {
            setMode(mode);
            return;
        }
        panning = true;
        cursor = [];
        paint();
        canvas.style.cursor = 'grab';
        pan.setAttribute('aria-pressed', 'true');
        hint.textContent = t('Drag to pan. Click Pan again to pick.', '拖动平移，再次点击“平移”恢复点选。');
    };
    canvas.onwheel = (e)=>{
        e.preventDefault();
        view.zoom(e.deltaY < 0 ? 1.25 : 0.8, e.offsetX, e.offsetY);
        paint();
    };
    function reset() {
        generation++;
        commit = null;
        apply.disabled = true;
        status.textContent = '';
        issuesBox.replaceChildren();
        cursor = [];
        accents = [];
        for (const item of fields.querySelectorAll('[data-problem]'))item.removeAttribute('data-problem');
        updateAccents();
        paint([]);
    }
    const current = ()=>options.getDocument() === doc && doc.revision === revision && dialog.open && dialog.isConnected && !signal?.aborted;
    let editEpoch = 0;
    const onHostChange = ()=>{
        if (!current() || !options.canEdit?.()) editEpoch++;
    };
    root.addEventListener('kjdraw:document', onHostChange);
    root.addEventListener('kjdraw:space', onHostChange);
    const requireCurrent = ()=>{
        if (!current()) throw Error(t('Drawing changed. Reopen this tool.', '图纸已变化，请重新打开工具。'));
    };
    function showIssues(issues) {
        const labels = {
            dangle: t('Dangle', '悬端'),
            overshoot: t('Overshoot', '冲出端'),
            undershoot: t('Undershoot', '未接通'),
            pseudo: t('Pseudo node', '伪节点'),
            gap: t('Gap', '缝隙'),
            overlap: t('Overlap', '重叠'),
            pointCount: t('Point count', '点数异常'),
            excluded: t('Excluded area', '互斥区重叠')
        };
        status.textContent = t('Issues', '问题数') + ' ' + issues.length;
        const describe = (i)=>[
                labels[i.kind],
                i.ids.map((id)=>rowById.get(id)?.handle ?? id).join(', '),
                '(' + i.location.join(', ') + ')',
                i.area != null ? 'A=' + i.area : '',
                i.distance != null ? 'd=' + i.distance : '',
                i.count != null ? 'n=' + i.count : ''
            ].filter(Boolean).join(' · ');
        if (issues.length) status.textContent += ' · ' + [
            ...new Set(issues.map((i)=>labels[i.kind]))
        ].join(' / ');
        const renderPage = (offset = 0)=>{
            const end = Math.min(offset + 100, issues.length);
            for(let n = offset; n < end; n++){
                const i = issues[n];
                const item = button(issuesBox, n + 1 + ' · ' + describe(i), 'issue');
                item.title = t('Zoom to affected entities', '定位问题并突出涉及的图元');
                item.onclick = ()=>{
                    issuesBox.querySelector('[aria-current]')?.removeAttribute('aria-current');
                    item.setAttribute('aria-current', 'true');
                    const affected = geometry.filter((s)=>s.id && i.ids.includes(s.id));
                    accents = [
                        ...affected.map((s)=>({
                                ...s,
                                accent: true
                            })),
                        {
                            points: [
                                i.location
                            ],
                            marker: true,
                            accent: true,
                            label: String(n + 1)
                        }
                    ];
                    view.fit(affected, i.location);
                    paint();
                    hint.textContent = describe(i);
                };
            }
            if (end < issues.length) {
                const next = button(issuesBox, t('More issues', '更多问题'), 'more');
                next.onclick = ()=>{
                    next.remove();
                    renderPage(end);
                };
            }
        };
        renderPage();
        paint([
            ...ink,
            ...issues.map((i)=>({
                    points: [
                        i.location
                    ],
                    marker: true
                }))
        ]);
    }
    const inputs = new Map();
    const value = (key)=>inputs.get(key).value;
    const num = (key)=>{
        if (!value(key).trim() || !Number.isFinite(Number(value(key)))) throw Error(t('Check value for ', '请检查数值 ') + key);
        return Number(value(key));
    };
    function input(key, label, initial, multi = false) {
        const host = make('label', fields, label);
        const el = multi ? make('textarea', host) : make('input', host);
        if (!multi && typeof initial === 'number') {
            el.setAttribute('type', 'number');
            el.setAttribute('step', 'any');
        }
        el.value = String(initial);
        el.dataset.plan = key;
        inputs.set(key, el);
        return el;
    }
    function select(key, label, entries, initial) {
        const el = make('select', make('label', fields, label));
        for (const [id, text] of entries)make('option', el, text).value = id;
        if (initial && entries.some((r)=>r[0] === initial)) el.value = initial;
        el.dataset.plan = key;
        inputs.set(key, el);
        allowed.set(key, new Set(entries.map((r)=>r[0])));
        return el;
    }
    const preferred = options.selection ?? [];
    const preferredSet = new Set(preferred);
    const choices = (filter)=>rows.filter(filter).sort((a, b)=>Number(preferredSet.has(b.id)) - Number(preferredSet.has(a.id))).map((e)=>[
                e.id,
                e.type + ' · ' + e.handle + ' · ' + e.id
            ]);
    const layerOptions = layers.map((e)=>[
            e.id,
            e.name ?? e.id
        ]);
    const instances = new Set(model.arrays.flatMap((a)=>a.instances));
    const selectable = new Set(rows.filter((e)=>!instances.has(e.id)).map((e)=>e.id));
    const layerName = new Map(layers.map((e)=>[
            e.id,
            e.name ?? e.id
        ]));
    const setInput = (key, v)=>{
        inputs.get(key).value = String(v);
    };
    const isLayerMode = ()=>[
            'layer',
            'other',
            'target'
        ].includes(mode);
    const defaultMode = ()=>modes.keys().next().value ?? '';
    function restoreScene() {
        const layer = inputs.get('layer')?.value;
        scene = layer ? geometry.filter((s)=>{
            const l = rowById.get(s.id).payload.layerId;
            return l === layer || operation.value === '37' && l === inputs.get('other')?.value;
        }) : geometry;
    }
    function updateAccents() {
        accents = [];
        if (inputs.has('edge')) {
            const s = geometry.find((s)=>s.id === value('id'));
            const j = Number(value('edge')) - 1;
            if (s?.points[j]) accents.push({
                points: [
                    s.points[j],
                    s.points[(j + 1) % s.points.length]
                ],
                accent: true,
                label: '#' + (j + 1)
            });
        }
        for (const [key, el] of inputs)if (key.startsWith('ref') || key === 'source') {
            const s = geometry.find((s)=>s.id === el.value);
            if (s) accents.push({
                ...s,
                accent: true,
                label: key === 'source' ? t('Source', '原件') : 'ABCD'[Number(key.slice(3))]
            });
        }
        if (inputs.get('arrayKind')?.value === 'polar') {
            const p = [
                Number(value('cx')),
                Number(value('cy'))
            ];
            if (p.every(Number.isFinite)) accents.push({
                points: [
                    p
                ],
                accent: true,
                label: t('Centre', '中心')
            });
        }
        if (inputs.get('points')?.value.trim()) {
            try {
                const points = readPoints();
                accents.push({
                    points,
                    closed: operation.value === '40' && points.length >= 3,
                    ghost: true
                });
                for (const p of points)accents.push({
                    points: [
                        p
                    ],
                    accent: true
                });
            } catch  {}
        }
    }
    function selectableAt(id) {
        const row = rowById.get(id);
        if (isLayerMode()) return true;
        if (mode === 'edge') return [
            'LWPOLYLINE',
            'POLYLINE'
        ].includes(row.type) && !!row.payload.closed;
        if (mode === 'points') return [
            'LWPOLYLINE',
            'POLYLINE',
            'LINE'
        ].includes(row.type);
        if (mode === 'source' || mode.startsWith('ref')) return allowed.get(mode)?.has(id) ?? false;
        return true;
    }
    function pickObject(p, hit) {
        if (mode === 'points') {
            picks?.(hit?.point ?? p);
            return;
        }
        if (mode === 'centre') {
            const q = hit?.point ?? p;
            setInput('cx', q[0]);
            setInput('cy', q[1]);
            reset();
            return;
        }
        if (!mode) return;
        if (!hit) {
            hint.textContent = t('Click closer to an eligible object.', '请靠近可选对象的轮廓或圆心点取。');
            return;
        }
        const row = rowById.get(hit.id);
        if (isLayerMode()) {
            const layerId = row.payload.layerId;
            if (!layerId) return;
            setInput(mode, layerId);
            inputs.get(mode).dispatchEvent(new Event('change', {
                bubbles: true
            }));
            restoreScene();
            reset();
            view.fit(scene);
            setMode(defaultMode());
            hint.textContent = t('Picked layer ', '选中图层 ') + (layerName.get(layerId) ?? layerId);
        } else if (mode === 'edge') {
            setInput('id', hit.id);
            setInput('edge', hit.index + 1);
            reset();
            hint.textContent = t('Drag the highlighted edge or set ΔX and ΔY.', '拖动高亮边，或填写 ΔX、ΔY。');
        } else if (mode === 'source' || mode.startsWith('ref')) {
            setInput(mode, hit.id);
            const next = mode.startsWith('ref') ? 'ref' + (Number(mode.slice(3)) + 1) : 'source';
            reset();
            setMode(modes.has(next) ? next : defaultMode());
        }
    }
    const cNames = {
        equalLength: t('Equal length', '等长'),
        equalRadius: t('Equal radius', '等半径'),
        equalAngle: t('Equal angle AB = CD', '等角 AB = CD'),
        symmetric: t('Symmetric centres about C', '中心关于直线 C 对称'),
        length: t('Length', '长度'),
        angle: t('Angle in degrees', '有向角度数'),
        radius: t('Radius', '半径'),
        parallel: t('Parallel', '平行'),
        perpendicular: t('Perpendicular', '垂直'),
        horizontal: t('Horizontal', '水平'),
        vertical: t('Vertical', '竖直'),
        distance: t('Centre distance', '中心距'),
        coincident: t('Coincident centres', '中心重合'),
        join: t('End A to start B', 'A 终点接 B 起点'),
        fix: t('Fix entity', '固定对象')
    };
    let arrayId = '', constraintKind = 'equalLength';
    function configure() {
        fields.replaceChildren();
        modes.clear();
        tools.replaceChildren();
        accents = [];
        cursor = [];
        inputs.clear();
        allowed.clear();
        picks = undefined;
        const op = Number(operation.value);
        gesture = undefined;
        scene = geometry;
        view.fit(scene);
        reset();
        if (op <= 40) {
            const layer = select('layer', t('Source layer', '检查或避让图层'), op === 37 ? layerOptions : [
                [
                    '',
                    t('All layers', '全部图层')
                ],
                ...layerOptions
            ]);
            make('small', fields, t('Straight XY segments and polylines. Closed polylines define parcels.', '支持 XY 直线与直段多段线。面取闭合多段线。'));
            layer.onchange = ()=>{
                restoreScene();
                if (op === 38) {
                    const list = inputs.get('id');
                    for (const option of list.options)option.disabled = !!layer.value && rowById.get(option.value)?.payload.layerId !== layer.value;
                    if (list.selectedOptions[0]?.disabled) list.value = [
                        ...list.options
                    ].find((o)=>!o.disabled)?.value ?? '';
                }
                view.fit(scene);
                reset();
            };
            if (op !== 37 && op !== 40) input('tol', t('Tolerance', '容差'), op === 39 ? 1 : 0.1);
            if (op === 37) {
                const other = select('other', t('Other layer', '参照图层'), layerOptions, layers[1]?.id);
                other.onchange = ()=>{
                    restoreScene();
                    view.fit(scene);
                };
                select('rule', t('Rule', '规则'), [
                    [
                        'onePoint',
                        t('Exactly one point', '每面恰好一个点')
                    ],
                    [
                        'containsPoint',
                        t('At least one point', '每面至少一个点')
                    ],
                    [
                        'exclusive',
                        t('No overlapping faces', '两层面互斥')
                    ]
                ]);
            }
            if (op === 38) {
                pickMode('edge', t('Pick edge', '点取共边'), t('Click a shared edge or drag it to preview.', '单击共边选中，拖动共边可预览位移。'));
                select('id', t('Parcel', '源面'), choices((e)=>[
                        'LWPOLYLINE',
                        'POLYLINE'
                    ].includes(e.type) && !!e.payload.closed));
                input('edge', t('Edge number from 1', '边序号，从 1 开始'), 1);
                input('dx', 'ΔX', 1);
                input('dy', 'ΔY', 0);
            }
            if (op === 39 || op === 40) {
                pickMode('points', op === 39 ? t('Trace', '点取路径') : t('Sketch', '点取顶点'), op === 39 ? t('Click start and end on the network.', '在线网上点取起点和终点。') : t('Click vertices, then preview the clipped area.', '依次点取顶点，完成后点击预览检查。'));
                const text = input('points', op === 39 ? t('Click start and end, or enter X,Y per row', '点击起终点或逐行输入 X,Y') : t('Click vertices, or enter X,Y per row', '点击轮廓顶点或逐行输入 X,Y'), '', true);
                const route = op === 39 ? select('route', t('Route', '候选路径'), [
                    [
                        '0',
                        t('Shortest', '最短路径')
                    ]
                ]) : null;
                select('target', t('Draw on layer', '生成到图层'), layerOptions, doc.getTable('layers').currentId ?? undefined);
                const back = button(fields, t('Undo last pick', '撤回上一点'), 'back');
                back.onclick = ()=>{
                    text.value = text.value.trim().split('\n').slice(0, -1).join('\n');
                    reset();
                };
                const clear = button(fields, t('Clear picks', '清空点选'), 'clear');
                clear.onclick = ()=>{
                    text.value = '';
                    reset();
                };
                picks = (p)=>{
                    if (op === 39 && text.value.trim().split('\n').length >= 2) text.value = '';
                    text.value += (text.value ? '\n' : '') + p.join(',');
                    reset();
                    const points = readPoints();
                    if (route) {
                        route.value = '0';
                        if (points.length === 2) run.click();
                    }
                };
            }
            pickMode('layer', t('Pick layer', '点取图层'), t('Click an object to use its layer.', '点击图元，使用它所在的图层。'));
            if (op === 37) pickMode('other', t('Pick reference', '点取参照层'), t('Click an object on the reference layer.', '点击参照图层中的图元。'));
            if (op === 39 || op === 40) pickMode('target', t('Pick output', '点取输出层'), t('Click an object on the output layer.', '点击输出图层中的图元。'));
        } else if (op <= 43) {
            const kind = select('kind', t('Constraint', '约束'), Object.entries(cNames), constraintKind);
            kind.onchange = ()=>{
                constraintKind = kind.value;
                configure();
            };
            const k = constraintKind;
            const count = k === 'equalAngle' ? 4 : k === 'symmetric' ? 3 : [
                'length',
                'radius',
                'fix',
                'horizontal',
                'vertical'
            ].includes(k) ? 1 : 2;
            for(let i = 0; i < count; i++){
                const types = [
                    'radius',
                    'equalRadius'
                ].includes(k) ? [
                    'CIRCLE'
                ] : [
                    'fix',
                    'distance',
                    'coincident'
                ].includes(k) || k === 'symmetric' && i < 2 ? [
                    'POINT',
                    'LINE',
                    'CIRCLE'
                ] : [
                    'LINE'
                ];
                const target = choices((e)=>selectable.has(e.id) && types.includes(e.type));
                const letter = 'ABCD'[i];
                select('ref' + i, letter, target, target.find((item)=>item[0] === preferred[i])?.[0] ?? target[i]?.[0]);
                pickMode('ref' + i, t('Pick ', '点取 ') + letter, t('Click an object for ', '在图上点取 ') + letter + ' · ' + types.join(' / '));
            }
            if ([
                'angle',
                'distance',
                'radius',
                'length'
            ].includes(k)) input('value', t('Dimension', '尺寸值'), 1);
            const add = button(fields, t('Add equation', '加入约束组'), 'add');
            add.onclick = ()=>{
                try {
                    if (Array.from({
                        length: count
                    }, (_, i)=>value('ref' + i)).some((id)=>!id)) throw Error(t('Select valid references first.', '请先选取可用的约束对象。'));
                    let n = 1;
                    while(model.constraints.some((c)=>c.id === 'C' + n))n++;
                    model.constraints.push({
                        id: 'C' + n,
                        kind: k,
                        entities: Array.from({
                            length: count
                        }, (_, i)=>value('ref' + i)),
                        ...inputs.has('value') ? {
                            value: num('value')
                        } : {}
                    });
                    configure();
                } catch (e) {
                    status.textContent = String(e);
                }
            };
            make('small', fields, t('Preview solves the whole list. Click a row to remove it.', '预览时联立求解下方整组约束。点击条目可移除。'));
            for (const [i, c] of model.constraints.entries()){
                button(fields, '× ' + c.id + ' · ' + cNames[c.kind] + ' ' + (c.value ?? '') + ' · ' + c.entities.map((id)=>doc.getObject(id)?.handle ?? id).join(', '), 'remove').onclick = ()=>{
                    model.constraints.splice(i, 1);
                    configure();
                };
            }
        } else {
            const array = select('array', t('Array', '阵列'), [
                [
                    '',
                    t('New array', '新建阵列')
                ],
                ...model.arrays.map((a)=>[
                        a.id,
                        a.id
                    ])
            ], arrayId);
            array.onchange = ()=>{
                arrayId = array.value;
                configure();
            };
            const old = model.arrays.find((a)=>a.id === arrayId);
            let n = 1;
            while(model.arrays.some((a)=>a.id === 'A' + n))n++;
            input('name', t('Name', '名称'), arrayId || 'A' + n).disabled = !!old;
            select('source', t('Original', '原件'), choices((e)=>selectable.has(e.id) && [
                    'LINE',
                    'CIRCLE',
                    'POINT',
                    'LWPOLYLINE',
                    'POLYLINE'
                ].includes(e.type)), old?.source).disabled = !!old;
            const kind = select('arrayKind', t('Type', '类型'), [
                [
                    'rectangular',
                    t('Rectangular', '矩形')
                ],
                [
                    'polar',
                    t('Polar', '极轴')
                ]
            ], old?.kind);
            const update = ()=>{
                modes.clear();
                tools.replaceChildren();
                if (!old) pickMode('source', t('Pick original', '点取原件'), t('Click a line, polyline, point or circle.', '点击直线、多段线、点、圆周或圆心选取原件。'));
                if (kind.value === 'polar') pickMode('centre', t('Pick centre', '点取中心'), t('Click the rotation centre.', '在图上点取旋转中心。'));
                while(fields.lastElementChild !== kind.parentElement)fields.lastElementChild.remove();
                if (kind.value === 'polar') {
                    const p = old?.kind === 'polar' ? old : null;
                    input('count', t('Count including original', '数量，含原件'), p?.count ?? 4);
                    input('step', t('Angle step in degrees', '步进角度数'), p?.stepDegrees ?? 90);
                    input('cx', t('Centre X', '中心 X'), p?.center[0] ?? 0);
                    input('cy', t('Centre Y', '中心 Y'), p?.center[1] ?? 0);
                } else {
                    const p = old?.kind === 'rectangular' ? old : null;
                    input('rows', t('Rows', '行'), p?.rows ?? 2);
                    input('columns', t('Columns', '列'), p?.columns ?? 3);
                    input('dx', 'ΔX', p?.dx ?? 10);
                    input('dy', 'ΔY', p?.dy ?? 10);
                }
                if (old) select('action', t('Action', '操作'), [
                    [
                        'update',
                        t('Update', '更新')
                    ],
                    [
                        'detach',
                        t('Detach and keep copies', '解除关联，保留副本')
                    ]
                ]);
            };
            kind.onchange = ()=>{
                update();
                reset();
                setMode(defaultMode());
            };
            update();
        }
        restoreScene();
        view.fit(scene);
        updateAccents();
        setMode(defaultMode());
    }
    const readPoints = ()=>value('points').trim().split(/\r?\n/).map((s)=>{
            const pair = s.trim().split(/[,，\s]+/);
            if (pair.length !== 2 || !pair.every((x)=>x && Number.isFinite(Number(x)))) throw Error(t('Expected X,Y per line', '请逐行输入 X,Y'));
            return pair.map(Number);
        });
    async function preview() {
        requireCurrent();
        reset();
        const token = generation, op = Number(operation.value);
        const epoch = editEpoch;
        const editable = ()=>epoch === editEpoch && token === generation && current() && options.canEdit?.() === true;
        const scope = {
            layerId: inputs.has('layer') ? value('layer') : '',
            tolerance: inputs.has('tol') ? num('tol') : 0.1,
            ...options.backend ? {
                backend: options.backend
            } : {}
        };
        if (op <= 37) {
            const issues = await (op === 35 ? inspectPlanNetwork(rows, scope) : op === 36 ? inspectPlanFaces(rows, scope) : inspectPlanLayers(rows, {
                ...scope,
                otherLayerId: value('other'),
                rule: value('rule')
            }));
            if (token === generation) showIssues(issues);
        } else if (op <= 40) {
            let edit;
            if (op === 38) edit = {
                kind: 'moveEdge',
                id: value('id'),
                edge: num('edge') - 1,
                delta: [
                    num('dx'),
                    num('dy')
                ]
            };
            else if (op === 39) {
                const points = readPoints();
                if (points.length !== 2) throw Error(t('Pick two points', '请选择两个点'));
                edit = {
                    kind: 'trace',
                    start: points[0],
                    end: points[1],
                    candidate: num('route'),
                    targetLayerId: value('target')
                };
            } else edit = {
                kind: 'avoid',
                points: readPoints(),
                targetLayerId: value('target')
            };
            const p = await previewPlanEdit(doc, edit, scope);
            if (token !== generation) return;
            const strokes = [
                ...p.create.map((f)=>({
                        ...f,
                        highlight: true
                    })),
                ...p.update.map((f)=>({
                        ...f,
                        closed: true,
                        highlight: true
                    }))
            ];
            if (edit.kind === 'trace') {
                const route = inputs.get('route');
                route.replaceChildren();
                for (const [i, r] of p.routes.entries())make('option', route, i + 1 + ' · ' + r.length.toFixed(4)).value = String(i);
                route.value = String(edit.candidate);
                strokes.push(...p.routes[edit.candidate].branches.map((q)=>({
                        points: [
                            q
                        ],
                        marker: true
                    })));
            }
            if (strokes.length) view.fit([
                ...scene,
                ...strokes
            ]);
            paint(strokes);
            showIssues(p.issues);
            status.textContent = t('Objects', '图元') + ' ' + (p.create.length + p.update.length) + ' · ' + status.textContent;
            if (strokes.length && !p.issues.some((i)=>i.kind === 'overlap')) commit = ()=>applyPlanEdit(doc, p, editable);
        } else {
            const branch = doc.fork();
            const checkWrite = (target)=>{
                if (target !== branch && !editable()) throw Error(t('Preview expired. Review the edit again.', '预览已失效，请重新检查。'));
            };
            let write;
            if (op === 44) {
                const source = value('source'), id = value('name');
                const params = inputs.has('action') && value('action') === 'detach' ? null : value('arrayKind') === 'polar' ? {
                    kind: 'polar',
                    source,
                    count: num('count'),
                    center: [
                        num('cx'),
                        num('cy')
                    ],
                    stepDegrees: num('step')
                } : {
                    kind: 'rectangular',
                    source,
                    rows: num('rows'),
                    columns: num('columns'),
                    dx: num('dx'),
                    dy: num('dy')
                };
                write = (d)=>d.transact('Plan array', (tx)=>{
                        checkWrite(d);
                        return setPlanArray(tx, id, params);
                    }, {
                        expectedRevision: revision
                    });
            } else {
                const list = structuredClone(model.constraints);
                if (!list.length && !readPlanModel(doc).constraints.length) throw Error(t('Add an equation before previewing.', '请先点击“加入约束组”，再预览求解。'));
                const s = solvePlanConstraints(rows, list);
                status.textContent = s.converged ? t('Degrees of freedom ', '自由度 ') + s.degreesOfFreedom + ' · ' + t('Redundant ', '冗余 ') + (s.redundant.join(', ') || '—') : t('Conflict ', '冲突 ') + s.conflicts.join(', ') + ' · ' + t('Try removing ', '建议解除 ') + (s.release.join(', ') || '—');
                const problems = new Set(s.converged ? s.redundant : s.conflicts);
                const involved = new Set(list.filter((c)=>problems.has(c.id)).flatMap((c)=>c.entities));
                fields.querySelectorAll('[data-plan=remove]').forEach((b, i)=>{
                    if (problems.has(list[i].id)) b.setAttribute('data-problem', '');
                });
                if (!s.converged) {
                    const marks = geometry.filter((s)=>s.id && involved.has(s.id)).map((s)=>({
                            ...s,
                            marker: true
                        }));
                    if (marks.length) view.fit(marks);
                    paint(marks);
                    return;
                }
                write = (d)=>d.transact('Plan constraints', (tx)=>{
                        checkWrite(d);
                        return setPlanConstraints(tx, list);
                    }, {
                        expectedRevision: revision
                    });
            }
            await write(branch);
            if (token !== generation) return;
            const changed = branch.changedRecordIds(doc).flatMap((id)=>{
                const e = branch.getObject(id);
                return e ? stroke(e) : [];
            });
            view.fit([
                ...scene,
                ...changed
            ]);
            paint(changed.map((s)=>({
                    ...s,
                    highlight: true
                })));
            if (op === 44) status.textContent = t('Updated copies ', '更新的副本 ') + changed.length;
            commit = ()=>write(doc);
        }
        apply.disabled = !commit || !options.canEdit?.() || !current();
        if (commit && !options.canEdit?.()) status.textContent += ' · ' + t('Read-only preview', '只读预览');
    }
    operation.onchange = configure;
    fields.oninput = ()=>reset();
    fields.onchange = (e)=>{
        reset();
        if (e.target.dataset.plan === 'route') run.click();
    };
    let gesture;
    const location = (e)=>view.world(e.offsetX, e.offsetY);
    const near = (p)=>view.hit(scene, p, selectableAt, mode === 'points' || mode === 'centre');
    canvas.onpointerdown = (e)=>{
        if (gesture || ![
            0,
            1
        ].includes(e.button)) return;
        const start = location(e);
        gesture = {
            pointerId: e.pointerId,
            x: e.offsetX,
            y: e.offsetY,
            start,
            hit: near(start),
            pan: panning || e.button === 1 || e.shiftKey
        };
        canvas.setPointerCapture(e.pointerId);
        if (gesture.pan) canvas.style.cursor = 'grabbing';
    };
    canvas.onpointermove = (e)=>{
        const p = location(e);
        position.textContent = p.map((n)=>Number(n.toFixed(5))).join(', ');
        if (gesture?.pan) {
            view.pan(e.offsetX - gesture.x, e.offsetY - gesture.y);
            gesture.x = e.offsetX;
            gesture.y = e.offsetY;
            paint();
            return;
        }
        if (panning) return;
        cursor = [];
        const hit = gesture?.hit ?? near(p);
        if (mode === 'edge' && hit?.endpoints) {
            const points = hit.endpoints;
            if (gesture) {
                const [dx, dy] = [
                    p[0] - gesture.start[0],
                    p[1] - gesture.start[1]
                ];
                cursor = [
                    {
                        points: points.map(([x, y])=>[
                                x + dx,
                                y + dy
                            ]),
                        highlight: true
                    }
                ];
            } else cursor = [
                {
                    points,
                    accent: true,
                    label: '#' + (hit.index + 1)
                }
            ];
        } else if (mode === 'points') {
            const q = hit?.point ?? p;
            cursor = [
                {
                    points: [
                        q
                    ],
                    marker: true
                }
            ];
            if (value('points').trim()) try {
                const previous = readPoints();
                if (operation.value === '40' || previous.length === 1) cursor.push({
                    points: [
                        previous.at(-1),
                        q
                    ],
                    ghost: true
                });
            } catch  {}
        } else if (hit) {
            const item = scene.find((s)=>s.id === hit.id);
            const e = rowById.get(hit.id);
            if (item) cursor = [
                {
                    ...item,
                    accent: true,
                    label: isLayerMode() ? layerName.get(e.payload.layerId ?? '') ?? '' : e.handle
                }
            ];
        }
        paint();
    };
    canvas.onpointerup = (e)=>{
        if (!gesture || gesture.pointerId !== e.pointerId) return;
        const drag = gesture;
        gesture = undefined;
        cursor = [];
        const draggingEdge = mode === 'edge';
        canvas.style.cursor = panning ? 'grab' : 'crosshair';
        if (drag.pan) {
            paint();
            return;
        }
        const p = location(e);
        try {
            pickObject(p, drag.hit);
            if (draggingEdge && drag.hit && Math.hypot(e.offsetX - drag.x, e.offsetY - drag.y) > 3) {
                setInput('dx', Number((p[0] - drag.start[0]).toPrecision(12)));
                setInput('dy', Number((p[1] - drag.start[1]).toPrecision(12)));
                run.click();
            }
        } catch (e) {
            status.textContent = String(e);
        }
        paint();
    };
    canvas.onpointercancel = ()=>{
        gesture = undefined;
        cursor = [];
        paint();
    };
    canvas.onpointerleave = ()=>{
        if (!gesture) {
            cursor = [];
            paint();
        }
    };
    const observer = new ResizeObserver(()=>{
        if (dialog.open) paint();
    });
    observer.observe(canvas);
    run.onclick = ()=>{
        const pending = preview();
        const token = generation;
        void pending.catch((e)=>{
            if (token === generation) status.textContent = String(e);
        });
    };
    apply.onclick = async ()=>{
        if (!commit) return;
        if (!options.canEdit?.()) {
            apply.disabled = true;
            status.textContent = t('Read-only preview', '只读预览');
            return;
        }
        try {
            requireCurrent();
            apply.disabled = true;
            const write = commit;
            commit = null;
            await write();
            options.onApplied?.();
            dialog.close();
        } catch (e) {
            status.textContent = String(e);
        }
    };
    close.onclick = ()=>dialog.close();
    const remove = ()=>{
        generation++;
        root.removeEventListener('kjdraw:document', onHostChange);
        root.removeEventListener('kjdraw:space', onHostChange);
        observer.disconnect();
        dialog.remove();
        signal?.removeEventListener('abort', remove);
    };
    signal?.addEventListener('abort', remove, {
        once: true
    });
    dialog.addEventListener('close', remove, {
        once: true
    });
    dialog.showModal();
    configure();
    return dialog;
}
