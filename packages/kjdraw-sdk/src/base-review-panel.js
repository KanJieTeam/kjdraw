// Generated from base-review-panel.ts by scripts/build-typescript.mjs. Do not edit directly.
import { fitControlPoints, parseSurveyPairs } from './delivery.js';
import { cloudVertices, revisionCloudAreas, reviewBaseRevision } from './base-review.js';
import { KJCanvasRenderer } from './canvas-renderer.js';
import { createDXFFileAdapter } from './dxf-adapter.js';
import { transformEntityPayload } from './geometry/transform.js';
const css = `
dialog.kj-base{width:min(1024px,94vw);max-height:92vh;margin:auto;box-sizing:border-box;padding:18px;border-radius:12px;border:1px solid #8295a766;background:#fff;color:#1e3345;font:14px/1.55 system-ui,sans-serif;overflow:auto}
dialog.kj-base.dark{background:#122230;color:#f1f6ff;color-scheme:dark}
dialog.kj-base::backdrop{background:#05162977}
.kj-base header,.kj-base footer{display:flex;align-items:center;flex-wrap:wrap;gap:10px}
.kj-base h2{margin:0 auto 0 0;font-size:19px}
.kj-base :is(button,input){font:inherit;color:inherit;background:transparent;border:1px solid #8ca1b555;border-radius:6px;box-sizing:border-box;padding:6px 10px}
.kj-base button{cursor:pointer}
.kj-base button:last-child[data-write]{background:#125bcc;color:#fff;margin-left:auto}
.kj-base :disabled{opacity:.5;cursor:default}
.kj-base section{display:grid;grid-template-columns:minmax(0,1fr) 260px;margin:12px 0;gap:14px}
.kj-base .views{display:flex;min-width:0;gap:4px}
.kj-base .views canvas{min-width:0;flex:1}
.kj-base .views canvas[hidden]{display:none}
.kj-base canvas{display:block;width:100%;height:clamp(260px,49vh,560px);border-radius:8px;cursor:grab;background:#09131e;touch-action:none}
.kj-base aside{display:flex;flex-direction:column;gap:8px;min-width:0}
.kj-base aside div{max-height:25vh;overflow:auto}
.kj-base details summary{cursor:pointer;font-weight:600;padding:6px 0}
.kj-base .changes{border-top:1px solid #8190a555}
.kj-base .changes div{max-height:17vh}
.kj-base .changes label button:first-child{flex:0 0 32px;text-align:center}
.kj-base .changes [aria-pressed=true]{color:#fff;background:#1459b1}
.kj-base .changes button{font-size:13px}
.kj-base aside label{display:flex;gap:6px;align-items:center;border-bottom:1px solid #8190a533}
.kj-base aside button{text-align:left;border:0;overflow-wrap:anywhere;flex-grow:1}
.kj-base p,.kj-base output{display:block;font-size:13px;overflow-wrap:anywhere;margin:8px 0}
.kj-base input[type=file]{width:min(100%,280px)}
@media(max-width:760px){.kj-base section{grid-template-columns:1fr}}
`;
const sheets = new WeakMap();
export function openBaseReviewPanel(options) {
    const { root, signal, onApply } = options;
    const after = options.getDocument();
    if (!after || signal?.aborted) throw Error('No active model');
    const t = (en, zh)=>options.locale === 'zh-CN' ? zh : en;
    const dom = root.ownerDocument, dialog = dom.createElement('dialog');
    dialog.className = 'kj-base ' + (options.theme === 'dark' ? 'dark' : 'light');
    const make = (tag, parent, text = '')=>{
        const el = dom.createElement(tag);
        el.textContent = text;
        parent.append(el);
        return el;
    };
    const tree = root.getRootNode(), Sheet = dom.defaultView?.CSSStyleSheet;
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
    } else make('style', dialog, css);
    const header = make('header', dialog);
    const title = t('Compare base drawings', '底图换版核对');
    make('h2', header, title);
    dialog.setAttribute('aria-label', title);
    const pick = make('input', header);
    pick.type = 'file';
    pick.accept = '.dxf';
    pick.setAttribute('aria-label', t('Previous DXF', '旧版 DXF'));
    const close = make('button', header, t('Close', '关闭'));
    make('p', dialog, t('Current drawing = new base. Choose the previous DXF. Check alignment and note positions before applying.', '当前图为新版。请选择旧版 DXF，核对对齐方向和每条批注的落点后再写入。'));
    const alignment = make('details', dialog);
    make('summary', alignment, t('Align with control points', '用控制点辅助配准'));
    make('p', alignment, t('Old X, old Y, new X, new Y per row. At least two pairs. Prefix a row with # to exclude it. Clear to use automatic alignment.', '每行输入旧 X、旧 Y、新 X、新 Y，至少两组。行首加 # 排除该点。清空后恢复自动配准。'));
    const pairs = make('textarea', alignment);
    pairs.rows = 3;
    pairs.cols = 39;
    pairs.setAttribute('aria-label', t('Control point pairs', '控制点对'));
    const recalc = make('button', alignment, t('Recalculate alignment', '重新配准'));
    recalc.type = 'button';
    recalc.disabled = true;
    const summary = make('output', dialog);
    const section = make('section', dialog), views = make('div', section), prior = make('canvas', views), canvas = make('canvas', views), aside = make('aside', section);
    views.className = 'views';
    prior.hidden = true;
    prior.setAttribute('aria-label', t('Old base', '旧版底图'));
    canvas.setAttribute('aria-label', t('Current base', '当前底图'));
    make('strong', aside, t('Previous text', '旧版文字'));
    const filter = make('input', aside);
    filter.type = 'search';
    filter.placeholder = t('Filter text or layer', '搜索文字或图层');
    filter.setAttribute('aria-label', filter.placeholder);
    const hint = make('small', aside), list = make('div', aside);
    const changes = make('details', aside);
    changes.className = 'changes';
    changes.hidden = true;
    const changeSummary = make('summary', changes);
    const groupList = make('div', changes);
    const cloudSelection = new Set();
    const status = make('output', dialog);
    status.setAttribute('role', 'status');
    const footer = make('footer', dialog);
    const split = make('button', footer, t('Side by side', '左右并排'));
    const cloud = make('button', footer, t('Mark changes', '圈出差异'));
    split.type = cloud.type = 'button';
    split.disabled = cloud.disabled = true;
    cloud.hidden = !options.onClouds;
    const fit = make('button', footer, t('Fit', '全图'));
    make('small', footer, t('Red · old   Green · new   Blue · checked text', '红色为旧版独有　绿色为新版独有　蓝色为已选文字'));
    const apply = make('button', footer, t('Copy checked text', '迁移勾选文字'));
    apply.setAttribute('data-write', '');
    apply.disabled = true;
    for (const btn of [
        close,
        fit,
        apply
    ])btn.type = 'button';
    const controller = new AbortController();
    let generation = 0, busy = false, scene = [], renderer;
    let comparison, oldScene = [], update = ()=>{};
    let current;
    const chosen = new Set();
    const clear = ()=>{
        changes.hidden = true;
        changes.ontoggle = null;
        groupList.replaceChildren();
        cloudSelection.clear();
        chosen.clear();
        current = undefined;
        scene = [];
        oldScene = [];
        prior.hidden = true;
        split.disabled = cloud.disabled = true;
        update = ()=>{};
        split.textContent = t('Side by side', '左右并排');
        list.replaceChildren();
        summary.textContent = hint.textContent = status.textContent = '';
        filter.value = '';
        filter.oninput = null;
        pairs.value = '';
        recalc.disabled = true;
        pairs.oninput = null;
        recalc.onclick = null;
        apply.disabled = true;
    };
    const remove = ()=>{
        controller.abort();
        generation++;
        comparison?.dispose();
        comparison = undefined;
        renderer?.dispose();
        renderer = undefined;
        signal?.removeEventListener('abort', remove);
        dialog.remove();
    };
    dialog.onclose = remove;
    close.onclick = ()=>dialog.close();
    dialog.oncancel = (e)=>{
        if (busy) e.preventDefault();
    };
    signal?.addEventListener('abort', remove, {
        once: true
    });
    const stale = ()=>options.getDocument() !== after || controller.signal.aborted;
    try {
        root.append(dialog);
        dialog.showModal();
        renderer = new KJCanvasRenderer(canvas, {
            grid: false,
            theme: 'dark',
            sceneProvider: {
                listEntities: ()=>scene
            }
        });
    } catch (e) {
        remove();
        throw e;
    }
    const base = after.listEntities({
        ownerId: after.modelSpaceId
    });
    const reset = ()=>{
        scene = [
            ...base
        ];
        renderer?.setDocument(after, {
            fit: true
        });
    };
    reset();
    const sync = ()=>{
        if (prior.hidden || !renderer || !comparison) return;
        Object.assign(comparison.camera, renderer.camera);
        comparison.render();
    };
    const compareResize = new ResizeObserver(sync);
    compareResize.observe(canvas);
    controller.signal.addEventListener('abort', ()=>compareResize.disconnect(), {
        once: true
    });
    fit.onclick = ()=>{
        renderer?.fit();
        sync();
    };
    split.onclick = ()=>{
        if (!current) return;
        prior.hidden = !prior.hidden;
        if (!prior.hidden && !comparison) {
            comparison = new KJCanvasRenderer(prior, {
                grid: false,
                theme: 'dark',
                sceneProvider: {
                    listEntities: ()=>oldScene
                }
            });
            comparison.setDocument(after);
        }
        split.textContent = prior.hidden ? t('Side by side', '左右并排') : t('Overlay', '叠加对比');
        renderer?.resize();
        if (!prior.hidden) comparison?.resize();
        update();
        renderer?.fit();
        sync();
    };
    let drag = null;
    canvas.onpointerdown = (e)=>{
        canvas.setPointerCapture(e.pointerId);
        drag = [
            e.clientX,
            e.clientY
        ];
    };
    canvas.onpointermove = (e)=>{
        if (drag) {
            renderer?.panBy(e.clientX - drag[0], e.clientY - drag[1]);
            sync();
            drag = [
                e.clientX,
                e.clientY
            ];
        }
    };
    canvas.onlostpointercapture = ()=>{
        drag = null;
    };
    canvas.onwheel = (e)=>{
        e.preventDefault();
        renderer?.zoomAt(Math.exp(Math.max(-0.55, Math.min(0.55, -e.deltaY * 0.002))), [
            e.offsetX,
            e.offsetY
        ]);
        sync();
    };
    prior.onwheel = canvas.onwheel;
    prior.onpointerdown = (e)=>{
        prior.setPointerCapture(e.pointerId);
        drag = [
            e.clientX,
            e.clientY
        ];
    };
    prior.onpointermove = canvas.onpointermove;
    prior.onlostpointercapture = canvas.onlostpointercapture;
    function run(before) {
        if (stale()) throw Error(t('Reopen this review.', '请重新打开核对窗口。'));
        recalc.disabled = false;
        const labels = before.listEntities({
            ownerId: before.modelSpaceId,
            type: 'TEXT'
        });
        const search = (preserveGroups = false)=>{
            list.inert = changes.inert = false;
            const kept = preserveGroups && current && current.beforeRevision === before.revision && current.afterRevision === after.revision ? new Set(cloudSelection) : null;
            clearTimeout(timer);
            changes.hidden = true;
            changes.ontoggle = null;
            groupList.replaceChildren();
            cloudSelection.clear();
            chosen.clear();
            apply.disabled = true;
            current = undefined;
            split.disabled = cloud.disabled = true;
            list.replaceChildren();
            hint.textContent = '';
            summary.textContent = '';
            status.textContent = '';
            const query = filter.value.trim().toLowerCase();
            const selected = labels.filter((e)=>!query || [
                    e.payload.text,
                    before.getObject(e.payload.layerId ?? '')?.name
                ].some((s)=>String(s ?? '').toLowerCase().includes(query)));
            try {
                let controls;
                let residual = '';
                if (pairs.value.trim()) {
                    const table = parseSurveyPairs(pairs.value);
                    const fitted = fitControlPoints(table);
                    const used = table.filter((p)=>!p.disabled);
                    const p = used[0].source;
                    const dist = (q)=>Math.hypot(q[0] - p[0], q[1] - p[1]);
                    const q = used.reduce((far, item)=>dist(item.source) > dist(far) ? item.source : far, p);
                    controls = [
                        [
                            p,
                            q
                        ],
                        [
                            fitted.map(p),
                            fitted.map(q)
                        ]
                    ];
                    residual = '  ·  RMS ' + fitted.rms.toPrecision(5);
                }
                const r = reviewBaseRevision(before, after, {
                    ...controls ? {
                        controls
                    } : {},
                    noteIds: selected.length > 256 ? [] : selected.map((e)=>e.id)
                });
                if (r.status !== 'review') {
                    prior.hidden = true;
                    split.textContent = t('Side by side', '左右并排');
                    reset();
                    summary.textContent = r.status === 'ambiguous' ? t('Multiple alignments. No transfer.', '存在多个可能的对齐方向，已停止迁移。') : t('Insufficient matching geometry. No transfer.', '可匹配的几何不足，已停止迁移。');
                    return;
                }
                current = r;
                const [a, b, x, y] = r.m;
                summary.textContent = [
                    t('Matched', '重合') + ' ' + r.support,
                    t('Old only', '旧版独有') + ' ' + r.removed.length,
                    t('New only', '新版独有') + ' ' + r.added.length,
                    t('Uncertain groups', '待核对组') + ' ' + r.uncertain.length,
                    t('Outside XY comparison (old/new)', '未纳入几何核对（旧/新）') + ' ' + r.unsupportedOld.length + '/' + r.unsupportedNew.length,
                    (Math.atan2(b, a) * 180 / Math.PI).toFixed(3) + '°',
                    '×' + Math.hypot(a, b).toPrecision(6)
                ].join('  ·  ') + residual;
                hint.textContent = selected.length > 256 ? t('Over 256 results. Narrow the search.', '超过 256 条，请缩小搜索范围。') : r.notes.length + ' ' + t('available', '条可选') + ' · ' + r.skipped.length + ' ' + t('unsupported or occupied', '条不支持或位置已占用');
                const added = new Set(r.added);
                const background = base.map((e)=>({
                        ...e,
                        payload: {
                            ...e.payload,
                            trueColor: added.has(e.id) ? '#33df96' : '#74879a'
                        }
                    }));
                const removed = r.removed.map((id)=>{
                    const e = before.getObject(id);
                    return {
                        ...e,
                        id: 'prior/' + id,
                        ownerId: after.modelSpaceId,
                        payload: {
                            ...transformEntityPayload(e.type, e.payload, [
                                a,
                                b,
                                -b,
                                a,
                                x,
                                y
                            ]),
                            layerId: after.getTable('layers').currentId,
                            trueColor: '#ff695f'
                        }
                    };
                });
                const excluded = new Set([
                    ...r.unsupportedNew,
                    ...r.added
                ]);
                oldScene = [
                    ...background.filter((e)=>!excluded.has(e.id)),
                    ...removed
                ];
                split.disabled = false;
                cloud.disabled = true;
                const previewClouds = [];
                let showClouds = false;
                if (options.onClouds) {
                    try {
                        const areas = revisionCloudAreas(r);
                        changes.hidden = areas.length === 0;
                        changes.open = false;
                        changes.ontoggle = ()=>{
                            showClouds = changes.open;
                            update();
                        };
                        const selectAll = make('button', groupList);
                        selectAll.type = 'button';
                        const boxes = [];
                        const refresh = ()=>{
                            const count = cloudSelection.size;
                            cloud.textContent = t('Mark changes', '圈出差异') + ' (' + count + ')';
                            changeSummary.textContent = t('Revision clouds', '修订云线') + ' · ' + count + '/' + areas.length;
                            cloud.disabled = !count || busy || current !== r || stale();
                            selectAll.textContent = count === areas.length ? t('Clear selection', '全部取消') : t('Select all', '全选');
                            for (const [i, btn] of boxes.entries()){
                                const checked = cloudSelection.has(i);
                                btn.setAttribute('aria-pressed', String(checked));
                                btn.textContent = checked ? '✓' : '○';
                            }
                        };
                        selectAll.onclick = ()=>{
                            if (cloudSelection.size === areas.length) cloudSelection.clear();
                            else areas.forEach((_, i)=>cloudSelection.add(i));
                            refresh();
                            update();
                        };
                        areas.forEach(({ bounds, ids }, i)=>{
                            const [l, b, u, v] = bounds;
                            const row = make('label', groupList);
                            const box = make('button', row), locate = make('button', row, t('Change ', '变更 ') + (i + 1) + ' · ' + ids.length + t(' objects', ' 个对象'));
                            box.type = locate.type = 'button';
                            box.dataset.cloudGroup = String(i);
                            box.setAttribute('aria-label', t('Include group ', '圈选第 ') + (i + 1) + t('', ' 组'));
                            locate.title = t('Zoom to change', '定位变更');
                            boxes.push(box);
                            if (!kept || kept.has(i)) cloudSelection.add(i);
                            box.onclick = ()=>{
                                if (!cloudSelection.delete(i)) cloudSelection.add(i);
                                refresh();
                                update();
                            };
                            locate.onclick = (ev)=>{
                                ev.preventDefault();
                                if (!renderer) return;
                                Object.assign(renderer.camera, {
                                    centerX: l + (u - l) / 2,
                                    centerY: b + (v - b) / 2,
                                    scale: Math.max(1e-7, Math.min(1e7, 0.72 * canvas.clientWidth / (u - l), 0.72 * canvas.clientHeight / (v - b)))
                                });
                                renderer.render();
                                sync();
                            };
                            const original = ids[0];
                            const ref = (original.startsWith('-') ? before : after).getObject(original.slice(1));
                            previewClouds.push({
                                ...ref,
                                id: 'preview/cloud/' + i,
                                type: 'LWPOLYLINE',
                                ownerId: after.modelSpaceId,
                                payload: {
                                    closed: true,
                                    vertices: cloudVertices(bounds),
                                    layerId: after.getTable('layers').currentId,
                                    trueColor: '#ffc450'
                                }
                            });
                        });
                        refresh();
                    } catch (e) {
                        changes.hidden = true;
                        cloud.disabled = true;
                        cloud.title = String(e);
                    }
                }
                const redraw = ()=>{
                    scene = prior.hidden ? [
                        ...background,
                        ...removed
                    ] : [
                        ...background
                    ];
                    if (showClouds && current === r) for (const i of cloudSelection)scene.push(previewClouds[i]);
                    for (const note of r.notes)if (chosen.has(note.id)) {
                        const e = before.getObject(note.id);
                        scene.push({
                            ...e,
                            id: 'note/' + note.id,
                            ownerId: after.modelSpaceId,
                            payload: {
                                position: [
                                    ...note.position
                                ],
                                text: note.text,
                                rotation: note.rotation,
                                height: note.height,
                                layerId: after.getTable('layers').currentId,
                                trueColor: '#65caff'
                            }
                        });
                    }
                    apply.disabled = !chosen.size || !onApply || stale() || busy;
                    renderer?.setSceneProvider({
                        listEntities: ()=>scene
                    });
                    comparison?.setSceneProvider({
                        listEntities: ()=>oldScene
                    });
                    sync();
                };
                update = redraw;
                for (const n of r.notes){
                    const row = make('label', list), input = make('input', row);
                    input.type = 'checkbox';
                    input.disabled = !onApply;
                    input.setAttribute('aria-label', n.text);
                    input.onchange = ()=>{
                        if (input.checked) chosen.add(n.id);
                        else chosen.delete(n.id);
                        redraw();
                    };
                    const button = make('button', row, n.text);
                    button.type = 'button';
                    button.title = t('Locate text', '定位文字');
                    button.onclick = (e)=>{
                        e.preventDefault();
                        if (renderer) {
                            Object.assign(renderer.camera, {
                                centerX: n.position[0],
                                centerY: n.position[1],
                                scale: Math.max(1e-7, Math.min(1e7, 16 / n.height))
                            });
                            renderer.render();
                            sync();
                        }
                    };
                }
                redraw();
                status.textContent = onApply ? t('Preview only. Copies plain text into a new layer using the target style. Filtering clears checks.', '预览几何，不核对样式。文字按新版默认样式写入独立图层。重新筛选会清空勾选。') : t('Read only', '只读');
            } catch (e) {
                current = undefined;
                reset();
                status.textContent = String(e);
            }
        };
        let timer;
        const invalidate = ()=>{
            clearTimeout(timer);
            current = undefined;
            cloud.disabled = split.disabled = apply.disabled = true;
            changes.hidden = true;
            update = ()=>{};
            list.replaceChildren();
            prior.hidden = true;
            reset();
            summary.textContent = '';
            status.textContent = t('Recalculate alignment to review changes.', '请重新配准并核对差异。');
        };
        pairs.oninput = invalidate;
        recalc.onclick = ()=>{
            if (!busy) {
                search();
                renderer?.fit();
                sync();
            }
        };
        filter.oninput = ()=>{
            clearTimeout(timer);
            apply.disabled = cloud.disabled = true;
            list.inert = changes.inert = true;
            const token = generation;
            timer = setTimeout(()=>{
                if (generation === token) search(true);
            }, 240);
        };
        search();
        renderer?.fit();
    }
    pick.onchange = async ()=>{
        const file = pick.files?.[0];
        if (!file || busy) return;
        const token = ++generation;
        clear();
        reset();
        pick.value = '';
        status.textContent = t('Reading…', '正在读取…');
        try {
            const previous = await createDXFFileAdapter().read(new Uint8Array(await file.arrayBuffer()), {
                format: 'DXF'
            });
            if (token === generation) run(previous);
        } catch (e) {
            if (token === generation) status.textContent = String(e);
        }
    };
    cloud.onclick = async ()=>{
        if (!current || busy || !cloudSelection.size || !options.onClouds || stale()) return;
        if (!dom.defaultView?.confirm(t('Add selected revision clouds to a new layer?', '将勾选的修订云线写入新图层？') + ' (' + cloudSelection.size + ')')) return;
        busy = true;
        pick.disabled = close.disabled = filter.disabled = apply.disabled = cloud.disabled = split.disabled = true;
        alignment.inert = changes.inert = list.inert = true;
        try {
            await options.onClouds(current, controller.signal, [
                ...cloudSelection
            ]);
            dialog.close();
        } catch (e) {
            status.textContent = String(e);
            busy = false;
            alignment.inert = changes.inert = list.inert = false;
            pick.disabled = close.disabled = filter.disabled = split.disabled = false;
            update();
        }
    };
    apply.onclick = async ()=>{
        if (!current || busy || !onApply || !chosen.size) return;
        if (stale()) {
            status.textContent = t('Reopen this review.', '请重新打开核对窗口。');
            return;
        }
        busy = true;
        pick.disabled = close.disabled = filter.disabled = apply.disabled = true;
        alignment.inert = changes.inert = list.inert = true;
        try {
            await onApply(current, [
                ...chosen
            ], controller.signal);
            dialog.close();
        } catch (e) {
            status.textContent = String(e);
            busy = false;
            pick.disabled = close.disabled = filter.disabled = false;
            alignment.inert = changes.inert = list.inert = false;
        }
    };
    if (options.previous) try {
        run(options.previous);
    } catch (e) {
        status.textContent = String(e);
    }
    return dialog;
}
