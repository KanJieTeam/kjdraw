// Generated from drawing-recovery-panel.ts by scripts/build-typescript.mjs. Do not edit directly.
import { createDrawingRecovery, discardDrawingRecovery, readDrawingRecovery } from './drawing-recovery.js';
export function createDrawingRecoveryPanel(host, editor, options) {
    if (editor.disposed) throw new Error('Cannot watch a disposed editor');
    const dom = host.ownerDocument;
    const mount = dom.createElement('div');
    const root = mount.attachShadow({
        mode: 'open'
    });
    const style = dom.createElement('style');
    style.textContent = `
    section{display:flex;align-items:center;flex-wrap:wrap;gap:8px;padding:12px 16px;background:#fff;color:#152439;border:1px solid #d8e0eb;
      border-radius:12px;font:14px/1.45 system-ui,sans-serif;--accent:#215fe2}
    [data-theme=dark]{background:#162133;color:#edf3ff;border-color:#39495e;--accent:#90b7ff}
    output{flex:1 1 170px;opacity:.85;font-size:13px}button{font:inherit;color:var(--accent);background:none;cursor:pointer;
      padding:5px 8px;border:1px solid currentColor;border-radius:6px}button:disabled{opacity:.55;cursor:default}
  `;
    const section = dom.createElement('section');
    const title = dom.createElement('strong'), message = dom.createElement('output');
    const toggle = dom.createElement('button'), download = dom.createElement('button'), discard = dom.createElement('button');
    toggle.type = download.type = discard.type = 'button';
    const identity = dom.createElement('small');
    section.append(title, message, identity, toggle, download, discard);
    const Sheet = dom.defaultView?.CSSStyleSheet;
    if (Sheet && 'adoptedStyleSheets' in root) {
        const sheet = new Sheet();
        sheet.replaceSync(style.textContent);
        root.adoptedStyleSheets = [
            sheet
        ];
    } else root.append(style);
    root.append(section);
    host.append(mount);
    const { key, delayMs } = options;
    let watch;
    let reviewed;
    let status = 'off';
    let disposed = false, busy = false, generation = 0;
    function render() {
        const t = (en, zh)=>editor.locale === 'zh-CN' ? zh : en;
        section.lang = editor.locale;
        section.dataset.theme = editor.theme;
        title.textContent = t('Local recovery', '本机恢复');
        message.textContent = ({
            off: reviewed ? t('A saved copy is available.', '有可恢复的副本。') : t('Off · Copies stay in this browser.', '未启用 · 副本仅保存在本浏览器。'),
            idle: t('On', '已启用'),
            pending: t('Unsaved edits', '有修改待保存'),
            saving: t('Saving…', '保存中…'),
            saved: t('Saved in this browser', '已保存到本浏览器'),
            limit: t('Drawing too large. Save a file manually.', '图纸超出恢复容量，请手动保存。'),
            conflict: t('Another copy exists. Check before continuing.', '已存在其他副本，请先核对。'),
            error: t('Recovery unavailable. Save a file manually.', '无法使用恢复功能，请手动保存。')
        })[status];
        identity.hidden = !reviewed || !!watch;
        toggle.textContent = watch ? t('Stop autosave', '停止自动保存') : t('Enable autosave', '启用自动保存');
        toggle.disabled = busy || !editor.document || !watch && !!reviewed;
        download.hidden = !reviewed && status !== 'saved' && status !== 'conflict';
        download.disabled = busy;
        download.textContent = t('Download copy', '下载副本');
        discard.hidden = !reviewed || !!watch;
        discard.disabled = busy;
        discard.textContent = t('Delete copy', '删除副本');
    }
    async function run(task) {
        if (busy || disposed) return;
        busy = true;
        const epoch = generation;
        render();
        try {
            await task(epoch);
        } catch (error) {
            if (epoch === generation) status = error instanceof RangeError ? 'limit' : error instanceof DOMException && error.name === 'InvalidStateError' ? 'conflict' : 'error';
        } finally{
            if (epoch === generation) {
                busy = false;
                render();
            }
        }
    }
    async function inspect(epoch) {
        const copy = await readDrawingRecovery(key);
        if (generation === epoch) {
            reviewed = copy?.token;
            identity.textContent = copy ? copy.drawing.id + ' · REV ' + copy.drawing.revision + ' · ' + new Date(copy.savedAt).toLocaleString(editor.locale) : '';
        }
        return copy;
    }
    function stop() {
        watch?.dispose();
        watch = undefined;
        status = 'off';
    }
    toggle.onclick = ()=>void run(async (epoch)=>{
            if (watch) {
                if (status === 'pending' || status === 'saving') await watch.flush();
                if (epoch !== generation) return;
                stop();
                await inspect(epoch);
            } else if (editor.document && !reviewed) {
                watch = createDrawingRecovery(editor.document, {
                    key,
                    ...delayMs === undefined ? {} : {
                        delayMs
                    },
                    onStatus (state, error) {
                        if (generation !== epoch) return;
                        status = error instanceof RangeError ? 'limit' : state;
                        render();
                    }
                });
                await watch.flush();
            }
        });
    download.onclick = ()=>void run(async (epoch)=>{
            const copy = await inspect(epoch);
            if (epoch !== generation || !copy) return;
            const anchor = dom.createElement('a');
            const url = URL.createObjectURL(new Blob([
                copy.drawing.serialize()
            ], {
                type: 'application/json'
            }));
            anchor.href = url;
            anchor.download = 'recovered-' + copy.drawing.revision + '.kjd';
            anchor.click();
            setTimeout(()=>URL.revokeObjectURL(url), 1000);
        });
    discard.onclick = ()=>void run(async (epoch)=>{
            if (watch || !reviewed || !dom.defaultView?.confirm(editor.locale === 'zh-CN' ? '删除此浏览器的恢复副本？' : 'Delete this browser recovery copy?')) return;
            await discardDrawingRecovery(key, reviewed);
            if (epoch === generation) {
                reviewed = undefined;
                status = 'off';
            }
        });
    const observer = new MutationObserver(render);
    observer.observe(editor.element, {
        attributes: true,
        attributeFilter: [
            'class',
            'lang'
        ]
    });
    const off = [
        editor.on('ready', render),
        editor.on('documentchange', ()=>{
            const prior = watch;
            generation++;
            busy = false;
            watch = undefined;
            status = 'off';
            void run(async (epoch)=>{
                try {
                    if (prior?.state === 'pending' || prior?.state === 'saving') await prior.flush();
                } finally{
                    prior?.dispose();
                    if (epoch === generation) await inspect(epoch);
                }
            });
        }),
        editor.on('dispose', dispose)
    ];
    async function inspectAndRender(epoch) {
        await inspect(epoch);
    }
    function dispose() {
        if (disposed) return;
        generation++;
        disposed = true;
        stop();
        observer.disconnect();
        for (const unsubscribe of off)unsubscribe();
        mount.remove();
    }
    void run(inspectAndRender);
    return {
        dispose,
        flush: ()=>watch?.flush() ?? Promise.resolve()
    };
}
