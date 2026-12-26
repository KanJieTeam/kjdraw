// Generated from entity-browser.ts by scripts/build-typescript.mjs. Do not edit directly.
import { displayedEntityBounds } from './selection-geometry.js';
const styles = `
:host{display:block;min-width:0;container-type:inline-size}
*{box-sizing:border-box}
section{--paper:#fff;--ink:#162238;--muted:#566780;--line:#d6dfeb;--active:#e8efff;--blue:#2158ce;
 color-scheme:light;background:var(--paper);color:var(--ink);font:14px/1.45 system-ui,sans-serif;padding:14px;
 border:1px solid var(--line);border-radius:10px;display:grid;grid-template-columns:minmax(0,1fr);gap:10px}
section.dark{--paper:#142033;--ink:#f0f5fc;--muted:#b2c5de;--line:#374962;--active:#233b60;--blue:#9abdff;color-scheme:dark}
[hidden]{display:none}header,footer,.filters,button{display:flex;align-items:center;gap:8px;justify-content:space-between;min-width:0}
button,select,input{min-width:0;border:1px solid var(--line);border-radius:6px;padding:8px;background:var(--paper);color:inherit;font:inherit}
select{width:50%;text-overflow:ellipsis}
button{cursor:pointer}
button:enabled:hover,button[aria-pressed=true]{background:var(--active);color:var(--blue)}
button:disabled{opacity:.5;cursor:default}
:focus-visible{outline:2px solid var(--blue);outline-offset:-2px}
ul{padding:0;margin:0;list-style:none;max-height:312px;overflow:auto;overscroll-behavior:contain}
li button{border:0;border-radius:4px;width:100%;text-align:left;min-height:40px}
li+li{border-top:1px solid var(--line)}
small,output{font-size:12px;color:var(--muted);overflow-wrap:anywhere}
span,small{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
span{flex:1}
small{max-width:40%}
footer{flex-wrap:wrap}
footer button{font-size:13px}
@container(max-width:255px){.filters{flex-direction:column}select{width:100%}section{padding:8px}}
`;
export function createEntityBrowser(host, editor, options = {}) {
    if (editor.disposed) throw new Error('KJDraw editor has been disposed');
    const dom = host.ownerDocument;
    const make = (tag, text = '')=>{
        const node = dom.createElement(tag);
        node.textContent = text;
        return node;
    };
    const wrapper = make('div');
    wrapper.dataset.kjdrawComponent = 'entity-browser';
    const shadow = wrapper.attachShadow({
        mode: 'open'
    });
    const Sheet = dom.defaultView?.CSSStyleSheet;
    if (Sheet && 'adoptedStyleSheets' in shadow) {
        const sheet = new Sheet();
        sheet.replaceSync(styles);
        shadow.adoptedStyleSheets = [
            sheet
        ];
    } else shadow.append(make('style', styles));
    const panel = make('section'), head = make('header'), title = make('strong'), total = make('output');
    const query = make('input'), filters = make('div'), type = make('select'), layer = make('select');
    const list = make('ul'), status = make('output'), foot = make('footer');
    const prev = make('button'), next = make('button'), range = make('output');
    filters.className = 'filters';
    query.type = 'search';
    query.maxLength = 128;
    prev.type = next.type = 'button';
    head.append(title, total);
    filters.append(type, layer);
    foot.append(prev, range, next);
    panel.append(head, query, filters, status, list, foot);
    shadow.append(panel);
    host.append(wrapper);
    const size = 20;
    const t = (en, zh)=>(options.locale ?? editor.locale) === 'zh-CN' ? zh : en;
    let doc = null, revision = -1, space = null;
    let currentPage = 0, disposed = false;
    let rows = [];
    let matches = rows;
    const layers = new Map();
    const textOf = (payload)=>typeof payload.text === 'string' ? payload.text : '';
    const visibleButtons = new Map();
    function selection() {
        if (disposed || editor.disposed) return;
        const selected = new Set(editor.getSelection());
        for (const [id, button] of visibleButtons)button.setAttribute('aria-pressed', String(selected.has(id)));
    }
    function render() {
        visibleButtons.clear();
        list.replaceChildren();
        const first = currentPage * size, last = Math.min(first + size, matches.length);
        total.textContent = matches.length.toLocaleString(options.locale ?? editor.locale);
        list.scrollTop = 0;
        status.textContent = !doc ? t('Open a drawing to begin.', '请先打开图纸。') : !matches.length ? t('No visible matches.', '没有匹配的可见图元。') : t('Select a result to locate it.', '选择一项，在图上定位。');
        range.textContent = first + 1 + '–' + last;
        foot.hidden = matches.length <= size;
        prev.disabled = !first;
        next.disabled = last >= matches.length;
        for (const entity of matches.slice(first, last)){
            const li = make('li'), button = make('button');
            const label = entity.type + ' #' + entity.handle + ' ' + textOf(entity.payload).slice(0, 96);
            const name = layers.get(String(entity.payload.layerId)) ?? '0';
            button.type = 'button';
            button.append(make('span', label), make('small', name));
            button.title = label + ' · ' + name;
            visibleButtons.set(entity.id, button);
            button.addEventListener('click', async ()=>{
                const from = doc;
                if (!from || disposed || editor.disposed || editor.document !== from || revision !== from.revision || space !== editor.workbench.spaceId || !from.getObject(entity.id)) {
                    if (!disposed) refresh();
                    return;
                }
                const originalRevision = from.revision;
                try {
                    const ids = await editor.setSelection([
                        entity.id
                    ]);
                    if (disposed || editor.disposed || editor.document !== from || from.revision !== originalRevision || space !== editor.workbench.spaceId || !ids.includes(entity.id)) return;
                    const box = displayedEntityBounds(from, entity);
                    if (!box) {
                        status.textContent = t('Selected. Bounds unavailable.', '已选中，此图元没有可用范围。');
                        return;
                    }
                    const renderer = editor.workbench.renderer;
                    const [x, y] = renderer.worldToScreen([
                        box[0] / 2 + box[2] / 2,
                        box[1] / 2 + box[3] / 2
                    ]);
                    const rect = renderer.canvas.getBoundingClientRect();
                    if (Number.isFinite(x) && Number.isFinite(y)) renderer.panBy(rect.width / 2 - x, rect.height / 2 - y);
                    status.textContent = t('Located #', '已定位 #') + entity.handle;
                } catch (error) {
                    if (!disposed) status.textContent = error instanceof Error ? error.message : String(error);
                }
            });
            li.append(button);
            list.append(li);
        }
        selection();
    }
    function filter() {
        const term = query.value.trim().toLowerCase();
        currentPage = 0;
        matches = !term && !type.value && !layer.value ? rows : rows.filter((entity)=>{
            if (type.value && type.value !== entity.type) return false;
            const id = String(entity.payload.layerId);
            if (layer.value && layer.value !== id) return false;
            return !term || ('#' + entity.handle + ' ' + textOf(entity.payload) + ' ' + entity.type + ' ' + (layers.get(id) ?? '0')).toLowerCase().includes(term);
        });
        render();
    }
    function setChoices(select, label, values, reset) {
        const selected = select.value;
        const all = make('option', label);
        all.value = '';
        select.setAttribute('aria-label', label);
        select.replaceChildren(all);
        for (const [id, text] of values){
            const option = make('option', text);
            option.value = id;
            option.selected = !reset && id === selected;
            select.append(option);
        }
    }
    function refresh() {
        if (disposed || editor.disposed) return;
        const reset = doc !== editor.document || space !== editor.workbench.spaceId;
        doc = editor.document;
        space = editor.workbench.spaceId;
        revision = doc?.revision ?? -1;
        panel.lang = options.locale ?? editor.locale;
        panel.className = (options.theme ?? editor.theme) === 'dark' ? 'dark' : '';
        title.textContent = t('Find entities', '图元查找');
        panel.setAttribute('aria-label', title.textContent);
        query.placeholder = t('Text, handle or layer', '文字、编号或图层');
        query.setAttribute('aria-label', query.placeholder);
        prev.textContent = t('Previous', '上一页');
        next.textContent = t('Next', '下一页');
        if (reset) query.value = '';
        layers.clear();
        const hidden = new Set();
        for (const record of doc?.getTable('layers')?.records ?? []){
            if (record.payload.frozen === true || record.payload.visible === false) hidden.add(record.id);
            else layers.set(record.id, record.name ?? '0');
        }
        const kinds = new Map();
        rows = doc && space ? doc.listEntities({
            ownerId: space
        }).filter((entity)=>{
            if (entity.payload.visible === false || hidden.has(String(entity.payload.layerId))) return false;
            kinds.set(entity.type, entity.type);
            return true;
        }) : [];
        setChoices(type, t('All types', '所有类型'), kinds, reset);
        setChoices(layer, t('All layers', '所有图层'), layers, reset);
        filter();
    }
    query.oninput = type.onchange = layer.onchange = filter;
    prev.onclick = ()=>{
        if (currentPage) {
            currentPage--;
            render();
        }
    };
    next.onclick = ()=>{
        if ((currentPage + 1) * size < matches.length) {
            currentPage++;
            render();
        }
    };
    const sync = ()=>{
        if (!disposed && !editor.disposed && (doc !== editor.document || revision !== doc?.revision || space !== editor.workbench.spaceId)) refresh();
    };
    const observer = new MutationObserver(()=>{
        if (disposed || editor.disposed) return;
        if (panel.lang !== (options.locale ?? editor.locale)) refresh();
        else panel.classList.toggle('dark', (options.theme ?? editor.theme) === 'dark');
    });
    observer.observe(editor.element, {
        attributes: true,
        attributeFilter: [
            'class',
            'lang'
        ]
    });
    const off = [
        editor.on('documentchange', sync),
        editor.on('change', sync),
        editor.on('selectionchange', selection),
        editor.on('dispose', dispose)
    ];
    editor.element.addEventListener('kjdraw:space', sync);
    function dispose() {
        if (disposed) return;
        disposed = true;
        observer.disconnect();
        off.forEach((unsubscribe)=>unsubscribe());
        editor.element.removeEventListener('kjdraw:space', sync);
        visibleButtons.clear();
        rows = matches = [];
        doc = null;
        wrapper.remove();
    }
    refresh();
    void editor.ready.then(sync, dispose);
    return {
        refresh,
        dispose
    };
}
