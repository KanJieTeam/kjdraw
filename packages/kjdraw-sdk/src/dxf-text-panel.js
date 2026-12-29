// Generated from dxf-text-panel.ts by scripts/build-typescript.mjs. Do not edit directly.
import { applyDXFTextPatch, previewDXFTextPatch } from './dxf-preserve.js';
const css = `
:host{display:block;min-width:0;container-type:inline-size}
*{box-sizing:border-box}
section{
  --bg:#fff;--ink:#152439;--sub:#53657d;--line:#d8e0eb;--soft:#f3f6fb;--accent:#215fe2;--danger:#ae2424;
  background:var(--bg);color:var(--ink);border:1px solid var(--line);border-radius:12px;
  font:14px/1.45 system-ui,sans-serif;text-align:start;overflow-wrap:anywhere;
  padding:clamp(10px,5%,18px);color-scheme:light;
}
section[data-theme=dark]{--bg:#162133;--ink:#edf3ff;--sub:#b4c1d4;--line:#39495e;--soft:#202e43;--accent:#90b7ff;--danger:#ffb6ac;color-scheme:dark}
h2,p,dl,dd{margin:0}
h2{font-size:16px;font-weight:650}
p,label,dt{font-size:13px;color:var(--sub)}
p{margin-top:6px}
form,dl{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;margin-top:14px}
label{min-width:0}
input,button,a{font:inherit;border:1px solid var(--line);padding:7px 10px;border-radius:7px;background:var(--bg);color:var(--ink);max-width:100%}
input{display:block;width:100%;margin-top:4px;font-size:14px}
input[type=file]{text-overflow:ellipsis}
input::file-selector-button{font:inherit;border:0;border-radius:4px;padding:3px 7px;background:var(--soft);color:var(--ink);cursor:pointer}
button,a{cursor:pointer;font-weight:550;text-align:center;text-decoration:none}
button:disabled{opacity:.65;cursor:wait}
button[type=submit],a{color:var(--bg);border-color:var(--accent);background:var(--accent)}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
footer{display:flex;gap:8px;flex-wrap:wrap;margin-top:4px}
dl{background:var(--soft);padding:10px;border-radius:8px}
dd{white-space:pre-wrap}
ins{text-decoration:none;color:var(--accent);font-weight:600}
p[data-error]{color:var(--danger)}
[hidden]{display:none}
@container (min-width:460px){
  form{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}
  label:nth-child(1),label:nth-child(2),footer{grid-column:1/-1}
}
`;
export function createDXFTextPanel(host, options = {}) {
    const dom = host.ownerDocument;
    let locale = options.locale ?? 'en';
    const t = (en, zh)=>locale === 'zh-CN' ? zh : en;
    function node(tag, value = '') {
        const el = dom.createElement(tag);
        el.textContent = value;
        return el;
    }
    const mount = node('div');
    mount.dataset.kjdrawDxfText = '';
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
    } else shadow.append(node('style', css));
    const panel = node('section'), heading = node('h2'), help = node('p');
    const form = node('form');
    form.autocomplete = 'off';
    const labels = [];
    const input = (en, zh, type = 'text')=>{
        const label = node('label');
        const caption = dom.createTextNode('');
        label.append(caption);
        labels.push(()=>{
            caption.data = t(en, zh);
        });
        const field = node('input');
        field.type = type;
        field.required = true;
        field.spellcheck = false;
        label.append(field);
        form.append(label);
        return field;
    };
    const file = input('Original DXF', '原始 DXF 文件', 'file');
    file.accept = '.dxf';
    const id = input('TEXT handle', 'TEXT 图元句柄');
    const before = input('Exact original text', '原文字（含空格）');
    const after = input('Replacement', '新文字');
    const actions = node('footer');
    const preview = node('button'), clear = node('button');
    const download = node('a');
    preview.type = 'submit';
    clear.type = 'button';
    download.hidden = true;
    actions.append(preview, clear);
    form.append(actions);
    const result = node('dl'), status = node('p');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    result.hidden = true;
    function setOptions(next) {
        locale = next.locale ?? locale;
        panel.lang = locale;
        panel.dataset.theme = next.theme ?? panel.dataset.theme ?? 'light';
        heading.textContent = t('Edit DXF text', 'DXF 原图改字');
        panel.setAttribute('aria-label', heading.textContent);
        help.textContent = t('Standalone TEXT only. The file stays in this browser. Download a separate copy.', '仅支持独立单行 TEXT。文件仅在本机处理，修改后另存副本。');
        preview.textContent = t('Preview', '预览修改');
        clear.textContent = t('Reset', '重置');
        download.textContent = t('Download copy', '下载副本');
        for (const update of labels)update();
    }
    panel.append(heading, help, form, status, result);
    setOptions(options);
    shadow.append(panel);
    host.append(mount);
    let revision = 0, disposed = false;
    let url;
    function invalidate() {
        revision++;
        if (url) URL.revokeObjectURL(url);
        url = undefined;
        download.removeAttribute('href');
        download.hidden = true;
        result.hidden = true;
        result.replaceChildren();
        status.textContent = '';
        status.removeAttribute('data-error');
        preview.disabled = false;
    }
    function reset() {
        invalidate();
        form.reset();
    }
    function explain(error) {
        const message = error instanceof Error ? error.message : '';
        if (/original text mismatch/.test(message)) return t('Check the original text, including spaces.', '原文字不匹配，请核对空格和内容。');
        if (/handle not found|invalid object handle|zero handle/.test(message)) return t('Check the hexadecimal TEXT handle.', '未找到该图元，请核对十六进制句柄。');
        if (/legacy DXF/.test(message)) return t('Older DXF files require ASCII text.', '旧版 DXF 仅允许修改 ASCII 文字。');
        if (/literal single-line|oversized text|must change/.test(message)) return t('Use different, plain single-line text up to 255 bytes.', '请输入不同的单行纯文字，最多 255 字节。');
        return t('Cannot verify this replacement. Check the file and select a standalone TEXT entity.', '无法核验此次修改，请检查文件并选择独立单行 TEXT。');
    }
    form.addEventListener('input', invalidate);
    file.addEventListener('change', invalidate);
    clear.addEventListener('click', reset);
    form.addEventListener('submit', async (event)=>{
        event.preventDefault();
        if (disposed || preview.disabled) return;
        invalidate();
        const selected = file.files?.[0];
        if (!selected || !/\.dxf$/i.test(selected.name) || selected.size > 64 * 1024 * 1024) {
            status.dataset.error = '';
            status.textContent = t('Select a DXF file up to 64 MiB.', '请选择不超过 64 MiB 的 DXF 文件。');
            return;
        }
        const edit = {
            handle: id.value.trim(),
            expectedText: before.value,
            text: after.value
        };
        const ticket = revision;
        preview.disabled = true;
        status.textContent = t('Checking file and text…', '正在核验图纸与文字…');
        try {
            const bytes = new Uint8Array(await selected.arrayBuffer());
            if (revision !== ticket) return;
            const plan = await previewDXFTextPatch(bytes, [
                edit
            ]);
            if (revision !== ticket) return;
            const output = await applyDXFTextPatch(bytes, plan);
            if (revision !== ticket) return;
            const change = node('dd');
            change.append(node('del', edit.expectedText), node('br'), node('ins', edit.text));
            url = URL.createObjectURL(new Blob([
                output.slice()
            ], {
                type: 'application/dxf'
            }));
            download.href = url;
            download.download = selected.name.slice(0, -4) + '-edited.dxf';
            download.hidden = false;
            result.append(node('dt', 'TEXT · ' + plan.edits[0].handle), change, download);
            result.hidden = false;
            status.textContent = t('Replacement checked. Original unchanged.', '改字已核验，原文件未改动。');
        } catch (error) {
            if (revision !== ticket) return;
            status.dataset.error = '';
            status.textContent = explain(error);
        } finally{
            if (revision === ticket) preview.disabled = false;
        }
    });
    function dispose() {
        if (disposed) return;
        disposed = true;
        reset();
        mount.remove();
    }
    return {
        reset,
        setOptions,
        dispose
    };
}
