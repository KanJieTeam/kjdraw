// Generated from parameter-panel.ts by scripts/build-typescript.mjs. Do not edit directly.
import { displayedEntityBounds } from './selection-geometry.js';
import { projectDimension } from './geometry/annotation.js';
import { readDesignRelations, updateDesignRelations } from './design-relations.js';
import { dimensionDriveDefinition } from './dimension-drive.js';
const panelSheets = new WeakMap();
const styles = `
dialog.kj-params {background:var(--p-bg);color:var(--p-text);border:1px solid var(--p-edge);border-radius:14px;box-shadow:0 18px 80px #07162333;
  --p-bg:#fff;--p-text:#172636;--p-edge:#d4dce3;--p-faint:#56687a;--p-accent:#1763db;--p-plot:#f3f7fb;
  width:min(560px,92vw);max-height:88dvh;box-sizing:border-box;overflow:auto;margin:auto;padding:22px;font:14px/1.5 system-ui,sans-serif}
dialog.kj-params.dark {color-scheme:dark;--p-bg:#14202c;--p-edge:#384758;--p-text:#e7eef5;--p-accent:#91bfff;--p-plot:#0c1622;--p-faint:#abc2d9}
dialog.kj-params::backdrop{background:#08152766}
.kj-params h2{font:600 20px/1.3 system-ui;margin:0 0 16px}
.kj-params .kp-fields{display:grid;gap:10px;grid-template-columns:repeat(auto-fit,minmax(min(195px,100%),1fr));margin-top:12px}
.kj-params label,.kj-params output{display:block;min-width:0;overflow-wrap:anywhere}
.kj-params :is(input,select,button){font:inherit;color:inherit;background:var(--p-bg);border:1px solid var(--p-edge);border-radius:6px;min-height:38px;padding:6px 10px;box-sizing:border-box}
.kj-params :is(input,select){display:block;margin-top:5px;width:100%}
.kj-params button:not(:disabled){cursor:pointer}
.kj-params button:disabled{opacity:.5}
.kj-params [data-param=unlink]{margin-right:auto}
.kj-params [data-param=apply]{background:#165bd0;color:white;border-color:transparent}
.kj-params footer{display:flex;align-items:center;justify-content:flex-end;gap:8px;flex-wrap:wrap;margin-top:16px}
.kj-params output{font-size:13px;color:var(--p-faint);margin-top:10px;white-space:pre-line}
.kj-params output[data-error]{color:#d24b32}
.kj-params svg{width:100%;height:clamp(170px,34dvh,330px);background:var(--p-plot);border-radius:8px;margin-top:14px;display:block}
`;
function plot(host, ids, before, after) {
    const dom = host.ownerDocument;
    const svg = dom.createElementNS('http://www.w3.org/2000/svg', 'svg');
    let left = Infinity, bottom = Infinity, right = -Infinity, top = -Infinity;
    for (const doc of [
        before,
        after
    ])for (const id of ids){
        const bounds = displayedEntityBounds(doc, doc.getObject(id));
        if (!bounds || !bounds.every(Number.isFinite)) throw new Error('Cannot preview entity ' + id);
        left = Math.min(left, bounds[0]);
        bottom = Math.min(bottom, bounds[1]);
        right = Math.max(right, bounds[2]);
        top = Math.max(top, bounds[3]);
    }
    const xy = ([x, y])=>`${x - left} ${top - y}`;
    const path = (doc, id)=>{
        const row = doc.getObject(id);
        const p = row.payload;
        if (row.type === 'CIRCLE') {
            const [x, y] = p.center, r = Number(p.radius);
            return `M${x - left - r} ${top - y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
        }
        if (row.type === 'LINE') return 'M' + xy(p.start) + 'L' + xy(p.end);
        if (row.type === 'DIMENSION') {
            const projected = projectDimension(p, doc.getObject(String(p.styleId ?? ''))?.payload);
            if (!projected || projected.arcs.length) throw new Error('Expected a linear dimension');
            const lines = projected.lines.map(([a, b])=>'M' + xy(a) + 'L' + xy(b));
            for (const arrow of projected.arrows)lines.push('M' + arrow.map(xy).join('L') + 'Z');
            return lines.join('');
        }
        if (row.type !== 'LWPOLYLINE') throw new Error('Unsupported preview type ' + row.type);
        const vertices = p.vertices;
        const parts = [
            'M' + xy(vertices[0].point)
        ];
        for(let i = 1; i < vertices.length + (p.closed ? 1 : 0); i++){
            const a = vertices[i - 1], b = vertices[i % vertices.length].point;
            const bulge = a.bulge ?? 0;
            if (!bulge) parts.push('L' + xy(b));
            else {
                const chord = Math.hypot(a.point[0] - b[0], a.point[1] - b[1]);
                const radius = chord * (Math.abs(bulge) + 1 / Math.abs(bulge)) / 4;
                if (!Number.isFinite(radius) || radius <= 0) throw new Error('Unrepresentable preview arc');
                parts.push(`A${radius} ${radius} 0 ${Math.abs(bulge) > 1 ? 1 : 0} ${bulge < 0 ? 1 : 0} ${xy(b)}`);
            }
        }
        if (p.closed) parts.push('Z');
        return parts.join('');
    };
    for (const drawing of [
        before,
        after
    ])for (const id of ids){
        const el = dom.createElementNS('http://www.w3.org/2000/svg', 'path');
        el.setAttribute('d', path(drawing, id));
        el.setAttribute('vector-effect', 'non-scaling-stroke');
        el.setAttribute('fill', 'none');
        el.setAttribute('stroke', drawing === before ? 'var(--p-faint)' : 'var(--p-accent)');
        el.setAttribute('stroke-width', '2');
        if (drawing === before) el.setAttribute('stroke-dasharray', '5 4');
        svg.append(el);
    }
    const pad = Math.max(right - left, top - bottom, 1e-10) * 0.13;
    svg.setAttribute('viewBox', [
        -pad,
        -pad,
        right - left + 2 * pad,
        top - bottom + 2 * pad
    ].join(' '));
    host.replaceChildren(svg);
}
export function openParameterPanel(options) {
    const { root, signal, apply } = options;
    const drawing = options.getDocument();
    if (!drawing || signal?.aborted) throw new Error('No active drawing');
    const revision = drawing.revision;
    const designs = readDesignRelations(drawing);
    const dom = root.ownerDocument;
    const t = (en, zh)=>options.locale === 'zh-CN' ? zh : en;
    const dialog = dom.createElement('dialog');
    dialog.className = 'kj-params ' + (options.theme === 'dark' ? 'dark' : 'light');
    function make(tag, parent, text = '') {
        const el = dom.createElement(tag);
        el.textContent = text;
        parent.append(el);
        return el;
    }
    const tree = root.getRootNode();
    const Sheet = dom.defaultView?.CSSStyleSheet;
    if (Sheet && 'adoptedStyleSheets' in tree) {
        let sheet = panelSheets.get(tree);
        if (!sheet) {
            sheet = new Sheet();
            sheet.replaceSync(styles);
            panelSheets.set(tree, sheet);
        }
        if (!tree.adoptedStyleSheets.includes(sheet)) tree.adoptedStyleSheets = [
            ...tree.adoptedStyleSheets,
            sheet
        ];
    } else make('style', dialog, styles);
    const title = t('Design parameters', '设计参数');
    dialog.setAttribute('aria-label', title);
    make('h2', dialog, title);
    const select = make('select', make('label', dialog, t('Design', '关联设计')));
    select.dataset.param = 'design';
    const fields = make('div', dialog);
    fields.className = 'kp-fields';
    const picture = make('div', dialog);
    const status = make('output', dialog);
    status.setAttribute('aria-live', 'polite');
    const footer = make('footer', dialog);
    const button = (key, text)=>{
        const b = make('button', footer, text);
        b.type = 'button';
        b.dataset.param = key;
        return b;
    };
    const unlink = button('unlink', t('Unlink', '解除关联'));
    let removing = false;
    const label = (key)=>{
        switch(key){
            case 'diameter':
                return t('Diameter', '直径');
            case 'radius':
                return t('Radius', '半径');
            case 'length':
                return t('Length', '长度');
            default:
                return key;
        }
    };
    const unit = (key)=>key === 'meter' ? 'm' : key === 'millimeter' ? 'mm' : key;
    const close = button('close', t('Close', '关闭'));
    const preview = button('preview', t('Preview', '预览'));
    const save = button('apply', t('Apply', '应用'));
    const selected = [
        ...new Set(options.selection ?? [])
    ];
    const eligible = selected.length > 64 ? [] : selected.filter((id)=>[
            'LINE',
            'CIRCLE'
        ].includes(drawing.getObject(id)?.type ?? ''));
    const owner = designs.findIndex((d)=>d.entityIds.some((id)=>selected.includes(id)));
    for (const d of designs)make('option', select, d.name + ' · ' + unit(d.units)).value = d.id;
    if (apply && eligible.length && selected.length <= 64 && owner < 0) {
        make('option', select, t('Bind selection', '关联所选图元')).value = '';
        select.selectedIndex = designs.length;
    } else if (owner >= 0) select.selectedIndex = owner;
    let generation = 0;
    let pending = null;
    let busy = false;
    const fresh = ()=>!signal?.aborted && options.getDocument() === drawing && drawing.revision === revision;
    const warn = (message)=>{
        status.dataset.error = '';
        status.textContent = message;
    };
    const invalidate = ()=>{
        generation++;
        pending = null;
        save.disabled = true;
        picture.replaceChildren();
        delete status.dataset.error;
        status.textContent = '';
    };
    const stale = t('Drawing changed. Reopen this panel.', '图纸已变化，请重新打开参数面板。');
    const changes = new Map();
    let binding;
    function configure() {
        invalidate();
        fields.replaceChildren();
        changes.clear();
        binding = undefined;
        removing = false;
        const design = designs[select.selectedIndex];
        unlink.hidden = !apply || !design;
        unlink.disabled = false;
        preview.hidden = !apply || !design;
        save.hidden = !apply || !select.options.length;
        select.disabled = select.options.length < 2;
        save.textContent = design ? t('Apply', '应用') : t('Bind', '建立关联');
        if (design) {
            for (const param of design.definition.parameters){
                const input = make('input', make('label', fields, label(param.name)));
                input.type = 'number';
                input.step = 'any';
                input.name = param.name;
                input.value = String(param.value);
                input.min = String(param.min);
                input.max = String(param.max);
                input.readOnly = !apply;
                changes.set(param.name, input);
            }
            preview.disabled = design.driftedEntityIds.length > 0;
            if (preview.disabled) warn(t('Bound geometry changed. Check the design before editing.', '关联几何已被手动修改，请先核对。'));
            else status.textContent = design.entityIds.length + t(' linked objects', ' 个关联对象');
        } else if (select.options.length) {
            const driver = make('select', make('label', fields, t('Driver', '驱动图元')));
            for (const id of eligible)make('option', driver, drawing.getObject(id).type + ' · ' + id).value = id;
            const name = make('input', make('label', fields, t('Design name', '设计名称')));
            name.value = t('Design ', '设计 ') + (designs.length + 1);
            name.maxLength = 128;
            const choices = make('div', fields);
            const followers = new Map();
            const refresh = ()=>{
                followers.clear();
                choices.replaceChildren();
                const line = drawing.getObject(driver.value).type === 'LINE';
                status.textContent = line ? t('Drive length from the start point.', '起点固定，以长度驱动。') : t('Drive radius at fixed centre.', '圆心固定，以半径驱动。');
                for (const id of selected.filter((id)=>id !== driver.value)){
                    const type = drawing.getObject(id)?.type;
                    const list = make('select', make('label', choices, (type ?? '') + ' · ' + id));
                    make('option', list, t('Ignore', '不关联')).value = '';
                    const add = (kind, en, zh)=>{
                        make('option', list, t(en, zh)).value = kind;
                    };
                    if (line && type === 'LINE') {
                        add('parallel', 'Parallel · proportional', '平行 · 等比');
                        add('perpendicular', 'Perpendicular · proportional', '垂直 · 等比');
                    }
                    if (line && type === 'DIMENSION') add('alignedDimension', 'Aligned dimension', '对齐标注');
                    if (!line && type === 'CIRCLE') {
                        add('concentric', 'Concentric · fixed gap', '同心 · 固定间距');
                        add('externalTangent', 'Externally tangent', '外切');
                    }
                    if (!line && type === 'LINE') add('lineTangent', 'Tangent', '相切');
                    followers.set(id, list);
                }
            };
            driver.onchange = refresh;
            refresh();
            binding = ()=>({
                    name: name.value.trim(),
                    definition: dimensionDriveDefinition(drawing, {
                        driverId: driver.value,
                        dependents: [
                            ...followers
                        ].filter(([, el])=>el.value).map(([id, el])=>({
                                id,
                                relationship: el.value
                            }))
                    })
                });
            save.disabled = false;
        } else status.textContent = apply ? t('Select a line or circle in model space to start a design.', '请在模型空间选中直线或圆，再打开此面板。') : t('No designs.', '当前没有关联设计。');
    }
    unlink.onclick = ()=>{
        if (!apply || busy || removing) return;
        invalidate();
        if (!fresh()) return warn(stale);
        const design = designs[select.selectedIndex];
        if (!design) return;
        removing = true;
        pending = {
            id: design.id
        };
        unlink.hidden = true;
        fields.replaceChildren();
        preview.hidden = true;
        status.textContent = t('Remove the design link and keep the current geometry? This can be undone.', '解除关联并保留当前图形？此操作可以撤销。');
        save.textContent = t('Confirm unlink', '确认解除');
        save.disabled = false;
    };
    select.onchange = configure;
    const edit = ()=>{
        if (!binding) {
            invalidate();
            if (!fresh()) warn(stale);
        }
    };
    fields.addEventListener('input', edit);
    fields.addEventListener('change', edit);
    preview.onclick = async ()=>{
        if (busy) return;
        if (!fresh()) {
            invalidate();
            return warn(stale);
        }
        const d = designs[select.selectedIndex];
        if (!d) return;
        invalidate();
        const ticket = generation;
        const parameters = Object.fromEntries([
            ...changes
        ].map(([name, el])=>[
                name,
                el.valueAsNumber
            ]));
        const field = [
            ...changes.values()
        ].find((el)=>!Number.isFinite(el.valueAsNumber) || !el.validity.valid);
        if (field) {
            field.focus();
            return warn(t('Enter a valid value within the permitted range.', '请输入范围内的有效数值。'));
        }
        try {
            const fork = drawing.fork();
            await fork.transact('Preview', (tx)=>updateDesignRelations(fork, tx, d.id, parameters));
            if (ticket !== generation) return;
            if (!fresh()) return warn(stale);
            plot(picture, d.entityIds, drawing, fork);
            const summary = d.definition.parameters.filter((p)=>p.value !== parameters[p.name]).map((p)=>label(p.name) + '  ' + p.value + ' → ' + parameters[p.name]);
            for (const id of d.entityIds){
                const ent = fork.getObject(id);
                if (ent?.type === 'DIMENSION') summary.push(t('Dimension', '尺寸') + '  ' + ent.payload.measurement);
            }
            summary.push(t('Dashed: original. Solid: preview.', '虚线为原图，实线为预览。'));
            status.textContent = summary.join('\n');
            pending = {
                id: d.id,
                parameters
            };
            save.disabled = false;
        } catch (error) {
            if (ticket === generation) warn(String(error));
        }
    };
    save.onclick = async ()=>{
        if (!apply || busy) return;
        if (!fresh()) {
            invalidate();
            return warn(stale);
        }
        try {
            const request = binding ? binding() : pending;
            if (!request) return;
            busy = true;
            save.disabled = true;
            preview.disabled = true;
            select.disabled = true;
            close.disabled = true;
            unlink.disabled = true;
            fields.inert = true;
            await apply(removing ? 'DESIGNDELETE' : binding ? 'DESIGNCREATE' : 'DESIGNUPDATE', request, revision);
            dialog.close();
        } catch (error) {
            if (removing) configure();
            else invalidate();
            warn(String(error));
            select.disabled = select.options.length < 2;
            preview.disabled = !fresh();
            save.disabled = !binding || !fresh();
        } finally{
            busy = false;
            fields.inert = false;
            close.disabled = false;
            unlink.disabled = !fresh();
        }
    };
    const remove = ()=>{
        generation++;
        signal?.removeEventListener('abort', remove);
        dialog.remove();
    };
    close.onclick = ()=>dialog.close();
    dialog.addEventListener('cancel', (e)=>{
        if (busy) e.preventDefault();
    });
    dialog.addEventListener('close', remove, {
        once: true
    });
    signal?.addEventListener('abort', remove, {
        once: true
    });
    try {
        configure();
        root.append(dialog);
        dialog.showModal();
    } catch (error) {
        remove();
        throw error;
    }
    return dialog;
}
