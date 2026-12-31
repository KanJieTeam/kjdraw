// Generated from professional-tools.ts by scripts/build-typescript.mjs. Do not edit directly.
import { exportOfflineDrawing, exportDrawingAtlas, tileDrawing, fitControlPoints, plotWindows } from './delivery.js';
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
        'GeoPackage CLI'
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
    try {
        const ids = JSON.parse(localStorage.getItem(key) ?? '[]');
        if (Array.isArray(ids)) favorites = [
            ...new Set(ids.filter(valid))
        ].slice(0, 6);
    } catch  {}
    const refresh = ()=>{
        if (!pins) return;
        pins.replaceChildren();
        for (const n of favorites)element(pins, 'button', names[n - 1]).onclick = ()=>o.open(n);
    };
    refresh();
    function show(n) {
        if (!valid(n) || signal.aborted) throw Error('Invalid tool');
        const doc = o.getDocument(), revision = doc?.revision;
        const dialog = element(root, 'dialog');
        dialog.className = 'kj-pro';
        const header = element(dialog, 'header');
        const title = element(header, 'h2', names[n - 1]);
        element(header, 'button', t('Close', '关闭')).onclick = ()=>dialog.close();
        const remove = ()=>{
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
                            favorites = favorites.includes(i) ? favorites.filter((v)=>v !== i) : [
                                ...favorites,
                                i
                            ];
                            try {
                                localStorage.setItem(key, JSON.stringify(favorites));
                            } catch  {
                                edit.title = t('Session only', '仅当前会话');
                            }
                            refresh();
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
        if (n === 4 || n === 48) {
            element(dialog, 'p', n === 4 ? t('Install the optional Windows thumbnail component from tools/windows-thumbnail in the source distribution.', '请在源码目录 tools/windows-thumbnail 查看可选的 Windows 缩略图组件安装说明。') : t('Export one planar layer. Coordinates must already be in the chosen CRS.', '导出单个平面图层，输入坐标必须已经使用指定的坐标系。'));
            if (n === 48) element(dialog, 'code', 'node node_modules/@kanjieteam/kjdraw/bin/kjdraw-geopackage.mjs drawing.dxf layer.gpkg 3857 "Roads"');
            return dialog;
        }
        const form = element(dialog, 'div');
        const field = (caption, value)=>{
            const label = element(form, 'label', caption), input = element(label, 'input');
            input.value = value;
            return input;
        };
        let execute;
        const download = (text, name)=>{
            if (!dialog.open || !doc || o.getDocument() !== doc || doc.revision !== revision) throw Error(t('Reopen this tool', '图纸已更新，请重新打开工具'));
            const link = element(dialog, 'a');
            link.download = name;
            link.href = URL.createObjectURL(new Blob([
                text
            ], {
                type: 'text/html;charset=utf-8'
            }));
            link.click();
            link.remove();
            setTimeout(()=>URL.revokeObjectURL(link.href), 30000);
        };
        if (n === 47) {
            element(form, 'p', t('One pair per line. Source X, Y, target X, Y. Prefix a row with # to exclude it from the fit and check its error.', '每行输入原 X、原 Y、新 X、新 Y，逗号分隔。行首加 # 可排除该点并核查残差。'));
            const vals = element(form, 'textarea');
            vals.setAttribute('aria-label', title.textContent);
            execute = async ()=>{
                const result = fitControlPoints(vals.value.trim().split(/\r?\n/).map((line)=>{
                    const [x, y, u, v, ...extra] = line.trim().replace(/^#\s*/, '').split(/[,，\s]+/).map(Number);
                    if (extra.length || v == null) throw Error(t('Expected four values per pair', '每行需要四个数值'));
                    return {
                        source: [
                            x,
                            y
                        ],
                        target: [
                            u,
                            v
                        ],
                        disabled: line.trim().startsWith('#')
                    };
                }));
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
            const value = n === 45 ? field(t('Paper mm per drawing unit', '每图纸单位对应纸上毫米'), '1') : field(t('Closed polyline frame layer', '闭合多段线图框图层'), '');
            element(form, 'p', t('A4 landscape. Print at actual size with no margins.', 'A4 横向。请按实际大小打印，关闭页边距和页眉页脚。'));
            execute = async ()=>{
                if (n === 46 && !value.value.trim()) throw Error(t('Enter the frame layer', '请输入图框图层'));
                const opts = {
                    widthMm: 297,
                    heightMm: 210
                };
                const frames = n === 45 ? tileDrawing(plotWindows(doc)[0].bounds, {
                    ...opts,
                    mmPerUnit: Number(value.value),
                    overlapMm: 5
                }) : plotWindows(doc, value.value.trim());
                const result = await exportDrawingAtlas(doc, frames, {
                    ...opts,
                    ...n === 45 ? {
                        mmPerUnit: Number(value.value)
                    } : {},
                    signal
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
                status.textContent = String(e);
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
