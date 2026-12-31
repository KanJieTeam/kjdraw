// Generated from professional-tools.ts by scripts/build-typescript.mjs. Do not edit directly.
import { exportOfflineDrawing, exportDrawingAtlas, tileDrawing, fitControlPoints, parseSurveyPairs, plotWindows } from './delivery.js';
const titles = [
    [
        'Offline HTML',
        'Compare bases',
        'Revision clouds',
        'Windows thumbnail',
        'Load SHX',
        'Outline text',
        'Split text',
        'Binary DXF',
        'Bind Xref',
        'Import layout',
        'HPGL / 2',
        'Select chain',
        'Invert selection',
        'Snap by layer',
        'Snap at distance',
        'Snap divisions',
        'Relative origin',
        'Match properties',
        'Align by points',
        'Divide with ticks',
        'Move and rotate',
        'Two-centre rotation',
        'Customize tools',
        'Bisector',
        'Common tangent',
        'Orthogonal tangent',
        'Circle by radius',
        'Three tangencies',
        'Two tangencies and point',
        'Tangent arc',
        'Ellipse modes',
        'Freehand',
        'Function plot',
        'Gear',
        'Network ends',
        'Coverage gaps',
        'Layer rules',
        'Shared boundary',
        'Trace network',
        'Avoid overlap',
        'Constraints',
        'Equal and symmetric',
        'Find conflicts',
        'Linked array',
        'Tile printing',
        'Frame atlas',
        'Control points',
        'Export GeoPackage'
    ],
    [
        '单文件离线交互看图',
        '双图左右并排审阅',
        '按差异自动画修订云线',
        'Windows 文件管理器预览',
        '本地加载 SHX 字库',
        '图纸文字转矢量轮廓',
        '文字拆成单字',
        '二进制 DXF 读写',
        '外参绑定成普通块',
        '跨文件导入整个图纸空间布局',
        'HPGL/2 绘图文件转换',
        '点一条边选中连续轮廓',
        '反选当前选择集',
        '按图层设置捕捉规则',
        '从端点沿线定距捕捉',
        '三等分及任意等分点捕捉',
        '设置并锁定相对零点',
        '格式刷',
        '对选中对象执行两点对齐',
        '直线、圆等分并打刻度',
        '一次移动并旋转',
        '双中心旋转复制',
        '可自定义工具栏和右键菜单',
        '角平分线',
        '两圆公切线',
        '与圆相切且垂直于指定直线',
        '过两点并给定半径作圆',
        '与三个圆同时相切的圆',
        '与两圆相切且经过指定点',
        '从现有端点接相切圆弧',
        '焦点、四点及内接椭圆',
        '徒手曲线',
        '函数曲线与参数曲线',
        '齿轮绘制插件',
        '线网悬端和伪节点检查',
        '相邻面缝隙与覆盖检查',
        '跨层包含与互斥规则',
        '共享边联动编辑',
        '沿既有线网自动追踪绘制',
        '绘制时自动避让重叠面',
        '双向几何约束联立求解',
        '等长、等角、等半径与对称约束',
        '冗余与冲突约束定位',
        '受约束的关联阵列',
        '固定比例拼页打印',
        '按范围批量生成图册',
        '多控制点配准与残差报告',
        'CAD 图层转带坐标系的 GeoPackage'
    ]
];
const valid = (n)=>Number.isInteger(n) && n > 0 && n <= 48;
const style = `.kj-pro{background:var(--surface,#fff);color:var(--text,#173241);font:14px/1.55 system-ui;padding:20px;border:1px solid #8295a766;border-radius:12px;max-width:92vw;width:670px;max-height:86vh;box-sizing:border-box}
.kj-pro::backdrop{background:#08172780}.kj-pro header{display:flex;align-items:center;justify-content:space-between;margin-bottom:16px}
.kj-pro h2{margin:0;font-size:20px}.kj-pro h3{margin:14px 0 5px;font-size:14px}
.kj-pro :is(button,select,input,textarea),.kj-pins button{font:inherit;border:1px solid #8098a74d;border-radius:6px;padding:6px 10px;background:transparent;color:inherit}
.kj-pro button,.kj-pins button{cursor:pointer}.kj-pro button:hover,.kj-pins button:hover{background:#659afd20}
.kj-pro button[aria-pressed=true],.kj-pro button.primary{background:#1459b1;color:white}.kj-pro output{white-space:pre-wrap;display:block;margin-top:14px}
.kj-pro label{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:12px 0}
.kj-pro textarea{display:block;width:95%;height:140px}.kj-pro section{display:grid;grid-template-columns:repeat(auto-fit,minmax(152px,1fr));gap:5px}
.kj-pro section button{text-align:left;overflow-wrap:anywhere}.kj-pins{display:flex;align-items:center;gap:3px}.kj-pins:empty{display:none}.kj-pins button{white-space:nowrap}`;
const styled = new WeakSet();
function element(parent, name, text = '') {
    const x = parent.ownerDocument.createElement(name);
    if (name === 'button') x.type = 'button';
    x.textContent = text;
    parent.append(x);
    return x;
}
export function createToolDock(o) {
    const { root, signal } = o, zh = o.locale === 'zh-CN', t = (a, b)=>zh ? b : a;
    const names = titles[zh ? 1 : 0];
    const scope = root.getRootNode();
    if (!styled.has(scope) && 'adoptedStyleSheets' in scope) {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(style);
        scope.adoptedStyleSheets = [
            ...scope.adoptedStyleSheets,
            sheet
        ];
        styled.add(scope);
    }
    const key = 'kjdraw.tools.v1';
    const pins = root.querySelector('.kj-pins');
    let favorites = [];
    const readPins = ()=>{
        try {
            const ids = JSON.parse(localStorage.getItem(key) ?? '[]');
            if (Array.isArray(ids)) favorites = [
                ...new Set(ids.filter(valid))
            ].slice(0, 6);
        } catch  {}
    };
    const refresh = ()=>{
        if (!pins) return;
        pins.replaceChildren();
        for (const n of favorites)element(pins, 'button', names[n - 1]).onclick = ()=>o.open(n);
    };
    const sync = ()=>{
        readPins();
        refresh();
    };
    window.addEventListener(key, sync, {
        signal
    });
    window.addEventListener('storage', (event)=>{
        if (event.key === key || event.key === null) sync();
    }, {
        signal
    });
    sync();
    function show(n) {
        if (!valid(n) || signal.aborted) throw Error('Invalid tool');
        const doc = o.getDocument(), revision = doc?.revision;
        const dialog = element(root, 'dialog');
        dialog.className = 'kj-pro';
        const header = element(dialog, 'header');
        const title = element(header, 'h2', names[n - 1]);
        element(header, 'button', t('Close', '关闭')).onclick = ()=>dialog.close();
        const closed = new AbortController();
        const remove = ()=>{
            closed.abort();
            dialog.remove();
            signal.removeEventListener('abort', remove);
        };
        dialog.onclose = remove;
        signal.addEventListener('abort', remove, {
            once: true
        });
        dialog.showModal();
        if (n === 23) {
            title.textContent = t('Drawing tools', '绘图工具');
            let editing = false;
            const edit = element(dialog, 'button', t('Pin toolbar shortcuts', '自定义常用工具'));
            const list = element(dialog, 'div');
            const render = ()=>{
                list.replaceChildren();
                const groups = [
                    [
                        1,
                        4,
                        t('Review', '审阅与交付')
                    ],
                    [
                        5,
                        11,
                        t('Files and fonts', '文件和字体')
                    ],
                    [
                        12,
                        22,
                        t('Select and edit', '选择与修改')
                    ],
                    [
                        24,
                        34,
                        t('Construction', '精确绘图')
                    ],
                    [
                        35,
                        44,
                        t('Topology and constraints', '拓扑与约束')
                    ],
                    [
                        45,
                        48,
                        t('Sheets and survey', '图册与测绘')
                    ]
                ];
                for (const [first, last, label] of groups){
                    element(list, 'h3', label);
                    const row = element(list, 'section');
                    for(let i = first; i <= last; i++){
                        const btn = element(row, 'button', names[i - 1]);
                        btn.dataset.operation = String(i);
                        if (editing) {
                            btn.setAttribute('aria-pressed', String(favorites.includes(i)));
                            btn.disabled = favorites.length >= 6 && !favorites.includes(i);
                        }
                        btn.onclick = ()=>{
                            if (!editing) {
                                dialog.close();
                                o.open(i);
                                return;
                            }
                            const pinned = btn.getAttribute('aria-pressed') === 'true';
                            if (!edit.title) readPins();
                            if (favorites.includes(i) !== pinned || !pinned && favorites.length >= 6) {
                                refresh();
                                render();
                                return;
                            }
                            favorites = pinned ? favorites.filter((v)=>v !== i) : [
                                ...favorites,
                                i
                            ];
                            try {
                                localStorage.setItem(key, JSON.stringify(favorites));
                                window.dispatchEvent(new Event(key));
                            } catch  {
                                refresh();
                                edit.title = t('Session only', '仅当前会话');
                            }
                            render();
                        };
                    }
                }
            };
            edit.onclick = ()=>{
                editing = !editing;
                edit.textContent = editing ? t('Done · up to six', '完成 · 最多六项') : t('Pin toolbar shortcuts', '自定义常用工具');
                render();
            };
            render();
            return dialog;
        }
        if (n === 4) {
            element(dialog, 'p', t('Optional Windows x64 component. Build and preview registration on your PC. The browser cannot install a shell extension.', 'Windows x64 独立组件。请在本机编译并预览注册变更。浏览器无法直接安装系统扩展。'));
            const more = element(dialog, 'a', t('Windows setup, checks and removal', '查看 Windows 安装、检查和卸载说明'));
            more.href = 'https://github.com/KanJieTeam/kjdraw/tree/v1.3.1/tools/windows-thumbnail';
            const sample = element(dialog, 'pre');
            sample.textContent = [
                '.\\tools\\windows-thumbnail\\build.ps1',
                '.\\tools\\windows-thumbnail\\bin\\ThumbnailSetup.exe status',
                '.\\tools\\windows-thumbnail\\bin\\ThumbnailSetup.exe install'
            ].join('\n');
            element(dialog, 'small', t('Run in PowerShell at the source root. The final command only previews changes.', '在源码根目录的 PowerShell 中运行。最后一条命令只预览变更。'));
            more.target = '_blank';
            more.rel = 'noopener noreferrer';
            return dialog;
        }
        const form = element(dialog, 'div');
        const field = (caption, value)=>{
            const label = element(form, 'label', caption), input = element(label, 'input');
            input.value = value;
            return input;
        };
        const choice = (caption, items)=>{
            const label = element(form, 'label', caption);
            const select = element(label, 'select');
            select.setAttribute('aria-label', caption);
            for (const [value, text] of items)element(select, 'option', text).value = value;
            return select;
        };
        const layerChoice = (frames)=>{
            const counts = new Map();
            if (doc) for (const e of doc.listEntities({
                ownerId: doc.modelSpaceId
            })){
                if (frames && !(e.type === 'LWPOLYLINE' && e.payload.closed)) continue;
                const id = String(e.payload.layerId);
                counts.set(id, (counts.get(id) ?? 0) + 1);
            }
            const items = [];
            for (const layer of doc?.getTable('layers')?.records ?? []){
                if (layer.name && counts.has(layer.id)) items.push([
                    layer.name,
                    layer.name + ' · ' + counts.get(layer.id)
                ]);
            }
            return choice(frames ? t('Frame layer', '图框图层') : t('Source layer', '源图层'), items.length ? items : [
                [
                    '',
                    t('No matching layer', '无可用图层')
                ]
            ]);
        };
        let execute;
        const download = (text, name, type = 'text/html;charset=utf-8')=>{
            if (!dialog.open || n !== 47 && (!doc || o.getDocument() !== doc || doc.revision !== revision)) throw Error(t('Reopen this tool', '图纸已更新，请重新打开工具'));
            const link = element(dialog, 'a');
            link.download = name;
            link.href = URL.createObjectURL(new Blob([
                text
            ], {
                type
            }));
            link.click();
            link.remove();
            setTimeout(()=>URL.revokeObjectURL(link.href), 30000);
        };
        if (n === 48) {
            const layer = layerChoice(false);
            const epsg = choice(t('Coordinate system', '坐标系'), [
                [
                    '',
                    t('Confirm source CRS', '请选择原图坐标系')
                ],
                [
                    '3857',
                    'EPSG:3857 · Web Mercator'
                ],
                [
                    '4326',
                    'EPSG:4326 · WGS 84'
                ]
            ]);
            element(form, 'p', t('Exports one layer. Use only coordinates already in this CRS. No reprojection. Points, lines and straight lightweight polylines only.', '导出单个图层。请选择原图已有的坐标系，不做重投影。支持点、直线及直段轻量多段线。'));
            execute = async ()=>{
                if (!epsg.value || !layer.value) throw Error(t('Select layer and source CRS', '请选择图层和原坐标系'));
                const name = layer.value, code = Number(epsg.value);
                const { exportBrowserGeoPackage } = await import('./browser-geopackage.js');
                if (!dialog.open || !doc || doc !== o.getDocument() || doc.revision !== revision) throw Error(t('Reopen this tool', '请重新打开工具'));
                const data = exportBrowserGeoPackage(doc, name, code);
                download(data.slice().buffer, 'KJDraw-' + code + '.gpkg', 'application/geopackage+sqlite3');
                return name + ' · EPSG:' + code + ' · ' + data.byteLength + ' B';
            };
        } else if (n === 47) {
            element(form, 'p', t('One pair per line. Source X, Y, target X, Y. Prefix a row with # to exclude it from the fit and check its error.', '每行输入原 X、原 Y、新 X、新 Y，逗号分隔。行首加 # 可排除该点并核查残差。'));
            const vals = element(form, 'textarea');
            vals.setAttribute('aria-label', title.textContent);
            vals.placeholder = '0, 0, 120, 300\n10, 0, 130, 300\n10, 5, 130, 305';
            const file = element(form, 'input');
            file.type = 'file';
            file.accept = '.csv,.txt,.tsv';
            file.setAttribute('aria-label', t('Import control points', '导入控制点'));
            const save = element(form, 'button', t('Download residuals CSV', '下载残差 CSV'));
            let csv = '';
            save.disabled = true;
            const invalidate = ()=>{
                save.disabled = true;
                csv = '';
                status.textContent = '';
            };
            vals.oninput = invalidate;
            file.onchange = async ()=>{
                const source = file.files?.[0];
                if (!source) return;
                invalidate();
                if (source.size > 1000000) {
                    status.textContent = t('File exceeds 1 MB', '文件超过 1 MB');
                    return;
                }
                try {
                    const content = await source.text();
                    if (file.files?.[0] === source) {
                        vals.value = content;
                        invalidate();
                    }
                } catch (e) {
                    status.textContent = String(e);
                }
            };
            save.onclick = ()=>{
                if (csv) download(csv, 'KJDraw-residuals.csv', 'text/csv;charset=utf-8');
            };
            execute = async ()=>{
                invalidate();
                const pairs = parseSurveyPairs(vals.value);
                const result = fitControlPoints(pairs);
                csv = [
                    'x,y,targetX,targetY,used,dx,dy,error',
                    ...pairs.map((pair, i)=>{
                        const { used, rx, ry, error } = result.residuals[i];
                        return [
                            ...pair.source,
                            ...pair.target,
                            Number(used),
                            rx,
                            ry,
                            error
                        ].join(',');
                    })
                ].join('\r\n');
                save.disabled = false;
                return [
                    'RMS ' + result.rms.toPrecision(6),
                    '× ' + result.scale + '  ' + (result.rotation * 180 / Math.PI).toFixed(6) + '°',
                    ...result.residuals.map((r, i)=>(r.used ? '' : '#') + (i + 1) + '   ΔX ' + r.rx.toPrecision(6) + '   ΔY ' + r.ry.toPrecision(6) + '   ' + r.error.toPrecision(6))
                ].join('\n');
            };
        } else if (n === 1) {
            element(form, 'p', t('Download a local interactive vector copy. Check visible content and layers before sharing.', '下载可缩放、分层、量距的矢量网页副本。分享前请检查图纸和图层内容。'));
            execute = async ()=>{
                const result = await exportOfflineDrawing(doc);
                download(result.html, 'KJDraw.html');
                return result.report.status;
            };
        } else {
            const paper = choice(t('Paper size', '纸张'), [
                [
                    'A4',
                    'A4 · 297 × 210 mm'
                ],
                [
                    'A3',
                    'A3 · 420 × 297 mm'
                ],
                [
                    'A2',
                    'A2 · 594 × 420 mm'
                ],
                [
                    'A1',
                    'A1 · 841 × 594 mm'
                ],
                [
                    'A0',
                    'A0 · 1189 × 841 mm'
                ]
            ]);
            const orientation = choice(t('Orientation', '方向'), [
                [
                    'wide',
                    t('Landscape', '横向')
                ],
                [
                    'tall',
                    t('Portrait', '纵向')
                ]
            ]);
            const value = n === 45 ? field(t('Paper mm per drawing unit', '每图纸单位对应纸上毫米'), '1') : layerChoice(true);
            const overlap = n === 45 ? field(t('Overlap (mm)', '重叠宽度（毫米）'), '5') : null;
            element(form, 'p', t('Print at actual size, without margins or headers.', '按实际尺寸打印，关闭页边距和页眉页脚。'));
            let extent;
            const prepare = ()=>{
                if (!doc || doc !== o.getDocument() || doc.revision !== revision) throw Error(t('Reopen this tool', '请重新打开工具'));
                const sizes = {
                    A4: [
                        297,
                        210
                    ],
                    A3: [
                        420,
                        297
                    ],
                    A2: [
                        594,
                        420
                    ],
                    A1: [
                        841,
                        594
                    ],
                    A0: [
                        1189,
                        841
                    ]
                };
                const [w, h] = sizes[paper.value];
                const opts = orientation.value === 'tall' ? {
                    widthMm: h,
                    heightMm: w
                } : {
                    widthMm: w,
                    heightMm: h
                };
                if (!value.value.trim() || overlap && !overlap.value.trim()) throw Error(t('Complete the sheet settings', '请补齐图册参数'));
                const frames = n === 45 ? tileDrawing((extent ??= plotWindows(doc)[0]).bounds, {
                    ...opts,
                    mmPerUnit: Number(value.value),
                    overlapMm: Number(overlap.value)
                }) : plotWindows(doc, value.value);
                if (frames.length > 128) throw Error(t('Limit this set to 128 sheets', '图册最多 128 页'));
                return {
                    frames,
                    opts
                };
            };
            const preview = element(form, 'output');
            const count = ()=>{
                try {
                    const { frames, opts } = prepare();
                    preview.textContent = frames.length + t(' sheets', ' 页') + ' · ' + opts.widthMm + ' × ' + opts.heightMm + ' mm';
                } catch (e) {
                    preview.textContent = String(e);
                }
            };
            for (const input of [
                paper,
                orientation,
                value,
                overlap
            ])if (input) input.onchange = count;
            count();
            execute = async ()=>{
                const { frames, opts } = prepare();
                const result = await exportDrawingAtlas(doc, frames, {
                    ...opts,
                    ...n === 45 ? {
                        mmPerUnit: Number(value.value)
                    } : {},
                    signal: closed.signal
                });
                download(result.html, 'KJDraw-atlas.html');
                return result.sheets.map((s)=>s.name + ' · ' + s.report.status).join('\n');
            };
        }
        const action = element(dialog, 'button', n === 47 ? t('Fit', '计算') : t('Download', '下载'));
        action.className = 'primary';
        action.disabled = !doc && n !== 47;
        const status = element(dialog, 'output');
        action.onclick = async ()=>{
            action.disabled = true;
            try {
                status.textContent = await execute();
            } catch (e) {
                const details = e?.details?.diagnostics;
                status.textContent = Array.isArray(details) && details.length ? [
                    String(e),
                    ...details.slice(0, 5).map((d)=>d.type + ' · ' + d.entityId + ' · ' + d.reason)
                ].join('\n') : String(e);
            } finally{
                action.disabled = false;
            }
        };
        return dialog;
    }
    const ribbon = root.querySelector('.ribbon');
    const control = new AbortController();
    ribbon?.addEventListener('contextmenu', (e)=>{
        if (e.target?.closest('input, textarea, select, [contenteditable]')) return;
        e.preventDefault();
        if (!favorites.length) {
            show(23);
            return;
        }
        const pop = element(root, 'dialog');
        pop.className = 'kj-pro';
        pop.style.cssText = 'margin:0;position:fixed;width:max-content;padding:6px';
        pop.setAttribute('aria-label', t('Pinned tools', '常用工具'));
        for (const id of [
            ...favorites,
            23
        ]){
            const item = element(pop, 'button', names[id - 1]);
            item.style.cssText = 'display:block;width:100%;text-align:start;border:0';
            item.onclick = ()=>{
                pop.close();
                o.open(id);
            };
        }
        const dispose = ()=>{
            pop.remove();
            signal.removeEventListener('abort', dispose);
        };
        pop.onclose = dispose;
        signal.addEventListener('abort', dispose, {
            once: true
        });
        pop.addEventListener('click', (ev)=>{
            if (ev.target === pop) pop.close();
        });
        pop.showModal();
        const rect = pop.getBoundingClientRect();
        pop.style.left = Math.max(0, Math.min(e.clientX, innerWidth - rect.width)) + 'px';
        pop.style.top = Math.max(0, Math.min(e.clientY, innerHeight - rect.height)) + 'px';
    }, {
        signal: AbortSignal.any([
            signal,
            control.signal
        ])
    });
    return {
        show,
        disconnect: ()=>control.abort()
    };
}
