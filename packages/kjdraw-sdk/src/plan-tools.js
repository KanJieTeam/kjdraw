// Generated from plan-tools.ts by scripts/build-typescript.mjs. Do not edit directly.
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
.kj-plan [data-plan=apply]{background:#1764cf;color:white}
.kj-plan button:disabled{opacity:.45}
.kj-plan section{display:grid;grid-template-columns:minmax(0,1fr) minmax(240px,34%);gap:16px;margin:14px 0}
.kj-plan aside{max-height:53dvh;overflow:auto;display:flex;gap:9px;flex-direction:column;overflow-wrap:anywhere}
.kj-plan label :is(input,select,textarea){display:block;width:100%;margin-top:3px}
.kj-plan canvas{cursor:crosshair;width:100%;height:clamp(230px,52dvh,490px);display:block;border-radius:8px;background:#0f1e2e}
.kj-plan output{white-space:pre-wrap;display:block;max-height:15dvh;overflow:auto;overflow-wrap:anywhere;margin:10px 0}
.kj-plan footer small{margin-right:auto}
@media(max-width:720px){.kj-plan section{grid-template-columns:1fr}.kj-plan canvas{height:30dvh}.kj-plan aside{max-height:32dvh}}
`;
const sheets = new WeakMap();
function stroke(e) {
    const p = e.payload;
    if (e.type === 'LINE') return [
        {
            points: [
                p.start,
                p.end
            ]
        }
    ];
    if (e.type === 'POINT') return [
        {
            points: [
                p.position
            ]
        }
    ];
    if (e.type === 'CIRCLE') return [
        {
            points: [
                p.center
            ],
            radius: Number(p.radius)
        }
    ];
    if ([
        'LWPOLYLINE',
        'POLYLINE'
    ].includes(e.type)) return [
        {
            points: p.vertices.map((v)=>v.point),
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
    const body = make('section', dialog), canvas = make('canvas', body), fields = make('aside', body);
    canvas.width = 1200;
    canvas.height = 900;
    const ctx = canvas.getContext('2d');
    const status = make('output', dialog);
    status.setAttribute('aria-live', 'polite');
    const footer = make('footer', dialog);
    make('small', footer, t('Gray · source   Green · preview   Orange · issue', '灰色为原图，绿色为预览，橙色为问题或分叉'));
    const run = button(footer, t('Preview', '预览检查'), 'preview');
    const apply = button(footer, t('Apply', '确认应用'), 'apply');
    let generation = 0, commit = null;
    let world;
    let picks;
    let scene = [], ink = [];
    function paint(extra = ink) {
        ink = extra;
        const all = [
            ...scene,
            ...ink
        ];
        let x = Infinity, y = Infinity, u = -Infinity, v = -Infinity;
        for (const s of all)for (const p of s.points){
            const r = s.radius ?? 0;
            x = Math.min(x, p[0] - r);
            y = Math.min(y, p[1] - r);
            u = Math.max(u, p[0] + r);
            v = Math.max(v, p[1] + r);
        }
        if (!all.length) {
            x = y = 0;
            u = v = 100;
        }
        const box = canvas.getBoundingClientRect(), w = box.width || 600, h = box.height || 450;
        canvas.width = Math.round(w * 2);
        canvas.height = Math.round(h * 2);
        const scale = 0.88 * Math.min(w / Math.max(u - x, 1e-5), h / Math.max(v - y, 1e-5));
        const ox = (w - (u - x) * scale) / 2, oy = (h - (v - y) * scale) / 2;
        world = (a, b)=>[
                x + (a - ox) / scale,
                v - (b - oy) / scale
            ];
        ctx.scale(2, 2);
        const path = (points, closed = false)=>{
            for (const [i, p] of points.entries()){
                const a = ox + (p[0] - x) * scale, b = oy + (v - p[1]) * scale;
                if (i) ctx.lineTo(a, b);
                else ctx.moveTo(a, b);
            }
            if (closed) ctx.closePath();
        };
        for (const s of all){
            ctx.strokeStyle = s.marker ? '#ffac49' : s.highlight ? '#4cebbe' : '#99aec5';
            ctx.lineWidth = s.highlight || s.marker ? 2.6 : 1.3;
            ctx.beginPath();
            if (s.points.length === 1) {
                const p = s.points[0];
                ctx.arc(ox + (p[0] - x) * scale, oy + (v - p[1]) * scale, s.radius ? s.radius * scale : s.marker ? 6 : 3, 0, Math.PI * 2);
            } else path(s.points, s.closed);
            for (const p of s.holes ?? [])path(p, true);
            if (s.closed && s.highlight) {
                ctx.fillStyle = '#50edbc30';
                ctx.fill('evenodd');
            }
            ctx.stroke();
        }
    }
    function reset() {
        generation++;
        commit = null;
        apply.disabled = true;
        status.textContent = '';
        paint([]);
    }
    const current = ()=>options.getDocument() === doc && doc.revision === revision && dialog.open && !signal?.aborted;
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
        status.textContent = t('Issues', '问题数') + ' ' + issues.length + '\n' + issues.map((i)=>[
                labels[i.kind],
                i.ids.join(', '),
                '(' + i.location.join(', ') + ')',
                i.area != null ? 'A=' + i.area : '',
                i.distance != null ? 'd=' + i.distance : '',
                i.count != null ? 'n=' + i.count : ''
            ].filter(Boolean).join(' · ')).join('\n');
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
        return el;
    }
    const preferred = options.selection ?? [];
    const choices = (filter)=>rows.filter(filter).sort((a, b)=>Number(preferred.includes(b.id)) - Number(preferred.includes(a.id))).map((e)=>[
                e.id,
                e.type + ' · ' + e.handle + ' · ' + e.id
            ]);
    const layerOptions = layers.map((e)=>[
            e.id,
            e.name ?? e.id
        ]);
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
        inputs.clear();
        picks = undefined;
        const op = Number(operation.value);
        scene = rows.flatMap(stroke);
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
                scene = rows.filter((e)=>!layer.value || op === 37 || e.payload.layerId === layer.value).flatMap(stroke);
                reset();
            };
            if (op !== 37 && op !== 40) input('tol', t('Tolerance', '容差'), op === 39 ? 1 : 0.1);
            if (op === 37) {
                select('other', t('Other layer', '参照图层'), layerOptions, layers[1]?.id);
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
                select('id', t('Parcel', '源面'), choices((e)=>[
                        'LWPOLYLINE',
                        'POLYLINE'
                    ].includes(e.type) && !!e.payload.closed));
                input('edge', t('Edge number from 1', '边序号，从 1 开始'), 1);
                input('dx', 'ΔX', 1);
                input('dy', 'ΔY', 0);
            }
            if (op === 39 || op === 40) {
                const text = input('points', op === 39 ? t('Click start and end, or enter X,Y per row', '点击起终点或逐行输入 X,Y') : t('Click vertices, or enter X,Y per row', '点击轮廓顶点或逐行输入 X,Y'), '', true);
                const route = op === 39 ? select('route', t('Route', '候选路径'), [
                    [
                        '0',
                        t('Shortest', '最短路径')
                    ]
                ]) : null;
                select('target', t('Draw on layer', '生成到图层'), layerOptions, doc.getTable('layers').currentId ?? undefined);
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
                    paint([
                        {
                            points,
                            highlight: true
                        }
                    ]);
                    if (route) {
                        route.value = '0';
                        if (points.length === 2) run.click();
                    }
                };
            }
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
            const target = choices((e)=>[
                    'LINE',
                    'POINT',
                    'CIRCLE'
                ].includes(e.type));
            for(let i = 0; i < count; i++)select('ref' + i, 'ABCD'[i], target, preferred[i] ?? target[i]?.[0]);
            if ([
                'angle',
                'distance',
                'radius',
                'length'
            ].includes(k)) input('value', t('Dimension', '尺寸值'), 1);
            const add = button(fields, t('Add equation', '加入约束组'), 'add');
            add.onclick = ()=>{
                try {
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
            select('source', t('Original', '原件'), choices((e)=>[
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
            kind.onchange = update;
            update();
        }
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
            paint(strokes);
            showIssues(p.issues);
            status.textContent = t('Objects', '图元') + ' ' + (p.create.length + p.update.length) + ' · ' + status.textContent;
            if (strokes.length && !p.issues.some((i)=>i.kind === 'overlap')) commit = ()=>applyPlanEdit(doc, p);
        } else {
            const branch = doc.fork();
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
                write = (d)=>d.transact('Plan array', (tx)=>setPlanArray(tx, id, params), {
                        expectedRevision: revision
                    });
            } else {
                const list = structuredClone(model.constraints);
                const s = solvePlanConstraints(rows, list);
                status.textContent = s.converged ? t('Degrees of freedom ', '自由度 ') + s.degreesOfFreedom + ' · ' + t('Redundant ', '冗余 ') + (s.redundant.join(', ') || '—') : t('Conflict ', '冲突 ') + s.conflicts.join(', ') + ' · ' + t('Try removing ', '建议解除 ') + (s.release.join(', ') || '—');
                if (!s.converged) return;
                write = (d)=>d.transact('Plan constraints', (tx)=>setPlanConstraints(tx, list), {
                        expectedRevision: revision
                    });
            }
            await write(branch);
            if (token !== generation) return;
            const changed = branch.changedRecordIds(doc).flatMap((id)=>{
                const e = branch.getObject(id);
                return e ? stroke(e) : [];
            });
            paint(changed.map((s)=>({
                    ...s,
                    highlight: true
                })));
            if (op === 44) status.textContent = t('Updated copies ', '更新的副本 ') + changed.length;
            commit = ()=>write(doc);
        }
        apply.disabled = !commit || !options.canEdit?.() || !current();
    }
    operation.onchange = configure;
    fields.oninput = ()=>reset();
    fields.onchange = (e)=>{
        reset();
        if (e.target.dataset.plan === 'route') run.click();
    };
    canvas.onclick = (e)=>picks?.(world(e.offsetX, e.offsetY));
    run.onclick = ()=>{
        void preview().catch((e)=>{
            status.textContent = String(e);
        });
    };
    apply.onclick = async ()=>{
        if (!commit || !options.canEdit?.()) return;
        try {
            requireCurrent();
            apply.disabled = true;
            await commit();
            options.onApplied?.();
            dialog.close();
        } catch (e) {
            status.textContent = String(e);
        }
    };
    close.onclick = ()=>dialog.close();
    const remove = ()=>{
        generation++;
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
