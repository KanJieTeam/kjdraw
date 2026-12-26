// Generated from drawing-summary.ts by scripts/build-typescript.mjs. Do not edit directly.
const css = `
:host{display:block;min-width:0;container-type:inline-size}
*{box-sizing:border-box}
section{
  --bg:#fff;--ink:#152439;--sub:#53657d;--line:#d8e0eb;--soft:#f3f6fb;--accent:#215fe2;
  background:var(--bg);color:var(--ink);border:1px solid var(--line);border-radius:12px;
  font:14px/1.45 system-ui,sans-serif;font-variant-numeric:tabular-nums;
  text-align:start;overflow-wrap:anywhere;padding:clamp(10px,5%,18px);color-scheme:light;
}
section[data-theme=dark]{--bg:#162133;--ink:#edf3ff;--sub:#b4c1d4;--line:#39495e;--soft:#202e43;--accent:#90b7ff;color-scheme:dark}
h2,h3,dl,dd,p{margin:0}
h2{font-size:16px;font-weight:650}
h3{font-size:13px;font-weight:600;margin:16px 0 8px}
p{font-size:13px;color:var(--sub);margin-top:8px}
.totals{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:12px}
@container (min-width:440px){.totals{grid-template-columns:repeat(4,minmax(0,1fr))}}
@container (max-width:219px){.totals{grid-template-columns:minmax(0,1fr)}}
.totals div{border-radius:8px;padding:8px 10px;background:var(--soft)}
.totals dt{color:var(--sub);font-size:12px}
.totals dd{font-weight:600;font-size:17px}
.totals div:first-child dd{color:var(--accent)}
.rows div{position:relative;padding-bottom:6px;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,auto);align-items:center;gap:2px 10px;font-size:13px;margin:8px 0}
.rows dt{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rows dd{text-align:end;font-weight:550}
meter{position:absolute;bottom:0;inset-inline-start:0;appearance:none;width:100%;height:4px;border:0;border-radius:4px;overflow:hidden;background:var(--line)}
meter::-webkit-meter-bar{border:0;background:var(--line);height:4px}
meter::-webkit-meter-optimum-value{background:var(--accent)}
meter::-moz-meter-bar{background:var(--accent)}
button{color:var(--accent);background:none;border:0;text-decoration:underline;cursor:pointer;font:inherit;font-size:13px;padding:5px 0}
`;
const layerOf = (entity)=>String(entity.payload.layerId ?? '');
function count(map, key, delta) {
    const value = (map.get(key) ?? 0) + delta;
    if (value) map.set(key, value);
    else map.delete(key);
}
export function createDrawingSummary(host, editor, options = {}) {
    if (editor.disposed) throw new Error('Cannot summarize a disposed editor');
    const dom = host.ownerDocument;
    function node(tag, text = '') {
        const element = dom.createElement(tag);
        element.textContent = text;
        return element;
    }
    const mount = node('div');
    mount.dataset.kjdrawSummary = '';
    const shadow = mount.attachShadow({
        mode: 'open'
    });
    const Sheet = dom.defaultView?.CSSStyleSheet;
    if (Sheet && 'adoptedStyleSheets' in shadow) {
        const sheet = new Sheet();
        sheet.replaceSync(css);
        shadow.adoptedStyleSheets = [
            sheet
        ];
    }
    const panel = node('section');
    shadow.append(panel);
    const records = new Map();
    const types = new Map(), layers = new Map();
    let drawing = null, revision = -1, disposed = false;
    let unbind;
    let locale = options.locale ?? editor.locale;
    const t = (en, zh)=>locale === 'zh-CN' ? zh : en;
    const selected = node('dd'), version = node('dd');
    selected.setAttribute('aria-live', 'polite');
    function updateSelection() {
        if (!drawing) return;
        const value = String(editor.sdk.getSelectionManager(drawing.id)?.active.size ?? 0);
        if (selected.textContent !== value) selected.textContent = value;
    }
    function distribution(label, values, names) {
        const rows = Array.from(values, ([id, n])=>({
                name: names?.get(id) ?? (id || t('No layer', '未指定图层')),
                n
            })).sort((a, b)=>b.n - a.n || a.name.localeCompare(b.name, locale));
        const list = node('dl'), more = node('button', t('Show more', '显示更多'));
        list.className = 'rows';
        more.type = 'button';
        more.setAttribute('aria-label', t('Show more ', '显示更多') + label);
        panel.append(node('h3', label + ' (' + rows.length + ')'), list);
        let cursor = 0;
        function appendPage() {
            for (const { name, n } of rows.slice(cursor, cursor + 8)){
                const row = node('div'), title = node('dt', name), bar = node('meter');
                title.title = name;
                bar.max = records.size;
                bar.value = n;
                bar.setAttribute('aria-hidden', 'true');
                const number = node('dd', String(n));
                number.append(bar);
                row.append(title, number);
                list.append(row);
                cursor++;
            }
            if (cursor === rows.length) more.remove();
        }
        if (rows.length > 8) {
            panel.append(more);
            more.addEventListener('click', appendPage);
        }
        appendPage();
    }
    function render() {
        const title = t('Drawing summary', '图纸统计');
        panel.lang = locale;
        panel.setAttribute('aria-label', title);
        panel.replaceChildren(node('h2', title));
        if (!drawing) {
            panel.append(node('p', t('No drawing open', '未打开图纸')));
            return;
        }
        const totals = node('dl');
        totals.className = 'totals';
        const unit = drawing.header.units;
        const units = {
            millimeter: 'mm',
            centimeter: 'cm',
            meter: 'm',
            inch: 'in',
            foot: 'ft',
            unitless: t('Unitless', '无单位')
        };
        function stat(label, value) {
            const pair = node('div');
            pair.append(node('dt', label), value);
            totals.append(pair);
        }
        stat(t('Entities', '图元'), node('dd', String(records.size)));
        stat(t('Selected', '已选'), selected);
        stat(t('Units', '单位'), node('dd', units[unit] ?? unit));
        stat(t('Revision', '修订号'), version);
        panel.append(totals);
        if (!records.size) {
            panel.append(node('p', t('No entities', '暂无图元')));
            return;
        }
        distribution(t('Entity types', '图元类型'), types);
        const names = new Map();
        for (const layer of drawing.getTable('layers')?.records ?? []){
            if (!layer.erased) names.set(layer.id, layer.name ?? layer.id);
        }
        distribution(t('Layers in use', '使用中的图层'), layers, names);
    }
    function add(entity) {
        records.set(entity.id, entity);
        count(types, entity.type, 1);
        count(layers, layerOf(entity), 1);
    }
    function synchronize(changes) {
        if (disposed) return;
        const doc = editor.document;
        const nextLocale = options.locale ?? editor.locale;
        let redraw = !panel.lang || nextLocale !== locale;
        locale = nextLocale;
        panel.dataset.theme = options.theme ?? editor.theme;
        const switched = drawing !== doc;
        if (switched) {
            unbind?.();
            drawing = doc;
            unbind = doc?.on('document:change', (event)=>synchronize(event.changedEntityIds));
        }
        if (switched || revision !== (doc?.revision ?? -1)) {
            if (doc && !switched && changes && doc.revision === revision + 1) {
                for (const id of changes){
                    const before = records.get(id), after = doc.getObject(id);
                    if (before && after && before.type === after.type && layerOf(before) === layerOf(after)) {
                        records.set(id, after);
                        continue;
                    }
                    if (before) {
                        records.delete(id);
                        count(types, before.type, -1);
                        count(layers, layerOf(before), -1);
                    }
                    if (after?.kind === 'entity') add(after);
                    redraw = true;
                }
            } else {
                records.clear();
                types.clear();
                layers.clear();
                if (doc) for (const entity of doc.listEntities())add(entity);
                redraw = true;
            }
            revision = doc?.revision ?? -1;
            version.textContent = String(revision);
        }
        if (redraw) render();
        updateSelection();
    }
    const refresh = ()=>synchronize();
    const observer = options.theme && options.locale ? null : new MutationObserver(refresh);
    observer?.observe(editor.element, {
        attributes: true,
        attributeFilter: [
            'class',
            'lang'
        ]
    });
    const listeners = [
        editor.on('ready', refresh),
        editor.on('documentchange', refresh),
        editor.on('selectionchange', updateSelection),
        editor.on('dispose', dispose)
    ];
    function dispose() {
        if (disposed) return;
        disposed = true;
        observer?.disconnect();
        for (const off of listeners)off();
        unbind?.();
        unbind = undefined;
        drawing = null;
        records.clear();
        types.clear();
        layers.clear();
        mount.remove();
    }
    refresh();
    host.append(mount);
    return {
        refresh,
        dispose
    };
}
