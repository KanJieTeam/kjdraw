// Generated from drafting-extras.ts by scripts/build-typescript.mjs. Do not edit directly.
import { KJCanvasRenderer } from './canvas-renderer.js';
import { KJ_SNAP_MODES, getDocumentSnapSettings } from './snapping.js';
import { sceneCursor } from './snap-scene.js';
import { parseDraftCoordinate } from './drafting.js';
import { check, xy } from './drafting-extras-geometry.js';
import { draftingCoordinate, draftingSnap, getDraftingSnaps, setDraftingSnaps, previewDraftingExtra, applyDraftingExtra } from './drafting-extras-edit.js';
export * from './drafting-extras-edit.js';
export { createSpurGear, registerSpurGearPlugin, precisionCandidates } from './drafting-extras-geometry.js';
const names = {
    12: [
        '连续轮廓',
        'Chain selection'
    ],
    13: [
        '反选',
        'Invert selection'
    ],
    14: [
        '图层捕捉',
        'Layer snaps'
    ],
    15: [
        '端点定距',
        'Distance snap'
    ],
    16: [
        '等分点',
        'Division snap'
    ],
    17: [
        '相对零点',
        'Relative origin'
    ],
    18: [
        '格式刷',
        'Match properties'
    ],
    19: [
        '两点对齐',
        'Two-pair alignment'
    ],
    20: [
        '等分刻度',
        'Division marks'
    ],
    21: [
        '移动并旋转',
        'Move and rotate'
    ],
    22: [
        '双中心旋转复制',
        'Orbit and spin'
    ],
    24: [
        '角平分线',
        'Angle bisector'
    ],
    25: [
        '两圆公切线',
        'Common tangents'
    ],
    26: [
        '垂线切圆',
        'Perpendicular tangent'
    ],
    27: [
        '两点定半径圆',
        'Two points and radius'
    ],
    28: [
        '三圆相切',
        'Tangent to three circles'
    ],
    29: [
        '两圆相切过点',
        'Two circles and a point'
    ],
    30: [
        '续接切弧',
        'Tangent continuation'
    ],
    31: [
        '条件椭圆',
        'Ellipse constructions'
    ],
    32: [
        '徒手曲线',
        'Freehand'
    ],
    33: [
        '函数与参数曲线',
        'Parametric curve'
    ],
    34: [
        '渐开线齿轮',
        'Involute gear'
    ]
};
const css = `
dialog.kj-extra{background:var(--surface,#fff);color:var(--text,#142637);border:1px solid var(--border,#7898ac);width:min(1120px,94vw);max-height:92vh;overflow:auto;border-radius:10px;padding:16px;box-sizing:border-box;margin:auto;font:14px/1.5 system-ui}
.kj-extra::backdrop{background:#071b2e77}
.kj-extra :is(header,footer,nav){display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.kj-extra header strong{font-size:17px}.kj-extra header button,.kj-extra footer button:last-child{margin-left:auto}
.kj-extra section{display:grid;grid-template-columns:minmax(0,1fr) 304px;gap:16px;margin:14px 0}
.kj-extra aside{max-height:60vh;overflow:auto;overflow-wrap:anywhere;display:flex;flex-direction:column;gap:9px}
.kj-extra canvas{width:100%;height:clamp(260px,53vh,600px);display:block;cursor:crosshair;touch-action:none;border-radius:6px;margin-bottom:8px}
.kj-extra :is(select,button,input){font:inherit;color:inherit;background:var(--surface,#fff);max-width:100%;border:1px solid var(--border,#7898ac);padding:5px 8px;border-radius:5px}
.kj-extra button{cursor:pointer}.kj-extra button:disabled{opacity:.48}.kj-extra button[aria-pressed=true],.kj-extra footer button:last-child{background:#185cb6;color:#fff}
.kj-extra input:not([type=checkbox]){width:53%;box-sizing:border-box}.kj-extra aside label{display:flex;align-items:center;gap:5px;margin:6px 0}
.kj-extra aside label span:first-child{flex:1}.kj-extra output{display:block;max-width:80%;overflow-wrap:anywhere}
.kj-extra aside small{display:block;margin:4px 0;opacity:.85}.kj-extra aside select{width:100%}
@media(max-width:810px){.kj-extra section{grid-template-columns:1fr}.kj-extra aside{max-height:none}}
`;
const sheets = new WeakMap();
export function openDraftingExtras(host, signal, writable, initial = 12) {
    const doc = host.document, dom = host.root.ownerDocument;
    check(doc && !signal.aborted && writable() && !host.paperPreview, 'No editable drawing');
    const revision = doc.revision, lang = host.locale === 'zh-CN' ? 0 : 1;
    const t = (zh, en)=>lang ? en : zh;
    const dialog = dom.createElement('dialog');
    dialog.className = 'kj-extra';
    dialog.dataset.draftingExtras = '';
    const make = (parent, tag, content = '')=>{
        const el = dom.createElement(tag);
        el.textContent = content;
        parent.append(el);
        return el;
    };
    const tree = host.root.getRootNode();
    const Sheet = dom.defaultView?.CSSStyleSheet;
    if (Sheet && 'adoptedStyleSheets' in tree) {
        let sheet = sheets.get(tree);
        if (!sheet) {
            sheet = new Sheet();
            sheet.replaceSync(css);
            sheets.set(tree, sheet);
        }
        if (!tree.adoptedStyleSheets.includes(sheet)) tree.adoptedStyleSheets = [
            ...tree.adoptedStyleSheets,
            sheet
        ];
    } else make(dialog, 'style', css);
    const button = (parent, text, action)=>{
        const el = make(parent, 'button', text);
        el.type = 'button';
        el.onclick = action;
        return el;
    };
    const header = make(dialog, 'header'), title = t('选取、修改与精确绘图', 'Selection, editing and precision drawing');
    make(header, 'strong', title);
    dialog.setAttribute('aria-label', title);
    const catalog = make(header, 'select');
    catalog.setAttribute('aria-label', t('工具', 'Tool'));
    for (const [id, label] of Object.entries(names))make(catalog, 'option', id + ' · ' + label[lang]).value = id;
    catalog.value = names[initial] ? String(initial) : '12';
    const close = button(header, t('关闭', 'Close'), ()=>dialog.close());
    const section = make(dialog, 'section'), stage = make(section, 'div'), canvas = make(stage, 'canvas');
    canvas.setAttribute('aria-label', t('拾取与预览', 'Pick and preview'));
    const nav = make(stage, 'nav'), aside = make(section, 'aside'), hint = make(aside, 'strong'), objects = make(aside, 'small');
    const fields = make(aside, 'div'), choices = make(aside, 'select');
    choices.setAttribute('aria-label', t('候选解', 'Solution'));
    const footer = make(dialog, 'footer'), status = make(footer, 'output');
    const apply = button(footer, t('确认应用', 'Apply'), ()=>void commit());
    status.setAttribute('role', 'status');
    host.root.append(dialog);
    dialog.showModal();
    const renderer = new KJCanvasRenderer(canvas, {
        theme: host.theme,
        padding: 40,
        grid: false
    });
    renderer.setDocument(doc, {
        fit: true
    });
    let tool = Number(catalog.value), ids = [], points = [], mode = 'objects';
    let required = 0, branch = 0, plan, busy = false, stroke = false;
    let requested;
    const prefs = getDraftingSnaps(doc), layers = new Map(Object.entries(prefs.layers ?? {}));
    const original = [
        ...host.snapshot().selectedIds
    ];
    const active = ()=>dialog.open && !signal.aborted && writable() && host.document === doc && !host.paperPreview && host.sdk.documents.get(doc.id) === doc;
    const valid = ()=>check(active() && doc.revision === revision, t('图纸已变动，请重新打开', 'Drawing changed. Reopen the panel.'));
    const inputs = new Map();
    const pointFields = [];
    const pick = button(nav, t('选对象', 'Pick objects'), ()=>activate('objects'));
    const locate = button(nav, t('取点', 'Pick points'), ()=>activate('points'));
    button(nav, t('清空', 'Clear'), ()=>{
        ids = [];
        points = [];
        pointFields.forEach((el)=>el.value = '');
        activate(tool === 32 ? 'free' : pick.hidden ? 'points' : 'objects');
        preview();
    });
    button(nav, t('全图', 'Fit drawing'), ()=>{
        renderer.fit();
        paint();
    });
    const fitButton = button(nav, t('查看结果', 'Fit result'), ()=>fitResult());
    const cursorText = make(nav, 'small');
    const ellipse = dom.createElement('select');
    for (const [key, label] of [
        [
            'focus',
            t('两焦点及过点', 'Foci and point')
        ],
        [
            'four',
            t('四点及轴角', 'Four points and axis angle')
        ],
        [
            'inscribed',
            t('凸四边形内接', 'Inscribed in quadrilateral')
        ]
    ])make(ellipse, 'option', label).value = key;
    ellipse.setAttribute('aria-label', t('构造方式', 'Construction'));
    ellipse.onchange = ()=>configure();
    function activate(next) {
        mode = next;
        pick.setAttribute('aria-pressed', String(mode === 'objects'));
        locate.setAttribute('aria-pressed', String(mode === 'points'));
    }
    function field(key, label, value) {
        const row = make(fields, 'label');
        make(row, 'span', label);
        const el = make(row, 'input');
        el.name = key;
        if (typeof value === 'boolean') {
            el.type = 'checkbox';
            el.checked = value;
        } else {
            if (typeof value === 'number') {
                el.type = 'number';
                el.step = 'any';
            }
            el.value = String(value);
        }
        inputs.set(key, el);
        el.oninput = ()=>preview();
        return el;
    }
    function layerRules() {
        const select = make(fields, 'select');
        select.setAttribute('aria-label', t('图层', 'Layer'));
        for (const e of doc.getTable('layers')?.records ?? [])if (!e.erased) make(select, 'option', e.name ?? e.id).value = e.id;
        const box = make(fields, 'div');
        const show = ()=>{
            box.replaceChildren();
            const inherited = !layers.has(select.value);
            const modes = layers.get(select.value) ?? getDocumentSnapSettings(doc).modes;
            const labels = [
                '端点',
                '中点',
                '圆心',
                '象限点',
                '插入点',
                '节点',
                '最近点',
                '交点',
                '垂足',
                '切点'
            ];
            const selected = new Set(modes);
            KJ_SNAP_MODES.forEach((m, i)=>{
                const row = make(box, 'label'), el = make(row, 'input');
                el.type = 'checkbox';
                el.checked = selected.has(m);
                el.onchange = ()=>{
                    if (el.checked) selected.add(m);
                    else selected.delete(m);
                    layers.set(select.value, [
                        ...selected
                    ]);
                    show();
                };
                make(row, 'span', t(labels[i], m));
            });
            make(box, 'small', inherited ? t('继承全局', 'Inherited') : t('本层自定义', 'Custom rule'));
        };
        select.onchange = show;
        const actions = make(fields, 'nav');
        for (const [label, modes] of [
            [
                t('继承', 'Inherit'),
                null
            ],
            [
                t('仅交点', 'Intersections'),
                [
                    'intersection'
                ]
            ],
            [
                t('关闭', 'Off'),
                []
            ]
        ])button(actions, label, ()=>{
            if (modes) layers.set(select.value, modes);
            else layers.delete(select.value);
            show();
        });
        show();
    }
    function configure() {
        tool = Number(catalog.value);
        points = [];
        branch = 0;
        fields.replaceChildren();
        inputs.clear();
        pointFields.length = 0;
        required = ({
            12: 1,
            24: 2,
            25: 2,
            26: 2,
            28: 3,
            29: 2,
            30: 1
        })[tool] ?? 0;
        const objectsEnabled = required > 0 || tool === 13 || tool >= 18 && tool <= 22;
        ids = !objectsEnabled ? [] : required ? original.slice(0, required) : [
            ...original
        ];
        pick.hidden = !objectsEnabled;
        hint.textContent = t('点击对象可追加或取消选择', 'Click to add or remove objects');
        const point = (label, def = '')=>pointFields.push(field('p' + pointFields.length, label, def));
        if (tool === 12) {
            hint.textContent = t('选一条边，再点橙色分叉继续', 'Pick one edge, then an orange branch.');
            field('tolerance', t('连接容差', 'Tolerance'), 0.000001);
            field('allBranches', t('包含全部分叉', 'All branches'), false);
        }
        if (tool === 13) hint.textContent = t('排除已选、隐藏及锁层对象', 'Exclude selection, hidden and locked layers');
        if (tool >= 14 && tool <= 17) {
            hint.textContent = t('当前图纸会话生效，关闭图纸后重置', 'Applies to this drawing session');
            if (tool === 14) layerRules();
            if (tool === 15 || tool === 16) {
                const value = tool === 15 ? prefs.distance : prefs.divisions;
                field('enabled', t('启用', 'Enabled'), value !== null);
                field('value', tool === 15 ? t('端点距离', 'Distance') : t('等分数', 'Divisions'), value ?? (tool === 15 ? 10 : 3));
                make(fields, 'small', t('适用直线、圆弧和圆。自定义图层需允许最近点。', 'Lines, arcs and circles. Custom layers must allow nearest snaps.'));
            }
            if (tool === 17) {
                point(t('零点 X,Y', 'Origin X,Y'), prefs.origin?.join(',') ?? '0,0');
                field('locked', t('锁定 @ 输入', 'Lock @ input'), prefs.origin !== null);
            }
        }
        if (tool === 18) hint.textContent = t('先选样板，再选多个目标', 'Pick sample, then targets');
        if (tool === 19 || tool === 21) {
            point(t('原点 1', 'Source 1'));
            point(t('目标 1', 'Target 1'));
            if (tool === 19) {
                point(t('原点 2', 'Source 2'));
                point(t('目标 2', 'Target 2'));
                field('scale', t('等比缩放', 'Uniform scale'), false);
            }
        }
        if (tool === 20) {
            field('count', t('等分数', 'Divisions'), 3);
            field('length', t('刻度长度', 'Tick length'), 1);
            field('split', t('打断原对象', 'Split original'), false);
        }
        if (tool === 22) {
            point(t('总中心', 'Orbit center'));
            field('count', t('副本数', 'Copies'), 5);
            field('spin', t('自转步角 °', 'Spin step °'), 0);
        }
        if (tool === 21 || tool === 22) field('angle', tool === 21 ? t('旋转 °', 'Rotation °') : t('公转步角 °', 'Orbit step °'), tool === 21 ? 30 : 60);
        if (tool === 24 || tool === 26) field('length', t('长度', 'Length'), 10);
        if (tool === 24) hint.textContent = t('选择两条直线', 'Pick two lines');
        if (tool === 25 || tool === 29) hint.textContent = t('选择两个圆', 'Pick two circles');
        if (tool === 26) hint.textContent = t('选择一直线和一圆', 'Pick a line and a circle');
        if (tool === 27) {
            point(t('第一点', 'Point 1'));
            point(t('第二点', 'Point 2'));
            field('radius', t('半径', 'Radius'), 10);
        }
        if (tool === 28) hint.textContent = t('选择三个圆', 'Pick three circles');
        if (tool === 29) point(t('经过点', 'Through point'));
        if (tool === 30) {
            hint.textContent = t('选择直线或圆弧，再选终点', 'Pick a line or arc, then endpoint');
            point(t('终点', 'Endpoint'));
            field('fromStart', t('从起点续画', 'Continue from start'), false);
        }
        if (tool === 31) {
            fields.append(ellipse);
            if (ellipse.value === 'focus') {
                point(t('焦点 1', 'Focus 1'));
                point(t('焦点 2', 'Focus 2'));
                point(t('经过点', 'Through point'));
            } else {
                for(let i = 1; i <= 4; i++)point(t('点 ', 'Point ') + i);
                if (ellipse.value === 'four') field('angle', t('轴角 °', 'Axis °'), 0);
            }
        }
        if (tool === 32) hint.textContent = t('按住左键拖动，松开后预览', 'Drag to sketch, release to preview');
        if (tool === 33) {
            hint.textContent = t('自变量 t 或 x，角度用弧度', 'Use t or x. Angles in radians.');
            field('x', 'X(t)', 't');
            field('y', 'Y(t)', 'sin(t)');
            field('from', t('起点', 'From'), 0);
            field('to', t('终点', 'To'), 6.28);
            field('step', t('步长', 'Step'), 0.05);
            make(fields, 'small', '+ − * / ^ ( ) · pi · e · sin cos tan asin acos atan sqrt exp log abs floor ceil');
        }
        if (tool === 34) {
            point(t('齿轮中心', 'Center'), '0,0');
            field('module', t('模数', 'Module'), 1);
            field('count', t('齿数', 'Teeth'), 20);
            make(fields, 'small', t('20° 标准渐开线轮廓，未补偿根切或刀具圆角。', '20° involute profile without cutter fillets or undercut correction.'));
        }
        if ([
            27,
            31,
            34
        ].includes(tool)) hint.textContent = t('点击画布取点或输入 X,Y', 'Pick points or enter X,Y');
        locate.hidden = !pointFields.length;
        for (const el of pointFields)el.onfocus = ()=>activate('points');
        activate(tool === 32 ? 'free' : pick.hidden || required && ids.length === required && pointFields.length ? 'points' : 'objects');
        preview();
    }
    function request() {
        const input = {
            tool,
            ids: [
                ...ids
            ],
            branch
        };
        for (const [key, el] of inputs){
            if (key.startsWith('p')) continue;
            if (el.type === 'number') check(el.value !== '' && Number.isFinite(el.valueAsNumber), t('请填入数值', 'Number required'));
            Object.assign(input, {
                [key]: el.type === 'number' ? el.valueAsNumber : el.type === 'checkbox' ? el.checked : el.value
            });
        }
        if (tool === 31) input.ellipse = ellipse.value;
        if (tool !== 32) {
            points = [];
            for (const field of pointFields){
                if (tool === 17 && !inputs.get('locked').checked) continue;
                check(field.value.trim(), t('请指定', 'Specify ') + field.parentElement.textContent);
                points.push(parseDraftCoordinate(draftingCoordinate(doc, field.value), points.at(-1)));
            }
        }
        input.points = [
            ...points
        ];
        return input;
    }
    function paint() {
        renderer.setSelection(plan && tool <= 13 ? plan.selection : ids);
        if (plan) {
            if (plan.branches.length) renderer.drawPreview(plan.branches.map((id)=>doc.getObject(id)), '#f2aa37');
            renderer.drawPreview(plan.alternatives.filter((_, i)=>i !== branch), '#8597c6');
            renderer.drawPreview([
                ...plan.create,
                ...plan.change.map((c)=>c.spec)
            ], host.theme === 'dark' ? '#4eecac' : '#008555');
        }
        if (points.length && tool !== 32) {
            const size = 5 / renderer.camera.scale;
            renderer.drawPreview(points.map((center)=>({
                    type: 'CIRCLE',
                    payload: {
                        center,
                        radius: size
                    }
                })), '#ed9427');
        }
    }
    function fitResult() {
        let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
        const add = (p, r = 0)=>{
            if (!p) return;
            const [x, y] = xy(p);
            x1 = Math.min(x1, x - r);
            x2 = Math.max(x2, x + r);
            y1 = Math.min(y1, y - r);
            y2 = Math.max(y2, y + r);
        };
        for (const spec of [
            ...plan?.create ?? [],
            ...plan?.change.map((c)=>c.spec) ?? []
        ]){
            const p = spec.payload;
            add(p.start);
            add(p.end);
            add(p.position);
            add(p.center, p.majorAxis ? Math.hypot(...xy(p.majorAxis)) : Number(p.radius ?? 0));
            if (Array.isArray(p.vertices)) for (const v of p.vertices)add(v.point ?? v);
        }
        if (!Number.isFinite(x1)) return;
        renderer.camera.centerX = (x1 + x2) / 2;
        renderer.camera.centerY = (y1 + y2) / 2;
        renderer.camera.scale = 0.8 * Math.min(canvas.clientWidth / Math.max(1e-6, x2 - x1), canvas.clientHeight / Math.max(1e-6, y2 - y1));
        paint();
    }
    function preview(reset = true) {
        if (reset) branch = 0;
        plan = undefined;
        requested = undefined;
        apply.disabled = true;
        choices.hidden = true;
        fitButton.disabled = true;
        objects.textContent = pick.hidden ? '' : t('已选 ', 'Picked ') + ids.length + ' · ' + ids.slice(0, 8).map((id)=>doc.getObject(id)?.handle ?? id).join(' → ');
        try {
            valid();
            const input = request();
            if (tool >= 14 && tool <= 17) {
                status.textContent = t('确认后用于主画布', 'Applies to the main canvas');
            } else {
                plan = previewDraftingExtra(doc, input);
                if (plan.alternatives.length > 1) {
                    choices.replaceChildren();
                    plan.alternatives.forEach((spec, i)=>{
                        const p = spec.payload, coord = xy(p.center ?? p.start).map((v)=>Number(v.toPrecision(6))).join(', ');
                        make(choices, 'option', `${i + 1} / ${plan.alternatives.length} · ${coord}${p.radius ? ' · R ' + Number(Number(p.radius).toPrecision(6)) : ''}`).value = String(i);
                    });
                    choices.value = String(branch);
                    choices.hidden = false;
                }
                fitButton.disabled = !plan.create.length && !plan.change.length;
                status.textContent = tool <= 13 ? t('将选中 ', 'Selection ') + plan.selection.length + (plan.branches.length ? t(' · 分叉待选 ', ' · Branches ') + plan.branches.length : '') : t('绿色预览 · 新增 ', 'Green preview · Add ') + plan.create.length + t(' · 修改 ', ' · Update ') + plan.change.length + t(' · 移除 ', ' · Remove ') + plan.erase.length;
            }
            requested = input;
            apply.disabled = false;
        } catch (error) {
            status.textContent = error.message;
        }
        paint();
    }
    async function commit() {
        if (busy || !requested) return;
        busy = true;
        close.disabled = true;
        apply.disabled = true;
        section.inert = true;
        catalog.disabled = true;
        try {
            valid();
            let selection;
            if (tool <= 13) selection = plan.selection;
            else if (tool === 14) setDraftingSnaps(doc, {
                layers: Object.fromEntries(layers)
            });
            else if (tool === 15 || tool === 16) setDraftingSnaps(doc, {
                [tool === 15 ? 'distance' : 'divisions']: inputs.get('enabled').checked ? inputs.get('value').valueAsNumber : null
            });
            else if (tool === 17) setDraftingSnaps(doc, {
                origin: inputs.get('locked').checked ? points[0] : null
            });
            else selection = await applyDraftingExtra(doc, requested, revision, active);
            if (selection && active()) {
                if (tool > 13) host.setTool('select');
                await host.execute('SELECT', {
                    ids: selection,
                    operation: selection.length ? 'replace' : 'clear'
                }, {
                    expectedRevision: tool <= 13 ? revision : doc.revision
                });
            }
            dialog.close();
        } catch (error) {
            status.textContent = error.message;
            apply.disabled = doc.revision !== revision;
        } finally{
            busy = false;
            section.inert = false;
            catalog.disabled = false;
            close.disabled = false;
        }
    }
    catalog.onchange = configure;
    choices.onchange = ()=>{
        branch = Number(choices.value);
        preview(false);
    };
    const screen = (e)=>{
        const r = canvas.getBoundingClientRect();
        return [
            e.clientX - r.left,
            e.clientY - r.top
        ];
    };
    let pan = null;
    canvas.onwheel = (e)=>{
        e.preventDefault();
        renderer.zoomAt(e.deltaY < 0 ? 1.2 : 1 / 1.2, screen(e));
        paint();
    };
    canvas.onpointerdown = (e)=>{
        if (busy) return;
        const p = screen(e), world = renderer.screenToWorld(p);
        if (e.button === 1) {
            pan = p;
            canvas.setPointerCapture(e.pointerId);
            e.preventDefault();
            return;
        }
        if (e.button !== 0) return;
        if (mode === 'free') {
            points = [
                world
            ];
            stroke = true;
            apply.disabled = true;
            renderer.render();
            canvas.setPointerCapture(e.pointerId);
            return;
        }
        if (mode === 'objects') {
            const id = renderer.hitTest(p)?.entity.id;
            if (!id) return;
            if (tool === 12 && plan?.branches.includes(id)) ids.push(id);
            else if (ids.includes(id)) ids = tool === 12 ? ids.slice(0, ids.indexOf(id)) : ids.filter((other)=>other !== id);
            else {
                if (required && ids.length >= required) ids = [];
                ids.push(id);
            }
            if (!locate.hidden && ids.length >= (required || 1)) activate('points');
        } else if (pointFields.length) {
            const settings = getDocumentSnapSettings(doc);
            const snap = e.altKey ? undefined : draftingSnap(sceneCursor(world, renderer), {
                document: doc,
                radius: settings.aperture / renderer.camera.scale,
                modes: settings.modes
            });
            const el = pointFields.find((field)=>!field.value.trim()) ?? pointFields[0];
            if (el === pointFields[0]) pointFields.forEach((f)=>f.value = '');
            el.value = (snap ? xy(snap.point) : world).join(',');
        }
        preview();
    };
    canvas.onpointermove = (e)=>{
        const p = screen(e), world = renderer.screenToWorld(p);
        cursorText.textContent = world.map((v)=>v.toFixed(3)).join(', ');
        if (pan) {
            renderer.panBy(p[0] - pan[0], p[1] - pan[1]);
            pan = p;
            paint();
            return;
        }
        if (!stroke || points.length >= 20000) return;
        const last = points.at(-1);
        if (Math.hypot(world[0] - last[0], world[1] - last[1]) * renderer.camera.scale < 1.5) return;
        points.push(world);
        renderer.drawPreview([
            {
                type: 'LINE',
                payload: {
                    start: last,
                    end: world
                }
            }
        ], '#17b886');
    };
    canvas.onpointerup = ()=>{
        pan = null;
        if (stroke) {
            stroke = false;
            preview();
        }
    };
    canvas.onpointercancel = ()=>{
        pan = null;
        if (stroke) {
            stroke = false;
            points = [];
            preview();
        }
    };
    const abort = ()=>dialog.close();
    signal.addEventListener('abort', abort, {
        once: true
    });
    const observer = new ResizeObserver(()=>{
        renderer.resizeIfNeeded();
        paint();
    });
    observer.observe(canvas);
    dialog.addEventListener('keydown', (e)=>e.stopPropagation());
    dialog.oncancel = (e)=>{
        if (busy) e.preventDefault();
    };
    dialog.onclose = ()=>{
        signal.removeEventListener('abort', abort);
        observer.disconnect();
        renderer.dispose();
        dialog.remove();
    };
    configure();
    return dialog;
}
